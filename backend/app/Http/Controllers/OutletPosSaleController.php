<?php

namespace App\Http\Controllers;

use App\Models\Outlet;
use App\Models\OutletSale;
use App\Models\OutletSaleItem;
use App\Models\User;
use App\Support\SalesPolicy;
use App\Support\UserAccess;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;

/**
 * Selling at the outlet counter (/outlet-pos, New sale): what the outlet can sell, and saving a bill.
 *
 * Prices always come from the system, never from the screen. Cashiers can give a discount up to the
 * company's limit (Settings → sales policy); a manager can give more. A bill can be paid in cash, by
 * card or both; only the cash part goes into the drawer. Anything left unpaid is credit, which is
 * allowed only for a loyalty customer.
 */
class OutletPosSaleController extends Controller
{
    private const LOYALTY_POINT_RATE = 0.01; // 1 point per Rs 100, as elsewhere in the outlet POS

    /** Items this outlet holds (everything sent to it), with price, stock and category; the drawer; the rules. */
    public function catalog(Request $request): JsonResponse
    {
        $user = $request->user();
        $outlet = Outlet::forPosUser($user);
        if (!$outlet) {
            return $this->notOutletStaff();
        }

        $items = $this->stock($outlet->id)->map(fn ($r) => [
            'id' => (int) $r->inventory_item_id,
            'code' => (string) ($r->code ?? ''),
            'name' => (string) $r->name,
            'unit' => $r->unit,
            'category' => trim((string) ($r->category ?? '')) ?: 'Other',
            'price' => round((float) $r->price, 2),
            'available' => round((float) $r->available_qty, 3),
        ])->values();

        return response()->json([
            'data' => [
                'items' => $items,
                'categories' => $items->pluck('category')->unique()->sort(SORT_NATURAL | SORT_FLAG_CASE)->values(),
                'drawer' => $this->drawerState($outlet->id),
                'rules' => [
                    'max_discount_percent' => SalesPolicy::maxDiscountPercent(),
                    'can_approve_discounts' => UserAccess::isManager($user),
                ],
                'outlet' => $outlet->only(['id', 'name', 'code', 'address', 'phone']),
            ],
        ]);
    }

    /**
     * The outlet's stock (/outlet-pos, Stock): every item it holds with the selling price and what's
     * available to sell, plus how that was worked out (received, sold, on open tables) and what is
     * still on the way from the factory.
     */
    public function stockList(Request $request): JsonResponse
    {
        $outlet = Outlet::forPosUser($request->user());
        if (!$outlet) {
            return $this->notOutletStaff();
        }

        // Sent by the factory but not checked in yet: not sellable, shown so staff know it's coming.
        $incoming = \App\Models\StockTransfer::tracksReceiving()
            ? DB::table('stock_transfers')->where('outlet_id', $outlet->id)->where('status', \App\Models\StockTransfer::PENDING)
                ->groupBy('inventory_item_id')->selectRaw('inventory_item_id, SUM(quantity) as qty')->pluck('qty', 'inventory_item_id')
            : collect();

        $items = $this->stock($outlet->id)->map(function ($r) use ($incoming) {
            $available = round((float) $r->available_qty, 3);
            $minimum = round((float) $r->minimum_qty, 3);
            $price = round((float) $r->price, 2);

            return [
                'id' => (int) $r->inventory_item_id,
                'code' => (string) ($r->code ?? ''),
                'name' => (string) $r->name,
                'unit' => $r->unit,
                'category' => trim((string) ($r->category ?? '')) ?: 'Other',
                'price' => $price,
                'available' => $available,
                'received' => round((float) $r->received_qty, 3),
                'sold' => round((float) $r->sold_qty, 3),
                'on_tables' => round((float) $r->table_qty, 3),
                'incoming' => round((float) ($incoming[$r->inventory_item_id] ?? 0), 3),
                'minimum' => $minimum,
                'value' => round(max($available, 0) * $price, 2),
                'state' => $available <= 0.0005 ? 'out' : ($minimum > 0 && $available <= $minimum ? 'low' : 'ok'),
            ];
        })->values();

        return response()->json([
            'data' => [
                'items' => $items,
                'categories' => $items->pluck('category')->unique()->sort(SORT_NATURAL | SORT_FLAG_CASE)->values(),
                'summary' => [
                    'items' => $items->count(),
                    'in_stock' => $items->where('state', '!=', 'out')->count(),
                    'low' => $items->where('state', 'low')->count(),
                    'out' => $items->where('state', 'out')->count(),
                    'value' => round($items->sum('value'), 2),
                    'incoming' => $items->where('incoming', '>', 0)->count(),
                ],
                'generated_at' => now()->toIso8601String(),
            ],
        ]);
    }

