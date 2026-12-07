<?php

namespace App\Http\Controllers\Api\Purchasing;

use App\Http\Controllers\Controller;
use App\Models\GoodsReceivedNote;
use App\Models\PurchaseOrderItem;
use App\Models\PurchaseOrder;
use App\Services\Purchasing\GrnPaymentService;
use Illuminate\Http\Request;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;

class GRNController extends Controller
{
    /**
     * Display a listing of the resource.
     */
    public function index(Request $request): JsonResponse
    {
        $query = GoodsReceivedNote::with(['purchaseOrder.supplier', 'purchaseOrder.items.inventoryItem', 'grnItems.purchaseOrderItem.inventoryItem', 'payments.requester:id,name', 'payments.decider:id,name'])
            ->withSum(['payments as pending_payment_amount' => fn ($q) => $q->where('status', 'pending')], 'amount');

        $grns = $query->get();

        return response()->json($grns);
    }

    /**
     * Store a newly created resource in storage.
     */
    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate($this->headerRules() + [
            'purchase_order_id' => 'required|exists:purchase_orders,id',
            'items' => 'required|array',
            'items.*.purchase_order_item_id' => 'required|exists:purchase_order_items,id',
            'items.*.received_quantity' => 'required|numeric|min:0',
            'items.*.accepted_quantity' => 'nullable|numeric|min:0',
            'items.*.rejected_quantity' => 'nullable|numeric|min:0',
            'items.*.purchase_price' => 'nullable|numeric|min:0',
            'items.*.sell_price' => 'nullable|numeric|min:0',
            'items.*.expiry_date' => 'nullable|date',
            'items.*.remarks' => 'nullable|string',
            'items.*.quality_status' => 'nullable|in:pending,accepted,rejected,partial',
        ]);

