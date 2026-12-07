<?php

namespace App\Http\Controllers;

use App\Models\Outlet;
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
 * Cash & expenses reports (/outlet-pos, Reports → Cash & expenses):
 *  - overview:  money taken (cash, card, credit), money spent, cash handed to head office, over / short
 *  - daily:     one line per day: takings, expenses, cash handed over, the drawer count
 *  - cashups:   every drawer day: float, cash in, cash out, expected, counted, difference, who opened and closed
 *  - expenses:  every expense with filters, totals by category and by how it was paid
 *  - monthly:   rent and monthly bills per month, so a missed or doubled month stands out
 *  - handovers: cash sent from the drawer to the main account, and whether it was accepted
 *
 * Figures follow the cash drawer page: expected cash = float + cash sales − expenses paid from the drawer.
 */
class OutletPosCashReportsController extends OutletPosSaleController
{
    public const REPORTS = ['overview', 'daily', 'cashups', 'expenses', 'monthly', 'handovers'];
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
            'category' => ['nullable', Rule::in(array_keys(OutletPosExpensesController::CATEGORIES))],
            'paid_from' => ['nullable', Rule::in(array_keys(OutletPosExpensesController::PAID_FROM))],
            'status' => 'nullable|in:recorded,void,all',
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

        $data = match ($report) {
            'overview' => $this->overview($outlet->id, $from, $to),
            'daily' => ['rows' => $this->dailyRows($outlet->id, $from, $to)],
            'cashups' => $this->cashups($outlet->id, $from, $to),
            'expenses' => $this->expenseList($outlet->id, $from, $to, $f),
            'monthly' => $this->monthly($outlet->id, $from, $to),
            'handovers' => $this->handovers($outlet->id, $from, $to),
        };
        if (in_array($report, ['daily'], true)) {
            $data['summary'] = $this->sumRows(collect($data['rows']));
        }

