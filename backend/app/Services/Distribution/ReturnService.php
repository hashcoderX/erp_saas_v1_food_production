<?php

namespace App\Services\Distribution;

use App\Models\DistributionInvoice;
use App\Models\DistributionReturn;
use App\Models\InventoryItem;
use App\Models\Load;
use App\Models\LoadItem;
use App\Models\User;
use App\Support\StockShortage;
use Illuminate\Support\Facades\Schema;

/**
 * Customer returns on the distribution side: what they do to stock and to the invoice.
 *
 * Stock. Every return line has a stock choice:
 *  - add_to_load ("Add to load (sell again)"): the qty goes back where it can be sold. That is the
 *    return's vehicle load while the load is open (pending / in transit), otherwise warehouse stock.
 *    A product that is not on the load gets a load item with loaded_qty 0, so it never shows as loaded.
 *  - return_only ("Return only (not for sale)"): no stock change; recorded as a return only.
 * Either way the line still counts as a return in reports. Defaults: damaged lines are return_only,
 * everything else add_to_load. An exchange line also gives the customer the same qty of the same
 * product, which is taken from the same place (load, else warehouse).
 *
 * Every move is saved in distribution_returns.stock_movements. Moves are applied only while the return
 * is active (not rejected). Rejecting or deleting a return reverses exactly the saved moves; if some of
 * that stock has been sold since, the undo is refused. Approving a rejected return applies them again.
 *
 * Invoice. bill_deduction and cash_refund take the return value off the invoice total (cash_refund also
 * off the paid amount). The invoice form already folds the return value into the invoice discount
 * before saving; such returns are marked invoice_already_adjusted and are not taken off again. When one
 * is rejected or deleted the value goes back on the total and comes off the discount, so the invoice
 * always equals: line totals - bill discount - active returns.
 *
 * All methods expect to run inside a DB transaction; a refused undo throws a RuntimeException so the
 * caller can roll back and answer 422.
 */
class ReturnService
{
    public const OPEN_LOAD_STATUSES = ['pending', 'in_transit'];
    public const DEDUCTING_SETTLEMENTS = ['bill_deduction', 'cash_refund'];
    public const ADD_TO_LOAD = 'add_to_load';
    public const RETURN_ONLY = 'return_only';

    /**
     * Validation rules for a return payload. With $inlinePrefix (e.g. "inline_return.") the rules are for
     * a return sent together with an invoice, where customer, date and invoice come from the invoice.
     */
    public static function rules(?string $inlinePrefix = null): array
    {
        $p = $inlinePrefix ?? '';
        $required = $inlinePrefix ? 'required_with:' . rtrim($inlinePrefix, '.') : 'required';

        return [
            "{$p}return_number" => "{$required}|string|max:60|unique:distribution_returns,return_number",
            "{$p}distribution_invoice_id" => 'nullable|exists:distribution_invoices,id',
            "{$p}load_id" => 'nullable|exists:loads,id',
            "{$p}customer_id" => ($inlinePrefix ? 'nullable' : 'required') . '|exists:distribution_customers,id',
            "{$p}returned_inventory_item_id" => 'nullable|exists:inventory_items,id',
            "{$p}return_date" => ($inlinePrefix ? 'nullable' : 'required') . '|date',
            "{$p}total_quantity" => "{$required}|numeric|min:0",
            "{$p}total_amount" => "{$required}|numeric|min:0",
            "{$p}settlement_type" => 'nullable|in:bill_deduction,cash_refund,item_exchange',
            "{$p}settlement_amount" => 'nullable|numeric|min:0',
            "{$p}exchange_inventory_item_id" => 'nullable|exists:inventory_items,id',
            "{$p}exchange_quantity" => 'nullable|numeric|min:0',
            "{$p}return_lines" => 'nullable|array',
            "{$p}return_lines.*.inventory_item_id" => 'nullable|exists:inventory_items,id',
            "{$p}return_lines.*.item_code" => "required_with:{$p}return_lines|string|max:80",
            "{$p}return_lines.*.item_name" => 'nullable|string|max:255',
            "{$p}return_lines.*.quantity" => "required_with:{$p}return_lines|numeric|min:0",
            "{$p}return_lines.*.unit_price" => 'nullable|numeric|min:0',
            "{$p}return_lines.*.amount" => 'nullable|numeric|min:0',
            "{$p}return_lines.*.is_damaged" => 'nullable|boolean',
            "{$p}return_lines.*.is_exchange" => 'nullable|boolean',
            "{$p}return_lines.*.stock_action" => 'nullable|in:' . self::ADD_TO_LOAD . ',' . self::RETURN_ONLY,
            "{$p}invoice_already_adjusted" => 'nullable|boolean',
            "{$p}reason" => 'nullable|string|max:255',
            "{$p}status" => 'nullable|in:pending,approved,rejected',
            "{$p}notes" => 'nullable|string',
        ];
    }

