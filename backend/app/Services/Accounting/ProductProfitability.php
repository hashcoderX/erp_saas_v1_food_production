<?php

namespace App\Services\Accounting;

use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Production cost per batch, and gross margin by product. Costs come from ProductCosting.
 */
class ProductProfitability
{
    public function __construct(private ProductCosting $costing)
    {
    }

    public function productionCost(string $from, string $to, ?int $productId = null): array
    {
        $from = Carbon::parse($from)->startOfDay();
        $to = Carbon::parse($to)->endOfDay();

        $orders = DB::table('production_orders as o')
            ->leftJoin('products as p', 'p.id', '=', 'o.product_id')
            ->whereBetween(DB::raw('COALESCE(o.started_at, o.created_at)'), [$from, $to])
            ->where(fn ($q) => $q->whereNull('o.status')->orWhere('o.status', '!=', 'cancelled'))
            ->when($productId, fn ($q) => $q->where('o.product_id', $productId))
            ->orderByDesc('o.started_at')
            ->get(['o.*', 'p.name as product_name', 'p.code as product_code', 'p.unit as product_unit']);

        $batches = [];
        $byProduct = [];
        foreach ($orders as $o) {
            $c = $this->costing->orderCost($o);
            $batches[] = [
                'id' => $o->id,
                'batch_no' => $o->batch_no,
                'status' => $o->status,
                'date' => substr((string) ($o->started_at ?? $o->created_at), 0, 10),
                'product' => $o->product_name,
                'product_code' => $o->product_code,
                'unit' => $o->product_unit,
            ] + $c;

            $k = (int) $o->product_id;
            $byProduct[$k] ??= ['product' => $o->product_name, 'code' => $o->product_code, 'unit' => $o->product_unit, 'batches' => 0, 'material_cost' => 0.0, 'good_quantity' => 0.0, 'planned_quantity' => 0.0, 'standard_value' => 0.0];
            $byProduct[$k]['batches']++;
            $byProduct[$k]['material_cost'] += $c['material_cost'];
            $byProduct[$k]['good_quantity'] += $c['good_quantity'];
            $byProduct[$k]['planned_quantity'] += $c['planned_quantity'];
            $byProduct[$k]['standard_value'] += (float) ($c['standard_cost_per_unit'] ?? 0) * $c['good_quantity'];
        }

        $products = array_values(array_map(function ($p) {
            $p['material_cost'] = round($p['material_cost'], 2);
            $p['cost_per_unit'] = $p['good_quantity'] > 0 ? round($p['material_cost'] / $p['good_quantity'], 4) : null;
            $p['standard_cost_per_unit'] = $p['good_quantity'] > 0 && $p['standard_value'] > 0 ? round($p['standard_value'] / $p['good_quantity'], 4) : null;
            $p['variance_pct'] = $p['cost_per_unit'] !== null && $p['standard_cost_per_unit'] ? round(($p['cost_per_unit'] - $p['standard_cost_per_unit']) / $p['standard_cost_per_unit'] * 100, 1) : null;
            $p['yield_pct'] = $p['planned_quantity'] > 0 && $p['good_quantity'] > 0 ? round($p['good_quantity'] / $p['planned_quantity'] * 100, 1) : null;
            unset($p['standard_value']);

            return $p;
        }, $byProduct));
        usort($products, fn ($a, $b) => $b['material_cost'] <=> $a['material_cost']);

        $missing = array_sum(array_column($batches, 'materials_without_cost'));

        return [
            'period' => ['from' => $from->toDateString(), 'to' => $to->toDateString()],
            'batches' => $batches,
            'products' => $products,
            'totals' => [
                'batches' => count($batches),
                'material_cost' => round(array_sum(array_column($batches, 'material_cost')), 2),
                'good_quantity' => round(array_sum(array_column($batches, 'good_quantity')), 3),
            ],
            'notes' => array_values(array_filter([
                'Costs are materials only (prime cost). Labour and factory overheads are not recorded in the system yet.',
                $missing ? "{$missing} material line(s) have no purchase price, so those batches are under-costed. Receive the materials on a GRN with a price, or set a purchase price on the item." : null,
            ])),
        ];
    }

