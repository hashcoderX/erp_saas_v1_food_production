<?php

namespace App\Http\Controllers\Api\Platform\Admin;

use App\Http\Controllers\Controller;
use App\Models\Platform\AcademyRegistration;
use App\Models\Platform\PlatformAdmin;
use App\Models\Platform\PlatformAuditLog;
use App\Support\Csv;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Academy registrations in the super admin dashboard (Admin › Learners):
 *   GET  learners          list (type, status, q, share=1 for job seekers who may be shared with employers), newest first
 *   GET  learners/export   the same list as a CSV file
 *   GET  learners/{id}     one registration, with the person's other registrations (same email)
 *   POST learners/{id}     change status and notes
 */
class AcademyAdminController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $page = $this->filtered($request)->orderByDesc('id')->paginate(min(100, max(10, (int) $request->query('per_page', 30))));

        return response()->json([
            'success' => true,
            'data' => collect($page->items())->map(fn (AcademyRegistration $r) => $this->row($r)),
            'meta' => [
                'total' => $page->total(), 'page' => $page->currentPage(), 'last_page' => $page->lastPage(),
                'counts' => AcademyRegistration::selectRaw('status, COUNT(*) n')->groupBy('status')->pluck('n', 'status'),
                'types' => AcademyRegistration::selectRaw('type, COUNT(*) n')->groupBy('type')->pluck('n', 'type'),
            ],
        ]);
    }

    public function show(int $id): JsonResponse
    {
        $r = AcademyRegistration::findOrFail($id);
        $others = AcademyRegistration::where('email', $r->email)->where('id', '!=', $r->id)->orderByDesc('id')->limit(10)
            ->get(['id', 'reference', 'type', 'status', 'created_at']);

        return response()->json(['success' => true, 'data' => $this->detail($r) + [
            'others' => $others->map(fn ($o) => ['id' => $o->id, 'reference' => $o->reference, 'type' => $o->type, 'status' => $o->status, 'created_at' => $o->created_at?->toIso8601String()]),
        ]]);
    }

    public function update(Request $request, int $id): JsonResponse
    {
        $r = AcademyRegistration::findOrFail($id);
        $data = $request->validate([
            'status' => ['sometimes', Rule::in(AcademyRegistration::STATUSES)],
            'admin_notes' => ['sometimes', 'nullable', 'string', 'max:5000'],
        ]);
        $r->fill($data);
        $changed = $r->getDirty();
        $r->save();

        if ($changed) {
            /** @var PlatformAdmin|null $admin */
            $admin = $request->attributes->get('platform_admin');
            PlatformAuditLog::record($admin, null, 'academy.updated', [
                'registration' => $r->reference,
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
        PlatformAuditLog::record($admin, null, 'academy.exported', array_filter($request->only(['type', 'status', 'q', 'share'])));

        $columns = ['Reference', 'Registered', 'Type', 'Status', 'Name', 'Email', 'Phone', 'Country', 'City', 'Now', 'Education', 'Experience',
            'Interests', 'Study mode', 'Job wanted', 'CV link', 'May share with employers', 'Message', 'Notes'];
        $query = $this->filtered($request)->orderByDesc('id');

        return response()->streamDownload(function () use ($columns, $query) {
            $out = fopen('php://output', 'w');
            fwrite($out, "\xEF\xBB\xBF"); // so Excel reads the file as UTF-8
            fputcsv($out, $columns);
            $query->chunk(500, function ($rows) use ($out) {
                foreach ($rows as $r) {
                    fputcsv($out, array_map([Csv::class, 'safe'], [
                        $r->reference, $r->created_at?->format('Y-m-d H:i'), AcademyRegistration::TYPE_LABEL[$r->type] ?? $r->type, $r->status,
                        $r->name, $r->email, $r->phone, $r->country, $r->city, $r->current_status, $r->education, $r->experience,
                        implode('; ', $r->interests ?? []), $r->study_mode, $r->job_roles, $r->cv_link, $r->share_with_employers ? 'Yes' : 'No',
                        $r->message, $r->admin_notes,
                    ]));
                }
            });
            fclose($out);
        }, 'academy-registrations-' . now()->format('Y-m-d') . '.csv', ['Content-Type' => 'text/csv; charset=UTF-8']);
    }

    private function filtered(Request $request): Builder
    {
        $q = AcademyRegistration::query();
        $type = (string) $request->query('type', '');
        if (in_array($type, AcademyRegistration::TYPES, true)) {
            $q->where('type', $type);
        } elseif ($type === 'jobs') { // everyone looking for work
            $q->whereIn('type', ['job_seeker', 'both']);
        }
        $status = (string) $request->query('status', '');
        if (in_array($status, AcademyRegistration::STATUSES, true)) {
            $q->where('status', $status);
        }
        if ($request->boolean('share')) {
            $q->where('share_with_employers', true);
        }
        if ($search = trim((string) $request->query('q', ''))) {
            $like = '%' . str_replace(['%', '_'], ['\%', '\_'], $search) . '%';
            $q->where(fn ($w) => $w->where('name', 'like', $like)->orWhere('email', 'like', $like)->orWhere('phone', 'like', $like)
                ->orWhere('reference', 'like', $like)->orWhere('job_roles', 'like', $like)->orWhere('country', 'like', $like)->orWhere('city', 'like', $like));
        }

        return $q;
    }

    private function row(AcademyRegistration $r): array
    {
        return [
            'id' => $r->id,
            'reference' => $r->reference,
            'type' => $r->type,
            'status' => $r->status,
            'name' => $r->name,
            'email' => $r->email,
            'phone' => $r->phone,
            'place' => trim("{$r->city}, {$r->country}", ', '),
            'job_roles' => $r->job_roles,
            'share_with_employers' => $r->share_with_employers,
            'created_at' => $r->created_at?->toIso8601String(),
        ];
    }

    private function detail(AcademyRegistration $r): array
    {
        return $this->row($r) + [
            'country' => $r->country,
            'city' => $r->city,
            'current_status' => $r->current_status,
            'education' => $r->education,
            'experience' => $r->experience,
            'interests' => $r->interests ?? [],
            'study_mode' => $r->study_mode,
            'cv_link' => $r->cv_link,
            'message' => $r->message,
            'admin_notes' => $r->admin_notes,
            'updated_at' => $r->updated_at?->toIso8601String(),
        ];
    }
}
