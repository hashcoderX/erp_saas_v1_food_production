<?php

namespace App\Services\Accounting;

use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Aged receivables (what customers owe) and aged payables (what the business owes suppliers).
 *
 * Each open document is placed in an age band by how many days old it is on the "as of" date:
 * 0–30, 31–60, 61–90, 91–120 and over 120 days. Documents dated after the as-of date are left out.
 * Balances are the balances recorded today (payments and returns already applied); there is no
 * history of balances by date until the system has a general ledger.
 */
class AgedBalances
{
    public const BANDS = [
        ['key' => 'd0_30', 'label' => '0–30 days', 'max' => 30],
        ['key' => 'd31_60', 'label' => '31–60 days', 'max' => 60],
        ['key' => 'd61_90', 'label' => '61–90 days', 'max' => 90],
        ['key' => 'd91_120', 'label' => '91–120 days', 'max' => 120],
        ['key' => 'd120_plus', 'label' => 'Over 120 days', 'max' => PHP_INT_MAX],
    ];

    public function receivables(string $asOf): array
    {
        $asOf = Carbon::parse($asOf)->endOfDay();
        $docs = [];

        if (Schema::hasTable('distribution_invoices')) {
            $rows = DB::table('distribution_invoices as i')
                ->leftJoin('distribution_customers as c', 'c.id', '=', 'i.customer_id')
                ->where('i.invoice_date', '<=', $asOf->toDateString())
                ->where(fn ($q) => $q->whereNull('i.status')->orWhere('i.status', '!=', 'cancelled'))
                ->when(Schema::hasColumn('distribution_invoices', 'is_dispatch_order'), fn ($q) => $q->where(fn ($w) => $w->whereNull('i.is_dispatch_order')->orWhere('i.is_dispatch_order', false)))
                ->whereRaw('(i.total - i.paid_amount) > 0.004')
                ->get(['i.id', 'i.invoice_number', 'i.invoice_date', 'i.due_date', 'i.total', 'i.paid_amount', 'i.customer_id', 'c.shop_name', 'c.owner_name', 'c.customer_code', 'c.phone']);

            foreach ($rows as $r) {
                $docs[] = [
                    'party_key' => 'customer:' . $r->customer_id,
                    'party' => $r->shop_name ?: ($r->owner_name ?: 'Customer #' . $r->customer_id),
                    'party_code' => $r->customer_code,
                    'phone' => $r->phone,
                    'type' => 'Invoice',
                    'number' => $r->invoice_number,
                    'date' => (string) $r->invoice_date,
                    'due_date' => $r->due_date ? (string) $r->due_date : null,
                    'amount' => round((float) $r->total, 2),
                    'paid' => round((float) $r->paid_amount, 2),
                    'balance' => round((float) $r->total - (float) $r->paid_amount, 2),
                ];
            }
        }

        // Outlet credit sales to loyalty customers.
        if (Schema::hasTable('outlet_sales') && Schema::hasColumn('outlet_sales', 'balance_amount')) {
            $rows = DB::table('outlet_sales as s')
                ->leftJoin('outlet_loyalty_customers as l', 'l.id', '=', 's.loyalty_customer_id')
                ->leftJoin('outlets as o', 'o.id', '=', 's.outlet_id')
                ->where('s.sale_date', '<=', $asOf)
                ->where('s.balance_amount', '>', 0.004)
                ->when(Schema::hasColumn('outlet_sales', 'status'), fn ($q) => $q->where(fn ($w) => $w->whereNull('s.status')->orWhere('s.status', 'exact_invoice')))
                ->get(['s.id', 's.sale_number', 's.sale_date', 's.total_amount', 's.discount_amount', 's.paid_amount', 's.balance_amount', 's.loyalty_customer_id', 's.customer_name', 'l.name as loyalty_name', 'l.phone as loyalty_phone', 'o.name as outlet_name']);

            foreach ($rows as $r) {
                $name = $r->loyalty_name ?: ($r->customer_name ?: 'Outlet customer');
                $docs[] = [
                    'party_key' => $r->loyalty_customer_id ? 'loyalty:' . $r->loyalty_customer_id : 'outlet-sale:' . $r->id,
                    'party' => $name . ($r->outlet_name ? " ({$r->outlet_name})" : ''),
                    'party_code' => 'Outlet credit',
                    'phone' => $r->loyalty_phone ?? null,
                    'type' => 'Outlet sale',
                    'number' => $r->sale_number,
                    'date' => substr((string) $r->sale_date, 0, 10),
                    'due_date' => null,
                    'amount' => round((float) $r->total_amount - (float) $r->discount_amount, 2),
                    'paid' => round((float) $r->paid_amount, 2),
                    'balance' => round((float) $r->balance_amount, 2),
                ];
            }
        }

        $report = $this->age($docs, $asOf);
        $report['notes'] = array_values(array_filter([
            collect($docs)->contains('type', 'Outlet sale')
                ? 'Outlet credit sales are included. The system has no screen yet to record a later payment against them, so settled amounts may still show here.'
                : null,
        ]));

        return $report;
    }

