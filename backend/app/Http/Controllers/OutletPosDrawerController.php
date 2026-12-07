<?php

namespace App\Http\Controllers;

use App\Models\Outlet;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Validator;

/**
 * Cash drawer (/outlet-pos, Cash drawer): what's in the drawer now, and a day's history.
 *
 * The history is put together from the records that move the drawer: the day's opening float, each bill's
 * cash part (card and credit never go in the drawer), the count at closing and any cash sent to the main
 * account. The running balance is what should be in the drawer after each step; the count at closing
 * shows whether the drawer was over or short.
 */
class OutletPosDrawerController extends OutletPosSaleController
{
    public function show(Request $request): JsonResponse
    {
        $outlet = Outlet::forPosUser($request->user());
        if (!$outlet) {
            return $this->notOutletStaff();
        }
        if (!Schema::hasTable('outlet_cash_drawer_sessions')) {
            return response()->json(['message' => 'The cash drawer is not set up on this system yet.'], 503);
        }

        $validator = Validator::make($request->all(), [
            'date' => ['nullable', 'date_format:Y-m-d', 'before_or_equal:today'],
        ], ['date.before_or_equal' => "That day hasn't happened yet."]);
        if ($validator->fails()) {
            return response()->json(['message' => $validator->errors()->first(), 'errors' => $validator->errors()], 422);
        }
        $date = $validator->validated()['date'] ?? now()->toDateString();

        $session = DB::table('outlet_cash_drawer_sessions')->where('outlet_id', $outlet->id)->whereDate('session_date', $date)->first();
        $sales = $this->salesOn($outlet->id, $date);
        $transfers = Schema::hasTable('outlet_cash_drawer_transfers')
            ? DB::table('outlet_cash_drawer_transfers')->where('outlet_id', $outlet->id)->whereDate('session_date', $date)->orderBy('requested_at')->get()
            : collect();

        $expenses = self::drawerExpenses($outlet->id, $date);

        $userIds = collect([$session->opened_by ?? null, $session->closed_by ?? null])
            ->merge($sales->pluck('sold_by'))->merge($transfers->pluck('requested_by'))->merge($expenses->pluck('recorded_by'))
            ->filter()->unique()->values()->all();
        $names = $this->staffNames($outlet->id, $userIds);

        // ---- The day's history, oldest first, with what should be in the drawer after each step.
        $events = collect();
        if ($session && $session->opened_at) {
            $events->push(['at' => $session->opened_at, 'order' => 0, 'kind' => 'opening', 'row' => $session]);
        }
        foreach ($sales as $sale) {
            if ($sale->cash > 0.004) {
                $events->push(['at' => $sale->sale_date, 'order' => 1, 'kind' => 'sale', 'row' => $sale]);
            }
        }
        // Expenses paid in cash from the drawer (rent, a repair…) take cash out.
        foreach ($expenses as $x) {
            $events->push(['at' => $x->created_at, 'order' => 1, 'kind' => 'expense', 'row' => $x]);
        }
        if ($session && $session->status === 'closed' && $session->closed_at) {
            $events->push(['at' => $session->closed_at, 'order' => 2, 'kind' => 'count', 'row' => $session]);
        }
        foreach ($transfers as $t) {
            $events->push(['at' => $t->requested_at, 'order' => 3, 'kind' => 'handover', 'row' => $t]);
        }
        $events = $events->sortBy(fn ($e) => Carbon::parse($e['at'])->format('YmdHis') . $e['order'])->values();

        $balance = 0.0;
        $expectedAtClose = null;
        $movements = [];
        foreach ($events as $e) {
            $row = $e['row'];
            $at = Carbon::parse($e['at'])->toIso8601String();
            if ($e['kind'] === 'opening') {
                $balance = round((float) $row->opening_balance, 2);
                $movements[] = ['at' => $at, 'type' => 'opening', 'label' => 'Opening float', 'reference' => null, 'note' => $row->opening_note,
                    'by' => $names[$row->opened_by ?? ''] ?? null, 'in' => $balance, 'out' => 0, 'balance' => $balance];
            } elseif ($e['kind'] === 'sale') {
                $balance = round($balance + $row->cash, 2);
                $detail = $row->card > 0.004 ? 'Cash part of a split bill' : ($row->tendered > $row->cash + 0.004 ? 'Received Rs ' . number_format($row->tendered, 2) . ', change Rs ' . number_format($row->tendered - $row->cash, 2) : null);
                $movements[] = ['at' => $at, 'type' => 'sale', 'label' => 'Cash sale', 'reference' => $row->sale_number, 'note' => $detail,
                    'by' => $names[$row->sold_by ?? ''] ?? null, 'in' => round($row->cash, 2), 'out' => 0, 'balance' => $balance];
            } elseif ($e['kind'] === 'expense') {
                $balance = round($balance - (float) $row->amount, 2);
                $movements[] = ['at' => $at, 'type' => 'expense', 'label' => 'Expense · ' . OutletPosExpensesController::categoryLabel((string) $row->category), 'reference' => $row->reference,
                    'note' => trim(implode(' · ', array_filter([$row->payee, $row->description]))) ?: null, 'by' => $names[$row->recorded_by ?? ''] ?? null,
                    'in' => 0, 'out' => round((float) $row->amount, 2), 'balance' => $balance];
            } elseif ($e['kind'] === 'count') {
                $expectedAtClose = $balance;
                $counted = round((float) $row->closing_balance, 2);
                $diff = round($counted - $balance, 2);
                $movements[] = ['at' => $at, 'type' => 'count', 'label' => abs($diff) < 0.005 ? 'Counted at closing · matches' : ($diff > 0 ? 'Counted at closing · over' : 'Counted at closing · short'),
                    'reference' => null, 'note' => $row->closing_note, 'by' => $names[$row->closed_by ?? ''] ?? null,
                    'in' => max($diff, 0), 'out' => max(-$diff, 0), 'balance' => $counted];
                $balance = $counted;
            } else {
                $status = (string) $row->status;
                $movements[] = ['at' => $at, 'type' => 'handover', 'label' => 'Sent to the main account' . ($status === 'pending' ? ' · waiting to be accepted' : ($status === 'accepted' ? ' · accepted' : " · {$status}")),
                    'reference' => null, 'note' => $row->note, 'by' => $names[$row->requested_by ?? ''] ?? null,
                    'in' => 0, 'out' => round((float) $row->amount, 2), 'balance' => null, 'status' => $status];
            }
        }

        $opening = $session ? round((float) $session->opening_balance, 2) : 0.0;
        $cashSales = round((float) $sales->sum('cash'), 2);
        $cashExpenses = round((float) $expenses->sum('amount'), 2);
        $expected = $expectedAtClose ?? round($opening + $cashSales - $cashExpenses, 2);
        $counted = $session && $session->status === 'closed' && $session->closing_balance !== null ? round((float) $session->closing_balance, 2) : null;

        $drawerRow = Schema::hasTable('outlet_cash_drawers') ? DB::table('outlet_cash_drawers')->where('outlet_id', $outlet->id)->first() : null;

        return response()->json([
            'data' => [
                'drawer' => [
                    'balance' => round((float) ($drawerRow->balance ?? 0), 2),
                    'updated_at' => !empty($drawerRow?->last_set_at) ? Carbon::parse($drawerRow->last_set_at)->toIso8601String() : null,
                    'today' => $this->drawerState($outlet->id),
                ],
                'day' => [
                    'date' => $date,
                    'is_today' => $date === now()->toDateString(),
                    'status' => $session->status ?? 'not_opened',
                    'opened_at' => !empty($session?->opened_at) ? Carbon::parse($session->opened_at)->toIso8601String() : null,
                    'opened_by' => $session && $session->opened_by ? ($names[$session->opened_by] ?? null) : null,
                    'closed_at' => !empty($session?->closed_at) ? Carbon::parse($session->closed_at)->toIso8601String() : null,
                    'closed_by' => $session && $session->closed_by ? ($names[$session->closed_by] ?? null) : null,
                    'opening' => $opening,
                    'cash_sales' => $cashSales,
                    'cash_bills' => $sales->where('cash', '>', 0.004)->count(),
                    'card_sales' => round((float) $sales->sum('card'), 2),
                    'credit_sales' => round((float) $sales->sum('credit'), 2),
                    'cash_expenses' => $cashExpenses,
                    'bills' => $sales->count(),
                    'expected' => $expected,
                    'counted' => $counted,
                    'difference' => $counted !== null ? round($counted - $expected, 2) : null,
                    'handed_over' => round((float) $transfers->whereIn('status', ['pending', 'accepted'])->sum('amount'), 2),
                ],
                'movements' => $movements,
                'days' => $this->recentDays($outlet->id),
            ],
        ]);
    }