        return response()->json(['data' => [
            'report' => $report,
            'from' => $from->toDateString(),
            'to' => $to->toDateString(),
            'days' => $days,
            'outlet' => ['name' => $outlet->name, 'code' => $outlet->code, 'business_model' => $outlet->business_model],
            'generated_at' => now()->toIso8601String(),
            'options' => [
                'categories' => collect(OutletPosExpensesController::CATEGORIES)->map(fn ($l, $k) => ['key' => $k, 'label' => $l])->values(),
                'paid_from' => collect(OutletPosExpensesController::PAID_FROM)->map(fn ($l, $k) => ['key' => $k, 'label' => $l])->values(),
            ],
        ] + $data]);
    }

    // ------------------------------------------------------------------ reports

    private function overview(int $outletId, Carbon $from, Carbon $to): array
    {
        $rows = collect($this->dailyRows($outletId, $from, $to));
        $t = $this->sumRows($rows);
        $expenses = $this->expenses($outletId, $from, $to)->where('status', 'recorded');

        // The period before, the same length, for comparison.
        $len = $rows->count();
        $pFrom = $from->copy()->subDays($len)->startOfDay();
        $pTo = $from->copy()->subDay()->endOfDay();
        $p = $this->sumRows(collect($this->dailyRows($outletId, $pFrom, $pTo)));

        $byCategory = $expenses->groupBy('category')->map(fn ($g, $k) => [
            'key' => (string) $k, 'label' => OutletPosExpensesController::categoryLabel((string) $k),
            'count' => $g->count(), 'amount' => round((float) $g->sum('amount'), 2),
        ])->sortByDesc('amount')->values();
        $total = (float) $byCategory->sum('amount');

        return [
            'summary' => $t,
            'previous' => ['from' => $pFrom->toDateString(), 'to' => $pTo->toDateString()] + $p,
            'series' => $rows->all(),
            'by_category' => $byCategory->map(fn ($r) => $r + ['share' => $total > 0 ? round($r['amount'] / $total * 100, 1) : 0])->all(),
            'by_paid_from' => $this->byPaidFrom($expenses),
        ];
    }

    /** One line per day of the period (days with nothing in them included, so gaps show). */
    private function dailyRows(int $outletId, Carbon $from, Carbon $to): array
    {
        $bills = $this->bills($outletId, $from, $to)->groupBy(fn ($b) => $b->at->toDateString());
        $expenses = $this->expenses($outletId, $from, $to)->where('status', 'recorded')->groupBy(fn ($x) => Carbon::parse($x->expense_date)->toDateString());
        $sessions = $this->sessions($outletId, $from, $to)->keyBy(fn ($s) => Carbon::parse($s->session_date)->toDateString());
        $handed = $this->transfers($outletId, $from, $to)->whereIn('status', ['pending', 'accepted'])
            ->groupBy(fn ($h) => Carbon::parse($h->session_date)->toDateString());

        $rows = [];
        for ($d = $from->copy()->startOfDay(); $d->lte($to); $d->addDay()) {
            $date = $d->toDateString();
            $b = collect($bills->get($date, []));
            $x = collect($expenses->get($date, []));
            $s = $sessions->get($date);
            $cash = round((float) $b->sum('cash'), 2);
            $drawerOut = round((float) $x->where('paid_from', 'drawer')->sum('amount'), 2);
            $opening = $s ? round((float) $s->opening_balance, 2) : null;
            $expected = $s ? round($opening + $cash - $drawerOut, 2) : null;
            $counted = $s && $s->status === 'closed' && $s->closing_balance !== null ? round((float) $s->closing_balance, 2) : null;

            $rows[] = [
                'date' => $date,
                'weekday' => $d->format('D'),
                'bills' => $b->count(),
                'sales' => round((float) $b->sum('total'), 2),
                'cash' => $cash,
                'card' => round((float) $b->sum('card'), 2),
                'credit' => round((float) $b->sum('credit'), 2),
                'expenses' => round((float) $x->sum('amount'), 2),
                'drawer_expenses' => $drawerOut,
                'other_expenses' => round((float) $x->where('paid_from', '!=', 'drawer')->sum('amount'), 2),
                'net_cash' => round($cash - $drawerOut, 2),
                'handed_over' => round((float) collect($handed->get($date, []))->sum('amount'), 2),
                'drawer' => $s ? (string) $s->status : 'not_opened',
                'opening' => $opening,
                'expected' => $expected,
                'counted' => $counted,
                'difference' => $counted !== null ? round($counted - $expected, 2) : null,
            ];
        }

        return $rows;
    }

    private function sumRows(Collection $rows): array
    {
        $s = fn ($k) => round((float) $rows->sum($k), 2);
        $diffs = $rows->pluck('difference')->filter(fn ($v) => $v !== null);

        return [
            'bills' => (int) $rows->sum('bills'),
            'sales' => $s('sales'), 'cash' => $s('cash'), 'card' => $s('card'), 'credit' => $s('credit'),
            'expenses' => $s('expenses'), 'drawer_expenses' => $s('drawer_expenses'), 'other_expenses' => $s('other_expenses'),
            'net_cash' => $s('net_cash'), 'handed_over' => $s('handed_over'),
            'counted_days' => $diffs->count(),
            'over' => round((float) $diffs->filter(fn ($v) => $v > 0.004)->sum(), 2),
            'short' => round((float) -$diffs->filter(fn ($v) => $v < -0.004)->sum(), 2),
            'difference' => round((float) $diffs->sum(), 2),
            'days_off' => $diffs->filter(fn ($v) => abs($v) > 0.004)->count(),
            'open_days' => $rows->where('drawer', 'open')->count(),
            'trading_days' => $rows->where('bills', '>', 0)->count(),
        ];
    }

    /** Every drawer day in the period, with who opened and closed it and how the count came out. */
    private function cashups(int $outletId, Carbon $from, Carbon $to): array
    {
        $daily = collect($this->dailyRows($outletId, $from, $to))->keyBy('date');
        $sessions = $this->sessions($outletId, $from, $to);
        $names = $this->names($outletId, $sessions->pluck('opened_by')->merge($sessions->pluck('closed_by'))->filter()->unique()->all());

        $rows = $sessions->map(function ($s) use ($daily, $names) {
            $date = Carbon::parse($s->session_date)->toDateString();
            $d = $daily->get($date, []);

            return [
                'date' => $date,
                'weekday' => Carbon::parse($date)->format('D'),
                'status' => (string) $s->status,
                'opened_at' => $s->opened_at ? Carbon::parse($s->opened_at)->toIso8601String() : null,
                'opened_by' => $names[$s->opened_by ?? ''] ?? null,
                'closed_at' => $s->closed_at ? Carbon::parse($s->closed_at)->toIso8601String() : null,
                'closed_by' => $names[$s->closed_by ?? ''] ?? null,
                'opening' => $d['opening'] ?? round((float) $s->opening_balance, 2),
                'cash' => $d['cash'] ?? 0,
                'drawer_expenses' => $d['drawer_expenses'] ?? 0,
                'expected' => $d['expected'] ?? null,
                'counted' => $d['counted'] ?? null,
                'difference' => $d['difference'] ?? null,
                'handed_over' => $d['handed_over'] ?? 0,
                'note' => trim(implode(' · ', array_filter([$s->opening_note, $s->closing_note]))) ?: null,
            ];
        })->sortByDesc('date')->values();
        $diffs = $rows->pluck('difference')->filter(fn ($v) => $v !== null);

        return [
            'rows' => $rows->all(),
            'summary' => [
                'days' => $rows->count(),
                'closed' => $rows->where('status', 'closed')->count(),
                'open' => $rows->where('status', 'open')->count(),
                'matched' => $diffs->filter(fn ($v) => abs($v) <= 0.004)->count(),
                'days_over' => $diffs->filter(fn ($v) => $v > 0.004)->count(),
                'days_short' => $diffs->filter(fn ($v) => $v < -0.004)->count(),
                'over' => round((float) $diffs->filter(fn ($v) => $v > 0.004)->sum(), 2),
                'short' => round((float) -$diffs->filter(fn ($v) => $v < -0.004)->sum(), 2),
                'difference' => round((float) $diffs->sum(), 2),
                'cash' => round((float) $rows->sum('cash'), 2),
                'drawer_expenses' => round((float) $rows->sum('drawer_expenses'), 2),
                'handed_over' => round((float) $rows->sum('handed_over'), 2),
            ],
        ];
    }

    private function expenseList(int $outletId, Carbon $from, Carbon $to, array $f): array
    {
        $all = $this->expenses($outletId, $from, $to);
        $status = $f['status'] ?? 'recorded';
        $term = mb_strtolower(trim((string) ($f['q'] ?? '')));
        $list = $all
            ->when($status !== 'all', fn ($c) => $c->where('status', $status))
            ->when(!empty($f['category']), fn ($c) => $c->where('category', $f['category']))
            ->when(!empty($f['paid_from']), fn ($c) => $c->where('paid_from', $f['paid_from']))
            ->when($term !== '', fn ($c) => $c->filter(fn ($x) => str_contains(mb_strtolower(implode(' ', [$x->reference, $x->payee, $x->description, $x->payment_reference])), $term)))
            ->values();
        $names = $this->names($outletId, $list->pluck('recorded_by')->merge($list->pluck('voided_by'))->filter()->unique()->all());
        $live = $list->where('status', 'recorded');

        $total = (float) $live->sum('amount');
        $byCategory = $live->groupBy('category')->map(fn ($g, $k) => [
            'key' => (string) $k, 'label' => OutletPosExpensesController::categoryLabel((string) $k), 'count' => $g->count(),
            'amount' => round((float) $g->sum('amount'), 2), 'share' => $total > 0 ? round((float) $g->sum('amount') / $total * 100, 1) : 0,
        ])->sortByDesc('amount')->values();

        return [
            'rows' => $list->map(fn ($x) => [
                'id' => (int) $x->id,
                'reference' => $x->reference,
                'date' => Carbon::parse($x->expense_date)->toDateString(),
                'category' => $x->category,
                'category_label' => OutletPosExpensesController::categoryLabel((string) $x->category),
                'period' => $x->period,
                'payee' => $x->payee,
                'description' => $x->description,
                'amount' => round((float) $x->amount, 2),
                'paid_from' => $x->paid_from,
                'payment_reference' => $x->payment_reference,
                'status' => $x->status,
                'recorded_by' => $names[$x->recorded_by ?? ''] ?? null,
                'void_reason' => $x->void_reason,
            ])->all(),
            'summary' => [
                'count' => $live->count(),
                'amount' => round($total, 2),
                'voided' => $all->where('status', 'void')->count(),
                'voided_amount' => round((float) $all->where('status', 'void')->sum('amount'), 2),
                'per_day' => round($total / max((int) round($from->copy()->startOfDay()->diffInDays($to->copy()->startOfDay())) + 1, 1), 2),
            ],
            'by_category' => $byCategory->all(),
            'by_paid_from' => $this->byPaidFrom($live),
        ];
    }

    /** Rent and monthly bills, month by month: what was paid for each month and what looks missing or doubled. */
    private function monthly(int $outletId, Carbon $from, Carbon $to): array
    {
        $months = [];
        for ($m = $from->copy()->startOfMonth(); $m->lte($to); $m->addMonth()) {
            $months[] = $m->format('Y-m');
        }
        $bills = Schema::hasTable('outlet_expenses')
            ? DB::table('outlet_expenses')->where('outlet_id', $outletId)->where('status', 'recorded')
                ->whereIn('category', OutletPosExpensesController::MONTHLY)
                ->where(fn ($w) => $w->whereIn('period', $months)->orWhere(fn ($n) => $n->whereNull('period')->whereDate('expense_date', '>=', $from->toDateString())->whereDate('expense_date', '<=', $to->toDateString())))
                ->get(['id', 'reference', 'category', 'period', 'expense_date', 'amount', 'payee', 'paid_from'])
            : collect();
        $current = now()->format('Y-m');

        $rows = collect($months)->map(function ($month) use ($bills, $current) {
            $cells = [];
            foreach (OutletPosExpensesController::MONTHLY as $cat) {
                $g = $bills->where('category', $cat)->filter(fn ($x) => ($x->period ?: Carbon::parse($x->expense_date)->format('Y-m')) === $month);
                $cells[$cat] = [
                    'count' => $g->count(),
                    'amount' => round((float) $g->sum('amount'), 2),
                    'references' => $g->pluck('reference')->values()->all(),
                    'state' => $g->count() > 1 ? 'twice' : ($g->count() === 1 ? 'paid' : ($month < $current ? 'missing' : 'due')),
                ];
            }

            return ['month' => $month, 'label' => Carbon::parse($month . '-01')->format('M Y'), 'cells' => $cells, 'total' => round((float) collect($cells)->sum('amount'), 2)];
        })->values();

        $categories = collect(OutletPosExpensesController::MONTHLY)->map(fn ($k) => [
            'key' => $k, 'label' => OutletPosExpensesController::categoryLabel($k),
            'total' => round((float) $rows->sum(fn ($r) => $r['cells'][$k]['amount']), 2),
            'paid_months' => $rows->filter(fn ($r) => $r['cells'][$k]['count'] > 0)->count(),
        ])->values();

        return [
            'rows' => $rows->all(),
            'categories' => $categories->all(),
            'summary' => [
                'months' => count($months),
                'total' => round((float) $rows->sum('total'), 2),
                'rent' => round((float) $rows->sum(fn ($r) => $r['cells']['rent']['amount']), 2),
                'rent_missing' => $rows->filter(fn ($r) => $r['cells']['rent']['state'] === 'missing')->count(),
                'twice' => $rows->sum(fn ($r) => collect($r['cells'])->where('state', 'twice')->count()),
            ],
        ];
    }

    private function handovers(int $outletId, Carbon $from, Carbon $to): array
    {
        $list = $this->transfers($outletId, $from, $to)->sortByDesc('requested_at')->values();
        $names = $this->names($outletId, $list->pluck('requested_by')->filter()->unique()->all());
        $sum = fn ($status) => round((float) $list->where('status', $status)->sum('amount'), 2);

        return [
            'rows' => $list->map(fn ($h) => [
                'id' => (int) $h->id,
                'date' => Carbon::parse($h->session_date)->toDateString(),
                'requested_at' => Carbon::parse($h->requested_at)->toIso8601String(),
                'amount' => round((float) $h->amount, 2),
                'status' => (string) $h->status,
                'by' => $names[$h->requested_by ?? ''] ?? null,
                'note' => $h->note,
            ])->all(),
            'summary' => [
                'count' => $list->count(),
                'amount' => round((float) $list->whereIn('status', ['pending', 'accepted'])->sum('amount'), 2),
                'accepted' => $sum('accepted'),
                'pending' => $sum('pending'),
                'pending_count' => $list->where('status', 'pending')->count(),
                'rejected' => $sum('rejected'),
                'rejected_count' => $list->where('status', 'rejected')->count(),
            ],
        ];
    }

    // ------------------------------------------------------------------ data

    private function bills(int $outletId, Carbon $from, Carbon $to): Collection
    {
        $has = fn (string $c) => Schema::hasColumn('outlet_sales', $c);
        $cols = array_values(array_filter(['id', 'sale_date', 'payment_type', 'total_amount', 'paid_amount',
            $has('balance_amount') ? 'balance_amount' : null, $has('cash_amount') ? 'cash_amount' : null, $has('card_amount') ? 'card_amount' : null]));

        return DB::table('outlet_sales')->where('outlet_id', $outletId)->whereBetween('sale_date', [$from, $to])
            ->when($has('status'), fn ($q) => $q->where(fn ($w) => $w->whereNull('status')->orWhere('status', '!=', 'cancelled')))
            ->get($cols)
            ->map(function ($s) {
                [$s->cash, $s->card] = OutletPosDrawerController::paymentParts($s);
                $s->at = Carbon::parse($s->sale_date);
                $s->total = round((float) $s->total_amount, 2);
                $s->credit = round(max((float) ($s->balance_amount ?? 0), 0), 2);

                return $s;
            });
    }

    private function expenses(int $outletId, Carbon $from, Carbon $to): Collection
    {
        if (!Schema::hasTable('outlet_expenses')) {
            return collect();
        }

        return DB::table('outlet_expenses')->where('outlet_id', $outletId)
            ->whereDate('expense_date', '>=', $from->toDateString())->whereDate('expense_date', '<=', $to->toDateString())
            ->orderByDesc('expense_date')->orderByDesc('id')->get();
    }

    private function sessions(int $outletId, Carbon $from, Carbon $to): Collection
    {
        if (!Schema::hasTable('outlet_cash_drawer_sessions')) {
            return collect();
        }

        return DB::table('outlet_cash_drawer_sessions')->where('outlet_id', $outletId)
            ->whereDate('session_date', '>=', $from->toDateString())->whereDate('session_date', '<=', $to->toDateString())->get();
    }

    private function transfers(int $outletId, Carbon $from, Carbon $to): Collection
    {
        if (!Schema::hasTable('outlet_cash_drawer_transfers')) {
            return collect();
        }

        return DB::table('outlet_cash_drawer_transfers')->where('outlet_id', $outletId)
            ->whereDate('session_date', '>=', $from->toDateString())->whereDate('session_date', '<=', $to->toDateString())->get();
    }

    private function byPaidFrom(Collection $expenses): array
    {
        return collect(OutletPosExpensesController::PAID_FROM)->map(fn ($label, $key) => [
            'key' => $key, 'label' => $label,
            'count' => $expenses->where('paid_from', $key)->count(),
            'amount' => round((float) $expenses->where('paid_from', $key)->sum('amount'), 2),
        ])->values()->all();
    }

    /** Cashier names where the login is a cashier here, otherwise the login's own name. */
    private function names(int $outletId, array $ids): array
    {
        if (!$ids) {
            return [];
        }
        $names = User::query()->whereIn('id', $ids)->pluck('name', 'id')->all();
        if (Schema::hasTable('outlet_cashiers')) {
            foreach (DB::table('outlet_cashiers')->where('outlet_id', $outletId)->whereIn('user_id', $ids)->pluck('name', 'user_id') as $uid => $name) {
                $names[$uid] = $name;
            }
        }

        return $names;
    }
}
