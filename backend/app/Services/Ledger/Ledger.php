<?php

namespace App\Services\Ledger;

use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use RuntimeException;

/**
 * The double-entry engine. Every journal must balance, closed months cannot be posted into, and posted
 * journals are never changed: a correction is a reversal plus a new journal.
 *
 * Auto journals are generated from business documents by PostingRules. sync() makes the ledger agree
 * with a document: if the document changed (or was cancelled or deleted), the old journal is reversed and
 * a new one is posted.
 */
class Ledger
{
    private array $accountIds = [];

    public function __construct(private PostingRules $rules)
    {
    }

    // ------------------------------------------------------------------ accounts

    /** Id of a system account by its key, e.g. "receivables". */
    public function account(string $key): int
    {
        if (!isset($this->accountIds[$key])) {
            $id = DB::table('gl_accounts')->where('system_key', $key)->value('id');
            if (!$id) {
                throw new RuntimeException("The ledger account \"{$key}\" is missing from the chart of accounts.");
            }
            $this->accountIds[$key] = (int) $id;
        }

        return $this->accountIds[$key];
    }

    /** The ledger account of one company bank account; created the first time it is needed. */
    public function bankAccount(?int $companyBankAccountId): int
    {
        if (!$companyBankAccountId) {
            return $this->account('bank_unspecified');
        }
        $key = "bank:{$companyBankAccountId}";
        if (isset($this->accountIds[$key])) {
            return $this->accountIds[$key];
        }
        $id = DB::table('gl_accounts')->where('company_bank_account_id', $companyBankAccountId)->value('id');
        if (!$id) {
            $bank = DB::table('company_bank_accounts')->where('id', $companyBankAccountId)->first(['bank_name', 'account_no']);
            if (!$bank) {
                return $this->account('bank_unspecified');
            }
            $parent = $this->account('bank_unspecified');
            $n = 1;
            while (DB::table('gl_accounts')->where('code', sprintf('1020-%02d', $n))->exists()) {
                $n++;
            }
            $id = DB::table('gl_accounts')->insertGetId([
                'code' => sprintf('1020-%02d', $n),
                'name' => trim('Bank - ' . ($bank->bank_name ?: 'Bank') . ' ' . ($bank->account_no ?: '')),
                'type' => 'asset',
                'subtype' => 'bank',
                'company_bank_account_id' => $companyBankAccountId,
                'parent_id' => $parent,
                'is_active' => true,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }

        return $this->accountIds[$key] = (int) $id;
    }

    // ------------------------------------------------------------------ periods

    public function isClosed(string $date): bool
    {
        return DB::table('gl_periods')->where('period', substr($date, 0, 7))->whereNotNull('closed_at')->exists();
    }

    /** The date to post on: the document's date, or today when its month is closed. */
    private function postingDate(string $date): array
    {
        if (!$this->isClosed($date)) {
            return [$date, false];
        }
        $today = now()->toDateString();
        if ($this->isClosed($today)) {
            throw new RuntimeException('The current month is closed. Open it before posting.');
        }

        return [$today, true];
    }

    // ------------------------------------------------------------------ posting

    /**
     * Posts a journal. $draft: date, description, lines[] of [account (key|id), debit, credit, memo?, party?],
     * plus optional source_type, source_id, source_ref. Returns the journal id, or null when every line is 0.
     */
    public function post(array $draft, string $kind = 'manual', ?int $userId = null): ?int
    {
        $lines = $this->normalise($draft['lines'] ?? []);
        if (!$lines) {
            return null;
        }
        $debit = round(array_sum(array_column($lines, 'debit')), 2);
        $credit = round(array_sum(array_column($lines, 'credit')), 2);
        if (abs($debit - $credit) > 0.004) {
            throw new RuntimeException('The journal does not balance: debits ' . number_format($debit, 2) . ', credits ' . number_format($credit, 2) . '.');
        }
        $date = Carbon::parse($draft['date'])->toDateString();
        if ($this->isClosed($date)) {
            throw new RuntimeException('The month ' . substr($date, 0, 7) . ' is closed. Post the entry in an open month.');
        }

        return DB::transaction(function () use ($draft, $kind, $userId, $lines, $debit, $date) {
            // Numbers run without gaps (JV000001, JV000002, ...), whatever the table's ids are.
            $last = DB::table('gl_journals')->lockForUpdate()->orderByDesc('id')->value('journal_no');
            $next = $last ? (int) substr($last, 2) + 1 : 1;
            $journalId = DB::table('gl_journals')->insertGetId([
                'journal_no' => 'JV' . str_pad((string) $next, 6, '0', STR_PAD_LEFT),
                'date' => $date,
                'kind' => $kind,
                'source_type' => $draft['source_type'] ?? null,
                'source_id' => $draft['source_id'] ?? null,
                'source_ref' => isset($draft['source_ref']) ? mb_substr((string) $draft['source_ref'], 0, 80) : null,
                'description' => mb_substr((string) ($draft['description'] ?? 'Journal'), 0, 255),
                'total' => $debit,
                'reverses_journal_id' => $draft['reverses_journal_id'] ?? null,
                'created_by' => $userId,
                'created_at' => now(),
            ]);
            DB::table('gl_journal_lines')->insert(array_map(fn ($l) => $l + ['gl_journal_id' => $journalId], $lines));

            return $journalId;
        });
    }

    /** Posts the mirror image of a journal and links the two. */
    public function reverse(int $journalId, ?string $date = null, ?string $reason = null, ?int $userId = null): int
    {
        $j = DB::table('gl_journals')->where('id', $journalId)->first();
        if (!$j) {
            throw new RuntimeException('Journal not found.');
        }
        if ($j->reversed_by_journal_id) {
            throw new RuntimeException("{$j->journal_no} is already reversed.");
        }
        if ($j->kind === 'reversal') {
            throw new RuntimeException('A reversal cannot be reversed. Post a new journal instead.');
        }
        [$on] = $this->postingDate($date ?? $j->date);
        $lines = DB::table('gl_journal_lines')->where('gl_journal_id', $journalId)->get();

        return DB::transaction(function () use ($j, $on, $reason, $userId, $lines) {
            $id = $this->post([
                'date' => $on,
                'description' => "Reversal of {$j->journal_no}" . ($reason ? " - {$reason}" : '') . " ({$j->description})",
                'source_type' => $j->source_type,
                'source_id' => $j->source_id,
                'source_ref' => $j->source_ref,
                'reverses_journal_id' => $j->id,
                'lines' => $lines->map(fn ($l) => [
                    'account' => (int) $l->gl_account_id,
                    'debit' => (float) $l->credit,
                    'credit' => (float) $l->debit,
                    'memo' => $l->memo,
                    'party' => $l->party_type ? [$l->party_type, (int) $l->party_id] : null,
                ])->all(),
            ], 'reversal', $userId);
            DB::table('gl_journals')->where('id', $j->id)->update(['reversed_by_journal_id' => $id]);

            return $id;
        });
    }

    private function normalise(array $lines): array
    {
        $out = [];
        foreach ($lines as $l) {
            $debit = round((float) ($l['debit'] ?? 0), 2);
            $credit = round((float) ($l['credit'] ?? 0), 2);
            // A negative amount belongs on the other side.
            if ($debit < 0) {
                [$debit, $credit] = [0.0, $credit - $debit];
            }
            if ($credit < 0) {
                [$debit, $credit] = [$debit - $credit, 0.0];
            }
            if ($debit < 0.005 && $credit < 0.005) {
                continue;
            }
            $account = $l['account'];
            $party = $l['party'] ?? null;
            $out[] = [
                'gl_account_id' => match (true) {
                    is_int($account) => $account,
                    str_starts_with((string) $account, 'bank:') => $this->bankAccount((int) substr((string) $account, 5)),
                    default => $this->account((string) $account),
                },
                'debit' => $debit,
                'credit' => $credit,
                'memo' => isset($l['memo']) ? mb_substr((string) $l['memo'], 0, 255) : null,
                'party_type' => $party[0] ?? null,
                'party_id' => isset($party[1]) && $party[1] ? (int) $party[1] : null,
            ];
        }

        return $out;
    }

    // ------------------------------------------------------------------ sync from documents

    /** Makes the ledger agree with one document. Returns unchanged | posted | corrected | removed. */
    public function sync(string $type, int $id): string
    {
        $draft = $this->rules->build($type, $id);
        if ($draft) {
            $draft['lines'] = $this->normalise($draft['lines']);
        }
        $active = DB::table('gl_journals')->where('source_type', $type)->where('source_id', $id)
            ->where('kind', 'auto')->whereNull('reversed_by_journal_id')->orderBy('id')->get(['id', 'date']);

        $want = $draft ? $this->signature($draft['lines']) : [];
        $have = $active->isEmpty() ? [] : $this->signature(
            DB::table('gl_journal_lines')->whereIn('gl_journal_id', $active->pluck('id'))->get()->map(fn ($l) => (array) $l)->all()
        );
        if ($want == $have) {
            return 'unchanged';
        }

        return DB::transaction(function () use ($active, $draft, $type, $id) {
            foreach ($active as $j) {
                $this->reverse((int) $j->id, null, 'document changed');
            }
            if (!$draft || !$draft['lines']) {
                return 'removed';
            }
            [$on, $late] = $this->postingDate($draft['date']);
            $this->post([
                'date' => $on,
                'description' => $draft['description'] . ($late ? ' (dated ' . $draft['date'] . '; that month is closed)' : ''),
                'source_type' => $type,
                'source_id' => $id,
                'source_ref' => $draft['source_ref'] ?? null,
                'lines' => array_map(fn ($l) => [
                    'account' => (int) $l['gl_account_id'],
                    'debit' => $l['debit'],
                    'credit' => $l['credit'],
                    'memo' => $l['memo'],
                    'party' => $l['party_type'] ? [$l['party_type'], $l['party_id']] : null,
                ], $draft['lines']),
            ], 'auto');

            return $active->isEmpty() ? 'posted' : 'corrected';
        });
    }

    /** Net amount per account and party, so two sets of lines can be compared. */
    private function signature(array $lines): array
    {
        $sig = [];
        foreach ($lines as $l) {
            $k = $l['gl_account_id'] . '|' . ($l['party_type'] ?? '') . '|' . ($l['party_id'] ?? '');
            $sig[$k] = round(($sig[$k] ?? 0) + (float) $l['debit'] - (float) $l['credit'], 2);
        }
        $sig = array_filter($sig, fn ($v) => abs($v) > 0.004);
        ksort($sig);

        return $sig;
    }

    /**
     * Brings the ledger up to date with every document changed since the last run, and reverses journals
     * whose document was deleted. Safe to run at any time and from several places.
     */
    public function syncPending(): array
    {
        $report = ['posted' => 0, 'corrected' => 0, 'removed' => 0, 'errors' => []];
        // MySQL locks are server-wide, so the name includes the database: each company's sync locks only itself.
        $lockName = 'gl_sync:' . DB::getDatabaseName();
        $lock = DB::getDriverName() === 'mysql' ? (int) (DB::selectOne('SELECT GET_LOCK(?, 0) AS l', [$lockName])->l ?? 0) : 1;
        if (!$lock) {
            return $report + ['skipped' => 'another sync is running'];
        }
        try {
            foreach ($this->rules->sources() as $type => $src) {
                $state = DB::table('gl_sync_state')->where('source_type', $type)->first();
                $maxId = (int) DB::table($src['table'])->max('id');
                $lastId = (int) ($state->last_id ?? 0);
                $q = DB::table($src['table']);
                if ($src['changed'] === 'updated_at') {
                    // Changed since the last run (overlapping by a minute: re-checking a document is harmless,
                    // missing one is not), or new since the last run (some rows are inserted without updated_at).
                    if ($state?->last_seen_at) {
                        $since = Carbon::parse($state->last_seen_at)->subMinute();
                        $q->where(fn ($w) => $w->where('updated_at', '>=', $since)->orWhere('id', '>', $lastId));
                    }
                    $rows = $q->orderBy('id')->limit(20000)->get(['id', 'updated_at']);
                } else {
                    $rows = $q->where('id', '>', $lastId)->orderBy('id')->limit(20000)->get(['id']);
                }

                foreach ($rows as $r) {
                    try {
                        $result = $this->sync($type, (int) $r->id);
                        if (isset($report[$result])) {
                            $report[$result]++;
                        }
                    } catch (\Throwable $e) {
                        $report['errors'][] = ['source' => $type, 'id' => (int) $r->id, 'message' => $e->getMessage()];
                        Log::warning('Ledger sync failed', ['source' => $type, 'id' => $r->id, 'error' => $e->getMessage()]);
                    }
                }

                // Documents that were deleted: reverse what was posted for them.
                $orphans = DB::table('gl_journals as j')
                    ->where('j.source_type', $type)->where('j.kind', 'auto')->whereNull('j.reversed_by_journal_id')
                    ->whereNotExists(fn ($s) => $s->from($src['table'])->whereColumn($src['table'] . '.id', 'j.source_id'))
                    ->pluck('j.source_id')->unique();
                foreach ($orphans as $orphanId) {
                    try {
                        $this->sync($type, (int) $orphanId) === 'removed' && $report['removed']++;
                    } catch (\Throwable $e) {
                        $report['errors'][] = ['source' => $type, 'id' => (int) $orphanId, 'message' => $e->getMessage()];
                    }
                }

                $seen = $src['changed'] === 'updated_at' ? $rows->max('updated_at') : null;
                DB::table('gl_sync_state')->updateOrInsert(['source_type' => $type], [
                    'last_seen_at' => $seen && (!$state?->last_seen_at || $seen > $state->last_seen_at) ? $seen : $state?->last_seen_at,
                    'last_id' => max($lastId, $rows->count() < 20000 ? $maxId : (int) $rows->max('id')),
                    'synced_at' => now(),
                ]);
            }
        } finally {
            if (DB::getDriverName() === 'mysql') {
                DB::select('SELECT RELEASE_LOCK(?)', [$lockName]);
            }
        }

        return $report;
    }
}
