<?php

namespace App\Http\Controllers;

use App\Models\Asset;
use App\Models\AssetEvent;
use App\Models\Liability;
use App\Models\LiabilityPayment;
use App\Models\User;
use App\Models\ValuationAdjustment;
use App\Models\ValuationAuditLog;
use App\Models\ValuationSnapshot;
use App\Services\ValuationService;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class ValuationController extends Controller
{
    public const PERMISSIONS = [
        'view' => 'valuation.view',
        'details' => 'valuation.view_details',
        'snapshot' => 'valuation.create_snapshot',
        'adjust' => 'valuation.adjust',
        'approve' => 'valuation.approve',
        'export' => 'valuation.export',
    ];

    public function __construct(private ValuationService $service)
    {
    }

    // ---------------------------------------------------------------------
    // Valuation
    // ---------------------------------------------------------------------

    public function show(Request $request): JsonResponse
    {
        $this->authorizeTo($request, 'view');
        $validated = $request->validate([
            'as_of' => 'nullable|date',
            'company_id' => 'nullable|integer|exists:companies,id',
        ]);
        $companyId = $this->scopeCompany($request, $validated['company_id'] ?? null);
        $asOf = Carbon::parse($validated['as_of'] ?? now()->toDateString());

        $valuation = $this->service->value($asOf, $companyId);

        return response()->json([
            'data' => $this->canSeeDetails($request) ? $valuation : $this->withoutDetails($valuation),
            'permissions' => $this->permissionFlags($request),
            'scope' => $this->scopeInfo($request),
        ]);
    }

    /** Real data for the dashboard charts. */
    public function charts(Request $request): JsonResponse
    {
        $this->authorizeTo($request, 'view');
        $validated = $request->validate([
            'from' => 'required|date',
            'to' => 'required|date|after_or_equal:from',
            'company_id' => 'nullable|integer|exists:companies,id',
        ]);
        $companyId = $this->scopeCompany($request, $validated['company_id'] ?? null);
        $from = Carbon::parse($validated['from'])->startOfMonth();
        $to = Carbon::parse($validated['to'])->endOfMonth();

        $months = [];
        for ($m = $from->copy(); $m->lte($to); $m->addMonth()) {
            $months[$m->format('Y-m')] = [
                'month' => $m->format('Y-m'),
                'assets_added' => 0.0,
                'assets_disposed' => 0.0,
                'liabilities_added' => 0.0,
                'liabilities_repaid' => 0.0,
                'depreciation' => 0.0,
            ];
        }
        $bump = function (string $date, string $key, float $amount) use (&$months) {
            $k = substr($date, 0, 7);
            if (isset($months[$k])) {
                $months[$k][$key] = round($months[$k][$key] + $amount, 2);
            }
        };

        $assetScope = fn ($q) => $q->when($companyId, fn ($q) => $q->where('company_id', $companyId));
        Asset::query()->tap($assetScope)->whereBetween('purchase_date', [$from, $to])->get(['purchase_date', 'purchase_cost'])
            ->each(fn ($a) => $bump($a->purchase_date->toDateString(), 'assets_added', (float) $a->purchase_cost));

        AssetEvent::query()->whereHas('asset', $assetScope)->whereIn('event_type', ['disposal', 'depreciation'])
            ->whereBetween('event_date', [$from, $to])->get(['event_type', 'event_date', 'amount', 'book_value_before'])
            ->each(fn ($e) => $e->event_type === 'disposal'
                ? $bump($e->event_date->toDateString(), 'assets_disposed', (float) $e->book_value_before)
                : $bump($e->event_date->toDateString(), 'depreciation', (float) $e->amount));

        $liabScope = fn ($q) => $q->when($companyId, fn ($q) => $q->where('company_id', $companyId));
        Liability::query()->tap($liabScope)->whereBetween('start_date', [$from, $to])->get(['start_date', 'original_amount'])
            ->each(fn ($l) => $bump($l->start_date->toDateString(), 'liabilities_added', (float) $l->original_amount));
        LiabilityPayment::query()->whereHas('liability', $liabScope)->whereBetween('payment_date', [$from, $to])->get(['payment_date', 'principal_portion'])
            ->each(fn ($p) => $bump($p->payment_date->toDateString(), 'liabilities_repaid', (float) $p->principal_portion));

        // Purchase value vs current book value, by category (assets still held).
        $byCategory = Asset::query()->tap($assetScope)->whereNotIn('status', Asset::CLOSED_STATUSES)->get()
            ->groupBy(fn ($a) => Asset::LEGACY_CATEGORY_MAP[$a->category] ?? $a->category)
            ->map(fn ($rows, $category) => [
                'category' => $category,
                'count' => $rows->count(),
                'cost' => round($rows->sum(fn ($a) => (float) $a->purchase_cost), 2),
                'book_value' => round($rows->sum(fn ($a) => (float) $a->book_value), 2),
                'depreciation' => round($rows->sum(fn ($a) => (float) $a->accumulated_depreciation), 2),
                'impairment' => round($rows->sum(fn ($a) => (float) $a->accumulated_impairment), 2),
            ])->sortByDesc('cost')->values();

        // NAV history comes from saved snapshots, never recomputed.
        $history = ValuationSnapshot::query()
            ->where(fn ($q) => $companyId ? $q->where('company_id', $companyId) : $q->whereNull('company_id'))
            ->orderBy('valuation_date')->orderBy('id')
            ->get(['id', 'reference', 'valuation_date', 'total_assets', 'total_liabilities', 'net_asset_value', 'adjusted_net_asset_value', 'is_complete']);

        return response()->json(['data' => [
            'months' => array_values($months),
            'asset_categories' => $byCategory,
            'nav_history' => $history,
        ]]);
    }

    // ---------------------------------------------------------------------
    // Market-value adjustments
    // ---------------------------------------------------------------------

    public function adjustments(Request $request): JsonResponse
    {
        $this->authorizeTo($request, 'view');
        $companyId = $this->scopeCompany($request, $request->integer('company_id') ?: null);

        $rows = ValuationAdjustment::query()
            ->with(['company:id,name', 'creator:id,name', 'reviewer:id,name'])
            ->when($companyId, fn ($q) => $q->where('company_id', $companyId))
            ->when($request->filled('status'), fn ($q) => $q->where('status', $request->string('status')))
            ->orderByDesc('id')
            ->get();

        return response()->json([
            'data' => $rows,
            'lines' => collect(ValuationService::LINES)->map(fn ($v, $k) => ['key' => $k, 'group' => $v[0], 'label' => $v[1]])->values(),
            'permissions' => $this->permissionFlags($request),
        ]);
    }

    public function storeAdjustment(Request $request): JsonResponse
    {
        $this->authorizeTo($request, 'adjust');
        $validated = $request->validate([
            'company_id' => 'nullable|integer|exists:companies,id',
            'line_key' => ['required', Rule::in(array_keys(ValuationService::LINES))],
            'description' => 'required|string|max:255',
            'effective_date' => 'required|date',
            'book_amount' => 'required|numeric|min:0',
            'adjusted_amount' => 'required|numeric|min:0',
            'basis' => 'required|string|max:120',
            'evidence_reference' => 'required|string|max:120',
            'notes' => 'nullable|string|max:2000',
        ]);
        $companyId = $this->scopeCompany($request, $validated['company_id'] ?? null);
        $side = str_contains(ValuationService::LINES[$validated['line_key']][0], 'asset') ? 'asset' : 'liability';

        $adjustment = DB::transaction(function () use ($validated, $companyId, $side, $request) {
            $adjustment = ValuationAdjustment::create([
                ...$validated,
                'company_id' => $companyId,
                'side' => $side,
                'reference' => $this->nextReference('ADJ', ValuationAdjustment::class),
                'status' => 'pending',
                'created_by' => $request->user()->id,
            ]);
            $this->audit($request, 'adjustment_created', $adjustment, $adjustment->only(['line_key', 'book_amount', 'adjusted_amount', 'basis', 'evidence_reference']));

            return $adjustment;
        });

        return response()->json(['data' => $adjustment->load(['company:id,name', 'creator:id,name'])], 201);
    }

    public function reviewAdjustment(Request $request, ValuationAdjustment $adjustment): JsonResponse
    {
        $this->authorizeTo($request, 'approve');
        $this->ensureInScope($request, $adjustment->company_id);
        $validated = $request->validate([
            'decision' => ['required', Rule::in(['approved', 'rejected'])],
            'review_note' => 'nullable|required_if:decision,rejected|string|max:1000',
        ]);

        if ($adjustment->status !== 'pending') {
            return response()->json(['message' => 'Only pending adjustments can be reviewed.'], 422);
        }
        // Separation of duties: nobody approves their own adjustment, except a Super Admin (recorded in the audit log).
        if ($adjustment->created_by === $request->user()->id && !$this->isSuperAdmin($request->user())) {
            return response()->json(['message' => 'You cannot review an adjustment you entered. Ask another approver.'], 422);
        }

        DB::transaction(function () use ($adjustment, $validated, $request) {
            $adjustment->update([
                'status' => $validated['decision'],
                'reviewed_by' => $request->user()->id,
                'reviewed_at' => now(),
                'review_note' => $validated['review_note'] ?? null,
            ]);
            $this->audit($request, 'adjustment_' . $validated['decision'], $adjustment, [
                'review_note' => $validated['review_note'] ?? null,
                'self_approved' => $adjustment->created_by === $request->user()->id,
            ]);
        });

        return response()->json(['data' => $adjustment->fresh(['company:id,name', 'creator:id,name', 'reviewer:id,name'])]);
    }

    public function withdrawAdjustment(Request $request, ValuationAdjustment $adjustment): JsonResponse
    {
        $this->authorizeTo($request, 'adjust');
        $this->ensureInScope($request, $adjustment->company_id);
        if ($adjustment->status !== 'pending' || $adjustment->created_by !== $request->user()->id) {
            return response()->json(['message' => 'Only your own pending adjustments can be withdrawn.'], 422);
        }
        $adjustment->update(['status' => 'withdrawn']);
        $this->audit($request, 'adjustment_withdrawn', $adjustment);

        return response()->json(['data' => $adjustment->fresh()]);
    }

    // ---------------------------------------------------------------------
    // Snapshots
    // ---------------------------------------------------------------------

    public function snapshots(Request $request): JsonResponse
    {
        $this->authorizeTo($request, 'view');
        $companyId = $this->scopeCompany($request, $request->integer('company_id') ?: null);

        $rows = ValuationSnapshot::query()
            ->with(['company:id,name', 'creator:id,name'])
            ->when($companyId, fn ($q) => $q->where('company_id', $companyId))
            ->orderByDesc('valuation_date')->orderByDesc('id')
            ->get()
            ->map(fn ($s) => collect($s->toArray())->except('breakdown')->all());

        return response()->json(['data' => $rows, 'permissions' => $this->permissionFlags($request)]);
    }

    public function showSnapshot(Request $request, ValuationSnapshot $snapshot): JsonResponse
    {
        $this->authorizeTo($request, 'view');
        $this->ensureInScope($request, $snapshot->company_id);
        $data = $snapshot->load(['company:id,name', 'creator:id,name'])->toArray();
        if (!$this->canSeeDetails($request)) {
            $data['breakdown'] = $this->withoutDetails($data['breakdown']);
        }

        return response()->json(['data' => $data]);
    }

    public function storeSnapshot(Request $request): JsonResponse
    {
        $this->authorizeTo($request, 'snapshot');
        $validated = $request->validate([
            'as_of' => 'required|date|before_or_equal:today',
            'company_id' => 'nullable|integer|exists:companies,id',
            'method' => ['required', Rule::in(['book_value', 'adjusted_nav'])],
            'notes' => 'nullable|string|max:2000',
        ]);
        $companyId = $this->scopeCompany($request, $validated['company_id'] ?? null);
        $v = $this->service->value(Carbon::parse($validated['as_of']), $companyId);

        $snapshot = DB::transaction(function () use ($v, $validated, $companyId, $request) {
            $snapshot = ValuationSnapshot::create([
                'reference' => $this->nextReference('VAL', ValuationSnapshot::class),
                'company_id' => $companyId,
                'valuation_date' => $v['as_of'],
                'method' => $validated['method'],
                'current_assets' => $v['totals']['current_assets'],
                'non_current_assets' => $v['totals']['non_current_assets'],
                'current_liabilities' => $v['totals']['current_liabilities'],
                'non_current_liabilities' => $v['totals']['non_current_liabilities'],
                'total_assets' => $v['totals']['total_assets'],
                'total_liabilities' => $v['totals']['total_liabilities'],
                'net_asset_value' => $v['totals']['net_asset_value'],
                'adjustments_total' => $v['adjusted']['adjustments_total'],
                'adjusted_net_asset_value' => $v['adjusted']['net_asset_value'],
                'is_complete' => $v['is_complete'],
                'breakdown' => $v,
                'notes' => $validated['notes'] ?? null,
                'created_by' => $request->user()->id,
            ]);
            $this->audit($request, 'snapshot_created', $snapshot, ['valuation_date' => $v['as_of'], 'method' => $validated['method'], 'nav' => $v['totals']['net_asset_value']]);

            return $snapshot;
        });

        return response()->json(['data' => collect($snapshot->load(['company:id,name', 'creator:id,name'])->toArray())->except('breakdown')], 201);
    }

    public function compareSnapshots(Request $request): JsonResponse
    {
        $this->authorizeTo($request, 'view');
        $validated = $request->validate([
            'a' => 'required|integer|exists:valuation_snapshots,id',
            'b' => 'required|integer|exists:valuation_snapshots,id|different:a',
        ]);
        $a = ValuationSnapshot::with('company:id,name')->findOrFail($validated['a']);
        $b = ValuationSnapshot::with('company:id,name')->findOrFail($validated['b']);
        $this->ensureInScope($request, $a->company_id);
        $this->ensureInScope($request, $b->company_id);

        $fields = ['current_assets', 'non_current_assets', 'total_assets', 'current_liabilities', 'non_current_liabilities', 'total_liabilities', 'net_asset_value', 'adjustments_total', 'adjusted_net_asset_value'];
        $totals = collect($fields)->map(fn ($f) => [
            'key' => $f,
            'a' => (float) $a->{$f},
            'b' => (float) $b->{$f},
            'change' => round((float) $b->{$f} - (float) $a->{$f}, 2),
        ]);

        $linesA = collect($a->breakdown['lines'] ?? [])->keyBy('key');
        $linesB = collect($b->breakdown['lines'] ?? [])->keyBy('key');
        $lines = $this->canSeeDetails($request)
            ? collect(ValuationService::LINES)->map(fn ($def, $key) => [
                'key' => $key,
                'group' => $def[0],
                'label' => $def[1],
                'a' => $linesA[$key]['amount'] ?? null,
                'b' => $linesB[$key]['amount'] ?? null,
                'change' => isset($linesA[$key]['amount'], $linesB[$key]['amount']) ? round($linesB[$key]['amount'] - $linesA[$key]['amount'], 2) : null,
            ])->values()
            : [];

        $strip = fn ($s) => collect($s->toArray())->except('breakdown')->all();

        return response()->json(['data' => [
            'a' => $strip($a),
            'b' => $strip($b),
            'totals' => $totals,
            'lines' => $lines,
            'ratios' => ['a' => $a->breakdown['ratios'] ?? null, 'b' => $b->breakdown['ratios'] ?? null],
        ]]);
    }

    // ---------------------------------------------------------------------
    // Reports & audit
    // ---------------------------------------------------------------------

    /** Everything a printable report needs; logged because it leaves the system. */
    public function report(Request $request): JsonResponse
    {
        $this->authorizeTo($request, 'export');
        $validated = $request->validate([
            'type' => ['required', Rule::in(['company_valuation', 'asset_valuation', 'liability_summary', 'nav', 'depreciation', 'balance_sheet'])],
            'as_of' => 'nullable|date',
            'company_id' => 'nullable|integer|exists:companies,id',
            'format' => ['nullable', Rule::in(['pdf', 'excel', 'print'])],
        ]);
        $companyId = $this->scopeCompany($request, $validated['company_id'] ?? null);
        $asOf = Carbon::parse($validated['as_of'] ?? now()->toDateString());
        $valuation = $this->service->value($asOf, $companyId);

        $extra = [];
        if (in_array($validated['type'], ['asset_valuation', 'depreciation'], true)) {
            $extra['assets'] = Asset::query()
                ->with('company:id,name')
                ->when($companyId, fn ($q) => $q->where('company_id', $companyId))
                ->whereDate('purchase_date', '<=', $asOf)
                ->where(fn ($q) => $q->whereNull('disposed_at')->orWhereDate('disposed_at', '>', $asOf))
                ->orderBy('category')->orderBy('asset_code')
                ->get(['id', 'asset_code', 'name', 'category', 'company_id', 'purchase_date', 'purchase_cost', 'accumulated_depreciation', 'accumulated_impairment', 'book_value', 'depreciation_method', 'useful_life_years', 'depreciated_to']);
        }
        if ($validated['type'] === 'liability_summary') {
            $extra['liabilities'] = Liability::query()
                ->with('company:id,name')
                ->when($companyId, fn ($q) => $q->where('company_id', $companyId))
                ->where('status', 'active')
                ->orderBy('classification')->orderBy('category')
                ->get(['id', 'liability_code', 'name', 'classification', 'category', 'creditor', 'company_id', 'original_amount', 'interest_rate', 'outstanding_balance', 'maturity_date']);
        }

        $this->audit($request, 'report_exported', null, ['type' => $validated['type'], 'format' => $validated['format'] ?? null, 'as_of' => $asOf->toDateString(), 'company_id' => $companyId]);

        return response()->json(['data' => [
            'type' => $validated['type'],
            'generated_at' => now()->toIso8601String(),
            'generated_by' => $request->user()->name,
            'company' => $companyId ? DB::table('companies')->where('id', $companyId)->value('name') : 'All branches (consolidated)',
            'valuation' => $this->canSeeDetails($request) ? $valuation : $this->withoutDetails($valuation),
            ...$extra,
        ]]);
    }

    public function auditLogs(Request $request): JsonResponse
    {
        if (!$this->can($request->user(), 'approve') && !$this->can($request->user(), 'details')) {
            abort(response()->json(['message' => 'You do not have permission to view the valuation audit log.'], 403));
        }
        $companyId = $this->scopeCompany($request, $request->integer('company_id') ?: null);

        return response()->json(['data' => ValuationAuditLog::query()
            ->with('user:id,name')
            ->when($companyId, fn ($q) => $q->where('company_id', $companyId))
            ->orderByDesc('id')->limit(300)->get()]);
    }

    // ---------------------------------------------------------------------
    // Access control
    // ---------------------------------------------------------------------

    private function isSuperAdmin(User $user): bool
    {
        $names = collect([$user->role])->merge($user->roles()->pluck('name'))->map(fn ($r) => mb_strtolower(trim((string) $r)));

        return $names->contains(fn ($r) => in_array($r, ['super admin', 'superadmin'], true));
    }

    /** Admins (no linked employee, or an admin role) have every valuation permission. */
    private function isAdmin(User $user): bool
    {
        // A login without an employee record is the Super Admin, except outlet POS logins.
        if (\App\Support\UserAccess::hasNoEmployeeAdminAccess($user)) {
            return true;
        }
        $names = collect([$user->role])->merge($user->roles()->pluck('name'))->map(fn ($r) => mb_strtolower(trim((string) $r)));

        return $names->contains(fn ($r) => str_contains($r, 'admin'));
    }

    private function can(User $user, string $ability): bool
    {
        return $this->isAdmin($user) || $user->hasPermission(self::PERMISSIONS[$ability]);
    }

    private function authorizeTo(Request $request, string $ability): void
    {
        if (!$this->can($request->user(), $ability)) {
            abort(response()->json(['message' => 'You do not have permission to ' . str_replace('_', ' ', $ability) . ' company valuations.'], 403));
        }
    }

    private function canSeeDetails(Request $request): bool
    {
        return $this->can($request->user(), 'details');
    }

    private function permissionFlags(Request $request): array
    {
        return collect(self::PERMISSIONS)->keys()->mapWithKeys(fn ($k) => [$k => $this->can($request->user(), $k)])->all();
    }

    /**
     * Branch isolation: users tied to a branch only ever see that branch,
     * whatever company_id they ask for. Admins may choose any scope.
     */
    private function scopeCompany(Request $request, ?int $requested): ?int
    {
        $user = $request->user();
        if (!$this->isAdmin($user) && $user->branch_id) {
            return (int) $user->branch_id;
        }

        return $requested ?: null;
    }

    private function ensureInScope(Request $request, ?int $companyId): void
    {
        $user = $request->user();
        if (!$this->isAdmin($user) && $user->branch_id && (int) $companyId !== (int) $user->branch_id) {
            abort(response()->json(['message' => 'This record belongs to another branch.'], 403));
        }
    }

    private function scopeInfo(Request $request): array
    {
        $user = $request->user();
        $locked = !$this->isAdmin($user) && $user->branch_id;

        return [
            'branch_locked' => (bool) $locked,
            'branch_id' => $locked ? (int) $user->branch_id : null,
            'companies' => DB::table('companies')
                ->when($locked, fn ($q) => $q->where('id', $user->branch_id))
                ->orderBy('name')->get(['id', 'name']),
        ];
    }

    /** Hide source-level balances from users without the "view financial details" permission. */
    private function withoutDetails(array $valuation): array
    {
        return [
            ...collect($valuation)->except(['lines', 'warnings', 'exclusions', 'reconciliation', 'adjustments'])->all(),
            'lines' => [],
            'details_hidden' => true,
        ];
    }

    private function audit(Request $request, string $action, $subject = null, array $details = []): void
    {
        ValuationAuditLog::create([
            'action' => $action,
            'subject_type' => $subject ? class_basename($subject) : null,
            'subject_id' => $subject?->id,
            'company_id' => $subject?->company_id ?? ($details['company_id'] ?? null),
            'details' => $details ?: null,
            'user_id' => $request->user()->id,
            'ip_address' => $request->ip(),
            'created_at' => now(),
        ]);
    }

    private function nextReference(string $prefix, string $model): string
    {
        $stem = $prefix . '-' . now()->format('Ym') . '-';
        $last = $model::query()->where('reference', 'like', $stem . '%')->orderByDesc('reference')->value('reference');
        $next = $last ? ((int) substr($last, strlen($stem))) + 1 : 1;

        return $stem . str_pad((string) $next, 4, '0', STR_PAD_LEFT);
    }
}
