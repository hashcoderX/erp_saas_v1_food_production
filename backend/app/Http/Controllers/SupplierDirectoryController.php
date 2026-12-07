<?php

namespace App\Http\Controllers;

use App\Models\Company;
use App\Models\Platform\DirectorySupplier;
use App\Models\Platform\SupplierLink;
use App\Models\Supplier;
use App\Services\Suppliers\SupplierDirectory;
use App\Support\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * The Ceylon ERP supplier directory, inside the ERP (Stock › Supplier directory):
 *   GET  /api/stock/supplier-directory               approved suppliers, searchable by name, category and area
 *   POST /api/stock/supplier-directory/{id}/add      adds one to this company's own supplier list
 * The directory lives in the platform database; the company's suppliers stay in its own database. Paths sit
 * under stock/, so the Stock module lock and the plan's Stock feature apply as for the supplier list.
 */
class SupplierDirectoryController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        if ($unavailable = $this->unavailable()) {
            return $unavailable;
        }

        $q = DirectorySupplier::where('status', DirectorySupplier::APPROVED)->orderBy('company_name');

        if ($search = trim((string) $request->query('q', ''))) {
            $like = '%' . str_replace(['%', '_'], ['\%', '\_'], $search) . '%';
            $q->where(fn ($w) => $w->where('company_name', 'like', $like)->orWhere('description', 'like', $like)->orWhere('contact_person', 'like', $like));
        }
        // JSON lists are matched as text ("packaging" inside ["raw_ingredients","packaging"]): works on every database.
        if (($category = (string) $request->query('category', '')) && array_key_exists($category, DirectorySupplier::CATEGORIES)) {
            $q->where('categories', 'like', '%"' . $category . '"%');
        }
        if (($area = (string) $request->query('district', '')) && in_array($area, DirectorySupplier::DISTRICTS, true)) {
            $q->where(fn ($w) => $w->where('district', $area)
                ->orWhere('serves', 'like', '%"' . $area . '"%')
                ->orWhere('serves', 'like', '%"' . DirectorySupplier::ISLAND_WIDE . '"%'));
        }

        $page = $q->paginate(min(50, max(6, (int) $request->query('per_page', 18))));

        // Which of these this company has already added (and is still in its list).
        $ids = collect($page->items())->pluck('id');
        $added = Supplier::whereIn('directory_supplier_id', $ids)->pluck('id', 'directory_supplier_id');

        return response()->json([
            'success' => true,
            'data' => collect($page->items())->map(fn (DirectorySupplier $s) => $s->card() + [
                'added' => $added->has($s->id),
                'local_supplier_id' => $added->get($s->id),
            ]),
            'meta' => [
                'total' => $page->total(), 'page' => $page->currentPage(), 'last_page' => $page->lastPage(),
                'categories' => collect(DirectorySupplier::CATEGORIES)->map(fn ($label, $key) => ['key' => $key, 'label' => $label])->values(),
                'districts' => DirectorySupplier::DISTRICTS,
            ],
        ]);
    }

    public function add(Request $request, int $id): JsonResponse
    {
        if ($unavailable = $this->unavailable()) {
            return $unavailable;
        }

        $entry = DirectorySupplier::where('status', DirectorySupplier::APPROVED)->find($id);
        if (!$entry) {
            return response()->json(['success' => false, 'message' => 'This supplier is no longer listed in the directory.'], 404);
        }

        $existing = Supplier::where('directory_supplier_id', $entry->id)->first();
        if ($existing) {
            return response()->json(['success' => true, 'message' => "{$entry->company_name} is already in your supplier list.", 'data' => ['supplier' => $existing, 'created' => false]]);
        }

        $supplier = DB::transaction(fn () => Supplier::create([
            'name' => $entry->company_name,
            'contact_person' => $entry->contact_person,
            'email' => $entry->email,
            'phone' => $entry->phone,
            'address' => trim(implode(', ', array_filter([$entry->address, $entry->district]))) ?: null,
            'company' => $entry->company_name,
            'status' => 'active',
            'outstanding_balance' => 0,
            'directory_supplier_id' => $entry->id,
        ]));

        $this->recordLink($entry, $supplier, $request);

        return response()->json([
            'success' => true,
            'message' => "{$entry->company_name} was added to your suppliers. You can now use it in purchase orders and goods received notes.",
            'data' => ['supplier' => $supplier, 'created' => true],
        ], 201);
    }

    /** Remembers which company added the supplier (for the platform team) and tells the supplier. */
    private function recordLink(DirectorySupplier $entry, Supplier $supplier, Request $request): void
    {
        $tenant = TenantContext::current();
        $database = $tenant?->database ?? (string) DB::connection()->getDatabaseName();
        $companyName = $tenant?->company_name ?? (Company::query()->value('name') ?: config('app.name'));

        try {
            $link = SupplierLink::firstOrNew(['directory_supplier_id' => $entry->id, 'company_database' => $database]);
            $isNew = !$link->exists;
            $link->fill([
                'tenant_id' => $tenant?->id,
                'company_name' => $companyName,
                'local_supplier_id' => $supplier->id,
                'added_by' => $request->user()?->name,
            ])->save();
        } catch (\Throwable $e) {
            // The supplier is in the company's list either way.
            Log::warning('Supplier directory link not recorded', ['supplier' => $entry->id, 'error' => $e->getMessage()]);

            return;
        }

        if ($isNew) {
            $contact = $tenant ? $tenant->owner_email : Company::query()->value('email');
            SupplierDirectory::email($entry, "$companyName added you as a supplier", [
                "$companyName uses Ceylon ERP and has added {$entry->company_name} to its supplier list.",
                'They may contact you for quotations and orders.' . ($contact ? " You can reach them at $contact." : ''),
            ]);
        }
    }

    /** The directory needs the platform database (Ceylon ERP online). */
    private function unavailable(): ?JsonResponse
    {
        if (!config('tenancy.enabled')) {
            return response()->json(['success' => false, 'message' => 'The supplier directory is part of Ceylon ERP online and is not available on this installation.'], 503);
        }

        return null;
    }
}
