<?php

namespace App\Services\Accounting;

use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Product costing from production records. One place, used by the production cost report, the gross
 * margin report and the Profit & Loss, so they all agree.
 *
 *  - Raw material cost: weighted average purchase price on GRNs the store accepted, up to the date;
 *    if there are none, the item's purchase price (or its unit price when that is clearly a cost).
 *  - Batch cost: materials the batch used × their cost. Labour and overheads are not recorded, so this is
 *    material (prime) cost.
 *  - Cost per good unit: batch cost ÷ the quantity QC approved (or, before QC, the quantity produced),
 *    so normal wastage and rejects are carried by the good units.
 *  - Cost of a pack: units per pack × cost per good unit of its batch + packing materials per pack.
 *  - Cost of a finished item: weighted average of the packs packed into it.
 */
class ProductCosting
{
    private array $materialCache = [];
    private array $orderCache = [];
    private array $itemCache = [];

    /** Weighted average purchase cost of a stock item, from accepted GRN lines up to $asOf. */
    public function materialUnitCost(int $itemId, ?Carbon $asOf = null): array
    {
        $key = $itemId . '@' . ($asOf?->toDateString() ?? 'now');
        if (isset($this->materialCache[$key])) {
            return $this->materialCache[$key];
        }

        $row = null;
        if (Schema::hasTable('grn_items')) {
            $row = DB::table('grn_items as gi')
                ->join('goods_received_notes as g', 'g.id', '=', 'gi.grn_id')
                ->join('purchase_order_items as poi', 'poi.id', '=', 'gi.purchase_order_item_id')
                ->where('poi.inventory_item_id', $itemId)
                ->where(fn ($q) => $q->whereNull('g.store_status')->orWhere('g.store_status', 'accepted'))
                ->when($asOf, fn ($q) => $q->where('g.received_date', '<=', $asOf->toDateString()))
                ->where('gi.accepted_quantity', '>', 0)
                ->selectRaw('SUM(gi.accepted_quantity * COALESCE(NULLIF(gi.purchase_price, 0), poi.unit_price)) as value, SUM(gi.accepted_quantity) as qty')
                ->first();
        }

        if ($row && (float) $row->qty > 0 && (float) $row->value > 0) {
            return $this->materialCache[$key] = ['cost' => round((float) $row->value / (float) $row->qty, 4), 'source' => 'purchases'];
        }

        $item = DB::table('inventory_items')->where('id', $itemId)->first(['purchase_price', 'unit_price', 'sell_price']);
        $purchase = (float) ($item->purchase_price ?? 0);
        $unit = (float) ($item->unit_price ?? 0);
        $sell = (float) ($item->sell_price ?? 0);
        if ($purchase > 0) {
            return $this->materialCache[$key] = ['cost' => $purchase, 'source' => 'item price'];
        }
        if ($unit > 0 && ($sell <= 0 || $unit < $sell)) {
            return $this->materialCache[$key] = ['cost' => $unit, 'source' => 'item price'];
        }

        return $this->materialCache[$key] = ['cost' => 0.0, 'source' => 'missing'];
    }

