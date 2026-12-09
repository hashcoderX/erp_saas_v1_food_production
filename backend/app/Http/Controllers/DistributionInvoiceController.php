<?php

namespace App\Http\Controllers;

use App\Models\DistributionInvoice;
use App\Models\DistributionInvoiceItem;
use App\Models\DistributionPayment;
use App\Models\CompanyBankAccount;
use App\Models\Employee;
use App\Models\InventoryItem;
use App\Models\Load;
use App\Models\LoadItem;
use App\Models\Company;
use App\Services\Distribution\ReturnService;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Validator;
use Barryvdh\DomPDF\Facade\Pdf;

class DistributionInvoiceController extends Controller
{
    private function extractDispatchOrderNumberFromNotes(?string $notes): ?string
    {
        $text = (string) ($notes ?? '');
        if ($text === '') {
            return null;
        }

        if (preg_match('/DO\s*Number:\s*([A-Z0-9-]+)/i', $text, $matches) === 1) {
            return strtoupper(trim((string) ($matches[1] ?? '')));
        }

        return null;
    }

    private function generateDispatchOrderNumber(): string
    {
        $hasDispatchOrderNumberColumn = Schema::hasColumn('distribution_invoices', 'dispatch_order_number');

        do {
            $candidate = 'DO-' . now()->format('Ymd') . '-' . random_int(100, 999);

            $exists = $hasDispatchOrderNumberColumn
                ? DistributionInvoice::query()
                    ->where('dispatch_order_number', $candidate)
                    ->exists()
                : DistributionInvoice::query()
                    ->where('notes', 'like', '%DO Number: ' . $candidate . '%')
                    ->exists();
        } while ($exists);

        return $candidate;
    }

    private function resolvePaymentCloseStatus(): string
    {
        try {
            if (!Schema::hasColumn('distribution_payments', 'status')) {
                return 'pending';
            }

            $column = DB::selectOne("SHOW COLUMNS FROM distribution_payments WHERE Field = 'status'");
            $statusType = is_object($column) && isset($column->Type)
                ? (string) $column->Type
                : '';

            if ($statusType !== '' && str_contains($statusType, "'closed'")) {
                return 'closed';
            }

            if ($statusType !== '' && str_contains($statusType, "'cleared'")) {
                return 'cleared';
            }

            if ($statusType !== '' && str_contains($statusType, "'returned'")) {
                return 'returned';
            }
        } catch (\Throwable $exception) {
            Log::warning('Failed to inspect distribution_payments.status enum, falling back to pending.', [
                'error' => $exception->getMessage(),
            ]);
        }

        return 'pending';
    }

    private function resolveAccessibleEmployeeIds(int $employeeId): array
    {
        $accessible = [$employeeId];
        $frontier = [$employeeId];
        $visited = [$employeeId => true];
        $maxDepth = 12;
        $depth = 0;

        while (!empty($frontier) && $depth < $maxDepth) {
            $childIds = Employee::query()
                ->whereIn('reporting_person_id', $frontier)
                ->pluck('id')
                ->map(fn ($id) => (int) $id)
                ->all();

            $nextFrontier = [];
            foreach ($childIds as $childId) {
                if (isset($visited[$childId])) {
                    continue;
                }

                $visited[$childId] = true;
                $accessible[] = $childId;
                $nextFrontier[] = $childId;
            }

            $frontier = $nextFrontier;
            $depth++;
        }

        return $accessible;
    }

    public function index(Request $request): JsonResponse
    {
        $reportMode = $request->boolean('report_mode');

        $query = DistributionInvoice::query()->with([
            'customer:id,shop_name,customer_code,route_id',
        ]);

        if ($reportMode) {
            $query->withCount('items')
                ->select([
                    'id',
                    'invoice_number',
                    'customer_id',
                    'invoice_date',
                    'due_date',
                    'subtotal',
                    'discount',
                    'total',
                    'paid_amount',
                    'status',
                    'created_at',
                ]);
        } else {
            $query->with([
                'items',
                'payments:id,distribution_invoice_id,payment_date,cheque_date,amount,payment_method,reference_no,bank_name,status,created_at',
            ]);
        }

        $user = $request->user();

        if ($user) {
            $isAdmin = (!$user->employee_id) || $user->hasRole('Super Admin');

            if (!$isAdmin && $user->employee_id) {
                $accessibleEmployeeIds = $this->resolveAccessibleEmployeeIds((int) $user->employee_id);
                $loads = Load::with('loadRoutes:load_id,route_id')
                    ->select(['id', 'route_id'])
                    ->whereIn('sales_ref_id', $accessibleEmployeeIds)
                    ->whereIn('status', ['pending', 'in_transit', 'delivered'])
                    ->get();

                $routeIds = $loads
                    ->flatMap(function ($load) {
                        $baseRouteId = $load->route_id ? [$load->route_id] : [];
                        $extraRouteIds = $load->loadRoutes->pluck('route_id')->all();
                        return array_merge($baseRouteId, $extraRouteIds);
                    })
                    ->filter()
                    ->unique()
                    ->toArray();

                if (!empty($routeIds)) {
                    $query->whereHas('customer', function ($q) use ($routeIds) {
                        $q->whereIn('route_id', $routeIds);
                    });
                } else {
                    // No allocated routes for this sales ref - hide invoices
                    $query->whereRaw('1 = 0');
                }
            }
        }

        if ($request->filled('customer_id')) {
            $query->where('customer_id', $request->customer_id);
        }

        if ($request->filled('status')) {
            $query->where('status', $request->status);
        }

        if ($request->filled('from_date')) {
            $query->whereDate('invoice_date', '>=', $request->from_date);
        }

        if ($request->filled('to_date')) {
            $query->whereDate('invoice_date', '<=', $request->to_date);
        }

        if ($request->filled('q')) {
            $searchText = trim((string) $request->q);
            $query->where(function ($q) use ($searchText) {
                $q->where('invoice_number', 'like', '%' . $searchText . '%')
                    ->orWhereHas('customer', function ($customerQuery) use ($searchText) {
                        $customerQuery
                            ->where('shop_name', 'like', '%' . $searchText . '%')
                            ->orWhere('customer_code', 'like', '%' . $searchText . '%');
                    });
            });
        }

        if ($request->boolean('exclude_cancelled')) {
            $query->whereNotIn('status', ['cancelled', 'deleted']);
        }

        if ($request->filled('load_id')) {
            $query->where('load_id', (int) $request->load_id);
        }

        if ($request->boolean('dispatch_order_only') && Schema::hasColumn('distribution_invoices', 'is_dispatch_order')) {
            $query->where('is_dispatch_order', true);
        }

        $perPage = max(1, min(500, (int) $request->get('per_page', 15)));

        if ($reportMode) {
            $cacheKey = 'distribution_invoices_report:' . md5(json_encode([
                'user_id' => (int) ($user?->id ?? 0),
                'employee_id' => (int) ($user?->employee_id ?? 0),
                'query' => $request->query(),
                'per_page' => $perPage,
            ]));

            $invoices = Cache::remember($cacheKey, now()->addSeconds(45), function () use ($query, $perPage) {
                return $query
                    ->orderByDesc('invoice_date')
                    ->orderByDesc('id')
                    ->paginate($perPage)
                    ->toArray();
            });
        } else {
            $invoices = $query
                ->orderByDesc('invoice_date')
                ->orderByDesc('id')
                ->paginate($perPage);
        }

        return response()->json([
            'success' => true,
            'data' => $invoices,
            'message' => 'Distribution invoices retrieved successfully',
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'invoice_number' => 'required|string|max:60|unique:distribution_invoices,invoice_number',
            'customer_id' => 'required|exists:distribution_customers,id',
            'load_id' => 'nullable|exists:loads,id',
            'invoice_date' => 'required|date',
            'due_date' => 'nullable|date|after_or_equal:invoice_date',
            'discount' => 'nullable|numeric|min:0',
            'mark_as_dispatch_order' => 'nullable|boolean',
            'notes' => 'nullable|string',
            'ref_latitude' => 'nullable|numeric|between:-90,90',
            'ref_longitude' => 'nullable|numeric|between:-180,180',
            'ref_gps_accuracy' => 'nullable|numeric|min:0',
            'ref_gps_captured_at' => 'nullable|date',
            'billing_latitude' => 'nullable|numeric|between:-90,90',
            'billing_longitude' => 'nullable|numeric|between:-180,180',
            'billing_gps_accuracy' => 'nullable|numeric|min:0',
            'billing_gps_captured_at' => 'nullable|date',
            'items' => 'required|array|min:1',
            'items.*.inventory_item_id' => 'nullable|exists:inventory_items,id',
            'items.*.item_code' => 'required|string|max:80',
            'items.*.item_name' => 'required|string|max:255',
            'items.*.unit' => 'nullable|string|max:30',
            'items.*.quantity' => 'required|numeric|gt:0',
            'items.*.unit_price' => 'required|numeric|min:0',
            'items.*.discount' => 'nullable|numeric|min:0',
            // Invoicing an existing DO: its stock is already issued, and its order gets linked.
            'source_do_id' => 'nullable|integer|exists:distribution_dos,id',
            // Items the customer returned on this bill, saved in the same transaction (see saveInlineReturn).
            'inline_return' => 'nullable|array',
            ...ReturnService::rules('inline_return.'),
        ]);

        if ($validator->fails()) {
            return response()->json([
                'success' => false,
                'message' => 'Validation failed',
                'errors' => $validator->errors(),
            ], 422);
        }

        $payload = $validator->validated();

        if (!empty($payload['inline_return']) && (bool) ($payload['mark_as_dispatch_order'] ?? false)) {
            return response()->json(['success' => false, 'message' => 'A Dispatch Order (DO) cannot include item returns. Record them on the invoice.'], 422);
        }

        try {
            $invoice = DB::transaction(function () use ($payload, $request) {
                $invoice = $this->createInvoiceRecord($payload, $request);
                if (!empty($payload['inline_return'])) {
                    $this->saveInlineReturn($invoice, $payload['inline_return'], $request);
                }

                return $invoice;
            });
        } catch (\RuntimeException $e) {
            return response()->json(['success' => false, 'message' => \App\Support\SafeError::message($e)], 422);
        }
                    $this->pushInvoiceLocationToTraccar($invoice);

        return response()->json([
            'success' => true,
            'data' => $invoice,
            'message' => (bool) ($payload['mark_as_dispatch_order'] ?? false)
                ? 'Dispatch Order (DO) created successfully'
                : 'Distribution invoice created successfully',
        ], 201);
    }

