<?php

namespace App\Http\Controllers;

use App\Models\DistributionInvoice;
use App\Models\DistributionPayment;
use App\Models\DistributionReturn;
use App\Models\Employee;
use App\Models\InventoryItem;
use App\Models\Load;
use App\Models\LoadRoute;
use App\Services\Distribution\ReturnService;
use Illuminate\Http\Request;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\ValidationException;

class LoadController extends Controller
{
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

    /**
     * Display a listing of the resource.
     */
    public function index(Request $request): JsonResponse
    {
        $user = $request->user();

        $query = Load::with(['vehicle', 'driver', 'salesRef', 'route', 'loadRoutes.route']);

        if ($user) {
            $isAdmin = (!$user->employee_id) || $user->hasRole('Super Admin');

            if (!$isAdmin && $user->employee_id) {
                $accessibleEmployeeIds = $this->resolveAccessibleEmployeeIds((int) $user->employee_id);
                $query->whereIn('sales_ref_id', $accessibleEmployeeIds);
            }
        }

        $loads = $query->orderByDesc('id')->get();

        return response()->json($loads);
    }

    /**
     * Store a newly created resource in storage.
     */
    public function store(Request $request): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'load_number' => 'required|string|unique:loads',
            'vehicle_id' => 'required|exists:vehicles,id',
            'driver_id' => 'required|exists:employees,id',
            'sales_ref_id' => 'nullable|exists:employees,id',
            'route_id' => 'required|exists:routes,id',
            'status' => 'in:pending,in_transit,delivered,cancelled',
            'load_date' => 'required|date|after_or_equal:today',
            'delivery_date' => 'nullable|date|after_or_equal:load_date',
            'total_weight' => 'nullable|numeric|min:0',
            'notes' => 'nullable|string'
        ]);

        if ($validator->fails()) {
            return response()->json([
                'message' => 'Validation failed',
                'errors' => $validator->errors()
            ], 422);
        }

        $payload = $validator->validated();
        if (!array_key_exists('total_weight', $payload)) {
            $payload['total_weight'] = 0;
        }

        $load = DB::transaction(function () use ($payload) {
            $load = Load::create($payload);

            LoadRoute::create([
                'load_id' => $load->id,
                'route_id' => (int) $load->route_id,
                'sequence_no' => 1,
                'is_primary' => true,
            ]);

            return $load;
        });

        return response()->json([
            'message' => 'Load created successfully',
            'load' => $load->load(['vehicle', 'driver', 'salesRef', 'route', 'loadRoutes.route'])
        ], 201);
    }

    /**
     * Display the specified resource.
     */
    public function show(Load $load): JsonResponse
    {
        return response()->json($load->load(['vehicle', 'driver', 'salesRef', 'route', 'loadRoutes.route']));
    }

    /**
     * Update the specified resource in storage.
     */
    public function update(Request $request, Load $load): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'load_number' => 'required|string|unique:loads,load_number,' . $load->id,
            'vehicle_id' => 'required|exists:vehicles,id',
            'driver_id' => 'required|exists:employees,id',
            'sales_ref_id' => 'nullable|exists:employees,id',
            'route_id' => 'required|exists:routes,id',
            'status' => 'in:pending,in_transit,delivered,cancelled',
            'load_date' => 'required|date',
            'delivery_date' => 'nullable|date|after_or_equal:load_date',
            'total_weight' => 'nullable|numeric|min:0',
            'notes' => 'nullable|string'
        ]);

        if ($validator->fails()) {
            return response()->json([
                'message' => 'Validation failed',
                'errors' => $validator->errors()
            ], 422);
        }

        $payload = $validator->validated();

        DB::transaction(function () use ($load, $payload) {
            $load->update($payload);

            $primary = LoadRoute::where('load_id', $load->id)
                ->where('is_primary', true)
                ->first();

            if ($primary) {
                $primary->update([
                    'route_id' => (int) $load->route_id,
                    'sequence_no' => 1,
                ]);
            } else {
                LoadRoute::firstOrCreate(
                    [
                        'load_id' => $load->id,
                        'route_id' => (int) $load->route_id,
                    ],
                    [
                        'sequence_no' => 1,
                        'is_primary' => true,
                    ]
                );
            }
        });

        return response()->json([
            'message' => 'Load updated successfully',
            'load' => $load->load(['vehicle', 'driver', 'salesRef', 'route', 'loadRoutes.route'])
        ]);
    }

    public function addRoute(Request $request, Load $load): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'route_id' => 'required|exists:routes,id',
            'sequence_no' => 'nullable|integer|min:2',
        ]);

        if ($validator->fails()) {
            return response()->json([
                'message' => 'Validation failed',
                'errors' => $validator->errors(),
            ], 422);
        }

        $routeId = (int) $request->input('route_id');

        if (LoadRoute::where('load_id', $load->id)->where('route_id', $routeId)->exists()) {
            return response()->json([
                'message' => 'This route is already assigned to the load.',
            ], 422);
        }

        $maxSequence = (int) LoadRoute::where('load_id', $load->id)->max('sequence_no');
        $nextSequence = $maxSequence > 0 ? $maxSequence + 1 : 2;
        $sequenceNo = (int) ($request->input('sequence_no') ?: $nextSequence);

        $entry = LoadRoute::create([
            'load_id' => $load->id,
            'route_id' => $routeId,
            'sequence_no' => $sequenceNo,
            'is_primary' => false,
        ]);

        return response()->json([
            'message' => 'Additional route added successfully',
            'route' => $entry->load('route'),
            'load' => $load->fresh()->load(['vehicle', 'driver', 'salesRef', 'route', 'loadRoutes.route']),
        ], 201);
    }

    public function removeRoute(Load $load, LoadRoute $loadRoute): JsonResponse
    {
        if ((int) $loadRoute->load_id !== (int) $load->id) {
            return response()->json([
                'message' => 'Invalid route assignment for this load.',
            ], 422);
        }

        if ((bool) $loadRoute->is_primary === true || (int) $loadRoute->sequence_no === 1) {
            return response()->json([
                'message' => 'Primary route cannot be removed from load.',
            ], 422);
        }

        DB::transaction(function () use ($load, $loadRoute) {
            $loadRoute->delete();

            $entries = LoadRoute::where('load_id', $load->id)
                ->orderBy('sequence_no')
                ->orderBy('id')
                ->get();

            $nextSequence = 1;
            foreach ($entries as $entry) {
                $isPrimary = (bool) $entry->is_primary;
                if ($isPrimary) {
                    $entry->update(['sequence_no' => 1]);
                    $nextSequence = 2;
                    continue;
                }

                $entry->update(['sequence_no' => $nextSequence]);
                $nextSequence++;
            }
        });

        return response()->json([
            'message' => 'Additional route removed successfully',
            'load' => $load->fresh()->load(['vehicle', 'driver', 'salesRef', 'route', 'loadRoutes.route']),
        ]);
    }

    /**
     * Remove the specified resource from storage.
     */
    public function destroy(Load $load): JsonResponse
    {
        $load->delete();

        return response()->json([
            'message' => 'Load deleted successfully'
        ]);
    }

    /**
     * Delivery summary for one vehicle load.
     *
     * How invoice lines are priced (set in DistributionInvoiceController::createInvoiceRecord):
     *  - distribution_invoice_items.unit_price is the price AFTER the line discount (net, per unit).
     *  - distribution_invoice_items.discount is the line discount PER UNIT; line_total = qty x unit_price.
     *  - distribution_invoices.subtotal = sum(qty x (unit_price + discount)) (gross);
     *    distribution_invoices.discount = bill discount + all line discounts (+ any return the invoice
     *    form folded in); total = subtotal - discount, less any return taken off the bill separately.
     *
     * Figures:
     *  - Total Sale = sum of invoice totals for the load, counting only invoices that are sales
     *    (DistributionInvoice::countsAsSale: no DOs, no cancelled/deleted).
     *  - Line net = qty x unit_price (the line discount is already out of unit_price).
     *  - Bill discount of an invoice = max(0, sum of line nets - (invoice total + returns deducted from
     *    that invoice)). A return taken off the bill is not a discount. It is spread over the lines by net.
     *  - Cost = buying cost (load item out_price, else stock purchase price) x qty sold.
     *  - Profit = goods net - cost; margin = profit / goods net.
     */
    public function deliverySummary(Request $request, Load $load): JsonResponse
    {
        $fromDate = $load->load_date;
        $toDate = $load->delivery_date ?? now();

        $routeIds = $load->loadRoutes()->pluck('route_id')->values()->all();
        if (empty($routeIds)) {
            $routeIds = [$load->route_id];
        }

        $invoiceQuery = DistributionInvoice::with(['customer:id,shop_name,customer_code,route_id', 'items'])->countsAsSale();

        if (Schema::hasColumn('distribution_invoices', 'load_id')) {
            // Primary source: invoices explicitly linked to this load.
            $invoiceQuery->where('load_id', $load->id);
        } else {
            // Legacy fallback when load_id column does not exist.
            $invoiceQuery
                ->whereBetween('invoice_date', [$fromDate, $toDate])
                ->whereHas('customer', function ($q) use ($routeIds) {
                    $q->whereIn('route_id', $routeIds);
                });
        }

        $invoices = $invoiceQuery->get();

        $invoiceTotal = round((float) $invoices->sum('total'), 2);
        $invoiceCount = $invoices->count();
        $invoiceOutstanding = round((float) $invoices->reduce(fn ($sum, $invoice) => $sum + max(0, (float) $invoice->total - (float) $invoice->paid_amount), 0), 2);

        $invoiceIds = $invoices->pluck('id')->filter()->unique()->values();

        if ($invoiceIds->isEmpty()) {
            $payments = collect([]);
        } else {
            $paymentQuery = DistributionPayment::query()
                ->whereNotIn('status', ['bounced', 'returned', 'closed'])
                ->where(function ($q) use ($invoiceIds, $load) {
                    $q->whereIn('distribution_invoice_id', $invoiceIds->all());

                    if (Schema::hasColumn('distribution_payments', 'load_id')) {
                        $q->orWhere(function ($sub) use ($load) {
                            $sub->where('load_id', $load->id)
                                ->whereNull('distribution_invoice_id');
                        });
                    }
                });

            $payments = $paymentQuery->get([
                'id',
                'payment_number',
                'payment_date',
                'amount',
                'payment_method',
                'reference_no',
                'bank_name',
                'status',
            ]);
        }

        $totalCollected = (float) $payments->sum('amount');

        $byMethod = $payments->groupBy('payment_method')->map(function ($group) {
            return [
                'total' => (float) $group->sum('amount'),
                'count' => $group->count(),
            ];
        });

        $cheques = $payments->where('payment_method', 'check')->values();

        // Returns: invoice-linked and load-linked; rejected returns don't count.
        $returnsQuery = DistributionReturn::query()
            ->with(['customer:id,shop_name,customer_code', 'invoice:id,invoice_number', 'returnedItem:id,name,code,unit'])
            ->where('status', '!=', 'rejected')
            ->where(function ($q) use ($invoiceIds, $load) {
                $q->where('load_id', $load->id);
                if ($invoiceIds->isNotEmpty()) {
                    $q->orWhereIn('distribution_invoice_id', $invoiceIds->all());
                }
            });
        $returns = $returnsQuery->orderBy('return_date')->orderBy('id')->get();

        $returnDeductedByInvoice = [];
        foreach ($returns as $return) {
            if ($return->distribution_invoice_id && in_array($return->settlement_type, ReturnService::DEDUCTING_SETTLEMENTS, true)) {
                $id = (int) $return->distribution_invoice_id;
                $returnDeductedByInvoice[$id] = ($returnDeductedByInvoice[$id] ?? 0) + (float) $return->settlement_amount;
            }
        }

        $loadItems = $load->loadItems()->orderBy('id')->get(['id', 'product_code', 'name', 'qty', 'loaded_qty', 'out_price', 'sell_price']);
        $loadItemsByCode = $loadItems->groupBy('product_code');
        $purchasePriceById = InventoryItem::whereIn('id', $invoices->flatMap->items->pluck('inventory_item_id')->filter()->unique()->all())
            ->get(['id', 'purchase_price', 'unit_price'])
            ->mapWithKeys(fn ($i) => [(int) $i->id => (float) $i->purchase_price > 0 ? (float) $i->purchase_price : (float) $i->unit_price]);

        $blankRow = fn (string $code, string $name, ?string $unit) => [
            'item_code' => $code,
            'item_name' => $name,
            'unit' => $unit,
            'sold_qty' => 0.0,
            'gross_value' => 0.0,
            'line_discount' => 0.0,
            'bill_discount' => 0.0,
            'sold_value' => 0.0, // goods net: after line and bill discounts
            'unit_cost' => 0.0,
            'cost_value' => 0.0,
            'profit' => 0.0,
            'return_qty' => 0.0,
            'return_value' => 0.0,
            'exchange_return_qty' => 0.0,
            'not_for_sale_qty' => 0.0,
            'to_load_qty' => 0.0,
            'damaged_return_qty' => 0.0,
            'exchange_given_qty' => 0.0,
        ];

        $items = [];
        $totalBillDiscount = 0.0;
        foreach ($invoices as $invoice) {
            $lineNets = [];
            foreach ($invoice->items as $line) {
                $lineNets[(int) $line->id] = (float) $line->quantity * (float) $line->unit_price;
            }
            $lineNetSum = array_sum($lineNets);
            $billDiscount = max(0, round($lineNetSum - ((float) $invoice->total + ($returnDeductedByInvoice[(int) $invoice->id] ?? 0)), 2));
            $totalBillDiscount += $billDiscount;

            foreach ($invoice->items as $line) {
                $code = (string) $line->item_code;
                $items[$code] ??= $blankRow($code, (string) $line->item_name, $line->unit);

                $qty = (float) $line->quantity;
                $net = $lineNets[(int) $line->id];
                $share = $lineNetSum > 0 ? $billDiscount * $net / $lineNetSum : 0.0;
                $unitCost = $loadItemsByCode->has($code)
                    ? (float) $loadItemsByCode[$code]->first()->out_price
                    : (float) ($purchasePriceById[(int) $line->inventory_item_id] ?? 0);

                $items[$code]['sold_qty'] += $qty;
                $items[$code]['gross_value'] += $qty * ((float) $line->unit_price + (float) ($line->discount ?? 0));
                $items[$code]['line_discount'] += $qty * (float) ($line->discount ?? 0);
                $items[$code]['bill_discount'] += $share;
                $items[$code]['sold_value'] += $net - $share;
                $items[$code]['unit_cost'] = $unitCost;
                $items[$code]['cost_value'] += $qty * $unitCost;
            }
        }

        $returnRows = [];
        foreach ($returns as $return) {
            $lines = $this->summaryReturnLines($return);
            foreach ($lines as $line) {
                $code = $line['item_code'];
                $items[$code] ??= $blankRow($code, $line['item_name'], $return->returnedItem?->unit);
                $items[$code]['return_qty'] += $line['quantity'];
                $items[$code]['return_value'] += $line['amount'];
                $items[$code]['exchange_return_qty'] += $line['is_exchange'] ? $line['quantity'] : 0;
                $items[$code]['not_for_sale_qty'] += $line['stock_action'] === ReturnService::RETURN_ONLY ? $line['quantity'] : 0;
                $items[$code]['to_load_qty'] += $line['stock_action'] === ReturnService::ADD_TO_LOAD ? $line['quantity'] : 0;
                $items[$code]['damaged_return_qty'] += $line['is_damaged'] ? $line['quantity'] : 0;
            }

            // Replacements actually given out of this load for exchange lines.
            foreach ($return->stock_movements ?? [] as $move) {
                if (($move['kind'] ?? '') === 'exchange_out' && !empty($move['applied']) && (int) ($move['load_id'] ?? 0) === (int) $load->id) {
                    $code = (string) $move['item_code'];
                    $items[$code] ??= $blankRow($code, (string) ($move['item_name'] ?? $code), null);
                    $items[$code]['exchange_given_qty'] += (float) ($move['applied_qty'] ?? 0);
                }
            }

            $returnRows[] = [
                'id' => $return->id,
                'return_number' => $return->return_number,
                'return_date' => $return->return_date?->toDateString(),
                'status' => $return->status,
                'customer' => $return->customer ? ['id' => $return->customer->id, 'shop_name' => $return->customer->shop_name, 'customer_code' => $return->customer->customer_code] : null,
                'invoice' => $return->invoice ? ['id' => $return->invoice->id, 'invoice_number' => $return->invoice->invoice_number] : null,
                'settlement_type' => $return->settlement_type,
                'settlement_amount' => round((float) $return->settlement_amount, 2),
                'total_quantity' => round((float) $return->total_quantity, 2),
                'total_amount' => round((float) $return->total_amount, 2),
                'lines' => $lines,
            ];
        }

        foreach ($items as $code => $row) {
            $items[$code]['profit'] = $row['sold_value'] - $row['cost_value'];
            // Kept for the distribution dashboard and vehicle-loading report: sold less returned.
            $items[$code]['net_qty'] = $row['sold_qty'] - $row['return_qty'];
            $items[$code]['net_value'] = $row['sold_value'] - $row['return_value'];
            foreach ($items[$code] as $key => $value) {
                if (is_float($value)) {
                    $items[$code][$key] = round($value, 2);
                }
            }
        }
        $itemsCollection = collect($items)->sortByDesc('sold_value')->values();

        // Load balance: loaded qty is the original load only; balance is what is on the vehicle now.
        $balanceRows = [];
        foreach ($loadItemsByCode as $code => $rows) {
            $balanceRows[$code] = [
                'item_code' => (string) $code,
                'item_name' => (string) $rows->first()->name,
                'loaded_qty' => round((float) $rows->sum('loaded_qty'), 2),
                'balance_qty' => round((float) $rows->sum('qty'), 2),
                // Sellable when it was loaded or there is stock on the vehicle now (e.g. returned to load).
                'sellable' => (float) $rows->sum('loaded_qty') > 0 || (float) $rows->sum('qty') > 0,
            ];
        }
        foreach ($items as $code => $row) {
            // A product that is here only because of a not-for-sale return still gets a row, but can't be sold.
            $balanceRows[$code] ??= ['item_code' => $code, 'item_name' => $row['item_name'], 'loaded_qty' => 0.0, 'balance_qty' => 0.0, 'sellable' => false];
        }
        foreach ($balanceRows as $code => $row) {
            $item = $items[$code] ?? $blankRow((string) $code, $row['item_name'], null);
            $balanceRows[$code] += [
                'sold_qty' => $item['sold_qty'],
                'return_qty' => $item['return_qty'],
                'exchange_return_qty' => $item['exchange_return_qty'],
                'not_for_sale_qty' => $item['not_for_sale_qty'],
                'to_load_qty' => $item['to_load_qty'],
                'exchange_given_qty' => $item['exchange_given_qty'],
            ];
        }
        $balanceCollection = collect($balanceRows)->sortBy([['sellable', 'desc'], ['balance_qty', 'desc']])->values();

        $goodsNet = round((float) $itemsCollection->sum('sold_value'), 2);
        $totalCost = round((float) $itemsCollection->sum('cost_value'), 2);
        $totalProfit = round($goodsNet - $totalCost, 2);

        return response()->json([
            'success' => true,
            'data' => [
                'load' => [
                    'id' => $load->id,
                    'load_number' => $load->load_number,
                    'route_id' => $load->route_id,
                    'sales_ref_id' => $load->sales_ref_id,
                    'status' => $load->status,
                    'load_date' => $fromDate,
                    'delivery_date' => $load->delivery_date,
                ],
                'period' => [
                    'from' => $fromDate,
                    'to' => $toDate,
                ],
                'invoices' => [
                    'count' => $invoiceCount,
                    'total_amount' => $invoiceTotal, // Total Sale
                    'total_outstanding' => $invoiceOutstanding,
                    'goods_net' => $goodsNet,
                    'bill_discount' => round($totalBillDiscount, 2),
                    'returns_deducted' => round(array_sum($returnDeductedByInvoice), 2),
                    'total_cost' => $totalCost,
                    'total_profit' => $totalProfit,
                    'margin_pct' => $goodsNet > 0 ? round($totalProfit / $goodsNet * 100, 2) : 0.0,
                ],
                'payments' => [
                    'total_collected' => $totalCollected,
                    'by_method' => $byMethod,
                    'cheques' => $cheques,
                ],
                'returns' => $returnRows,
                'returns_summary' => [
                    'count' => count($returnRows),
                    'total_qty' => round((float) $itemsCollection->sum('return_qty'), 2),
                    'total_value' => round((float) collect($returnRows)->sum('total_amount'), 2),
                    'to_load_qty' => round((float) $itemsCollection->sum('to_load_qty'), 2),
                    'not_for_sale_qty' => round((float) $itemsCollection->sum('not_for_sale_qty'), 2),
                    'exchange_qty' => round((float) $itemsCollection->sum('exchange_return_qty'), 2),
                ],
                'items' => $itemsCollection,
                'load_balance' => $balanceCollection,
            ],
        ]);
    }

    /**
     * The lines of a return for the summary: from its saved stock moves, or (returns saved before those
     * existed) from the lines written into its notes, where damaged lines were never put back for sale.
     *
     * @return array<int, array{item_code: string, item_name: string, quantity: float, unit_price: float, amount: float, is_damaged: bool, is_exchange: bool, stock_action: string}>
     */
    private function summaryReturnLines(DistributionReturn $return): array
    {
        $moves = collect($return->stock_movements ?? [])->where('kind', 'return');
        $isExchangeSettlement = $return->settlement_type === 'item_exchange';

        if ($moves->isEmpty()) {
            $isDamagedReason = strtolower((string) $return->reason) === 'damaged_items';
            $parsed = ReturnService::parseNoteLines((string) $return->notes);
            if (empty($parsed) && $return->returnedItem && (float) $return->total_quantity > 0) {
                $parsed[] = [
                    'item_code' => (string) $return->returnedItem->code,
                    'item_name' => (string) $return->returnedItem->name,
                    'quantity' => (float) $return->total_quantity,
                    'unit_price' => (float) $return->total_amount / (float) $return->total_quantity,
                    'amount' => (float) $return->total_amount,
                    'is_damaged' => $isDamagedReason,
                    'is_exchange' => null,
                ];
            }

            $moves = collect($parsed)->map(function (array $line) use ($isDamagedReason) {
                $isDamaged = $isDamagedReason || !empty($line['is_damaged']);

                return array_merge($line, [
                    'is_damaged' => $isDamaged,
                    'stock_action' => $isDamaged ? ReturnService::RETURN_ONLY : ReturnService::ADD_TO_LOAD,
                ]);
            });
        }

        return $moves->map(function ($line) use ($isExchangeSettlement) {
            $qty = round((float) ($line['quantity'] ?? 0), 2);
            $price = round((float) ($line['unit_price'] ?? 0), 2);
            $amount = (float) ($line['amount'] ?? 0) > 0 ? (float) $line['amount'] : $qty * $price;

            return [
                'item_code' => trim((string) ($line['item_code'] ?? '')),
                'item_name' => trim((string) ($line['item_name'] ?? '')) ?: trim((string) ($line['item_code'] ?? '')),
                'quantity' => $qty,
                'unit_price' => $price,
                'amount' => round($amount, 2),
                'is_damaged' => (bool) ($line['is_damaged'] ?? false),
                'is_exchange' => (bool) ($line['is_exchange'] ?? $isExchangeSettlement),
                'stock_action' => (string) ($line['stock_action'] ?? ReturnService::ADD_TO_LOAD),
            ];
        })->filter(fn ($line) => $line['item_code'] !== '' && $line['quantity'] > 0)->values()->all();
    }

    public function complete(Request $request, Load $load): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'add_balance_to_main_stock' => 'required|boolean',
            'add_collected_cash_to_main_account' => 'nullable|boolean',
        ]);

        if ($validator->fails()) {
            return response()->json([
                'success' => false,
                'message' => 'Validation failed',
                'errors' => $validator->errors(),
            ], 422);
        }

        $addBalanceToMainStock = (bool) $request->boolean('add_balance_to_main_stock');
        $addCollectedCashToMainAccount = (bool) $request->boolean('add_collected_cash_to_main_account');

        if (in_array($load->status, ['delivered', 'cancelled'], true)) {
            return response()->json([
                'success' => false,
                'message' => 'This load is already completed or cancelled.',
            ], 422);
        }

        try {
            DB::transaction(function () use ($request, $load, $addBalanceToMainStock, $addCollectedCashToMainAccount) {
                $lockedLoad = Load::where('id', $load->id)->lockForUpdate()->firstOrFail();
                $items = $lockedLoad->loadItems()->lockForUpdate()->get();

                $remainingQty = round((float) $items->sum('qty'), 2);

                if ($addBalanceToMainStock && $remainingQty > 0) {
                    foreach ($items as $item) {
                        $qty = round((float) ($item->qty ?? 0), 2);
                        if ($qty <= 0) {
                            continue;
                        }

                        // Prefer exact variant by product code + load batch no, fallback to product code.
                        $inventory = InventoryItem::where('code', $item->product_code)
                            ->where(function ($q) use ($lockedLoad) {
                                $q->whereRaw("JSON_UNQUOTE(JSON_EXTRACT(additional_info, '$.batch_no')) = ?", [$lockedLoad->load_number])
                                    ->orWhereRaw("JSON_UNQUOTE(JSON_EXTRACT(additional_info, '$.last_batch_no')) = ?", [$lockedLoad->load_number])
                                    ->orWhereRaw("JSON_UNQUOTE(JSON_EXTRACT(additional_info, '$.vehicle_load_batch_no')) = ?", [$lockedLoad->load_number]);
                            })
                            ->lockForUpdate()
                            ->first();

                        if (!$inventory) {
                            $inventory = InventoryItem::where('code', $item->product_code)
                                ->lockForUpdate()
                                ->first();
                        }

                        if (!$inventory) {
                            $inventory = InventoryItem::create([
                                'name' => $item->name,
                                'code' => $item->product_code,
                                'description' => 'Auto-created from load completion stock return.',
                                'type' => 'finished_good',
                                'category' => 'Main Store',
                                'unit' => 'pcs',
                                'current_stock' => 0,
                                'minimum_stock' => 0,
                                'maximum_stock' => null,
                                'unit_price' => (float) ($item->out_price ?? 0),
                                'purchase_price' => (float) ($item->out_price ?? 0),
                                'sell_price' => (float) ($item->sell_price ?? 0),
                                'location' => 'Main Store',
                                'status' => 'active',
                                'additional_info' => [
                                    'batch_no' => $lockedLoad->load_number,
                                    'vehicle_load_batch_no' => $lockedLoad->load_number,
                                    'source' => 'load_complete_return',
                                ],
                            ]);
                        }

                        $info = $inventory->additional_info ?? [];
                        $info['batch_no'] = $info['batch_no'] ?? $lockedLoad->load_number;
                        $info['vehicle_load_batch_no'] = $lockedLoad->load_number;
                        $info['last_returned_load_id'] = $lockedLoad->id;
                        $info['last_returned_at'] = now()->toDateTimeString();
                        $inventory->additional_info = $info;

                        $inventory->current_stock = round((float) ($inventory->current_stock ?? 0) + $qty, 2);
                        $inventory->save();

                        $item->qty = 0;
                        $item->save();
                    }

                    $remainingQty = 0;
                }

                $today = now()->startOfDay();
                $loadDate = $lockedLoad->load_date ? \Carbon\Carbon::parse($lockedLoad->load_date)->startOfDay() : $today;
                $deliveryDate = $loadDate->greaterThan($today) ? $loadDate : $today;

                $updatePayload = [
                    'status' => 'delivered',
                    'delivery_date' => $deliveryDate->toDateString(),
                ];

                // Backward compatibility: allow completion even before new column migration is applied.
                if (Schema::hasColumn('loads', 'has_vehicle_balance')) {
                    $updatePayload['has_vehicle_balance'] = $remainingQty > 0;
                }

                $lockedLoad->update($updatePayload);

                $cashCollectedForLoad = (float) DistributionPayment::query()
                    ->where('load_id', $lockedLoad->id)
                    ->whereRaw("LOWER(TRIM(COALESCE(payment_method, ''))) = 'cash'")
                    ->where(function ($query) {
                        $query->whereNull('status')
                            ->orWhereRaw("LOWER(TRIM(status)) != 'closed'");
                    })
                    ->sum('amount');

                if ($addCollectedCashToMainAccount && $cashCollectedForLoad > 0) {
                    if (!Schema::hasTable('delivery_completion_cash_transfers')) {
                        throw ValidationException::withMessages([
                            'add_collected_cash_to_main_account' => ['Delivery completion cash transfer table is not available. Please run database migrations.'],
                        ]);
                    }

                    DB::table('delivery_completion_cash_transfers')->insert([
                        'load_id' => $lockedLoad->id,
                        'load_number' => (string) $lockedLoad->load_number,
                        'delivery_date' => $deliveryDate->toDateString(),
                        'amount' => $cashCollectedForLoad,
                        'status' => 'pending',
                        'requested_at' => now(),
                        'requested_by' => $request->user()?->id,
                        'note' => sprintf(
                            'Pending transfer from Delivery Cash to Main Cash. Load %s completed.',
                            $lockedLoad->load_number
                        ),
                        'created_at' => now(),
                        'updated_at' => now(),
                    ]);
                }
            });
        } catch (ValidationException $e) {
            return response()->json([
                'success' => false,
                'message' => 'Validation failed',
                'errors' => $e->errors(),
            ], 422);
        }

        return response()->json([
            'success' => true,
            'message' => $addBalanceToMainStock
                ? ($addCollectedCashToMainAccount
                    ? 'Load completed, remaining vehicle quantities moved to main stock, and collected cash sent for main account acceptance.'
                    : 'Load completed and remaining vehicle quantities moved to main stock.')
                : ($addCollectedCashToMainAccount
                    ? 'Load completed, and collected cash sent for main account acceptance. Remaining balance is marked in vehicle.'
                    : 'Load completed without stock return. Remaining balance is marked in vehicle.'),
            'load' => $load->fresh(['vehicle', 'driver', 'salesRef', 'route']),
        ]);
    }
}
