<?php

namespace App\Http\Controllers;

use App\Models\Outlet;
use App\Models\OutletStockReturn;
use App\Models\StockTransfer;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Validator;

/**
 * The outlet's balance sheet (/outlet-pos, Reports → Balance sheet; also in the ERP's outlet view):
 * what the outlet holds and what it owes at the end of a day, optionally against another day.
 *
 * Holds:
 *  - cash in the drawer: the closing count less what was handed to head office (or, for a drawer that is open
 *    now, what should be in it)
 *  - cash on its way to head office: handed over but not accepted yet
 *  - stock: what was received, less sold and sent back, by that day. Valued at cost for a company-owned
 *    outlet; for a franchise at the outlet price it paid (sell price less its discount)
 *  - money customers owe: bills left on credit
 *  - (franchise) credit due for returns the factory has counted in but not yet set against invoices, and
 *    returns still waiting to be counted
 * Owes (franchise on credit terms only):
 *  - deliveries invoiced at the outlet price, less return credits. Payments to the factory are not recorded
 *    in the system yet, so this is the gross amount; it says so.
 * Net position = holds − owes. For a company-owned outlet this is what head office has tied up there.
 */
class OutletPosBalanceSheetController extends OutletPosSaleController
{
    public function index(Request $request): JsonResponse
    {
        $outlet = $this->reportOutlet($request);
        if (!$outlet) {
            return $this->notOutletStaff();
        }

        $validator = Validator::make($request->all(), [
            'as_at' => 'nullable|date_format:Y-m-d|before_or_equal:today',
            'compare' => 'nullable|date_format:Y-m-d|before_or_equal:today',
        ], ['as_at.before_or_equal' => "That day hasn't happened yet.", 'compare.before_or_equal' => "That day hasn't happened yet."]);
        if ($validator->fails()) {
            return response()->json(['message' => $validator->errors()->first(), 'errors' => $validator->errors()], 422);
        }
        $f = $validator->validated();
        $asAt = Carbon::parse($f['as_at'] ?? now()->toDateString());
        $compare = !empty($f['compare']) ? Carbon::parse($f['compare']) : null;

        $now = $this->position($outlet, $asAt);
        $before = $compare ? $this->position($outlet, $compare) : null;

        $franchise = $outlet->isFranchise();
        $line = fn (string $key, string $label, ?string $note = null) => [
            'key' => $key, 'label' => $label, 'note' => $note,
            'amount' => $now['lines'][$key], 'compare' => $before ? $before['lines'][$key] : null,
        ];
        $assets = array_values(array_filter([
            $line('drawer_cash', 'Cash in the drawer', $now['notes']['drawer']),
            $line('cash_in_transit', 'Cash handed to head office, not accepted yet'),
            $line('stock', $franchise ? 'Stock on hand (at outlet price)' : 'Stock on hand (at cost)', count($now['stock']) . ' items · ' . $this->qty($now['totals']['stock_units']) . ' units'),
            $line('customer_credit', 'Owed by customers (bills on credit)', $now['totals']['credit_bills'] ? $now['totals']['credit_bills'] . ' bills' : null),
            $franchise ? $line('return_credit_pending', 'Returns waiting for the factory to count (credit due)') : null,
            $franchise && $now['lines']['factory_credit'] > 0 ? $line('factory_credit', 'Credit balance with the factory') : null,
        ]));
        $liabilities = $franchise ? [
            $line('owed_to_factory', 'Owed to the factory for deliveries', $outlet->payment_terms === 'credit'
                ? "Credit terms, {$outlet->credit_days} days · invoiced less return credits; payments to the factory aren't recorded in the system"
                : 'Pays on delivery, so nothing is carried'),
        ] : [];
        $total = fn (array $lines, string $k) => round((float) collect($lines)->sum($k), 2);
        $assetTotal = $total($assets, 'amount');
        $liabilityTotal = $total($liabilities, 'amount');

        return response()->json(['data' => [
            'report' => 'balance',
            'as_at' => $asAt->toDateString(),
            'compare' => $compare?->toDateString(),
            'outlet' => [
                'name' => $outlet->name, 'code' => $outlet->code, 'business_model' => $outlet->business_model,
                'discount_percent' => $outlet->supplyDiscount(), 'payment_terms' => $outlet->payment_terms, 'credit_days' => $outlet->credit_days,
            ],
            'generated_at' => now()->toIso8601String(),
            'assets' => ['lines' => $assets, 'total' => $assetTotal, 'compare' => $before ? $total($assets, 'compare') : null],
            'liabilities' => ['lines' => $liabilities, 'total' => $liabilityTotal, 'compare' => $before ? $total($liabilities, 'compare') : null],
            'net' => [
                'label' => $franchise ? 'Net position of the franchise' : 'Head office investment in the outlet',
                'amount' => round($assetTotal - $liabilityTotal, 2),
                'compare' => $before ? round($total($assets, 'compare') - $total($liabilities, 'compare'), 2) : null,
            ],
            'memo' => [
                ['label' => 'Stock at sell price', 'amount' => $now['totals']['stock_sell'], 'compare' => $before['totals']['stock_sell'] ?? null],
                ['label' => 'Stock on the way from the factory (not received yet)', 'amount' => $now['totals']['incoming_value'], 'compare' => $before['totals']['incoming_value'] ?? null],
                ['label' => $franchise ? 'Returns waiting for the factory (at outlet price)' : 'Returns waiting for the factory (at cost)', 'amount' => $now['totals']['returns_pending_value'], 'compare' => $before['totals']['returns_pending_value'] ?? null],
                ...($franchise && $outlet->payment_terms === 'credit' ? [['label' => 'Invoices past their due date (before payments)', 'amount' => $now['totals']['overdue'], 'compare' => $before['totals']['overdue'] ?? null]] : []),
            ],
            'stock' => $now['stock'],
            'customers' => $now['customers'],
            'drawer' => $now['drawer'],
            'factory' => $franchise ? $now['factory'] : null,
        ]]);
    }

