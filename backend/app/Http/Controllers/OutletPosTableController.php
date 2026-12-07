<?php

namespace App\Http\Controllers;

use App\Models\Outlet;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Validator;

/**
 * Table bills (/outlet-pos, New sale → Tables): guests sit down, order, order again later, and pay at the end.
 *
 * A table bill is opened for a table; each "send to kitchen" adds a round of items, kept with who added it
 * and when. Items on an open table are taken out of the outlet's stock straight away (they have been served),
 * so another counter can't sell the same last portion. Removing an item needs a reason and is kept on the
 * bill as void. Paying turns the table bill into an ordinary sale, priced and checked like any other bill.
 */
class OutletPosTableController extends OutletPosSaleController
{
    private const OPEN = 'open';
    private const BILLED = 'billed';
    private const CANCELLED = 'cancelled';

    /** Open tables at this outlet, with what each has had so far. */
    public function index(Request $request): JsonResponse
    {
        $outlet = Outlet::forPosUser($request->user());
        if (!$outlet) {
            return $this->notOutletStaff();
        }

        $tabs = DB::table('outlet_table_orders')
            ->where('outlet_id', $outlet->id)
            ->where('status', self::OPEN)
            ->orderBy('opened_at')
            ->get();

        return response()->json(['data' => $this->present($tabs)]);
    }