    /** Full cost picture of one production run. */
    public function orderCost(object $order): array
    {
        if (isset($this->orderCache[$order->id])) {
            return $this->orderCache[$order->id];
        }

        $asOf = $order->started_at ? Carbon::parse($order->started_at) : null;
        $used = is_string($order->actual_material_consumption ?? null) ? json_decode($order->actual_material_consumption, true) : ($order->actual_material_consumption ?? null);
        if (!is_array($used) || $used === []) {
            $used = is_string($order->material_requirements ?? null) ? json_decode($order->material_requirements, true) : ($order->material_requirements ?? []);
        }

        $materials = [];
        $total = 0.0;
        $missing = 0;
        foreach ((array) $used as $m) {
            $itemId = (int) ($m['inventory_item_id'] ?? 0);
            $qty = (float) ($m['actual_quantity'] ?? $m['consumed_quantity'] ?? $m['required_quantity'] ?? 0);
            $c = $itemId ? $this->materialUnitCost($itemId, $asOf) : ['cost' => 0.0, 'source' => 'missing'];
            if ($c['source'] === 'missing') {
                $missing++;
            }
            $value = round($qty * $c['cost'], 2);
            $total += $value;
            $materials[] = [
                'name' => (string) ($m['material_name'] ?? 'Material'),
                'code' => (string) ($m['material_code'] ?? ''),
                'unit' => (string) ($m['unit'] ?? ''),
                'quantity' => round($qty, 4),
                'unit_cost' => round($c['cost'], 4),
                'cost_source' => $c['source'],
                'cost' => $value,
            ];
        }

        $approved = Schema::hasTable('qc_inspections')
            ? (float) DB::table('qc_inspections')->where('production_order_id', $order->id)->where('quality_status', 'approved')->sum('approved_quantity')
            : 0.0;
        $rejected = Schema::hasTable('qc_inspections')
            ? (float) DB::table('qc_inspections')->where('production_order_id', $order->id)->sum('rejected_quantity')
            : 0.0;
        $produced = (float) ($order->produced_quantity ?? 0);
        $good = $approved > 0 ? $approved : $produced;

        // Standard (recipe) cost per unit at the same material prices, for comparison.
        $standardPerUnit = null;
        if (!empty($order->bom_id) && Schema::hasTable('bom_items')) {
            $bomSize = (float) DB::table('bom_headers')->where('id', $order->bom_id)->value('batch_size');
            if ($bomSize > 0) {
                $stdTotal = 0.0;
                foreach (DB::table('bom_items as bi')->join('raw_materials as rm', 'rm.id', '=', 'bi.material_id')->where('bi.bom_id', $order->bom_id)->get(['bi.quantity', 'rm.inventory_item_id']) as $bi) {
                    $stdTotal += (float) $bi->quantity * $this->materialUnitCost((int) $bi->inventory_item_id, $asOf)['cost'];
                }
                $standardPerUnit = round($stdTotal / $bomSize, 4);
            }
        }

        $perUnit = $good > 0 ? round($total / $good, 4) : null;
        $planned = (float) ($order->production_quantity ?? 0);

        return $this->orderCache[$order->id] = [
            'materials' => $materials,
            'material_cost' => round($total, 2),
            'planned_quantity' => $planned,
            'produced_quantity' => $produced,
            'wastage_quantity' => (float) ($order->wastage_quantity ?? 0),
            'approved_quantity' => $approved,
            'rejected_quantity' => $rejected,
            'good_quantity' => $good,
            'yield_pct' => $planned > 0 && $good > 0 ? round($good / $planned * 100, 1) : null,
            'cost_per_unit' => $perUnit,
            'standard_cost_per_unit' => $standardPerUnit,
            'variance_pct' => $perUnit !== null && $standardPerUnit ? round(($perUnit - $standardPerUnit) / $standardPerUnit * 100, 1) : null,
            'materials_without_cost' => $missing,
        ];
    }

    /** Cost of one pack from a packaging batch, and the parts it is made of. */
    public function packCost(object $pb): array
    {
        $packSize = (float) ($pb->packaging_material_quantity ?? 0) > 0 ? (float) $pb->packaging_material_quantity : 1.0;
        $order = DB::table('production_orders')->where('id', $pb->production_order_id)->first();
        $unitCost = $order ? ($this->orderCost($order)['cost_per_unit'] ?? 0) : 0;
        $packed = max((float) $pb->packed_quantity, 0);

        $packing = 0.0;
        if ($packed > 0 && Schema::hasTable('packaging_batch_materials')) {
            foreach (DB::table('packaging_batch_materials')->where('packaging_batch_id', $pb->id)->get(['inventory_item_id', 'quantity_per_pack', 'consumed_quantity']) as $m) {
                $qty = (float) $m->consumed_quantity > 0 ? (float) $m->consumed_quantity : (float) $m->quantity_per_pack * $packed;
                $packing += $qty * ($m->inventory_item_id ? $this->materialUnitCost((int) $m->inventory_item_id, $pb->packed_at ? Carbon::parse($pb->packed_at) : null)['cost'] : 0);
            }
        }

        $productPart = $packSize * (float) $unitCost;
        $packingPart = $packed > 0 ? $packing / $packed : 0.0;

        return ['per_pack' => round($productPart + $packingPart, 4), 'product_part' => round($productPart, 4), 'packing_part' => round($packingPart, 4), 'packs' => $packed];
    }