    /** Saves a bill and returns it ready to print. Sending the same client_ref again returns the saved bill. */
    public function sell(Request $request): JsonResponse
    {
        $user = $request->user();
        $outlet = Outlet::forPosUser($user);
        if (!$outlet) {
            return $this->notOutletStaff();
        }

        $validator = Validator::make($request->all(), [
            'client_ref' => ['nullable', 'string', 'max:64', 'regex:/^[A-Za-z0-9_-]+$/'],
            'order_type' => ['nullable', Rule::in(['dine_in', 'takeaway', 'delivery'])],
            'customer_name' => ['nullable', 'string', 'max:120'],
            'loyalty_customer_id' => ['nullable', 'integer'],
            'note' => ['nullable', 'string', 'max:255'],
            'bill_discount' => ['nullable', 'numeric', 'min:0', 'max:100000000'],
            'cash' => ['nullable', 'numeric', 'min:0', 'max:100000000'],
            'card' => ['nullable', 'numeric', 'min:0', 'max:100000000'],
            'items' => ['required', 'array', 'min:1', 'max:200'],
            'items.*.inventory_item_id' => ['required', 'integer'],
            'items.*.quantity' => ['required', 'numeric', 'gt:0', 'max:100000'],
            'items.*.discount_percent' => ['nullable', 'numeric', 'min:0', 'max:100'],
        ], [
            'items.required' => 'Add at least one item to the bill.',
            'items.min' => 'Add at least one item to the bill.',
        ]);
        if ($validator->fails()) {
            return response()->json(['message' => $validator->errors()->first(), 'errors' => $validator->errors()], 422);
        }
        $input = $validator->validated();
        $clientRef = $input['client_ref'] ?? null;

        if ($clientRef && ($existing = $this->findByRef($outlet->id, $clientRef))) {
            return response()->json(['data' => $this->receipt($existing, $outlet), 'message' => 'This bill was already saved.']);
        }

        if (!$this->drawerState($outlet->id)['open']) {
            return response()->json(['message' => "Open the cash drawer before selling: count the float and enter it."], 422);
        }

        try {
            $sale = DB::transaction(fn () => $this->saveSale($outlet, $user, $input));
        } catch (\RuntimeException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        } catch (\Illuminate\Database\QueryException $e) {
            // The same bill arrived twice at the same moment: the second one hits the unique key.
            if ($clientRef && ($existing = $this->findByRef($outlet->id, $clientRef))) {
                return response()->json(['data' => $this->receipt($existing, $outlet), 'message' => 'This bill was already saved.']);
            }
            throw $e;
        }

        return response()->json(['data' => $this->receipt($sale, $outlet), 'message' => 'Bill saved.'], 201);
    }