    /** What this return payload takes off the invoice total (0 for exchanges). */
    public static function invoiceDeduction(array $payload): float
    {
        $type = $payload['settlement_type'] ?? 'bill_deduction';
        if (!in_array($type, self::DEDUCTING_SETTLEMENTS, true) || ($payload['status'] ?? 'pending') === 'rejected') {
            return 0.0;
        }

        return round(max(0, (float) ($payload['settlement_amount'] ?? $payload['total_amount'] ?? 0)), 2);
    }

    /** Active returns on this invoice whose value the invoice form folded into the invoice discount. */
    public static function foldedDeduction(int $invoiceId): float
    {
        return self::activeDeduction($invoiceId, true);
    }

    /** Active returns on this invoice that were taken off the invoice total separately. */
    public static function separateDeduction(int $invoiceId): float
    {
        return self::activeDeduction($invoiceId, false);
    }

    private static function activeDeduction(int $invoiceId, bool $folded): float
    {
        if (!Schema::hasColumn('distribution_returns', 'invoice_already_adjusted')) {
            return 0.0;
        }

        return round((float) DistributionReturn::query()
            ->where('distribution_invoice_id', $invoiceId)
            ->where('status', '!=', 'rejected')
            ->whereIn('settlement_type', self::DEDUCTING_SETTLEMENTS)
            ->where('invoice_already_adjusted', $folded)
            ->sum('settlement_amount'), 2);
    }

    /**
     * The load a return belongs to: the invoice's load, else the load picked, else (for a sales rep who
     * picked none) their newest open load.
     */
    public function resolveLoadId(?int $invoiceId, ?int $loadId, ?User $user): ?int
    {
        if ($invoiceId) {
            $invoiceLoadId = DistributionInvoice::whereKey($invoiceId)->value('load_id');
            if ($invoiceLoadId) {
                return (int) $invoiceLoadId;
            }
        }

        if ($loadId) {
            return $loadId;
        }

        $isSalesRep = $user && $user->employee_id && !$user->hasRole('Super Admin');
        if (!$isSalesRep) {
            return null;
        }

        $newestOpen = Load::where('sales_ref_id', $user->employee_id)
            ->whereIn('status', self::OPEN_LOAD_STATUSES)
            ->orderByDesc('load_date')
            ->orderByDesc('id')
            ->value('id');

        return $newestOpen ? (int) $newestOpen : null;
    }

    public function create(array $payload, ?User $user, bool $invoiceAlreadyAdjusted = false): DistributionReturn
    {
        if (!Schema::hasColumn('distribution_returns', 'stock_movements') || !Schema::hasColumn('distribution_returns', 'invoice_already_adjusted')) {
            throw new \RuntimeException('Returns need a database update. Ask your administrator to run the migrations.');
        }

        $settlementType = $payload['settlement_type'] ?? 'bill_deduction';
        $settlementAmount = round((float) ($payload['settlement_amount'] ?? $payload['total_amount'] ?? 0), 2);
        $invoiceId = !empty($payload['distribution_invoice_id']) ? (int) $payload['distribution_invoice_id'] : null;
        $loadId = $this->resolveLoadId($invoiceId, !empty($payload['load_id']) ? (int) $payload['load_id'] : null, $user);
        $folded = $invoiceAlreadyAdjusted && $invoiceId && in_array($settlementType, self::DEDUCTING_SETTLEMENTS, true) && $settlementAmount > 0;

        $data = [
            'return_number' => $payload['return_number'],
            'distribution_invoice_id' => $invoiceId,
            'customer_id' => $payload['customer_id'],
            'returned_inventory_item_id' => $payload['returned_inventory_item_id'] ?? null,
            'return_date' => $payload['return_date'],
            'total_quantity' => $payload['total_quantity'],
            'total_amount' => $payload['total_amount'],
            'settlement_type' => $settlementType,
            'settlement_amount' => $settlementAmount,
            'exchange_inventory_item_id' => $payload['exchange_inventory_item_id'] ?? null,
            'exchange_quantity' => (float) ($payload['exchange_quantity'] ?? 0),
            'reason' => $payload['reason'] ?? null,
            'status' => $payload['status'] ?? 'pending',
            'notes' => $payload['notes'] ?? null,
            'load_id' => $loadId,
            'invoice_already_adjusted' => (bool) $folded,
            'stock_movements' => $this->planMovements($payload, $settlementType),
        ];

        $return = DistributionReturn::create($data);

        if ($return->isActive()) {
            $return->stock_movements = $this->applyMovements($return->stock_movements ?? [], $loadId);
            $return->save();
        }

        if ($folded) {
            // Already off the invoice. A return saved as rejected must not stay deducted.
            if (!$return->isActive()) {
                $this->adjustInvoice($return, -1);
            }
        } elseif ($return->isActive()) {
            $this->adjustInvoice($return, 1);
        }

        return $return;
    }