    /**
     * Body of store(), run inside a transaction. When source_do_id is given the invoice is
     * created from that DO: stock moves only by the difference from the DO quantities and the
     * DO's source order is marked as invoiced.
     */
    /**
     * Pricing rules for invoices (W-05). The reference price is the load's selling price for the item
     * (or the stock selling price). Lines are kept at the price typed, but any amount below the
     * reference price counts as a discount, and discounts above the limit need a manager.
     *
     * @return array<int, array<string, mixed>> items with unit_price (net) and discount per unit corrected
     */
    private function enforceInvoicePricing(array $items, ?int $loadId, float $billDiscount, $user): array
    {
        $canApprove = \App\Support\UserAccess::isManager($user);
        $maxPercent = \App\Support\SalesPolicy::maxDiscountPercent();
        $loadPrices = $loadId
            ? LoadItem::where('load_id', $loadId)->pluck('sell_price', 'product_code')->map(fn ($p) => (float) $p)
            : collect();
        $stockPrices = InventoryItem::whereIn('id', collect($items)->pluck('inventory_item_id')->filter()->all())
            ->get(['id', 'code', 'sell_price', 'unit_price'])->keyBy('id');

        $grossTotal = 0.0;
        foreach ($items as $i => $item) {
            $net = max((float) $item['unit_price'], 0);
            $typedDiscount = max((float) ($item['discount'] ?? 0), 0);
            $stock = !empty($item['inventory_item_id']) ? $stockPrices->get((int) $item['inventory_item_id']) : null;
            $reference = (float) ($loadPrices[(string) ($item['item_code'] ?? '')] ?? 0);
            if ($reference <= 0 && $stock) {
                // Decimal columns arrive as strings ("0.00" is truthy), so compare as numbers.
                $reference = (float) $stock->sell_price > 0 ? (float) $stock->sell_price : (float) $stock->unit_price;
            }

            if ($reference > 0) {
                // Whatever the screen says, the discount is the gap between the reference price and the net price.
                $discount = max($reference - $net, $typedDiscount, 0);
                $gross = $net + $discount;
                if (!$canApprove && $discount - round($gross * $maxPercent / 100, 2) > 0.004) {
                    $name = (string) ($item['item_name'] ?? $item['item_code'] ?? 'an item');
                    throw new \RuntimeException("The price of {$name} is more than {$maxPercent}% below its selling price of " . number_format($reference, 2) . '. Ask a manager to approve the discount.');
                }
                $items[$i]['discount'] = round($discount, 2);
            } elseif (!$canApprove && $typedDiscount > 0 && $typedDiscount - round(($net + $typedDiscount) * $maxPercent / 100, 2) > 0.004) {
                throw new \RuntimeException('A line discount is more than ' . $maxPercent . '% of its price. Ask a manager to approve it.');
            }
            $grossTotal += (float) $item['quantity'] * ($net + (float) ($items[$i]['discount'] ?? 0));
        }

        if (!$canApprove && $billDiscount - round($grossTotal * $maxPercent / 100, 2) > 0.004) {
            throw new \RuntimeException("The bill discount is more than {$maxPercent}% of the bill. Ask a manager to approve it.");
        }

        return $items;
    }