    protected function saveSale(Outlet $outlet, User $user, array $input, ?int $exceptTable = null): OutletSale
    {
        $canApprove = UserAccess::isManager($user);
        $maxPercent = SalesPolicy::maxDiscountPercent();

        // Lock the outlet row so two counters can't both sell the last of an item.
        Outlet::query()->whereKey($outlet->id)->lockForUpdate()->first();
        $stock = $this->stock($outlet->id, $exceptTable)->keyBy('inventory_item_id');

        $wanted = [];
        foreach ($input['items'] as $line) {
            $id = (int) $line['inventory_item_id'];
            $wanted[$id] = ($wanted[$id] ?? 0) + (float) $line['quantity'];
        }
        foreach ($wanted as $id => $qty) {
            $row = $stock->get($id);
            if (!$row) {
                throw new \RuntimeException('One of the items is not stocked at this outlet. Remove it and try again.');
            }
            if ((float) $row->available_qty + 0.0005 < $qty) {
                $left = rtrim(rtrim(number_format(max((float) $row->available_qty, 0), 3, '.', ''), '0'), '.');
                throw new \RuntimeException("Only {$left} of {$row->name} left at this outlet.");
            }
        }

        $lines = [];
        $subtotal = 0.0;
        $totalQty = 0.0;
        foreach ($input['items'] as $line) {
            $row = $stock->get((int) $line['inventory_item_id']);
            $price = round((float) $row->price, 2);
            if ($price <= 0) {
                throw new \RuntimeException("{$row->name} has no selling price. Ask a manager to set it in Stock before selling it.");
            }
            $percent = (float) ($line['discount_percent'] ?? 0);
            if ($percent - $maxPercent > 0.0001 && !$canApprove) {
                throw new \RuntimeException("The discount on {$row->name} is more than {$maxPercent}%. Ask a manager to give a bigger discount.");
            }
            $qty = round((float) $line['quantity'], 3);
            $off = round($price * $percent / 100, 2);
            $net = round($price - $off, 2);
            $total = round($net * $qty, 2);

            $lines[] = [
                'inventory_item_id' => (int) $row->inventory_item_id,
                'item_code' => (string) ($row->code ?? ''),
                'item_name' => (string) $row->name,
                'unit' => (string) ($row->unit ?? ''),
                'issue_type' => 'retail',
                'discount_amount' => $off,
                'quantity' => $qty,
                'unit_price' => $net,
                'line_total' => $total,
            ];
            $subtotal += $total;
            $totalQty += $qty;
        }
        $subtotal = round($subtotal, 2);

        $billDiscount = round(min((float) ($input['bill_discount'] ?? 0), $subtotal), 2);
        if (!$canApprove && $billDiscount - round($subtotal * $maxPercent / 100, 2) > 0.004) {
            throw new \RuntimeException("The bill discount is more than {$maxPercent}% of the bill. Ask a manager to give a bigger discount.");
        }
        $total = round($subtotal - $billDiscount, 2);

        $card = round((float) ($input['card'] ?? 0), 2);
        $tendered = round((float) ($input['cash'] ?? 0), 2);
        if ($card - $total > 0.004) {
            throw new \RuntimeException('The card amount is more than the bill.');
        }
        $cash = round(min($tendered, $total - $card), 2);
        $paid = round($cash + $card, 2);
        $balance = round(max($total - $paid, 0), 2);

        $loyalty = null;
        if (!empty($input['loyalty_customer_id'])) {
            $loyalty = Schema::hasTable('outlet_loyalty_customers')
                ? DB::table('outlet_loyalty_customers')
                    ->where('id', (int) $input['loyalty_customer_id'])
                    ->where('outlet_id', $outlet->id)
                    ->where('status', 'active')
                    ->lockForUpdate()
                    ->first()
                : null;
            if (!$loyalty) {
                throw new \RuntimeException('That customer is not a loyalty customer of this outlet.');
            }
        }
        if ($balance > 0.004 && !$loyalty) {
            throw new \RuntimeException('The bill is not fully paid. Take the rest in cash or card, or choose a loyalty customer to put it on credit.');
        }

        $points = $loyalty ? round($total * self::LOYALTY_POINT_RATE, 2) : 0;
        $paymentType = $card > 0 && $card >= $cash ? 'card' : 'cash';

        $sale = OutletSale::create(array_filter([
            'sale_number' => 'OPS' . now()->format('YmdHis') . strtoupper(substr(md5(uniqid('', true)), 0, 4)),
            'outlet_id' => $outlet->id,
            'sold_by' => $user->id,
            'sale_date' => now(),
            'customer_name' => $loyalty->name ?? (trim((string) ($input['customer_name'] ?? '')) ?: null),
            'loyalty_customer_id' => $loyalty?->id,
            'total_quantity' => $totalQty,
            'total_amount' => $total,
            'discount_amount' => $billDiscount,
            'paid_amount' => $paid,
            'payment_type' => $paymentType,
            'order_type' => $input['order_type'] ?? 'takeaway',
            'cash_amount' => $cash,
            'card_amount' => $card,
            'cash_tendered' => $tendered,
            'client_ref' => $input['client_ref'] ?? null,
            'balance_amount' => $balance,
            'loyalty_points_awarded' => $points,
            'notes' => $input['note'] ?? null,
            'status' => Schema::hasColumn('outlet_sales', 'status') ? 'exact_invoice' : null,
        ], fn ($v) => $v !== null));

        foreach ($lines as $line) {
            OutletSaleItem::create($line + ['outlet_sale_id' => $sale->id]);
        }

        // Only the cash part goes into the drawer; card money goes to the bank.
        if ($cash > 0 && Schema::hasTable('outlet_cash_drawers')) {
            $now = now();
            $note = sprintf('Cash sale %s (+%.2f)', $sale->sale_number, $cash);
            $updated = DB::table('outlet_cash_drawers')->where('outlet_id', $outlet->id)->update([
                'balance' => DB::raw('balance + ' . number_format($cash, 2, '.', '')),
                'last_set_by' => $user->id,
                'last_set_at' => $now,
                'note' => $note,
                'updated_at' => $now,
            ]);
            if (!$updated) {
                DB::table('outlet_cash_drawers')->insert([
                    'outlet_id' => $outlet->id, 'balance' => $cash, 'last_set_by' => $user->id,
                    'last_set_at' => $now, 'note' => $note, 'created_at' => $now, 'updated_at' => $now,
                ]);
            }
        }

        if ($loyalty) {
            DB::table('outlet_loyalty_customers')->where('id', $loyalty->id)->update([
                'points_balance' => (float) ($loyalty->points_balance ?? 0) + $points,
                'total_visits' => (int) ($loyalty->total_visits ?? 0) + 1,
                'total_spent' => (float) ($loyalty->total_spent ?? 0) + $total,
                'updated_at' => now(),
            ]);
        }

        return $sale;
    }