    /** Updates the return; moving between active and rejected applies or undoes its stock and invoice effect. */
    public function update(DistributionReturn $return, array $attributes): DistributionReturn
    {
        $return = DistributionReturn::query()->lockForUpdate()->findOrFail($return->id);
        $wasActive = $return->isActive();
        $return->fill($attributes);
        $isActive = $return->isActive();

        if ($wasActive && !$isActive) {
            $return->stock_movements = $this->reverseMovements($return->stock_movements ?? [], (string) $return->return_number);
            $this->adjustInvoice($return, -1);
        } elseif (!$wasActive && $isActive) {
            $return->stock_movements = $this->applyMovements($return->stock_movements ?? [], $return->load_id ? (int) $return->load_id : null);
            $this->adjustInvoice($return, 1);
        }

        $return->save();

        return $return;
    }

    public function delete(DistributionReturn $return): void
    {
        $return = DistributionReturn::query()->lockForUpdate()->findOrFail($return->id);

        if ($return->isActive()) {
            $this->reverseMovements($return->stock_movements ?? [], (string) $return->return_number);
            $this->adjustInvoice($return, -1);
        }

        $return->delete();
    }

    /**
     * One entry per return line, plus "exchange_out" entries for the replacement given to the customer:
     * the replacement item named on the return (exchange_inventory_item_id / exchange_quantity) if
     * there is one, otherwise the same product and qty for each exchange line. Targets are decided when
     * the moves are applied.
     */
    private function planMovements(array $payload, string $settlementType): array
    {
        $entries = [];
        $exchangeItemId = (int) ($payload['exchange_inventory_item_id'] ?? 0);
        $exchangeQty = round((float) ($payload['exchange_quantity'] ?? 0), 2);
        $namedReplacement = $settlementType === 'item_exchange' && $exchangeItemId > 0 && $exchangeQty > 0;

        foreach ($this->normalizeLines($payload, $settlementType) as $index => $line) {
            $entry = [
                'line' => $index,
                'kind' => 'return',
                'inventory_item_id' => $line['inventory_item_id'],
                'item_code' => $line['item_code'],
                'item_name' => $line['item_name'],
                'quantity' => $line['quantity'],
                'unit_price' => $line['unit_price'],
                'amount' => $line['amount'],
                'is_damaged' => $line['is_damaged'],
                'is_exchange' => $line['is_exchange'],
                'stock_action' => $line['stock_action'],
                'target' => null,
                'load_id' => null,
                'load_item_id' => null,
                'applied' => false,
                'applied_qty' => 0.0,
            ];
            $entries[] = $entry;

            if ($line['is_exchange'] && !$namedReplacement) {
                $entries[] = array_merge($entry, ['kind' => 'exchange_out', 'stock_action' => null]);
            }
        }

        if ($namedReplacement) {
            $item = InventoryItem::find($exchangeItemId);
            if ($item) {
                $entries[] = [
                    'line' => count($entries),
                    'kind' => 'exchange_out',
                    'inventory_item_id' => (int) $item->id,
                    'item_code' => (string) $item->code,
                    'item_name' => (string) $item->name,
                    'quantity' => $exchangeQty,
                    'unit_price' => (float) ($item->sell_price ?? 0),
                    'amount' => 0.0,
                    'is_damaged' => false,
                    'is_exchange' => true,
                    'stock_action' => null,
                    'target' => null,
                    'load_id' => null,
                    'load_item_id' => null,
                    'applied' => false,
                    'applied_qty' => 0.0,
                ];
            }
        }

        return $entries;
    }

