<?php

namespace App\Http\Controllers;

use App\Models\Outlet;
use App\Models\OutletStockReturn;
use App\Models\StockTransfer;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;

/**
 * Returns & waste reports (/outlet-pos, Reports → Returns & waste):
 *  - overview:   how much went back to the factory, what it was worth, how much was wasted, and why
 *  - returns:    every return sent in the period, with what the factory did with each line
 *  - waste:      lines the factory wrote off (damaged, expired, unusable), at cost and at sell price
 *  - items:      per item: received, sold, sent back, wasted, and the return and waste rates
 *  - deliveries: deliveries that arrived short or were refused
 *  - voids:      items taken off open table bills, and items given away free or as samples
 *
 * A return counts on the day it was sent; waste counts on the day the factory counted it in.
 */
class OutletPosWasteReportsController extends OutletPosSaleController
{
    public const REPORTS = ['overview', 'returns', 'waste', 'items', 'deliveries', 'voids'];
    private const MAX_DAYS = 366;

    public function index(Request $request): JsonResponse
    {
        $outlet = $this->reportOutlet($request);
        if (!$outlet) {
            return $this->notOutletStaff();
        }

        $validator = Validator::make($request->all(), [
            'report' => ['nullable', Rule::in(self::REPORTS)],
            'from' => 'nullable|date_format:Y-m-d',
            'to' => 'nullable|date_format:Y-m-d|after_or_equal:from',
            'reason' => ['nullable', Rule::in(OutletStockReturn::REASONS)],
            'status' => ['nullable', Rule::in([OutletStockReturn::PENDING, OutletStockReturn::RECEIVED, OutletStockReturn::CANCELLED])],
            'q' => 'nullable|string|max:60',
        ], ['to.after_or_equal' => 'The end date is before the start date.']);
        if ($validator->fails()) {
            return response()->json(['message' => $validator->errors()->first(), 'errors' => $validator->errors()], 422);
        }
        $f = $validator->validated();
        $report = $f['report'] ?? 'overview';
        $from = Carbon::parse($f['from'] ?? now()->startOfMonth()->toDateString())->startOfDay();
        $to = Carbon::parse($f['to'] ?? now()->toDateString())->endOfDay();
        $days = (int) round($from->copy()->startOfDay()->diffInDays($to->copy()->startOfDay())) + 1;
        if ($days > self::MAX_DAYS) {
            return response()->json(['message' => 'Pick a period of up to one year.'], 422);
        }
        $term = mb_strtolower(trim((string) ($f['q'] ?? '')));
        $match = fn (?string $name) => $term === '' || str_contains(mb_strtolower((string) $name), $term);

        $data = match ($report) {
            'overview' => $this->overview($outlet, $from, $to),
            'returns' => $this->returnsList($outlet, $from, $to, $f, $term),
            'waste' => $this->waste($outlet->id, $from, $to, $match),
            'items' => $this->items($outlet->id, $from, $to, $match),
            'deliveries' => $this->deliveries($outlet->id, $from, $to, $match),
            'voids' => $this->voids($outlet->id, $from, $to, $match),
        };

        return response()->json(['data' => [
            'report' => $report,
            'from' => $from->toDateString(),
            'to' => $to->toDateString(),
            'days' => $days,
            'outlet' => ['name' => $outlet->name, 'code' => $outlet->code, 'business_model' => $outlet->business_model, 'discount_percent' => $outlet->supplyDiscount()],
            'generated_at' => now()->toIso8601String(),
            'options' => [
                'reasons' => collect(OutletStockReturn::REASONS)->map(fn ($r) => ['key' => $r, 'label' => ucfirst($r)])->values(),
                'waste_reasons' => collect(OutletStockReturn::WASTE_REASONS)->map(fn ($r) => ['key' => $r, 'label' => ucfirst($r)])->values(),
            ],
        ] + $data]);
    }

    // ------------------------------------------------------------------ reports