    /** Everything at the end of one day (or now, for today). */
    private function position(Outlet $outlet, Carbon $day): array
    {
        $end = $day->isToday() ? now() : $day->copy()->endOfDay();
        $franchise = $outlet->isFranchise();

        // ---- stock, item by item
        $received = $this->receivedLines($outlet->id, $end);
        $inQty = $received->groupBy('item')->map(fn ($g) => (float) $g->sum('qty'));
        $sold = DB::table('outlet_sale_items as osi')->join('outlet_sales as os', 'os.id', '=', 'osi.outlet_sale_id')
            ->where('os.outlet_id', $outlet->id)->where('os.sale_date', '<=', $end)
            ->groupBy('osi.inventory_item_id')->selectRaw('osi.inventory_item_id as item, SUM(osi.quantity) as qty')->pluck('qty', 'item');
        $returns = $this->returnLines($outlet->id, $end);
        $backQty = $returns->groupBy('item')->map(fn ($g) => (float) $g->sum('quantity'));

        $ids = $inQty->keys()->merge($sold->keys())->merge($backQty->keys())->unique()->values();
        $items = DB::table('inventory_items')->whereIn('id', $ids)->get(array_values(array_filter(['id', 'name', 'code', 'unit', 'sell_price', 'unit_price',
            Schema::hasColumn('inventory_items', 'purchase_price') ? 'purchase_price' : null])))->keyBy('id');
        $cost = function ($it) use ($outlet, $franchise) {
            if (!$it) {
                return 0.0;
            }
            if ($franchise) {
                return $outlet->supplyPrice((float) ($it->sell_price ?? 0));
            }
            $c = (float) ($it->unit_price ?? 0);

            return $c > 0 ? $c : (float) ($it->purchase_price ?? 0);
        };

        $stock = $ids->map(function ($id) use ($items, $inQty, $sold, $backQty, $cost) {
            $it = $items[$id] ?? null;
            $q = round((float) ($inQty[$id] ?? 0) - (float) ($sold[$id] ?? 0) - (float) ($backQty[$id] ?? 0), 3);
            $unit = $cost($it);

            return [
                'id' => (int) $id, 'name' => $it->name ?? ('Item #' . $id), 'code' => $it->code ?? null, 'unit' => $it->unit ?? null,
                'quantity' => $q, 'unit_value' => round($unit, 2), 'value' => round(max($q, 0) * $unit, 2),
                'sell_value' => round(max($q, 0) * (float) ($it->sell_price ?? 0), 2),
            ];
        })->filter(fn ($r) => abs($r['quantity']) > 0.0005)->sortByDesc('value')->values();

        // ---- cash
        $drawer = $this->drawer($outlet->id, $day);
        $inTransit = Schema::hasTable('outlet_cash_drawer_transfers')
            ? round((float) DB::table('outlet_cash_drawer_transfers')->where('outlet_id', $outlet->id)->where('requested_at', '<=', $end)
                ->where(fn ($w) => $w->where('status', 'pending')->orWhere(fn ($x) => $x->whereIn('status', ['accepted', 'rejected'])->where('updated_at', '>', $end)))
                ->sum('amount'), 2)
            : 0.0;

        // ---- customers on credit (there is no way to collect a credit bill yet, so all of it is still owed)
        $credit = Schema::hasColumn('outlet_sales', 'balance_amount')
            ? DB::table('outlet_sales')->where('outlet_id', $outlet->id)->where('sale_date', '<=', $end)->where('balance_amount', '>', 0)
                ->when(Schema::hasColumn('outlet_sales', 'status'), fn ($q) => $q->where(fn ($w) => $w->whereNull('status')->orWhere('status', '!=', 'cancelled')))
                ->get(['id', 'sale_number', 'sale_date', 'customer_name', 'balance_amount'])
            : collect();
        $customers = $credit->groupBy(fn ($s) => trim((string) $s->customer_name) ?: 'Walk-in customer')->map(fn ($g, $name) => [
            'name' => (string) $name, 'bills' => $g->count(), 'amount' => round((float) $g->sum('balance_amount'), 2),
            'oldest' => Carbon::parse($g->min('sale_date'))->toDateString(),
        ])->sortByDesc('amount')->values();

        // ---- the factory
        $returnValue = fn ($l, $qty) => $franchise ? $qty * (float) $l->unit_price : $qty * $cost($items[$l->item] ?? null);
        $pendingReturns = $returns->filter(fn ($l) => $l->pending_at_end);
        $countedReturns = $returns->reject(fn ($l) => $l->pending_at_end);
        $invoiced = $franchise && $outlet->payment_terms === 'credit' ? (float) $received->sum(fn ($l) => $l->qty * $l->price) : 0.0;
        $credited = $franchise && $outlet->payment_terms === 'credit' ? (float) $countedReturns->sum(fn ($l) => (float) $l->received_quantity * (float) $l->unit_price) : 0.0;
        $owed = round($invoiced - $credited, 2);
        $overdue = $franchise && $outlet->payment_terms === 'credit'
            ? round((float) $received->filter(fn ($l) => $l->at->copy()->addDays((int) $outlet->credit_days)->lt($end))->sum(fn ($l) => $l->qty * $l->price), 2)
            : 0.0;

        $incoming = StockTransfer::tracksReceiving()
            ? DB::table('stock_transfers as st')->leftJoin('inventory_items as ii', 'ii.id', '=', 'st.inventory_item_id')
                ->where('st.outlet_id', $outlet->id)->where('st.created_at', '<=', $end)
                ->where(fn ($w) => $w->where('st.status', StockTransfer::PENDING)->orWhere(fn ($x) => $x->whereNotNull('st.received_at')->where('st.received_at', '>', $end)))
                ->get(['st.quantity', 'st.unit_price', 'ii.sell_price', 'ii.unit_price as cost', 'ii.purchase_price'])
            : collect();
        $incomingValue = round((float) $incoming->sum(fn ($t) => (float) $t->quantity * ($franchise
            ? ((float) $t->unit_price > 0 ? (float) $t->unit_price : $outlet->supplyPrice((float) $t->sell_price))
            : ((float) $t->cost > 0 ? (float) $t->cost : (float) ($t->purchase_price ?? 0)))), 2);

        return [
            'lines' => [
                'drawer_cash' => $drawer['amount'],
                'cash_in_transit' => $inTransit,
                'stock' => round((float) $stock->sum('value'), 2),
                'customer_credit' => round((float) $credit->sum('balance_amount'), 2),
                'return_credit_pending' => $franchise ? round((float) $pendingReturns->sum(fn ($l) => $returnValue($l, (float) $l->quantity)), 2) : 0.0,
                'factory_credit' => $owed < 0 ? round(-$owed, 2) : 0.0,
                'owed_to_factory' => max($owed, 0.0),
            ],
            'notes' => ['drawer' => $drawer['note']],
            'totals' => [
                'stock_units' => round((float) $stock->sum(fn ($r) => max($r['quantity'], 0)), 3),
                'stock_sell' => round((float) $stock->sum('sell_value'), 2),
                'credit_bills' => $credit->count(),
                'incoming_value' => $incomingValue,
                'returns_pending_value' => round((float) $pendingReturns->sum(fn ($l) => $returnValue($l, (float) $l->quantity)), 2),
                'overdue' => $overdue,
            ],
            'stock' => $stock->all(),
            'customers' => $customers->all(),
            'drawer' => $drawer,
            'factory' => ['invoiced' => round($invoiced, 2), 'credited' => round($credited, 2), 'owed' => $owed, 'overdue' => $overdue, 'terms' => $outlet->payment_terms, 'credit_days' => $outlet->credit_days],
        ];
    }

