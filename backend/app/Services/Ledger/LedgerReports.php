<?php

namespace App\Services\Ledger;

use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/** Trial balance, account ledgers, journal detail and the control checks that prove the ledger. */
class LedgerReports
{
    public function __construct(private Ledger $ledger)
    {
    }

    /** Opening, movement and closing balance of every account for a period. */
    public function trialBalance(string $from, string $to): array
    {
        $from = Carbon::parse($from)->toDateString();
        $to = Carbon::parse($to)->toDateString();

        $sums = fn (string $op, string $date, ?string $date2 = null) => DB::table('gl_journal_lines as l')
            ->join('gl_journals as j', 'j.id', '=', 'l.gl_journal_id')
            ->when($date2, fn ($q) => $q->whereBetween('j.date', [$date, $date2]), fn ($q) => $q->where('j.date', $op, $date))
            ->groupBy('l.gl_account_id')
            ->selectRaw('l.gl_account_id, SUM(l.debit) as d, SUM(l.credit) as c')
            ->get()->keyBy('gl_account_id');

        $before = $sums('<', $from);
        $during = $sums('', $from, $to);

        $rows = [];
        $tot = ['opening_debit' => 0, 'opening_credit' => 0, 'debit' => 0, 'credit' => 0, 'closing_debit' => 0, 'closing_credit' => 0];
        foreach (DB::table('gl_accounts')->orderBy('code')->get() as $a) {
            $o = isset($before[$a->id]) ? (float) $before[$a->id]->d - (float) $before[$a->id]->c : 0.0;
            $d = isset($during[$a->id]) ? (float) $during[$a->id]->d : 0.0;
            $c = isset($during[$a->id]) ? (float) $during[$a->id]->c : 0.0;
            $close = round($o + $d - $c, 2);
            if (abs($o) < 0.005 && $d < 0.005 && $c < 0.005) {
                continue;
            }
            $row = [
                'id' => (int) $a->id, 'code' => $a->code, 'name' => $a->name, 'type' => $a->type, 'subtype' => $a->subtype,
                'opening_debit' => $o > 0 ? round($o, 2) : 0.0, 'opening_credit' => $o < 0 ? round(-$o, 2) : 0.0,
                'debit' => round($d, 2), 'credit' => round($c, 2),
                'closing_debit' => $close > 0 ? $close : 0.0, 'closing_credit' => $close < 0 ? -$close : 0.0,
            ];
            foreach ($tot as $k => $v) {
                $tot[$k] = round($v + $row[$k], 2);
            }
            $rows[] = $row;
        }

        // Income statement figures for the period, straight from the ledger.
        $income = 0.0;
        $expense = 0.0;
        foreach ($rows as $r) {
            if ($r['type'] === 'income') {
                $income += $r['credit'] - $r['debit'];
            } elseif ($r['type'] === 'expense') {
                $expense += $r['debit'] - $r['credit'];
            }
        }

        return [
            'from' => $from,
            'to' => $to,
            'accounts' => $rows,
            'totals' => $tot,
            'balanced' => abs($tot['closing_debit'] - $tot['closing_credit']) < 0.01 && abs($tot['debit'] - $tot['credit']) < 0.01,
            'profit' => ['income' => round($income, 2), 'expenses' => round($expense, 2), 'net' => round($income - $expense, 2)],
            'checks' => $this->controlChecks($to),
            'sync' => DB::table('gl_sync_state')->max('synced_at'),
        ];
    }