    private function overview(Outlet $outlet, Carbon $from, Carbon $to): array
    {
        $sent = $this->returnLines($outlet->id)->filter(fn ($l) => $l->sent->between($from, $to) && $l->status !== OutletStockReturn::CANCELLED);
        $wasted = $this->wasteLines($outlet->id, $from, $to);
        $received = (float) $this->receivedQty($outlet->id, $from, $to)->sum();
        $sold = (float) $this->soldQty($outlet->id, $from, $to)->sum();
        $units = (float) $sent->sum('quantity');
        $counted = $sent->where('status', OutletStockReturn::RECEIVED);
        $missing = (float) $counted->sum(fn ($l) => max((float) $l->quantity - (float) $l->received_quantity, 0));

        $series = [];
        for ($d = $from->copy(); $d->lte($to); $d->addDay()) {
            $date = $d->toDateString();
            $day = $sent->filter(fn ($l) => $l->sent->toDateString() === $date);
            $series[] = ['date' => $date, 'weekday' => $d->format('D'), 'quantity' => round((float) $day->sum('quantity'), 3),
                'value' => round((float) $day->sum(fn ($l) => (float) $l->quantity * (float) $l->sell_price), 2), 'returns' => $day->pluck('reference')->unique()->count()];
        }

        $reasonRows = collect(OutletStockReturn::REASONS)->map(function ($r) use ($sent, $units) {
            $g = $sent->where('reason', $r);

            return ['key' => $r, 'label' => ucfirst($r), 'count' => $g->pluck('reference')->unique()->count(), 'quantity' => round((float) $g->sum('quantity'), 3),
                'value' => round((float) $g->sum(fn ($l) => (float) $l->quantity * (float) $l->sell_price), 2), 'share' => $units > 0 ? round((float) $g->sum('quantity') / $units * 100, 1) : 0];
        })->values();
        $wasteUnits = (float) $wasted->sum('wasted');
        $wasteRows = collect(OutletStockReturn::WASTE_REASONS)->map(function ($r) use ($wasted, $wasteUnits) {
            $g = $wasted->where('waste_reason', $r);

            return ['key' => $r, 'label' => ucfirst($r), 'count' => $g->count(), 'quantity' => round((float) $g->sum('wasted'), 3),
                'value' => round((float) $g->sum('cost'), 2), 'share' => $wasteUnits > 0 ? round((float) $g->sum('wasted') / $wasteUnits * 100, 1) : 0];
        })->values();

        $topItems = $sent->groupBy('inventory_item_id')->map(fn ($g) => [
            'id' => (int) $g->first()->inventory_item_id, 'name' => $g->first()->item_name, 'unit' => $g->first()->unit,
            'quantity' => round((float) $g->sum('quantity'), 3), 'value' => round((float) $g->sum(fn ($l) => (float) $l->quantity * (float) $l->sell_price), 2),
        ])->sortByDesc('value')->take(8)->values();

        return [
            'summary' => [
                'returns' => $sent->pluck('reference')->unique()->count(),
                'units' => round($units, 3),
                'value' => round((float) $sent->sum(fn ($l) => (float) $l->quantity * (float) $l->sell_price), 2),
                'credit' => $outlet->isFranchise() ? round((float) $sent->sum(fn ($l) => (float) ($l->status === OutletStockReturn::RECEIVED ? $l->received_quantity : $l->quantity) * (float) $l->unit_price), 2) : 0,
                'restocked' => round((float) $counted->sum('restocked_quantity'), 3),
                'pending' => round((float) $sent->where('status', OutletStockReturn::PENDING)->sum('quantity'), 3),
                'missing' => round($missing, 3),
                'wasted' => round($wasteUnits, 3),
                'waste_cost' => round((float) $wasted->sum('cost'), 2),
                'waste_value' => round((float) $wasted->sum('value'), 2),
                'received' => round($received, 3),
                'sold' => round($sold, 3),
                'return_rate' => $received > 0 ? round($units / $received * 100, 1) : 0,
                'waste_rate' => $received > 0 ? round($wasteUnits / $received * 100, 1) : 0,
            ],
            'series' => $series,
            'by_reason' => $reasonRows->all(),
            'by_waste_reason' => $wasteRows->all(),
            'top_items' => $topItems->all(),
        ];
    }