    private function createInvoiceRecord(array $payload, Request $request): DistributionInvoice
    {
            $user = $request->user();
            $invoiceHasLoadId = Schema::hasColumn('distribution_invoices', 'load_id');
            $invoiceItemsHasLoadId = Schema::hasColumn('distribution_invoice_items', 'load_id');

            $sourceDo = null;
            $sourceOrder = null;
            if (!empty($payload['source_do_id'])) {
                $sourceDo = DB::table('distribution_dos')->where('id', (int) $payload['source_do_id'])->lockForUpdate()->first();
                if (preg_match('/\[ORDER_ID:(\d+)\]/', (string) ($sourceDo->notes ?? ''), $match) && Schema::hasTable('orders')) {
                    $sourceOrder = DB::table('orders')->where('id', (int) $match[1])->lockForUpdate()->first();
                }
                if ($sourceOrder && !empty($sourceOrder->invoice_number ?? null)) {
                    throw new \RuntimeException("DO {$sourceDo->do_number} is already invoiced ({$sourceOrder->invoice_number}).");
                }
                if (!$sourceOrder && Schema::hasColumn('distribution_invoices', 'notes')
                    && DistributionInvoice::where('notes', 'like', '%[FROM_DO:' . $sourceDo->do_number . ']%')->exists()) {
                    throw new \RuntimeException("DO {$sourceDo->do_number} is already invoiced.");
                }
                // The invoice belongs to the same load the DO was issued from.
                $payload['load_id'] = $sourceDo->load_id ?: null;
            }

            $activeLoad = null;
            if (!empty($payload['load_id'])) {
                $activeLoad = Load::find($payload['load_id']);
            }

            if (!$sourceDo && !$activeLoad && $user && $user->employee_id) {
                $activeLoad = Load::where('sales_ref_id', $user->employee_id)
                    ->whereIn('status', ['pending', 'in_transit'])
                    ->orderByDesc('load_date')
                    ->orderByDesc('id')
                    ->first();
            }

            // The invoice form folds a bill-deducted return into `discount`; a return is not a discount,
            // so only the rest counts toward the discount limit.
            $returnDeduction = !empty($payload['inline_return']) ? ReturnService::invoiceDeduction($payload['inline_return']) : 0.0;
            $this->assertReturnFoldedIntoDiscount($returnDeduction, (float) ($payload['discount'] ?? 0));
            $payload['items'] = $this->enforceInvoicePricing($payload['items'], $activeLoad?->id ? (int) $activeLoad->id : null, max(0, (float) ($payload['discount'] ?? 0) - $returnDeduction), $user);

            $subtotal = 0;
            $lineItemDiscountTotal = 0;
            foreach ($payload['items'] as $item) {
                $quantity = (float) $item['quantity'];
                $netUnitPrice = (float) $item['unit_price'];
                $lineDiscountPerUnit = max(0, (float) ($item['discount'] ?? 0));
                $grossUnitPrice = $netUnitPrice + $lineDiscountPerUnit;

                $subtotal += $quantity * $grossUnitPrice;
                $lineItemDiscountTotal += $quantity * $lineDiscountPerUnit;
            }

            $billLevelDiscount = (float) ($payload['discount'] ?? 0);
            $discount = $billLevelDiscount + $lineItemDiscountTotal;
            $total = max(0, $subtotal - $discount);
            $shouldMarkAsDispatchOrder = (bool) ($payload['mark_as_dispatch_order'] ?? false);
            $hasDispatchOrderFlagColumn = Schema::hasColumn('distribution_invoices', 'is_dispatch_order');
            $hasDispatchOrderNumberColumn = Schema::hasColumn('distribution_invoices', 'dispatch_order_number');
            $dispatchOrderNumber = $shouldMarkAsDispatchOrder
                ? $this->generateDispatchOrderNumber()
                : null;

            $notes = $payload['notes'] ?? null;
            if ($shouldMarkAsDispatchOrder && $dispatchOrderNumber) {
                $doLog = "[DO (PROFORMA INVOICE)]\n"
                    . "DO Number: {$dispatchOrderNumber}\n"
                    . 'Created at: ' . now()->toDateTimeString();
                $notes = trim((string) $notes);
                $notes = $notes !== '' ? ($notes . "\n\n" . $doLog) : $doLog;
            }

            if ($sourceDo) {
                $fromDoTag = "[FROM_DO:{$sourceDo->do_number}]";
                $notes = trim((string) $notes);
                $notes = $notes !== '' ? ($fromDoTag . "\n" . $notes) : $fromDoTag;
            }

            $invoiceData = [
                'invoice_number' => $payload['invoice_number'],
                'customer_id' => $payload['customer_id'],
                'invoice_date' => $payload['invoice_date'],
                'due_date' => $payload['due_date'] ?? null,
                'subtotal' => $subtotal,
                'discount' => $discount,
                'total' => $total,
                'paid_amount' => 0,
                'status' => 'pending',
                'notes' => $notes,
                'ref_latitude' => $payload['ref_latitude'] ?? null,
                'ref_longitude' => $payload['ref_longitude'] ?? null,
                'ref_gps_accuracy' => $payload['ref_gps_accuracy'] ?? null,
                'ref_gps_captured_at' => $payload['ref_gps_captured_at'] ?? null,
                'billing_latitude' => $payload['billing_latitude'] ?? null,
                'billing_longitude' => $payload['billing_longitude'] ?? null,
                'billing_gps_accuracy' => $payload['billing_gps_accuracy'] ?? null,
                'billing_gps_captured_at' => $payload['billing_gps_captured_at'] ?? null,
                'created_by' => $request->user()?->id,
            ];

            if ($invoiceHasLoadId) {
                $invoiceData['load_id'] = $activeLoad?->id;
            }

            if ($hasDispatchOrderFlagColumn) {
                $invoiceData['is_dispatch_order'] = $shouldMarkAsDispatchOrder;
            }

            if ($hasDispatchOrderNumberColumn && $dispatchOrderNumber) {
                $invoiceData['dispatch_order_number'] = $dispatchOrderNumber;
            }

            $invoice = DistributionInvoice::create($invoiceData);

            foreach ($payload['items'] as $item) {
                $lineTotal = (float) $item['quantity'] * (float) $item['unit_price'];

                $itemData = [
                    'distribution_invoice_id' => $invoice->id,
                    'inventory_item_id' => $item['inventory_item_id'] ?? null,
                    'item_code' => $item['item_code'],
                    'item_name' => $item['item_name'],
                    'unit' => $item['unit'] ?? null,
                    'quantity' => $item['quantity'],
                    'unit_price' => $item['unit_price'],
                    'discount' => (float) ($item['discount'] ?? 0),
                    'line_total' => $lineTotal,
                ];

                if ($invoiceItemsHasLoadId) {
                    $itemData['load_id'] = $activeLoad?->id;
                }

                DistributionInvoiceItem::create($itemData);

                if ($sourceDo) {
                    continue; // stock for DO invoices is settled below, by difference
                }

                $handledByLoad = false;

                if ($activeLoad) {
                    $loadItem = LoadItem::where('load_id', $activeLoad->id)
                        ->where('product_code', $item['item_code'])
                        ->first();

                    if ($loadItem) {
                        $loadItem->qty = max(0, (float) $loadItem->qty - (float) $item['quantity']);
                        $loadItem->save();
                        $handledByLoad = true;
                    }
                }

                if (!$handledByLoad && !empty($item['inventory_item_id'])) {
                    $inventory = InventoryItem::query()->lockForUpdate()->find($item['inventory_item_id']);
                    if ($inventory) {
                        \App\Support\StockShortage::check((int) $inventory->id, (string) $inventory->name, (float) $item['quantity'], (float) $inventory->current_stock, 'invoice');
                        $inventory->current_stock = max(0, (float) $inventory->current_stock - (float) $item['quantity']);
                        $inventory->save();
                    }
                }
            }

            if ($sourceDo) {
                $this->settleStockAgainstDo($sourceDo, $payload['items']);
                if ($sourceOrder) {
                    $this->markSourceOrderInvoiced($sourceOrder, $invoice, $payload['items']);
                }
            }

            return $invoice->load(['customer:id,shop_name,customer_code', 'items']);
    }

