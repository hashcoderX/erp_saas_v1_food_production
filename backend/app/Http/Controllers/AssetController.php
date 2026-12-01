<?php

namespace App\Http\Controllers;

use App\Models\Asset;
use App\Models\AssetAttachment;
use App\Models\AssetEvent;
use App\Services\AssetDepreciationCalculator;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;

class AssetController extends Controller
{
    private const RELATIONS = [
        'company:id,name',
        'department:id,name',
        'supplier:id,name',
        'responsibleEmployee:id,employee_code,first_name,last_name',
    ];

    private const EVENT_RELATIONS = [
        'asset:id,asset_code,name,category',
        'fromCompany:id,name',
        'toCompany:id,name',
        'fromDepartment:id,name',
        'toDepartment:id,name',
        'creator:id,name',
    ];

    // ---------------------------------------------------------------------
    // Register
    // ---------------------------------------------------------------------

    public function index(Request $request): JsonResponse
    {
        $query = Asset::query()->with(self::RELATIONS)->withCount('attachments');

        if ($request->filled('status')) {
            $query->where('status', $request->string('status'));
        }
        if ($request->filled('category')) {
            $query->where('category', $request->string('category'));
        }
        if ($request->filled('company_id')) {
            $query->where('company_id', $request->integer('company_id'));
        }
        if ($request->filled('department_id')) {
            $query->where('department_id', $request->integer('department_id'));
        }
        if ($request->filled('search')) {
            $term = '%' . $request->string('search') . '%';
            $query->where(function ($q) use ($term) {
                $q->where('asset_code', 'like', $term)
                    ->orWhere('name', 'like', $term)
                    ->orWhere('serial_number', 'like', $term);
            });
        }

        return response()->json(['data' => $query->orderByDesc('id')->get()]);
    }

    public function meta(): JsonResponse
    {
        return response()->json([
            'data' => [
                'categories' => Asset::CATEGORIES,
                'next_code' => $this->nextAssetCode(),
            ],
        ]);
    }

    public function show(Asset $asset): JsonResponse
    {
        $asset->load(self::RELATIONS)->load('attachments');
        $events = $asset->events()->with(self::EVENT_RELATIONS)->orderByDesc('event_date')->orderByDesc('id')->get();

        return response()->json(['data' => $asset, 'events' => $events]);
    }

    public function lookup(Request $request): JsonResponse
    {
        $code = trim((string) $request->query('code', ''));
        $asset = Asset::query()->with(self::RELATIONS)->where('asset_code', $code)->first();

        if (!$asset) {
            return response()->json(['message' => "No asset found with code {$code}."], 404);
        }

        return response()->json(['data' => $asset]);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate($this->assetRules());
        $request->validate($this->attachmentRules());

        $asset = DB::transaction(function () use ($validated, $request) {
            $code = trim((string) ($validated['asset_code'] ?? '')) ?: $this->nextAssetCode();

            $asset = Asset::create([
                ...$validated,
                'asset_code' => $code,
                'book_value' => $validated['purchase_cost'],
                'accumulated_depreciation' => 0,
                'depreciated_to' => $validated['purchase_date'],
                'created_by' => $request->user()?->id,
            ]);

            $this->recordEvent($asset, 'registered', $validated['purchase_date'], [
                'amount' => $asset->purchase_cost,
                'book_value_after' => $asset->book_value,
                'to_company_id' => $asset->company_id,
                'to_department_id' => $asset->department_id,
            ], $request);

            $this->storeAttachments($asset, $request);

            return $asset;
        });

        return response()->json(['data' => $asset->load(self::RELATIONS)->load('attachments')], 201);
    }

    public function update(Request $request, Asset $asset): JsonResponse
    {
        $validated = $request->validate($this->assetRules($asset));

        $hasPostings = $asset->events()->whereIn('event_type', ['depreciation', 'revaluation', 'impairment', 'disposal'])->exists();
        $financialFields = ['purchase_cost', 'purchase_date'];

        if ($hasPostings) {
            foreach ($financialFields as $field) {
                if (array_key_exists($field, $validated) && !$this->sameValue($validated[$field], $asset->getRawOriginal($field))) {
                    return response()->json([
                        'message' => 'Purchase cost and date cannot be changed after depreciation, revaluation or disposal has been recorded.',
                    ], 422);
                }
            }
        }

        DB::transaction(function () use ($asset, $validated, $hasPostings, $request) {
            // Location changes must go through a transfer so history stays accurate.
            unset($validated['company_id'], $validated['department_id'], $validated['asset_code']);

            if (!$hasPostings) {
                $validated['book_value'] = $validated['purchase_cost'];
                $validated['depreciated_to'] = $validated['purchase_date'];
            }

            $changed = collect($validated)
                ->except(['book_value', 'depreciated_to'])
                ->filter(fn ($value, $key) => !$this->sameValue($value, $asset->getRawOriginal($key)))
                ->keys()
                ->values()
                ->all();

            $asset->update($validated);

            if ($changed) {
                $this->recordEvent($asset, 'updated', now()->toDateString(), [
                    'details' => ['changed_fields' => $changed],
                ], $request);
            }
        });

        return response()->json(['data' => $asset->fresh()->load(self::RELATIONS)->load('attachments')]);
    }

