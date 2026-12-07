<?php

namespace App\Http\Controllers;

use App\Models\Outlet;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;

/**
 * Reports (/outlet-pos, Reports). Sales reports for this outlet over any period up to a year:
 *  - overview:   the headline figures against the period before, sales per day, top items, payment and order mix
 *  - daily:      one row per day
 *  - items:      what sold, how many, for how much (and what went out free)
 *  - categories: the same by category
 *  - hours:      busy hours and busy days of the week
 *  - cashiers:   who sold what
 *  - payments:   cash, card, split and credit; dine-in, takeaway and delivery
 *
 * Every report uses the same filters: dates, cashier, order type, payment, and (for item reports) category
 * or item. Bill totals are what customers paid; item figures are the bill lines (before any bill discount).
 */
class OutletPosReportsController extends OutletPosSaleController
{
    public const SALES_REPORTS = ['overview', 'daily', 'items', 'categories', 'hours', 'cashiers', 'payments'];
    private const MAX_DAYS = 366;

    public function sales(Request $request): JsonResponse
    {
        $outlet = $this->reportOutlet($request);
        if (!$outlet) {
            return $this->notOutletStaff();
        }

        $validator = Validator::make($request->all(), [
            'report' => ['nullable', Rule::in(self::SALES_REPORTS)],
            'from' => 'required|date_format:Y-m-d',
            'to' => 'required|date_format:Y-m-d|after_or_equal:from',
            'cashier' => 'nullable|integer',
            'order_type' => ['nullable', Rule::in(['dine_in', 'takeaway', 'delivery'])],
            'payment' => ['nullable', Rule::in(['cash', 'card', 'split', 'credit'])],
            'category' => 'nullable|string|max:100',
            'q' => 'nullable|string|max:60',
            'sort' => ['nullable', Rule::in(['net', 'quantity', 'bills', 'name'])],
        ], ['to.after_or_equal' => 'The end date is before the start date.']);
        if ($validator->fails()) {
            return response()->json(['message' => $validator->errors()->first(), 'errors' => $validator->errors()], 422);
        }
        $f = $validator->validated();
        $from = Carbon::parse($f['from'])->startOfDay();
        $to = Carbon::parse($f['to'])->endOfDay();
        $days = (int) $from->diffInDays($to->copy()->startOfDay()) + 1;
        if ($days > self::MAX_DAYS) {
            return response()->json(['message' => 'Pick a period of up to one year.'], 422);
        }
        $report = $f['report'] ?? 'overview';

        $bills = $this->bills($outlet->id, $from, $to, $f);
        $lines = $this->lines($bills->pluck('id'));
        $categoryFilter = trim((string) ($f['category'] ?? ''));
        $term = mb_strtolower(trim((string) ($f['q'] ?? '')));
        $itemLines = $lines->filter(fn ($l) => ($categoryFilter === '' || $l->category === $categoryFilter)
            && ($term === '' || str_contains(mb_strtolower($l->item_name . ' ' . $l->item_code), $term)))->values();

        $data = match ($report) {
            'overview' => $this->overview($outlet, $bills, $lines, $from, $to, $f, $days),
            'daily' => $this->daily($bills, $lines, $from, $to),
            'items' => $this->items($itemLines, $f['sort'] ?? 'net'),
            'categories' => $this->categories($itemLines),
            'hours' => $this->hours($bills),
            'cashiers' => $this->cashiers($outlet, $bills, $lines),
            'payments' => $this->payments($bills),
        };

        return response()->json(['data' => [
            'report' => $report,
            'from' => $from->toDateString(),
            'to' => $to->toDateString(),
            'days' => $days,
            'outlet' => ['name' => $outlet->name, 'code' => $outlet->code],
            'generated_at' => now()->toIso8601String(),
            'totals' => $this->totals($bills, $lines),
            'filters' => [
                'cashiers' => $this->staffList($outlet),
                'categories' => $lines->pluck('category')->filter()->unique()->sort()->values(),
            ],
        ] + $data]);
    }

    // ------------------------------------------------------------------ data

