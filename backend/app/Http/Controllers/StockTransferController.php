<?php

namespace App\Http\Controllers;

use App\Models\InventoryItem;
use App\Models\Outlet;
use App\Models\StockTransfer;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\ValidationException;

class StockTransferController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $perPage = $request->get('per_page', 15);

        $transfers = StockTransfer::with([
            'inventoryItem:id,name,code,unit',
            'outlet:id,name,code,business_model,franchise_discount,payment_terms,credit_days',
            'transferredByUser:id,name,email',
        ])
            ->orderByDesc('transferred_at')
            ->paginate($perPage);

        $report = StockTransfer::query()
            ->selectRaw('COUNT(*) as total_lines')
            ->selectRaw('COUNT(DISTINCT transfer_reference) as total_invoices')
            ->selectRaw('COUNT(DISTINCT outlet_id) as total_outlets')
            ->selectRaw('COUNT(DISTINCT inventory_item_id) as total_items')
            ->selectRaw('COALESCE(SUM(quantity), 0) as total_quantity')
            ->selectRaw('MAX(transferred_at) as last_transfer_at')
            ->first();

        return response()->json([
            'success' => true,
            'data' => $transfers,
            'report' => $report,
            'message' => 'Stock transfers retrieved successfully',
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $hasMultipleItems = $request->has('items') && is_array($request->items);

        $validator = Validator::make($request->all(), $hasMultipleItems ? [
            'outlet_id' => 'required|exists:outlets,id',
            'notes' => 'nullable|string',
            'items' => 'required|array|min:1',
            'items.*.inventory_item_id' => 'required|exists:inventory_items,id',
            'items.*.quantity' => 'required|numeric|gt:0',
        ] : [
            'inventory_item_id' => 'required|exists:inventory_items,id',
            'outlet_id' => 'required|exists:outlets,id',
            'quantity' => 'required|numeric|gt:0',
            'notes' => 'nullable|string',
        ]);

        if ($validator->fails()) {
            return response()->json([
                'success' => false,
                'message' => 'Validation failed',
                'errors' => $validator->errors(),
            ], 422);
        }

        try {
            $createdTransfers = DB::transaction(function () use ($request, $hasMultipleItems) {
                $transferReference = 'TRF' . now()->format('YmdHis') . strtoupper(substr(md5((string) microtime(true)), 0, 4));
                $lines = $hasMultipleItems
                    ? $request->items
                    : [[
                        'inventory_item_id' => $request->inventory_item_id,
                        'quantity' => $request->quantity,
                    ]];

                $result = [];
                $outlet = Outlet::findOrFail($request->outlet_id);

                foreach ($lines as $index => $line) {
                    $item = InventoryItem::where('id', $line['inventory_item_id'])->lockForUpdate()->firstOrFail();
                    $quantity = (float) $line['quantity'];
                    $currentStock = (float) $item->current_stock;

                    if ($currentStock < $quantity) {
                        throw ValidationException::withMessages([
                            "items.{$index}.quantity" => ["Insufficient stock for {$item->name}"],
                        ]);
                    }

                    $item->current_stock = $currentStock - $quantity;
                    $item->save();

                    // Prices are kept on the line as they were today. A franchise outlet is charged the selling
                    // price less its discount; a company-owned outlet is only valued at the selling price.
                    $sellPrice = (float) $item->sell_price > 0 ? (float) $item->sell_price : (float) $item->unit_price;
                    $unitPrice = $outlet->supplyPrice($sellPrice);

                    $result[] = StockTransfer::create(array_merge(StockTransfer::tracksReceiving() ? ['status' => StockTransfer::PENDING] : [], [
                        'transfer_reference' => $transferReference,
                        'inventory_item_id' => $item->id,
                        'outlet_id' => $request->outlet_id,
                        'quantity' => $quantity,
                        'business_model' => $outlet->business_model,
                        'sell_price' => $sellPrice,
                        'discount_percent' => $outlet->supplyDiscount(),
                        'unit_price' => $unitPrice,
                        'line_total' => round($unitPrice * $quantity, 2),
                        'notes' => $request->notes,
                        'transferred_by' => $request->user()?->id,
                        'transferred_at' => now(),
                    ]));
                }

                return $result;
            });

            $loadedTransfers = collect($createdTransfers)->map(function ($transfer) {
                return $transfer->load([
                    'inventoryItem:id,name,code,unit',
                    'outlet:id,name,code,business_model,franchise_discount,payment_terms,credit_days',
                    'transferredByUser:id,name,email',
                ]);
            })->values();

            return response()->json([
                'success' => true,
                'data' => $hasMultipleItems ? $loadedTransfers : $loadedTransfers->first(),
                'created_count' => $loadedTransfers->count(),
                'transfer_reference' => $loadedTransfers->first()?->transfer_reference,
                'message' => 'Stock transferred successfully',
            ], 201);
        } catch (ValidationException $e) {
            return response()->json([
                'success' => false,
                'message' => 'Validation failed',
                'errors' => $e->errors(),
            ], 422);
        } catch (\Exception $e) {
            return response()->json([
                'success' => false,
                'message' => 'Failed to transfer stock',
                'error' => \App\Support\SafeError::message($e),
            ], 500);
        }
    }

    public function detailsByReference(string $reference): JsonResponse
    {
        $lines = StockTransfer::with([
            'inventoryItem:id,name,code,unit',
            'outlet:id,name,code,business_model,franchise_discount,payment_terms,credit_days',
            'transferredByUser:id,name,email',
        ])
            ->where('transfer_reference', $reference)
            ->orderBy('id')
            ->get();

        if ($lines->isEmpty()) {
            return response()->json([
                'success' => false,
                'message' => 'Transfer record not found',
            ], 404);
        }

        $first = $lines->first();
        $isFranchise = $first->business_model === 'franchise';
        $creditDays = $isFranchise && $first->outlet?->payment_terms === 'credit' ? (int) $first->outlet->credit_days : null;

        return response()->json([
            'success' => true,
            'data' => [
                'transfer_reference' => $reference,
                'transferred_at' => $first->transferred_at,
                'notes' => $first->notes,
                'outlet' => $first->outlet,
                'transferred_by_user' => $first->transferredByUser,
                'total_lines' => $lines->count(),
                'total_quantity' => (float) $lines->sum('quantity'),
                'business_model' => $first->business_model ?? 'company_owned',
                'discount_percent' => (float) $first->discount_percent,
                // Franchise: the amount the outlet owes for this transfer. Company-owned: the stock's value at selling price.
                'total_amount' => round((float) $lines->sum('line_total'), 2),
                'total_at_sell_price' => round((float) $lines->sum(fn ($l) => (float) $l->sell_price * (float) $l->quantity), 2),
                'payment_terms' => $isFranchise ? $first->outlet?->payment_terms : null,
                'due_date' => $creditDays ? $first->transferred_at?->copy()->addDays($creditDays)->toDateString() : null,
                'lines' => $lines,
            ],
            'message' => 'Transfer details retrieved successfully',
        ]);
    }
}