    public function destroy(Asset $asset): JsonResponse
    {
        $hasPostings = $asset->events()->whereIn('event_type', ['depreciation', 'revaluation', 'impairment', 'disposal'])->exists();
        if ($hasPostings) {
            return response()->json([
                'message' => 'This asset has depreciation, revaluation or disposal records and cannot be deleted. Dispose of it instead.',
            ], 422);
        }

        DB::transaction(function () use ($asset) {
            foreach ($asset->attachments as $attachment) {
                Storage::disk('local')->delete($attachment->file_path);
            }
            $asset->delete();
        });

        return response()->json(['message' => 'Asset deleted.']);
    }

    // ---------------------------------------------------------------------
    // Attachments
    // ---------------------------------------------------------------------

    public function uploadAttachments(Request $request, Asset $asset): JsonResponse
    {
        $request->validate($this->attachmentRules(true));
        $this->storeAttachments($asset, $request);

        return response()->json(['data' => $asset->attachments()->get()]);
    }

    public function downloadAttachment(Asset $asset, AssetAttachment $attachment): StreamedResponse|JsonResponse
    {
        if ($attachment->asset_id !== $asset->id || !Storage::disk('local')->exists($attachment->file_path)) {
            return response()->json(['message' => 'File not found.'], 404);
        }

        return Storage::disk('local')->download($attachment->file_path, $attachment->original_name);
    }

    public function deleteAttachment(Asset $asset, AssetAttachment $attachment): JsonResponse
    {
        if ($attachment->asset_id !== $asset->id) {
            return response()->json(['message' => 'File not found.'], 404);
        }

        Storage::disk('local')->delete($attachment->file_path);
        $attachment->delete();

        return response()->json(['message' => 'Attachment removed.']);
    }

    // ---------------------------------------------------------------------
    // Depreciation
    // ---------------------------------------------------------------------

    public function depreciationPreview(Request $request): JsonResponse
    {
        $validated = $request->validate(['as_of' => 'required|date']);
        $asOf = Carbon::parse($validated['as_of'])->startOfDay();

        $rows = Asset::query()
            ->with(self::RELATIONS)
            ->whereIn('status', ['active', 'in_maintenance', 'idle'])
            ->orderBy('asset_code')
            ->get()
            ->map(function (Asset $asset) use ($asOf) {
                $calc = $this->calculateDepreciation($asset, $asOf);

                return [
                    'asset' => $asset,
                    'months' => $calc['months'],
                    'amount' => $calc['amount'],
                    'book_value_before' => (float) $asset->book_value,
                    'book_value_after' => round((float) $asset->book_value - $calc['amount'], 2),
                    'period_from' => $calc['from'],
                    'period_to' => $calc['to'],
                ];
            })
            ->values();

        return response()->json([
            'data' => $rows,
            'total' => round($rows->sum('amount'), 2),
        ]);
    }