    /**
     * Saves the items returned on this bill as a return linked to the invoice, in the caller's
     * transaction. The invoice form already took a bill-deducted return off the total (it is in
     * `discount`), so the return is marked invoice_already_adjusted and does not deduct it again.
     */
    private function saveInlineReturn(DistributionInvoice $invoice, array $returnPayload, Request $request): void
    {
        $returnPayload['distribution_invoice_id'] = $invoice->id;
        $returnPayload['customer_id'] = $invoice->customer_id;
        $returnPayload['load_id'] = $invoice->load_id;
        $returnPayload['return_date'] = $returnPayload['return_date'] ?? $invoice->invoice_date?->toDateString();

        app(ReturnService::class)->create($returnPayload, $request->user(), true);
    }

    /** With an inline return, the posted discount must contain the bill-deducted return value. */
    private function assertReturnFoldedIntoDiscount(float $returnDeduction, float $postedDiscount): void
    {
        if ($returnDeduction - $postedDiscount > 0.01) {
            throw new \RuntimeException('The bill discount must include the returned value (' . number_format($returnDeduction, 2) . '). Refresh the page and try again.');
        }
    }

    /**
     * The DO already took its quantities out of the vehicle load / factory store. Move only the
     * difference: invoice qty above the DO takes the extra, below the DO returns it, and DO items
     * left off the invoice go back in full. Free-quantity lines count as issued stock too.
     *
     * @param array<int, array<string, mixed>> $invoiceItems
     */
    private function settleStockAgainstDo(object $sourceDo, array $invoiceItems): void
    {
        $loadId = $sourceDo->load_id ? (int) $sourceDo->load_id : null;
        $keyOf = fn ($inventoryItemId, $itemCode) => $loadId
            ? 'code:' . (string) $itemCode
            : 'inv:' . (int) $inventoryItemId;

        $lines = [];
        $add = function ($inventoryItemId, $itemCode, $itemName, $field, $qty) use (&$lines, $keyOf) {
            $key = $keyOf($inventoryItemId, $itemCode);
            $lines[$key] ??= [
                'inventory_item_id' => (int) $inventoryItemId,
                'item_code' => (string) $itemCode,
                'item_name' => (string) ($itemName ?: $itemCode),
                'required' => 0.0,
                'issued' => 0.0,
            ];
            $lines[$key][$field] += max((float) $qty, 0);
        };

        foreach ($invoiceItems as $item) {
            $add($item['inventory_item_id'] ?? 0, $item['item_code'] ?? '', $item['item_name'] ?? '', 'required', $item['quantity'] ?? 0);
        }
        foreach (DB::table('distribution_do_items')->where('distribution_do_id', (int) $sourceDo->id)->get() as $doItem) {
            $add($doItem->inventory_item_id ?? 0, $doItem->item_code ?? '', $doItem->item_name ?? '', 'issued', $doItem->quantity ?? 0);
        }

        $moves = [];
        $shortages = [];
        foreach ($lines as $line) {
            $delta = round($line['required'] - $line['issued'], 2);
            if (abs($delta) < 0.00001) {
                continue;
            }

            if ($loadId) {
                $loadItem = DB::table('load_items')->where('load_id', $loadId)->where('product_code', $line['item_code'])->lockForUpdate()->first(['id', 'qty']);
                $available = (float) ($loadItem->qty ?? 0);
                if ($delta > 0 && (!$loadItem || $available < $delta)) {
                    $shortages[] = "{$line['item_name']} ({$line['item_code']}): need {$delta} more than the DO, vehicle load has {$available}";
                    continue;
                }
                if ($loadItem) {
                    $moves[] = ['table' => 'load_items', 'column' => 'qty', 'id' => (int) $loadItem->id, 'delta' => $delta];
                }
                continue;
            }

            if ($line['inventory_item_id'] <= 0) {
                if ($delta > 0) {
                    $shortages[] = "{$line['item_name']} ({$line['item_code']}): inventory item is not linked";
                }
                continue;
            }
            $inventory = DB::table('inventory_items')->where('id', $line['inventory_item_id'])->lockForUpdate()->first(['id', 'current_stock']);
            $available = (float) ($inventory->current_stock ?? 0);
            if ($delta > 0 && (!$inventory || $available < $delta)) {
                $shortages[] = "{$line['item_name']} ({$line['item_code']}): need {$delta} more than the DO, factory store has {$available}";
                continue;
            }
            if ($inventory) {
                $moves[] = ['table' => 'inventory_items', 'column' => 'current_stock', 'id' => (int) $inventory->id, 'delta' => $delta];
            }
        }

        if (!empty($shortages)) {
            throw new \RuntimeException('Insufficient stock for invoice: ' . implode('; ', array_slice($shortages, 0, 5)));
        }

        foreach ($moves as $move) {
            DB::table($move['table'])->where('id', $move['id'])->update([
                $move['column'] => DB::raw("GREATEST({$move['column']} - (" . (float) $move['delta'] . '), 0)'),
                'updated_at' => now(),
            ]);
        }
    }

    /**
     * Link the DO's source order to this invoice so it shows as invoiced everywhere.
     *
     * @param array<int, array<string, mixed>> $invoiceItems
     */
    private function markSourceOrderInvoiced(object $order, DistributionInvoice $invoice, array $invoiceItems): void
    {
        $hasDo = !empty($order->do_number ?? null);
        $update = ['updated_at' => now()];
        $values = [
            'invoice_number' => $invoice->invoice_number,
            'status' => $hasDo ? 'completed' : 'invoiced',
            'invoice_created_at' => now(),
            'total_amount' => (float) $invoice->total,
            'discount_amount' => (float) $invoice->discount,
            'total_quantity' => round(array_sum(array_map(fn ($item) => (float) ($item['quantity'] ?? 0), $invoiceItems)), 2),
            'balance_amount' => max((float) $invoice->total - (float) ($order->paid_amount ?? 0), 0),
        ];
        foreach ($values as $column => $value) {
            if (Schema::hasColumn('orders', $column)) {
                $update[$column] = $value;
            }
        }
        DB::table('orders')->where('id', (int) $order->id)->update($update);
    }

