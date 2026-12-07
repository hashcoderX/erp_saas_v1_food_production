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
use Illuminate\Validation\Rule;

/**
 * Stock reports (/outlet-pos, Reports → Stock):
 *  - on_hand:   what is here now, what it is worth, and how many days it lasts at the recent rate of sale
 *  - movement:  per item over a period: opening + received − sold − returned = closing
 *  - received:  stock received from the factory (and what was short or sent back)
 *  - returns:   stock sent back to the factory, and what the factory did with it
 *  - reorder:   items at or below their minimum, or running out soon, with a suggested quantity to ask for
 *  - slow:      items in stock that sold little or nothing in the period
 *
 * Stock here follows the same rules as everywhere in the POS: received transfers in, sales out, returns to
 * the factory out (from when they are sent; a cancelled return gives the stock back). Items served on open
 * table bills are out of "available" but not yet sold, so they show separately.
 */
class OutletPosStockReportsController extends OutletPosSaleController
{
    public const REPORTS = ['on_hand', 'movement', 'received', 'returns', 'reorder', 'slow'];
    private const RATE_DAYS = 14; // recent rate of sale for days of cover and reorder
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
            'category' => 'nullable|string|max:100',
            'q' => 'nullable|string|max:60',
            'level' => ['nullable', Rule::in(['ok', 'low', 'out'])],
        ], ['to.after_or_equal' => 'The end date is before the start date.']);
        if ($validator->fails()) {
            return response()->json(['message' => $validator->errors()->first(), 'errors' => $validator->errors()], 422);
        }
        $f = $validator->validated();
        $report = $f['report'] ?? 'on_hand';
        $from = Carbon::parse($f['from'] ?? now()->startOfMonth()->toDateString())->startOfDay();
        $to = Carbon::parse($f['to'] ?? now()->toDateString())->endOfDay();
        if ($from->diffInDays($to) + 1 > self::MAX_DAYS) {
            return response()->json(['message' => 'Pick a period of up to one year.'], 422);
        }

        $franchise = $outlet->isFranchise();
        $category = trim((string) ($f['category'] ?? ''));
        $term = mb_strtolower(trim((string) ($f['q'] ?? '')));
        $match = fn ($name, $code, $cat) => ($category === '' || $cat === $category)
            && ($term === '' || str_contains(mb_strtolower($name . ' ' . $code), $term));

        // Everything in stock now (the same figures the counter sells from), with the recent rate of sale.
        $rate = $this->soldPerItem($outlet->id, now()->subDays(self::RATE_DAYS - 1)->startOfDay(), now()->endOfDay());
        $now = $this->stock($outlet->id)->map(function ($r) use ($outlet, $rate, $franchise) {
            $available = round((float) $r->available_qty, 3);
            $minimum = round((float) $r->minimum_qty, 3);
            $price = round((float) $r->price, 2);
            $perDay = round((float) ($rate[$r->inventory_item_id] ?? 0) / self::RATE_DAYS, 3);
            $cover = $perDay > 0 ? round(max($available, 0) / $perDay, 1) : null;

            return [
                'id' => (int) $r->inventory_item_id,
                'code' => (string) ($r->code ?? ''),
                'name' => (string) $r->name,
                'unit' => $r->unit,
                'category' => trim((string) ($r->category ?? '')) ?: 'Other',
                'received' => round((float) $r->received_qty, 3),
                'sold' => round((float) $r->sold_qty, 3),
                'returned' => round((float) ($r->returned_qty ?? 0), 3),
                'on_tables' => round((float) $r->table_qty, 3),
                'available' => $available,
                'minimum' => $minimum,
                'price' => $price,
                'outlet_price' => $franchise ? $outlet->supplyPrice($price) : $price,
                'value' => round(max($available, 0) * $price, 2),
                'outlet_value' => round(max($available, 0) * ($franchise ? $outlet->supplyPrice($price) : $price), 2),
                'per_day' => $perDay,
                'days_cover' => $cover,
                'level' => $available <= 0.0005 ? 'out' : ($available <= $minimum ? 'low' : 'ok'),
            ];
        });
        $categories = $now->pluck('category')->unique()->sort()->values();
        $items = $now->filter(fn ($r) => $match($r['name'], $r['code'], $r['category']))->values();

        $data = match ($report) {
            'on_hand' => $this->onHand($items, $f['level'] ?? null),
            'movement' => $this->movement($outlet->id, $items, $from, $to),
            'received' => $this->received($outlet, $from, $to, $match),
            'returns' => $this->returns($outlet->id, $from, $to, $match),
            'reorder' => $this->reorder($items, $outlet->id),
            'slow' => $this->slow($outlet->id, $items, $from, $to),
        };

        return response()->json(['data' => [
            'report' => $report,
            'from' => $from->toDateString(),
            'to' => $to->toDateString(),
            'rate_days' => self::RATE_DAYS,
            'outlet' => [
                'name' => $outlet->name,
                'code' => $outlet->code,
                'business_model' => $outlet->business_model,
                'discount_percent' => $outlet->supplyDiscount(),
            ],
            'generated_at' => now()->toIso8601String(),
            'filters' => ['categories' => $categories],
        ] + $data]);
    }

    // ------------------------------------------------------------------ reports

    private function onHand(Collection $items, ?string $level): array
    {
        $rows = $items->when($level, fn ($c) => $c->where('level', $level))->sortBy(fn ($r) => mb_strtolower($r['category'] . ' ' . $r['name']))->values();

        return [
            'rows' => $rows->all(),
            'summary' => [
                'items' => $items->count(),
                'units' => round((float) $items->sum(fn ($r) => max($r['available'], 0)), 3),
                'value' => round((float) $items->sum('value'), 2),
                'outlet_value' => round((float) $items->sum('outlet_value'), 2),
                'on_tables' => round((float) $items->sum('on_tables'), 3),
                'ok' => $items->where('level', 'ok')->count(),
                'low' => $items->where('level', 'low')->count(),
                'out' => $items->where('level', 'out')->count(),
                'by_category' => $items->groupBy('category')->map(fn ($g, $c) => [
                    'category' => (string) $c, 'items' => $g->count(),
                    'units' => round((float) $g->sum(fn ($r) => max($r['available'], 0)), 3), 'value' => round((float) $g->sum('value'), 2),
                ])->sortByDesc('value')->values()->all(),
            ],
        ];
    }

    /** Per item: what it was at the start, what came in and went out during the period, and what it was at the end. */
    private function movement(int $outletId, Collection $items, Carbon $from, Carbon $to): array
    {
        $ids = $items->pluck('id');
        $in = $this->receivedEvents($outletId);
        $sold = $this->soldEvents($outletId);
        $back = $this->returnEvents($outletId);

        $sum = fn (Collection $events, int $id, ?Carbon $after, Carbon $before) => (float) $events->where('item', $id)
            ->filter(fn ($e) => ($after === null || $e->at->gte($after)) && $e->at->lte($before))->sum('qty');
        $beforeFrom = $from->copy()->subSecond();

        $rows = $items->map(function ($r) use ($sum, $in, $sold, $back, $from, $to, $beforeFrom) {
            $id = $r['id'];
            $opening = $sum($in, $id, null, $beforeFrom) - $sum($sold, $id, null, $beforeFrom) - $sum($back, $id, null, $beforeFrom);
            $received = $sum($in, $id, $from, $to);
            $soldQty = $sum($sold, $id, $from, $to);
            $returned = $sum($back, $id, $from, $to);
            $closing = $opening + $received - $soldQty - $returned;

            return [
                'id' => $id, 'code' => $r['code'], 'name' => $r['name'], 'unit' => $r['unit'], 'category' => $r['category'], 'price' => $r['price'],
                'opening' => round($opening, 3), 'received' => round($received, 3), 'sold' => round($soldQty, 3), 'returned' => round($returned, 3),
                'closing' => round($closing, 3), 'closing_value' => round(max($closing, 0) * $r['price'], 2),
            ];
        })->filter(fn ($r) => abs($r['opening']) + $r['received'] + $r['sold'] + $r['returned'] + abs($r['closing']) > 0.0005)
            ->sortBy(fn ($r) => mb_strtolower($r['category'] . ' ' . $r['name']))->values();

        $t = fn ($k) => round((float) $rows->sum($k), 3);

        return [
            'rows' => $rows->all(),
            'summary' => [
                'opening' => $t('opening'), 'received' => $t('received'), 'sold' => $t('sold'), 'returned' => $t('returned'), 'closing' => $t('closing'),
                'closing_value' => round((float) $rows->sum('closing_value'), 2),
                'ids' => $ids->count(),
            ],
        ];
    }

    /** Transfers from the factory over the period: when they arrived, what was short, what they cost the outlet. */
    private function received(Outlet $outlet, Carbon $from, Carbon $to, callable $match): array
    {
        if (!Schema::hasTable('stock_transfers')) {
            return ['rows' => [], 'summary' => []];
        }
        $tracks = StockTransfer::tracksReceiving();
        $when = $tracks ? 'COALESCE(st.received_at, st.transferred_at, st.created_at)' : 'COALESCE(st.transferred_at, st.created_at)';
        $lines = DB::table('stock_transfers as st')
            ->leftJoin('inventory_items as ii', 'ii.id', '=', 'st.inventory_item_id')
            ->where('st.outlet_id', $outlet->id)
            ->whereRaw("{$when} BETWEEN ? AND ?", [$from->toDateTimeString(), $to->toDateTimeString()])
            ->orderByRaw("{$when} DESC")
            ->get(array_values(array_filter([
                'st.id', 'st.transfer_reference', 'st.inventory_item_id', 'st.quantity', DB::raw("{$when} as at"), 'ii.name', 'ii.code', 'ii.unit',
                Schema::hasColumn('inventory_items', 'category') ? 'ii.category' : null,
                $tracks ? 'st.status' : null, $tracks ? 'st.received_quantity' : null, $tracks ? 'st.received_by' : null,
                $tracks ? 'st.receive_note' : null, Schema::hasColumn('stock_transfers', 'transferred_at') ? 'st.transferred_at' : null,
                Schema::hasColumn('stock_transfers', 'unit_price') ? 'st.unit_price' : null, Schema::hasColumn('stock_transfers', 'sell_price') ? 'st.sell_price' : null,
            ])))
            ->filter(fn ($l) => $match((string) $l->name, (string) $l->code, trim((string) ($l->category ?? '')) ?: 'Other'));

        $names = DB::table('users')->whereIn('id', $lines->pluck('received_by')->filter()->unique())->pluck('name', 'id');
        $rows = $lines->groupBy('transfer_reference')->map(function ($g, $ref) use ($names) {
            $first = $g->first();
            $status = $first->status ?? 'accepted';
            $got = fn ($l) => $status === StockTransfer::RETURNED ? 0.0 : ($status === StockTransfer::PENDING ? 0.0 : (float) ($l->received_quantity ?? $l->quantity));
            $sent = (float) $g->sum('quantity');
            $arrived = (float) $g->sum($got);

            return [
                'reference' => (string) $ref,
                'status' => $status,
                'sent_at' => !empty($first->transferred_at) ? Carbon::parse($first->transferred_at)->toIso8601String() : null,
                'at' => Carbon::parse($first->at)->toIso8601String(),
                'received_by' => $names[$first->received_by ?? ''] ?? null,
                'note' => $first->receive_note ?? null,
                'lines' => $g->map(fn ($l) => [
                    'name' => $l->name, 'unit' => $l->unit, 'sent' => round((float) $l->quantity, 3), 'received' => round($got($l), 3),
                    'sell_price' => round((float) ($l->sell_price ?? 0), 2), 'unit_price' => round((float) ($l->unit_price ?? 0), 2),
                ])->values()->all(),
                'items' => $g->count(),
                'sent' => round($sent, 3),
                'received' => round($arrived, 3),
                'short' => $status === StockTransfer::ACCEPTED || $status === null ? round(max($sent - $arrived, 0), 3) : 0.0,
                'value' => round((float) $g->sum(fn ($l) => $got($l) * (float) ($l->sell_price ?? 0)), 2),
                'invoice' => round((float) $g->sum(fn ($l) => $got($l) * (float) ($l->unit_price ?? 0)), 2),
            ];
        })->sortByDesc('at')->values();

        $done = $rows->whereNotIn('status', [StockTransfer::PENDING, StockTransfer::RETURNED]);

        return [
            'rows' => $rows->all(),
            'summary' => [
                'transfers' => $done->count(),
                'units' => round((float) $done->sum('received'), 3),
                'short' => round((float) $done->sum('short'), 3),
                'value' => round((float) $done->sum('value'), 2),
                'invoice' => round((float) $done->sum('invoice'), 2),
                'sent_back' => $rows->where('status', StockTransfer::RETURNED)->count(),
                'pending' => $rows->where('status', StockTransfer::PENDING)->count(),
            ],
        ];
    }

    /** Returns to the factory sent in the period, per item, and what the factory did with them. */
    private function returns(int $outletId, Carbon $from, Carbon $to, callable $match): array
    {
        if (!OutletStockReturn::tableExists()) {
            return ['rows' => [], 'summary' => []];
        }
        $hasWaste = Schema::hasColumn('outlet_stock_return_lines', 'wasted_quantity');
        $lines = DB::table('outlet_stock_return_lines as rl')
            ->join('outlet_stock_returns as sr', 'sr.id', '=', 'rl.return_id')
            ->leftJoin('inventory_items as ii', 'ii.id', '=', 'rl.inventory_item_id')
            ->where('sr.outlet_id', $outletId)
            ->whereBetween('sr.sent_at', [$from, $to])
            ->orderByDesc('sr.sent_at')
            ->get(array_values(array_filter(['sr.reference', 'sr.reason', 'sr.status', 'sr.sent_at', 'rl.inventory_item_id', 'rl.item_name', 'rl.unit', 'ii.code',
                Schema::hasColumn('inventory_items', 'category') ? 'ii.category' : null, 'rl.quantity', 'rl.received_quantity', 'rl.restocked_quantity',
                $hasWaste ? 'rl.wasted_quantity' : null, $hasWaste ? 'rl.waste_reason' : null, 'rl.sell_price', 'rl.unit_price'])))
            ->filter(fn ($l) => $match((string) $l->item_name, (string) $l->code, trim((string) ($l->category ?? '')) ?: 'Other'));

        $live = $lines->where('status', '!=', OutletStockReturn::CANCELLED);
        $byItem = $live->groupBy('inventory_item_id')->map(function ($g) {
            $first = $g->first();
            $received = $g->where('status', OutletStockReturn::RECEIVED);

            return [
                'id' => (int) $first->inventory_item_id,
                'name' => $first->item_name,
                'unit' => $first->unit,
                'returns' => $g->pluck('reference')->unique()->count(),
                'quantity' => round((float) $g->sum('quantity'), 3),
                'leftover' => round((float) $g->where('reason', 'leftover')->sum('quantity'), 3),
                'expired' => round((float) $g->where('reason', 'expired')->sum('quantity'), 3),
                'damaged' => round((float) $g->whereIn('reason', ['damaged', 'other'])->sum('quantity'), 3),
                'pending' => round((float) $g->where('status', OutletStockReturn::PENDING)->sum('quantity'), 3),
                'restocked' => round((float) $received->sum('restocked_quantity'), 3),
                'wasted' => round((float) $received->sum(fn ($l) => (float) ($l->wasted_quantity ?? 0)), 3),
                'value' => round((float) $g->sum(fn ($l) => (float) $l->quantity * (float) $l->sell_price), 2),
                'credit' => round((float) $g->sum(fn ($l) => (float) ($l->status === OutletStockReturn::RECEIVED ? $l->received_quantity : $l->quantity) * (float) $l->unit_price), 2),
            ];
        })->sortByDesc('quantity')->values();

        $refs = $lines->groupBy('reference')->map(fn ($g, $ref) => [
            'reference' => (string) $ref, 'reason' => $g->first()->reason, 'status' => $g->first()->status,
            'sent_at' => Carbon::parse($g->first()->sent_at)->toIso8601String(), 'items' => $g->count(), 'quantity' => round((float) $g->sum('quantity'), 3),
        ])->values();

        return [
            'rows' => $byItem->all(),
            'list' => $refs->all(),
            'summary' => [
                'returns' => $refs->where('status', '!=', OutletStockReturn::CANCELLED)->count(),
                'cancelled' => $refs->where('status', OutletStockReturn::CANCELLED)->count(),
                'units' => round((float) $live->sum('quantity'), 3),
                'leftover' => round((float) $live->where('reason', 'leftover')->sum('quantity'), 3),
                'restocked' => round((float) $byItem->sum('restocked'), 3),
                'wasted' => round((float) $byItem->sum('wasted'), 3),
                'pending' => round((float) $byItem->sum('pending'), 3),
                'value' => round((float) $byItem->sum('value'), 2),
                'credit' => round((float) $byItem->sum('credit'), 2),
            ],
        ];
    }

    /**
     * What to ask the factory for: items out, at or below their minimum, or with less than three days left at the
     * recent rate of sale. The suggestion tops each up to a week of sales (and at least twice its minimum),
     * less anything already on the way.
     */
    private function reorder(Collection $items, int $outletId): array
    {
        $incoming = StockTransfer::tracksReceiving()
            ? DB::table('stock_transfers')->where('outlet_id', $outletId)->where('status', StockTransfer::PENDING)
                ->groupBy('inventory_item_id')->selectRaw('inventory_item_id, SUM(quantity) as qty')->pluck('qty', 'inventory_item_id')
            : collect();

        $rows = $items->map(function ($r) use ($incoming) {
            $coming = round((float) ($incoming[$r['id']] ?? 0), 3);
            $target = max($r['per_day'] * 7, $r['minimum'] * 2);
            $suggest = max(ceil($target - max($r['available'], 0) - $coming), 0);
            $why = $r['level'] === 'out' ? 'Out of stock' : ($r['level'] === 'low' ? 'At or below minimum' : ($r['days_cover'] !== null && $r['days_cover'] < 3 ? 'Less than 3 days left' : null));

            return $r + ['incoming' => $coming, 'suggested' => (float) $suggest, 'reason' => $why];
        })->filter(fn ($r) => $r['reason'] !== null)
            ->sortBy(fn ($r) => sprintf('%d-%012.3f', $r['level'] === 'out' ? 0 : ($r['level'] === 'low' ? 1 : 2), $r['days_cover'] ?? 0))->values();

        return [
            'rows' => $rows->all(),
            'summary' => [
                'items' => $rows->count(),
                'out' => $rows->where('level', 'out')->count(),
                'low' => $rows->where('level', 'low')->count(),
                'units' => round((float) $rows->sum('suggested'), 3),
                'value' => round((float) $rows->sum(fn ($r) => $r['suggested'] * $r['outlet_price']), 2),
            ],
        ];
    }

    /** Items with stock that sold least in the period, with the last time each sold at all. */
    private function slow(int $outletId, Collection $items, Carbon $from, Carbon $to): array
    {
        $sold = $this->soldPerItem($outletId, $from, $to);
        $last = DB::table('outlet_sale_items as osi')->join('outlet_sales as os', 'os.id', '=', 'osi.outlet_sale_id')
            ->where('os.outlet_id', $outletId)->groupBy('osi.inventory_item_id')
            ->selectRaw('osi.inventory_item_id, MAX(os.sale_date) as last_sale')->pluck('last_sale', 'inventory_item_id');
        $days = (int) round($from->copy()->startOfDay()->diffInDays($to->copy()->startOfDay())) + 1;

        $rows = $items->filter(fn ($r) => $r['available'] > 0.0005)->map(function ($r) use ($sold, $last, $days) {
            $qty = round((float) ($sold[$r['id']] ?? 0), 3);
            $lastSale = $last[$r['id']] ?? null;

            return $r + [
                'sold_in_period' => $qty,
                'sold_per_day' => round($qty / max($days, 1), 3),
                'last_sale_at' => $lastSale ? Carbon::parse($lastSale)->toIso8601String() : null,
                'days_since_sale' => $lastSale ? (int) Carbon::parse($lastSale)->startOfDay()->diffInDays(now()->startOfDay()) : null,
                'stock_days' => $qty > 0 ? round($r['available'] / ($qty / max($days, 1)), 1) : null,
            ];
        })->sortBy(fn ($r) => sprintf('%012.3f-%012.2f', $r['sold_in_period'], 1e9 - $r['value']))->values();

        return [
            'rows' => $rows->all(),
            'summary' => [
                'items' => $rows->count(),
                'not_sold' => $rows->where('sold_in_period', 0)->count(),
                'value_not_sold' => round((float) $rows->where('sold_in_period', 0)->sum('value'), 2),
                'days' => $days,
            ],
        ];
    }

    // ------------------------------------------------------------------ events

    private function soldPerItem(int $outletId, Carbon $from, Carbon $to): Collection
    {
        return DB::table('outlet_sale_items as osi')->join('outlet_sales as os', 'os.id', '=', 'osi.outlet_sale_id')
            ->where('os.outlet_id', $outletId)->whereBetween('os.sale_date', [$from, $to])
            ->groupBy('osi.inventory_item_id')->selectRaw('osi.inventory_item_id, SUM(osi.quantity) as qty')->pluck('qty', 'inventory_item_id');
    }

    /** Received transfer lines as (item, qty, at). */
    private function receivedEvents(int $outletId): Collection
    {
        $when = StockTransfer::tracksReceiving() ? 'COALESCE(st.received_at, st.transferred_at, st.created_at)' : 'COALESCE(st.transferred_at, st.created_at)';

        return StockTransfer::onlyReceived(DB::table('stock_transfers as st')->where('st.outlet_id', $outletId), 'st')
            ->get(['st.inventory_item_id as item', DB::raw(StockTransfer::receivedQuantitySql('st') . ' as qty'), DB::raw("{$when} as at")])
            ->map(fn ($e) => $this->event($e));
    }

    /** Sold lines as (item, qty, at), counted the way the counter's stock counts them. */
    private function soldEvents(int $outletId): Collection
    {
        return DB::table('outlet_sale_items as osi')->join('outlet_sales as os', 'os.id', '=', 'osi.outlet_sale_id')
            ->where('os.outlet_id', $outletId)
            ->get(['osi.inventory_item_id as item', 'osi.quantity as qty', 'os.sale_date as at'])
            ->map(fn ($e) => $this->event($e));
    }

    /** Lines sent back to the factory as (item, qty, at); cancelled returns don't count. */
    private function returnEvents(int $outletId): Collection
    {
        if (!OutletStockReturn::tableExists()) {
            return collect();
        }

        return DB::table('outlet_stock_return_lines as rl')->join('outlet_stock_returns as sr', 'sr.id', '=', 'rl.return_id')
            ->where('sr.outlet_id', $outletId)->whereIn('sr.status', [OutletStockReturn::PENDING, OutletStockReturn::RECEIVED])
            ->get(['rl.inventory_item_id as item', 'rl.quantity as qty', 'sr.sent_at as at'])
            ->map(fn ($e) => $this->event($e));
    }

    private function event(object $e): object
    {
        $e->item = (int) $e->item;
        $e->qty = (float) $e->qty;
        $e->at = Carbon::parse($e->at);

        return $e;
    }
}
