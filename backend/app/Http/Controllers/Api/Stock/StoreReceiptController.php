<?php

namespace App\Http\Controllers\Api\Stock;

use App\Http\Controllers\Api\Purchasing\GRNController;
use App\Http\Controllers\Controller;
use App\Models\GoodsReceivedNote;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Goods in: GRNs made by purchasing wait here until the store keeper checks the goods.
 * Accepting adds the accepted quantities to stock; sending back returns the GRN to purchasing.
 */
class StoreReceiptController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $request->validate(['status' => 'nullable|in:pending,accepted,rejected,all']);
        $status = (string) $request->input('status', 'pending');

        $grns = GoodsReceivedNote::with(['purchaseOrder.supplier', 'grnItems.purchaseOrderItem.inventoryItem'])
            ->when($status !== 'all', fn ($q) => $q->where('store_status', $status))
            ->orderByRaw("CASE store_status WHEN 'pending' THEN 0 ELSE 1 END")
            ->orderByDesc('received_date')
            ->orderByDesc('id')
            ->limit(300)
            ->get();

        $names = User::whereIn('id', $grns->pluck('store_action_by')->filter()->unique())->pluck('name', 'id');

        return response()->json([
            'data' => $grns->map(fn (GoodsReceivedNote $g) => [
                'id' => $g->id,
                'grn_number' => $g->grn_number,
                'received_date' => optional($g->received_date)->toDateString() ?? (string) $g->received_date,
                'notes' => $g->notes,
                'store_status' => $g->store_status,
                'store_note' => $g->store_note,
                'store_action_at' => $g->store_action_at,
                'store_action_by' => $g->store_action_by ? ($names[$g->store_action_by] ?? null) : null,
                'created_at' => $g->created_at,
                'purchase_order' => [
                    'order_number' => $g->purchaseOrder?->order_number,
                    'supplier' => $g->purchaseOrder?->supplier?->name,
                ],
                'items' => $g->grnItems->map(fn ($i) => [
                    'id' => $i->id,
                    'name' => $i->purchaseOrderItem?->inventoryItem?->name ?? 'Removed item',
                    'code' => $i->purchaseOrderItem?->inventoryItem?->code,
                    'unit' => $i->purchaseOrderItem?->inventoryItem?->unit,
                    'current_stock' => (float) ($i->purchaseOrderItem?->inventoryItem?->current_stock ?? 0),
                    'received_quantity' => (float) $i->received_quantity,
                    'rejected_quantity' => (float) $i->rejected_quantity,
                    'accepted_quantity' => (float) $i->accepted_quantity,
                    'expiry_date' => $i->expiry_date ? (string) $i->expiry_date : null,
                    'quality_status' => $i->quality_status,
                    'remarks' => $i->remarks,
                ])->values(),
            ])->values(),
            'counts' => GoodsReceivedNote::query()->selectRaw('store_status, COUNT(*) n')->groupBy('store_status')->pluck('n', 'store_status'),
        ]);
    }

    public function accept(Request $request, GoodsReceivedNote $grn): JsonResponse
    {
        $validated = $request->validate(['note' => 'nullable|string|max:1000']);

        $result = DB::transaction(function () use ($grn, $validated, $request) {
            $locked = GoodsReceivedNote::whereKey($grn->id)->lockForUpdate()->firstOrFail();
            if ($locked->store_status !== 'pending') {
                return response()->json(['message' => $locked->store_status === 'accepted'
                    ? 'This GRN is already in stock.'
                    : 'This GRN was sent back to purchasing. It comes back here once they correct it.'], 422);
            }

            $locked->load('grnItems.purchaseOrderItem.inventoryItem');
            $commercials = new GRNController();
            foreach ($locked->grnItems as $item) {
                $poItem = $item->purchaseOrderItem;
                $inventory = $poItem?->inventoryItem;
                if (!$inventory) {
                    continue;
                }
                $qty = (float) $item->accepted_quantity;
                if ($qty !== 0.0) {
                    $inventory->increment('current_stock', $qty);
                }
                // Latest purchase price, selling price and expiry come from this delivery.
                $commercials->applyReceiptCommercials($inventory->fresh(), $poItem, $item);
            }

            $locked->update([
                'store_status' => 'accepted',
                'store_action_by' => $request->user()?->id,
                'store_action_at' => now(),
                'store_note' => $validated['note'] ?? null,
            ]);

            return null;
        });

        return $result ?? response()->json(['message' => "{$grn->grn_number} is now in stock."]);
    }

    public function reject(Request $request, GoodsReceivedNote $grn): JsonResponse
    {
        $validated = $request->validate(['note' => 'required|string|max:1000'], [
            'note.required' => 'Say why the GRN is being sent back, so purchasing can fix it.',
        ]);

        if ($grn->store_status !== 'pending') {
            return response()->json(['message' => $grn->store_status === 'accepted'
                ? 'This GRN is already in stock and can\'t be sent back.'
                : 'This GRN has already been sent back.'], 422);
        }

        $grn->update([
            'store_status' => 'rejected',
            'store_action_by' => $request->user()?->id,
            'store_action_at' => now(),
            'store_note' => $validated['note'],
        ]);

        return response()->json(['message' => "{$grn->grn_number} was sent back to purchasing."]);
    }
}