    /** Opens a bill for a table. A table can have only one open bill. */
    public function open(Request $request): JsonResponse
    {
        $outlet = Outlet::forPosUser($request->user());
        if (!$outlet) {
            return $this->notOutletStaff();
        }

        $validator = Validator::make($request->all(), $this->detailRules(true), $this->detailMessages());
        if ($validator->fails()) {
            return response()->json(['message' => $validator->errors()->first(), 'errors' => $validator->errors()], 422);
        }
        $input = $validator->validated();
        $label = trim($input['table']);

        if ($error = $this->loyaltyError($outlet, $input['loyalty_customer_id'] ?? null)) {
            return response()->json(['message' => $error], 422);
        }

        $id = DB::transaction(function () use ($outlet, $request, $input, $label) {
            Outlet::query()->whereKey($outlet->id)->lockForUpdate()->first();
            if ($this->tableTaken($outlet->id, $label)) {
                return null;
            }

            return DB::table('outlet_table_orders')->insertGetId([
                'outlet_id' => $outlet->id,
                'table_label' => $label,
                'guests' => $input['guests'] ?? null,
                'customer_name' => trim((string) ($input['customer_name'] ?? '')) ?: null,
                'loyalty_customer_id' => $input['loyalty_customer_id'] ?? null,
                'status' => self::OPEN,
                'opened_by' => $request->user()->id,
                'opened_at' => now(),
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        });

        if (!$id) {
            return response()->json(['message' => "Table {$label} already has an open bill. Add to that bill instead."], 422);
        }

        return response()->json(['data' => $this->one($id), 'message' => "Table {$label} opened."], 201);
    }

    /** Moves the bill to another table, or changes the guests or the customer. */
    public function update(Request $request, int $id): JsonResponse
    {
        $outlet = Outlet::forPosUser($request->user());
        if (!$outlet) {
            return $this->notOutletStaff();
        }
        $tab = $this->openTab($outlet->id, $id);
        if (!$tab) {
            return $this->notOpen();
        }

        $validator = Validator::make($request->all(), $this->detailRules(false), $this->detailMessages());
        if ($validator->fails()) {
            return response()->json(['message' => $validator->errors()->first(), 'errors' => $validator->errors()], 422);
        }
        $input = $validator->validated();

        $changes = [];
        if (array_key_exists('table', $input)) {
            $label = trim($input['table']);
            if ($label !== $tab->table_label && $this->tableTaken($outlet->id, $label)) {
                return response()->json(['message' => "Table {$label} already has an open bill."], 422);
            }
            $changes['table_label'] = $label;
        }
        if (array_key_exists('guests', $input)) {
            $changes['guests'] = $input['guests'];
        }
        if (array_key_exists('customer_name', $input)) {
            $changes['customer_name'] = trim((string) $input['customer_name']) ?: null;
        }
        if (array_key_exists('loyalty_customer_id', $input)) {
            if ($error = $this->loyaltyError($outlet, $input['loyalty_customer_id'])) {
                return response()->json(['message' => $error], 422);
            }
            $changes['loyalty_customer_id'] = $input['loyalty_customer_id'];
        }
        if ($changes) {
            DB::table('outlet_table_orders')->where('id', $tab->id)->update($changes + ['updated_at' => now()]);
        }

        return response()->json(['data' => $this->one($tab->id), 'message' => 'Table bill updated.']);
    }

    /**
     * Adds a round of items to the table (what was just ordered). Sending the same round_ref again adds
     * nothing, so a double tap or a retry after a dropped connection doesn't serve the items twice.
     */
    public function addItems(Request $request, int $id): JsonResponse
    {
        $user = $request->user();
        $outlet = Outlet::forPosUser($user);
        if (!$outlet) {
            return $this->notOutletStaff();
        }

        $validator = Validator::make($request->all(), [
            'round_ref' => ['nullable', 'string', 'max:64', 'regex:/^[A-Za-z0-9_-]+$/'],
            'items' => ['required', 'array', 'min:1', 'max:100'],
            'items.*.inventory_item_id' => ['required', 'integer'],
            'items.*.quantity' => ['required', 'numeric', 'gt:0', 'max:100000'],
        ], [
            'items.required' => 'Add at least one item.',
            'items.min' => 'Add at least one item.',
        ]);
        if ($validator->fails()) {
            return response()->json(['message' => $validator->errors()->first(), 'errors' => $validator->errors()], 422);
        }
        $input = $validator->validated();
        $ref = $input['round_ref'] ?? null;

        try {
            $round = DB::transaction(function () use ($outlet, $user, $id, $input, $ref) {
                // Lock the outlet row so two counters can't both take the last of an item.
                Outlet::query()->whereKey($outlet->id)->lockForUpdate()->first();
                $tab = DB::table('outlet_table_orders')->where('id', $id)->where('outlet_id', $outlet->id)->lockForUpdate()->first();
                if (!$tab || $tab->status !== self::OPEN) {
                    throw new \RuntimeException('This table bill is no longer open.');
                }
                if ($ref && ($done = DB::table('outlet_table_order_lines')->where('table_order_id', $tab->id)->where('round_ref', $ref)->value('round'))) {
                    return (int) $done;
                }

                $stock = $this->stock($outlet->id)->keyBy('inventory_item_id');
                $wanted = [];
                foreach ($input['items'] as $line) {
                    $itemId = (int) $line['inventory_item_id'];
                    $wanted[$itemId] = ($wanted[$itemId] ?? 0) + (float) $line['quantity'];
                }
                foreach ($wanted as $itemId => $qty) {
                    $row = $stock->get($itemId);
                    if (!$row) {
                        throw new \RuntimeException('One of the items is not stocked at this outlet. Remove it and try again.');
                    }
                    if ((float) $row->price <= 0) {
                        throw new \RuntimeException("{$row->name} has no selling price. Ask a manager to set it in Stock before selling it.");
                    }
                    if ((float) $row->available_qty + 0.0005 < $qty) {
                        $left = rtrim(rtrim(number_format(max((float) $row->available_qty, 0), 3, '.', ''), '0'), '.');
                        throw new \RuntimeException("Only {$left} of {$row->name} left at this outlet.");
                    }
                }

                $round = (int) DB::table('outlet_table_order_lines')->where('table_order_id', $tab->id)->max('round') + 1;
                $now = now();
                foreach ($input['items'] as $line) {
                    $row = $stock->get((int) $line['inventory_item_id']);
                    DB::table('outlet_table_order_lines')->insert([
                        'table_order_id' => $tab->id,
                        'inventory_item_id' => (int) $row->inventory_item_id,
                        'item_name' => (string) $row->name,
                        'quantity' => round((float) $line['quantity'], 3),
                        'round' => $round,
                        'round_ref' => $ref,
                        'added_by' => $user->id,
                        'added_at' => $now,
                        'created_at' => $now,
                        'updated_at' => $now,
                    ]);
                }
                DB::table('outlet_table_orders')->where('id', $tab->id)->update(['updated_at' => $now]);

                return $round;
            });
        } catch (\RuntimeException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        return response()->json(['data' => $this->one($id), 'round' => $round, 'message' => "Round {$round} added."]);
    }

    /** Takes an item off the table bill. It stays on record as void, with who removed it and why. */
    public function voidLine(Request $request, int $id, int $line): JsonResponse
    {
        $user = $request->user();
        $outlet = Outlet::forPosUser($user);
        if (!$outlet) {
            return $this->notOutletStaff();
        }

        $validator = Validator::make($request->all(), [
            'reason' => ['required', 'string', 'min:3', 'max:255'],
        ], [
            'reason.required' => 'Say why the item is being removed.',
            'reason.min' => 'Say why the item is being removed.',
        ]);
        if ($validator->fails()) {
            return response()->json(['message' => $validator->errors()->first(), 'errors' => $validator->errors()], 422);
        }

        if (!$this->openTab($outlet->id, $id)) {
            return $this->notOpen();
        }
        $updated = DB::table('outlet_table_order_lines')
            ->where('id', $line)
            ->where('table_order_id', $id)
            ->whereNull('voided_at')
            ->update(['voided_at' => now(), 'voided_by' => $user->id, 'void_reason' => trim($request->input('reason')), 'updated_at' => now()]);
        if (!$updated) {
            return response()->json(['message' => 'That item is not on this table bill any more.'], 404);
        }

        return response()->json(['data' => $this->one($id), 'message' => 'Item removed from the table.']);
    }

    /** Closes a table bill with nothing on it (guests left before ordering, or every item was removed). */
    public function cancel(Request $request, int $id): JsonResponse
    {
        $user = $request->user();
        $outlet = Outlet::forPosUser($user);
        if (!$outlet) {
            return $this->notOutletStaff();
        }
        if (!$this->openTab($outlet->id, $id)) {
            return $this->notOpen();
        }
        if (DB::table('outlet_table_order_lines')->where('table_order_id', $id)->whereNull('voided_at')->exists()) {
            return response()->json(['message' => 'This table still has items on it. Take the payment, or remove the items first (with a reason).'], 422);
        }

        DB::table('outlet_table_orders')->where('id', $id)->update([
            'status' => self::CANCELLED,
            'closed_by' => $user->id,
            'closed_at' => now(),
            'cancel_reason' => trim((string) $request->input('reason', '')) ?: null,
            'updated_at' => now(),
        ]);

        return response()->json(['message' => 'Table closed.']);
    }

    /**
     * Takes the payment at the end of the meal: everything still on the table becomes one bill, paid in
     * cash, by card or both (or on a loyalty customer's credit), and the table is free again.
     */
    public function settle(Request $request, int $id): JsonResponse
    {
        $user = $request->user();
        $outlet = Outlet::forPosUser($user);
        if (!$outlet) {
            return $this->notOutletStaff();
        }

        $validator = Validator::make($request->all(), [
            'client_ref' => ['nullable', 'string', 'max:64', 'regex:/^[A-Za-z0-9_-]+$/'],
            'loyalty_customer_id' => ['nullable', 'integer'],
            'bill_discount' => ['nullable', 'numeric', 'min:0', 'max:100000000'],
            'cash' => ['nullable', 'numeric', 'min:0', 'max:100000000'],
            'card' => ['nullable', 'numeric', 'min:0', 'max:100000000'],
        ]);
        if ($validator->fails()) {
            return response()->json(['message' => $validator->errors()->first(), 'errors' => $validator->errors()], 422);
        }
        $input = $validator->validated();

        $tab = DB::table('outlet_table_orders')->where('id', $id)->where('outlet_id', $outlet->id)->first();
        if (!$tab) {
            return $this->notOpen();
        }
        // Paid already (a retry after a dropped connection): give back the same bill.
        if ($tab->status === self::BILLED && $tab->outlet_sale_id && ($sale = \App\Models\OutletSale::find($tab->outlet_sale_id))) {
            return response()->json(['data' => $this->receipt($sale, $outlet), 'message' => 'This table was already paid.']);
        }
        if ($tab->status !== self::OPEN) {
            return $this->notOpen();
        }
        if (!$this->drawerState($outlet->id)['open']) {
            return response()->json(['message' => 'Open the cash drawer before selling: count the float and enter it.'], 422);
        }

        try {
            $sale = DB::transaction(function () use ($outlet, $user, $tab, $input) {
                $locked = DB::table('outlet_table_orders')->where('id', $tab->id)->lockForUpdate()->first();
                if (!$locked || $locked->status !== self::OPEN) {
                    throw new \RuntimeException('This table bill is no longer open.');
                }
                $lines = DB::table('outlet_table_order_lines')->where('table_order_id', $tab->id)->whereNull('voided_at')->orderBy('id')->get();
                if ($lines->isEmpty()) {
                    throw new \RuntimeException('Nothing is on this table. Close the table instead.');
                }

                // The same item ordered in several rounds is one line on the printed bill.
                $items = $lines->groupBy('inventory_item_id')->map(fn ($g, $itemId) => [
                    'inventory_item_id' => (int) $itemId,
                    'quantity' => round((float) $g->sum('quantity'), 3),
                ])->values()->all();

                $sale = $this->saveSale($outlet, $user, [
                    'client_ref' => $input['client_ref'] ?? null,
                    'order_type' => 'dine_in',
                    'customer_name' => $locked->customer_name,
                    'loyalty_customer_id' => array_key_exists('loyalty_customer_id', $input) ? $input['loyalty_customer_id'] : $locked->loyalty_customer_id,
                    'note' => "Table {$locked->table_label}",
                    'bill_discount' => $input['bill_discount'] ?? 0,
                    'cash' => $input['cash'] ?? 0,
                    'card' => $input['card'] ?? 0,
                    'items' => $items,
                ], $tab->id);

                DB::table('outlet_table_orders')->where('id', $tab->id)->update([
                    'status' => self::BILLED,
                    'outlet_sale_id' => $sale->id,
                    'closed_by' => $user->id,
                    'closed_at' => now(),
                    'updated_at' => now(),
                ]);

                return $sale;
            });
        } catch (\RuntimeException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        $receipt = $this->receipt($sale, $outlet);
        $receipt['table'] = $tab->table_label;

        return response()->json(['data' => $receipt, 'message' => "Table {$tab->table_label} paid."], 201);
    }

    // ---------------------------------------------------------------------------------------------

    private function detailRules(bool $creating): array
    {
        $need = $creating ? 'required' : 'sometimes';

        return [
            'table' => [$need, 'string', 'max:20', 'regex:/\S/'],
            'guests' => ['sometimes', 'nullable', 'integer', 'min:1', 'max:500'],
            'customer_name' => ['sometimes', 'nullable', 'string', 'max:120'],
            'loyalty_customer_id' => ['sometimes', 'nullable', 'integer'],
        ];
    }

    private function detailMessages(): array
    {
        return [
            'table.required' => 'Enter the table number or name.',
            'table.regex' => 'Enter the table number or name.',
            'table.max' => 'Keep the table name to 20 characters.',
        ];
    }

    private function tableTaken(int $outletId, string $label): bool
    {
        return DB::table('outlet_table_orders')
            ->where('outlet_id', $outletId)
            ->where('status', self::OPEN)
            ->whereRaw('LOWER(table_label) = ?', [mb_strtolower($label)])
            ->exists();
    }

    private function loyaltyError(Outlet $outlet, $customerId): ?string
    {
        if (!$customerId) {
            return null;
        }
        $ok = Schema::hasTable('outlet_loyalty_customers') && DB::table('outlet_loyalty_customers')
            ->where('id', (int) $customerId)->where('outlet_id', $outlet->id)->where('status', 'active')->exists();

        return $ok ? null : 'That customer is not a loyalty customer of this outlet.';
    }

    private function openTab(int $outletId, int $id): ?object
    {
        return DB::table('outlet_table_orders')->where('id', $id)->where('outlet_id', $outletId)->where('status', self::OPEN)->first();
    }

    private function notOpen(): JsonResponse
    {
        return response()->json(['message' => 'This table bill is no longer open. It may have been paid or closed at another counter.'], 409);
    }

    private function one(int $id): ?array
    {
        return $this->present(DB::table('outlet_table_orders')->where('id', $id)->get())[0] ?? null;
    }

    /** What the screen shows for each table bill: the rounds, who added them, removed items, and the total so far. */
    private function present(Collection $tabs): array
    {
        if ($tabs->isEmpty()) {
            return [];
        }

        $lines = DB::table('outlet_table_order_lines as tl')
            ->leftJoin('inventory_items as ii', 'ii.id', '=', 'tl.inventory_item_id')
            ->whereIn('tl.table_order_id', $tabs->pluck('id'))
            ->orderBy('tl.round')
            ->orderBy('tl.id')
            ->selectRaw('tl.*, ii.code, ii.unit,
                CASE WHEN COALESCE(ii.sell_price,0) > 0 THEN ii.sell_price ELSE COALESCE(ii.unit_price,0) END as price')
            ->get()
            ->groupBy('table_order_id');

        $userIds = $tabs->pluck('opened_by')
            ->merge($lines->flatten(1)->pluck('added_by'))
            ->merge($lines->flatten(1)->pluck('voided_by'))
            ->filter()->unique()->values();
        $names = $this->staffNames($tabs->first()->outlet_id, $userIds->all());

        $loyalty = Schema::hasTable('outlet_loyalty_customers')
            ? DB::table('outlet_loyalty_customers')->whereIn('id', $tabs->pluck('loyalty_customer_id')->filter()->all())->get(['id', 'name', 'phone', 'points_balance'])->keyBy('id')
            : collect();

        return $tabs->map(function ($tab) use ($lines, $names, $loyalty) {
            $own = $lines->get($tab->id, collect());
            $active = $own->whereNull('voided_at');
            $customer = $tab->loyalty_customer_id ? $loyalty->get($tab->loyalty_customer_id) : null;

            return [
                'id' => (int) $tab->id,
                'table' => $tab->table_label,
                'guests' => $tab->guests !== null ? (int) $tab->guests : null,
                'customer_name' => $customer->name ?? $tab->customer_name,
                'customer' => $customer ? ['id' => (int) $customer->id, 'name' => $customer->name, 'phone' => $customer->phone, 'points' => (float) $customer->points_balance] : null,
                'status' => $tab->status,
                'opened_at' => $tab->opened_at ? \Illuminate\Support\Carbon::parse($tab->opened_at)->toIso8601String() : null,
                'opened_by' => $names[$tab->opened_by ?? ''] ?? null,
                'rounds' => (int) $own->max('round'),
                'items' => round((float) $active->sum('quantity'), 3),
                'total' => round($active->sum(fn ($l) => round((float) $l->price, 2) * (float) $l->quantity), 2),
                'lines' => $own->map(fn ($l) => [
                    'id' => (int) $l->id,
                    'item_id' => (int) $l->inventory_item_id,
                    'name' => $l->item_name,
                    'code' => $l->code,
                    'unit' => $l->unit,
                    'quantity' => (float) $l->quantity,
                    'price' => round((float) $l->price, 2),
                    'round' => (int) $l->round,
                    'added_at' => $l->added_at ? \Illuminate\Support\Carbon::parse($l->added_at)->toIso8601String() : null,
                    'added_by' => $names[$l->added_by ?? ''] ?? null,
                    'voided' => $l->voided_at !== null,
                    'voided_by' => $l->voided_by ? ($names[$l->voided_by] ?? null) : null,
                    'void_reason' => $l->void_reason,
                ])->values(),
            ];
        })->values()->all();
    }

    /** Cashier names where the user is a cashier here, otherwise the login's name. */
    private function staffNames(int $outletId, array $userIds): array
    {
        if (!$userIds) {
            return [];
        }
        $names = User::query()->whereIn('id', $userIds)->pluck('name', 'id')->all();
        if (Schema::hasTable('outlet_cashiers')) {
            foreach (DB::table('outlet_cashiers')->where('outlet_id', $outletId)->whereIn('user_id', $userIds)->pluck('name', 'user_id') as $uid => $name) {
                $names[$uid] = $name;
            }
        }

        return $names;
    }
}