    public function runDepreciation(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'as_of' => 'required|date',
            'asset_ids' => 'nullable|array',
            'asset_ids.*' => 'integer|exists:assets,id',
        ]);
        $asOf = Carbon::parse($validated['as_of'])->startOfDay();

        $query = Asset::query()->whereIn('status', ['active', 'in_maintenance', 'idle']);
        if (!empty($validated['asset_ids'])) {
            $query->whereIn('id', $validated['asset_ids']);
        }

        $posted = 0;
        $total = 0.0;

        DB::transaction(function () use ($query, $asOf, $request, &$posted, &$total) {
            foreach ($query->lockForUpdate()->get() as $asset) {
                $amount = $this->postDepreciation($asset, $asOf, $request);
                if ($amount > 0) {
                    $posted++;
                    $total += $amount;
                }
            }
        });

        return response()->json([
            'message' => $posted
                ? "Depreciation posted for {$posted} asset(s)."
                : 'Nothing to post. Assets are already depreciated up to this date.',
            'data' => ['posted_count' => $posted, 'total_amount' => round($total, 2)],
        ]);
    }

    // ---------------------------------------------------------------------
    // Revaluation, transfer, maintenance, disposal, verification
    // ---------------------------------------------------------------------

    public function revalue(Request $request, Asset $asset): JsonResponse
    {
        $this->ensureOpen($asset);
        $validated = $request->validate([
            'revaluation_date' => 'required|date',
            'new_value' => 'required|numeric|min:0',
            'notes' => 'nullable|string|max:1000',
        ]);

        DB::transaction(function () use ($asset, $validated, $request) {
            $date = Carbon::parse($validated['revaluation_date']);
            // Bring depreciation up to date first so the surplus/deficit is measured correctly.
            $this->postDepreciation($asset, $date, $request);
            $asset->refresh();

            $before = (float) $asset->book_value;
            $after = round((float) $validated['new_value'], 2);

            $asset->update([
                'book_value' => $after,
                'current_market_value' => $after,
            ]);

            $this->recordEvent($asset, 'revaluation', $date->toDateString(), [
                'amount' => round($after - $before, 2),
                'book_value_before' => $before,
                'book_value_after' => $after,
                'notes' => $validated['notes'] ?? null,
                'details' => ['result' => $after >= $before ? 'surplus' : 'deficit'],
            ], $request);
        });

        return $this->showFresh($asset);
    }

    /** Record an impairment loss: the asset is worth less than its carrying amount. */
    public function impair(Request $request, Asset $asset): JsonResponse
    {
        $this->ensureOpen($asset);
        $validated = $request->validate([
            'impairment_date' => 'required|date',
            'amount' => 'required|numeric|min:0.01',
            'notes' => 'required|string|max:1000',
        ]);

        DB::transaction(function () use ($asset, $validated, $request) {
            $date = Carbon::parse($validated['impairment_date']);
            $this->postDepreciation($asset, $date, $request);
            $asset->refresh();

            $before = (float) $asset->book_value;
            $amount = round((float) $validated['amount'], 2);
            if ($amount > $before + 0.004) {
                abort(response()->json(['message' => 'The impairment cannot be more than the book value of ' . number_format($before, 2) . '.'], 422));
            }
            $after = round($before - $amount, 2);

            $asset->update([
                'book_value' => $after,
                'accumulated_impairment' => round((float) $asset->accumulated_impairment + $amount, 2),
            ]);

            $this->recordEvent($asset, 'impairment', $date->toDateString(), [
                'amount' => $amount,
                'book_value_before' => $before,
                'book_value_after' => $after,
                'notes' => $validated['notes'],
            ], $request);
        });

        return $this->showFresh($asset);
    }

    public function transfer(Request $request, Asset $asset): JsonResponse
    {
        $this->ensureOpen($asset);
        $validated = $request->validate([
            'transfer_date' => 'required|date',
            'to_company_id' => 'nullable|integer|exists:companies,id',
            'to_department_id' => 'nullable|integer|exists:departments,id',
            'responsible_employee_id' => 'nullable|integer|exists:employees,id',
            'reason' => 'nullable|string|max:1000',
        ]);

        $sameBranch = (int) ($validated['to_company_id'] ?? 0) === (int) $asset->company_id;
        $sameDept = (int) ($validated['to_department_id'] ?? 0) === (int) $asset->department_id;
        if ($sameBranch && $sameDept) {
            return response()->json(['message' => 'Choose a different branch or department to transfer to.'], 422);
        }

        DB::transaction(function () use ($asset, $validated, $request) {
            $from = ['company' => $asset->company_id, 'department' => $asset->department_id, 'employee' => $asset->responsible_employee_id];

            $asset->update([
                'company_id' => $validated['to_company_id'] ?? null,
                'department_id' => $validated['to_department_id'] ?? null,
                'responsible_employee_id' => $validated['responsible_employee_id'] ?? $asset->responsible_employee_id,
            ]);

            $this->recordEvent($asset, 'transfer', $validated['transfer_date'], [
                'from_company_id' => $from['company'],
                'to_company_id' => $asset->company_id,
                'from_department_id' => $from['department'],
                'to_department_id' => $asset->department_id,
                'notes' => $validated['reason'] ?? null,
                'details' => [
                    'from_employee_id' => $from['employee'],
                    'to_employee_id' => $asset->responsible_employee_id,
                ],
            ], $request);
        });

        return $this->showFresh($asset);
    }

    public function maintenance(Request $request, Asset $asset): JsonResponse
    {
        $this->ensureOpen($asset);
        $validated = $request->validate([
            'maintenance_date' => 'required|date',
            'maintenance_type' => ['required', Rule::in(['preventive', 'repair', 'inspection', 'calibration', 'other'])],
            'vendor' => 'nullable|string|max:255',
            'cost' => 'nullable|numeric|min:0',
            'description' => 'required|string|max:1000',
            'next_due_date' => 'nullable|date|after_or_equal:maintenance_date',
            'status_after' => ['nullable', Rule::in(['active', 'in_maintenance', 'idle'])],
            'condition_after' => ['nullable', Rule::in(['new', 'good', 'fair', 'poor', 'damaged'])],
        ]);

        DB::transaction(function () use ($asset, $validated, $request) {
            $updates = [];
            if (!empty($validated['status_after'])) {
                $updates['status'] = $validated['status_after'];
            }
            if (!empty($validated['condition_after'])) {
                $updates['condition'] = $validated['condition_after'];
            }
            if ($updates) {
                $asset->update($updates);
            }

            $this->recordEvent($asset, 'maintenance', $validated['maintenance_date'], [
                'amount' => $validated['cost'] ?? null,
                'notes' => $validated['description'],
                'details' => [
                    'maintenance_type' => $validated['maintenance_type'],
                    'vendor' => $validated['vendor'] ?? null,
                    'next_due_date' => $validated['next_due_date'] ?? null,
                    'status_after' => $validated['status_after'] ?? null,
                    'condition_after' => $validated['condition_after'] ?? null,
                ],
            ], $request);
        });

        return $this->showFresh($asset);
    }

    public function dispose(Request $request, Asset $asset): JsonResponse
    {
        $this->ensureOpen($asset);
        $validated = $request->validate([
            'disposal_date' => 'required|date',
            'method' => ['required', Rule::in(['sale', 'scrap', 'donation', 'write_off', 'lost'])],
            'sale_amount' => 'nullable|numeric|min:0',
            'buyer' => 'nullable|string|max:255',
            'notes' => 'nullable|string|max:1000',
        ]);

        DB::transaction(function () use ($asset, $validated, $request) {
            $date = Carbon::parse($validated['disposal_date']);
            $this->postDepreciation($asset, $date, $request);
            $asset->refresh();

            $bookValue = (float) $asset->book_value;
            $proceeds = $validated['method'] === 'sale' ? round((float) ($validated['sale_amount'] ?? 0), 2) : 0.0;
            $gainLoss = round($proceeds - $bookValue, 2);

            $asset->update([
                'status' => match ($validated['method']) {
                    'sale' => 'sold',
                    'lost' => 'lost',
                    default => 'disposed',
                },
                'disposed_at' => $date->toDateString(),
                'book_value' => 0,
            ]);

            $this->recordEvent($asset, 'disposal', $date->toDateString(), [
                'amount' => $proceeds,
                'book_value_before' => $bookValue,
                'book_value_after' => 0,
                'notes' => $validated['notes'] ?? null,
                'details' => [
                    'method' => $validated['method'],
                    'buyer' => $validated['buyer'] ?? null,
                    'gain_loss' => $gainLoss,
                ],
            ], $request);
        });

        return $this->showFresh($asset);
    }

    public function verify(Request $request, Asset $asset): JsonResponse
    {
        $validated = $request->validate([
            'verification_date' => 'required|date',
            'found' => 'required|boolean',
            'location_matches' => 'required|boolean',
            'condition' => ['required', Rule::in(['new', 'good', 'fair', 'poor', 'damaged'])],
            'notes' => 'nullable|string|max:1000',
        ]);

        DB::transaction(function () use ($asset, $validated, $request) {
            $asset->update([
                'last_verified_at' => $validated['verification_date'],
                'condition' => $validated['condition'],
            ]);

            $this->recordEvent($asset, 'verification', $validated['verification_date'], [
                'notes' => $validated['notes'] ?? null,
                'details' => [
                    'found' => (bool) $validated['found'],
                    'location_matches' => (bool) $validated['location_matches'],
                    'condition' => $validated['condition'],
                ],
            ], $request);
        });

        return $this->showFresh($asset);
    }

    // ---------------------------------------------------------------------
    // History & reports
    // ---------------------------------------------------------------------

    public function events(Request $request): JsonResponse
    {
        $query = AssetEvent::query()->with(self::EVENT_RELATIONS);

        if ($request->filled('event_type')) {
            $types = array_filter(explode(',', (string) $request->query('event_type')));
            $query->whereIn('event_type', $types);
        }
        if ($request->filled('asset_id')) {
            $query->where('asset_id', $request->integer('asset_id'));
        }
        if ($request->filled('from')) {
            $query->whereDate('event_date', '>=', $request->string('from'));
        }
        if ($request->filled('to')) {
            $query->whereDate('event_date', '<=', $request->string('to'));
        }

        return response()->json([
            'data' => $query->orderByDesc('event_date')->orderByDesc('id')->limit(1000)->get(),
        ]);
    }

    public function summary(Request $request): JsonResponse
    {
        $from = $request->filled('from') ? Carbon::parse($request->string('from'))->toDateString() : now()->startOfYear()->toDateString();
        $to = $request->filled('to') ? Carbon::parse($request->string('to'))->toDateString() : now()->toDateString();

        $assets = Asset::query()->with('company:id,name')->get();
        $open = $assets->reject(fn (Asset $a) => $a->isClosed());

        $group = fn ($collection, callable $keyFn) => $collection
            ->groupBy($keyFn)
            ->map(fn ($rows, $key) => [
                'name' => $key,
                'count' => $rows->count(),
                'cost' => round($rows->sum(fn ($a) => (float) $a->purchase_cost), 2),
                'accumulated_depreciation' => round($rows->sum(fn ($a) => (float) $a->accumulated_depreciation), 2),
                'book_value' => round($rows->sum(fn ($a) => (float) $a->book_value), 2),
            ])
            ->sortByDesc('book_value')
            ->values();

        $periodEvents = AssetEvent::query()
            ->whereBetween('event_date', [$from, $to])
            ->get(['event_type', 'amount', 'details']);

        $disposals = $periodEvents->where('event_type', 'disposal');

        return response()->json([
            'data' => [
                'period' => ['from' => $from, 'to' => $to],
                'totals' => [
                    'asset_count' => $open->count(),
                    'closed_count' => $assets->count() - $open->count(),
                    'cost' => round($open->sum(fn ($a) => (float) $a->purchase_cost), 2),
                    'accumulated_depreciation' => round($open->sum(fn ($a) => (float) $a->accumulated_depreciation), 2),
                    'book_value' => round($open->sum(fn ($a) => (float) $a->book_value), 2),
                    'in_maintenance' => $open->where('status', 'in_maintenance')->count(),
                    'not_verified_90_days' => $open->filter(
                        fn ($a) => !$a->last_verified_at || $a->last_verified_at->lt(now()->subDays(90))
                    )->count(),
                ],
                'period_activity' => [
                    'depreciation' => round($periodEvents->where('event_type', 'depreciation')->sum('amount'), 2),
                    'revaluation_net' => round($periodEvents->where('event_type', 'revaluation')->sum('amount'), 2),
                    'maintenance_cost' => round($periodEvents->where('event_type', 'maintenance')->sum('amount'), 2),
                    'disposal_proceeds' => round($disposals->sum('amount'), 2),
                    'disposal_gain_loss' => round($disposals->sum(fn ($e) => (float) ($e->details['gain_loss'] ?? 0)), 2),
                    'transfers' => $periodEvents->where('event_type', 'transfer')->count(),
                ],
                'by_category' => $group($open, fn (Asset $a) => $a->category),
                'by_branch' => $group($open, fn (Asset $a) => $a->company?->name ?? 'Unassigned'),
            ],
        ]);
    }

    // ---------------------------------------------------------------------
    // Helpers
    // ---------------------------------------------------------------------

    private function assetRules(?Asset $asset = null): array
    {
        return [
            'asset_code' => [
                'nullable', 'string', 'max:40',
                Rule::unique('assets', 'asset_code')->ignore($asset?->id),
            ],
            'name' => 'required|string|max:255',
            'category' => 'required|string|max:80',
            'company_id' => 'nullable|integer|exists:companies,id',
            'department_id' => 'nullable|integer|exists:departments,id',
            'supplier_id' => 'nullable|integer|exists:suppliers,id',
            'responsible_employee_id' => 'nullable|integer|exists:employees,id',
            'purchase_date' => 'required|date',
            'purchase_cost' => 'required|numeric|min:0',
            'serial_number' => 'nullable|string|max:120',
            'useful_life_years' => 'required|numeric|min:0.1|max:200',
            'depreciation_method' => ['required', Rule::in(['straight_line', 'declining_balance'])],
            'depreciation_rate' => 'nullable|required_if:depreciation_method,declining_balance|numeric|min:0.01|max:100',
            'residual_value' => 'nullable|numeric|min:0|lte:purchase_cost',
            'current_market_value' => 'nullable|numeric|min:0',
            'condition' => ['required', Rule::in(['new', 'good', 'fair', 'poor', 'damaged'])],
            'status' => ['required', Rule::in(['active', 'in_maintenance', 'idle'])],
            'notes' => 'nullable|string|max:2000',
        ];
    }

    private function attachmentRules(bool $required = false): array
    {
        return [
            'attachments' => ($required ? 'required' : 'nullable') . '|array|max:10',
            'attachments.*' => 'file|max:10240|mimes:pdf,jpg,jpeg,png,webp,doc,docx,xls,xlsx',
            'attachment_types' => 'nullable|array',
            'attachment_types.*' => ['nullable', Rule::in(['invoice', 'warranty', 'photo', 'other'])],
        ];
    }

    private function storeAttachments(Asset $asset, Request $request): void
    {
        $files = $request->file('attachments', []);
        $types = $request->input('attachment_types', []);

        foreach ($files as $index => $file) {
            $path = $file->store("assets/{$asset->id}", 'local');
            $asset->attachments()->create([
                'attachment_type' => $types[$index] ?? 'other',
                'file_path' => $path,
                'original_name' => $file->getClientOriginalName(),
                'mime_type' => $file->getClientMimeType(),
                'file_size' => $file->getSize(),
                'uploaded_by' => $request->user()?->id,
            ]);
        }
    }

    /**
     * Work out depreciation for whole months between the asset's last
     * depreciation date and $asOf, without saving anything.
     *
     * @return array{months:int, amount:float, from:?string, to:?string}
     */
    private function calculateDepreciation(Asset $asset, Carbon $asOf): array
    {
        return app(AssetDepreciationCalculator::class)->calculate($asset, $asOf);
    }

    private function postDepreciation(Asset $asset, Carbon $asOf, Request $request): float
    {
        $calc = $this->calculateDepreciation($asset, $asOf);
        if ($calc['months'] <= 0) {
            return 0.0;
        }

        $before = (float) $asset->book_value;
        $after = round($before - $calc['amount'], 2);

        $asset->update([
            'book_value' => $after,
            'accumulated_depreciation' => round((float) $asset->accumulated_depreciation + $calc['amount'], 2),
            'depreciated_to' => $calc['to'],
        ]);

        if ($calc['amount'] > 0) {
            $this->recordEvent($asset, 'depreciation', $calc['to'], [
                'amount' => $calc['amount'],
                'book_value_before' => $before,
                'book_value_after' => $after,
                'details' => [
                    'method' => $asset->depreciation_method,
                    'months' => $calc['months'],
                    'period_from' => $calc['from'],
                    'period_to' => $calc['to'],
                ],
            ], $request);
        }

        return $calc['amount'];
    }

    private function recordEvent(Asset $asset, string $type, string $date, array $attributes, Request $request): AssetEvent
    {
        return $asset->events()->create([
            'event_type' => $type,
            'event_date' => $date,
            'created_by' => $request->user()?->id,
            ...$attributes,
        ]);
    }

    /** Compare a submitted value with a stored one, treating "1500000" and "1500000.00" as equal. */
    private function sameValue(mixed $submitted, mixed $stored): bool
    {
        if (($submitted === null || $submitted === '') && ($stored === null || $stored === '')) {
            return true;
        }
        if (is_numeric($submitted) && is_numeric($stored)) {
            return abs((float) $submitted - (float) $stored) < 0.005;
        }

        return (string) $submitted === (string) $stored;
    }

    private function ensureOpen(Asset $asset): void
    {
        if ($asset->isClosed()) {
            abort(response()->json(['message' => 'This asset has already been disposed of.'], 422));
        }
    }

    private function showFresh(Asset $asset): JsonResponse
    {
        return $this->show($asset->fresh());
    }

    private function nextAssetCode(): string
    {
        $max = Asset::query()
            ->where('asset_code', 'like', 'AST%')
            ->pluck('asset_code')
            ->map(fn ($code) => (int) preg_replace('/\D/', '', $code))
            ->max() ?? 0;

        return 'AST' . str_pad((string) ($max + 1), 5, '0', STR_PAD_LEFT);
    }
}
