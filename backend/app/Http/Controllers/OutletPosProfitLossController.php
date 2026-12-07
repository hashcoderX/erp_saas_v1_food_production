<?php

namespace App\Http\Controllers;

use App\Models\Outlet;
use App\Models\OutletStockReturn;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Validator;

/**
 * The outlet's profit & loss (/outlet-pos, Reports → Profit & loss; also in the ERP's outlet view).
 *
 *   Net sales                  bills in the period (after every discount); free items and samples aren't sales
 * − Cost of sales              each item sold at its cost: the factory cost for a company-owned outlet, the
 *                              outlet price (sell price less its discount) for a franchise
 * = Gross profit
 * − Stock losses               returns the factory counted in during the period: what was missing, and (for a
 *                              company-owned outlet) what it wrote off as waste. A franchise is credited for
 *                              what the factory counted in, so its waste isn't its loss
 * − Free items & samples       at cost
 * ± Cash over / short          from the drawer counts
 * − Running expenses           by category. Rent and monthly bills count in the period holding the 1st of the
 *                              month they are for; other expenses on the day they were paid
 * = Net profit
 */
class OutletPosProfitLossController extends OutletPosSaleController
{
    private const MAX_DAYS = 366;

    public function index(Request $request): JsonResponse
    {
        $outlet = $this->reportOutlet($request);
        if (!$outlet) {
            return $this->notOutletStaff();
        }

        $validator = Validator::make($request->all(), [
            'from' => 'nullable|date_format:Y-m-d',
            'to' => 'nullable|date_format:Y-m-d|after_or_equal:from',
        ], ['to.after_or_equal' => 'The end date is before the start date.']);
        if ($validator->fails()) {
            return response()->json(['message' => $validator->errors()->first(), 'errors' => $validator->errors()], 422);
        }
        $f = $validator->validated();
        $from = Carbon::parse($f['from'] ?? now()->startOfMonth()->toDateString())->startOfDay();
        $to = Carbon::parse($f['to'] ?? now()->toDateString())->endOfDay();
        $days = (int) round($from->copy()->diffInDays($to->copy()->startOfDay())) + 1;
        if ($days > self::MAX_DAYS) {
            return response()->json(['message' => 'Pick a period of up to one year.'], 422);
        }

        $now = $this->figures($outlet, $from, $to, $request);
        $pFrom = $from->copy()->subDays($days)->startOfDay();
        $pTo = $from->copy()->subDay()->endOfDay();
        $before = $this->figures($outlet, $pFrom, $pTo, $request);

        // By month, when the period runs over more than one.
        $months = [];
        if ($from->format('Y-m') !== $to->format('Y-m')) {
            for ($m = $from->copy()->startOfMonth(); $m->lte($to); $m->addMonth()) {
                $mFrom = $m->copy()->max($from);
                $mTo = $m->copy()->endOfMonth()->min($to);
                $x = $this->figures($outlet, $mFrom, $mTo, $request);
                $months[] = ['month' => $m->format('Y-m'), 'label' => $m->format('M Y'), 'net_sales' => $x['net_sales'], 'cost_of_sales' => $x['cost_of_sales'],
                    'gross_profit' => $x['gross_profit'], 'losses' => $x['losses'], 'expenses' => $x['expenses'], 'net_profit' => $x['net_profit']];
            }
        }

        $franchise = $outlet->isFranchise();
        $l = fn (string $key, string $label, string $kind, ?string $note = null, int $sign = 1) => [
            'key' => $key, 'label' => $label, 'kind' => $kind, 'note' => $note,
            'amount' => round($sign * $now[$key], 2), 'compare' => round($sign * $before[$key], 2),
        ];
        $categories = collect($now['by_category'])->keys()->merge(collect($before['by_category'])->keys())->unique()
            ->sortByDesc(fn ($k) => $now['by_category'][$k] ?? 0)->values();

        $statement = [
            $l('gross_sales', 'Sales at full price', 'line'),
            $l('discounts', 'Less: discounts', 'line', null, -1),
            $l('net_sales', 'Net sales', 'subtotal'),
            $l('cost_of_sales', 'Cost of sales', 'line', $franchise ? 'At outlet price (' . $outlet->supplyDiscount() . '% off the sell price)' : "At the factory's cost", -1),
            $l('gross_profit', 'Gross profit', 'subtotal', $now['net_sales'] > 0 ? 'Margin ' . round($now['gross_profit'] / $now['net_sales'] * 100, 1) . '%' : null),
            $l('waste', 'Stock written off as waste', 'line', $franchise ? 'Credited by the factory, so not a loss for a franchise' : 'Leftovers the factory could not use, at cost', -1),
            $l('missing', 'Stock missing on returns', 'line', 'Sent back but not found when the factory counted it', -1),
            $l('free_items', 'Free items & samples', 'line', null, -1),
            $l('cash_difference', 'Cash over / short at closing', 'line'),
            ...$categories->map(fn ($k) => [
                'key' => 'expense_' . $k, 'label' => OutletPosExpensesController::categoryLabel((string) $k), 'kind' => 'expense', 'note' => null,
                'amount' => round(-($now['by_category'][$k] ?? 0), 2), 'compare' => round(-($before['by_category'][$k] ?? 0), 2),
            ])->all(),
            $l('expenses', 'Total running expenses', 'line', null, -1),
            $l('net_profit', $now['net_profit'] >= 0 ? 'Net profit' : 'Net loss', 'total', $now['net_sales'] > 0 ? 'Net margin ' . round($now['net_profit'] / $now['net_sales'] * 100, 1) . '%' : null),
        ];

        return response()->json(['data' => [
            'report' => 'pnl',
            'from' => $from->toDateString(),
            'to' => $to->toDateString(),
            'days' => $days,
            'previous' => ['from' => $pFrom->toDateString(), 'to' => $pTo->toDateString()],
            'outlet' => ['name' => $outlet->name, 'code' => $outlet->code, 'business_model' => $outlet->business_model, 'discount_percent' => $outlet->supplyDiscount()],
            'generated_at' => now()->toIso8601String(),
            'statement' => $statement,
            'summary' => array_intersect_key($now, array_flip(['net_sales', 'cost_of_sales', 'gross_profit', 'losses', 'expenses', 'net_profit', 'bills', 'gross_margin', 'net_margin', 'break_even_per_day'])),
            'previous_summary' => array_intersect_key($before, array_flip(['net_sales', 'gross_profit', 'losses', 'expenses', 'net_profit', 'gross_margin', 'net_margin'])),
            'months' => $months,
            'items' => $now['items'],
        ]]);
    }