    public function storeDispatchOrder(Request $request): JsonResponse
    {
        $request->merge(['mark_as_dispatch_order' => true]);

        return $this->store($request);
    }

                private function pushInvoiceLocationToTraccar(DistributionInvoice $invoice): void
                {
                    $enabled = (bool) config('services.traccar.enabled', false);
                    $endpoint = trim((string) config('services.traccar.endpoint', ''));

                    if (!$enabled || $endpoint === '') {
                        return;
                    }

                    $points = [
                        [
                            'type' => 'ref',
                            'lat' => $invoice->ref_latitude,
                            'lon' => $invoice->ref_longitude,
                            'accuracy' => $invoice->ref_gps_accuracy,
                            'captured_at' => $invoice->ref_gps_captured_at,
                        ],
                        [
                            'type' => 'billing',
                            'lat' => $invoice->billing_latitude,
                            'lon' => $invoice->billing_longitude,
                            'accuracy' => $invoice->billing_gps_accuracy,
                            'captured_at' => $invoice->billing_gps_captured_at,
                        ],
                    ];

                    $configuredDeviceId = trim((string) config('services.traccar.device_id', ''));
                    $deviceId = $configuredDeviceId !== ''
                        ? $configuredDeviceId
                        : 'invoice-' . (string) ($invoice->created_by ?? $invoice->id);

                    $apiToken = trim((string) config('services.traccar.api_token', ''));

                    foreach ($points as $point) {
                        $lat = is_null($point['lat']) ? null : (float) $point['lat'];
                        $lon = is_null($point['lon']) ? null : (float) $point['lon'];
                        if (is_null($lat) || is_null($lon)) {
                            continue;
                        }

                        $capturedAt = $point['captured_at'] ? Carbon::parse((string) $point['captured_at']) : now();

                        $payload = [
                            'deviceId' => $deviceId,
                            'latitude' => $lat,
                            'longitude' => $lon,
                            'fixTime' => $capturedAt->toIso8601String(),
                            'attributes' => [
                                'source' => 'distribution_invoice',
                                'invoice_id' => $invoice->id,
                                'invoice_number' => $invoice->invoice_number,
                                'point_type' => $point['type'],
                                'accuracy' => is_null($point['accuracy']) ? null : (float) $point['accuracy'],
                            ],
                        ];

                        try {
                            $request = Http::timeout(5)->acceptJson();
                            if ($apiToken !== '') {
                                $request = $request->withToken($apiToken);
                            }

                            $response = $request->post($endpoint, $payload);
                            if ($response->failed()) {
                                Log::warning('Traccar invoice location push failed', [
                                    'invoice_id' => $invoice->id,
                                    'status' => $response->status(),
                                    'body' => $response->body(),
                                ]);
                            }
                        } catch (\Throwable $e) {
                            Log::warning('Traccar invoice location push exception', [
                                'invoice_id' => $invoice->id,
                                'message' => $e->getMessage(),
                            ]);
                        }
                    }
                }

    public function show(string $id): JsonResponse
    {
        $invoice = DistributionInvoice::with(['customer:id,shop_name,customer_code', 'items', 'payments'])->find($id);

        if (!$invoice) {
            return response()->json([
                'success' => false,
                'message' => 'Distribution invoice not found',
            ], 404);
        }

        return response()->json([
            'success' => true,
            'data' => $invoice,
            'message' => 'Distribution invoice retrieved successfully',
        ]);
    }

