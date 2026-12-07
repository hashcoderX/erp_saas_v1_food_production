<?php

namespace App\Http\Controllers;

use App\Models\Outlet;
use App\Models\OutletCashier;
use App\Models\OutletSale;
use App\Models\StockTransfer;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * The outlet POS app (/outlet-pos): the public lookup behind an outlet's POS link, the signed-in session,
 * and the dashboard. Everything is for the outlet the signed-in user works at (its own login or one of
 * its active cashiers); an administrator without an outlet gets a 403 here.
 */
class OutletPosAppController extends Controller
{
    /** Minutes since a login's last request for its counter to count as online. */
    private const ONLINE_MINUTES = 5;

    /** Minutes since a counter's last bill for it to count as selling right now. */
    private const SELLING_MINUTES = 10;

    /** Public: which outlet a POS link opens, so its sign-in page can show the outlet's name. */
    public function access(string $key): JsonResponse
    {
        $outlet = Outlet::forPosAccessKey($key);
        if (!$outlet) {
            return response()->json([
                'message' => "This POS link doesn't work any more. Ask your manager for the outlet's current link.",
            ], 404);
        }

        return response()->json(['data' => $outlet->only(['name', 'code'])]);
    }

    /** Who is signed in, at which outlet and at which counter. */
    public function session(Request $request): JsonResponse
    {
        $user = $request->user();
        $outlet = $this->outletFor($user);
        if (!$outlet) {
            return $this->notOutletStaff();
        }

        $cashier = $outlet->cashiers()->where('user_id', $user->id)->first();

        return response()->json([
            'data' => [
                'user' => ['id' => $user->id, 'name' => $cashier->name ?? $user->name, 'email' => $user->email],
                'outlet' => $outlet->only(['id', 'name', 'code', 'business_model', 'franchise_discount']),
                'is_outlet_login' => (int) $outlet->user_id === (int) $user->id,
                'counter' => $cashier ? $cashier->only([
                    'counter_name', 'pos_device', 'pos_screen_size', 'printer_paper', 'printer_connection',
                    'has_barcode_scanner', 'has_cash_drawer', 'has_weighing_scale',
                ]) : null,
            ],
        ]);
    }

    public function dashboard(Request $request): JsonResponse
    {
        $user = $request->user();
        $outlet = $this->outletFor($user);
        if (!$outlet) {
            return $this->notOutletStaff();
        }

        $period = $this->period((string) $request->query('period', 'today'));
        $sales = $this->salesBetween($outlet->id, $period['from'], $period['to'])
            ->get(['id', 'sale_number', 'sale_date', 'customer_name', 'total_amount', 'balance_amount', 'payment_type', 'sold_by', 'total_quantity', 'loyalty_customer_id',
                ...(Schema::hasColumn('outlet_sales', 'card_amount') ? ['card_amount'] : [])]);
        $previous = $this->salesBetween($outlet->id, $period['prev_from'], $period['prev_to'])
            ->selectRaw('COUNT(*) as bills, COALESCE(SUM(total_amount),0) as sales, COALESCE(SUM(total_quantity),0) as items')
            ->first();

        $cashiers = $outlet->cashiers()->with('user:id,name')->orderBy('counter_name')->get();

        return response()->json([
            'data' => [
                'outlet' => $outlet->only(['id', 'name', 'code']),
                'period' => [
                    'key' => $period['key'],
                    'from' => $period['from']->toIso8601String(),
                    'to' => $period['to']->toIso8601String(),
                    'compare_label' => $period['compare_label'],
                ],
                'kpis' => $this->kpis($sales, $previous),
                'buckets' => $this->buckets($sales, $period),
                'payments' => $this->payments($sales),
                'cashiers' => $this->cashierSales($outlet, $cashiers, $sales),
                'counters' => $this->counters($outlet, $cashiers),
                'low_stock' => $this->lowStock($outlet->id),
                'incoming_transfers' => StockTransfer::tracksReceiving()
                    ? DB::table('stock_transfers')->where('outlet_id', $outlet->id)->where('status', 'pending')->distinct()->count('transfer_reference')
                    : 0,
                'bills' => $this->presentBills($outlet, $cashiers, $sales->sortByDesc(fn ($s) => Carbon::parse($s->sale_date)->format('YmdHis') . str_pad((string) $s->id, 12, '0', STR_PAD_LEFT))->take(8)->values()),
                'generated_at' => now()->toIso8601String(),
            ],
        ]);
    }

