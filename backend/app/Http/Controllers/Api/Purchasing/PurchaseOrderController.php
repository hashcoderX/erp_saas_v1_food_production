<?php

namespace App\Http\Controllers\Api\Purchasing;

use App\Http\Controllers\Controller;
use App\Models\InventoryItem;
use App\Models\PurchaseOrder;
use Illuminate\Http\Request;
use Illuminate\Http\JsonResponse;

class PurchaseOrderController extends Controller
{
    /**
     * Display a listing of the resource.
     */
    public function index(Request $request): JsonResponse
    {
        $query = PurchaseOrder::with(['supplier', 'items.inventoryItem']);

        $purchaseOrders = $query->get();

        return response()->json($purchaseOrders);
    }

    /**
     * Store a newly created resource in storage.
     */
    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'supplier_id' => 'required|exists:suppliers,id',
            'purchase_type' => 'nullable|in:' . implode(',', PurchaseOrder::TYPES),
            'order_date' => 'required|date',
            'expected_delivery_date' => 'nullable|date',
            'notes' => 'nullable|string',
            'items' => 'required|array',
            'items.*.inventory_item_id' => 'nullable|exists:inventory_items,id',
            'items.*.item_name' => 'nullable|string|max:255',
            'items.*.item_code' => 'nullable|string|max:100',
            'items.*.item_unit' => 'nullable|string|max:50',
            'items.*.unit_price' => 'nullable|numeric|min:0',
            'items.*.quantity' => 'required|numeric|min:0.01',
        ]);

        foreach ($validated['items'] as $index => $item) {
            $hasInventoryId = !empty($item['inventory_item_id']);
            $hasTypedName = !empty(trim((string) ($item['item_name'] ?? '')));

            if (!$hasInventoryId && !$hasTypedName) {
                return response()->json([
                    'message' => 'Validation failed',
                    'errors' => [
                        "items.{$index}.item_name" => ['Please select an item or type a new item name.'],
                    ],
                ], 422);
            }
        }

        $type = $validated['purchase_type'] ?? 'raw_material';
        if ($errors = $this->wrongTypeErrors($validated['items'], $type)) {
            return response()->json(['message' => collect($errors)->flatten()->first(), 'errors' => $errors], 422);
        }

        $resolvedItems = [];
        $supplierName = optional(\App\Models\Supplier::find($validated['supplier_id']))->name;

        $totalAmount = 0;
        foreach ($validated['items'] as $item) {
            $inventoryItem = $this->resolveInventoryItem($item, (int) $validated['supplier_id'], $supplierName, $type);

            $lineUnitPrice = isset($item['unit_price']) && $item['unit_price'] !== null
                ? (float) $item['unit_price']
                : (float) $inventoryItem->unit_price;

            if ($lineUnitPrice <= 0) {
                $lineUnitPrice = (float) $inventoryItem->unit_price;
            }

            $lineTotal = (float) $item['quantity'] * $lineUnitPrice;
            $totalAmount += $lineTotal;
            $resolvedItems[] = [
                'inventory_item_id' => $inventoryItem->id,
                'quantity' => $item['quantity'],
                'unit_price' => $lineUnitPrice,
                'total_price' => $lineTotal,
            ];
        }

        $purchaseOrder = PurchaseOrder::create([
            'supplier_id' => $validated['supplier_id'],
            'purchase_type' => $type,
            'order_date' => $validated['order_date'],
            'expected_delivery_date' => $validated['expected_delivery_date'] ?? null,
            'total_amount' => $totalAmount,
            'notes' => $validated['notes'] ?? null,
        ]);

        // Create order items
        foreach ($resolvedItems as $itemData) {
            $purchaseOrder->items()->create([
                'inventory_item_id' => $itemData['inventory_item_id'],
                'quantity' => $itemData['quantity'],
                'unit_price' => $itemData['unit_price'],
                'total_price' => $itemData['total_price'],
            ]);
        }

        return response()->json($purchaseOrder->load(['supplier', 'items.inventoryItem']), 201);
    }

    /**
     * Display the specified resource.
     */
    public function show(PurchaseOrder $purchaseOrder): JsonResponse
    {
        return response()->json($purchaseOrder->load(['supplier', 'items.inventoryItem']));
    }

    /**
     * Update the specified resource in storage.
     */
    public function update(Request $request, PurchaseOrder $purchaseOrder): JsonResponse
    {
        $validated = $request->validate([
            'supplier_id' => 'sometimes|required|exists:suppliers,id',
            'purchase_type' => 'sometimes|required|in:' . implode(',', PurchaseOrder::TYPES),
            'order_date' => 'sometimes|required|date',
            'expected_delivery_date' => 'nullable|date',
            'status' => 'sometimes|required|in:pending,approved,received,cancelled',
            'notes' => 'nullable|string',
            'items' => 'sometimes|array|min:1',
            'items.*.id' => 'nullable|integer',
            'items.*.inventory_item_id' => 'nullable|exists:inventory_items,id',
            'items.*.item_name' => 'nullable|string|max:255',
            'items.*.item_code' => 'nullable|string|max:100',
            'items.*.item_unit' => 'nullable|string|max:50',
            'items.*.unit_price' => 'nullable|numeric|min:0',
            'items.*.quantity' => 'required_with:items|numeric|min:0.01',
        ]);

        if ($purchaseOrder->isDirectPurchase()) {
            return response()->json([
                'message' => "{$purchaseOrder->order_number} was made for goods received without a purchase order. Change it by editing its GRN.",
                'errors' => ['purchase_order' => ['Direct purchases are changed through their GRN.']],
            ], 422);
        }

        // Every line must be of the order's type, including lines kept as they are when only the type changes.
        $type = $validated['purchase_type'] ?? ($purchaseOrder->purchase_type ?: 'raw_material');
        $lines = $validated['items'] ?? $purchaseOrder->items()->get(['inventory_item_id'])->map(fn ($i) => ['inventory_item_id' => $i->inventory_item_id])->all();
        if ($errors = $this->wrongTypeErrors($lines, $type)) {
            return response()->json(['message' => collect($errors)->flatten()->first(), 'errors' => $errors], 422);
        }

        $header = collect($validated)->except('items')->all();
        if (!array_key_exists('items', $validated)) {
            $purchaseOrder->update($header);

            return response()->json($purchaseOrder->load(['supplier', 'items.inventoryItem']));
        }

        if (in_array($purchaseOrder->status, ['received', 'cancelled'], true)) {
            return response()->json([
                'message' => "This order is {$purchaseOrder->status}, so its items can't be changed.",
                'errors' => ['items' => ['Items are locked on received and cancelled orders.']],
            ], 422);
        }

        $existing = $purchaseOrder->items()->withCount('grnItems')->get()->keyBy('id');
        $supplierId = (int) ($header['supplier_id'] ?? $purchaseOrder->supplier_id);
        $supplierName = optional(\App\Models\Supplier::find($supplierId))->name;
        $errors = [];
        $keptIds = [];
        $seen = [];

        foreach ($validated['items'] as $index => $line) {
            $id = (int) ($line['id'] ?? 0);
            if ($id && !$existing->has($id)) {
                $errors["items.{$index}.id"] = ['This line does not belong to the order. Reload and try again.'];
                continue;
            }
            if (empty($line['inventory_item_id']) && trim((string) ($line['item_name'] ?? '')) === '') {
                $errors["items.{$index}.item_name"] = ['Pick an item or type a new item name.'];
                continue;
            }
            if ($id) {
                $keptIds[] = $id;
                $old = $existing->get($id);
                $received = (float) $old->received_quantity;
                $isUsed = $received > 0 || $old->grn_items_count > 0;
                if ($isUsed && !empty($line['inventory_item_id']) && (int) $line['inventory_item_id'] !== (int) $old->inventory_item_id) {
                    $errors["items.{$index}.inventory_item_id"] = ['Goods were already received for this line, so its item can\'t be changed.'];
                }
                if ((float) $line['quantity'] + 0.00001 < $received) {
                    $errors["items.{$index}.quantity"] = ['Already received ' . rtrim(rtrim(number_format($received, 3, '.', ''), '0'), '.') . ', so the order can\'t be less than that.'];
                }
            }
            $key = !empty($line['inventory_item_id']) ? 'id:' . (int) $line['inventory_item_id'] : 'name:' . strtolower(trim((string) $line['item_name']));
            if (isset($seen[$key])) {
                $errors["items.{$index}.inventory_item_id"] = ['This item is already on the order. Change the quantity on the first line instead.'];
            }
            $seen[$key] = true;
        }

        foreach ($existing as $old) {
            if (!in_array($old->id, $keptIds, true) && ((float) $old->received_quantity > 0 || $old->grn_items_count > 0)) {
                $errors['items'] = [($old->inventoryItem?->name ?? 'An item') . ' was already received on a GRN, so it can\'t be removed from the order.'];
            }
        }

        if ($errors) {
            return response()->json(['message' => collect($errors)->flatten()->first(), 'errors' => $errors], 422);
        }

        \Illuminate\Support\Facades\DB::transaction(function () use ($purchaseOrder, $header, $validated, $existing, $keptIds, $supplierId, $supplierName, $type) {
            // Lines taken off the order (none of them were received; checked above).
            $removed = $existing->keys()->diff($keptIds)->values()->all();
            if ($removed) {
                $purchaseOrder->items()->whereIn('id', $removed)->delete();
            }

            $total = 0.0;
            foreach ($validated['items'] as $line) {
                $inventoryItem = $this->resolveInventoryItem($line, $supplierId, $supplierName, $type);
                $price = isset($line['unit_price']) && $line['unit_price'] !== null ? (float) $line['unit_price'] : (float) $inventoryItem->unit_price;
                if ($price <= 0) {
                    $price = (float) $inventoryItem->unit_price;
                }
                $lineTotal = round((float) $line['quantity'] * $price, 2);
                $total += $lineTotal;
                $payload = [
                    'inventory_item_id' => $inventoryItem->id,
                    'quantity' => $line['quantity'],
                    'unit_price' => $price,
                    'total_price' => $lineTotal,
                ];

                // Lines keep their id so GRNs already made against them stay linked.
                $id = (int) ($line['id'] ?? 0);
                if ($id) {
                    $existing->get($id)->update($payload);
                } else {
                    $purchaseOrder->items()->create($payload);
                }
            }

            $purchaseOrder->update($header + ['total_amount' => round($total, 2)]);
        });

        return response()->json($purchaseOrder->fresh()->load(['supplier', 'items.inventoryItem']));
    }

    /**
     * Lines whose stock item is not of the order's type (a finished product on a raw-material order, or the
     * other way round), keyed like validation errors. Lines with a new typed name become that type, so pass.
     */
    public function wrongTypeErrors(array $lines, string $type): array
    {
        $errors = [];
        foreach ($lines as $index => $line) {
            $item = null;
            if (!empty($line['inventory_item_id'])) {
                $item = InventoryItem::find($line['inventory_item_id']);
            } elseif (($code = strtoupper(trim((string) ($line['item_code'] ?? '')))) !== '') {
                $item = InventoryItem::where('code', $code)->first();
            }
            if ($item && $item->type !== $type) {
                $is = $item->type === 'finished_good' ? 'a finished product' : 'a raw material';
                $errors["items.{$index}.inventory_item_id"] = ["{$item->name} is {$is}, but this order is for " . PurchaseOrder::TYPE_LABELS[$type] . '. Put it on a separate order.'];
            }
        }

        return $errors;
    }

    /** Find the stock item for a PO line, or create it (of the order's type) when a new item name was typed. */
    public function resolveInventoryItem(array $item, int $supplierId, ?string $supplierName, string $type = 'raw_material'): InventoryItem
    {
        if (!empty($item['inventory_item_id'])) {
            return InventoryItem::findOrFail($item['inventory_item_id']);
        }

        $typedName = trim((string) ($item['item_name'] ?? ''));
        $typedCode = strtoupper(trim((string) ($item['item_code'] ?? '')));
        $typedUnit = trim((string) ($item['item_unit'] ?? '')) ?: 'pieces';
        $typedPrice = (float) ($item['unit_price'] ?? 0);

        $inventoryItem = $typedCode !== '' ? InventoryItem::where('code', $typedCode)->first() : null;
        $inventoryItem ??= InventoryItem::where('name', $typedName)->where('type', $type)->first();
        if ($inventoryItem) {
            return $inventoryItem;
        }

        $newCode = $typedCode;
        if ($newCode === '') {
            $newCode = 'PO-' . strtoupper(substr(preg_replace('/[^A-Za-z0-9]/', '', $typedName), 0, 8));
            if (trim($newCode, '-') === 'PO') {
                $newCode = 'PO-ITEM';
            }
        }
        $baseCode = $newCode;
        $suffix = 1;
        while (InventoryItem::where('code', $newCode)->exists()) {
            $newCode = $baseCode . '-' . $suffix++;
        }

        return InventoryItem::create([
            'name' => $typedName,
            'code' => $newCode,
            'description' => 'Auto-created from purchase order item entry.',
            'type' => $type,
            'category' => $type === 'finished_good' ? 'Purchased Products' : 'Purchased Items',
            'unit' => $typedUnit,
            'current_stock' => 0,
            'minimum_stock' => 0,
            'maximum_stock' => null,
            'unit_price' => $typedPrice,
            'purchase_price' => $typedPrice,
            'sell_price' => null,
            'supplier_name' => $supplierName,
            'supplier_id' => $supplierId,
            'location' => 'Main Store',
            'status' => 'active',
        ]);
    }

    /**
     * Remove the specified resource from storage.
     */
    /**
     * Printable purchase order PDF (A4, A5, Letter or dot-matrix paper).
     */
    public function printPdf(Request $request, PurchaseOrder $purchaseOrder): \Symfony\Component\HttpFoundation\Response
    {
        $request->validate(['size' => 'nullable|in:' . implode(',', \App\Services\Purchasing\PurchaseOrderPdf::SIZES)]);
        $purchaseOrder->load(['supplier', 'items.inventoryItem']);
        $size = (string) $request->input('size', 'a4');

        return \App\Services\Purchasing\PurchaseOrderPdf::make($purchaseOrder, $request->user(), $size)
            ->stream("{$purchaseOrder->order_number}_{$size}.pdf");
    }

    public function destroy(PurchaseOrder $purchaseOrder): JsonResponse
    {
        // Deleting the order would take its GRNs with it, without taking their goods out of stock or
        // their amounts off the supplier's balance. Delete the GRNs first.
        $grns = \App\Models\GoodsReceivedNote::where('purchase_order_id', $purchaseOrder->id)->pluck('grn_number');
        if ($grns->isNotEmpty()) {
            return response()->json([
                'message' => "{$purchaseOrder->order_number} has goods received on " . $grns->implode(', ') . ', so it can\'t be deleted. Delete the GRN first.',
                'errors' => ['purchase_order' => ['The order has GRNs.']],
            ], 422);
        }

        $purchaseOrder->delete();

        return response()->json(['message' => 'Purchase order deleted successfully']);
    }
}