    /** Every figure for one stretch of days. */
    private function figures(Outlet $outlet, Carbon $from, Carbon $to, Request $parent): array
    {
        $franchise = $outlet->isFranchise();
        $hasStatus = Schema::hasColumn('outlet_sales', 'status');
        $notCancelled = fn ($q, $a) => $q->when($hasStatus, fn ($x) => $x->where(fn ($w) => $w->whereNull("{$a}.status")->orWhere("{$a}.status", '!=', 'cancelled')));

        // ---- sales
        $bills = $notCancelled(DB::table('outlet_sales as os')->where('os.outlet_id', $outlet->id)->whereBetween('os.sale_date', [$from, $to]), 'os');
        $netSales = round((float) (clone $bills)->sum('os.total_amount'), 2);
        $billCount = (int) (clone $bills)->count();

        $hasPurchase = Schema::hasColumn('inventory_items', 'purchase_price');
        $lines = $notCancelled(DB::table('outlet_sale_items as osi')->join('outlet_sales as os', 'os.id', '=', 'osi.outlet_sale_id')
            ->leftJoin('inventory_items as ii', 'ii.id', '=', 'osi.inventory_item_id')
            ->where('os.outlet_id', $outlet->id)->whereBetween('os.sale_date', [$from, $to]), 'os')
            ->get(array_values(array_filter(['osi.inventory_item_id', 'osi.item_name', 'osi.issue_type', 'osi.quantity', 'osi.unit_price', 'osi.line_total',
                'ii.unit_price as cost', $hasPurchase ? 'ii.purchase_price' : null, 'ii.sell_price'])));
        $unitCost = function ($l) use ($outlet, $franchise) {
            if ($franchise) {
                $sell = (float) ($l->sell_price ?? 0) > 0 ? (float) $l->sell_price : (float) $l->unit_price;

                return $outlet->supplyPrice($sell);
            }
            $c = (float) ($l->cost ?? 0);

            return $c > 0 ? $c : (float) ($l->purchase_price ?? 0);
        };
        $isFree = fn ($l) => in_array($l->issue_type, ['free', 'sample'], true);
        $sold = $lines->reject($isFree);
        $grossSales = round((float) $sold->sum(fn ($l) => (float) $l->quantity * (float) $l->unit_price), 2);
        $costOfSales = round((float) $sold->sum(fn ($l) => (float) $l->quantity * $unitCost($l)), 2);
        $freeItems = round((float) $lines->filter($isFree)->sum(fn ($l) => (float) $l->quantity * $unitCost($l)), 2);

        $items = $sold->groupBy('inventory_item_id')->map(function ($g) use ($unitCost) {
            $qty = (float) $g->sum('quantity');
            $sales = (float) $g->sum('line_total');
            $cost = (float) $g->sum(fn ($l) => (float) $l->quantity * $unitCost($l));

            return ['id' => (int) $g->first()->inventory_item_id, 'name' => $g->first()->item_name, 'quantity' => round($qty, 3),
                'sales' => round($sales, 2), 'cost' => round($cost, 2), 'profit' => round($sales - $cost, 2),
                'margin' => $sales > 0 ? round(($sales - $cost) / $sales * 100, 1) : null];
        })->sortByDesc('profit')->values()->all();

        // ---- stock losses on returns the factory counted in during the period
        $waste = 0.0;
        $missing = 0.0;
        if (OutletStockReturn::tableExists()) {
            $hasWaste = Schema::hasColumn('outlet_stock_return_lines', 'wasted_quantity');
            $counted = DB::table('outlet_stock_return_lines as rl')->join('outlet_stock_returns as sr', 'sr.id', '=', 'rl.return_id')
                ->leftJoin('inventory_items as ii', 'ii.id', '=', 'rl.inventory_item_id')
                ->where('sr.outlet_id', $outlet->id)->where('sr.status', OutletStockReturn::RECEIVED)->whereBetween('sr.received_at', [$from, $to])
                ->get(array_values(array_filter(['rl.quantity', 'rl.received_quantity', 'rl.unit_price', $hasWaste ? 'rl.wasted_quantity' : null,
                    $hasWaste ? 'rl.cost_price' : null, 'ii.unit_price as cost', $hasPurchase ? 'ii.purchase_price' : null])));
            foreach ($counted as $c) {
                $cost = (float) ($c->cost_price ?? 0) > 0 ? (float) $c->cost_price : ((float) ($c->cost ?? 0) > 0 ? (float) $c->cost : (float) ($c->purchase_price ?? 0));
                $gone = max((float) $c->quantity - (float) $c->received_quantity, 0);
                $missing += $gone * ($franchise ? (float) $c->unit_price : $cost);
                if (!$franchise) {
                    $waste += (float) ($c->wasted_quantity ?? 0) * $cost;
                }
            }
        }

        // ---- cash over / short: the same figure the cash reports show
        $cashDifference = 0.0;
        $sub = Request::create('/pnl', 'GET', ['report' => 'daily', 'from' => $from->toDateString(), 'to' => $to->toDateString()]);
        $sub->setUserResolver(fn () => $parent->user());
        $sub->attributes->set('report_outlet', $outlet);
        $cash = app(OutletPosCashReportsController::class)->index($sub);
        if ($cash->getStatusCode() === 200) {
            $cashDifference = round((float) ($cash->getData(true)['data']['summary']['difference'] ?? 0), 2);
        }

        // ---- running expenses: rent and bills in the month they are for, the rest on the day paid
        $byCategory = [];
        if (Schema::hasTable('outlet_expenses')) {
            $monthly = OutletPosExpensesController::MONTHLY;
            $expenses = DB::table('outlet_expenses')->where('outlet_id', $outlet->id)->where('status', 'recorded')
                ->where(fn ($w) => $w->whereBetween('expense_date', [$from->copy()->subYear()->toDateString(), $to->copy()->addYear()->toDateString()]))
                ->get(['category', 'amount', 'expense_date', 'period']);
            foreach ($expenses as $x) {
                // A month's rent or bill counts, in full, in the period holding the 1st of that month. So it is
                // never counted twice, and a period that skips the 1st (say, the last 7 days) leaves it out.
                $on = in_array($x->category, $monthly, true) && $x->period ? Carbon::parse($x->period . '-01') : Carbon::parse($x->expense_date);
                if ($on->between($from->copy()->startOfDay(), $to)) {
                    $byCategory[$x->category] = ($byCategory[$x->category] ?? 0) + (float) $x->amount;
                }
            }
            $byCategory = array_map(fn ($v) => round($v, 2), $byCategory);
        }
        $expenses = round(array_sum($byCategory), 2);

        $grossProfit = round($netSales - $costOfSales, 2);
        $losses = round($waste + $missing + $freeItems - $cashDifference, 2);
        $netProfit = round($grossProfit - $losses - $expenses, 2);
        $days = max((int) round($from->copy()->startOfDay()->diffInDays($to->copy()->startOfDay())) + 1, 1);
        $gm = $netSales > 0 ? $grossProfit / $netSales : 0;

        return [
            'gross_sales' => $grossSales,
            'discounts' => round(max($grossSales - $netSales, 0), 2),
            'net_sales' => $netSales,
            'cost_of_sales' => $costOfSales,
            'gross_profit' => $grossProfit,
            'waste' => round($waste, 2),
            'missing' => round($missing, 2),
            'free_items' => $freeItems,
            'cash_difference' => $cashDifference,
            'losses' => $losses,
            'by_category' => $byCategory,
            'expenses' => $expenses,
            'net_profit' => $netProfit,
            'bills' => $billCount,
            'gross_margin' => round($gm * 100, 1),
            'net_margin' => $netSales > 0 ? round($netProfit / $netSales * 100, 1) : 0,
            // Sales needed per day to cover expenses and losses at this gross margin.
            'break_even_per_day' => $gm > 0 ? round(($expenses + $losses) / $gm / $days, 2) : null,
            'items' => $items,
        ];
    }
}
