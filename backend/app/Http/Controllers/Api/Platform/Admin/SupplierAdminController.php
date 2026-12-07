<?php

namespace App\Http\Controllers\Api\Platform\Admin;

use App\Http\Controllers\Controller;
use App\Models\Platform\DirectorySupplier;
use App\Models\Platform\PlatformAdmin;
use App\Models\Platform\PlatformAuditLog;
use App\Services\Suppliers\SupplierDirectory;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The supplier directory in the platform admin:
 *   GET  suppliers                   list, with search and a status filter (pending first)
 *   GET  suppliers/{id}              one supplier, with the companies that added it
 *   POST suppliers/{id}/action       approve (or show again), reject (with a reason), hide (with a reason)
 * Only approved suppliers are shown in the companies' ERP.
 */
class SupplierAdminController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $q = DirectorySupplier::query()->withCount('links')
            ->orderByRaw("CASE status WHEN 'pending' THEN 0 ELSE 1 END")->orderByDesc('id');

        if ($search = trim((string) $request->query('q', ''))) {
            $like = '%' . str_replace(['%', '_'], ['\%', '\_'], $search) . '%';
            $q->where(fn ($w) => $w->where('company_name', 'like', $like)->orWhere('contact_person', 'like', $like)->orWhere('email', 'like', $like)->orWhere('phone', 'like', $like));
        }
        if ($status = $request->query('status')) {
            $q->where('status', $status);
        }

        $page = $q->paginate(min(100, max(10, (int) $request->query('per_page', 25))));

        return response()->json([
            'success' => true,
            'data' => collect($page->items())->map(fn (DirectorySupplier $s) => $this->row($s)),
            'meta' => [
                'total' => $page->total(), 'page' => $page->currentPage(), 'last_page' => $page->lastPage(),
                'counts' => DirectorySupplier::selectRaw('status, COUNT(*) n')->groupBy('status')->pluck('n', 'status'),
            ],
        ]);
    }

    public function show(int $id): JsonResponse
    {
        return response()->json(['success' => true, 'data' => $this->detail(DirectorySupplier::findOrFail($id))]);
    }

    public function action(Request $request, int $id): JsonResponse
    {
        $supplier = DirectorySupplier::findOrFail($id);
        /** @var PlatformAdmin|null $admin */
        $admin = $request->attributes->get('platform_admin');
        $action = (string) $request->input('action');
        $fail = fn (string $m) => response()->json(['success' => false, 'message' => $m], 422);

        switch ($action) {
            case 'approve':
                if ($supplier->status === DirectorySupplier::APPROVED) {
                    return $fail('This supplier is already approved.');
                }
                $wasHidden = $supplier->status === DirectorySupplier::HIDDEN;
                $supplier->forceFill(['status' => DirectorySupplier::APPROVED, 'review_note' => null, 'reviewed_by' => $admin?->id, 'reviewed_at' => now()])->save();
                if (!$wasHidden) {
                    SupplierDirectory::email($supplier, 'your listing is live', [
                        "Good news: {$supplier->company_name} is now listed in the Ceylon ERP supplier directory.",
                        'Food manufacturers using Ceylon ERP can find you by what you supply and where you deliver, and add you to their supplier list.',
                        'We will email you each time a company adds you.',
                    ]);
                }
                $details = [];
                $message = $wasHidden ? 'Supplier shown in the directory again.' : 'Supplier approved. It now appears in the directory, and the supplier has been emailed.';
                break;

            case 'reject':
            case 'hide':
                $data = $request->validate(['reason' => ['required', 'string', 'max:255']]);
                if ($action === 'reject' && $supplier->status !== DirectorySupplier::PENDING) {
                    return $fail('Only a supplier waiting for approval can be rejected. Hide an approved supplier instead.');
                }
                if ($action === 'hide' && $supplier->status !== DirectorySupplier::APPROVED) {
                    return $fail('Only an approved supplier can be hidden.');
                }
                $supplier->forceFill([
                    'status' => $action === 'reject' ? DirectorySupplier::REJECTED : DirectorySupplier::HIDDEN,
                    'review_note' => $data['reason'],
                    'reviewed_by' => $admin?->id,
                    'reviewed_at' => now(),
                ])->save();
                if ($action === 'reject') {
                    SupplierDirectory::email($supplier, 'registration not approved', [
                        "We could not list {$supplier->company_name} in the Ceylon ERP supplier directory.",
                        "Reason: {$data['reason']}",
                        'You are welcome to register again with corrected details.',
                    ]);
                }
                $details = $data;
                $message = $action === 'reject'
                    ? 'Supplier rejected and emailed the reason.'
                    : 'Supplier hidden from the directory. Companies that already added it keep it in their own list.';
                break;

            default:
                return $fail('Unknown action.');
        }

        PlatformAuditLog::record($admin, null, "supplier.$action", ['supplier_id' => $supplier->id, 'supplier' => $supplier->company_name] + $details);

        return response()->json(['success' => true, 'message' => $message, 'data' => $this->detail($supplier->fresh())]);
    }

    private function row(DirectorySupplier $s): array
    {
        return [
            'id' => $s->id,
            'company_name' => $s->company_name,
            'contact_person' => $s->contact_person,
            'email' => $s->email,
            'phone' => $s->phone,
            'district' => $s->district,
            'category_labels' => $s->categoryLabels(),
            'status' => $s->status,
            'companies' => (int) ($s->links_count ?? $s->links()->count()),
            'created_at' => $s->created_at?->toIso8601String(),
        ];
    }

    private function detail(DirectorySupplier $s): array
    {
        return $s->card() + [
            'status' => $s->status,
            'review_note' => $s->review_note,
            'reviewed_by' => $s->reviewer?->name,
            'reviewed_at' => $s->reviewed_at?->toIso8601String(),
            'created_at' => $s->created_at?->toIso8601String(),
            'signup_ip' => $s->signup_ip,
            'links' => $s->links()->with('tenant:id,code')->orderByDesc('id')->get()->map(fn ($l) => [
                'company_name' => $l->company_name,
                'code' => $l->tenant?->code,
                'added_by' => $l->added_by,
                'at' => $l->created_at?->toIso8601String(),
            ]),
            'history' => PlatformAuditLog::with('admin:id,name')->whereIn('action', ['supplier.approve', 'supplier.reject', 'supplier.hide'])
                ->where('details->supplier_id', $s->id)->orderByDesc('id')->limit(20)->get()
                ->map(fn ($l) => ['action' => $l->action, 'by' => $l->admin?->name, 'details' => $l->details, 'at' => $l->created_at?->toIso8601String()]),
        ];
    }
}
