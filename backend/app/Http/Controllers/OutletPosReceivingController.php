<?php

namespace App\Http\Controllers;

use App\Models\InventoryItem;
use App\Models\Outlet;
use App\Models\StockTransfer;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;

/**
 * Receiving stock at the outlet (/outlet-pos, Receive stock). Stock the factory sends waits here until the
 * outlet checks it in:
 *  - Accept: the outlet counts what arrived. Anything short is noted on the transfer for the factory to
 *    follow up; only what arrived is added to the outlet's stock.
 *  - Send back: nothing is kept; every line goes back into the factory's stock.
 */
class OutletPosReceivingController extends Controller
{
    /** Transfers waiting to be received, and the ones received or sent back recently. */
    public function index(Request $request): JsonResponse
    {
        $outlet = Outlet::forPosUser($request->user());
        if (!$outlet) {
            return $this->notOutletStaff();
        }
        if (!StockTransfer::tracksReceiving()) {
            return response()->json(['data' => ['pending' => [], 'recent' => []]]);
        }

        $pending = StockTransfer::query()
            ->where('outlet_id', $outlet->id)
            ->where('status', StockTransfer::PENDING)
            ->with(['inventoryItem:id,name,code,unit', 'transferredByUser:id,name'])
            ->orderBy('transferred_at')
            ->orderBy('id')
            ->get();

        $recentRefs = StockTransfer::query()
            ->where('outlet_id', $outlet->id)
            ->whereIn('status', [StockTransfer::ACCEPTED, StockTransfer::RETURNED])
            ->whereNotNull('received_at')
            ->groupBy('transfer_reference')
            ->selectRaw('transfer_reference, MAX(received_at) as received_at')
            ->orderByDesc('received_at')
            ->limit(15)
            ->pluck('transfer_reference');

        $recent = StockTransfer::query()
            ->where('outlet_id', $outlet->id)
            ->whereIn('transfer_reference', $recentRefs)
            ->with(['inventoryItem:id,name,code,unit', 'transferredByUser:id,name', 'receivedByUser:id,name'])
            ->orderBy('id')
            ->get();

        return response()->json([
            'data' => [
                'pending' => $this->group($pending, $outlet),
                'recent' => collect($this->group($recent, $outlet))->sortByDesc('received_at')->values(),
            ],
        ]);
    }

    /** Checks a transfer in. Lines not listed are taken as arrived in full. */
    public function accept(Request $request, string $reference): JsonResponse
    {
        $outlet = Outlet::forPosUser($request->user());
        if (!$outlet) {
            return $this->notOutletStaff();
        }

        $validator = Validator::make($request->all(), [
            'lines' => ['nullable', 'array'],
            'lines.*.id' => ['required', 'integer'],
            'lines.*.received_quantity' => ['required', 'numeric', 'min:0'],
            'note' => ['nullable', 'string', 'max:255'],
        ]);
        if ($validator->fails()) {
            return response()->json(['message' => $validator->errors()->first(), 'errors' => $validator->errors()], 422);
        }
        $counted = collect($request->input('lines', []))->keyBy(fn ($l) => (int) $l['id']);
        $note = trim((string) $request->input('note', '')) ?: null;

        return DB::transaction(function () use ($request, $outlet, $reference, $counted, $note) {
            $lines = $this->pendingLines($outlet, $reference);
            if ($lines->isEmpty()) {
                return $this->notPending();
            }

            $short = false;
            foreach ($lines as $line) {
                $received = $counted->has($line->id) ? round((float) $counted[$line->id]['received_quantity'], 2) : (float) $line->quantity;
                if ($received - (float) $line->quantity > 0.004) {
                    $name = $line->inventoryItem?->name ?? 'an item';

                    return response()->json(['message' => "More {$name} was counted than was sent. Count it again, or ask the factory to send another transfer for the extra."], 422);
                }
                $line->received_quantity = $received;
                $short = $short || $received + 0.004 < (float) $line->quantity;
            }
            if ($short && !$note) {
                return response()->json(['message' => 'Some items arrived short. Add a note saying what happened, so the factory can follow it up.'], 422);
            }

            foreach ($lines as $line) {
                $line->forceFill([
                    'status' => StockTransfer::ACCEPTED,
                    'received_by' => $request->user()->id,
                    'received_at' => now(),
                    'receive_note' => $note,
                ])->save();
            }

            return response()->json([
                'message' => $short ? 'Received, with the shortage noted for the factory.' : 'Received. The stock is now in the outlet.',
                'data' => $this->group($lines->fresh(['inventoryItem:id,name,code,unit', 'transferredByUser:id,name', 'receivedByUser:id,name']), $outlet)[0] ?? null,
            ]);
        });
    }

    /** Refuses a whole transfer: nothing is kept at the outlet and every line returns to the factory's stock. */
    public function sendBack(Request $request, string $reference): JsonResponse
    {
        $outlet = Outlet::forPosUser($request->user());
        if (!$outlet) {
            return $this->notOutletStaff();
        }
        $note = trim((string) $request->input('note', ''));
        if ($note === '' || mb_strlen($note) > 255) {
            return response()->json(['message' => 'Say why the stock is being sent back (up to 255 characters).'], 422);
        }

        return DB::transaction(function () use ($request, $outlet, $reference, $note) {
            $lines = $this->pendingLines($outlet, $reference);
            if ($lines->isEmpty()) {
                return $this->notPending();
            }

            foreach ($lines as $line) {
                InventoryItem::query()->whereKey($line->inventory_item_id)->lockForUpdate()->first()?->increment('current_stock', (float) $line->quantity);
                $line->forceFill([
                    'status' => StockTransfer::RETURNED,
                    'received_quantity' => 0,
                    'received_by' => $request->user()->id,
                    'received_at' => now(),
                    'receive_note' => $note,
                ])->save();
            }

            return response()->json(['message' => 'Sent back. The stock has been returned to the factory.']);
        });
    }

