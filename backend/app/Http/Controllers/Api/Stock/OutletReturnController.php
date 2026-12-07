<?php

namespace App\Http\Controllers\Api\Stock;

use App\Http\Controllers\Controller;
use App\Http\Controllers\OutletPosReturnsController;
use App\Models\InventoryItem;
use App\Models\OutletStockReturn;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;

/**
 * Outlet returns (Stock → Outlet returns): leftovers and spoiled goods the outlets send back.
 * The store counts each line in and says how much goes back on the shelf; that much is added to the
 * factory's stock. The rest (damaged, expired, missing) is written off and noted on the return.
 */
class OutletReturnController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        if (!OutletStockReturn::tableExists()) {
            return response()->json(['data' => [], 'counts' => ['pending' => 0, 'received' => 0, 'cancelled' => 0]]);
        }
        $request->validate([
            'status' => 'nullable|in:pending,received,cancelled,all',
            'outlet_id' => 'nullable|integer',
            'reason' => 'nullable|in:' . implode(',', OutletStockReturn::REASONS),
            'from' => 'nullable|date',
            'to' => 'nullable|date',
            'q' => 'nullable|string|max:60',
        ]);
        $status = (string) $request->input('status', 'pending');

        $base = DB::table('outlet_stock_returns')
            ->when($request->filled('outlet_id'), fn ($q) => $q->where('outlet_id', (int) $request->input('outlet_id')))
            ->when($request->filled('reason'), fn ($q) => $q->where('reason', $request->input('reason')))
            ->when($request->filled('from'), fn ($q) => $q->whereDate('sent_at', '>=', $request->input('from')))
            ->when($request->filled('to'), fn ($q) => $q->whereDate('sent_at', '<=', $request->input('to')))
            ->when($request->filled('q'), fn ($q) => $q->where('reference', 'like', '%' . trim((string) $request->input('q')) . '%'));

        $counts = (clone $base)->groupBy('status')->selectRaw('status, COUNT(*) as n')->pluck('n', 'status');

        // Waste from returns counted in (within the filters): how much, and what it cost the factory.
        $waste = DB::table('outlet_stock_return_lines as rl')
            ->whereIn('rl.return_id', (clone $base)->where('status', OutletStockReturn::RECEIVED)->select('id'))
            ->where('rl.wasted_quantity', '>', 0)
            ->selectRaw('COUNT(DISTINCT rl.return_id) as returns, COALESCE(SUM(rl.wasted_quantity),0) as qty, COALESCE(SUM(rl.wasted_quantity * COALESCE(rl.cost_price,0)),0) as cost, COALESCE(SUM(rl.wasted_quantity * rl.sell_price),0) as sell')
            ->first();

        $returns = (clone $base)
            ->when($status !== 'all', fn ($q) => $q->where('status', $status))
            ->orderByRaw("CASE status WHEN 'pending' THEN 0 ELSE 1 END")
            ->orderByDesc('sent_at')
            ->orderByDesc('id')
            ->limit(300)
            ->get();

        $presented = OutletPosReturnsController::present($returns);
        // The factory's stock now, so the store keeper sees what restocking does.
        // and its cost now, so the waste can be valued before it is saved.
        $items = InventoryItem::query()
            ->whereIn('id', $presented->flatMap(fn ($r) => collect($r['lines'])->pluck('inventory_item_id'))->unique())
            ->get(['id', 'current_stock', 'unit_price', 'purchase_price'])
            ->keyBy('id');

        return response()->json([
            'data' => $presented->map(function ($r) use ($items) {
                $r['lines'] = collect($r['lines'])->map(function ($l) use ($items) {
                    $item = $items[$l['inventory_item_id']] ?? null;

                    return $l + [
                        'current_stock' => round((float) ($item->current_stock ?? 0), 3),
                        'current_cost' => round((float) ($item ? ($item->unit_price ?: $item->purchase_price ?: 0) : 0), 2),
                    ];
                })->all();

                return $r;
            })->values(),
            'counts' => [
                'pending' => (int) ($counts['pending'] ?? 0),
                'received' => (int) ($counts['received'] ?? 0),
                'cancelled' => (int) ($counts['cancelled'] ?? 0),
            ],
            'waste' => [
                'returns' => (int) ($waste->returns ?? 0),
                'quantity' => round((float) ($waste->qty ?? 0), 3),
                'cost' => round((float) ($waste->cost ?? 0), 2),
                'sell_value' => round((float) ($waste->sell ?? 0), 2),
            ],
            'outlets' => DB::table('outlets')->orderBy('name')->get(['id', 'name']),
        ]);
    }

    /** Count a return in. Per line: how many arrived, and how many of those go back into stock. */
    public function receive(Request $request, int $id): JsonResponse
    {
        if (!OutletStockReturn::tableExists()) {
            return response()->json(['message' => 'Returns are not set up yet.'], 503);
        }
        $validator = Validator::make($request->all(), [
            'note' => 'nullable|string|max:255',
            'lines' => 'required|array|min:1',
            'lines.*.id' => 'required|integer',
            'lines.*.restock_quantity' => 'required|numeric|min:0',
            'lines.*.waste_quantity' => 'nullable|numeric|min:0',
            'lines.*.waste_reason' => 'nullable|in:' . implode(',', OutletStockReturn::WASTE_REASONS),
        ]);
        if ($validator->fails()) {
            return response()->json(['message' => $validator->errors()->first(), 'errors' => $validator->errors()], 422);
        }
        $input = collect($request->input('lines'))->keyBy(fn ($l) => (int) $l['id']);
        $note = trim((string) $request->input('note', '')) ?: null;

        return DB::transaction(function () use ($request, $id, $input, $note) {
            $return = DB::table('outlet_stock_returns')->where('id', $id)->lockForUpdate()->first();
            if (!$return) {
                return response()->json(['message' => 'Return not found.'], 404);
            }
            if ($return->status !== OutletStockReturn::PENDING) {
                return response()->json(['message' => $return->status === OutletStockReturn::CANCELLED
                    ? 'The outlet cancelled this return.'
                    : 'This return has already been received.'], 422);
            }

            $lines = DB::table('outlet_stock_return_lines')->where('return_id', $id)->get();
            // Every unit that arrived is either added to stock or marked as waste; anything else is missing.
            $lines = $lines->map(function ($line) use ($input) {
                $given = $input->get((int) $line->id);
                $line->restock = $given ? round((float) $given['restock_quantity'], 3) : null;
                $line->waste = $given ? round((float) ($given['waste_quantity'] ?? 0), 3) : null;
                $line->waste_reason = $given['waste_reason'] ?? null;

                return $line;
            });
            $short = false;
            foreach ($lines as $line) {
                if ($line->restock === null) {
                    return response()->json(['message' => "Say what happens to {$line->item_name} before receiving."], 422);
                }
                if ($line->restock + $line->waste > (float) $line->quantity + 0.0005) {
                    return response()->json(['message' => "{$line->item_name}: stock and waste add up to more than the outlet sent ({$this->qty($line->quantity)})."], 422);
                }
                if ($line->waste > 0.0005 && !$line->waste_reason) {
                    return response()->json(['message' => "{$line->item_name}: say why it is waste (damaged, expired or unusable)."], 422);
                }
                $short = $short || $line->restock + $line->waste < (float) $line->quantity - 0.0005;
            }
            if ($short && !$note) {
                return response()->json(['message' => 'Some items are missing. Add a note saying what happened.'], 422);
            }

            foreach ($lines as $line) {
                $item = InventoryItem::query()->whereKey($line->inventory_item_id)->lockForUpdate()->first();
                if ($item && $line->restock > 0) {
                    $item->increment('current_stock', $line->restock);
                }
                $cost = $item ? (float) ($item->unit_price ?: $item->purchase_price ?: 0) : 0.0;
                DB::table('outlet_stock_return_lines')->where('id', $line->id)->update([
                    'received_quantity' => round($line->restock + $line->waste, 3),
                    'restocked_quantity' => $line->restock,
                    'wasted_quantity' => $line->waste,
                    'waste_reason' => $line->waste > 0.0005 ? $line->waste_reason : null,
                    'cost_price' => round($cost, 2),
                    'updated_at' => now(),
                ]);
            }

            DB::table('outlet_stock_returns')->where('id', $id)->update([
                'status' => OutletStockReturn::RECEIVED,
                'received_by' => $request->user()->id,
                'received_at' => now(),
                'receive_note' => $note,
                'updated_at' => now(),
            ]);

            $done = OutletPosReturnsController::present(DB::table('outlet_stock_returns')->where('id', $id)->get())->first();

            return response()->json([
                'message' => "Return {$done['reference']} received. {$this->qty($done['restocked_total'])} added to stock"
                    . ($done['wasted_total'] > 0 ? ", {$this->qty($done['wasted_total'])} marked as waste." : '.'),
                'data' => $done,
            ]);
        });
    }

    private function qty($n): string
    {
        return rtrim(rtrim(number_format((float) $n, 3, '.', ''), '0'), '.');
    }
}
