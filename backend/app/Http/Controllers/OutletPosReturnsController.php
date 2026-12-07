<?php

namespace App\Http\Controllers;

use App\Models\Outlet;
use App\Models\OutletStockReturn;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;

/**
 * Returning stock to the factory (/outlet-pos, Return to factory). At closing time the outlet sends back
 * what it didn't sell; expired or damaged goods go back the same way.
 *
 * Sending a return takes the items out of the outlet's stock straight away, so they can't be sold while
 * they are on the van. The factory counts them in (Stock → Outlet returns). A return can be cancelled until
 * the factory has received it, which puts the items back into the outlet's stock.
 */
class OutletPosReturnsController extends OutletPosSaleController
{
    /** What can be sent back now, and the returns sent recently. */
    public function index(Request $request): JsonResponse
    {
        $outlet = Outlet::forPosUser($request->user());
        if (!$outlet) {
            return $this->notOutletStaff();
        }
        if (!OutletStockReturn::tableExists()) {
            return response()->json(['message' => 'Returns are not set up yet. Ask the administrator to update the system.'], 503);
        }

        $items = $this->stock($outlet->id)
            ->filter(fn ($r) => (float) $r->available_qty > 0.0005)
            ->map(fn ($r) => [
                'id' => (int) $r->inventory_item_id,
                'code' => (string) ($r->code ?? ''),
                'name' => (string) $r->name,
                'unit' => $r->unit,
                'category' => trim((string) ($r->category ?? '')) ?: 'Other',
                'price' => round((float) $r->price, 2),
                'your_price' => $outlet->supplyPrice((float) $r->price),
                'available' => round((float) $r->available_qty, 3),
            ])->values();

        $returns = DB::table('outlet_stock_returns')
            ->where('outlet_id', $outlet->id)
            ->orderByDesc('sent_at')
            ->orderByDesc('id')
            ->limit(30)
            ->get();

        return response()->json(['data' => [
            'outlet' => [
                'name' => $outlet->name,
                'business_model' => $outlet->business_model,
                'discount_percent' => $outlet->supplyDiscount(),
            ],
            'items' => $items,
            'returns' => $this->present($returns),
            'pending_count' => DB::table('outlet_stock_returns')->where('outlet_id', $outlet->id)->where('status', OutletStockReturn::PENDING)->count(),
        ]]);
    }