    /** What the receipt and the screen need about a saved bill. */
    protected function receipt(OutletSale $sale, Outlet $outlet): array
    {
        $sale->loadMissing('items', 'soldByUser:id,name');
        $cashier = $outlet->cashiers()->where('user_id', $sale->sold_by)->first();
        $tendered = (float) ($sale->cash_tendered ?? $sale->cash_amount ?? 0);

        return [
            'id' => $sale->id,
            'number' => $sale->sale_number,
            'sold_at' => $sale->sale_date?->toIso8601String(),
            'order_type' => $sale->order_type,
            'customer' => $sale->customer_name ?: 'Walk-in',
            'cashier' => $cashier->name ?? $sale->soldByUser?->name,
            'counter' => $cashier?->counter_name,
            'outlet' => $outlet->only(['name', 'code', 'address', 'phone']),
            'items' => $sale->items->map(fn ($i) => [
                'code' => $i->item_code,
                'name' => $i->item_name,
                'quantity' => (float) $i->quantity,
                'price' => round((float) $i->unit_price + (float) $i->discount_amount, 2),
                'discount' => (float) $i->discount_amount,
                'amount' => (float) $i->line_total,
            ])->values(),
            'subtotal' => round((float) $sale->total_amount + (float) $sale->discount_amount, 2),
            'bill_discount' => (float) $sale->discount_amount,
            'total' => (float) $sale->total_amount,
            'cash' => (float) ($sale->cash_amount ?? 0),
            'card' => (float) ($sale->card_amount ?? 0),
            'tendered' => $tendered,
            'change' => round(max($tendered - (float) ($sale->cash_amount ?? 0), 0), 2),
            'credit' => (float) $sale->balance_amount,
            'points' => (float) ($sale->loyalty_points_awarded ?? 0),
        ];
    }

    protected function findByRef(int $outletId, string $ref): ?OutletSale
    {
        if (!Schema::hasColumn('outlet_sales', 'client_ref')) {
            return null;
        }

        return OutletSale::query()->where('outlet_id', $outletId)->where('client_ref', $ref)->first();
    }

    /** Today's drawer: open for selling, not opened yet, or closed for the day. */
    protected function drawerState(int $outletId): array
    {
        if (!Schema::hasTable('outlet_cash_drawer_sessions')) {
            return ['open' => true, 'status' => 'not_used', 'opening_balance' => 0];
        }
        $session = DB::table('outlet_cash_drawer_sessions')
            ->where('outlet_id', $outletId)
            ->whereDate('session_date', now()->toDateString())
            ->first();

        return [
            'open' => $session && $session->status === 'open',
            'status' => $session->status ?? 'not_opened',
            'opening_balance' => (float) ($session->opening_balance ?? 0),
        ];
    }

