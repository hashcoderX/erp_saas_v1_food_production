<?php

namespace App\Http\Controllers;

use App\Models\Liability;
use App\Models\LiabilityInstalment;
use App\Models\LiabilityPayment;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class LiabilityController extends Controller
{
    private const PERIOD_MONTHS = ['monthly' => 1, 'quarterly' => 3, 'annually' => 12, 'one_time' => 0];
    private const MAX_INSTALMENTS = 600;

    // ---------------------------------------------------------------------
    // Register
    // ---------------------------------------------------------------------

    public function index(Request $request): JsonResponse
    {
        $query = Liability::query()->with(['company:id,name', 'instalments']);

        foreach (['status', 'classification', 'category'] as $filter) {
            if ($request->filled($filter)) {
                $query->where($filter, $request->string($filter));
            }
        }

        $rows = $query->orderByDesc('id')->get()->map(fn (Liability $l) => $this->withPosition($l));

        return response()->json(['data' => $rows->values()]);
    }

    public function meta(): JsonResponse
    {
        return response()->json([
            'data' => [
                'categories' => Liability::CATEGORIES,
                'next_code' => $this->nextCode(),
            ],
        ]);
    }

    public function show(Liability $liability): JsonResponse
    {
        $liability->load(['company:id,name', 'instalments']);
        $payments = $liability->payments()->with('creator:id,name')->orderByDesc('payment_date')->orderByDesc('id')->get();

        return response()->json([
            'data' => $this->withPosition($liability, true),
            'payments' => $payments,
        ]);
    }

    public function previewSchedule(Request $request): JsonResponse
    {
        $terms = $request->validate($this->termRules());
        $rows = $this->buildSchedule($terms);

        return response()->json(['data' => $this->scheduleSummary($rows, $terms)]);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            ...$this->detailRules(),
            ...$this->termRules(),
            'mark_earlier_paid' => 'nullable|boolean',
        ]);

        $rows = $this->buildSchedule($validated);

        $liability = DB::transaction(function () use ($validated, $rows, $request) {
            $liability = Liability::create([
                ...collect($validated)->except(['next_payment_date', 'mark_earlier_paid'])->all(),
                'liability_code' => trim((string) ($validated['liability_code'] ?? '')) ?: $this->nextCode(),
                'interest_rate' => $validated['interest_rate'] ?? 0,
                'first_payment_date' => $rows[0]['due_date'],
                'instalment_amount' => $this->regularInstalment($rows),
                'outstanding_balance' => $validated['original_amount'],
                'status' => 'active',
                'created_by' => $request->user()?->id,
            ]);

            $this->saveSchedule($liability, $rows);

            // Loans registered mid-life: instalments due before the next payment date were already paid.
            if (!empty($validated['mark_earlier_paid'])) {
                $next = Carbon::parse($validated['next_payment_date']);
                $earlier = collect($rows)->filter(fn ($r) => Carbon::parse($r['due_date'])->lt($next));
                if ($earlier->isNotEmpty()) {
                    $liability->payments()->create([
                        'payment_date' => $earlier->last()['due_date'],
                        'amount' => round($earlier->sum(fn ($r) => $r['principal_due'] + $r['interest_due']), 2),
                        'payment_method' => 'other',
                        'notes' => sprintf(
                            'Brought forward: instalments %d–%d paid before this liability was registered.',
                            $earlier->first()['instalment_no'],
                            $earlier->last()['instalment_no']
                        ),
                        'created_by' => $request->user()?->id,
                    ]);
                }
            }

            $this->reallocate($liability);

            return $liability;
        });

        return $this->show($liability->fresh());
    }

    public function update(Request $request, Liability $liability): JsonResponse
    {
        $hasPayments = $liability->payments()->exists();
        $rules = $this->detailRules($liability);
        if (!$hasPayments) {
            $rules = [...$rules, ...$this->termRules()];
        }
        $validated = $request->validate($rules);

        DB::transaction(function () use ($liability, $validated, $hasPayments) {
            $details = collect($validated)->only(array_keys($this->detailRules($liability)))->except('liability_code')->all();

            if ($hasPayments) {
                $liability->update($details);
                return;
            }

            $rows = $this->buildSchedule($validated);
            $liability->update([
                ...$details,
                ...collect($validated)->only(array_keys($this->termRules()))->except('next_payment_date')->all(),
                'interest_rate' => $validated['interest_rate'] ?? 0,
                'first_payment_date' => $rows[0]['due_date'],
                'instalment_amount' => $this->regularInstalment($rows),
                'outstanding_balance' => $validated['original_amount'],
            ]);
            $liability->instalments()->delete();
            $this->saveSchedule($liability, $rows);
            $this->reallocate($liability);
        });

        return $this->show($liability->fresh());
    }

    public function destroy(Request $request, Liability $liability): JsonResponse
    {
        if ($denied = \App\Support\MoneyRecordGuard::check($request, 'a liability')) {
            return $denied;
        }
        if ($liability->payments()->exists()) {
            return response()->json(['message' => 'This liability has payments recorded. Delete the payments first, or write it off instead.'], 422);
        }
        \App\Support\MoneyRecordGuard::recordDeletion($request, $liability, 'liability');
        $liability->delete();

        return response()->json(['message' => 'Liability deleted.']);
    }

    public function writeOff(Request $request, Liability $liability): JsonResponse
    {
        $validated = $request->validate([
            'date' => 'required|date',
            'reason' => 'required|string|max:1000',
        ]);

        if ($liability->status !== 'active') {
            return response()->json(['message' => 'Only active liabilities can be written off.'], 422);
        }

        $liability->update([
            'status' => 'written_off',
            'settled_at' => $validated['date'],
            'notes' => trim(($liability->notes ? $liability->notes . "\n" : '') . 'Written off on ' . $validated['date'] . ': ' . $validated['reason']),
        ]);

        return $this->show($liability->fresh());
    }

    // ---------------------------------------------------------------------
    // Payments
    // ---------------------------------------------------------------------

    public function storePayment(Request $request, Liability $liability): JsonResponse
    {
        $validated = $request->validate([
            'payment_date' => 'required|date',
            'amount' => 'required|numeric|min:0.01',
            'penalty' => 'nullable|numeric|min:0',
            'payment_method' => ['required', Rule::in(['cash', 'bank_transfer', 'cheque', 'standing_order', 'other'])],
            'reference' => 'nullable|string|max:120',
            'notes' => 'nullable|string|max:1000',
        ]);

        if ($liability->status !== 'active') {
            return response()->json(['message' => 'This liability is already ' . str_replace('_', ' ', $liability->status) . '.'], 422);
        }

        $penalty = round((float) ($validated['penalty'] ?? 0), 2);
        $toSchedule = round((float) $validated['amount'] - $penalty, 2);
        $remaining = round($liability->instalments()->get()->sum(fn ($i) => $i->balance_due), 2);

        if ($toSchedule < 0) {
            throw ValidationException::withMessages(['penalty' => 'The late fee cannot be more than the amount paid.']);
        }
        if ($toSchedule - $remaining > 0.004) {
            throw ValidationException::withMessages([
                'amount' => 'This is more than the Rs. ' . number_format($remaining, 2) . ' still payable (principal and interest).',
            ]);
        }

        DB::transaction(function () use ($liability, $validated, $penalty, $request) {
            $liability->payments()->create([
                ...$validated,
                'penalty' => $penalty,
                'created_by' => $request->user()?->id,
            ]);
            $this->reallocate($liability);
        });

        return $this->show($liability->fresh());
    }

    public function destroyPayment(Request $request, Liability $liability, LiabilityPayment $payment): JsonResponse
    {
        if ($denied = \App\Support\MoneyRecordGuard::check($request, 'a liability payment')) {
            return $denied;
        }
        if ($payment->liability_id !== $liability->id) {
            return response()->json(['message' => 'Payment not found.'], 404);
        }
        if ($liability->status === 'written_off') {
            return response()->json(['message' => 'Payments on a written-off liability cannot be changed.'], 422);
        }

        \App\Support\MoneyRecordGuard::recordDeletion($request, $payment, 'liability payment (balances recalculated)');
        DB::transaction(function () use ($liability, $payment) {
            $payment->delete();
            $this->reallocate($liability);
        });

        return $this->show($liability->fresh());
    }

    public function payments(Request $request): JsonResponse
    {
        $query = LiabilityPayment::query()
            ->with(['liability:id,liability_code,name,creditor,classification,category', 'creator:id,name']);

        if ($request->filled('from')) {
            $query->whereDate('payment_date', '>=', $request->string('from'));
        }
        if ($request->filled('to')) {
            $query->whereDate('payment_date', '<=', $request->string('to'));
        }

        return response()->json(['data' => $query->orderByDesc('payment_date')->orderByDesc('id')->limit(2000)->get()]);
    }

    // ---------------------------------------------------------------------
    // Alerts & reports
    // ---------------------------------------------------------------------

    /** Overdue instalments and instalments due within the next N days. */
    public function alerts(Request $request): JsonResponse
    {
        $days = max(1, min(90, (int) $request->query('days', 30)));
        $today = now()->startOfDay();
        $horizon = $today->copy()->addDays($days);

        $rows = LiabilityInstalment::query()
            ->with('liability:id,liability_code,name,creditor,classification,category,status')
            ->whereHas('liability', fn ($q) => $q->where('status', 'active'))
            ->whereDate('due_date', '<=', $horizon)
            ->orderBy('due_date')
            ->get()
            ->filter(fn (LiabilityInstalment $i) => $i->balance_due > 0.004)
            ->map(fn (LiabilityInstalment $i) => [
                'instalment' => $i,
                'liability' => $i->liability,
                'days_overdue' => $i->due_date->lt($today) ? (int) $i->due_date->diffInDays($today) : 0,
                'days_until_due' => $i->due_date->gte($today) ? (int) $today->diffInDays($i->due_date) : 0,
            ])
            ->values();

        $overdue = $rows->filter(fn ($r) => $r['days_overdue'] > 0)->values();
        $upcoming = $rows->filter(fn ($r) => $r['days_overdue'] === 0)->values();

        return response()->json([
            'data' => [
                'overdue' => $overdue,
                'upcoming' => $upcoming,
                'overdue_count' => $overdue->count(),
                'overdue_amount' => round($overdue->sum(fn ($r) => $r['instalment']->balance_due), 2),
                'upcoming_amount' => round($upcoming->sum(fn ($r) => $r['instalment']->balance_due), 2),
                'days' => $days,
            ],
        ]);
    }

    public function summary(Request $request): JsonResponse
    {
        $from = $request->filled('from') ? Carbon::parse($request->string('from'))->toDateString() : now()->startOfYear()->toDateString();
        $to = $request->filled('to') ? Carbon::parse($request->string('to'))->toDateString() : now()->toDateString();
        $today = now()->startOfDay();
        $oneYear = $today->copy()->addYear();
        $fiveYears = $today->copy()->addYears(5);

        $active = Liability::query()->with(['company:id,name', 'instalments'])->where('status', 'active')->get();

        $current = $active->where('classification', 'current');
        $nonCurrent = $active->where('classification', 'non_current');

        // Principal of long-term debt falling due within 12 months is shown as current.
        $principalBetween = fn (Collection $liabs, ?Carbon $after, ?Carbon $until) => round($liabs->sum(
            fn (Liability $l) => $l->instalments
                ->filter(fn ($i) => (!$after || $i->due_date->gt($after)) && (!$until || $i->due_date->lte($until)))
                ->sum(fn ($i) => max(0, (float) $i->principal_due - (float) $i->principal_paid))
        ), 2);
        $interestRemaining = round($active->sum(fn (Liability $l) => $l->instalments->sum(fn ($i) => max(0, (float) $i->interest_due - (float) $i->interest_paid))), 2);

        $byCategory = $active->groupBy('category')->map(fn ($rows, $category) => [
            'name' => $category,
            'classification' => $rows->first()->classification,
            'count' => $rows->count(),
            'original' => round($rows->sum(fn ($l) => (float) $l->original_amount), 2),
            'outstanding' => round($rows->sum(fn ($l) => (float) $l->outstanding_balance), 2),
        ])->sortByDesc('outstanding')->values();

        $payments = LiabilityPayment::query()->whereBetween('payment_date', [$from, $to])->get();

        $overdueAmount = round($active->sum(fn (Liability $l) => $l->instalments
            ->filter(fn ($i) => $i->due_date->lt($today))
            ->sum(fn ($i) => $i->balance_due)), 2);

        return response()->json([
            'data' => [
                'period' => ['from' => $from, 'to' => $to],
                'totals' => [
                    'count' => $active->count(),
                    'outstanding' => round($active->sum(fn ($l) => (float) $l->outstanding_balance), 2),
                    'current' => round($current->sum(fn ($l) => (float) $l->outstanding_balance), 2),
                    'non_current' => round($nonCurrent->sum(fn ($l) => (float) $l->outstanding_balance), 2),
                    'current_portion_of_long_term' => $principalBetween($nonCurrent, null, $oneYear),
                    'interest_remaining' => $interestRemaining,
                    'overdue_amount' => $overdueAmount,
                ],
                'maturity' => [
                    'within_1_year' => $principalBetween($active, null, $oneYear),
                    'one_to_five_years' => $principalBetween($active, $oneYear, $fiveYears),
                    'over_five_years' => $principalBetween($active, $fiveYears, null),
                ],
                'period_activity' => [
                    'payments_count' => $payments->count(),
                    'paid_total' => round($payments->sum('amount'), 2),
                    'principal_paid' => round($payments->sum('principal_portion'), 2),
                    'interest_paid' => round($payments->sum('interest_portion'), 2),
                    'penalties_paid' => round($payments->sum('penalty'), 2),
                    'new_liabilities' => Liability::query()->whereBetween('start_date', [$from, $to])->count(),
                ],
                'by_category' => $byCategory,
            ],
        ]);
    }

    // ---------------------------------------------------------------------
    // Schedule & allocation
    // ---------------------------------------------------------------------

    /**
     * Build the repayment schedule.
     *
     * Due dates are aligned to the next payment date and step back to the first
     * one after the start date, so loans registered mid-life line up with the bank.
     *
     * @return array<int, array{instalment_no:int, due_date:string, opening_balance:float, principal_due:float, interest_due:float}>
     */
    private function buildSchedule(array $t): array
    {
        $principal = round((float) $t['original_amount'], 2);
        $rate = (float) ($t['interest_rate'] ?? 0);
        $method = $rate > 0 ? $t['interest_method'] : 'none';
        $frequency = $t['repayment_frequency'];
        $start = Carbon::parse($t['start_date'])->startOfDay();
        $next = Carbon::parse($t['next_payment_date'])->startOfDay();
        $maturity = !empty($t['maturity_date']) ? Carbon::parse($t['maturity_date'])->startOfDay() : null;
        $instalment = !empty($t['instalment_amount']) ? round((float) $t['instalment_amount'], 2) : null;

        if ($frequency === 'one_time') {
            $due = $next;
            $years = max(0, $start->diffInDays($due)) / 365;
            $interest = $method === 'none' ? 0 : round($principal * $rate / 100 * $years, 2);

            return [[
                'instalment_no' => 1,
                'due_date' => $due->toDateString(),
                'opening_balance' => $principal,
                'principal_due' => $principal,
                'interest_due' => $interest,
            ]];
        }

        $step = self::PERIOD_MONTHS[$frequency];

        // Walk back from the next payment date to the first due date after the start date.
        $first = $next->copy();
        while ($first->copy()->subMonthsNoOverflow($step)->gt($start)) {
            $first->subMonthsNoOverflow($step);
        }

        // Count instalments to maturity, or let the instalment amount decide.
        if ($maturity) {
            $count = 0;
            for ($d = $first->copy(); $d->lte($maturity) && $count < self::MAX_INSTALMENTS; $d = $first->copy()->addMonthsNoOverflow($step * $count)) {
                $count++;
            }
            $count = max(1, $count);
        } else {
            $count = null; // driven by instalment amount
        }

        $periodRate = $rate / 100 * $step / 12;
        $dueDate = fn (int $k) => $first->copy()->addMonthsNoOverflow($step * ($k - 1))->toDateString();
        $rows = [];

        if ($method === 'flat') {
            $n = $count ?? ($instalment ? (int) ceil($principal / max(0.01, $instalment - $principal * $periodRate)) : 1);
            $n = max(1, min(self::MAX_INSTALMENTS, $n));
            $totalInterest = round($principal * $periodRate * $n, 2);
            $balance = $principal;
            for ($k = 1; $k <= $n; $k++) {
                $p = $k === $n ? $balance : round($principal / $n, 2);
                $i = $k === $n ? round($totalInterest - round($totalInterest / $n, 2) * ($n - 1), 2) : round($totalInterest / $n, 2);
                $rows[] = ['instalment_no' => $k, 'due_date' => $dueDate($k), 'opening_balance' => $balance, 'principal_due' => $p, 'interest_due' => $i];
                $balance = round($balance - $p, 2);
            }

            return $rows;
        }

        // Reducing balance (amortised) or interest-free.
        if (!$instalment) {
            if (!$count) {
                throw ValidationException::withMessages(['maturity_date' => 'Enter a maturity date or a fixed instalment amount.']);
            }
            $instalment = $periodRate > 0
                ? round($principal * $periodRate / (1 - pow(1 + $periodRate, -$count)), 2)
                : round($principal / $count, 2);
        }

        if ($instalment <= round($principal * $periodRate, 2)) {
            throw ValidationException::withMessages([
                'instalment_amount' => 'The instalment does not even cover the interest (Rs. ' . number_format($principal * $periodRate, 2) . ' per period).',
            ]);
        }

        $balance = $principal;
        $limit = $count ?? self::MAX_INSTALMENTS;
        for ($k = 1; $k <= $limit && $balance > 0.004; $k++) {
            $interest = round($balance * $periodRate, 2);
            $p = round(min($balance, $instalment - $interest), 2);
            if ($k === $limit) {
                $p = $balance; // last instalment clears the balance (balloon if the instalment was set low)
            }
            $rows[] = ['instalment_no' => $k, 'due_date' => $dueDate($k), 'opening_balance' => $balance, 'principal_due' => $p, 'interest_due' => $interest];
            $balance = round($balance - $p, 2);
        }

        return $rows;
    }

    private function scheduleSummary(array $rows, array $terms): array
    {
        $totalInterest = round(collect($rows)->sum('interest_due'), 2);
        $next = Carbon::parse($terms['next_payment_date'])->startOfDay();
        $earlier = collect($rows)->filter(fn ($r) => Carbon::parse($r['due_date'])->lt($next));

        return [
            'rows' => $rows,
            'instalment_count' => count($rows),
            'regular_instalment' => $this->regularInstalment($rows),
            'total_interest' => $totalInterest,
            'total_payable' => round((float) $terms['original_amount'] + $totalInterest, 2),
            'first_due_date' => $rows[0]['due_date'] ?? null,
            'last_due_date' => end($rows)['due_date'] ?? null,
            'earlier_count' => $earlier->count(),
            'balance_after_earlier' => $earlier->isEmpty()
                ? round((float) $terms['original_amount'], 2)
                : round($earlier->last()['opening_balance'] - $earlier->last()['principal_due'], 2),
        ];
    }

    private function regularInstalment(array $rows): ?float
    {
        if (!$rows) {
            return null;
        }
        $first = $rows[0];

        return round($first['principal_due'] + $first['interest_due'], 2);
    }

    private function saveSchedule(Liability $liability, array $rows): void
    {
        $now = now();
        LiabilityInstalment::insert(array_map(fn ($r) => [
            ...$r,
            'liability_id' => $liability->id,
            'principal_paid' => 0,
            'interest_paid' => 0,
            'created_at' => $now,
            'updated_at' => $now,
        ], $rows));
    }

    /**
     * Re-apply every payment, oldest first, to the instalments (interest before
     * principal, oldest instalment first) and recompute the outstanding balance.
     */
    private function reallocate(Liability $liability): void
    {
        $instalments = $liability->instalments()->get();
        foreach ($instalments as $i) {
            $i->principal_paid = 0;
            $i->interest_paid = 0;
            $i->paid_at = null;
        }

        $payments = $liability->payments()->orderBy('payment_date')->orderBy('id')->get();
        foreach ($payments as $payment) {
            $left = round((float) $payment->amount - (float) $payment->penalty, 2);
            $principalPart = 0.0;
            $interestPart = 0.0;

            foreach ($instalments as $i) {
                if ($left <= 0.004) {
                    break;
                }
                $interestOwed = round((float) $i->interest_due - (float) $i->interest_paid, 2);
                if ($interestOwed > 0) {
                    $take = min($left, $interestOwed);
                    $i->interest_paid = round((float) $i->interest_paid + $take, 2);
                    $interestPart += $take;
                    $left = round($left - $take, 2);
                }
                $principalOwed = round((float) $i->principal_due - (float) $i->principal_paid, 2);
                if ($principalOwed > 0 && $left > 0) {
                    $take = min($left, $principalOwed);
                    $i->principal_paid = round((float) $i->principal_paid + $take, 2);
                    $principalPart += $take;
                    $left = round($left - $take, 2);
                }
                if (!$i->paid_at && $i->balance_due <= 0.004) {
                    $i->paid_at = $payment->payment_date;
                }
            }

            $payment->principal_portion = round($principalPart, 2);
            $payment->interest_portion = round($interestPart, 2);
            $payment->saveQuietly();
        }

        foreach ($instalments as $i) {
            if ($i->isDirty()) {
                $i->saveQuietly();
            }
        }

        $principalPaid = round($instalments->sum(fn ($i) => (float) $i->principal_paid), 2);
        $outstanding = round(max(0, (float) $liability->original_amount - $principalPaid), 2);
        $allPaid = $instalments->every(fn ($i) => $i->balance_due <= 0.004);

        $updates = ['outstanding_balance' => $outstanding];
        if ($liability->status !== 'written_off') {
            $updates['status'] = $allPaid ? 'settled' : 'active';
            $updates['settled_at'] = $allPaid ? optional($payments->last())->payment_date?->toDateString() : null;
        }
        $liability->update($updates);
    }

    /** Add schedule-based position figures used by the list and detail pages. */
    private function withPosition(Liability $l, bool $includeSchedule = false): array
    {
        $today = now()->startOfDay();
        $instalments = $l->instalments;
        $nextUnpaid = $instalments->first(fn ($i) => $i->balance_due > 0.004);
        $overdue = $instalments->filter(fn ($i) => $i->balance_due > 0.004 && $i->due_date->lt($today));

        $data = $l->toArray();
        unset($data['instalments']);

        return [
            ...$data,
            'next_due_date' => $nextUnpaid?->due_date?->toDateString(),
            'next_due_amount' => $nextUnpaid?->balance_due,
            'overdue_count' => $overdue->count(),
            'overdue_amount' => round($overdue->sum(fn ($i) => $i->balance_due), 2),
            'instalments_total' => $instalments->count(),
            'instalments_paid' => $instalments->filter(fn ($i) => $i->balance_due <= 0.004)->count(),
            'principal_paid' => round($instalments->sum(fn ($i) => (float) $i->principal_paid), 2),
            'interest_paid' => round($instalments->sum(fn ($i) => (float) $i->interest_paid), 2),
            'total_interest' => round($instalments->sum(fn ($i) => (float) $i->interest_due), 2),
            'interest_remaining' => round($instalments->sum(fn ($i) => max(0, (float) $i->interest_due - (float) $i->interest_paid)), 2),
            ...($includeSchedule ? ['instalments' => $instalments->values()] : []),
        ];
    }

    // ---------------------------------------------------------------------
    // Validation
    // ---------------------------------------------------------------------

    private function detailRules(?Liability $liability = null): array
    {
        return [
            'liability_code' => ['nullable', 'string', 'max:40', Rule::unique('liabilities', 'liability_code')->ignore($liability?->id)],
            'name' => 'required|string|max:255',
            'classification' => ['required', Rule::in(['current', 'non_current'])],
            'category' => 'required|string|max:80',
            'creditor' => 'required|string|max:255',
            'reference' => 'nullable|string|max:120',
            'company_id' => 'nullable|integer|exists:companies,id',
            'notes' => 'nullable|string|max:2000',
        ];
    }

    private function termRules(): array
    {
        return [
            'original_amount' => 'required|numeric|min:0.01',
            'interest_rate' => 'nullable|numeric|min:0|max:100',
            'interest_method' => ['required', Rule::in(['reducing_balance', 'flat', 'none'])],
            'repayment_frequency' => ['required', Rule::in(['monthly', 'quarterly', 'annually', 'one_time'])],
            'start_date' => 'required|date',
            'maturity_date' => 'nullable|date|after:start_date',
            'next_payment_date' => 'required|date|after_or_equal:start_date',
            'instalment_amount' => 'nullable|numeric|min:0.01',
        ];
    }

    private function nextCode(): string
    {
        $max = Liability::query()
            ->where('liability_code', 'like', 'LIB%')
            ->pluck('liability_code')
            ->map(fn ($code) => (int) preg_replace('/\D/', '', $code))
            ->max() ?? 0;

        return 'LIB' . str_pad((string) ($max + 1), 5, '0', STR_PAD_LEFT);
    }
}