    /** Bills in the period that match the filters, with cash / card / credit worked out per bill. */
    private function bills(int $outletId, Carbon $from, Carbon $to, array $f): Collection
    {
        $has = fn (string $c) => Schema::hasColumn('outlet_sales', $c);
        $cols = array_values(array_filter(['id', 'sale_number', 'sale_date', 'sold_by', 'payment_type', 'total_amount', 'paid_amount', 'total_quantity',
            $has('discount_amount') ? 'discount_amount' : null, $has('balance_amount') ? 'balance_amount' : null,
            $has('cash_amount') ? 'cash_amount' : null, $has('card_amount') ? 'card_amount' : null, $has('order_type') ? 'order_type' : null]));

        return DB::table('outlet_sales')
            ->where('outlet_id', $outletId)
            ->whereBetween('sale_date', [$from, $to])
            ->when($has('status'), fn ($q) => $q->where(fn ($w) => $w->whereNull('status')->orWhere('status', '!=', 'cancelled')))
            ->when(!empty($f['cashier']), fn ($q) => $q->where('sold_by', (int) $f['cashier']))
            ->when(!empty($f['order_type']) && $has('order_type'), fn ($q) => $q->where('order_type', $f['order_type']))
            ->orderBy('sale_date')
            ->get($cols)
            ->map(function ($s) {
                [$cash, $card] = OutletPosDrawerController::paymentParts($s);
                $s->at = Carbon::parse($s->sale_date);
                $s->total = round((float) $s->total_amount, 2);
                $s->cash = $cash;
                $s->card = $card;
                $s->credit = round(max((float) ($s->balance_amount ?? 0), 0), 2);
                $s->discount = round((float) ($s->discount_amount ?? 0), 2);
                $s->kind = $s->credit > 0.004 ? 'credit' : ($cash > 0.004 && $card > 0.004 ? 'split' : ($card > 0.004 ? 'card' : 'cash'));
                $s->order_type = $s->order_type ?? null;

                return $s;
            })
            ->when(!empty($f['payment']), fn ($c) => $c->where('kind', $f['payment']))
            ->values();
    }

    /** The lines of those bills, with each item's category and cost. */
    private function lines(Collection $billIds): Collection
    {
        if ($billIds->isEmpty()) {
            return collect();
        }
        $category = Schema::hasColumn('inventory_items', 'category') ? 'ii.category' : 'NULL';
        $cost = Schema::hasColumn('inventory_items', 'unit_price') ? 'COALESCE(ii.unit_price,0)' : '0';

        return $billIds->chunk(1000)->flatMap(fn ($ids) => DB::table('outlet_sale_items as osi')
            ->leftJoin('inventory_items as ii', 'ii.id', '=', 'osi.inventory_item_id')
            ->whereIn('osi.outlet_sale_id', $ids->all())
            ->get(['osi.outlet_sale_id', 'osi.inventory_item_id', 'osi.item_code', 'osi.item_name', 'osi.unit', 'osi.issue_type', 'osi.discount_amount',
                'osi.quantity', 'osi.unit_price', 'osi.line_total', DB::raw("{$category} as category"), DB::raw("{$cost} as unit_cost")]))
            ->map(function ($l) {
                $qty = (float) $l->quantity;
                $l->free = in_array($l->issue_type, ['free', 'sample'], true);
                $l->qty = $qty;
                $l->net = $l->free ? 0.0 : round((float) $l->line_total, 2);
                $l->disc = $l->free ? 0.0 : round($qty * (float) $l->discount_amount, 2);
                $l->gross = $l->free ? 0.0 : round($l->net + $l->disc, 2);
                $l->cost = round($qty * (float) $l->unit_cost, 2);
                $l->category = trim((string) ($l->category ?? '')) ?: 'Other';

                return $l;
            })->values();
    }

    private function totals(Collection $bills, Collection $lines): array
    {
        $n = $bills->count();
        $sales = round((float) $bills->sum('total'), 2);
        $sold = $lines->where('free', false);

        return [
            'bills' => $n,
            'sales' => $sales,
            'gross' => round((float) $sold->sum('gross'), 2),
            'discount' => round(max((float) $bills->sum('discount'), (float) $sold->sum('disc')), 2),
            'cash' => round((float) $bills->sum('cash'), 2),
            'card' => round((float) $bills->sum('card'), 2),
            'credit' => round((float) $bills->sum('credit'), 2),
            'items' => round((float) $sold->sum('qty'), 3),
            'average' => $n ? round($sales / $n, 2) : 0.0,
            'items_per_bill' => $n ? round((float) $sold->sum('qty') / $n, 2) : 0.0,
            'free_quantity' => round((float) $lines->where('free', true)->sum('qty'), 3),
            'free_cost' => round((float) $lines->where('free', true)->sum('cost'), 2),
            'cost' => round((float) $sold->sum('cost'), 2),
            'margin' => round((float) $sold->sum('net') - (float) $sold->sum('cost'), 2),
        ];
    }

    // ------------------------------------------------------------------ reports