    public function payables(string $asOf): array
    {
        $asOf = Carbon::parse($asOf)->endOfDay();
        $docs = [];
        $rejected = 0;

        if (Schema::hasTable('goods_received_notes')) {
            $pending = Schema::hasTable('grn_payments')
                ? DB::table('grn_payments')->where('status', 'pending')->groupBy('goods_received_note_id')->selectRaw('goods_received_note_id, SUM(amount) as amt')->pluck('amt', 'goods_received_note_id')
                : collect();

            $rows = DB::table('goods_received_notes as g')
                ->leftJoin('purchase_orders as p', 'p.id', '=', 'g.purchase_order_id')
                ->leftJoin('suppliers as s', 's.id', '=', 'p.supplier_id')
                ->where('g.received_date', '<=', $asOf)
                ->whereRaw('(g.net_amount - g.paid_amount) > 0.004')
                ->get(['g.id', 'g.grn_number', 'g.received_date', 'g.net_amount', 'g.paid_amount', 'g.store_status', 'p.order_number', 'p.supplier_id', 's.name as supplier', 's.phone']);

            foreach ($rows as $r) {
                // Goods the store sent back are not owed until the GRN is corrected and accepted.
                if (($r->store_status ?? null) === 'rejected') {
                    $rejected++;
                    continue;
                }
                $docs[] = [
                    'party_key' => 'supplier:' . ($r->supplier_id ?? 0),
                    'party' => $r->supplier ?: 'Supplier not set',
                    'party_code' => $r->order_number,
                    'phone' => $r->phone,
                    'type' => 'GRN',
                    'number' => $r->grn_number,
                    'date' => substr((string) $r->received_date, 0, 10),
                    'due_date' => null,
                    'amount' => round((float) $r->net_amount, 2),
                    'paid' => round((float) $r->paid_amount, 2),
                    'balance' => round((float) $r->net_amount - (float) $r->paid_amount, 2),
                    'awaiting_approval' => round((float) ($pending[$r->id] ?? 0), 2),
                    'store_status' => $r->store_status,
                ];
            }
        }

        $report = $this->age($docs, $asOf);
        $report['awaiting_approval'] = round(array_sum(array_column($docs, 'awaiting_approval')), 2);
        $report['notes'] = array_values(array_filter([
            $rejected ? "{$rejected} GRN(s) sent back by the store are left out until they are corrected and accepted." : null,
            $report['awaiting_approval'] > 0 ? 'Payments waiting for approval in the main account are shown separately; they are still owed until approved.' : null,
        ]));

        return $report;
    }

    /** Put each document in an age band and total by party and by band. */
    private function age(array $docs, Carbon $asOf): array
    {
        $bandKeys = array_column(self::BANDS, 'key');
        $parties = [];
        $totals = array_fill_keys($bandKeys, 0.0);
        $overdue = 0.0;

        foreach ($docs as $d) {
            $days = max(0, (int) Carbon::parse($d['date'])->startOfDay()->diffInDays($asOf->copy()->startOfDay()));
            $band = collect(self::BANDS)->first(fn ($b) => $days <= $b['max'])['key'];
            $isOverdue = $d['due_date'] ? Carbon::parse($d['due_date'])->endOfDay()->lt($asOf) : false;
            $d['days'] = $days;
            $d['band'] = $band;
            $d['overdue'] = $isOverdue;

            $key = $d['party_key'];
            $parties[$key] ??= [
                'key' => $key,
                'name' => $d['party'],
                'code' => $d['party_code'],
                'phone' => $d['phone'],
                'bands' => array_fill_keys($bandKeys, 0.0),
                'total' => 0.0,
                'oldest_days' => 0,
                'awaiting_approval' => 0.0,
                'documents' => [],
            ];
            $parties[$key]['bands'][$band] += $d['balance'];
            $parties[$key]['total'] += $d['balance'];
            $parties[$key]['oldest_days'] = max($parties[$key]['oldest_days'], $days);
            $parties[$key]['awaiting_approval'] += $d['awaiting_approval'] ?? 0;
            $parties[$key]['documents'][] = $d;
            $totals[$band] += $d['balance'];
            if ($isOverdue) {
                $overdue += $d['balance'];
            }
        }

        foreach ($parties as &$p) {
            $p['bands'] = array_map(fn ($v) => round($v, 2), $p['bands']);
            $p['total'] = round($p['total'], 2);
            $p['awaiting_approval'] = round($p['awaiting_approval'], 2);
            usort($p['documents'], fn ($a, $b) => $b['days'] <=> $a['days']);
        }
        unset($p);

        $list = array_values($parties);
        usort($list, fn ($a, $b) => $b['total'] <=> $a['total']);
        $grand = round(array_sum($totals), 2);

        return [
            'as_of' => $asOf->toDateString(),
            'bands' => self::BANDS,
            'parties' => $list,
            'totals' => array_map(fn ($v) => round($v, 2), $totals) + ['total' => $grand],
            'band_share' => array_map(fn ($v) => $grand > 0 ? round($v / $grand * 100, 1) : 0, $totals),
            'over_90' => round($totals['d91_120'] + $totals['d120_plus'], 2),
            'past_due_date' => round($overdue, 2),
            'document_count' => count($docs),
        ];
    }
}
