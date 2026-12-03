<?php

namespace App\Http\Controllers\Api\Accounts;

use App\Http\Controllers\Controller;
use App\Services\Ledger\Ledger;
use App\Services\Ledger\LedgerReports;
use App\Services\Ledger\PostingRules;
use App\Support\Audit;
use App\Support\UserAccess;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/**
 * General ledger: chart of accounts, journals, trial balance and month closing.
 * Reading needs a manager or accounts role; posting needs accounts (see EnforceAccessPolicy); closing
 * and reopening months needs an administrator.
 */
class LedgerController extends Controller
{
    public function __construct(private Ledger $ledger, private LedgerReports $reports)
    {
    }

    private function denied(Request $request): ?JsonResponse
    {
        return UserAccess::isManager($request->user())
            ? null
            : response()->json(['message' => 'The general ledger is available to managers, accounts and directors.'], 403);
    }

    private function fresh(): array
    {
        return $this->ledger->syncPending();
    }

    public function trialBalance(Request $request): JsonResponse
    {
        if ($r = $this->denied($request)) {
            return $r;
        }
        $data = $request->validate(['from' => 'required|date', 'to' => 'required|date|after_or_equal:from']);
        $sync = $this->fresh();

        return response()->json(['data' => $this->reports->trialBalance($data['from'], $data['to']) + ['sync_errors' => $sync['errors']]]);
    }

    public function vatReturn(Request $request, \App\Services\Accounting\VatReturn $vat): JsonResponse
    {
        if ($r = $this->denied($request)) {
            return $r;
        }
        $data = $request->validate(['from' => 'required|date', 'to' => 'required|date|after_or_equal:from']);
        $this->fresh();

        return response()->json(['data' => $vat->build($data['from'], $data['to'])]);
    }

    public function accounts(Request $request): JsonResponse
    {
        if ($r = $this->denied($request)) {
            return $r;
        }
        $this->fresh();
        $balances = DB::table('gl_journal_lines')->groupBy('gl_account_id')->selectRaw('gl_account_id, SUM(debit - credit) b, COUNT(*) n')->get()->keyBy('gl_account_id');

        return response()->json(['data' => DB::table('gl_accounts')->orderBy('code')->get()->map(fn ($a) => [
            'id' => (int) $a->id, 'code' => $a->code, 'name' => $a->name, 'type' => $a->type, 'subtype' => $a->subtype,
            'system' => (bool) ($a->system_key || $a->company_bank_account_id), 'parent_id' => $a->parent_id, 'is_active' => (bool) $a->is_active,
            'description' => $a->description, 'balance' => round((float) ($balances[$a->id]->b ?? 0), 2), 'lines' => (int) ($balances[$a->id]->n ?? 0),
        ])]);
    }

    public function storeAccount(Request $request): JsonResponse
    {
        if ($r = $this->denied($request)) {
            return $r;
        }
        $data = $request->validate([
            'code' => 'required|string|max:12|regex:/^[0-9A-Za-z-]+$/|unique:gl_accounts,code',
            'name' => 'required|string|max:150',
            'type' => ['required', Rule::in(['asset', 'liability', 'equity', 'income', 'expense'])],
            'subtype' => 'nullable|string|max:40',
            'parent_id' => 'nullable|exists:gl_accounts,id',
            'description' => 'nullable|string|max:255',
        ]);
        $id = DB::table('gl_accounts')->insertGetId($data + ['is_active' => true, 'created_at' => now(), 'updated_at' => now()]);
        Audit::record('ledger_account_added', 'App\\Models\\GlAccount', "Ledger account {$data['code']} {$data['name']} added", null, $data);

        return response()->json(['data' => ['id' => $id], 'message' => 'Account added.'], 201);
    }

    public function updateAccount(Request $request, int $id): JsonResponse
    {
        if ($r = $this->denied($request)) {
            return $r;
        }
        $a = DB::table('gl_accounts')->where('id', $id)->first();
        abort_if(!$a, 404);
        $data = $request->validate([
            'name' => 'sometimes|string|max:150',
            'description' => 'nullable|string|max:255',
            'is_active' => 'sometimes|boolean',
        ]);
        if (array_key_exists('is_active', $data) && !$data['is_active'] && ($a->system_key || $a->company_bank_account_id)) {
            return response()->json(['message' => 'This account is used by automatic postings and cannot be switched off.'], 422);
        }
        DB::table('gl_accounts')->where('id', $id)->update($data + ['updated_at' => now()]);
        Audit::record('ledger_account_changed', 'App\\Models\\GlAccount', "Ledger account {$a->code} changed", (array) $a, $data);

        return response()->json(['message' => 'Account saved.']);
    }

    public function accountLines(Request $request, int $id): JsonResponse
    {
        if ($r = $this->denied($request)) {
            return $r;
        }
        $data = $request->validate(['from' => 'required|date', 'to' => 'required|date|after_or_equal:from']);
        $this->fresh();
        $out = $this->reports->accountLedger($id, $data['from'], $data['to']);

        return $out ? response()->json(['data' => $out]) : response()->json(['message' => 'Account not found.'], 404);
    }

    public function journals(Request $request): JsonResponse
    {
        if ($r = $this->denied($request)) {
            return $r;
        }
        $f = $request->validate([
            'from' => 'nullable|date', 'to' => 'nullable|date', 'kind' => 'nullable|in:auto,manual,reversal,opening',
            'source' => 'nullable|string|max:40', 'search' => 'nullable|string|max:80', 'limit' => 'nullable|integer|min:1|max:1000',
        ]);
        $this->fresh();

        return response()->json(['data' => $this->reports->journals($f) + ['sources' => collect(array_keys(app(PostingRules::class)->sources()))->map(fn ($k) => ['key' => $k, 'label' => PostingRules::label($k)])->values()]]);
    }