    private function returnsList(Outlet $outlet, Carbon $from, Carbon $to, array $f, string $term): array
    {
        if (!OutletStockReturn::tableExists()) {
            return ['rows' => [], 'summary' => []];
        }
        $returns = DB::table('outlet_stock_returns')->where('outlet_id', $outlet->id)->whereBetween('sent_at', [$from, $to])
            ->when(!empty($f['reason']), fn ($q) => $q->where('reason', $f['reason']))
            ->when(!empty($f['status']), fn ($q) => $q->where('status', $f['status']))
            ->orderByDesc('sent_at')->get();
        $rows = OutletPosReturnsController::present($returns)
            ->filter(fn ($r) => $term === '' || str_contains(mb_strtolower($r['reference']), $term)
                || collect($r['lines'])->contains(fn ($l) => str_contains(mb_strtolower((string) $l['name']), $term)))
            ->values();
        $live = $rows->where('status', '!=', OutletStockReturn::CANCELLED);

        return [
            'rows' => $rows->all(),
            'summary' => [
                'returns' => $live->count(),
                'cancelled' => $rows->where('status', OutletStockReturn::CANCELLED)->count(),
                'pending' => $rows->where('status', OutletStockReturn::PENDING)->count(),
                'units' => round((float) $live->sum('total_quantity'), 3),
                'restocked' => round((float) $live->sum('restocked_total'), 3),
                'wasted' => round((float) $live->sum('wasted_total'), 3),
                'waste_cost' => round((float) $live->sum('waste_cost'), 2),
                'value' => round((float) $live->sum('value_at_sell_price'), 2),
                'credit' => round((float) $live->sum('credit_value'), 2),
            ],
        ];
    }

    private function waste(int $outletId, Carbon $from, Carbon $to, callable $match): array
    {
        $lines = $this->wasteLines($outletId, $from, $to)->filter(fn ($l) => $match($l->item_name))->values();
        $byItem = $lines->groupBy('inventory_item_id')->map(fn ($g) => [
            'id' => (int) $g->first()->inventory_item_id, 'name' => $g->first()->item_name, 'unit' => $g->first()->unit,
            'times' => $g->count(), 'quantity' => round((float) $g->sum('wasted'), 3),
            'damaged' => round((float) $g->where('waste_reason', 'damaged')->sum('wasted'), 3),
            'expired' => round((float) $g->where('waste_reason', 'expired')->sum('wasted'), 3),
            'unusable' => round((float) $g->where('waste_reason', 'unusable')->sum('wasted'), 3),
            'cost' => round((float) $g->sum('cost'), 2), 'value' => round((float) $g->sum('value'), 2),
        ])->sortByDesc('cost')->values();

        return [
            'rows' => $lines->map(fn ($l) => [
                'id' => (int) $l->id, 'reference' => $l->reference, 'counted_at' => $l->counted->toIso8601String(), 'reason' => $l->reason,
                'name' => $l->item_name, 'unit' => $l->unit, 'sent' => round((float) $l->quantity, 3), 'wasted' => round((float) $l->wasted, 3),
                'waste_reason' => $l->waste_reason, 'cost_price' => round((float) $l->cost_price, 2), 'sell_price' => round((float) $l->sell_price, 2),
                'cost' => round((float) $l->cost, 2), 'value' => round((float) $l->value, 2), 'note' => $l->receive_note,
            ])->all(),
            'by_item' => $byItem->all(),
            'summary' => [
                'lines' => $lines->count(),
                'items' => $byItem->count(),
                'units' => round((float) $lines->sum('wasted'), 3),
                'cost' => round((float) $lines->sum('cost'), 2),
                'value' => round((float) $lines->sum('value'), 2),
                'damaged' => round((float) $lines->where('waste_reason', 'damaged')->sum('wasted'), 3),
                'expired' => round((float) $lines->where('waste_reason', 'expired')->sum('wasted'), 3),
                'unusable' => round((float) $lines->where('waste_reason', 'unusable')->sum('wasted'), 3),
            ],
        ];
    }