    /** @return array<int, array{inventory_item_id: ?int, item_code: string, item_name: string, quantity: float, unit_price: float, amount: float, is_damaged: bool, is_exchange: bool, stock_action: string}> */
    private function normalizeLines(array $payload, string $settlementType): array
    {
        $raw = !empty($payload['return_lines']) && is_array($payload['return_lines'])
            ? $payload['return_lines']
            : self::parseNoteLines((string) ($payload['notes'] ?? ''));

        if (empty($raw) && !empty($payload['returned_inventory_item_id']) && (float) ($payload['total_quantity'] ?? 0) > 0) {
            $item = InventoryItem::find($payload['returned_inventory_item_id']);
            if ($item) {
                $qty = (float) $payload['total_quantity'];
                $raw[] = [
                    'inventory_item_id' => (int) $item->id,
                    'item_code' => (string) $item->code,
                    'item_name' => (string) $item->name,
                    'quantity' => $qty,
                    'unit_price' => $qty > 0 ? (float) ($payload['total_amount'] ?? 0) / $qty : 0,
                    'amount' => (float) ($payload['total_amount'] ?? 0),
                    'is_damaged' => strtolower((string) ($payload['reason'] ?? '')) === 'damaged_items',
                ];
            }
        }

        $lines = [];
        foreach ($raw as $entry) {
            $code = trim((string) ($entry['item_code'] ?? ''));
            $qty = round(max(0, (float) ($entry['quantity'] ?? 0)), 2);
            if ($code === '' || $qty <= 0) {
                continue;
            }

            $itemId = !empty($entry['inventory_item_id']) ? (int) $entry['inventory_item_id'] : null;
            if (!$itemId) {
                $itemId = InventoryItem::where('code', $code)->orderBy('id')->value('id');
                $itemId = $itemId ? (int) $itemId : null;
            }

            $isDamaged = filter_var($entry['is_damaged'] ?? false, FILTER_VALIDATE_BOOLEAN);
            $isExchange = array_key_exists('is_exchange', $entry) && $entry['is_exchange'] !== null
                ? filter_var($entry['is_exchange'], FILTER_VALIDATE_BOOLEAN)
                : $settlementType === 'item_exchange';
            $action = in_array($entry['stock_action'] ?? null, [self::ADD_TO_LOAD, self::RETURN_ONLY], true)
                ? $entry['stock_action']
                : ($isDamaged ? self::RETURN_ONLY : self::ADD_TO_LOAD);
            $name = trim((string) ($entry['item_name'] ?? ''));

            $lines[] = [
                'inventory_item_id' => $itemId,
                'item_code' => $code,
                'item_name' => $name !== '' ? $name : $code,
                'quantity' => $qty,
                'unit_price' => round(max(0, (float) ($entry['unit_price'] ?? 0)), 2),
                'amount' => round((float) ($entry['amount'] ?? 0) > 0 ? (float) $entry['amount'] : $qty * max(0, (float) ($entry['unit_price'] ?? 0)), 2),
                'is_damaged' => $isDamaged,
                'is_exchange' => $isExchange,
                'stock_action' => $action,
            ];
        }

        return $lines;
    }