    private function overview(Outlet $outlet, Collection $bills, Collection $lines, Carbon $from, Carbon $to, array $f, int $days): array
    {
        // The same number of days just before, with the same filters.
        $prevTo = $from->copy()->subDay()->endOfDay();
        $prevFrom = $prevTo->copy()->subDays($days - 1)->startOfDay();
        $prevBills = $this->bills($outlet->id, $prevFrom, $prevTo, $f);
        $prev = $this->totals($prevBills, $this->lines($prevBills->pluck('id')));

        $items = $this->items($lines, 'net')['rows'];

        return [
            'previous' => ['from' => $prevFrom->toDateString(), 'to' => $prevTo->toDateString()] + $prev,
            'series' => $this->daily($bills, $lines, $from, $to)['rows'],
            'top_items' => array_slice($items, 0, 8),
            'mix' => $this->payments($bills),
            'busiest' => collect($this->hours($bills)['hours'])->sortByDesc('sales')->first(),
        ];
    }

    private function daily(Collection $bills, Collection $lines, Carbon $from, Carbon $to): array
    {
        $byDay = $bills->groupBy(fn ($b) => $b->at->toDateString());
        $linesByBill = $lines->groupBy('outlet_sale_id');
        $rows = [];
        for ($d = $from->copy()->startOfDay(); $d->lte($to); $d->addDay()) {
            $key = $d->toDateString();
            $day = $byDay->get($key, collect());
            $dayLines = $day->flatMap(fn ($b) => $linesByBill->get($b->id, collect()));
            $t = $this->totals($day, $dayLines);
            $rows[] = ['date' => $key, 'weekday' => $d->format('D')] + array_intersect_key($t, array_flip(['bills', 'sales', 'gross', 'discount', 'cash', 'card', 'credit', 'items', 'average']));
        }

        return ['rows' => $rows];
    }

    private function items(Collection $lines, string $sort): array
    {
        $total = (float) $lines->sum('net');
        $rows = $lines->groupBy(fn ($l) => $l->inventory_item_id ?: 'n:' . $l->item_name)->map(function ($g) use ($total) {
            $first = $g->first();
            $sold = $g->where('free', false);
            $qty = (float) $sold->sum('qty');
            $net = round((float) $sold->sum('net'), 2);

            return [
                'id' => $first->inventory_item_id ? (int) $first->inventory_item_id : null,
                'code' => $first->item_code,
                'name' => $first->item_name,
                'unit' => $first->unit,
                'category' => $first->category,
                'quantity' => round($qty, 3),
                'bills' => $sold->pluck('outlet_sale_id')->unique()->count(),
                'gross' => round((float) $sold->sum('gross'), 2),
                'discount' => round((float) $sold->sum('disc'), 2),
                'net' => $net,
                'average_price' => $qty > 0 ? round($net / $qty, 2) : 0.0,
                'cost' => round((float) $sold->sum('cost'), 2),
                'margin' => round($net - (float) $sold->sum('cost'), 2),
                'share' => $total > 0 ? round($net / $total * 100, 1) : 0.0,
                'free_quantity' => round((float) $g->where('free', true)->sum('qty'), 3),
            ];
        })->values();

        $rows = match ($sort) {
            'quantity' => $rows->sortByDesc('quantity'),
            'bills' => $rows->sortByDesc('bills'),
            'name' => $rows->sortBy(fn ($r) => mb_strtolower($r['name'])),
            default => $rows->sortByDesc('net'),
        };

        return ['rows' => $rows->values()->all()];
    }

    private function categories(Collection $lines): array
    {
        $total = (float) $lines->sum('net');
        $rows = $lines->groupBy('category')->map(function ($g, $name) use ($total) {
            $sold = $g->where('free', false);
            $net = round((float) $sold->sum('net'), 2);

            return [
                'category' => (string) $name,
                'items' => $g->pluck('inventory_item_id')->unique()->count(),
                'quantity' => round((float) $sold->sum('qty'), 3),
                'bills' => $sold->pluck('outlet_sale_id')->unique()->count(),
                'gross' => round((float) $sold->sum('gross'), 2),
                'discount' => round((float) $sold->sum('disc'), 2),
                'net' => $net,
                'margin' => round($net - (float) $sold->sum('cost'), 2),
                'share' => $total > 0 ? round($net / $total * 100, 1) : 0.0,
            ];
        })->sortByDesc('net')->values();

        return ['rows' => $rows->all()];
    }