    /** Per item: what came in, what sold, what went back and what was thrown away, with the rates. */
    private function items(int $outletId, Carbon $from, Carbon $to, callable $match): array
    {
        $received = $this->receivedQty($outletId, $from, $to);
        $sold = $this->soldQty($outletId, $from, $to);
        $sent = $this->returnLines($outletId)->filter(fn ($l) => $l->sent->between($from, $to) && $l->status !== OutletStockReturn::CANCELLED)->groupBy('inventory_item_id');
        $wasted = $this->wasteLines($outletId, $from, $to)->groupBy('inventory_item_id');
        $ids = $received->keys()->merge($sold->keys())->merge($sent->keys())->merge($wasted->keys())->unique()->values();
        $items = DB::table('inventory_items')->whereIn('id', $ids)->get(array_values(array_filter(['id', 'name', 'code', 'unit',
            Schema::hasColumn('inventory_items', 'category') ? 'category' : null, 'sell_price'])))->keyBy('id');

        $rows = $ids->map(function ($id) use ($items, $received, $sold, $sent, $wasted) {
            $it = $items[$id] ?? null;
            $in = round((float) ($received[$id] ?? 0), 3);
            $back = round((float) collect($sent->get($id, []))->sum('quantity'), 3);
            $waste = round((float) collect($wasted->get($id, []))->sum('wasted'), 3);

            return [
                'id' => (int) $id,
                'code' => (string) ($it->code ?? ''),
                'name' => (string) ($it->name ?? collect($sent->get($id, []))->first()?->item_name ?? 'Item #' . $id),
                'unit' => $it->unit ?? null,
                'category' => trim((string) ($it->category ?? '')) ?: 'Other',
                'received' => $in,
                'sold' => round((float) ($sold[$id] ?? 0), 3),
                'returned' => $back,
                'wasted' => $waste,
                'return_rate' => $in > 0 ? round($back / $in * 100, 1) : null,
                'waste_rate' => $in > 0 ? round($waste / $in * 100, 1) : null,
                'sell_rate' => $in > 0 ? round((float) ($sold[$id] ?? 0) / $in * 100, 1) : null,
                'returned_value' => round((float) collect($sent->get($id, []))->sum(fn ($l) => (float) $l->quantity * (float) $l->sell_price), 2),
                'waste_cost' => round((float) collect($wasted->get($id, []))->sum('cost'), 2),
            ];
        })->filter(fn ($r) => $match($r['name'] . ' ' . $r['code']))
            ->sortByDesc(fn ($r) => sprintf('%09.1f-%012.3f', $r['return_rate'] ?? 0, $r['returned']))->values();
        $in = (float) $rows->sum('received');

        return [
            'rows' => $rows->all(),
            'summary' => [
                'items' => $rows->count(),
                'received' => round($in, 3),
                'sold' => round((float) $rows->sum('sold'), 3),
                'returned' => round((float) $rows->sum('returned'), 3),
                'wasted' => round((float) $rows->sum('wasted'), 3),
                'return_rate' => $in > 0 ? round((float) $rows->sum('returned') / $in * 100, 1) : 0,
                'waste_rate' => $in > 0 ? round((float) $rows->sum('wasted') / $in * 100, 1) : 0,
                'high_return' => $rows->filter(fn ($r) => ($r['return_rate'] ?? 0) >= 20)->count(),
            ],
        ];
    }

    /** Deliveries that came in short, or were sent back whole on arrival. */
    private function deliveries(int $outletId, Carbon $from, Carbon $to, callable $match): array
    {
        if (!Schema::hasTable('stock_transfers') || !StockTransfer::tracksReceiving()) {
            return ['rows' => [], 'summary' => ['deliveries' => 0, 'short' => 0, 'short_units' => 0, 'refused' => 0, 'refused_units' => 0, 'value' => 0]];
        }
        $lines = DB::table('stock_transfers as st')->leftJoin('inventory_items as ii', 'ii.id', '=', 'st.inventory_item_id')
            ->where('st.outlet_id', $outletId)->whereIn('st.status', [StockTransfer::ACCEPTED, StockTransfer::RETURNED])
            ->whereRaw('COALESCE(st.received_at, st.updated_at) BETWEEN ? AND ?', [$from->toDateTimeString(), $to->toDateTimeString()])
            ->get(['st.id', 'st.transfer_reference', 'st.status', 'st.quantity', 'st.received_quantity', 'st.received_by', 'st.received_at', 'st.updated_at', 'st.receive_note',
                'ii.name', 'ii.unit', DB::raw('COALESCE(st.sell_price, ii.sell_price, 0) as price')]);
        $names = User::query()->whereIn('id', $lines->pluck('received_by')->filter()->unique())->pluck('name', 'id');

        $rows = $lines->groupBy('transfer_reference')->map(function ($g, $ref) use ($names) {
            $first = $g->first();
            $refused = $first->status === StockTransfer::RETURNED;
            $issues = $g->map(function ($l) use ($refused) {
                $short = $refused ? (float) $l->quantity : max((float) $l->quantity - (float) ($l->received_quantity ?? $l->quantity), 0);

                return ['name' => $l->name, 'unit' => $l->unit, 'sent' => round((float) $l->quantity, 3), 'received' => $refused ? 0.0 : round((float) ($l->received_quantity ?? $l->quantity), 3),
                    'short' => round($short, 3), 'value' => round($short * (float) $l->price, 2)];
            })->filter(fn ($l) => $l['short'] > 0.0005)->values();

            return [
                'reference' => (string) $ref,
                'status' => $refused ? 'refused' : 'short',
                'at' => Carbon::parse($first->received_at ?? $first->updated_at)->toIso8601String(),
                'by' => $names[$first->received_by ?? ''] ?? null,
                'note' => $first->receive_note,
                'lines' => $issues->all(),
                'sent' => round((float) $g->sum('quantity'), 3),
                'short' => round((float) $issues->sum('short'), 3),
                'value' => round((float) $issues->sum('value'), 2),
            ];
        })->filter(fn ($r) => $r['short'] > 0.0005 && ($match($r['reference']) || collect($r['lines'])->contains(fn ($l) => $match($l['name']))))
            ->sortByDesc('at')->values();

        return [
            'rows' => $rows->all(),
            'summary' => [
                'deliveries' => $rows->count(),
                'short' => $rows->where('status', 'short')->count(),
                'short_units' => round((float) $rows->where('status', 'short')->sum('short'), 3),
                'refused' => $rows->where('status', 'refused')->count(),
                'refused_units' => round((float) $rows->where('status', 'refused')->sum('short'), 3),
                'value' => round((float) $rows->sum('value'), 2),
            ],
        ];
    }