    public function receipt(string $id)
    {
        $invoice = DistributionInvoice::with([
            'customer:id,shop_name,customer_code,address,phone',
            'items',
            'payments:id,distribution_invoice_id,payment_date,cheque_date,amount,payment_method,reference_no,bank_name,status',
        ])->find($id);

        if (!$invoice) {
            return response()->json(['success' => false, 'message' => 'Distribution invoice not found'], 404);
        }

        $company = Company::query()->orderBy('id')->first();
        $brandingCompany = Company::query()
            ->whereNotNull('logo_path')
            ->where('logo_path', '<>', '')
            ->orderBy('id')
            ->first() ?: $company;
        $escape = static fn ($value): string => e((string) ($value ?? ''));
        $money = static fn ($value): string => number_format((float) ($value ?? 0), 2);
        $logo = '';

        if ($brandingCompany?->logo_path) {
            $relativeLogoPath = ltrim((string) $brandingCompany->logo_path, '/');
            $logoCandidates = [
                storage_path('app/public/' . $relativeLogoPath),
                public_path('storage/' . $relativeLogoPath),
                (string) $brandingCompany->logo_path,
            ];
            foreach ($logoCandidates as $logoPath) {
                if (is_file($logoPath)) {
                    $mime = mime_content_type($logoPath) ?: 'image/png';
                    $logo = 'data:' . $mime . ';base64,' . base64_encode((string) file_get_contents($logoPath));
                    break;
                }
            }
        }

        $notes = (string) ($invoice->notes ?? '');
        $returnLines = [];
        $returnTotal = 0;
        $returnMode = '';
        foreach (preg_split('/\R/', $notes) ?: [] as $line) {
            $trimmed = trim($line);
            if (str_starts_with($trimmed, '- ') && str_contains($notes, '[ITEM RETURNS]')) {
                $returnLines[] = substr($trimmed, 2);
            }
            if (str_starts_with($trimmed, 'Total return value:')) {
                $returnTotal = (float) preg_replace('/[^0-9.\-]/', '', substr($trimmed, strlen('Total return value:')));
            }
            if (str_starts_with($trimmed, 'Return mode:')) {
                $returnMode = $trimmed;
            }
        }

        $itemRows = '';
        foreach ($invoice->items as $item) {
            $quantity = (float) $item->quantity;
            $price = (float) $item->unit_price;
            $itemRows .= '<tr><td>' . $escape($item->item_name) . '<br><small>' . $escape($item->item_code) . '</small></td><td class="right">' . $money($quantity) . '</td><td class="right">' . $money($price) . '</td><td class="right">' . $money($quantity * $price) . '</td></tr>';
        }

        $paymentRows = '';
        foreach ($invoice->payments as $payment) {
            $paymentDate = $payment->payment_date ? date('Y-m-d', strtotime((string) $payment->payment_date)) : '';
            $paymentReference = trim((string) ($payment->reference_no ?? ''));
            if ((string) ($payment->payment_method ?? '') === 'check' && !empty($payment->cheque_date)) {
                $paymentReference = trim($paymentReference . ' / ' . (string) $payment->cheque_date, ' /');
            }
            if (!empty($payment->bank_name)) {
                $paymentReference = trim($paymentReference . ' / ' . (string) $payment->bank_name, ' /');
            }
            $paymentRows .= '<tr><td>' . $escape(strtoupper((string) $payment->payment_method)) . '</td><td>' . $escape($paymentDate) . '</td><td>' . $escape($paymentReference) . '</td><td class="right">' . $money($payment->amount) . '</td></tr>';
        }

        if ($paymentRows === '' && (float) ($invoice->paid_amount ?? 0) > 0) {
            $fallbackPaymentType = strtolower((string) ($invoice->payment_type ?? 'cash'));
            $fallbackMethod = match ($fallbackPaymentType) {
                'bank' => 'BANK TRANSFER',
                'cheque' => 'CHEQUE',
                'card' => 'CARD',
                'online' => 'ONLINE',
                default => 'CASH',
            };

            $fallbackReference = '';
            if ($fallbackPaymentType === 'cheque') {
                $chequeNo = trim((string) ($invoice->cheque_number ?? ''));
                $chequeDate = trim((string) ($invoice->cheque_date ?? ''));
                $chequeBank = trim((string) ($invoice->cheque_bank_name ?? ''));
                $fallbackReference = trim(implode(' / ', array_filter([$chequeNo, $chequeDate, $chequeBank])), ' /');
            } elseif ($fallbackPaymentType === 'bank') {
                $bankAccountId = (int) ($invoice->company_bank_account_id ?? 0);
                if ($bankAccountId > 0) {
                    $bankAccount = CompanyBankAccount::query()->find($bankAccountId, ['bank_name', 'account_no']);
                    if ($bankAccount) {
                        $fallbackReference = trim(implode(' / ', array_filter([
                            (string) ($bankAccount->account_no ?? ''),
                            (string) ($bankAccount->bank_name ?? ''),
                        ])), ' /');
                    }
                }
            }

            $fallbackDate = $invoice->invoice_date ? date('Y-m-d', strtotime((string) $invoice->invoice_date)) : '';
            $paymentRows = '<tr><td>' . $escape($fallbackMethod) . '</td><td>' . $escape($fallbackDate) . '</td><td>' . $escape($fallbackReference) . '</td><td class="right">' . $money($invoice->paid_amount) . '</td></tr>';
        }

        $returnSection = $returnLines || $returnTotal > 0 ? '<section><h3>Returns / Exchange</h3>' . implode('', array_map(fn ($line) => '<div>' . $escape($line) . '</div>', $returnLines)) . ($returnTotal > 0 ? '<div><strong>Total return value:</strong> ' . $money($returnTotal) . '</div>' : '') . ($returnMode ? '<div>' . $escape($returnMode) . '</div>' : '') . '</section>' : '';
        $paid = (float) ($invoice->paid_amount ?? 0);
        $outstanding = max(0, (float) $invoice->total - $paid);

        $invoiceDate = $invoice->invoice_date ? date('Y-m-d', strtotime((string) $invoice->invoice_date)) : '';
        // VAT-registered companies issue a tax invoice: VAT number, and the VAT included in the total.
        $vatRate = \App\Support\VatSettings::rateOn($invoice->invoice_date);
        $vatNo = \App\Support\VatSettings::get()['number'];
        $vatAmount = $vatRate ? \App\Support\VatSettings::vatIn((float) $invoice->total, $vatRate) : 0.0;
        $docTitle = $vatRate ? 'TAX INVOICE' : 'INVOICE';
        $vatHeader = $vatRate && $vatNo ? '<h2>VAT Reg. No: ' . $escape($vatNo) . '</h2>' : '';
        $vatRows = $vatRate ? '<tr><td>Value excluding VAT</td><td class="right">' . $money((float) $invoice->total - $vatAmount) . '</td></tr><tr><td>VAT ' . rtrim(rtrim(number_format($vatRate, 2), '0'), '.') . '% (included)</td><td class="right">' . $money($vatAmount) . '</td></tr>' : '';
        $html = '<!doctype html><html><head><meta charset="utf-8"><style>
            @page { margin: 12mm; }
            * { box-sizing: border-box; } body { font-family: DejaVu Sans, sans-serif; color: #172033; font-size: 10px; margin: 0; }
            .header { text-align: center; border-bottom: 2px solid #079669; padding-bottom: 9px; margin-bottom: 12px; }
            .logo { max-width: 42mm; max-height: 24mm; margin-bottom: 5px; } h1 { color: #087f68; margin: 0; font-size: 19px; } h2 { margin: 2px 0 0; font-size: 11px; font-weight: normal; color: #536174; }
            .meta { width: 100%; margin-bottom: 12px; } .meta td { vertical-align: top; padding: 2px 0; } .right { text-align: right; } h3 { background: #e8f8f2; border-left: 4px solid #079669; padding: 6px 8px; font-size: 11px; margin: 10px 0 5px; }
            table { width: 100%; border-collapse: collapse; } th { background: #f0f5f5; text-align: left; padding: 6px; } td { border-bottom: 1px solid #e5ebeb; padding: 6px; } small { color: #687585; }
            .summary { width: 50%; margin-left: auto; margin-top: 8px; } .summary td { border: 0; padding: 3px; } .total td { border-top: 2px solid #079669; font-weight: bold; font-size: 12px; }
            .footer { text-align: center; color: #687585; margin-top: 18px; border-top: 1px solid #dce7e4; padding-top: 8px; }
        </style></head><body>
            <div class="header">' . ($logo ? '<img class="logo" src="' . $logo . '">' : '') . '<h1>' . $escape($brandingCompany?->name ?: $company?->name ?: 'Company') . '</h1>' . (($brandingCompany?->address ?: $company?->address) ? '<h2>' . $escape($brandingCompany?->address ?: $company?->address) . '</h2>' : '') . (($brandingCompany?->phone ?: $company?->phone) ? '<h2>Tel: ' . $escape($brandingCompany?->phone ?: $company?->phone) . '</h2>' : '') . (($brandingCompany?->email ?: $company?->email) ? '<h2>' . $escape($brandingCompany?->email ?: $company?->email) . '</h2>' : '') . $vatHeader . '<h2 style="margin-top:6px;font-weight:bold;letter-spacing:1px;color:#172033">' . $docTitle . '</h2></div>
            <table class="meta"><tr><td><strong>Invoice:</strong> ' . $escape($invoice->invoice_number) . '<br><strong>Date:</strong> ' . $escape($invoiceDate) . '</td><td class="right"><strong>Customer:</strong><br>' . $escape($invoice->customer?->shop_name) . '<br>' . $escape($invoice->customer?->customer_code) . ($invoice->customer?->address ? '<br>' . $escape($invoice->customer->address) : '') . '</td></tr></table>
            <section><h3>Billing Item Details</h3><table><thead><tr><th>Item</th><th class="right">Qty</th><th class="right">Unit Price</th><th class="right">Amount</th></tr></thead><tbody>' . $itemRows . '</tbody></table></section>
            ' . $returnSection . '
            <section><h3>Payment Details</h3>' . ($paymentRows ? '<table><thead><tr><th>Method</th><th>Date</th><th>Reference / Cheque</th><th class="right">Amount</th></tr></thead><tbody>' . $paymentRows . '</tbody></table>' : '<div>No payments recorded.</div>') . '</section>
            <table class="summary"><tr><td>Subtotal</td><td class="right">' . $money($invoice->subtotal) . '</td></tr><tr><td>Discount</td><td class="right">-' . $money($invoice->discount) . '</td></tr><tr class="total"><td>Total' . ($vatRate ? ' (incl. VAT)' : '') . '</td><td class="right">' . $money($invoice->total) . '</td></tr>' . $vatRows . '<tr><td>Paid</td><td class="right">' . $money($paid) . '</td></tr><tr><td>Outstanding</td><td class="right">' . $money($outstanding) . '</td></tr></table>
            <div class="footer">Generated invoice receipt</div>
        </body></html>';

        return Pdf::loadHTML($html)->setPaper('a4')->download('invoice-receipt-' . $invoice->invoice_number . '.pdf');
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $invoice = DistributionInvoice::with('items')->find($id);

        if (!$invoice) {
            return response()->json([
                'success' => false,
                'message' => 'Distribution invoice not found',
            ], 404);
        }

        $validator = Validator::make($request->all(), [
            'customer_id' => 'required|exists:distribution_customers,id',
            'invoice_date' => 'required|date',
            'due_date' => 'nullable|date|after_or_equal:invoice_date',
            'discount' => 'nullable|numeric|min:0',
            'status' => 'nullable|in:pending,partial,paid,cancelled',
            'notes' => 'nullable|string',
            'ref_latitude' => 'nullable|numeric|between:-90,90',
            'ref_longitude' => 'nullable|numeric|between:-180,180',
            'ref_gps_accuracy' => 'nullable|numeric|min:0',
            'ref_gps_captured_at' => 'nullable|date',
            'billing_latitude' => 'nullable|numeric|between:-90,90',
            'billing_longitude' => 'nullable|numeric|between:-180,180',
            'billing_gps_accuracy' => 'nullable|numeric|min:0',
            'billing_gps_captured_at' => 'nullable|date',
            'mark_as_dispatch_order' => 'nullable|boolean',
            'items' => 'required|array|min:1',
            'items.*.inventory_item_id' => 'nullable|exists:inventory_items,id',
            'items.*.item_code' => 'required|string|max:80',
            'items.*.item_name' => 'required|string|max:255',
            'items.*.unit' => 'nullable|string|max:30',
            'items.*.quantity' => 'required|numeric|gt:0',
            'items.*.unit_price' => 'required|numeric|min:0',
            'items.*.discount' => 'nullable|numeric|min:0',
            'inline_return' => 'nullable|array',
            ...ReturnService::rules('inline_return.'),
        ]);

        if ($validator->fails()) {
            return response()->json([
                'success' => false,
                'message' => 'Validation failed',
                'errors' => $validator->errors(),
            ], 422);
        }

        $payload = $validator->validated();

        try {
            // `discount` arrives with every active return the invoice form folded in (earlier ones and a new
            // inline one). Returns are not discounts, so they don't count toward the discount limit.
            $returnDeduction = !empty($payload['inline_return']) ? ReturnService::invoiceDeduction($payload['inline_return']) : 0.0;
            $this->assertReturnFoldedIntoDiscount($returnDeduction, (float) ($payload['discount'] ?? 0));
            $billDiscountForLimit = max(0, (float) ($payload['discount'] ?? 0) - ReturnService::foldedDeduction((int) $invoice->id) - $returnDeduction);
            $payload['items'] = $this->enforceInvoicePricing($payload['items'], $invoice->load_id ? (int) $invoice->load_id : null, $billDiscountForLimit, $request->user());
        } catch (\RuntimeException $e) {
            return response()->json(['success' => false, 'message' => \App\Support\SafeError::message($e)], 422);
        }

        try {
            $invoice = DB::transaction(fn () => $this->applyInvoiceUpdate($invoice, $payload, $request));
        } catch (\RuntimeException $e) {
            return response()->json(['success' => false, 'message' => \App\Support\SafeError::message($e)], 422);
        }

        return response()->json([
            'success' => true,
            'data' => $invoice,
            'message' => (bool) ($payload['mark_as_dispatch_order'] ?? false)
                ? 'Dispatch Order (DO) updated successfully'
                : 'Distribution invoice updated successfully',
        ]);
    }

    /** Body of update(), run inside a transaction. */
    private function applyInvoiceUpdate(DistributionInvoice $invoice, array $payload, Request $request): DistributionInvoice
    {
            $subtotal = 0;
            $lineItemDiscountTotal = 0;
            foreach ($payload['items'] as $item) {
                $quantity = (float) $item['quantity'];
                $netUnitPrice = (float) $item['unit_price'];
                $lineDiscountPerUnit = max(0, (float) ($item['discount'] ?? 0));
                $grossUnitPrice = $netUnitPrice + $lineDiscountPerUnit;

                $subtotal += $quantity * $grossUnitPrice;
                $lineItemDiscountTotal += $quantity * $lineDiscountPerUnit;
            }

            $billLevelDiscount = (float) ($payload['discount'] ?? 0);
            $discount = $billLevelDiscount + $lineItemDiscountTotal;
            // Returns saved on the returns screen were taken off the total separately (not through the
            // discount); keep them off, or editing the invoice would quietly put them back on the bill.
            $total = max(0, round($subtotal - $discount - ReturnService::separateDeduction((int) $invoice->id), 2));
            $originalTotal = (float) ($invoice->total ?? 0);
            $shouldMarkAsDispatchOrder = (bool) ($payload['mark_as_dispatch_order'] ?? false);
            $hasDispatchOrderFlagColumn = Schema::hasColumn('distribution_invoices', 'is_dispatch_order');
            $hasDispatchOrderNumberColumn = Schema::hasColumn('distribution_invoices', 'dispatch_order_number');

            $dispatchOrderNumber = null;
            if ($shouldMarkAsDispatchOrder || !empty($invoice->dispatch_order_number)) {
                $dispatchOrderNumber = (string) ($invoice->dispatch_order_number ?: '');

                if ($dispatchOrderNumber === '') {
                    $dispatchOrderNumber = (string) ($this->extractDispatchOrderNumberFromNotes($invoice->notes) ?: '');
                }

                if ($dispatchOrderNumber === '' && $shouldMarkAsDispatchOrder) {
                    $dispatchOrderNumber = $this->generateDispatchOrderNumber();
                }
            }

            $notes = $payload['notes'] ?? null;
            if ($shouldMarkAsDispatchOrder && $dispatchOrderNumber) {
                $adjustmentLog = "[DO (PROFORMA INVOICE)]\n"
                    . "DO Number: {$dispatchOrderNumber}\n"
                    . 'Original invoice total: ' . number_format($originalTotal, 2, '.', '') . "\n"
                    . 'Adjusted invoice total: ' . number_format($total, 2, '.', '') . "\n"
                    . 'Marked at: ' . now()->toDateTimeString();

                if (!str_contains((string) $notes, "DO Number: {$dispatchOrderNumber}")) {
                    $notes = trim((string) $notes);
                    $notes = $notes !== '' ? ($notes . "\n\n" . $adjustmentLog) : $adjustmentLog;
                }
            }

            $updateData = [
                'customer_id' => $payload['customer_id'],
                'invoice_date' => $payload['invoice_date'],
                'due_date' => $payload['due_date'] ?? null,
                'subtotal' => $subtotal,
                'discount' => $discount,
                'total' => $total,
                'status' => $payload['status'] ?? $invoice->status,
                'notes' => $notes,
                'ref_latitude' => $payload['ref_latitude'] ?? null,
                'ref_longitude' => $payload['ref_longitude'] ?? null,
                'ref_gps_accuracy' => $payload['ref_gps_accuracy'] ?? null,
                'ref_gps_captured_at' => $payload['ref_gps_captured_at'] ?? null,
                'billing_latitude' => $payload['billing_latitude'] ?? null,
                'billing_longitude' => $payload['billing_longitude'] ?? null,
                'billing_gps_accuracy' => $payload['billing_gps_accuracy'] ?? null,
                'billing_gps_captured_at' => $payload['billing_gps_captured_at'] ?? null,
            ];

            if ($hasDispatchOrderFlagColumn) {
                $updateData['is_dispatch_order'] = $shouldMarkAsDispatchOrder
                    ? true
                    : (bool) ($invoice->is_dispatch_order ?? false);
            }

            if ($hasDispatchOrderNumberColumn && $dispatchOrderNumber) {
                $updateData['dispatch_order_number'] = $dispatchOrderNumber;
            }

            $invoice->update($updateData);

            // Replace invoice items without touching load or inventory stock
            DistributionInvoiceItem::where('distribution_invoice_id', $invoice->id)->delete();

            foreach ($payload['items'] as $item) {
                $lineTotal = (float) $item['quantity'] * (float) $item['unit_price'];

                DistributionInvoiceItem::create([
                    'distribution_invoice_id' => $invoice->id,
                    'inventory_item_id' => $item['inventory_item_id'] ?? null,
                    'item_code' => $item['item_code'],
                    'item_name' => $item['item_name'],
                    'unit' => $item['unit'] ?? null,
                    'quantity' => $item['quantity'],
                    'unit_price' => $item['unit_price'],
                    'discount' => (float) ($item['discount'] ?? 0),
                    'line_total' => $lineTotal,
                ]);
            }

            if (!empty($payload['inline_return'])) {
                $this->saveInlineReturn($invoice, $payload['inline_return'], $request);
            }

            return $invoice->load(['customer:id,shop_name,customer_code', 'items']);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        if ($denied = \App\Support\MoneyRecordGuard::check($request, 'an invoice')) {
            return $denied;
        }
        $invoice = DistributionInvoice::with(['items', 'payments', 'customer'])->find($id);

        if (!$invoice) {
            return response()->json([
                'success' => false,
                'message' => 'Distribution invoice not found',
            ], 404);
        }
        \App\Support\MoneyRecordGuard::recordDeletion($request, $invoice, 'invoice ' . ($invoice->invoice_number ?? $invoice->id) . ' (stock returned)');

        $result = DB::transaction(function () use ($invoice, $request) {
            $restoredToLoadQty = 0;
            $restoredToInventoryQty = 0;
            $restoreLoadId = (int) ($request->input('restore_load_id') ?? 0);

            foreach ($invoice->items as $item) {
                $quantity = (float) $item->quantity;
                if ($quantity <= 0) {
                    continue;
                }

                $lineLoadId = $item->load_id ?: $invoice->load_id;
                if (empty($lineLoadId) && $restoreLoadId > 0) {
                    $lineLoadId = $restoreLoadId;
                }
                $restored = false;

                if (!empty($lineLoadId)) {
                    $loadItem = LoadItem::where('load_id', $lineLoadId)
                        ->where('product_code', $item->item_code)
                        ->lockForUpdate()
                        ->first();

                    if ($loadItem) {
                        $loadItem->qty = (float) $loadItem->qty + $quantity;
                        $loadItem->save();
                    } else {
                        $inventoryForDefaults = null;

                        if (!empty($item->inventory_item_id)) {
                            $inventoryForDefaults = InventoryItem::lockForUpdate()->find($item->inventory_item_id);
                        }

                        if (!$inventoryForDefaults) {
                            $inventoryForDefaults = InventoryItem::where('code', $item->item_code)
                                ->lockForUpdate()
                                ->first();
                        }

                        $mappedType = $inventoryForDefaults?->type === 'raw_material' ? 'raw_material' : 'finished_product';

                        LoadItem::create([
                            'load_id' => $lineLoadId,
                            'product_code' => $item->item_code,
                            'name' => $item->item_name,
                            'type' => $mappedType,
                            'out_price' => (float) ($inventoryForDefaults?->purchase_price ?? $inventoryForDefaults?->unit_price ?? $item->unit_price ?? 0),
                            'sell_price' => (float) ($inventoryForDefaults?->sell_price ?? $item->unit_price ?? 0),
                            'qty' => $quantity,
                            'loaded_qty' => $quantity,
                        ]);
                    }

                    $restored = true;
                    $restoredToLoadQty += $quantity;
                }

                if (!$restored) {
                    $inventory = null;

                    if (!empty($item->inventory_item_id)) {
                        $inventory = InventoryItem::lockForUpdate()->find($item->inventory_item_id);
                    }

                    if (!$inventory) {
                        $inventory = InventoryItem::where('code', $item->item_code)
                            ->lockForUpdate()
                            ->first();
                    }

                    if ($inventory) {
                        $inventory->current_stock = (float) $inventory->current_stock + $quantity;
                        $inventory->save();
                        $restoredToInventoryQty += $quantity;
                    }
                }
            }

            $pendingAmount = max(0, (float) $invoice->total - (float) $invoice->paid_amount);

            $returnedPaymentCount = 0;
            $returnedPaymentAmount = 0.0;
            $payments = DistributionPayment::where('distribution_invoice_id', $invoice->id)
                ->lockForUpdate()
                ->get();

            $returnStatus = $this->resolvePaymentCloseStatus();

            foreach ($payments as $payment) {
                $existingNotes = trim((string) ($payment->notes ?? ''));
                $returnNote = sprintf(
                    'Payment marked as closed due to invoice deletion: %s',
                    (string) $invoice->invoice_number
                );

                $payment->status = $returnStatus;
                $payment->notes = $existingNotes !== ''
                    ? ($existingNotes . "\n" . $returnNote)
                    : $returnNote;
                $payment->save();

                $returnedPaymentCount++;
                $returnedPaymentAmount += (float) ($payment->amount ?? 0);
            }

            if ($invoice->customer) {
                $currentOutstanding = (float) ($invoice->customer->outstanding ?? 0);
                $invoice->customer->outstanding = max(0, $currentOutstanding - $pendingAmount);
                $invoice->customer->save();
            }

            $invoice->delete();

            return [
                'restored_to_load_qty' => round($restoredToLoadQty, 2),
                'restored_to_inventory_qty' => round($restoredToInventoryQty, 2),
                'returned_payment_count' => $returnedPaymentCount,
                'returned_payment_amount' => round($returnedPaymentAmount, 2),
                'outstanding_reduced_by' => round($pendingAmount, 2),
            ];
        });

        return response()->json([
            'success' => true,
            'data' => $result,
            'message' => 'Distribution invoice deleted, stock rolled back, and related payments marked as returned',
        ]);
    }
}