    /** The day's bills with each one's cash, card and credit parts. */
    private function salesOn(int $outletId, string $date)
    {
        $has = fn (string $c) => Schema::hasColumn('outlet_sales', $c);
        $cols = ['id', 'sale_number', 'sale_date', 'sold_by', 'payment_type', 'total_amount', 'paid_amount'];
        foreach (['cash_amount', 'card_amount', 'cash_tendered', 'balance_amount', 'status'] as $c) {
            if ($has($c)) {
                $cols[] = $c;
            }
        }

        return DB::table('outlet_sales')
            ->where('outlet_id', $outletId)
            ->whereDate('sale_date', $date)
            ->when($has('status'), fn ($q) => $q->where(fn ($w) => $w->whereNull('status')->orWhere('status', '!=', 'cancelled')))
            ->orderBy('sale_date')->orderBy('id')
            ->get($cols)
            ->map(function ($s) {
                [$s->cash, $s->card] = self::paymentParts($s);
                $s->tendered = (float) ($s->cash_tendered ?? $s->cash);
                $s->credit = (float) ($s->balance_amount ?? 0);

                return $s;
            });
    }

    /** Cash and card parts of a bill. Older bills have only a payment type and the amount paid. */
    public static function paymentParts(object $s): array
    {
        if (isset($s->cash_amount) || isset($s->card_amount)) {
            return [round((float) ($s->cash_amount ?? 0), 2), round((float) ($s->card_amount ?? 0), 2)];
        }
        $paid = round((float) ($s->paid_amount ?? 0), 2);

        return match ((string) $s->payment_type) {
            'cash' => [$paid, 0.0],
            'card' => [0.0, $paid],
            default => [0.0, 0.0],
        };
    }