    /** Applies every not-yet-applied move, deciding its target now (open load, else warehouse). */
    private function applyMovements(array $entries, ?int $loadId): array
    {
        $openLoad = $loadId
            ? Load::whereKey($loadId)->whereIn('status', self::OPEN_LOAD_STATUSES)->lockForUpdate()->first()
            : null;

        foreach ($entries as $i => $entry) {
            if (!empty($entry['applied'])) {
                continue;
            }
            $isIn = ($entry['kind'] ?? 'return') === 'return';
            if ($isIn && ($entry['stock_action'] ?? null) !== self::ADD_TO_LOAD) {
                continue; // return only: no stock change
            }

            $qty = round((float) ($entry['quantity'] ?? 0), 2);
            if ($qty <= 0) {
                continue;
            }

            $entry = array_merge($entry, ['target' => null, 'load_id' => null, 'load_item_id' => null, 'applied_qty' => 0.0]);

            $loadItem = $openLoad ? $this->findLoadItem((int) $openLoad->id, (string) $entry['item_code']) : null;
            if ($openLoad && !$loadItem && $isIn) {
                $loadItem = $this->createReturnLoadItem((int) $openLoad->id, $entry);
            }

            if ($loadItem) {
                $moved = $isIn ? $qty : $this->takeOut($qty, (float) $loadItem->qty, $entry, (int) ($entry['inventory_item_id'] ?? 0), 'return exchange (load ' . $openLoad->load_number . ')');
                $loadItem->qty = round((float) $loadItem->qty + ($isIn ? $moved : -$moved), 2);
                $loadItem->save();
                $entry = array_merge($entry, ['target' => 'load', 'load_id' => (int) $openLoad->id, 'load_item_id' => (int) $loadItem->id]);
            } else {
                $inventory = $this->findInventory($entry);
                if (!$inventory) {
                    $entries[$i] = $entry; // no stock record for this product: nothing to move
                    continue;
                }
                $moved = $isIn ? $qty : $this->takeOut($qty, (float) $inventory->current_stock, $entry, (int) $inventory->id, 'return exchange');
                $inventory->current_stock = round((float) $inventory->current_stock + ($isIn ? $moved : -$moved), 2);
                $inventory->save();
                $entry = array_merge($entry, ['target' => 'warehouse', 'inventory_item_id' => (int) $inventory->id]);
            }

            $entries[$i] = array_merge($entry, ['applied' => true, 'applied_qty' => $moved]);
        }

        return $entries;
    }

    /**
     * Undoes the applied moves, newest first. Returned goods that are no longer there (sold again or
     * moved off the load) make the whole undo fail, so nothing is half reversed.
     */
    private function reverseMovements(array $entries, string $returnNumber): array
    {
        $short = [];

        foreach (array_reverse(array_keys($entries)) as $i) {
            $entry = $entries[$i];
            if (empty($entry['applied'])) {
                continue;
            }

            $qty = round((float) ($entry['applied_qty'] ?? $entry['quantity'] ?? 0), 2);
            $isIn = ($entry['kind'] ?? 'return') === 'return';
            $row = ($entry['target'] ?? null) === 'load'
                ? LoadItem::query()->lockForUpdate()->find($entry['load_item_id'] ?? 0)
                : InventoryItem::query()->lockForUpdate()->find($entry['inventory_item_id'] ?? 0);
            $column = ($entry['target'] ?? null) === 'load' ? 'qty' : 'current_stock';

            if ($isIn) {
                $available = $row ? (float) $row->{$column} : 0.0;
                if ($available + 0.0001 < $qty) {
                    $short[] = sprintf('%s (needs %s, %s left)', $entry['item_name'] ?? $entry['item_code'] ?? 'item', $this->qty($qty), $this->qty($available));
                    continue;
                }
                $row->{$column} = round($available - $qty, 2);
            } elseif ($row) {
                $row->{$column} = round((float) $row->{$column} + $qty, 2);
            }

            if ($row) {
                $row->save();
            }
            $entries[$i] = array_merge($entry, ['applied' => false, 'applied_qty' => 0.0]);
        }

        if ($short) {
            throw new \RuntimeException("Can't undo return {$returnNumber}: some items were sold again. " . implode('; ', $short) . '.');
        }

        return $entries;
    }

    /** Stock given out as an exchange replacement. Like invoices, a shortfall still goes through but is audited. */
    private function takeOut(float $qty, float $available, array $entry, int $inventoryItemId, string $where): float
    {
        StockShortage::check($inventoryItemId ?: null, (string) ($entry['item_name'] ?? $entry['item_code']), $qty, $available, $where);

        return round(min($qty, max(0, $available)), 2);
    }

    private function findLoadItem(int $loadId, string $code): ?LoadItem
    {
        return LoadItem::query()->where('load_id', $loadId)->where('product_code', $code)->orderBy('id')->lockForUpdate()->first();
    }

    /** A product returned onto a load it was never loaded on: loaded_qty 0 so it never counts as loaded. */
    private function createReturnLoadItem(int $loadId, array $entry): LoadItem
    {
        $inventory = !empty($entry['inventory_item_id']) ? InventoryItem::find($entry['inventory_item_id']) : null;
        $cost = (float) ($inventory->purchase_price ?? 0) > 0 ? (float) $inventory->purchase_price : (float) ($inventory->unit_price ?? 0);
        $sell = (float) ($inventory->sell_price ?? 0) > 0 ? (float) $inventory->sell_price : (float) ($entry['unit_price'] ?? 0);

        return LoadItem::create([
            'load_id' => $loadId,
            'product_code' => $entry['item_code'],
            'name' => $entry['item_name'],
            'type' => 'finished_product',
            'out_price' => max(0, $cost),
            'sell_price' => max(0, $sell),
            'qty' => 0,
            'loaded_qty' => 0,
        ]);
    }