    /** Cash in the drawer at the end of the day: the last count less what was handed over, or the expected cash if it is open. */
    private function drawer(int $outletId, Carbon $day): array
    {
        $empty = ['amount' => 0.0, 'note' => 'The drawer has never been opened', 'date' => null, 'status' => null, 'counted' => null, 'handed_over' => 0.0];
        if (!Schema::hasTable('outlet_cash_drawer_sessions')) {
            return $empty;
        }
        $s = DB::table('outlet_cash_drawer_sessions')->where('outlet_id', $outletId)->whereDate('session_date', '<=', $day->toDateString())
            ->orderByDesc('session_date')->first();
        if (!$s) {
            return $empty;
        }
        $date = Carbon::parse($s->session_date)->toDateString();
        $handed = Schema::hasTable('outlet_cash_drawer_transfers')
            ? round((float) DB::table('outlet_cash_drawer_transfers')->where('outlet_id', $outletId)->whereDate('session_date', $date)
                ->whereIn('status', ['pending', 'accepted'])->sum('amount'), 2)
            : 0.0;

        if ($s->status === 'closed' && $s->closing_balance !== null && (!$s->closed_at || Carbon::parse($s->closed_at)->lte($day->copy()->endOfDay()))) {
            $counted = round((float) $s->closing_balance, 2);

            return ['amount' => round(max($counted - $handed, 0), 2), 'date' => $date, 'status' => 'closed', 'counted' => $counted, 'handed_over' => $handed,
                'note' => 'Counted at closing on ' . Carbon::parse($date)->format('j M Y') . ($handed > 0 ? ', less Rs ' . number_format($handed, 2) . ' handed over' : '')];
        }

        // Still open (or left open): float + cash taken − expenses paid from the drawer that day.
        $cash = DB::table('outlet_sales')->where('outlet_id', $outletId)->whereDate('sale_date', $date)
            ->when(Schema::hasColumn('outlet_sales', 'status'), fn ($q) => $q->where(fn ($w) => $w->whereNull('status')->orWhere('status', '!=', 'cancelled')))
            ->get(array_values(array_filter(['payment_type', 'paid_amount', Schema::hasColumn('outlet_sales', 'cash_amount') ? 'cash_amount' : null, Schema::hasColumn('outlet_sales', 'card_amount') ? 'card_amount' : null])))
            ->sum(fn ($x) => OutletPosDrawerController::paymentParts($x)[0]);
        $out = (float) OutletPosDrawerController::drawerExpenses($outletId, $date)->sum('amount');
        $expected = round((float) $s->opening_balance + (float) $cash - $out, 2);

        return ['amount' => $expected, 'date' => $date, 'status' => 'open', 'counted' => null, 'handed_over' => $handed,
            'note' => 'Drawer open since ' . Carbon::parse($date)->format('j M Y') . ': float + cash taken − cash paid out (not counted yet)'];
    }