    /**
     * Ledger balances compared with the app's own figures. A difference means a document is missing a
     * posting rule, or money moved that the app did not record (both worth knowing).
     */
    public function controlChecks(string $asOf): array
    {
        $bal = fn (array $accountIds) => round((float) DB::table('gl_journal_lines as l')->join('gl_journals as j', 'j.id', '=', 'l.gl_journal_id')
            ->whereIn('l.gl_account_id', $accountIds)->where('j.date', '<=', $asOf)->selectRaw('COALESCE(SUM(l.debit - l.credit), 0) as b')->value('b'), 2);
        $key = fn (string $k) => [$this->ledger->account($k)];
        $checks = [];
        $add = function (string $label, float $ledger, ?float $app, string $hint, bool $credit = false) use (&$checks) {
            $ledger = $credit ? -$ledger : $ledger;
            $checks[] = [
                'label' => $label,
                'ledger' => round($ledger, 2),
                'app' => $app === null ? null : round($app, 2),
                'difference' => $app === null ? null : round($ledger - $app, 2),
                'ok' => $app === null ? abs($ledger) < 0.01 : abs($ledger - $app) < 0.01,
                'hint' => $hint,
            ];
        };

        $all = DB::table('gl_journal_lines')->selectRaw('COALESCE(SUM(debit),0) d, COALESCE(SUM(credit),0) c')->first();
        $checks[] = ['label' => 'Every journal balances (total debits = total credits)', 'ledger' => round((float) $all->d, 2), 'app' => round((float) $all->c, 2), 'difference' => round((float) $all->d - (float) $all->c, 2), 'ok' => abs((float) $all->d - (float) $all->c) < 0.01, 'hint' => 'Debits on the left, credits on the right.'];

        $today = $asOf >= now()->toDateString();
        if ($today) {
            $company = DB::table('companies')->orderBy('id')->first();
            $add('Main cash agrees with the company cash balance', $bal($key('main_cash')), (float) ($company->current_cash_balance ?? 0), 'Salary payments, petty cash top-ups and manual main-account entries are posted from main cash in the ledger, but the app does not deduct them.');
            foreach (DB::table('company_bank_accounts')->get() as $b) {
                $glId = DB::table('gl_accounts')->where('company_bank_account_id', $b->id)->value('id');
                $add("Bank {$b->bank_name} {$b->account_no} agrees with its balance", $glId ? $bal([(int) $glId]) : 0.0, (float) $b->current_balance, 'Compare with the bank ledger and the bank reconciliation.');
            }
            $add('Cheque accounts agree with the company cheque balance', $bal($key('cheque_accounts')), (float) ($company->current_cheque_balance ?? 0), 'Cheques taken at the outlet, cheques issued and supplier payments by cheque.');
            if (Schema::hasTable('distribution_invoices')) {
                $owed = (float) DB::table('distribution_invoices')->where(fn ($q) => $q->whereNull('status')->orWhere('status', '!=', 'cancelled'))
                    ->where(fn ($q) => $q->whereNull('is_dispatch_order')->orWhere('is_dispatch_order', false))->selectRaw('COALESCE(SUM(total - paid_amount),0) v')->value('v');
                $outletOwed = Schema::hasTable('outlet_sales') ? (float) DB::table('outlet_sales')->where(fn ($q) => $q->whereNull('status')->orWhere('status', 'exact_invoice'))->sum('balance_amount') : 0.0;
                $add('Customer receivables agree with unpaid invoices', $bal($key('receivables')), $owed + $outletOwed, 'Unpaid invoice balances plus outlet credit sales. Bank transfers awaiting acceptance are still owed in both.');
            }
            if (Schema::hasTable('goods_received_notes')) {
                $due = (float) DB::table('goods_received_notes')->where(fn ($q) => $q->whereNull('store_status')->orWhere('store_status', '!=', 'rejected'))
                    ->selectRaw('COALESCE(SUM(GREATEST(net_amount - paid_amount, 0)),0) v')->value('v');
                $add('Supplier payables agree with unpaid GRNs', $bal($key('payables')), $due, 'Unpaid GRN balances. Supplier payments awaiting approval are still owed in both.', true);
            }
        }
        $add('Suspense is cleared', $bal($key('suspense')), null, 'Entries the app could not classify (money in from unknown sources, asset purchases, loan proceeds). Move each to the right account with a manual journal.', true);
        $add('Cash with sales reps is handed over', $bal($key('cash_with_reps')), null, 'Cash collected on loads that has not been accepted into main cash yet. Normal while loads are on the road.');

        return $checks;
    }

    /** Lines of one account with a running balance. */
    public function accountLedger(int $accountId, string $from, string $to): array
    {
        $a = DB::table('gl_accounts')->where('id', $accountId)->first();
        if (!$a) {
            return [];
        }
        $opening = round((float) DB::table('gl_journal_lines as l')->join('gl_journals as j', 'j.id', '=', 'l.gl_journal_id')
            ->where('l.gl_account_id', $accountId)->where('j.date', '<', $from)->selectRaw('COALESCE(SUM(l.debit - l.credit),0) b')->value('b'), 2);

        $lines = DB::table('gl_journal_lines as l')->join('gl_journals as j', 'j.id', '=', 'l.gl_journal_id')
            ->where('l.gl_account_id', $accountId)->whereBetween('j.date', [$from, $to])
            ->orderBy('j.date')->orderBy('j.id')->orderBy('l.id')->limit(5000)
            ->get(['l.id', 'l.debit', 'l.credit', 'l.memo', 'l.party_type', 'l.party_id', 'j.id as journal_id', 'j.journal_no', 'j.date', 'j.kind', 'j.description', 'j.source_type', 'j.source_ref', 'j.reversed_by_journal_id', 'j.reverses_journal_id']);

        $parties = $this->partyNames($lines);
        $run = $opening;
        $out = [];
        foreach ($lines as $l) {
            $run = round($run + (float) $l->debit - (float) $l->credit, 2);
            $out[] = [
                'id' => (int) $l->id, 'journal_id' => (int) $l->journal_id, 'journal_no' => $l->journal_no, 'date' => $l->date, 'kind' => $l->kind,
                'description' => $l->description, 'source' => $l->source_type ? PostingRules::label($l->source_type) : null, 'source_ref' => $l->source_ref,
                'memo' => $l->memo, 'party' => $l->party_type ? ($parties["{$l->party_type}:{$l->party_id}"] ?? ucfirst($l->party_type) . " #{$l->party_id}") : null,
                'debit' => (float) $l->debit, 'credit' => (float) $l->credit, 'balance' => $run,
                'reversed' => (bool) $l->reversed_by_journal_id, 'is_reversal' => (bool) $l->reverses_journal_id,
            ];
        }

        return [
            'account' => ['id' => (int) $a->id, 'code' => $a->code, 'name' => $a->name, 'type' => $a->type],
            'from' => $from, 'to' => $to,
            'opening' => $opening,
            'debit' => round(array_sum(array_column($out, 'debit')), 2),
            'credit' => round(array_sum(array_column($out, 'credit')), 2),
            'closing' => $run,
            'lines' => $out,
        ];
    }