    /** The transfer's lines that are still waiting, locked so two counters can't check it in at once. */
    private function pendingLines(Outlet $outlet, string $reference): Collection
    {
        if (!StockTransfer::tracksReceiving()) {
            return collect();
        }

        return StockTransfer::query()
            ->where('outlet_id', $outlet->id)
            ->where('transfer_reference', $reference)
            ->where('status', StockTransfer::PENDING)
            ->with('inventoryItem:id,name,code,unit')
            ->lockForUpdate()
            ->orderBy('id')
            ->get();
    }

    /**
     * Lines grouped into transfers, as the screen shows them.
     *
     * Prices come from the transfer lines, kept as they were on the day it was sent: a franchise outlet is
     * invoiced the selling price less its discount; a company-owned outlet gets no invoice, and the stock
     * is only valued at the selling price. A franchise pays for what arrived, so a shortage lowers the bill.
     */
    private function group(Collection $lines, Outlet $outlet): array
    {
        return $lines->groupBy('transfer_reference')->map(function (Collection $group, string $reference) use ($outlet) {
            $first = $group->first();
            $status = $group->contains('status', StockTransfer::PENDING) ? StockTransfer::PENDING : $first->status;

            // Older transfers didn't keep the business model: fall back to the outlet's.
            $model = $first->business_model ?: ($outlet->business_model ?: 'company_owned');
            $franchise = $model === 'franchise';
            $discount = $first->business_model ? (float) $first->discount_percent : $outlet->supplyDiscount();
            $unit = function (StockTransfer $l) use ($franchise, $discount): float {
                if (!$franchise) {
                    return round((float) $l->sell_price, 2);
                }

                return $l->unit_price !== null ? round((float) $l->unit_price, 2) : round((float) $l->sell_price * (1 - $discount / 100), 2);
            };
            $arrived = fn (StockTransfer $l) => (float) ($l->received_quantity ?? $l->quantity);

            $atSell = round((float) $group->sum(fn ($l) => (float) $l->sell_price * (float) $l->quantity), 2);
            $invoiceSent = round((float) $group->sum(fn ($l) => round($unit($l) * (float) $l->quantity, 2)), 2);
            $invoiceArrived = round((float) $group->sum(fn ($l) => round($unit($l) * $arrived($l), 2)), 2);
            $terms = $franchise ? $outlet->payment_terms : null;
            $creditDays = $terms === 'credit' ? (int) $outlet->credit_days : null;

            return [
                'business_model' => $franchise ? 'franchise' : 'company_owned',
                'discount_percent' => $franchise ? round($discount, 2) : 0.0,
                'value_at_sell_price' => $atSell,
                'discount_amount' => $franchise ? round($atSell - $invoiceSent, 2) : 0.0,
                // Franchise: what the outlet is invoiced for what was sent, and for what actually arrived.
                'invoice_total' => $franchise ? $invoiceSent : null,
                'invoice_for_received' => $franchise ? $invoiceArrived : null,
                'payment_terms' => $terms,
                'credit_days' => $creditDays,
                'due_date' => $creditDays && $first->transferred_at ? $first->transferred_at->copy()->addDays($creditDays)->toDateString() : null,
                'reference' => $reference,
                'status' => $status,
                'sent_at' => $first->transferred_at?->toIso8601String(),
                'sent_by' => $first->transferredByUser?->name,
                'notes' => $first->notes,
                'received_at' => $first->received_at?->toIso8601String(),
                'received_by' => $first->receivedByUser?->name,
                'receive_note' => $first->receive_note,
                'total_quantity' => round((float) $group->sum('quantity'), 2),
                'total_received' => round((float) $group->sum(fn ($l) => (float) ($l->received_quantity ?? $l->quantity)), 2),
                'value' => round((float) $group->sum(fn ($l) => (float) $l->sell_price * (float) $l->quantity), 2),
                'lines' => $group->map(fn (StockTransfer $l) => [
                    'id' => $l->id,
                    'item' => $l->inventoryItem?->name ?? 'Item',
                    'code' => $l->inventoryItem?->code,
                    'unit' => $l->inventoryItem?->unit,
                    'quantity' => (float) $l->quantity,
                    'received_quantity' => $l->received_quantity !== null ? (float) $l->received_quantity : null,
                    'sell_price' => (float) $l->sell_price,
                    'unit_price' => $unit($l), // franchise: what the outlet pays for one; company-owned: the selling price
                ])->values(),
            ];
        })->values()->all();
    }

    private function notPending(): JsonResponse
    {
        return response()->json(['message' => 'This transfer is not waiting to be received any more. It may already have been checked in at another counter.'], 409);
    }

    private function notOutletStaff(): JsonResponse
    {
        return response()->json([
            'message' => "This login doesn't belong to an active outlet. Sign in with the outlet's login or a cashier login.",
        ], 403);
    }
}
