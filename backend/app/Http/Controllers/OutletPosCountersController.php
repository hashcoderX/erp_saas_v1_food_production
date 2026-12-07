<?php

namespace App\Http\Controllers;

use App\Models\Outlet;
use App\Models\OutletCashier;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Validator;

/**
 * Counters & cashiers (/outlet-pos): every counter at this outlet, who works it, its machine and printer,
 * whether it is in use right now, and how each cashier has sold over a period.
 *
 * Everyone at the outlet can look. Only the outlet's own login (the manager) can add cashiers, change a
 * counter, reset a password, switch a cashier off or sign them out. The rules for a cashier and a counter
 * are the same as on the ERP's outlet screen (OutletCashierController), which does the saving.
 */
class OutletPosCountersController extends OutletPosSaleController
{
    private const ONLINE_MINUTES = 5;
    private const SELLING_MINUTES = 10;

    public function index(Request $request): JsonResponse
    {
        $user = $request->user();
        $outlet = Outlet::forPosUser($user);
        if (!$outlet) {
            return $this->notOutletStaff();
        }

        $validator = Validator::make($request->all(), [
            'from' => 'nullable|date_format:Y-m-d',
            'to' => 'nullable|date_format:Y-m-d',
        ]);
        if ($validator->fails()) {
            return response()->json(['message' => $validator->errors()->first(), 'errors' => $validator->errors()], 422);
        }
        $from = $request->input('from') ?: now()->toDateString();
        $to = $request->input('to') ?: now()->toDateString();
        if ($from > $to) {
            [$from, $to] = [$to, $from];
        }

        $manager = (int) $outlet->user_id === (int) $user->id;
        $cashiers = $outlet->cashiers()->with('user:id,email')->orderByRaw("CASE status WHEN 'active' THEN 0 ELSE 1 END")->orderBy('counter_name')->get();
        $userIds = $cashiers->pluck('user_id')->push($outlet->user_id)->filter()->unique()->values();

        // ---- Right now: last bill today and last time each login used the system.
        $lastSale = DB::table('outlet_sales')->where('outlet_id', $outlet->id)->whereIn('sold_by', $userIds)
            ->where('sale_date', '>=', now()->startOfDay())->groupBy('sold_by')
            ->selectRaw('sold_by, MAX(sale_date) as last_sale')->pluck('last_sale', 'sold_by');
        $lastSeen = Schema::hasTable('personal_access_tokens')
            ? DB::table('personal_access_tokens')->where('tokenable_type', (new User())->getMorphClass())->whereIn('tokenable_id', $userIds)
                ->groupBy('tokenable_id')->selectRaw('tokenable_id, MAX(last_used_at) as last_used_at, COUNT(*) as sessions')->get()->keyBy('tokenable_id')
            : collect();

        // ---- Over the chosen days: what each login sold.
        $sales = $this->sales($outlet->id, $from, $to);
        $byUser = $sales->groupBy('sold_by');
        $stats = fn ($rows) => $this->stats(collect($rows));

        $rows = $cashiers->map(function (OutletCashier $c) use ($outlet, $user, $lastSale, $lastSeen, $byUser, $stats) {
            $sold = $lastSale->get($c->user_id);
            $seen = $lastSeen->get($c->user_id);
            $state = 'offline';
            if ($c->status !== 'active') {
                $state = 'off';
            } elseif ($sold && Carbon::parse($sold)->gte(now()->subMinutes(self::SELLING_MINUTES))) {
                $state = 'selling';
            } elseif ($seen?->last_used_at && Carbon::parse($seen->last_used_at)->gte(now()->subMinutes(self::ONLINE_MINUTES))) {
                $state = 'online';
            }

            return $c->only([
                'id', 'name', 'phone', 'counter_name', 'status', 'pos_device', 'pos_screen_size', 'printer_paper', 'printer_connection',
                'has_barcode_scanner', 'has_cash_drawer', 'has_weighing_scale', 'pos_notes',
            ]) + [
                'email' => $c->user?->email,
                'is_outlet_login' => (int) $c->user_id === (int) $outlet->user_id,
                'is_me' => (int) $c->user_id === (int) $user->id,
                'state' => $state,
                'last_seen_at' => $seen?->last_used_at ? Carbon::parse($seen->last_used_at)->toIso8601String() : null,
                'signed_in' => (int) ($seen->sessions ?? 0) > 0,
                'last_sale_at' => $sold ? Carbon::parse($sold)->toIso8601String() : null,
                'added_at' => $c->created_at?->toIso8601String(),
                'period' => $stats($byUser->get($c->user_id, [])),
            ];
        })->values();

        // Sales by the outlet's own login when it has no counter of its own, and by anyone no longer listed.
        $known = $cashiers->pluck('user_id')->map(fn ($id) => (int) $id)->all();
        $extra = [];
        $own = (int) $outlet->user_id;
        if ($own && !in_array($own, $known, true) && $byUser->has($own)) {
            $extra[] = ['name' => 'Outlet login (no counter)', 'period' => $stats($byUser->get($own))];
            $known[] = $own;
        }
        $others = $sales->filter(fn ($s) => !in_array((int) $s->sold_by, $known, true));
        if ($others->isNotEmpty()) {
            $extra[] = ['name' => 'Others', 'period' => $stats($others)];
        }

        return response()->json(['data' => [
            'from' => $from,
            'to' => $to,
            'can_manage' => $manager,
            'cashiers' => $rows,
            'extra' => $extra,
            'totals' => $stats($sales),
            'counts' => [
                'counters' => $cashiers->count(),
                'active' => $cashiers->where('status', 'active')->count(),
                'in_use' => $rows->whereIn('state', ['selling', 'online'])->count(),
            ],
            'options' => [
                'pos_devices' => OutletCashier::POS_DEVICES,
                'printer_papers' => OutletCashier::PRINTER_PAPERS,
                'printer_connections' => OutletCashier::PRINTER_CONNECTIONS,
            ],
        ]]);
    }