    public function journal(int $id): ?array
    {
        $j = DB::table('gl_journals as j')->leftJoin('users as u', 'u.id', '=', 'j.created_by')->where('j.id', $id)->first(['j.*', 'u.name as created_by_name']);
        if (!$j) {
            return null;
        }
        $lines = DB::table('gl_journal_lines as l')->join('gl_accounts as a', 'a.id', '=', 'l.gl_account_id')
            ->where('l.gl_journal_id', $id)->orderBy('l.id')
            ->get(['l.*', 'a.code', 'a.name as account_name']);
        $parties = $this->partyNames($lines);
        $link = fn ($jid) => $jid ? DB::table('gl_journals')->where('id', $jid)->value('journal_no') : null;

        return [
            'id' => (int) $j->id, 'journal_no' => $j->journal_no, 'date' => $j->date, 'kind' => $j->kind,
            'description' => $j->description, 'source_type' => $j->source_type, 'source' => $j->source_type ? PostingRules::label($j->source_type) : null,
            'source_id' => $j->source_id, 'source_ref' => $j->source_ref, 'total' => (float) $j->total,
            'created_by' => $j->created_by_name ?: ($j->kind === 'auto' || $j->kind === 'reversal' ? 'Posted automatically' : null), 'created_at' => $j->created_at,
            'reverses' => $j->reverses_journal_id ? ['id' => (int) $j->reverses_journal_id, 'journal_no' => $link($j->reverses_journal_id)] : null,
            'reversed_by' => $j->reversed_by_journal_id ? ['id' => (int) $j->reversed_by_journal_id, 'journal_no' => $link($j->reversed_by_journal_id)] : null,
            'lines' => $lines->map(fn ($l) => [
                'account_id' => (int) $l->gl_account_id, 'code' => $l->code, 'account' => $l->account_name,
                'debit' => (float) $l->debit, 'credit' => (float) $l->credit, 'memo' => $l->memo,
                'party' => $l->party_type ? ($parties["{$l->party_type}:{$l->party_id}"] ?? null) : null,
            ])->all(),
        ];
    }

    /** Recent journals, newest first, optionally filtered. */
    public function journals(array $f): array
    {
        $q = DB::table('gl_journals')
            ->when($f['from'] ?? null, fn ($q, $v) => $q->where('date', '>=', $v))
            ->when($f['to'] ?? null, fn ($q, $v) => $q->where('date', '<=', $v))
            ->when($f['kind'] ?? null, fn ($q, $v) => $q->where('kind', $v))
            ->when($f['source'] ?? null, fn ($q, $v) => $q->where('source_type', $v))
            ->when($f['search'] ?? null, fn ($q, $v) => $q->where(fn ($w) => $w->where('journal_no', 'like', "%{$v}%")->orWhere('description', 'like', "%{$v}%")->orWhere('source_ref', 'like', "%{$v}%")));
        $total = (clone $q)->count();
        $rows = $q->orderByDesc('date')->orderByDesc('id')->limit(min((int) ($f['limit'] ?? 200), 1000))->get();

        return [
            'total' => $total,
            'journals' => $rows->map(fn ($j) => [
                'id' => (int) $j->id, 'journal_no' => $j->journal_no, 'date' => $j->date, 'kind' => $j->kind, 'description' => $j->description,
                'source' => $j->source_type ? PostingRules::label($j->source_type) : null, 'source_ref' => $j->source_ref, 'total' => (float) $j->total,
                'reversed' => (bool) $j->reversed_by_journal_id, 'is_reversal' => (bool) $j->reverses_journal_id,
            ])->all(),
        ];
    }

    private function partyNames($lines): array
    {
        $names = [];
        $ids = fn (string $type) => collect($lines)->where('party_type', $type)->pluck('party_id')->filter()->unique()->all();
        if (($c = $ids('customer')) && Schema::hasTable('distribution_customers')) {
            foreach (DB::table('distribution_customers')->whereIn('id', $c)->get(['id', 'shop_name']) as $r) {
                $names["customer:{$r->id}"] = $r->shop_name;
            }
        }
        if ($s = $ids('supplier')) {
            foreach (DB::table('suppliers')->whereIn('id', $s)->get(['id', 'name']) as $r) {
                $names["supplier:{$r->id}"] = $r->name;
            }
        }
        if ($e = $ids('employee')) {
            foreach (DB::table('employees')->whereIn('id', $e)->get(['id', 'first_name', 'last_name']) as $r) {
                $names["employee:{$r->id}"] = trim("{$r->first_name} {$r->last_name}");
            }
        }

        return $names;
    }
}