    public function grossMarginByProduct(string $from, string $to): array
    {
        $from = Carbon::parse($from)->startOfDay();
        $to = Carbon::parse($to)->endOfDay();
        $lines = $this->salesLines($from, $to);

        $groups = [];
        $sources = ['production' => 0.0, 'purchases' => 0.0, 'item price' => 0.0, 'missing' => 0.0];
        foreach ($lines as $l) {
            $cost = $this->costing->saleUnitCost($l['item_id'], Carbon::parse($l['date']));
            $lineCost = round($l['quantity'] * $cost['cost'], 2);
            $sources[$cost['source']] += $l['revenue'];

            $product = $this->costing->productOf($l['item_id']);
            $gKey = $product ? 'p' . $product['id'] : 'i' . ($l['item_id'] ?: $l['code']);
            $groups[$gKey] ??= [
                'key' => $gKey,
                'name' => $product['name'] ?? $l['name'],
                'code' => $product['code'] ?? $l['code'],
                'kind' => $product ? 'Manufactured' : 'Bought in',
                'revenue' => 0.0, 'cost' => 0.0, 'quantity' => 0.0, 'free_issue_cost' => 0.0, 'returns' => 0.0,
                'cost_sources' => [],
                'variants' => [],
            ];
            $g = &$groups[$gKey];
            $vKey = $l['item_id'] ?: $l['code'];
            $g['variants'][$vKey] ??= ['name' => $l['name'], 'code' => $l['code'], 'quantity' => 0.0, 'revenue' => 0.0, 'cost' => 0.0, 'unit_cost' => $cost['cost'], 'cost_source' => $cost['source']];

            if ($l['free']) {
                $g['free_issue_cost'] += $lineCost;
            } else {
                $g['revenue'] += $l['revenue'];
                $g['cost'] += $lineCost;
                $g['quantity'] += $l['quantity'];
                $g['variants'][$vKey]['quantity'] += $l['quantity'];
                $g['variants'][$vKey]['revenue'] += $l['revenue'];
                $g['variants'][$vKey]['cost'] += $lineCost;
            }
            $g['cost_sources'][$cost['source']] = true;
            unset($g);
        }

        // Sales returns (refunds and bill deductions) reduce the product's revenue.
        foreach ($this->returns($from, $to) as $r) {
            $product = $this->costing->productOf($r->returned_inventory_item_id ? (int) $r->returned_inventory_item_id : null);
            $gKey = $product ? 'p' . $product['id'] : ($r->returned_inventory_item_id ? 'i' . $r->returned_inventory_item_id : 'unassigned');
            $groups[$gKey] ??= ['key' => $gKey, 'name' => $product['name'] ?? ($r->item_name ?: 'Returns not linked to an item'), 'code' => $product['code'] ?? ($r->item_code ?? ''), 'kind' => $product ? 'Manufactured' : 'Bought in', 'revenue' => 0.0, 'cost' => 0.0, 'quantity' => 0.0, 'free_issue_cost' => 0.0, 'returns' => 0.0, 'cost_sources' => [], 'variants' => []];
            $groups[$gKey]['returns'] += (float) $r->total_amount;
        }

        $rows = [];
        $totalNet = 0.0;
        foreach ($groups as $g) {
            $net = round($g['revenue'] - $g['returns'], 2);
            $gp = round($net - $g['cost'], 2);
            $totalNet += $net;
            $rows[] = [
                'key' => $g['key'],
                'name' => $g['name'],
                'code' => $g['code'],
                'kind' => $g['kind'],
                'quantity' => round($g['quantity'], 3),
                'revenue' => round($g['revenue'], 2),
                'returns' => round($g['returns'], 2),
                'net_revenue' => $net,
                'cost' => round($g['cost'], 2),
                'gross_profit' => $gp,
                'margin_pct' => $net != 0.0 ? round($gp / $net * 100, 1) : null,
                'free_issue_cost' => round($g['free_issue_cost'], 2),
                'cost_basis' => implode(', ', array_keys($g['cost_sources'])),
                'cost_incomplete' => isset($g['cost_sources']['missing']),
                'variants' => array_values(array_map(fn ($v) => [
                    'name' => $v['name'], 'code' => $v['code'], 'quantity' => round($v['quantity'], 3),
                    'revenue' => round($v['revenue'], 2), 'cost' => round($v['cost'], 2),
                    'unit_cost' => round($v['unit_cost'], 2),
                    'avg_price' => $v['quantity'] > 0 ? round($v['revenue'] / $v['quantity'], 2) : null,
                    'margin_pct' => $v['revenue'] > 0 ? round(($v['revenue'] - $v['cost']) / $v['revenue'] * 100, 1) : null,
                    'cost_source' => $v['cost_source'],
                ], $g['variants'])),
            ];
        }
        usort($rows, fn ($a, $b) => $b['gross_profit'] <=> $a['gross_profit']);
        foreach ($rows as &$r) {
            $r['share_pct'] = $totalNet != 0.0 ? round($r['net_revenue'] / $totalNet * 100, 1) : null;
        }
        unset($r);

        $totals = [
            'net_revenue' => round(array_sum(array_column($rows, 'net_revenue')), 2),
            'cost' => round(array_sum(array_column($rows, 'cost')), 2),
            'gross_profit' => round(array_sum(array_column($rows, 'gross_profit')), 2),
            'free_issue_cost' => round(array_sum(array_column($rows, 'free_issue_cost')), 2),
        ];
        $totals['margin_pct'] = $totals['net_revenue'] != 0.0 ? round($totals['gross_profit'] / $totals['net_revenue'] * 100, 1) : null;

        $revenueAll = array_sum($sources);
        $notes = [];
        if ($sources['missing'] > 0) {
            $notes[] = 'Some products have no cost (' . ($revenueAll > 0 ? round($sources['missing'] / $revenueAll * 100) : 0) . '% of sales); their margin shows as 100% and is overstated. They are marked "cost missing".';
        }
        if ($sources['item price'] > 0) {
            $notes[] = 'Some costs come from the price typed on the stock item, not from production or GRNs. They are marked "item price".';
        }
        $notes[] = 'Manufactured products are costed from production (materials only, spread over QC-approved output) plus packing materials. Bill-level discounts are shared across the bill\'s lines.';

        return [
            'period' => ['from' => $from->toDateString(), 'to' => $to->toDateString()],
            'products' => $rows,
            'totals' => $totals,
            'notes' => $notes,
        ];
    }