    /**
     * Cost of one unit of a stock item as sold: from production for packed goods, from purchases for
     * bought-in items. Returns the cost and where it came from (production | purchases | item price | missing).
     */
    public function saleUnitCost(?int $itemId, ?Carbon $asOf = null): array
    {
        if (!$itemId) {
            return ['cost' => 0.0, 'source' => 'missing'];
        }
        $key = $itemId . '@' . ($asOf?->toDateString() ?? 'now');
        if (isset($this->itemCache[$key])) {
            return $this->itemCache[$key];
        }

        $item = DB::table('inventory_items')->where('id', $itemId)->first(['type', 'additional_info']);
        $info = is_string($item->additional_info ?? null) ? json_decode($item->additional_info, true) : (array) ($item->additional_info ?? []);
        $productId = (int) ($info['production_product_id'] ?? 0);

        if (($item->type ?? null) === 'finished_good' && $productId > 0 && Schema::hasTable('packaging_batches')) {
            $variantKey = (string) ($info['packaging_variant_key'] ?? '');
            $batches = DB::table('packaging_batches as pb')
                ->join('production_orders as po', 'po.id', '=', 'pb.production_order_id')
                ->join('products as p', 'p.id', '=', 'po.product_id')
                ->where('po.product_id', $productId)
                ->whereIn('pb.status', ['packed', 'dispatched'])
                ->when($asOf, fn ($q) => $q->where(fn ($w) => $w->whereNull('pb.packed_at')->orWhere('pb.packed_at', '<=', $asOf)))
                ->get(['pb.*', 'p.code as product_code', 'p.name as product_name']);

            $value = 0.0;
            $packs = 0.0;
            foreach ($batches as $pb) {
                // Same variant key the packaging flow uses to choose the stock item.
                $name = trim((string) ($pb->final_product_name ?: $pb->product_name));
                $key2 = strtoupper(trim((string) $pb->product_code)) . '|' . strtoupper(preg_replace('/[^A-Za-z0-9]/', '', $name));
                if ($variantKey !== '' && $key2 !== $variantKey) {
                    continue;
                }
                $pc = $this->packCost($pb);
                if ($pc['per_pack'] > 0) {
                    $value += $pc['per_pack'] * $pc['packs'];
                    $packs += $pc['packs'];
                }
            }
            if ($packs > 0) {
                return $this->itemCache[$key] = ['cost' => round($value / $packs, 4), 'source' => 'production'];
            }
        }

        return $this->itemCache[$key] = $this->materialUnitCost($itemId, $asOf);
    }

    /** Production product a stock item was packed from, if any. */
    public function productOf(?int $itemId): ?array
    {
        if (!$itemId) {
            return null;
        }
        $info = DB::table('inventory_items')->where('id', $itemId)->value('additional_info');
        $info = is_string($info) ? json_decode($info, true) : (array) ($info ?? []);
        $pid = (int) ($info['production_product_id'] ?? 0);
        if ($pid <= 0) {
            return null;
        }
        $p = DB::table('products')->where('id', $pid)->first(['id', 'code', 'name', 'unit']);

        return $p ? (array) $p : ['id' => $pid, 'code' => $info['production_product_code'] ?? '', 'name' => $info['production_product_name'] ?? 'Product', 'unit' => null];
    }
}