    /** Received delivery lines up to the end time: item, quantity, outlet price, when. */
    private function receivedLines(int $outletId, Carbon $end): Collection
    {
        if (!Schema::hasTable('stock_transfers')) {
            return collect();
        }
        $when = StockTransfer::tracksReceiving() ? 'COALESCE(st.received_at, st.transferred_at, st.created_at)' : 'COALESCE(st.transferred_at, st.created_at)';
        $price = Schema::hasColumn('stock_transfers', 'unit_price') ? 'COALESCE(st.unit_price, 0)' : '0';

        return StockTransfer::onlyReceived(DB::table('stock_transfers as st')->where('st.outlet_id', $outletId), 'st')
            ->whereRaw("{$when} <= ?", [$end->toDateTimeString()])
            ->get(['st.inventory_item_id as item', DB::raw(StockTransfer::receivedQuantitySql('st') . ' as qty'), DB::raw("{$price} as price"), DB::raw("{$when} as at")])
            ->map(function ($l) {
                $l->item = (int) $l->item;
                $l->qty = (float) $l->qty;
                $l->price = (float) $l->price;
                $l->at = Carbon::parse($l->at);

                return $l;
            });
    }

    /**
     * Return lines that had left the outlet by the end time (a return cancelled later still counts until it was
     * cancelled), with whether the factory had counted them in by then.
     */
    private function returnLines(int $outletId, Carbon $end): Collection
    {
        if (!OutletStockReturn::tableExists()) {
            return collect();
        }

        return DB::table('outlet_stock_return_lines as rl')->join('outlet_stock_returns as sr', 'sr.id', '=', 'rl.return_id')
            ->where('sr.outlet_id', $outletId)->where('sr.sent_at', '<=', $end)
            ->where(fn ($w) => $w->where('sr.status', '!=', OutletStockReturn::CANCELLED)->orWhere('sr.cancelled_at', '>', $end))
            ->get(['rl.inventory_item_id as item', 'rl.quantity', 'rl.received_quantity', 'rl.unit_price', 'sr.status', 'sr.received_at'])
            ->map(function ($l) use ($end) {
                $l->item = (int) $l->item;
                $l->pending_at_end = $l->status !== OutletStockReturn::RECEIVED || !$l->received_at || Carbon::parse($l->received_at)->gt($end);

                return $l;
            });
    }

    private function qty(float $v): string
    {
        return rtrim(rtrim(number_format($v, 3, '.', ','), '0'), '.');
    }
}