    /** The last two weeks of drawer days: float, cash taken, what should have been there, what was counted. */
    /** Expenses paid in cash from this outlet's drawer on one day (not voided). */
    public static function drawerExpenses(int $outletId, string $date)
    {
        if (!Schema::hasTable('outlet_expenses')) {
            return collect();
        }

        return DB::table('outlet_expenses')->where('outlet_id', $outletId)->where('paid_from', 'drawer')
            ->where('status', 'recorded')->whereDate('expense_date', $date)->orderBy('created_at')->get();
    }

    /** Cash that should be in the drawer now: today's float plus cash taken, less cash paid out. Null when it isn't open. */
    public function cashNow(int $outletId): ?float
    {
        $today = now()->toDateString();
        $session = DB::table('outlet_cash_drawer_sessions')->where('outlet_id', $outletId)->whereDate('session_date', $today)->first();
        if (!$session || $session->status !== 'open') {
            return null;
        }

        return round((float) $session->opening_balance + (float) $this->salesOn($outletId, $today)->sum('cash')
            - (float) self::drawerExpenses($outletId, $today)->sum('amount'), 2);
    }

    private function recentDays(int $outletId): array
    {
        $sessions = DB::table('outlet_cash_drawer_sessions')->where('outlet_id', $outletId)->orderByDesc('session_date')->limit(14)->get();
        if ($sessions->isEmpty()) {
            return [];
        }
        $dates = $sessions->map(fn ($s) => Carbon::parse($s->session_date)->toDateString());

        $sales = DB::table('outlet_sales')
            ->where('outlet_id', $outletId)
            ->whereDate('sale_date', '>=', $dates->min())
            ->whereDate('sale_date', '<=', $dates->max())
            ->when(Schema::hasColumn('outlet_sales', 'status'), fn ($q) => $q->where(fn ($w) => $w->whereNull('status')->orWhere('status', '!=', 'cancelled')))
            ->get(array_values(array_filter(['sale_date', 'payment_type', 'paid_amount', Schema::hasColumn('outlet_sales', 'cash_amount') ? 'cash_amount' : null, Schema::hasColumn('outlet_sales', 'card_amount') ? 'card_amount' : null])))
            ->groupBy(fn ($s) => Carbon::parse($s->sale_date)->toDateString());

        $spent = Schema::hasTable('outlet_expenses')
            ? DB::table('outlet_expenses')->where('outlet_id', $outletId)->where('paid_from', 'drawer')->where('status', 'recorded')
                ->whereBetween('expense_date', [$dates->min(), $dates->max()])
                ->groupBy('expense_date')->selectRaw('expense_date, SUM(amount) as amount')->pluck('amount', 'expense_date')
                ->mapWithKeys(fn ($v, $k) => [Carbon::parse($k)->toDateString() => (float) $v])
            : collect();

        return $sessions->map(function ($s) use ($sales, $spent) {
            $date = Carbon::parse($s->session_date)->toDateString();
            $cash = round((float) collect($sales->get($date, []))->sum(fn ($x) => self::paymentParts($x)[0]), 2);
            $opening = round((float) $s->opening_balance, 2);
            $out = round((float) ($spent[$date] ?? 0), 2);
            $expected = round($opening + $cash - $out, 2);
            $counted = $s->status === 'closed' && $s->closing_balance !== null ? round((float) $s->closing_balance, 2) : null;

            return [
                'date' => $date,
                'status' => (string) $s->status,
                'opening' => $opening,
                'cash_sales' => $cash,
                'cash_expenses' => $out,
                'expected' => $expected,
                'counted' => $counted,
                'difference' => $counted !== null ? round($counted - $expected, 2) : null,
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