        return $this->createGrn($validated, $request->user()?->id);
    }

    /**
     * Receive goods that came without a purchase order (a cash buy, a walk-in supplier, an urgent top-up).
     *
     * A purchase order marked as a direct purchase is made behind the GRN in the same save, with each line
     * ordered at exactly what was accepted. Everything after that (the store accepting the goods, payments
     * and their approval, the supplier balance, the ledger and reports) works as it does for ordered goods.
     */
    public function storeDirect(Request $request): JsonResponse
    {
        $validated = $request->validate($this->headerRules() + [
            'supplier_id' => 'required|exists:suppliers,id',
            'purchase_type' => 'nullable|in:' . implode(',', PurchaseOrder::TYPES),
            'items' => 'required|array|min:1',
            'items.*.inventory_item_id' => 'nullable|exists:inventory_items,id',
            'items.*.item_name' => 'nullable|string|max:255',
            'items.*.item_code' => 'nullable|string|max:100',
            'items.*.item_unit' => 'nullable|string|max:50',
            'items.*.received_quantity' => 'required|numeric|min:0.01',
            'items.*.rejected_quantity' => 'nullable|numeric|min:0',
            'items.*.purchase_price' => 'required|numeric|min:0',
            'items.*.sell_price' => 'nullable|numeric|min:0',
            'items.*.expiry_date' => 'nullable|date',
            'items.*.remarks' => 'nullable|string',
            'items.*.quality_status' => 'nullable|in:pending,accepted,rejected,partial',
        ]);

        $type = $validated['purchase_type'] ?? 'raw_material';
        $errors = [];
        $seen = [];
        foreach ($validated['items'] as $index => $line) {
            $name = trim((string) ($line['item_name'] ?? ''));
            if (empty($line['inventory_item_id']) && $name === '') {
                $errors["items.{$index}.item_name"] = ['Pick an item or type a new item name.'];
                continue;
            }
            if ((float) ($line['rejected_quantity'] ?? 0) - (float) $line['received_quantity'] > 0.00001) {
                $errors["items.{$index}.rejected_quantity"] = ['More was rejected than was received.'];
            }
            $key = !empty($line['inventory_item_id']) ? 'id:' . (int) $line['inventory_item_id'] : 'name:' . strtolower($name);
            if (isset($seen[$key])) {
                $errors["items.{$index}.inventory_item_id"] = ['This item is already on the GRN. Change the quantity on the first line instead.'];
            }
            $seen[$key] = true;
        }
        $orders = app(PurchaseOrderController::class);
        $errors += $orders->wrongTypeErrors($validated['items'], $type);
        if ($errors) {
            return response()->json(['message' => collect($errors)->flatten()->first(), 'errors' => $errors], 422);
        }

        $supplierId = (int) $validated['supplier_id'];
        $supplierName = optional(\App\Models\Supplier::find($supplierId))->name;

        DB::beginTransaction();
        try {
            $order = PurchaseOrder::create([
                'supplier_id' => $supplierId,
                'purchase_type' => $type,
                'source' => PurchaseOrder::SOURCE_DIRECT_GRN,
                'order_date' => $validated['received_date'],
                'expected_delivery_date' => $validated['received_date'],
                'status' => 'approved',
                'total_amount' => 0,
                'notes' => 'Direct purchase: goods received without a purchase order.',
            ]);

            $lines = [];
            foreach ($validated['items'] as $line) {
                $item = $orders->resolveInventoryItem($line + ['unit_price' => $line['purchase_price']], $supplierId, $supplierName, $type);
                $received = (float) $line['received_quantity'];
                $rejected = min((float) ($line['rejected_quantity'] ?? 0), $received);
                $accepted = round($received - $rejected, 2);
                $price = (float) $line['purchase_price'];
                $orderLine = $order->items()->create([
                    'inventory_item_id' => $item->id,
                    'quantity' => $accepted,
                    'unit_price' => $price,
                    'total_price' => round($accepted * $price, 2),
                    'received_quantity' => 0,
                ]);
                $lines[] = [
                    'purchase_order_item_id' => $orderLine->id,
                    'received_quantity' => $received,
                    'accepted_quantity' => $accepted,
                    'rejected_quantity' => $rejected,
                    'purchase_price' => $price,
                    'sell_price' => $line['sell_price'] ?? null,
                    'expiry_date' => $line['expiry_date'] ?? null,
                    'remarks' => $line['remarks'] ?? null,
                    'quality_status' => $line['quality_status'] ?? 'pending',
                ];
            }

            $header = collect($validated)->except(['supplier_id', 'purchase_type', 'items'])->all();
            $response = $this->createGrn($header + ['purchase_order_id' => $order->id, 'items' => $lines], $request->user()?->id);
            if ($response->getStatusCode() >= 400) {
                DB::rollBack();

                return $response;
            }
            DB::commit();

            return $response;
        } catch (\Throwable $e) {
            DB::rollBack();
            throw $e;
        }
    }

    /** Rules shared by a GRN against an order and a direct one: dates, notes, discount and payment. */
    private function headerRules(): array
    {
        return [
            'received_date' => 'required|date',
            'notes' => 'nullable|string',
            'discount_amount' => 'nullable|numeric|min:0',
            'payment_timing' => 'required|in:post_payment,on_time',
            'payment_type' => 'nullable|string|max:120',
            'payment_company_id' => 'nullable|integer|exists:companies,id',
            'payment_reference' => 'nullable|string|max:255',
            'paid_amount' => 'nullable|numeric|min:0',
            'payment_breakdown' => 'nullable|array',
            'payment_breakdown.*.payment_type' => 'required_with:payment_breakdown|in:cash,bank_transfer,bank_deposit,cheque,party_cheque,card',
            'payment_breakdown.*.amount' => 'required_with:payment_breakdown|numeric|min:0.01',
            'payment_breakdown.*.company_id' => 'nullable|integer|exists:companies,id',
            'payment_breakdown.*.bank_account_id' => 'nullable|integer|exists:company_bank_accounts,id',
            'payment_breakdown.*.reference' => 'nullable|string|max:255',
        ];
    }

    /** Save a validated GRN against its purchase order: lines, payments and the supplier balance. */
    private function createGrn(array $validated, ?int $userId): JsonResponse
    {
        /** @var PurchaseOrder $purchaseOrder */
        $purchaseOrder = PurchaseOrder::with('items')->findOrFail($validated['purchase_order_id']);
        $allowedPoItemIds = $purchaseOrder->items->pluck('id')->all();
        foreach ($validated['items'] as $line) {
            if (!in_array((int) $line['purchase_order_item_id'], $allowedPoItemIds, true)) {
                return response()->json([
                    'message' => 'Validation failed',
                    'errors' => [
                        'items' => ['One or more items do not belong to the selected purchase order.'],
                    ],
                ], 422);
            }
        }

        $amounts = $this->calculateFinancials($validated['items'], $purchaseOrder, (float) ($validated['discount_amount'] ?? 0));
        $paymentTiming = (string) ($validated['payment_timing'] ?? 'post_payment');
        $paymentBreakdown = [];
        if ($paymentTiming === 'on_time') {
            $paymentBreakdown = collect($validated['payment_breakdown'] ?? [])->map(function ($line) {
                return [
                    'payment_type' => (string) ($line['payment_type'] ?? ''),
                    'amount' => round((float) ($line['amount'] ?? 0), 2),
                    'company_id' => isset($line['company_id']) && $line['company_id'] !== null ? (int) $line['company_id'] : null,
                    'bank_account_id' => isset($line['bank_account_id']) && $line['bank_account_id'] !== null ? (int) $line['bank_account_id'] : null,
                    'reference' => isset($line['reference']) ? trim((string) $line['reference']) : null,
                ];
            })->filter(fn ($line) => (float) ($line['amount'] ?? 0) > 0)->values()->all();
        }

        $inputPaidAmount = !empty($paymentBreakdown)
            ? (float) collect($paymentBreakdown)->sum('amount')
            : (float) ($validated['paid_amount'] ?? 0);

        if ($paymentTiming === 'on_time' && $inputPaidAmount <= 0) {
            return response()->json([
                'message' => 'Validation failed',
                'errors' => [
                    'paid_amount' => ['Paid amount must be greater than zero for on-time payment.'],
                ],
            ], 422);
        }

        if ($paymentTiming === 'on_time' && empty($paymentBreakdown)) {
            if (empty($validated['payment_type'])) {
                return response()->json([
                    'message' => 'Validation failed',
                    'errors' => [
                        'payment_type' => ['Payment type is required for on-time payment.'],
                    ],
                ], 422);
            }

            if (empty(trim((string) ($validated['payment_reference'] ?? '')))) {
                return response()->json([
                    'message' => 'Validation failed',
                    'errors' => [
                        'payment_reference' => ['Payment reference is required for on-time payment.'],
                    ],
                ], 422);
            }

            if ((int) ($validated['payment_company_id'] ?? 0) <= 0) {
                return response()->json([
                    'message' => 'Validation failed',
                    'errors' => [
                        'payment_company_id' => ['Select a company account for on-time payment.'],
                    ],
                ], 422);
            }
        }

        $normalizedPaidAmount = min(max($inputPaidAmount, 0), $amounts['net_amount']);
        if ($paymentTiming === 'on_time' && $inputPaidAmount - $amounts['net_amount'] > 0.004) {
            return response()->json([
                'message' => 'The payment is more than the GRN total of LKR ' . number_format($amounts['net_amount'], 2) . '.',
                'errors' => ['paid_amount' => ['The payment can\'t be more than the GRN total.']],
            ], 422);
        }
        // Nothing is paid until the main account approves the payment.
        $paymentStatus = $amounts['net_amount'] <= 0 ? 'paid' : 'unpaid';
        $singlePaymentType = $paymentTiming === 'on_time' ? ($validated['payment_type'] ?? null) : null;
        $singlePaymentCompanyId = $paymentTiming === 'on_time' ? (int) ($validated['payment_company_id'] ?? 0) : null;
        $singlePaymentReference = $paymentTiming === 'on_time' ? ($validated['payment_reference'] ?? null) : null;
        $paymentType = null;
        $paymentCompanyId = null;
        $paymentReference = null;
        if ($paymentTiming === 'on_time') {
            if (!empty($paymentBreakdown)) {
                if (count($paymentBreakdown) === 1) {
                    $paymentType = $paymentBreakdown[0]['payment_type'];
                    $paymentCompanyId = $paymentBreakdown[0]['company_id'];
                    $paymentReference = $paymentBreakdown[0]['reference'];
                } else {
                    $paymentType = 'mixed';
                    $paymentReference = 'Multiple payment methods';
                }
            } else {
                $paymentType = $singlePaymentType;
                $paymentCompanyId = $singlePaymentCompanyId > 0 ? $singlePaymentCompanyId : null;
                $paymentReference = $singlePaymentReference;
            }
        }

        $grn = DB::transaction(function () use ($validated, $amounts, $normalizedPaidAmount, $paymentStatus, $paymentTiming, $paymentType, $paymentCompanyId, $paymentReference, $paymentBreakdown, $userId) {
            $grn = GoodsReceivedNote::create([
                'purchase_order_id' => $validated['purchase_order_id'],
                'received_date' => $validated['received_date'],
                'notes' => $validated['notes'] ?? null,
                'status' => 'received',
                // Stock is added only when the store keeper accepts this GRN (Stock › Goods in).
                'store_status' => 'pending',
                'total_amount' => $amounts['total_amount'],
                'discount_amount' => $amounts['discount_amount'],
                'net_amount' => $amounts['net_amount'],
                'payment_status' => $paymentStatus,
                'payment_timing' => $paymentTiming,
                'payment_type' => $paymentType,
                'payment_company_id' => $paymentCompanyId,
                'payment_breakdown' => $paymentTiming === 'on_time' ? $paymentBreakdown : null,
                'payment_reference' => $paymentReference,
                'paid_amount' => 0,
                'paid_at' => null,
                'payment_note' => null,
            ]);

            // Create GRN items
            foreach ($validated['items'] as $itemData) {
                $grn->grnItems()->create([
                    'purchase_order_item_id' => $itemData['purchase_order_item_id'],
                    'received_quantity' => $itemData['received_quantity'],
                    'accepted_quantity' => $itemData['accepted_quantity'] ?? $itemData['received_quantity'],
                    'rejected_quantity' => $itemData['rejected_quantity'] ?? 0,
                    'purchase_price' => $itemData['purchase_price'] ?? null,
                    'sell_price' => $itemData['sell_price'] ?? null,
                    'expiry_date' => $itemData['expiry_date'] ?? null,
                    'remarks' => $itemData['remarks'] ?? null,
                    'quality_status' => $itemData['quality_status'] ?? 'pending',
                ]);
            }

            // Record what purchasing received against the PO. Stock itself is added when the store accepts.
            $grnItems = $grn->grnItems()->with('purchaseOrderItem')->get();
            foreach ($grnItems as $grnItem) {
                $acceptedQty = (float) $grnItem->accepted_quantity;
                $purchaseOrderItem = $grnItem->purchaseOrderItem;
                if ($purchaseOrderItem && $acceptedQty !== 0.0) {
                    $purchaseOrderItem->increment('received_quantity', $acceptedQty);
                }
            }

            if ($paymentTiming === 'on_time' && $normalizedPaidAmount > 0) {
                $this->raiseOnTimePayments($grn, $paymentBreakdown, [
                    'payment_type' => $paymentType,
                    'amount' => $normalizedPaidAmount,
                    'company_id' => $paymentCompanyId,
                    'reference' => $paymentReference,
                ], $userId);
            }

            $pendingAmount = $this->calculatePendingAmount((float) $amounts['net_amount'], 0);
            $this->syncSupplierOutstandingByPurchaseOrder((int) $validated['purchase_order_id'], 0, $pendingAmount);
            $this->syncPurchaseOrderStatusAndTotals((int) $validated['purchase_order_id']);

            return $grn;
        });

        return response()->json($this->withPayments($grn->load(['purchaseOrder.supplier', 'purchaseOrder.items.inventoryItem', 'grnItems.purchaseOrderItem.inventoryItem'])), 201);
    }

    /**
     * Display the specified resource.
     */
    public function show(GoodsReceivedNote $grn): JsonResponse
    {
        return response()->json($this->withPayments($grn->load(['purchaseOrder.supplier', 'purchaseOrder.items.inventoryItem', 'grnItems.purchaseOrderItem.inventoryItem'])));
    }

    /**
     * Update the specified resource in storage.
     */
    public function update(Request $request, GoodsReceivedNote $grn): JsonResponse
    {
        $validated = $request->validate([
            'received_date' => 'sometimes|required|date',
            'notes' => 'nullable|string',
            'status' => 'sometimes|required|in:draft,received,inspected,approved,rejected',
            'discount_amount' => 'nullable|numeric|min:0',
            'payment_timing' => 'sometimes|required|in:post_payment,on_time',
            'payment_type' => 'nullable|required_if:payment_timing,on_time|string|max:120',
            'payment_company_id' => 'nullable|integer|exists:companies,id',
            'payment_reference' => 'nullable|required_if:payment_timing,on_time|string|max:255',
            'paid_amount' => 'nullable|required_if:payment_timing,on_time|numeric|min:0',
            'payment_breakdown' => 'nullable|array',
            'payment_breakdown.*.payment_type' => 'required_with:payment_breakdown|in:cash,bank_transfer,bank_deposit,cheque,party_cheque,card',
            'payment_breakdown.*.amount' => 'required_with:payment_breakdown|numeric|min:0.01',
            'payment_breakdown.*.company_id' => 'nullable|integer|exists:companies,id',
            'payment_breakdown.*.bank_account_id' => 'nullable|integer|exists:company_bank_accounts,id',
            'payment_breakdown.*.reference' => 'nullable|string|max:255',
            'items' => 'sometimes|array',
            'items.*.purchase_order_item_id' => 'required_with:items|exists:purchase_order_items,id',
            'items.*.received_quantity' => 'required_with:items|numeric|min:0',
            'items.*.accepted_quantity' => 'nullable|numeric|min:0',
            'items.*.rejected_quantity' => 'nullable|numeric|min:0',
            'items.*.purchase_price' => 'nullable|numeric|min:0',
            'items.*.sell_price' => 'nullable|numeric|min:0',
            'items.*.expiry_date' => 'nullable|date',
            'items.*.remarks' => 'nullable|string',
            'items.*.quality_status' => 'nullable|in:pending,accepted,rejected,partial',
        ]);

        if (isset($validated['items'])) {
            $purchaseOrderId = (int) ($grn->purchase_order_id);
            if (isset($validated['purchase_order_id'])) {
                $purchaseOrderId = (int) $validated['purchase_order_id'];
            }

            /** @var PurchaseOrder $purchaseOrder */
            $purchaseOrder = PurchaseOrder::with('items')->findOrFail($purchaseOrderId);
            $allowedPoItemIds = $purchaseOrder->items->pluck('id')->all();
            foreach ($validated['items'] as $line) {
                if (!in_array((int) $line['purchase_order_item_id'], $allowedPoItemIds, true)) {
                    return response()->json([
                        'message' => 'Validation failed',
                        'errors' => [
                            'items' => ['One or more items do not belong to the selected purchase order.'],
                        ],
                    ], 422);
                }
            }
        }

        if (isset($validated['items']) && $grn->store_status === 'accepted') {
            $before = $grn->grnItems()->pluck('accepted_quantity', 'purchase_order_item_id');
            foreach ($validated['items'] as $line) {
                $newAccepted = (float) ($line['accepted_quantity'] ?? $line['received_quantity']);
                if (abs($newAccepted - (float) ($before[(int) $line['purchase_order_item_id']] ?? 0)) > 0.00001) {
                    return response()->json([
                        'message' => 'The store has already put this GRN into stock, so its quantities can\'t be changed here. Ask the store keeper to adjust the stock.',
                        'errors' => ['items' => ['Quantities are locked after the store accepts the GRN.']],
                    ], 422);
                }
            }
        }

        if (($validated['payment_timing'] ?? ($grn->payment_timing ?? 'post_payment')) === 'on_time' && array_key_exists('paid_amount', $validated) && (float) ($validated['paid_amount'] ?? 0) <= 0) {
            return response()->json([
                'message' => 'Validation failed',
                'errors' => [
                    'paid_amount' => ['Paid amount must be greater than zero for on-time payment.'],
                ],
            ], 422);
        }

        DB::transaction(function () use (&$grn, $validated) {
            $oldGrnItems = $grn->grnItems()->get()->keyBy('purchase_order_item_id');
            $oldPendingAmount = $this->calculatePendingAmount((float) $grn->net_amount, (float) $grn->paid_amount);

            $discountAmount = array_key_exists('discount_amount', $validated)
                ? (float) $validated['discount_amount']
                : (float) $grn->discount_amount;

            $newTotalAmount = (float) $grn->total_amount;
            if (isset($validated['items'])) {
                $poForTotals = PurchaseOrder::with('items')->findOrFail((int) $grn->purchase_order_id);
                $financials = $this->calculateFinancials($validated['items'], $poForTotals, $discountAmount);
                $newTotalAmount = $financials['total_amount'];
                $discountAmount = $financials['discount_amount'];
            } else {
                $discountAmount = min(max($discountAmount, 0), $newTotalAmount);
            }

            $newNetAmount = round(max($newTotalAmount - $discountAmount, 0), 2);
            $incomingPaymentTiming = $validated['payment_timing'] ?? $grn->payment_timing ?? 'post_payment';
            // Approved payments are money already gone; an edit can't change them.
            $normalizedPaidAmount = (float) $grn->paid_amount;
            if ($normalizedPaidAmount - $newNetAmount > 0.004) {
                throw \Illuminate\Validation\ValidationException::withMessages([
                    'items' => ['LKR ' . number_format($normalizedPaidAmount, 2) . ' was already paid for this GRN, so its total can\'t go below that.'],
                ]);
            }
            $paymentStatus = $newNetAmount <= 0
                ? 'paid'
                : ($normalizedPaidAmount <= 0
                    ? 'unpaid'
                    : ($normalizedPaidAmount >= $newNetAmount ? 'paid' : 'partial'));
            $paidAt = $normalizedPaidAmount > 0
                ? ($grn->paid_at ?? now())
                : null;
            $newPendingAmount = $this->calculatePendingAmount((float) $newNetAmount, (float) $normalizedPaidAmount);

            // Update GRN header
            $grn->update([
                'received_date' => $validated['received_date'] ?? $grn->received_date,
                'notes' => $validated['notes'] ?? $grn->notes,
                'status' => $validated['status'] ?? $grn->status,
                'total_amount' => $newTotalAmount,
                'discount_amount' => $discountAmount,
                'net_amount' => $newNetAmount,
                'payment_timing' => $incomingPaymentTiming,
                'payment_type' => $incomingPaymentTiming === 'on_time'
                    ? ($validated['payment_type'] ?? $grn->payment_type)
                    : null,
                'payment_company_id' => $incomingPaymentTiming === 'on_time'
                    ? ($validated['payment_company_id'] ?? $grn->payment_company_id)
                    : null,
                'payment_breakdown' => $incomingPaymentTiming === 'on_time'
                    ? ($validated['payment_breakdown'] ?? $grn->payment_breakdown)
                    : null,
                'payment_reference' => $incomingPaymentTiming === 'on_time'
                    ? ($validated['payment_reference'] ?? $grn->payment_reference)
                    : null,
                'paid_amount' => $normalizedPaidAmount,
                'payment_status' => $paymentStatus,
                'paid_at' => $paidAt,
            ]);

            // On-time payments still waiting for approval follow the edited payment details.
            if (array_key_exists('payment_timing', $validated) || array_key_exists('paid_amount', $validated) || array_key_exists('payment_breakdown', $validated)) {
                // The form sends the whole on-time amount; the part already approved is not asked for again.
                $grn->payments()->where('status', 'pending')->where('source', 'on_time')->delete();
                $requested = array_key_exists('paid_amount', $validated) ? (float) $validated['paid_amount'] : 0;
                $requested -= (float) $grn->payments()->where('status', 'approved')->where('source', 'on_time')->sum('amount');
                $requested = round(min($requested, max($newNetAmount - $normalizedPaidAmount - (float) $grn->payments()->where('status', 'pending')->sum('amount'), 0)), 2);
                if ($incomingPaymentTiming === 'on_time' && $requested > 0) {
                    $this->raiseOnTimePayments($grn->fresh(), $validated['payment_breakdown'] ?? [], [
                        'payment_type' => $validated['payment_type'] ?? $grn->payment_type,
                        'amount' => $requested,
                        'company_id' => $validated['payment_company_id'] ?? $grn->payment_company_id,
                        'reference' => $validated['payment_reference'] ?? $grn->payment_reference,
                    ], request()->user()?->id);
                }
            }

            $this->syncSupplierOutstandingByPurchaseOrder((int) $grn->purchase_order_id, $oldPendingAmount, $newPendingAmount);

            if (!isset($validated['items'])) {
                return;
            }

            // Delete and recreate GRN lines
            $grn->grnItems()->delete();
            foreach ($validated['items'] as $itemData) {
                $grn->grnItems()->create([
                    'purchase_order_item_id' => $itemData['purchase_order_item_id'],
                    'received_quantity' => $itemData['received_quantity'],
                    'accepted_quantity' => $itemData['accepted_quantity'] ?? $itemData['received_quantity'],
                    'rejected_quantity' => $itemData['rejected_quantity'] ?? 0,
                    'purchase_price' => $itemData['purchase_price'] ?? null,
                    'sell_price' => $itemData['sell_price'] ?? null,
                    'expiry_date' => $itemData['expiry_date'] ?? null,
                    'remarks' => $itemData['remarks'] ?? null,
                    'quality_status' => $itemData['quality_status'] ?? 'pending',
                ]);
            }

            $newGrnItems = $grn->grnItems()->with('purchaseOrderItem.inventoryItem')->get()->keyBy('purchase_order_item_id');

            $allPoItemIds = $oldGrnItems->keys()->merge($newGrnItems->keys())->unique();
            foreach ($allPoItemIds as $poItemId) {
                $oldAccepted = (float) optional($oldGrnItems->get($poItemId))->accepted_quantity;
                $newAccepted = (float) optional($newGrnItems->get($poItemId))->accepted_quantity;
                $diff = $newAccepted - $oldAccepted;

                $purchaseOrderItem = PurchaseOrderItem::with('inventoryItem')->find($poItemId);
                if (!$purchaseOrderItem) {
                    continue;
                }

                if ($diff !== 0.0) {
                    $purchaseOrderItem->increment('received_quantity', $diff);
                }

                // Prices and expiry follow the GRN once it is in stock.
                $newLine = $newGrnItems->get($poItemId);
                if ($grn->store_status === 'accepted' && $newLine && $purchaseOrderItem->inventoryItem) {
                    $this->applyReceiptCommercials($purchaseOrderItem->inventoryItem, $purchaseOrderItem, $newLine);
                }
            }

            // A GRN the store sent back goes to the store again after it is corrected.
            if ($grn->store_status === 'rejected') {
                $grn->update(['store_status' => 'pending']);
            }

            // A direct purchase's order is only what was accepted, so it follows the edited GRN.
            if (PurchaseOrder::whereKey($grn->purchase_order_id)->where('source', PurchaseOrder::SOURCE_DIRECT_GRN)->exists()) {
                foreach ($newGrnItems as $poItemId => $line) {
                    $price = (float) ($line->purchase_price ?? 0);
                    PurchaseOrderItem::whereKey($poItemId)->update(array_filter([
                        'quantity' => (float) $line->accepted_quantity,
                        'unit_price' => $price > 0 ? $price : null,
                    ], fn ($v) => $v !== null));
                }
            }

            $this->syncPurchaseOrderStatusAndTotals((int) $grn->purchase_order_id);

            $grn = $grn->fresh();
        });

        return response()->json($this->withPayments($grn->load(['purchaseOrder.supplier', 'purchaseOrder.items.inventoryItem', 'grnItems.purchaseOrderItem.inventoryItem'])));
    }

    public function recordPayment(Request $request, GoodsReceivedNote $grn): JsonResponse
    {
        $validated = $request->validate([
            'paid_amount' => 'required|numeric|min:0.01',
            'payment_type' => 'required|in:cash,bank_transfer,bank_deposit,cheque,party_cheque,card',
            'payment_company_id' => 'nullable|integer|exists:companies,id',
            'payment_reference' => 'nullable|string|max:255',
            'bank_account_id' => 'nullable|integer|exists:company_bank_accounts,id',
            'bank_name' => 'nullable|string|max:255',
            'cheque_number' => 'nullable|string|max:120',
            'cheque_date' => 'nullable|date',
            'payment_note' => 'nullable|string',
            'paid_at' => 'nullable|date',
        ]);

        if (in_array(($validated['payment_type'] ?? ''), ['cheque', 'party_cheque'], true)) {
            if (empty($validated['bank_name']) || empty($validated['cheque_number']) || empty($validated['cheque_date'])) {
                return response()->json([
                    'message' => 'Validation failed',
                    'errors' => [
                        'payment_type' => ['Bank name, cheque number, and cheque date are required for cheque-based payments.'],
                    ],
                ], 422);
            }
        }

        if (in_array(($validated['payment_type'] ?? ''), ['bank_transfer', 'bank_deposit'], true)) {
            if (empty($validated['bank_account_id']) || empty($validated['payment_reference'])) {
                return response()->json([
                    'message' => 'Validation failed',
                    'errors' => [
                        'payment_type' => ['Bank account and payment reference are required for bank transfer/deposit payments.'],
                    ],
                ], 422);
            }
        }

        if (in_array(($validated['payment_type'] ?? ''), ['cash', 'cheque', 'party_cheque', 'card'], true)) {
            if (empty($validated['payment_company_id'])) {
                return response()->json([
                    'message' => 'Validation failed',
                    'errors' => [
                        'payment_company_id' => ['Select a company account for this payment type.'],
                    ],
                ], 422);
            }
        }

        if ($grn->store_status === 'rejected') {
            return response()->json([
                'message' => 'The store sent this GRN back to purchasing. Pay it after it is corrected.',
                'errors' => ['grn' => ['The store sent this GRN back.']],
            ], 422);
        }

        $payment = DB::transaction(fn () => app(GrnPaymentService::class)->raise($grn, [
            'payment_type' => $validated['payment_type'],
            'amount' => $validated['paid_amount'],
            'company_id' => $validated['payment_company_id'] ?? null,
            'bank_account_id' => $validated['bank_account_id'] ?? null,
            'reference' => $validated['payment_reference'] ?? null,
            'bank_name' => $validated['bank_name'] ?? null,
            'cheque_number' => $validated['cheque_number'] ?? null,
            'cheque_date' => $validated['cheque_date'] ?? null,
            'payment_date' => $validated['paid_at'] ?? null,
            'note' => $validated['payment_note'] ?? null,
        ], 'settlement', $request->user()?->id));

        return response()->json([
            'message' => "Payment {$payment->payment_number} of LKR " . number_format((float) $payment->amount, 2) . ' was sent to the main account for approval. The money goes out when it is approved.',
            'payment' => $payment,
            'grn' => $this->withPayments($grn->fresh()->load(['purchaseOrder.supplier', 'purchaseOrder.items.inventoryItem', 'grnItems.purchaseOrderItem.inventoryItem'])),
        ], 201);
    }

    /**
     * Remove the specified resource from storage.
     */
    public function destroy(GoodsReceivedNote $grn): JsonResponse
    {
        if ((float) $grn->paid_amount > 0) {
            return response()->json([
                'message' => 'LKR ' . number_format((float) $grn->paid_amount, 2) . ' was already paid to the supplier for ' . $grn->grn_number . ', so it can\'t be deleted. Payments are part of the accounts record.',
            ], 422);
        }

        // Deleting a GRN takes its goods back out of stock. If some of them were already used (in production,
        // packing or sales), the stock would go below zero, so the GRN stays and the reason is explained.
        if ($grn->store_status === 'accepted') {
            $grn->load(['grnItems.purchaseOrderItem.inventoryItem']);
            $used = [];
            foreach ($grn->grnItems as $grnItem) {
                $item = $grnItem->purchaseOrderItem?->inventoryItem;
                $qty = (float) $grnItem->accepted_quantity;
                $inStock = (float) ($item?->current_stock ?? 0);
                if ($item && $qty > 0 && $inStock + 0.0001 < $qty) {
                    $unit = $item->unit ? " {$item->unit}" : '';
                    $used[] = "{$item->name}: " . rtrim(rtrim(number_format($qty, 3, '.', ''), '0'), '.') . "{$unit} received, only " . rtrim(rtrim(number_format(max($inStock, 0), 3, '.', ''), '0'), '.') . "{$unit} still in stock";
                }
            }
            if ($used) {
                return response()->json([
                    'message' => "{$grn->grn_number} can't be deleted because some of its goods have already been used. " . implode('; ', $used) . '. If the GRN was wrong, record a stock adjustment or a supplier return instead.',
                    'errors' => ['grn' => $used],
                ], 422);
            }
        }

        DB::transaction(function () use ($grn) {
            $pendingAmount = $this->calculatePendingAmount((float) $grn->net_amount, (float) $grn->paid_amount);

            // Load GRN with relationships if not already loaded
            $grn->load(['grnItems.purchaseOrderItem.inventoryItem']);

            // Reverse inventory stock updates and PO received quantities
            foreach ($grn->grnItems as $grnItem) {
                $acceptedQty = (float) $grnItem->accepted_quantity;
                $purchaseOrderItem = $grnItem->purchaseOrderItem;
                $inventoryItem = $purchaseOrderItem?->inventoryItem;

                if ($grn->store_status === 'accepted' && $inventoryItem && $acceptedQty !== 0.0) {
                    \App\Support\StockShortage::check((int) $inventoryItem->id, (string) $inventoryItem->name, $acceptedQty, (float) $inventoryItem->current_stock, 'GRN ' . $grn->grn_number . ' deleted');
                    $inventoryItem->decrement('current_stock', $acceptedQty);
                }

                if ($purchaseOrderItem && $acceptedQty !== 0.0) {
                    $purchaseOrderItem->decrement('received_quantity', $acceptedQty);
                }
            }

            $this->syncSupplierOutstandingByPurchaseOrder((int) $grn->purchase_order_id, $pendingAmount, 0);
            $this->syncPurchaseOrderStatusAndTotals((int) $grn->purchase_order_id);

            $orderId = (int) $grn->purchase_order_id;
            $grn->delete();

            // A direct purchase's order existed only for this GRN, so it goes with it.
            $order = PurchaseOrder::find($orderId);
            if ($order && $order->isDirectPurchase() && !GoodsReceivedNote::where('purchase_order_id', $orderId)->exists()) {
                $order->items()->delete();
                $order->delete();
            }
        });

        return response()->json(['message' => 'GRN deleted successfully']);
    }

    public function applyReceiptCommercials($inventoryItem, ?PurchaseOrderItem $purchaseOrderItem, $grnItem): void
    {
        $existingUnit = (float) ($inventoryItem->unit_price ?? 0);
        $existingPurchase = (float) ($inventoryItem->purchase_price ?? 0);
        $existingSell = (float) ($inventoryItem->sell_price ?? 0);
        $poUnit = (float) ($purchaseOrderItem?->unit_price ?? 0);
        $grnPurchase = $grnItem->purchase_price !== null ? (float) $grnItem->purchase_price : null;
        $grnSell = $grnItem->sell_price !== null ? (float) $grnItem->sell_price : null;

        $resolvedPurchase = $grnPurchase;
        if ($resolvedPurchase === null || $resolvedPurchase <= 0) {
            $resolvedPurchase = $poUnit > 0 ? $poUnit : ($existingPurchase > 0 ? $existingPurchase : $existingUnit);
        }

        $resolvedUnit = $resolvedPurchase > 0 ? $resolvedPurchase : ($existingUnit > 0 ? $existingUnit : $poUnit);
        // A selling price left empty or at 0 on the GRN keeps the item's current price; it never wipes it.
        $resolvedSell = $grnSell !== null && $grnSell > 0 ? $grnSell : $existingSell;

        $updatePayload = [
            'unit_price' => $resolvedUnit,
            'purchase_price' => $resolvedPurchase,
            'sell_price' => $resolvedSell,
        ];

        if (!empty($grnItem->expiry_date)) {
            $updatePayload['expiry_date'] = $grnItem->expiry_date;
        }

        $inventoryItem->update($updatePayload);
    }

    private function calculateFinancials(array $lines, PurchaseOrder $purchaseOrder, float $discountAmount): array
    {
        $purchaseOrderItems = $purchaseOrder->items->keyBy('id');
        $totalAmount = 0;

        foreach ($lines as $line) {
            $acceptedQty = (float) ($line['accepted_quantity'] ?? $line['received_quantity'] ?? 0);
            $itemId = (int) ($line['purchase_order_item_id'] ?? 0);
            $purchasePrice = array_key_exists('purchase_price', $line) && $line['purchase_price'] !== null
                ? (float) $line['purchase_price']
                : (float) optional($purchaseOrderItems->get($itemId))->unit_price;

            $totalAmount += max($acceptedQty, 0) * max($purchasePrice, 0);
        }

        $totalAmount = round($totalAmount, 2);
        $discountAmount = round(min(max($discountAmount, 0), $totalAmount), 2);
        $netAmount = round(max($totalAmount - $discountAmount, 0), 2);

        return [
            'total_amount' => $totalAmount,
            'discount_amount' => $discountAmount,
            'net_amount' => $netAmount,
        ];
    }

    /** @param array<int, array<string, mixed>> $breakdown */
    private function raiseOnTimePayments(GoodsReceivedNote $grn, array $breakdown, array $single, ?int $userId): void
    {
        $service = app(GrnPaymentService::class);
        $lines = collect($breakdown)->filter(fn ($l) => (float) ($l['amount'] ?? 0) > 0)->values();
        if ($lines->isEmpty()) {
            $lines = collect([$single]);
        }
        foreach ($lines as $line) {
            $service->raise($grn, [
                'payment_type' => (string) ($line['payment_type'] ?? ''),
                'amount' => (float) ($line['amount'] ?? 0),
                'company_id' => $line['company_id'] ?? null,
                'bank_account_id' => $line['bank_account_id'] ?? null,
                'reference' => $line['reference'] ?? null,
                'payment_date' => $grn->received_date ? \Illuminate\Support\Carbon::parse($grn->received_date)->toDateString() : null,
            ], 'on_time', $userId);
        }
    }

    private function withPayments(GoodsReceivedNote $grn): GoodsReceivedNote
    {
        $grn->load(['payments.requester:id,name', 'payments.decider:id,name']);
        $grn->setAttribute('pending_payment_amount', round((float) $grn->payments->where('status', 'pending')->sum('amount'), 2));

        return $grn;
    }

    private function calculatePendingAmount(float $netAmount, float $paidAmount): float
    {
        return round(max($netAmount - $paidAmount, 0), 2);
    }

    private function syncSupplierOutstandingByPurchaseOrder(int $purchaseOrderId, float $oldPendingAmount, float $newPendingAmount): void
    {
        $delta = round($newPendingAmount - $oldPendingAmount, 2);
        if ($delta === 0.0) {
            return;
        }

        $purchaseOrder = PurchaseOrder::with('supplier')->find($purchaseOrderId);
        $supplier = $purchaseOrder?->supplier;
        if (!$supplier) {
            return;
        }

        $currentOutstanding = (float) ($supplier->outstanding_balance ?? 0);
        $supplier->outstanding_balance = max(0, round($currentOutstanding + $delta, 2));
        $supplier->save();
    }

    private function syncPurchaseOrderStatusAndTotals(int $purchaseOrderId): void
    {
        $purchaseOrder = PurchaseOrder::with('items')->find($purchaseOrderId);
        if (!$purchaseOrder) {
            return;
        }

        $allItemsCompleted = true;
        $hasAnyReceived = false;
        $calculatedTotalAmount = 0.0;

        foreach ($purchaseOrder->items as $poItem) {
            $orderedQty = (float) ($poItem->quantity ?? 0);

            $actualReceivedQty = (float) GoodsReceivedNote::query()
                ->join('grn_items', 'goods_received_notes.id', '=', 'grn_items.grn_id')
                ->where('goods_received_notes.purchase_order_id', $purchaseOrderId)
                ->where('grn_items.purchase_order_item_id', $poItem->id)
                ->sum('grn_items.accepted_quantity');

            $actualReceivedQty = round(max($actualReceivedQty, 0), 2);
            if ((float) ($poItem->received_quantity ?? 0) !== $actualReceivedQty) {
                $poItem->received_quantity = $actualReceivedQty;
            }

            if ($actualReceivedQty > 0) {
                $hasAnyReceived = true;
            }
            if ($orderedQty > 0 && $actualReceivedQty < $orderedQty) {
                $allItemsCompleted = false;
            }

            $latestGrnPrice = (float) DB::table('grn_items')
                ->where('purchase_order_item_id', $poItem->id)
                ->whereNotNull('purchase_price')
                ->where('purchase_price', '>', 0)
                ->orderByDesc('id')
                ->value('purchase_price');

            $effectiveUnitPrice = (float) ($poItem->unit_price ?? 0);
            if ($effectiveUnitPrice <= 0 && $latestGrnPrice > 0) {
                $effectiveUnitPrice = $latestGrnPrice;
                $poItem->unit_price = $effectiveUnitPrice;
            }

            $lineTotal = round(max($orderedQty, 0) * max($effectiveUnitPrice, 0), 2);
            if ((float) ($poItem->total_price ?? 0) !== $lineTotal) {
                $poItem->total_price = $lineTotal;
            }

            if ($poItem->isDirty()) {
                $poItem->save();
            }

            $calculatedTotalAmount += $lineTotal;
        }

        $calculatedTotalAmount = round(max($calculatedTotalAmount, 0), 2);

        $nextStatus = (string) ($purchaseOrder->status ?? 'pending');
        if ($purchaseOrder->items->isNotEmpty() && $allItemsCompleted) {
            $nextStatus = 'received';
        } elseif ($hasAnyReceived && in_array($nextStatus, ['pending', 'received'], true)) {
            $nextStatus = 'approved';
        }

        $purchaseOrder->update([
            'status' => $nextStatus,
            'total_amount' => $calculatedTotalAmount,
        ]);
    }
}