    /** Add a cashier and their counter (manager only). */
    public function store(Request $request): JsonResponse
    {
        if ($denied = $this->managerOnly($request, $outlet)) {
            return $denied;
        }

        return $this->relay(app(OutletCashierController::class)->store($request, $outlet));
    }

    /** Change a cashier or their counter; a blank password keeps the current one (manager only). */
    public function update(Request $request, int $id): JsonResponse
    {
        if ($denied = $this->managerOnly($request, $outlet)) {
            return $denied;
        }
        $record = $outlet->cashiers()->find($id);
        if (!$record) {
            return response()->json(['message' => 'Cashier not found.'], 404);
        }
        // The manager can't switch their own login off from here: nobody would be left to switch it back on.
        if ((int) $record->user_id === (int) $outlet->user_id && $request->input('status') === 'inactive') {
            return response()->json(['message' => "The outlet's own login can't be switched off here."], 422);
        }

        return $this->relay(app(OutletCashierController::class)->update($request, $outlet, $id));
    }

    /** Remove a cashier who has never sold anything (manager only). */
    public function destroy(Request $request, int $id): JsonResponse
    {
        if ($denied = $this->managerOnly($request, $outlet)) {
            return $denied;
        }
        if (!$outlet->cashiers()->whereKey($id)->exists()) {
            return response()->json(['message' => 'Cashier not found.'], 404);
        }

        return $this->relay(app(OutletCashierController::class)->destroy($outlet, $id));
    }

    /** Sign a cashier out on every device, e.g. a lost tablet (manager only). */
    public function signOut(Request $request, int $id): JsonResponse
    {
        if ($denied = $this->managerOnly($request, $outlet)) {
            return $denied;
        }
        $record = $outlet->cashiers()->with('user')->find($id);
        if (!$record || !$record->user) {
            return response()->json(['message' => 'Cashier not found.'], 404);
        }
        if ((int) $record->user_id === (int) $request->user()->id) {
            return response()->json(['message' => "That's you. Use Sign out at the bottom of the menu instead."], 422);
        }
        $count = $record->user->tokens()->count();
        $record->user->tokens()->delete();

        return response()->json(['message' => $count
            ? "{$record->name} has been signed out on {$count} " . ($count === 1 ? 'device' : 'devices') . '.'
            : "{$record->name} wasn't signed in anywhere."]);
    }

    /** Null when the signed-in login is this outlet's manager login; otherwise the reason it isn't allowed. */
    private function managerOnly(Request $request, ?Outlet &$outlet): ?JsonResponse
    {
        $outlet = Outlet::forPosUser($request->user());
        if (!$outlet) {
            return $this->notOutletStaff();
        }
        if ((int) $outlet->user_id !== (int) $request->user()->id) {
            return response()->json(['message' => "Only the outlet's own login (the manager) can change counters and cashiers."], 403);
        }

        return null;
    }

    /** The ERP controller answers with {success, data, message}; the POS reads {message, data, errors}. */
    private function relay(JsonResponse $res): JsonResponse
    {
        $body = $res->getData(true);
        unset($body['success']);

        return response()->json($body, $res->getStatusCode());
    }

    private function sales(int $outletId, string $from, string $to)
    {
        $has = fn (string $c) => Schema::hasColumn('outlet_sales', $c);
        $cols = array_values(array_filter(['id', 'sold_by', 'sale_date', 'payment_type', 'total_amount', 'paid_amount', 'total_quantity',
            $has('discount_amount') ? 'discount_amount' : null, $has('balance_amount') ? 'balance_amount' : null,
            $has('cash_amount') ? 'cash_amount' : null, $has('card_amount') ? 'card_amount' : null]));

        return DB::table('outlet_sales')
            ->where('outlet_id', $outletId)
            ->whereBetween('sale_date', [Carbon::parse($from)->startOfDay(), Carbon::parse($to)->endOfDay()])
            ->when($has('status'), fn ($q) => $q->where(fn ($w) => $w->whereNull('status')->orWhere('status', '!=', 'cancelled')))
            ->get($cols);
    }

    private function stats($rows): array
    {
        $bills = $rows->count();
        $total = round((float) $rows->sum('total_amount'), 2);
        $cash = 0.0;
        $card = 0.0;
        foreach ($rows as $r) {
            [$c, $k] = OutletPosDrawerController::paymentParts($r);
            $cash += $c;
            $card += $k;
        }
        $first = $rows->min('sale_date');
        $last = $rows->max('sale_date');

        return [
            'bills' => $bills,
            'sales' => $total,
            'cash' => round($cash, 2),
            'card' => round($card, 2),
            'credit' => round((float) $rows->sum(fn ($r) => (float) ($r->balance_amount ?? 0)), 2),
            'discount' => round((float) $rows->sum(fn ($r) => (float) ($r->discount_amount ?? 0)), 2),
            'items' => round((float) $rows->sum('total_quantity'), 3),
            'average' => $bills ? round($total / $bills, 2) : 0.0,
            'first_sale_at' => $first ? Carbon::parse($first)->toIso8601String() : null,
            'last_sale_at' => $last ? Carbon::parse($last)->toIso8601String() : null,
        ];
    }
}