    /** Items taken off open table bills (and tables cancelled), and items given away free or as samples. */
    private function voids(int $outletId, Carbon $from, Carbon $to, callable $match): array
    {
        $voids = collect();
        if (Schema::hasTable('outlet_table_order_lines')) {
            $voids = DB::table('outlet_table_order_lines as tl')->join('outlet_table_orders as tbo', 'tbo.id', '=', 'tl.table_order_id')
                ->leftJoin('inventory_items as ii', 'ii.id', '=', 'tl.inventory_item_id')
                ->where('tbo.outlet_id', $outletId)
                ->where(fn ($w) => $w->whereBetween('tl.voided_at', [$from, $to])
                    ->orWhere(fn ($c) => $c->whereNull('tl.voided_at')->where('tbo.status', 'cancelled')->whereBetween('tbo.closed_at', [$from, $to])))
                ->orderByDesc(DB::raw('COALESCE(tl.voided_at, tbo.closed_at)'))
                ->get(['tl.id', 'tl.item_name', 'tl.quantity', 'tl.voided_by', 'tl.voided_at', 'tl.void_reason', 'tbo.table_label', 'tbo.status as table_status',
                    'tbo.closed_by', 'tbo.closed_at', 'tbo.cancel_reason', 'ii.unit', DB::raw('COALESCE(ii.sell_price, 0) as price')])
                ->filter(fn ($l) => $match($l->item_name));
        }
        $free = DB::table('outlet_sale_items as osi')->join('outlet_sales as os', 'os.id', '=', 'osi.outlet_sale_id')
            ->leftJoin('inventory_items as ii', 'ii.id', '=', 'osi.inventory_item_id')
            ->where('os.outlet_id', $outletId)->whereBetween('os.sale_date', [$from, $to])->whereIn('osi.issue_type', ['free', 'sample'])
            ->when(Schema::hasColumn('outlet_sales', 'status'), fn ($q) => $q->where(fn ($w) => $w->whereNull('os.status')->orWhere('os.status', '!=', 'cancelled')))
            ->orderByDesc('os.sale_date')
            ->get(['osi.id', 'osi.item_name', 'osi.unit', 'osi.issue_type', 'osi.quantity', 'os.sale_number', 'os.sale_date', 'os.sold_by',
                DB::raw('COALESCE(ii.sell_price, osi.unit_price, 0) as price'), DB::raw('COALESCE(ii.unit_price, 0) as cost')])
            ->filter(fn ($l) => $match($l->item_name));

        $names = User::query()->whereIn('id', $voids->pluck('voided_by')->merge($voids->pluck('closed_by'))->merge($free->pluck('sold_by'))->filter()->unique())->pluck('name', 'id');
        $voidRows = $voids->map(fn ($l) => [
            'id' => (int) $l->id,
            'at' => Carbon::parse($l->voided_at ?? $l->closed_at)->toIso8601String(),
            'table' => $l->table_label,
            'kind' => $l->voided_at ? 'line' : 'table',
            'name' => $l->item_name, 'unit' => $l->unit, 'quantity' => round((float) $l->quantity, 3),
            'value' => round((float) $l->quantity * (float) $l->price, 2),
            'reason' => $l->voided_at ? $l->void_reason : $l->cancel_reason,
            'by' => $names[($l->voided_at ? $l->voided_by : $l->closed_by) ?? ''] ?? null,
        ])->values();
        $freeRows = $free->map(fn ($l) => [
            'id' => (int) $l->id,
            'at' => Carbon::parse($l->sale_date)->toIso8601String(),
            'bill' => $l->sale_number,
            'type' => $l->issue_type,
            'name' => $l->item_name, 'unit' => $l->unit, 'quantity' => round((float) $l->quantity, 3),
            'value' => round((float) $l->quantity * (float) $l->price, 2),
            'cost' => round((float) $l->quantity * (float) $l->cost, 2),
            'by' => $names[$l->sold_by ?? ''] ?? null,
        ])->values();

        return [
            'rows' => $voidRows->all(),
            'free' => $freeRows->all(),
            'summary' => [
                'voids' => $voidRows->count(),
                'void_units' => round((float) $voidRows->sum('quantity'), 3),
                'void_value' => round((float) $voidRows->sum('value'), 2),
                'tables_cancelled' => $voidRows->where('kind', 'table')->pluck('table')->unique()->count(),
                'free_lines' => $freeRows->count(),
                'free_units' => round((float) $freeRows->sum('quantity'), 3),
                'free_value' => round((float) $freeRows->sum('value'), 2),
                'free_cost' => round((float) $freeRows->sum('cost'), 2),
            ],
        ];
    }