    /**
     * Every sold line in the period with its net revenue (line discount taken off, bill discount shared
     * by line value). Free and sample lines are kept, marked free, for their cost.
     *
     * @return array<int, array{item_id:?int, code:string, name:string, date:string, quantity:float, revenue:float, free:bool}>
     */
    private function salesLines(Carbon $from, Carbon $to): array
    {
        $out = [];

        if (Schema::hasTable('distribution_invoices')) {
            $invoices = DB::table('distribution_invoices')
                ->whereBetween('invoice_date', [$from->toDateString(), $to->toDateString()])
                ->where(fn ($q) => $q->whereNull('status')->orWhere('status', '!=', 'cancelled'))
                ->when(Schema::hasColumn('distribution_invoices', 'is_dispatch_order'), fn ($q) => $q->where(fn ($w) => $w->whereNull('is_dispatch_order')->orWhere('is_dispatch_order', false)))
                ->get(['id', 'invoice_date', 'discount'])->keyBy('id');
            if ($invoices->isNotEmpty()) {
                $items = DB::table('distribution_invoice_items')->whereIn('distribution_invoice_id', $invoices->keys()->all())->get();
                foreach ($items->groupBy('distribution_invoice_id') as $invId => $lines) {
                    $inv = $invoices[$invId];
                    $lineDiscounts = $lines->sum(fn ($l) => (float) $l->quantity * (float) ($l->discount ?? 0));
                    $billDiscount = max(0, (float) $inv->discount - $lineDiscounts);
                    $base = (float) $lines->sum('line_total');
                    foreach ($lines as $l) {
                        $share = $base > 0 ? $billDiscount * ((float) $l->line_total / $base) : 0;
                        $out[] = ['item_id' => $l->inventory_item_id ? (int) $l->inventory_item_id : null, 'code' => (string) $l->item_code, 'name' => (string) $l->item_name, 'date' => (string) $inv->invoice_date, 'quantity' => (float) $l->quantity, 'revenue' => round((float) $l->line_total - $share, 2), 'free' => false];
                    }
                }
            }
        }

        if (Schema::hasTable('outlet_sales')) {
            $sales = DB::table('outlet_sales')
                ->whereBetween('sale_date', [$from, $to])
                ->when(Schema::hasColumn('outlet_sales', 'status'), fn ($q) => $q->where(fn ($w) => $w->whereNull('status')->orWhere('status', 'exact_invoice')))
                ->get(['id', 'sale_date', 'discount_amount'])->keyBy('id');
            if ($sales->isNotEmpty()) {
                $items = DB::table('outlet_sale_items')->whereIn('outlet_sale_id', $sales->keys()->all())->get();
                foreach ($items->groupBy('outlet_sale_id') as $saleId => $lines) {
                    $sale = $sales[$saleId];
                    $paid = $lines->filter(fn ($l) => !in_array($l->issue_type, ['free', 'sample'], true));
                    $base = (float) $paid->sum('line_total');
                    foreach ($lines as $l) {
                        $free = in_array($l->issue_type, ['free', 'sample'], true);
                        $share = !$free && $base > 0 ? (float) $sale->discount_amount * ((float) $l->line_total / $base) : 0;
                        $out[] = ['item_id' => $l->inventory_item_id ? (int) $l->inventory_item_id : null, 'code' => (string) $l->item_code, 'name' => (string) $l->item_name, 'date' => substr((string) $sale->sale_date, 0, 10), 'quantity' => (float) $l->quantity, 'revenue' => $free ? 0.0 : round((float) $l->line_total - $share, 2), 'free' => $free];
                    }
                }
            }
        }

        return $out;
    }

    private function returns(Carbon $from, Carbon $to)
    {
        if (!Schema::hasTable('distribution_returns')) {
            return collect();
        }

        return DB::table('distribution_returns as r')
            ->leftJoin('inventory_items as i', 'i.id', '=', 'r.returned_inventory_item_id')
            ->whereBetween('r.return_date', [$from->toDateString(), $to->toDateString()])
            ->where(fn ($q) => $q->whereNull('r.status')->orWhere('r.status', 'approved'))
            ->where(fn ($q) => $q->whereNull('r.settlement_type')->orWhere('r.settlement_type', '!=', 'item_exchange'))
            ->get(['r.returned_inventory_item_id', 'r.total_amount', 'i.name as item_name', 'i.code as item_code']);
    }
}