    /** Bills at this outlet whose number, customer or item matches the search, newest first. */
    public function bills(Request $request): JsonResponse
    {
        $user = $request->user();
        $outlet = $this->outletFor($user);
        if (!$outlet) {
            return $this->notOutletStaff();
        }

        $q = trim((string) $request->query('q', ''));
        if (mb_strlen($q) < 2) {
            return response()->json(['data' => []]);
        }
        $like = '%' . str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $q) . '%';

        $sales = OutletSale::query()
            ->where('outlet_id', $outlet->id)
            ->where(fn ($s) => $s->whereNull('status')->orWhere('status', '!=', 'cancelled'))
            ->where(function ($s) use ($like) {
                $s->where('sale_number', 'like', $like)
                    ->orWhere('customer_name', 'like', $like)
                    ->orWhereHas('items', fn ($i) => $i->where('item_name', 'like', $like)->orWhere('item_code', 'like', $like));
            })
            ->orderByDesc('sale_date')
            ->orderByDesc('id')
            ->limit(20)
            ->get(['id', 'sale_number', 'sale_date', 'customer_name', 'total_amount', 'balance_amount', 'payment_type', 'sold_by', 'loyalty_customer_id']);

        $cashiers = $outlet->cashiers()->get();

        return response()->json(['data' => $this->presentBills($outlet, $cashiers, $sales)]);
    }

    /** The outlet the user sells at: its own login, or one of its cashiers who is switched on. */
    private function outletFor(?User $user): ?Outlet
    {
        return Outlet::forPosUser($user);
    }

    private function notOutletStaff(): JsonResponse
    {
        return response()->json([
            'message' => "This login doesn't belong to an active outlet. Sign in with the outlet's login or a cashier login.",
        ], 403);
    }

    private function salesBetween(int $outletId, Carbon $from, Carbon $to)
    {
        return OutletSale::query()
            ->where('outlet_id', $outletId)
            ->whereBetween('sale_date', [$from, $to])
            ->where(fn ($q) => $q->whereNull('status')->orWhere('status', '!=', 'cancelled'));
    }

    /**
     * The period shown and the one it is compared with. Today runs to now and is compared with the same
     * weekday last week up to the same time, so a morning isn't measured against a whole day.
     */
    private function period(string $key): array
    {
        $now = now();

        switch ($key) {
            case 'yesterday':
                $from = $now->copy()->subDay()->startOfDay();
                $to = $from->copy()->endOfDay();
                $prevFrom = $from->copy()->subWeek();

                return [
                    'key' => 'yesterday', 'from' => $from, 'to' => $to, 'unit' => 'hour',
                    'prev_from' => $prevFrom, 'prev_to' => $prevFrom->copy()->endOfDay(),
                    'compare_label' => 'vs ' . $prevFrom->format('D j M'),
                ];
            case 'week':
                $from = $now->copy()->startOfWeek(Carbon::MONDAY);

                return [
                    'key' => 'week', 'from' => $from, 'to' => $now, 'unit' => 'day',
                    'prev_from' => $from->copy()->subWeek(), 'prev_to' => $now->copy()->subWeek(),
                    'compare_label' => 'vs last week',
                ];
            case 'month':
                $from = $now->copy()->startOfMonth();
                $prevFrom = $from->copy()->subMonthNoOverflow();
                $prevTo = $prevFrom->copy()->addSeconds($from->diffInSeconds($now));

                return [
                    'key' => 'month', 'from' => $from, 'to' => $now, 'unit' => 'day',
                    'prev_from' => $prevFrom, 'prev_to' => $prevTo->min($prevFrom->copy()->endOfMonth()),
                    'compare_label' => 'vs last month',
                ];
            default:
                $from = $now->copy()->startOfDay();

                return [
                    'key' => 'today', 'from' => $from, 'to' => $now, 'unit' => 'hour',
                    'prev_from' => $from->copy()->subWeek(), 'prev_to' => $now->copy()->subWeek(),
                    'compare_label' => 'vs last ' . $now->format('D'),
                ];
        }
    }

    private function kpis(Collection $sales, $previous): array
    {
        $total = round((float) $sales->sum('total_amount'), 2);
        $bills = $sales->count();
        $items = round((float) $sales->sum('total_quantity'), 2);
        $prevTotal = (float) ($previous->sales ?? 0);
        $prevBills = (int) ($previous->bills ?? 0);
        $prevItems = (float) ($previous->items ?? 0);

        return [
            'sales' => ['value' => $total, 'previous' => round($prevTotal, 2)],
            'bills' => ['value' => $bills, 'previous' => $prevBills],
            'average_bill' => [
                'value' => $bills > 0 ? round($total / $bills, 2) : 0,
                'previous' => $prevBills > 0 ? round($prevTotal / $prevBills, 2) : 0,
            ],
            'items' => ['value' => $items, 'previous' => round($prevItems, 2)],
        ];
    }

    /** Sales per hour for a day (at least 08:00–20:00), or per day for a week or month. */
    private function buckets(Collection $sales, array $period): array
    {
        if ($period['unit'] === 'hour') {
            $byHour = $sales->groupBy(fn ($s) => (int) Carbon::parse($s->sale_date)->format('G'));
            $hours = $byHour->keys();
            $first = min(8, $hours->min() ?? 8);
            $last = max(20, $hours->max() ?? 20);
            if ($period['key'] === 'today') {
                $last = max($last, min(23, (int) now()->format('G')));
            }

            return collect(range($first, $last))->map(fn ($h) => [
                'label' => str_pad((string) $h, 2, '0', STR_PAD_LEFT),
                'title' => sprintf('%02d:00', $h),
                'value' => round((float) ($byHour->get($h)?->sum('total_amount') ?? 0), 2),
            ])->all();
        }

        $byDay = $sales->groupBy(fn ($s) => Carbon::parse($s->sale_date)->toDateString());
        $days = [];
        $end = $period['key'] === 'week' ? $period['from']->copy()->addDays(6) : $period['to']->copy();
        for ($d = $period['from']->copy()->startOfDay(); $d->lte($end); $d->addDay()) {
            $days[] = [
                'label' => $period['key'] === 'week' ? $d->format('D') : $d->format('j'),
                'title' => $d->format('D j M'),
                'value' => round((float) ($byDay->get($d->toDateString())?->sum('total_amount') ?? 0), 2),
            ];
        }

        return $days;
    }

    /** Money taken by each way of paying; what customers still owe shows as credit. */
    private function payments(Collection $sales): array
    {
        $rows = [];
        foreach ($sales as $s) {
            $balance = max((float) $s->balance_amount, 0);
            $paid = max((float) $s->total_amount - $balance, 0);
            $type = strtolower((string) ($s->payment_type ?: 'cash'));
            $type = $type === 'bank_transfer' ? 'bank' : $type;
            $card = (float) ($s->card_amount ?? 0);
            if ($card > 0 && $card < $paid) {
                // Split between cash and card at the counter.
                $rows['card'] = ($rows['card'] ?? 0) + $card;
                $rows['cash'] = ($rows['cash'] ?? 0) + ($paid - $card);
            } else {
                $rows[$type] = ($rows[$type] ?? 0) + $paid;
            }
            if ($balance > 0) {
                $rows['credit'] = ($rows['credit'] ?? 0) + $balance;
            }
        }

        return collect($rows)
            ->filter(fn ($amount) => $amount > 0.004)
            ->map(fn ($amount, $type) => ['type' => $type, 'amount' => round($amount, 2)])
            ->sortByDesc('amount')
            ->values()
            ->all();
    }

    /** Sales by each cashier; bills by logins that are no longer cashiers here are grouped as "Others". */
    private function cashierSales(Outlet $outlet, Collection $cashiers, Collection $sales): array
    {
        $byUser = $sales->groupBy('sold_by');
        $rows = $cashiers->map(fn (OutletCashier $c) => [
            'name' => $c->name,
            'counter_name' => $c->counter_name,
            'status' => $c->status,
            'sales' => round((float) ($byUser->get($c->user_id)?->sum('total_amount') ?? 0), 2),
            'bills' => $byUser->get($c->user_id)?->count() ?? 0,
        ]);

        $known = $cashiers->pluck('user_id')->map(fn ($id) => (int) $id)->all();
        $outletLogin = (int) $outlet->user_id;
        if ($outletLogin && !in_array($outletLogin, $known, true) && $byUser->has($outletLogin)) {
            $rows->push([
                'name' => 'Outlet login', 'counter_name' => null, 'status' => 'active',
                'sales' => round((float) $byUser->get($outletLogin)->sum('total_amount'), 2),
                'bills' => $byUser->get($outletLogin)->count(),
            ]);
            $known[] = $outletLogin;
        }

        $others = $sales->filter(fn ($s) => !in_array((int) $s->sold_by, $known, true));
        if ($others->isNotEmpty()) {
            $rows->push([
                'name' => 'Others', 'counter_name' => null, 'status' => 'active',
                'sales' => round((float) $others->sum('total_amount'), 2), 'bills' => $others->count(),
            ]);
        }

        return $rows->sortByDesc('sales')->values()->all();
    }

    /**
     * Each counter and what it is doing: switched off, selling (a bill in the last few minutes), online
     * (its login used the system in the last few minutes) or offline.
     */
    private function counters(Outlet $outlet, Collection $cashiers): array
    {
        $userIds = $cashiers->pluck('user_id')->all();
        if (empty($userIds)) {
            return [];
        }

        $lastSale = OutletSale::query()
            ->where('outlet_id', $outlet->id)
            ->whereIn('sold_by', $userIds)
            ->where('sale_date', '>=', now()->startOfDay())
            ->groupBy('sold_by')
            ->selectRaw('sold_by, MAX(sale_date) as last_sale')
            ->pluck('last_sale', 'sold_by');

        $lastSeen = collect();
        if (Schema::hasTable('personal_access_tokens')) {
            $lastSeen = DB::table('personal_access_tokens')
                ->where('tokenable_type', (new User())->getMorphClass())
                ->whereIn('tokenable_id', $userIds)
                ->groupBy('tokenable_id')
                ->selectRaw('tokenable_id, MAX(last_used_at) as last_used_at')
                ->pluck('last_used_at', 'tokenable_id');
        }

        return $cashiers->map(function (OutletCashier $c) use ($lastSale, $lastSeen) {
            $sold = $lastSale->get($c->user_id);
            $seen = $lastSeen->get($c->user_id);
            $state = 'offline';
            if ($c->status !== 'active') {
                $state = 'off';
            } elseif ($sold && Carbon::parse($sold)->gte(now()->subMinutes(self::SELLING_MINUTES))) {
                $state = 'selling';
            } elseif ($seen && Carbon::parse($seen)->gte(now()->subMinutes(self::ONLINE_MINUTES))) {
                $state = 'online';
            }

            return [
                'counter_name' => $c->counter_name,
                'cashier' => $c->name,
                'pos_device' => $c->pos_device,
                'state' => $state,
                'last_sale_at' => $sold ? Carbon::parse($sold)->toIso8601String() : null,
            ];
        })->values()->all();
    }

    /** Items at or below their minimum stock here (or run out), lowest first. */
    private function lowStock(int $outletId): array
    {
        if (!Schema::hasTable('stock_transfers')) {
            return ['count' => 0, 'items' => []];
        }

        // Only stock the outlet has received counts; transfers still on the way don't.
        $transferred = \App\Models\StockTransfer::onlyReceived(DB::table('stock_transfers')->where('outlet_id', $outletId))
            ->groupBy('inventory_item_id')
            ->selectRaw('inventory_item_id, COALESCE(SUM(' . \App\Models\StockTransfer::receivedQuantitySql() . '),0) as transferred_qty');

        $sold = DB::table('outlet_sale_items as osi')
            ->join('outlet_sales as os', 'os.id', '=', 'osi.outlet_sale_id')
            ->where('os.outlet_id', $outletId)
            ->groupBy('osi.inventory_item_id')
            ->selectRaw('osi.inventory_item_id, COALESCE(SUM(osi.quantity),0) as sold_qty');

        $returned = \App\Models\OutletStockReturn::returnedSub($outletId);
        $returnedQty = $returned ? 'COALESCE(rt.returned_qty,0)' : '0';

        $minimum = Schema::hasColumn('inventory_items', 'minimum_stock') ? 'COALESCE(ii.minimum_stock,0)' : '0';
        $unit = Schema::hasColumn('inventory_items', 'unit') ? 'ii.unit' : 'NULL';

        $low = DB::query()
            ->fromSub($transferred, 'tr')
            ->join('inventory_items as ii', 'tr.inventory_item_id', '=', 'ii.id')
            ->leftJoinSub($sold, 'sd', fn ($j) => $j->on('sd.inventory_item_id', '=', 'tr.inventory_item_id'))
            ->when($returned, fn ($q) => $q->leftJoinSub($returned, 'rt', fn ($j) => $j->on('rt.inventory_item_id', '=', 'tr.inventory_item_id')))
            ->selectRaw("ii.id, ii.name, {$unit} as unit, {$minimum} as minimum_stock, (tr.transferred_qty - COALESCE(sd.sold_qty,0) - {$returnedQty}) as available_qty")
            ->get()
            ->filter(fn ($r) => (float) $r->available_qty <= max((float) $r->minimum_stock, 0))
            ->sortBy(fn ($r) => (float) $r->available_qty)
            ->values();

        return [
            'count' => $low->count(),
            'items' => $low->take(6)->map(fn ($r) => [
                'name' => $r->name,
                'unit' => $r->unit,
                'available' => round((float) $r->available_qty, 2),
                'minimum' => round((float) $r->minimum_stock, 2),
            ])->all(),
        ];
    }

    private function presentBills(Outlet $outlet, Collection $cashiers, Collection $sales): array
    {
        $byUser = $cashiers->keyBy('user_id');
        $names = User::query()->whereIn('id', $sales->pluck('sold_by')->filter()->unique())->pluck('name', 'id');
        $loyalty = collect();
        if (Schema::hasTable('outlet_loyalty_customers')) {
            $loyalty = DB::table('outlet_loyalty_customers')
                ->whereIn('id', $sales->pluck('loyalty_customer_id')->filter()->unique())
                ->pluck('name', 'id');
        }

        return $sales->map(function ($s) use ($outlet, $byUser, $names, $loyalty) {
            $cashier = $byUser->get($s->sold_by);
            $who = $cashier
                ? "{$cashier->counter_name} · {$cashier->name}"
                : ((int) $s->sold_by === (int) $outlet->user_id ? 'Outlet login' : ($names->get($s->sold_by) ?? '—'));

            return [
                'id' => $s->id,
                'number' => $s->sale_number,
                'sold_at' => Carbon::parse($s->sale_date)->toIso8601String(),
                'counter' => $who,
                'customer' => $loyalty->get($s->loyalty_customer_id) ?: ($s->customer_name ?: 'Walk-in'),
                'payment_type' => strtolower((string) ($s->payment_type ?: 'cash')),
                'amount' => round((float) $s->total_amount, 2),
                'balance' => round(max((float) $s->balance_amount, 0), 2),
            ];
        })->values()->all();
    }
}