    // ------------------------------------------------------------------ data

    /** Every return line of the outlet with its return's reason, status and dates. */
    private function returnLines(int $outletId): Collection
    {
        if (!OutletStockReturn::tableExists()) {
            return collect();
        }
        $hasWaste = Schema::hasColumn('outlet_stock_return_lines', 'wasted_quantity');

        return DB::table('outlet_stock_return_lines as rl')->join('outlet_stock_returns as sr', 'sr.id', '=', 'rl.return_id')
            ->where('sr.outlet_id', $outletId)
            ->get(array_values(array_filter(['rl.id', 'rl.inventory_item_id', 'rl.item_name', 'rl.unit', 'rl.quantity', 'rl.received_quantity', 'rl.restocked_quantity',
                $hasWaste ? 'rl.wasted_quantity' : null, $hasWaste ? 'rl.waste_reason' : null, $hasWaste ? 'rl.cost_price' : null, 'rl.sell_price', 'rl.unit_price',
                'sr.reference', 'sr.reason', 'sr.status', 'sr.sent_at', 'sr.received_at', 'sr.receive_note'])))
            ->map(function ($l) {
                $l->sent = Carbon::parse($l->sent_at);
                $l->counted = $l->received_at ? Carbon::parse($l->received_at) : null;

                return $l;
            });
    }

    /** Lines the factory wrote off, counted in during the period. */
    private function wasteLines(int $outletId, Carbon $from, Carbon $to): Collection
    {
        return $this->returnLines($outletId)
            ->filter(fn ($l) => $l->status === OutletStockReturn::RECEIVED && $l->counted && $l->counted->between($from, $to) && (float) ($l->wasted_quantity ?? 0) > 0.0005)
            ->map(function ($l) {
                $l->wasted = (float) $l->wasted_quantity;
                $l->cost = $l->wasted * (float) ($l->cost_price ?? 0);
                $l->value = $l->wasted * (float) $l->sell_price;

                return $l;
            })->sortByDesc(fn ($l) => $l->counted->timestamp)->values();
    }

    private function receivedQty(int $outletId, Carbon $from, Carbon $to): Collection
    {
        if (!Schema::hasTable('stock_transfers')) {
            return collect();
        }
        $when = StockTransfer::tracksReceiving() ? 'COALESCE(st.received_at, st.transferred_at, st.created_at)' : 'COALESCE(st.transferred_at, st.created_at)';

        return StockTransfer::onlyReceived(DB::table('stock_transfers as st')->where('st.outlet_id', $outletId), 'st')
            ->whereRaw("{$when} BETWEEN ? AND ?", [$from->toDateTimeString(), $to->toDateTimeString()])
            ->groupBy('st.inventory_item_id')
            ->selectRaw('st.inventory_item_id, SUM(' . StockTransfer::receivedQuantitySql('st') . ') as qty')
            ->pluck('qty', 'inventory_item_id');
    }

    private function soldQty(int $outletId, Carbon $from, Carbon $to): Collection
    {
        return DB::table('outlet_sale_items as osi')->join('outlet_sales as os', 'os.id', '=', 'osi.outlet_sale_id')
            ->where('os.outlet_id', $outletId)->whereBetween('os.sale_date', [$from, $to])
            ->groupBy('osi.inventory_item_id')->selectRaw('osi.inventory_item_id, SUM(osi.quantity) as qty')->pluck('qty', 'inventory_item_id');
    }
}