    private function findInventory(array $entry): ?InventoryItem
    {
        if (!empty($entry['inventory_item_id'])) {
            $item = InventoryItem::query()->lockForUpdate()->find($entry['inventory_item_id']);
            if ($item) {
                return $item;
            }
        }

        return InventoryItem::query()->where('code', $entry['item_code'] ?? '')->orderBy('id')->lockForUpdate()->first();
    }

    /**
     * $direction 1 takes the return off the invoice, -1 puts it back.
     *  - bill_deduction: the bill goes down.
     *  - cash_refund: the bill goes down AND the paid amount goes down (cash went back), so the balance owed stays the same.
     *  - item_exchange: goods for goods; the bill doesn't change.
     * For a return the invoice form folded into the discount, the discount moves with the total.
     */
    private function adjustInvoice(DistributionReturn $return, int $direction): void
    {
        $amount = round((float) $return->settlement_amount, 2);
        if (!$return->distribution_invoice_id || $amount <= 0 || !in_array($return->settlement_type, self::DEDUCTING_SETTLEMENTS, true)) {
            return;
        }

        $invoice = DistributionInvoice::query()->lockForUpdate()->find($return->distribution_invoice_id);
        if (!$invoice) {
            return;
        }

        $invoice->total = max(0, round((float) $invoice->total - $direction * $amount, 2));
        if ($return->settlement_type === 'cash_refund') {
            $invoice->paid_amount = max(0, round((float) $invoice->paid_amount - $direction * $amount, 2));
        }
        if ($return->invoice_already_adjusted) {
            $invoice->discount = max(0, round((float) $invoice->discount + $direction * $amount, 2));
        }

        if ($invoice->status !== 'cancelled') {
            if ((float) $invoice->total <= 0 || (float) $invoice->paid_amount >= (float) $invoice->total) {
                $invoice->status = 'paid';
            } elseif ((float) $invoice->paid_amount > 0) {
                $invoice->status = 'partial';
            } else {
                $invoice->status = 'pending';
            }
        }
        $invoice->save();
    }

    private function qty(float $value): string
    {
        return rtrim(rtrim(number_format($value, 2, '.', ''), '0'), '.');
    }

    /**
     * Return lines written into notes by older screens:
     * "- 2.00 x Name (CODE) @ 50.00 => amount 100.00 [DAMAGED] [EXCHANGE]".
     *
     * @return array<int, array{quantity: float, item_name: string, item_code: string, unit_price: float, amount: float, is_damaged: bool, is_exchange: ?bool}>
     */
    public static function parseNoteLines(string $notes): array
    {
        if (trim($notes) === '') {
            return [];
        }

        $entries = [];
        foreach (preg_split('/\r\n|\r|\n/', $notes) ?: [] as $line) {
            $trimmed = trim((string) $line);
            if (!str_starts_with($trimmed, '- ')) {
                continue;
            }
            if (!preg_match('/^-\s*([0-9]+(?:\.[0-9]+)?)\s*x\s*(.*?)\s*\(([^)]+)\)\s*@\s*([0-9]+(?:\.[0-9]+)?)(?:\s*=>\s*amount\s*([0-9]+(?:\.[0-9]+)?))?(.*)$/i', $trimmed, $m)) {
                continue;
            }

            $tail = strtoupper((string) ($m[6] ?? ''));
            $entries[] = [
                'quantity' => (float) ($m[1] ?? 0),
                'item_name' => trim((string) ($m[2] ?? '')),
                'item_code' => trim((string) ($m[3] ?? '')),
                'unit_price' => (float) ($m[4] ?? 0),
                'amount' => (float) ($m[5] ?? 0),
                'is_damaged' => str_contains($tail, '[DAMAGED]'),
                // Only an explicit tag counts; otherwise the settlement type decides.
                'is_exchange' => str_contains($tail, '[EXCHANGE]') ? true : null,
            ];
        }

        return $entries;
    }
}