    /** Send items back to the factory. */
    public function store(Request $request): JsonResponse
    {
        $outlet = Outlet::forPosUser($request->user());
        if (!$outlet) {
            return $this->notOutletStaff();
        }
        if (!OutletStockReturn::tableExists()) {
            return response()->json(['message' => 'Returns are not set up yet. Ask the administrator to update the system.'], 503);
        }

        $validator = Validator::make($request->all(), [
            'reason' => 'required|in:' . implode(',', OutletStockReturn::REASONS),
            'note' => 'nullable|string|max:255',
            'items' => 'required|array|min:1|max:200',
            'items.*.inventory_item_id' => 'required|integer',
            'items.*.quantity' => 'required|numeric|gt:0|max:1000000',
        ], [
            'items.required' => 'Pick at least one item to send back.',
            'items.*.quantity.gt' => 'Each quantity must be more than zero.',
        ]);
        if ($validator->fails()) {
            return response()->json(['message' => $validator->errors()->first(), 'errors' => $validator->errors()], 422);
        }
        $reason = $request->input('reason');
        $note = trim((string) $request->input('note', '')) ?: null;
        if ($reason === 'other' && !$note) {
            return response()->json(['message' => 'Say why the items are being sent back.'], 422);
        }

        // The same item twice adds up to one line.
        $wanted = collect($request->input('items'))
            ->groupBy(fn ($l) => (int) $l['inventory_item_id'])
            ->map(fn ($ls) => round((float) $ls->sum(fn ($l) => (float) $l['quantity']), 3));

        return DB::transaction(function () use ($request, $outlet, $wanted, $reason, $note) {
            // One return or sale at a time per outlet, so stock is checked against what is really left.
            Outlet::query()->whereKey($outlet->id)->lockForUpdate()->first();
            $stock = $this->stock($outlet->id)->keyBy('inventory_item_id');

            foreach ($wanted as $itemId => $qty) {
                $row = $stock->get($itemId);
                $available = $row ? round((float) $row->available_qty, 3) : 0.0;
                if (!$row || $qty > $available + 0.0005) {
                    $name = $row->name ?? 'This item';

                    return response()->json([
                        'message' => "{$name}: only " . rtrim(rtrim(number_format(max($available, 0), 3, '.', ''), '0'), '.') . ' left to send back.',
                    ], 422);
                }
            }

            $now = now();
            $id = DB::table('outlet_stock_returns')->insertGetId([
                'outlet_id' => $outlet->id,
                'reference' => OutletStockReturn::newReference($outlet->code),
                'reason' => $reason,
                'note' => $note,
                'status' => OutletStockReturn::PENDING,
                'business_model' => $outlet->business_model,
                'discount_percent' => $outlet->supplyDiscount(),
                'sent_by' => $request->user()->id,
                'sent_at' => $now,
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            DB::table('outlet_stock_return_lines')->insert($wanted->map(function ($qty, $itemId) use ($id, $stock, $outlet, $now) {
                $row = $stock->get($itemId);
                $sell = round((float) $row->price, 2);

                return [
                    'return_id' => $id,
                    'inventory_item_id' => $itemId,
                    'item_name' => mb_substr((string) $row->name, 0, 150),
                    'unit' => $row->unit,
                    'quantity' => $qty,
                    'sell_price' => $sell,
                    'unit_price' => $outlet->supplyPrice($sell),
                    'created_at' => $now,
                    'updated_at' => $now,
                ];
            })->values()->all());

            $return = $this->present(DB::table('outlet_stock_returns')->where('id', $id)->get())->first();

            return response()->json([
                'message' => "Return {$return['reference']} sent. The factory will count it in.",
                'data' => $return,
            ], 201);
        });
    }

    /** Take back a return the factory hasn't received yet; the items come back into the outlet's stock. */
    public function cancel(Request $request, int $id): JsonResponse
    {
        $outlet = Outlet::forPosUser($request->user());
        if (!$outlet) {
            return $this->notOutletStaff();
        }

        return DB::transaction(function () use ($request, $outlet, $id) {
            $return = DB::table('outlet_stock_returns')->where('id', $id)->where('outlet_id', $outlet->id)->lockForUpdate()->first();
            if (!$return) {
                return response()->json(['message' => 'Return not found.'], 404);
            }
            if ($return->status !== OutletStockReturn::PENDING) {
                return response()->json(['message' => 'The factory has already dealt with this return, so it can\'t be cancelled.'], 422);
            }

            DB::table('outlet_stock_returns')->where('id', $id)->update([
                'status' => OutletStockReturn::CANCELLED,
                'cancelled_by' => $request->user()->id,
                'cancelled_at' => now(),
                'updated_at' => now(),
            ]);

            return response()->json(['message' => 'Return cancelled. The items are back in your stock.']);
        });
    }

    /** Returns with their lines, totals and who handled them. Shared with the factory screen. */
    public static function present(Collection $returns): Collection
    {
        if ($returns->isEmpty()) {
            return collect();
        }

        $lines = DB::table('outlet_stock_return_lines')
            ->whereIn('return_id', $returns->pluck('id'))
            ->orderBy('id')
            ->get()
            ->groupBy('return_id');
        $userIds = $returns->flatMap(fn ($r) => [$r->sent_by, $r->received_by, $r->cancelled_by])->filter()->unique();
        $names = $userIds->isEmpty() ? collect() : DB::table('users')->whereIn('id', $userIds)->pluck('name', 'id');
        $outlets = DB::table('outlets')->whereIn('id', $returns->pluck('outlet_id')->unique())->get(['id', 'name', 'code'])->keyBy('id');

        return $returns->map(function ($r) use ($lines, $names, $outlets) {
            $own = ($lines[$r->id] ?? collect())->map(fn ($l) => [
                'id' => (int) $l->id,
                'inventory_item_id' => (int) $l->inventory_item_id,
                'name' => $l->item_name,
                'unit' => $l->unit,
                'quantity' => round((float) $l->quantity, 3),
                'received_quantity' => $l->received_quantity === null ? null : round((float) $l->received_quantity, 3),
                'restocked_quantity' => $l->restocked_quantity === null ? null : round((float) $l->restocked_quantity, 3),
                'wasted_quantity' => ($l->wasted_quantity ?? null) === null ? null : round((float) $l->wasted_quantity, 3),
                'waste_reason' => $l->waste_reason ?? null,
                'cost_price' => ($l->cost_price ?? null) === null ? null : round((float) $l->cost_price, 2),
                'sell_price' => round((float) $l->sell_price, 2),
                'unit_price' => round((float) $l->unit_price, 2),
            ])->values();
            $received = $r->status === OutletStockReturn::RECEIVED;
            // A franchise outlet paid for these; what comes back is credited at what it paid.
            $creditQty = fn ($l) => $received ? (float) $l['received_quantity'] : (float) $l['quantity'];
            $outlet = $outlets[$r->outlet_id] ?? null;

            return [
                'id' => (int) $r->id,
                'reference' => $r->reference,
                'outlet' => $outlet ? ['id' => (int) $outlet->id, 'name' => $outlet->name, 'code' => $outlet->code] : null,
                'reason' => $r->reason,
                'note' => $r->note,
                'status' => $r->status,
                'business_model' => $r->business_model,
                'discount_percent' => round((float) $r->discount_percent, 2),
                'sent_by' => $names[$r->sent_by ?? ''] ?? null,
                'sent_at' => $r->sent_at,
                'received_by' => $names[$r->received_by ?? ''] ?? null,
                'received_at' => $r->received_at,
                'receive_note' => $r->receive_note,
                'cancelled_by' => $names[$r->cancelled_by ?? ''] ?? null,
                'cancelled_at' => $r->cancelled_at,
                'item_count' => $own->count(),
                'total_quantity' => round((float) $own->sum('quantity'), 3),
                'received_total' => $received ? round((float) $own->sum('received_quantity'), 3) : null,
                'restocked_total' => $received ? round((float) $own->sum('restocked_quantity'), 3) : null,
                'wasted_total' => $received ? round((float) $own->sum('wasted_quantity'), 3) : null,
                'waste_cost' => $received ? round((float) $own->sum(fn ($l) => (float) $l['wasted_quantity'] * (float) $l['cost_price']), 2) : null,
                'value_at_sell_price' => round((float) $own->sum(fn ($l) => $l['quantity'] * $l['sell_price']), 2),
                'credit_value' => $r->business_model === 'franchise'
                    ? round((float) $own->sum(fn ($l) => $creditQty($l) * $l['unit_price']), 2)
                    : 0.0,
                'lines' => $own,
            ];
        })->values();
    }
}
