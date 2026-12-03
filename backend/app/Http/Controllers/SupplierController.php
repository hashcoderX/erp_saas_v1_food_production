<?php

namespace App\Http\Controllers;

use App\Models\Supplier;
use Illuminate\Http\Request;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Validator;

class SupplierController extends Controller
{
    /**
     * Display a listing of the resource.
     */
    public function index(Request $request): JsonResponse
    {
        $query = Supplier::query();

        // Search functionality
        if ($request->has('search') && !empty($request->search)) {
            $search = $request->search;
            $query->where(function ($q) use ($search) {
                $q->where('name', 'like', "%{$search}%")
                  ->orWhere('company', 'like', "%{$search}%")
                  ->orWhere('contact_person', 'like', "%{$search}%")
                  ->orWhere('email', 'like', "%{$search}%");
            });
        }

        // Status filter
        if ($request->has('status') && !empty($request->status)) {
            $query->where('status', $request->status);
        }

        // Pagination
        $perPage = $request->get('per_page', 15);
        $suppliers = $query->orderBy('created_at', 'desc')->paginate($perPage);

        return response()->json([
            'success' => true,
            'data' => $suppliers,
            'message' => 'Suppliers retrieved successfully'
        ]);
    }

    /**
     * Store a newly created resource in storage.
     */
    public function store(Request $request): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'name' => 'required|string|max:255',
            'contact_person' => 'required|string|max:255',
            'email' => 'nullable|email|max:255',
            'phone' => 'nullable|string|max:20',
            'address' => 'nullable|string',
            'company' => 'nullable|string|max:255',
            'vat_registered' => 'nullable|boolean',
            'vat_number' => 'nullable|string|max:30',
            'status' => 'nullable|in:active,inactive',
            'outstanding_balance' => 'nullable|numeric|min:0',
        ]);

        if ($validator->fails()) {
            return response()->json([
                'success' => false,
                'message' => 'Validation failed',
                'errors' => $validator->errors()
            ], 422);
        }

        try {
            $supplier = Supplier::create([
                'name' => $request->name,
                'contact_person' => $request->contact_person,
                'email' => $request->email,
                'phone' => $request->phone,
                'address' => $request->address,
                'company' => $request->company,
                'vat_registered' => $request->boolean('vat_registered'),
                'vat_number' => $request->vat_number,
                'status' => $request->status ?? 'active',
                'outstanding_balance' => $request->outstanding_balance ?? 0,
            ]);

            return response()->json([
                'success' => true,
                'data' => $supplier,
                'message' => 'Supplier created successfully'
            ], 201);

        } catch (\Exception $e) {
            return response()->json([
                'success' => false,
                'message' => 'Failed to create supplier',
                'error' => \App\Support\SafeError::message($e)
            ], 500);
        }
    }

    /**
     * Display the specified resource.
     */
    public function show(string $id): JsonResponse
    {
        try {
            $supplier = Supplier::findOrFail($id);

            return response()->json([
                'success' => true,
                'data' => $supplier,
                'message' => 'Supplier retrieved successfully'
            ]);

        } catch (\Illuminate\Database\Eloquent\ModelNotFoundException $e) {
            return response()->json([
                'success' => false,
                'message' => 'Supplier not found'
            ], 404);
        }
    }

    /**
     * Update the specified resource in storage.
     */
    public function update(Request $request, string $id): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'name' => 'required|string|max:255',
            'contact_person' => 'required|string|max:255',
            'email' => 'nullable|email|max:255',
            'phone' => 'nullable|string|max:20',
            'address' => 'nullable|string',
            'company' => 'nullable|string|max:255',
            'vat_registered' => 'nullable|boolean',
            'vat_number' => 'nullable|string|max:30',
            'status' => 'nullable|in:active,inactive',
            'outstanding_balance' => 'nullable|numeric|min:0',
        ]);

        if ($validator->fails()) {
            return response()->json([
                'success' => false,
                'message' => 'Validation failed',
                'errors' => $validator->errors()
            ], 422);
        }

        try {
            $supplier = Supplier::findOrFail($id);
            if ($request->has('vat_registered') && $request->boolean('vat_registered') !== (bool) $supplier->vat_registered) {
                // Their GRNs are posted again with (or without) input VAT.
                \Illuminate\Support\Facades\DB::table('gl_sync_state')->where('source_type', 'grn')->delete();
            }

            $supplier->update([
                'name' => $request->name,
                'contact_person' => $request->contact_person,
                'email' => $request->email,
                'phone' => $request->phone,
                'address' => $request->address,
                'company' => $request->company,
                'vat_registered' => $request->has('vat_registered') ? $request->boolean('vat_registered') : $supplier->vat_registered,
                'vat_number' => $request->has('vat_number') ? $request->vat_number : $supplier->vat_number,
                'status' => $request->status ?? $supplier->status,
                'outstanding_balance' => $request->outstanding_balance ?? $supplier->outstanding_balance,
            ]);

            return response()->json([
                'success' => true,
                'data' => $supplier,
                'message' => 'Supplier updated successfully'
            ]);

        } catch (\Illuminate\Database\Eloquent\ModelNotFoundException $e) {
            return response()->json([
                'success' => false,
                'message' => 'Supplier not found'
            ], 404);
        } catch (\Exception $e) {
            return response()->json([
                'success' => false,
                'message' => 'Failed to update supplier',
                'error' => \App\Support\SafeError::message($e)
            ], 500);
        }
    }

    /**
     * Remove the specified resource from storage.
     */
    /**
     * Purchasing history for the supplier profile: orders, goods received, what is still owed,
     * recent orders and the items bought most.
     */
    public function summary(string $id): JsonResponse
    {
        $supplier = Supplier::findOrFail($id);
        $received = ['received', 'inspected', 'approved'];

        $orders = \DB::table('purchase_orders')->where('supplier_id', $supplier->id)->where('status', '!=', 'cancelled')
            ->selectRaw('COUNT(*) n, COALESCE(SUM(total_amount),0) v, MIN(order_date) first_order, MAX(order_date) last_order,
                SUM(CASE WHEN status IN (\'pending\',\'approved\') THEN 1 ELSE 0 END) open_orders,
                COALESCE(SUM(CASE WHEN status IN (\'pending\',\'approved\') THEN total_amount ELSE 0 END),0) open_value')
            ->first();

        $grns = \DB::table('goods_received_notes as g')
            ->join('purchase_orders as po', 'po.id', '=', 'g.purchase_order_id')
            ->where('po.supplier_id', $supplier->id)
            ->whereIn('g.status', $received)
            ->selectRaw('COUNT(*) n, COALESCE(SUM(g.net_amount),0) received, COALESCE(SUM(LEAST(COALESCE(g.paid_amount,0), g.net_amount)),0) paid, MAX(g.received_date) last_received')
            ->first();

        $recent = \DB::table('purchase_orders')->where('supplier_id', $supplier->id)
            ->orderByDesc('order_date')->orderByDesc('id')->limit(6)
            ->get(['id', 'order_number', 'order_date', 'expected_delivery_date', 'status', 'total_amount']);

        $topItems = \DB::table('purchase_order_items as i')
            ->join('purchase_orders as po', 'po.id', '=', 'i.purchase_order_id')
            ->leftJoin('inventory_items as inv', 'inv.id', '=', 'i.inventory_item_id')
            ->where('po.supplier_id', $supplier->id)->where('po.status', '!=', 'cancelled')
            ->groupBy('i.inventory_item_id', 'inv.name', 'inv.code', 'inv.unit')
            ->selectRaw("COALESCE(inv.name, 'Removed item') name, inv.code, inv.unit, COUNT(DISTINCT po.id) orders, COALESCE(SUM(i.quantity),0) qty, COALESCE(SUM(i.total_price),0) value")
            ->orderByDesc('value')->limit(5)->get();

        $unpaid = max(0, (float) $grns->received - (float) $grns->paid);

        return response()->json([
            'success' => true,
            'data' => [
                'orders' => (int) $orders->n,
                'ordered_value' => round((float) $orders->v, 2),
                'open_orders' => (int) $orders->open_orders,
                'open_value' => round((float) $orders->open_value, 2),
                'first_order' => $orders->first_order,
                'last_order' => $orders->last_order,
                'grns' => (int) $grns->n,
                'received_value' => round((float) $grns->received, 2),
                'paid' => round((float) $grns->paid, 2),
                'unpaid_on_grns' => round($unpaid, 2),
                'last_received' => $grns->last_received,
                'recent_orders' => $recent,
                'top_items' => $topItems,
            ],
        ]);
    }

    public function destroy(string $id): JsonResponse
    {
        try {
            $supplier = Supplier::findOrFail($id);
            $supplier->delete();

            return response()->json([
                'success' => true,
                'message' => 'Supplier deleted successfully'
            ]);

        } catch (\Illuminate\Database\Eloquent\ModelNotFoundException $e) {
            return response()->json([
                'success' => false,
                'message' => 'Supplier not found'
            ], 404);
        } catch (\Exception $e) {
            return response()->json([
                'success' => false,
                'message' => 'Failed to delete supplier',
                'error' => \App\Support\SafeError::message($e)
            ], 500);
        }
    }
}