    /** Everything sent to the outlet less what it has sold, with the selling price. */
    protected function stock(int $outletId, ?int $exceptTable = null)
    {
        // Only stock the outlet has received counts; transfers still on the way don't.
        $transferred = \App\Models\StockTransfer::onlyReceived(DB::table('stock_transfers')->where('outlet_id', $outletId))
            ->groupBy('inventory_item_id')
            ->selectRaw('inventory_item_id, COALESCE(SUM(' . \App\Models\StockTransfer::receivedQuantitySql() . '),0) as transferred_qty');

        $sold = DB::table('outlet_sale_items as osi')
            ->join('outlet_sales as os', 'os.id', '=', 'osi.outlet_sale_id')
            ->where('os.outlet_id', $outletId)
            ->groupBy('osi.inventory_item_id')
            ->selectRaw('osi.inventory_item_id, COALESCE(SUM(osi.quantity),0) as sold_qty');

        // Items already served on open table bills are taken too, though not paid for yet.
        // $exceptTable leaves out the table being billed, whose items are about to become the sale.
        $onTables = Schema::hasTable('outlet_table_order_lines')
            ? DB::table('outlet_table_order_lines as tl')
                ->join('outlet_table_orders as tbo', 'tbo.id', '=', 'tl.table_order_id')
                ->where('tbo.outlet_id', $outletId)
                ->where('tbo.status', 'open')
                ->whereNull('tl.voided_at')
                ->when($exceptTable, fn ($q) => $q->where('tbo.id', '!=', $exceptTable))
                ->groupBy('tl.inventory_item_id')
                ->selectRaw('tl.inventory_item_id, COALESCE(SUM(tl.quantity),0) as table_qty')
            : null;

        // Leftovers sent back to the factory are no longer here.
        $returned = \App\Models\OutletStockReturn::returnedSub($outletId);
        $returnedQty = $returned ? 'COALESCE(rt.returned_qty,0)' : '0';

        $category = Schema::hasColumn('inventory_items', 'category') ? 'ii.category' : 'NULL';
        $hasStatus = Schema::hasColumn('inventory_items', 'status');
        $tableQty = $onTables ? 'COALESCE(tb.table_qty,0)' : '0';
        $minimum = Schema::hasColumn('inventory_items', 'minimum_stock') ? 'COALESCE(ii.minimum_stock,0)' : '0';

        return DB::query()
            ->fromSub($transferred, 'tr')
            ->join('inventory_items as ii', 'tr.inventory_item_id', '=', 'ii.id')
            ->leftJoinSub($sold, 'sd', fn ($j) => $j->on('sd.inventory_item_id', '=', 'tr.inventory_item_id'))
            ->when($onTables, fn ($q) => $q->leftJoinSub($onTables, 'tb', fn ($j) => $j->on('tb.inventory_item_id', '=', 'tr.inventory_item_id')))
            ->when($returned, fn ($q) => $q->leftJoinSub($returned, 'rt', fn ($j) => $j->on('rt.inventory_item_id', '=', 'tr.inventory_item_id')))
            ->when($hasStatus, fn ($q) => $q->where(fn ($w) => $w->whereNull('ii.status')->orWhere('ii.status', '!=', 'inactive')))
            ->selectRaw("tr.inventory_item_id, ii.name, ii.code, ii.unit, {$category} as category, {$minimum} as minimum_qty,
                CASE WHEN COALESCE(ii.sell_price,0) > 0 THEN ii.sell_price ELSE COALESCE(ii.unit_price,0) END as price,
                tr.transferred_qty as received_qty, COALESCE(sd.sold_qty,0) as sold_qty, {$tableQty} as table_qty, {$returnedQty} as returned_qty,
                (tr.transferred_qty - COALESCE(sd.sold_qty,0) - {$tableQty} - {$returnedQty}) as available_qty")
            ->orderBy('ii.name')
            ->get();
    }

    /**
     * The outlet a report is about: the signed-in outlet's own, or (for the ERP's outlet overview, which sets
     * it on the request itself after checking access) the outlet chosen there. A client can't set it: request
     * attributes aren't taken from input.
     */
    protected function reportOutlet(Request $request): ?Outlet
    {
        $chosen = $request->attributes->get('report_outlet');

        return $chosen instanceof Outlet ? $chosen : Outlet::forPosUser($request->user());
    }

    protected function notOutletStaff(): JsonResponse
    {
        return response()->json([
            'message' => "This login doesn't belong to an active outlet. Sign in with the outlet's login or a cashier login.",
        ], 403);
    }
}
