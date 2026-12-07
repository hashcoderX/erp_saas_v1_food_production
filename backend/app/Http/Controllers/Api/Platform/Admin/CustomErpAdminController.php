<?php

namespace App\Http\Controllers\Api\Platform\Admin;

use App\Http\Controllers\Controller;
use App\Models\Platform\CustomErpRequest;
use App\Models\Platform\PlatformAdmin;
use App\Models\Platform\PlatformAuditLog;
use App\Support\Csv;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Custom ERP requests in the super admin dashboard (Admin › Custom ERP):
 *   GET  custom-erp          list (status, industry, q), newest first, with counts and the industries asked for
 *   GET  custom-erp/export   the same list as a CSV file
 *   GET  custom-erp/{id}     one request, with the same email's other requests
 *   POST custom-erp/{id}     change status and notes
 */
class CustomErpAdminController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $page = $this->filtered($request)->orderByDesc('id')->paginate(min(100, max(10, (int) $request->query('per_page', 30))));

        return response()->json([
            'success' => true,
            'data' => collect($page->items())->map(fn (CustomErpRequest $r) => $this->row($r)),
            'meta' => [
                'total' => $page->total(), 'page' => $page->currentPage(), 'last_page' => $page->lastPage(),
                'counts' => CustomErpRequest::selectRaw('status, COUNT(*) n')->groupBy('status')->pluck('n', 'status'),
                'industries' => CustomErpRequest::selectRaw('industry, COUNT(*) n')->groupBy('industry')->orderByDesc('n')->limit(30)->pluck('n', 'industry'),
            ],
        ]);
    }

    public function show(int $id): JsonResponse
    {
        $r = CustomErpRequest::findOrFail($id);
        $others = CustomErpRequest::where('email', $r->email)->where('id', '!=', $r->id)->orderByDesc('id')->limit(10)->get(['id', 'reference', 'company', 'status', 'created_at']);

        return response()->json(['success' => true, 'data' => $this->detail($r) + [
            'others' => $others->map(fn ($o) => ['id' => $o->id, 'reference' => $o->reference, 'company' => $o->company, 'status' => $o->status, 'created_at' => $o->created_at?->toIso8601String()]),
        ]]);
    }

    public function update(Request $request, int $id): JsonResponse
    {
        $r = CustomErpRequest::findOrFail($id);
        $data = $request->validate([
            'status' => ['sometimes', Rule::in(CustomErpRequest::STATUSES)],
            'admin_notes' => ['sometimes', 'nullable', 'string', 'max:5000'],
        ]);
        $r->fill($data);
        $changed = $r->getDirty();
        $r->save();

        if ($changed) {
            /** @var PlatformAdmin|null $admin */
            $admin = $request->attributes->get('platform_admin');
            PlatformAuditLog::record($admin, null, 'custom_erp.updated', [
                'request' => $r->reference,
                'status' => $changed['status'] ?? null,
                'notes_changed' => array_key_exists('admin_notes', $changed),
            ]);
        }

        return response()->json(['success' => true, 'message' => 'Saved.', 'data' => $this->detail($r)]);
    }

    public function export(Request $request): StreamedResponse
    {
        /** @var PlatformAdmin|null $admin */
        $admin = $request->attributes->get('platform_admin');
        PlatformAuditLog::record($admin, null, 'custom_erp.exported', array_filter($request->only(['status', 'industry', 'q'])));

        $columns = ['Reference', 'Received', 'Status', 'Industry', 'Company', 'Contact', 'Role', 'Email', 'Phone', 'Country', 'City', 'People',
            'Locations', 'Wants', 'Current system', 'Timeline', 'Contact by', 'Requirements', 'Notes'];
        $query = $this->filtered($request)->orderByDesc('id');

        return response()->streamDownload(function () use ($columns, $query) {
            $out = fopen('php://output', 'w');
            fwrite($out, "\xEF\xBB\xBF"); // so Excel reads the file as UTF-8
            fputcsv($out, $columns);
            $query->chunk(500, function ($rows) use ($out) {
                foreach ($rows as $r) {
                    fputcsv($out, array_map([Csv::class, 'safe'], [
                        $r->reference, $r->created_at?->format('Y-m-d H:i'), $r->status, $r->industry, $r->company, $r->contact_name, $r->role,
                        $r->email, $r->phone, $r->country, $r->city, $r->company_size, $r->locations, implode('; ', $r->modules ?? []),
                        $r->current_system, CustomErpRequest::TIMELINE_LABEL[$r->timeline] ?? $r->timeline, $r->contact_by, $r->requirements, $r->admin_notes,
                    ]));
                }
            });
            fclose($out);
        }, 'custom-erp-requests-' . now()->format('Y-m-d') . '.csv', ['Content-Type' => 'text/csv; charset=UTF-8']);
    }

    private function filtered(Request $request): Builder
    {
        $q = CustomErpRequest::query();
        $status = (string) $request->query('status', '');
        if (in_array($status, CustomErpRequest::STATUSES, true)) {
            $q->where('status', $status);
        }
        if ($industry = trim((string) $request->query('industry', ''))) {
            $q->where('industry', $industry);
        }
        if ($search = trim((string) $request->query('q', ''))) {
            $like = '%' . str_replace(['%', '_'], ['\%', '\_'], $search) . '%';
            $q->where(fn ($w) => $w->where('company', 'like', $like)->orWhere('contact_name', 'like', $like)->orWhere('email', 'like', $like)
                ->orWhere('phone', 'like', $like)->orWhere('reference', 'like', $like)->orWhere('industry', 'like', $like)
                ->orWhere('country', 'like', $like)->orWhere('city', 'like', $like)->orWhere('requirements', 'like', $like));
        }

        return $q;
    }

    private function row(CustomErpRequest $r): array
    {
        return [
            'id' => $r->id,
            'reference' => $r->reference,
            'status' => $r->status,
            'industry' => $r->industry,
            'company' => $r->company,
            'contact_name' => $r->contact_name,
            'email' => $r->email,
            'phone' => $r->phone,
            'place' => trim("{$r->city}, {$r->country}", ', '),
            'company_size' => $r->company_size,
            'timeline' => $r->timeline,
            'created_at' => $r->created_at?->toIso8601String(),
        ];
    }

    private function detail(CustomErpRequest $r): array
    {
        return $this->row($r) + [
            'role' => $r->role,
            'country' => $r->country,
            'city' => $r->city,
            'locations' => $r->locations,
            'modules' => $r->modules ?? [],
            'current_system' => $r->current_system,
            'contact_by' => $r->contact_by,
            'requirements' => $r->requirements,
            'admin_notes' => $r->admin_notes,
            'updated_at' => $r->updated_at?->toIso8601String(),
        ];
    }
}
