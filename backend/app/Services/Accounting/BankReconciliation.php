<?php

namespace App\Services\Accounting;

use App\Models\User;
use App\Support\Audit;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Bank reconciliation: proves the bank balance in the system agrees with the bank statement.
 *
 *   Balance per bank statement
 * + Deposits in transit        (money in recorded in the system, not yet on the statement)
 * − Outstanding payments       (money out recorded in the system, not yet on the statement)
 * = Adjusted bank balance      which must equal
 *   Balance per books          (the system's bank balance on the statement date)
 *
 * Items only the bank knows about (charges, interest, direct credits) are added as adjustments; they
 * update the bank balance in the system and count as cleared.
 */
class BankReconciliation
{
    public function accounts(): array
    {
        return DB::table('company_bank_accounts as b')
            ->leftJoin('companies as c', 'c.id', '=', 'b.company_id')
            ->orderBy('c.name')->orderBy('b.bank_name')
            ->get(['b.id', 'b.bank_name', 'b.branch', 'b.account_no', 'b.current_balance', 'c.name as company'])
            ->map(function ($a) {
                $last = DB::table('bank_reconciliations')->where('company_bank_account_id', $a->id)->orderByDesc('statement_date')->orderByDesc('id')->first(['statement_date', 'statement_balance']);
                $a->last_reconciled_on = $last?->statement_date;
                $a->uncleared = DB::table('bank_ledger_entries')->where('company_bank_account_id', $a->id)->whereNull('cleared_date')->count();

                return $a;
            })->all();
    }

    /** Everything needed to reconcile one account up to a statement date. */
    public function workspace(int $accountId, string $statementDate): array
    {
        $account = DB::table('company_bank_accounts as b')->leftJoin('companies as c', 'c.id', '=', 'b.company_id')
            ->where('b.id', $accountId)->first(['b.id', 'b.bank_name', 'b.branch', 'b.account_no', 'b.current_balance', 'c.name as company']);
        if (!$account) {
            throw ValidationException::withMessages(['account' => ['Bank account not found.']]);
        }
        $end = Carbon::parse($statementDate)->endOfDay();

        $open = DB::table('bank_ledger_entries')
            ->where('company_bank_account_id', $accountId)
            ->whereNull('cleared_date')
            ->where('entry_date', '<=', $end)
            ->orderBy('entry_date')->orderBy('id')
            ->get(['id', 'entry_date', 'amount', 'balance_after', 'description', 'source']);

        $later = DB::table('bank_ledger_entries')->where('company_bank_account_id', $accountId)->whereNull('cleared_date')->where('entry_date', '>', $end)->count();

        $history = DB::table('bank_reconciliations as r')->leftJoin('users as u', 'u.id', '=', 'r.reconciled_by')
            ->where('r.company_bank_account_id', $accountId)->orderByDesc('r.statement_date')->orderByDesc('r.id')->limit(24)
            ->get(['r.id', 'r.statement_date', 'r.statement_balance', 'r.book_balance', 'r.deposits_in_transit', 'r.outstanding_payments', 'r.cleared_count', 'r.notes', 'r.created_at', 'u.name as reconciled_by']);

        $lastDate = $history->first()?->statement_date;

        return [
            'account' => $account,
            'statement_date' => $end->toDateString(),
            'book_balance' => $this->bookBalance($accountId, $end),
            'entries' => $open->map(fn ($e) => [
                'id' => $e->id,
                'date' => substr((string) $e->entry_date, 0, 16),
                'amount' => round((float) $e->amount, 2),
                'description' => $e->description,
                'source' => $e->source,
            ])->values(),
            'later_uncleared' => $later,
            'last_reconciled_on' => $lastDate,
            'history' => $history,
        ];
    }

    /**
     * Book balance on a date: the opening line plus every movement up to that date. Summing is right
     * even when a bank charge is dated back to the statement date after later lines were recorded.
     */
    public function bookBalance(int $accountId, Carbon $end): float
    {
        return round((float) DB::table('bank_ledger_entries')->where('company_bank_account_id', $accountId)->where('entry_date', '<=', $end)->sum('amount'), 2);
    }

    /**
     * Complete a reconciliation.
     *
     * @param  array<int, int>  $clearedIds  ledger lines that appear on the statement
     * @param  array<int, array{type:string, amount:float, description:string, date?:string}>  $adjustments  bank-only items
     */
    public function complete(int $accountId, string $statementDate, float $statementBalance, array $clearedIds, array $adjustments, ?string $notes, User $user): array
    {
        $end = Carbon::parse($statementDate)->endOfDay();
        if ($end->isAfter(now()->endOfDay())) {
            throw ValidationException::withMessages(['statement_date' => ['The statement date can\'t be in the future.']]);
        }
        $last = DB::table('bank_reconciliations')->where('company_bank_account_id', $accountId)->max('statement_date');
        if ($last && $end->toDateString() < $last) {
            throw ValidationException::withMessages(['statement_date' => ["This account is already reconciled to {$last}. Choose a later statement date."]]);
        }

        return DB::transaction(function () use ($accountId, $end, $statementBalance, $clearedIds, $adjustments, $notes, $user) {
            $account = DB::table('company_bank_accounts')->where('id', $accountId)->lockForUpdate()->first();
            if (!$account) {
                throw ValidationException::withMessages(['account' => ['Bank account not found.']]);
            }

            // 1. Bank-only items: post them to the bank balance (the trigger writes the ledger line).
            $adjustmentIds = [];
            foreach ($adjustments as $adj) {
                $amount = round((float) $adj['amount'], 2);
                if ($amount <= 0) {
                    continue;
                }
                $signed = in_array($adj['type'], ['bank_charge', 'adjustment_out'], true) ? -$amount : $amount;
                $source = match ($adj['type']) {
                    'bank_charge' => 'bank_charge',
                    'bank_interest' => 'bank_interest',
                    default => 'bank_adjustment',
                };
                $label = trim((string) ($adj['description'] ?? '')) ?: ucfirst(str_replace('_', ' ', $source));
                $adjustmentIds[] = $this->postAdjustment($accountId, $signed, $label, $source, $adj['date'] ?? $end->toDateString(), $user);
            }

            // 2. Lines ticked as on the statement, plus the adjustments.
            $valid = DB::table('bank_ledger_entries')->where('company_bank_account_id', $accountId)->whereNull('cleared_date')
                ->where('entry_date', '<=', $end)->whereIn('id', $clearedIds ?: [0])->pluck('id')->all();
            $cleared = array_values(array_unique(array_merge($valid, $adjustmentIds)));

            $unclearedRows = DB::table('bank_ledger_entries')->where('company_bank_account_id', $accountId)->whereNull('cleared_date')
                ->where('entry_date', '<=', $end)->whereNotIn('id', $cleared ?: [0])->get(['amount']);
            $inTransit = round($unclearedRows->where('amount', '>', 0)->sum('amount'), 2);
            $outstanding = round(-$unclearedRows->where('amount', '<', 0)->sum('amount'), 2);

            $book = $this->bookBalance($accountId, $end);
            $adjustedBank = round($statementBalance + $inTransit - $outstanding, 2);
            $difference = round($adjustedBank - $book, 2);
            if (abs($difference) > 0.004) {
                throw ValidationException::withMessages([
                    'difference' => ['The reconciliation is out by LKR ' . number_format($difference, 2) . '. Tick the items on the statement, or add bank charges and interest, until the difference is zero.'],
                ]);
            }

            $recId = DB::table('bank_reconciliations')->insertGetId([
                'company_bank_account_id' => $accountId,
                'statement_date' => $end->toDateString(),
                'statement_balance' => round($statementBalance, 2),
                'book_balance' => $book,
                'deposits_in_transit' => $inTransit,
                'outstanding_payments' => $outstanding,
                'difference' => 0,
                'cleared_count' => count($cleared),
                'notes' => $notes,
                'reconciled_by' => $user->id,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            if ($cleared) {
                DB::table('bank_ledger_entries')->whereIn('id', $cleared)->update(['bank_reconciliation_id' => $recId, 'cleared_date' => $end->toDateString()]);
            }

            Audit::record('bank_reconciled', 'App\\Models\\CompanyBankAccount', "Reconciled {$account->bank_name} {$account->account_no} to {$end->toDateString()}: statement " . number_format($statementBalance, 2) . ', ' . count($cleared) . ' items cleared', null, ['reconciliation_id' => $recId]);

            return ['id' => $recId, 'cleared' => count($cleared), 'deposits_in_transit' => $inTransit, 'outstanding_payments' => $outstanding, 'book_balance' => $book];
        });
    }

    /** Undo the latest reconciliation of an account (admin). Adjustments already posted stay posted. */
    public function undoLatest(int $accountId, User $user): void
    {
        DB::transaction(function () use ($accountId, $user) {
            $rec = DB::table('bank_reconciliations')->where('company_bank_account_id', $accountId)->orderByDesc('statement_date')->orderByDesc('id')->lockForUpdate()->first();
            if (!$rec) {
                throw ValidationException::withMessages(['account' => ['There is no reconciliation to undo.']]);
            }
            DB::table('bank_ledger_entries')->where('bank_reconciliation_id', $rec->id)->update(['bank_reconciliation_id' => null, 'cleared_date' => null]);
            DB::table('bank_reconciliations')->where('id', $rec->id)->delete();
            Audit::record('bank_reconciliation_undone', 'App\\Models\\CompanyBankAccount', "Undid the reconciliation of account #{$accountId} to {$rec->statement_date}", (array) $rec);
        });
    }

    /** Change the bank balance for a bank-only item and return the ledger line it produced. */
    private function postAdjustment(int $accountId, float $signed, string $label, string $source, string $date, User $user): int
    {
        $context = mb_substr("{$label} · bank reconciliation · by {$user->name}", 0, 480);
        if (DB::getDriverName() === 'mysql') {
            DB::statement('SET @erp_context = ?, @erp_user_id = ?, @erp_source = ?', [$context, $user->id, $source]);
        }

        $before = (float) DB::table('company_bank_accounts')->where('id', $accountId)->value('current_balance');
        DB::table('company_bank_accounts')->where('id', $accountId)->update(['current_balance' => round($before + $signed, 2), 'updated_at' => now()]);

        // Keep the company's total bank balance in step, as the other bank postings do.
        $companyId = DB::table('company_bank_accounts')->where('id', $accountId)->value('company_id');
        if ($companyId) {
            DB::table('companies')->where('id', $companyId)->update(['current_bank_balance' => round((float) DB::table('company_bank_accounts')->where('company_id', $companyId)->sum('current_balance'), 2)]);
        }

        if (DB::getDriverName() === 'mysql') {
            DB::statement('SET @erp_source = NULL');
            $id = (int) DB::table('bank_ledger_entries')->where('company_bank_account_id', $accountId)->orderByDesc('id')->value('id');
        } else {
            // No triggers on the in-memory test database: write the line here.
            $id = DB::table('bank_ledger_entries')->insertGetId([
                'company_bank_account_id' => $accountId, 'entry_date' => now(), 'amount' => $signed,
                'balance_after' => round($before + $signed, 2), 'description' => $context, 'source' => $source,
                'user_id' => $user->id, 'created_at' => now(),
            ]);
        }
        // Date the line on the statement date the bank used, not the moment it was entered.
        DB::table('bank_ledger_entries')->where('id', $id)->update(['entry_date' => Carbon::parse($date)->setTimeFrom(now()), 'source' => $source]);

        return $id;
    }
}