    public function journal(Request $request, int $id): JsonResponse
    {
        if ($r = $this->denied($request)) {
            return $r;
        }
        $j = $this->reports->journal($id);

        return $j ? response()->json(['data' => $j]) : response()->json(['message' => 'Journal not found.'], 404);
    }

    public function storeJournal(Request $request): JsonResponse
    {
        if ($r = $this->denied($request)) {
            return $r;
        }
        $data = $request->validate([
            'date' => 'required|date',
            'kind' => 'nullable|in:manual,opening',
            'description' => 'required|string|min:5|max:255',
            'reference' => 'nullable|string|max:80',
            'lines' => 'required|array|min:2|max:100',
            'lines.*.account_id' => 'required|integer|exists:gl_accounts,id',
            'lines.*.debit' => 'nullable|numeric|min:0',
            'lines.*.credit' => 'nullable|numeric|min:0',
            'lines.*.memo' => 'nullable|string|max:255',
        ]);
        $inactive = DB::table('gl_accounts')->whereIn('id', array_column($data['lines'], 'account_id'))->where('is_active', false)->pluck('code');
        if ($inactive->isNotEmpty()) {
            return response()->json(['message' => 'These accounts are switched off: ' . $inactive->implode(', ') . '.'], 422);
        }
        foreach ($data['lines'] as $i => $l) {
            if ((float) ($l['debit'] ?? 0) > 0 && (float) ($l['credit'] ?? 0) > 0) {
                return response()->json(['message' => 'Line ' . ($i + 1) . ' has both a debit and a credit. Use one side per line.', 'errors' => ["lines.{$i}" => ['One side only.']]], 422);
            }
        }

        try {
            $id = $this->ledger->post([
                'date' => $data['date'],
                'description' => $data['description'],
                'source_ref' => $data['reference'] ?? null,
                'lines' => array_map(fn ($l) => ['account' => (int) $l['account_id'], 'debit' => (float) ($l['debit'] ?? 0), 'credit' => (float) ($l['credit'] ?? 0), 'memo' => $l['memo'] ?? null], $data['lines']),
            ], $data['kind'] ?? 'manual', $request->user()?->id);
        } catch (\RuntimeException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }
        if (!$id) {
            return response()->json(['message' => 'Enter at least one amount.'], 422);
        }
        $j = $this->reports->journal($id);
        Audit::record('journal_posted', 'App\\Models\\GlJournal', "Manual journal {$j['journal_no']} posted: {$data['description']} (" . number_format($j['total'], 2) . ')', null, ['journal_id' => $id, 'lines' => $j['lines']]);

        return response()->json(['data' => $j, 'message' => "{$j['journal_no']} posted."], 201);
    }

    public function reverseJournal(Request $request, int $id): JsonResponse
    {
        if ($r = $this->denied($request)) {
            return $r;
        }
        $data = $request->validate(['reason' => 'required|string|min:5|max:200', 'date' => 'nullable|date']);
        $j = DB::table('gl_journals')->where('id', $id)->first();
        abort_if(!$j, 404);
        if (!in_array($j->kind, ['manual', 'opening'], true)) {
            return response()->json(['message' => 'Automatic journals follow their document. Change or cancel the document instead, and the ledger corrects itself.'], 422);
        }
        try {
            $rid = $this->ledger->reverse($id, $data['date'] ?? now()->toDateString(), $data['reason'], $request->user()?->id);
        } catch (\RuntimeException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }
        Audit::record('journal_reversed', 'App\\Models\\GlJournal', "Journal {$j->journal_no} reversed", (array) $j, ['reversal_id' => $rid], $data['reason']);

        return response()->json(['data' => $this->reports->journal($rid), 'message' => "{$j->journal_no} reversed."]);
    }

    public function sync(Request $request): JsonResponse
    {
        if ($r = $this->denied($request)) {
            return $r;
        }

        return response()->json(['data' => $this->fresh()]);
    }

    public function periods(Request $request): JsonResponse
    {
        if ($r = $this->denied($request)) {
            return $r;
        }

        return response()->json(['data' => DB::table('gl_periods as p')->leftJoin('users as u', 'u.id', '=', 'p.closed_by')
            ->orderByDesc('p.period')->get(['p.period', 'p.closed_at', 'u.name as closed_by', 'p.notes'])]);
    }

    public function setPeriod(Request $request): JsonResponse
    {
        if (!UserAccess::isAdmin($request->user())) {
            return response()->json(['message' => 'Only an administrator can close or reopen a month.'], 403);
        }
        $data = $request->validate(['period' => 'required|date_format:Y-m', 'closed' => 'required|boolean', 'notes' => 'nullable|string|max:255']);
        if ($data['closed']) {
            $this->fresh(); // post everything up to now before the month is locked
        }
        DB::table('gl_periods')->updateOrInsert(['period' => $data['period']], [
            'closed_at' => $data['closed'] ? now() : null,
            'closed_by' => $data['closed'] ? $request->user()?->id : null,
            'notes' => $data['notes'] ?? null,
            'updated_at' => now(),
            'created_at' => now(),
        ]);
        Audit::record($data['closed'] ? 'period_closed' : 'period_reopened', 'App\\Models\\GlPeriod', ($data['closed'] ? 'Closed ' : 'Reopened ') . $data['period'], null, $data, $data['notes'] ?? null);

        return response()->json(['message' => $data['period'] . ($data['closed'] ? ' is closed. Changes to its documents will now post in the current month.' : ' is open again.')]);
    }
}