    private function hours(Collection $bills): array
    {
        $byHour = $bills->groupBy(fn ($b) => (int) $b->at->format('G'));
        $hours = [];
        for ($h = 0; $h < 24; $h++) {
            $g = $byHour->get($h, collect());
            $hours[] = ['hour' => $h, 'label' => sprintf('%02d:00', $h), 'bills' => $g->count(), 'sales' => round((float) $g->sum('total'), 2),
                'average' => $g->count() ? round((float) $g->sum('total') / $g->count(), 2) : 0.0];
        }
        // Days of the week, Monday first; the average is per such day in the period.
        $byDay = $bills->groupBy(fn ($b) => (int) $b->at->format('N'));
        $weekdays = [];
        foreach ([1 => 'Monday', 2 => 'Tuesday', 3 => 'Wednesday', 4 => 'Thursday', 5 => 'Friday', 6 => 'Saturday', 7 => 'Sunday'] as $n => $name) {
            $g = $byDay->get($n, collect());
            $dates = $g->map(fn ($b) => $b->at->toDateString())->unique()->count();
            $weekdays[] = ['day' => $n, 'label' => $name, 'bills' => $g->count(), 'sales' => round((float) $g->sum('total'), 2),
                'trading_days' => $dates, 'per_day' => $dates ? round((float) $g->sum('total') / $dates, 2) : 0.0];
        }

        return ['hours' => $hours, 'weekdays' => $weekdays];
    }

    private function cashiers(Outlet $outlet, Collection $bills, Collection $lines): array
    {
        $names = collect($this->staffList($outlet))->keyBy('id');
        $linesByBill = $lines->groupBy('outlet_sale_id');
        $total = (float) $bills->sum('total');
        $rows = $bills->groupBy('sold_by')->map(function ($g, $userId) use ($names, $linesByBill, $total) {
            $t = $this->totals($g, $g->flatMap(fn ($b) => $linesByBill->get($b->id, collect())));
            $who = $names->get((int) $userId);

            return [
                'user_id' => $userId ? (int) $userId : null,
                'name' => $who['name'] ?? 'Someone no longer listed',
                'counter' => $who['counter'] ?? null,
                'share' => $total > 0 ? round($t['sales'] / $total * 100, 1) : 0.0,
                'first_sale_at' => $g->min('at')?->toIso8601String(),
                'last_sale_at' => $g->max('at')?->toIso8601String(),
            ] + array_intersect_key($t, array_flip(['bills', 'sales', 'discount', 'cash', 'card', 'credit', 'items', 'average']));
        })->sortByDesc('sales')->values();

        return ['rows' => $rows->all()];
    }

    private function payments(Collection $bills): array
    {
        $total = (float) $bills->sum('total');
        $group = fn (string $field, array $labels) => collect($labels)->map(function ($label, $key) use ($bills, $field, $total) {
            $g = $bills->where($field, $key);

            return ['key' => $key, 'label' => $label, 'bills' => $g->count(), 'sales' => round((float) $g->sum('total'), 2),
                'share' => $total > 0 ? round((float) $g->sum('total') / $total * 100, 1) : 0.0];
        })->values()->all();

        $orderTypes = $group('order_type', ['dine_in' => 'Dine-in', 'takeaway' => 'Takeaway', 'delivery' => 'Delivery']);
        $unset = $bills->filter(fn ($b) => !in_array($b->order_type, ['dine_in', 'takeaway', 'delivery'], true));
        if ($unset->isNotEmpty()) {
            $orderTypes[] = ['key' => 'none', 'label' => 'Not recorded', 'bills' => $unset->count(), 'sales' => round((float) $unset->sum('total'), 2),
                'share' => $total > 0 ? round((float) $unset->sum('total') / $total * 100, 1) : 0.0];
        }

        return [
            'payment_types' => $group('kind', ['cash' => 'Cash', 'card' => 'Card', 'split' => 'Cash + card', 'credit' => 'Credit']),
            'order_types' => $orderTypes,
            // Money actually taken, however the bill was paid (a split bill counts in both).
            'tenders' => [
                ['key' => 'cash', 'label' => 'Cash taken', 'amount' => round((float) $bills->sum('cash'), 2)],
                ['key' => 'card', 'label' => 'Card taken', 'amount' => round((float) $bills->sum('card'), 2)],
                ['key' => 'credit', 'label' => 'Left on credit', 'amount' => round((float) $bills->sum('credit'), 2)],
            ],
        ];
    }

    // ------------------------------------------------------------------ helpers

    /** Everyone who sells here: cashiers with their counter, and the outlet's own login. */
    private function staffList(Outlet $outlet): array
    {
        $list = $outlet->cashiers()->orderBy('counter_name')->get(['user_id', 'name', 'counter_name'])
            ->map(fn ($c) => ['id' => (int) $c->user_id, 'name' => $c->name, 'counter' => $c->counter_name])->keyBy('id');
        if ($outlet->user_id && !$list->has((int) $outlet->user_id)) {
            $list->put((int) $outlet->user_id, ['id' => (int) $outlet->user_id, 'name' => 'Outlet login', 'counter' => null]);
        }

        return $list->values()->all();
    }
}
