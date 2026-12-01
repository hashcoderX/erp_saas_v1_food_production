<?php

namespace App\Http\Controllers;

use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Management summary reports (owners / top management).
 *
 * Every figure is calculated here from source tables, for the requested period and
 * for the previous period of the same length, so the page only displays.
 * Definitions are returned with each report so readers know exactly what a number means.
 */
class SummaryReportController extends Controller
{
    private Carbon $from;
    private Carbon $to;
    private Carbon $prevFrom;
    private Carbon $prevTo;

    public function show(Request $request, string $module): JsonResponse
    {
        $this->authorizeSummary($request);

        $validated = $request->validate([
            'from' => 'required|date',
            'to' => 'required|date|after_or_equal:from',
        ]);
        $this->setPeriod($validated['from'], $validated['to']);

        $report = match ($module) {
            'hrm' => $this->hrm(),
            'purchasing' => $this->purchasing(),
            'production' => $this->production(),
            'stock' => $this->stock(),
            'vehicle-loading' => $this->vehicleLoading(),
            'distribution' => $this->distribution(),
            default => abort(response()->json(['message' => 'Unknown summary report.'], 404)),
        };

        return response()->json(['data' => [
            'module' => $module,
            ...$report,
            'period' => [
                'from' => $this->from->toDateString(),
                'to' => $this->to->toDateString(),
                'previous_from' => $this->prevFrom->toDateString(),
                'previous_to' => $this->prevTo->toDateString(),
                'days' => $this->from->diffInDays($this->to) + 1,
            ],
            'generated_at' => now()->toIso8601String(),
            'generated_by' => $request->user()->name,
        ]]);
    }

    // ---------------------------------------------------------------------
    // HRM
    // ---------------------------------------------------------------------

    private function hrm(): array
    {
        $headcount = function (Carbon $on) {
            return DB::table('employees')
                ->whereNull('deleted_at')
                ->whereNotNull('join_date')->whereDate('join_date', '<=', $on)
                ->where(fn ($q) => $q->whereNull('resigned_at')->orWhereDate('resigned_at', '>', $on))
                ->count();
        };
        $joiners = fn (Carbon $a, Carbon $b) => DB::table('employees')->whereNull('deleted_at')->whereBetween('join_date', [$a->toDateString(), $b->toDateString()])->count();
        $leavers = fn (Carbon $a, Carbon $b) => DB::table('employees')->whereNull('deleted_at')->whereNotNull('resigned_at')->whereBetween(DB::raw('DATE(resigned_at)'), [$a->toDateString(), $b->toDateString()])->count();

        $turnover = function (Carbon $a, Carbon $b) use ($headcount, $leavers) {
            $avg = ($headcount($a->copy()->subDay()) + $headcount($b)) / 2;
            return $avg > 0 ? round($leavers($a, $b) / $avg * 100, 1) : null;
        };

        $attendance = function (Carbon $a, Carbon $b) {
            $r = DB::table('attendance')->whereBetween('date', [$a->toDateString(), $b->toDateString()])
                ->selectRaw("COUNT(*) total,
                    SUM(CASE WHEN status IN ('present','late') THEN 1 WHEN status = 'half_day' THEN 0.5 ELSE 0 END) attended,
                    SUM(CASE WHEN status = 'late' THEN 1 ELSE 0 END) late,
                    SUM(CASE WHEN status = 'absent' THEN 1 ELSE 0 END) absent")
                ->first();
            return [
                'rate' => $r->total > 0 ? round($r->attended / $r->total * 100, 1) : null,
                'late' => (int) $r->late,
                'absent' => (int) $r->absent,
                'records' => (int) $r->total,
            ];
        };

        $leaveDays = fn (Carbon $a, Carbon $b) => (float) DB::table('leaves')->where('status', 'approved')->whereBetween('start_date', [$a->toDateString(), $b->toDateString()])->sum('days_requested');

        // Payroll months that fall inside the period.
        $payroll = function (Carbon $a, Carbon $b) {
            $r = DB::table('payrolls')->whereBetween('month_year', [$a->format('Y-m'), $b->format('Y-m')])
                ->selectRaw('COUNT(*) slips, COALESCE(SUM(gross_salary),0) gross, COALESCE(SUM(net_salary),0) net,
                    COALESCE(SUM(epf_employer_amount),0) epf_er, COALESCE(SUM(etf_employer_amount),0) etf_er,
                    COALESCE(SUM(overtime_amount),0) ot, SUM(CASE WHEN status = \'paid\' THEN 0 ELSE net_salary END) unpaid')
                ->first();
            return [
                'slips' => (int) $r->slips,
                'gross' => round((float) $r->gross, 2),
                'net' => round((float) $r->net, 2),
                'employer' => round((float) $r->epf_er + (float) $r->etf_er, 2),
                'cost' => round((float) $r->gross + (float) $r->epf_er + (float) $r->etf_er, 2),
                'overtime' => round((float) $r->ot, 2),
                'unpaid' => round((float) $r->unpaid, 2),
            ];
        };

        [$a, $b, $pa, $pb] = [$this->from, $this->to, $this->prevFrom, $this->prevTo];
        $att = $attendance($a, $b);
        $attPrev = $attendance($pa, $pb);
        $pay = $payroll($a, $b);
        $payPrev = $payroll($pa, $pb);
        $hcEnd = $headcount($b);

        $byDepartment = DB::table('employees as e')
            ->leftJoin('departments as d', 'd.id', '=', 'e.department_id')
            ->whereNull('e.deleted_at')
            ->whereNotNull('e.join_date')->whereDate('e.join_date', '<=', $b)
            ->where(fn ($q) => $q->whereNull('e.resigned_at')->orWhereDate('e.resigned_at', '>', $b))
            ->groupBy('d.name')
            ->selectRaw("COALESCE(d.name, 'No department') department, COUNT(*) headcount, COALESCE(SUM(e.basic_salary),0) basic")
            ->orderByDesc('headcount')
            ->get()
            ->map(fn ($r) => [
                'department' => $r->department,
                'headcount' => (int) $r->headcount,
                'share' => $hcEnd > 0 ? round($r->headcount / $hcEnd * 100, 1) : 0,
                'basic' => round((float) $r->basic, 2),
            ]);

        return [
            'title' => 'HRM summary',
            'kpis' => [
                $this->kpi('headcount', 'Headcount at period end', $hcEnd, $headcount($pb), 'count', null),
                $this->kpi('joiners', 'New joiners', $joiners($a, $b), $joiners($pa, $pb), 'count', null),
                $this->kpi('leavers', 'Leavers', $leavers($a, $b), $leavers($pa, $pb), 'count', 'down'),
                $this->kpi('turnover', 'Staff turnover', $turnover($a, $b), $turnover($pa, $pb), 'pct', 'down'),
                $this->kpi('attendance', 'Attendance rate', $att['rate'], $attPrev['rate'], 'pct', 'up'),
                $this->kpi('late', 'Late arrivals', $att['late'], $attPrev['late'], 'count', 'down'),
                $this->kpi('leave_days', 'Approved leave days', $leaveDays($a, $b), $leaveDays($pa, $pb), 'days', null),
                $this->kpi('payroll_cost', 'Total payroll cost', $pay['cost'], $payPrev['cost'], 'lkr', null),
            ],
            'sections' => [
                [
                    'title' => 'Payroll',
                    'columns' => [
                        ['key' => 'item', 'label' => ''],
                        ['key' => 'current', 'label' => 'This period', 'unit' => 'lkr'],
                        ['key' => 'previous', 'label' => 'Previous period', 'unit' => 'lkr'],
                    ],
                    'rows' => [
                        ['item' => 'Gross salaries', 'current' => $pay['gross'], 'previous' => $payPrev['gross']],
                        ['item' => 'of which overtime', 'current' => $pay['overtime'], 'previous' => $payPrev['overtime']],
                        ['item' => 'Employer EPF + ETF', 'current' => $pay['employer'], 'previous' => $payPrev['employer']],
                        ['item' => 'Total payroll cost', 'current' => $pay['cost'], 'previous' => $payPrev['cost'], '_strong' => true],
                        ['item' => 'Net pay to employees', 'current' => $pay['net'], 'previous' => $payPrev['net']],
                        ['item' => 'Net pay not yet marked paid', 'current' => $pay['unpaid'], 'previous' => $payPrev['unpaid']],
                    ],
                ],
                [
                    'title' => 'Headcount by department',
                    'description' => 'Employees on the books at the end of the period.',
                    'columns' => [
                        ['key' => 'department', 'label' => 'Department'],
                        ['key' => 'headcount', 'label' => 'Headcount', 'unit' => 'count'],
                        ['key' => 'share', 'label' => 'Share', 'unit' => 'pct'],
                        ['key' => 'basic', 'label' => 'Monthly basic salaries', 'unit' => 'lkr'],
                    ],
                    'rows' => $byDepartment->values(),
                    'total' => ['department' => 'Total', 'headcount' => $hcEnd, 'share' => $hcEnd ? 100 : 0, 'basic' => round($byDepartment->sum('basic'), 2)],
                ],
                [
                    'title' => 'Attendance',
                    'columns' => [
                        ['key' => 'item', 'label' => ''],
                        ['key' => 'current', 'label' => 'This period', 'unit' => 'count'],
                        ['key' => 'previous', 'label' => 'Previous period', 'unit' => 'count'],
                    ],
                    'rows' => [
                        ['item' => 'Attendance records', 'current' => $att['records'], 'previous' => $attPrev['records']],
                        ['item' => 'Absent', 'current' => $att['absent'], 'previous' => $attPrev['absent']],
                        ['item' => 'Late', 'current' => $att['late'], 'previous' => $attPrev['late']],
                        ['item' => 'Pending leave requests (now)', 'current' => DB::table('leaves')->whereIn('status', ['pending', 'section_head_approved'])->count(), 'previous' => null],
                    ],
                ],
            ],
            'notes' => [
                'Headcount counts employees whose join date is on or before the period end and who had not resigned by then.',
                'Staff turnover = leavers ÷ average headcount (start and end of period) × 100.',
                'Attendance rate = (present + late + ½ half-days) ÷ attendance records marked. Days with no attendance record are not counted.',
                'Leave days are approved requests that start inside the period.',
                'Payroll includes payroll months that fall inside the period. Total payroll cost = gross salaries + employer EPF + employer ETF.',
            ],
        ];
    }

    // ---------------------------------------------------------------------
    // Purchasing
    // ---------------------------------------------------------------------

    private function purchasing(): array
    {
        $receivedStatuses = ['received', 'inspected', 'approved'];

        $pos = fn (Carbon $a, Carbon $b) => DB::table('purchase_orders')->where('status', '!=', 'cancelled')
            ->whereBetween('order_date', [$a->toDateString(), $b->toDateString()])
            ->selectRaw('COUNT(*) n, COALESCE(SUM(total_amount),0) v')->first();

        $grns = fn (Carbon $a, Carbon $b) => DB::table('goods_received_notes')->whereIn('status', $receivedStatuses)
            ->whereBetween('received_date', [$a->toDateString(), $b->toDateString()])
            ->selectRaw('COUNT(*) n, COALESCE(SUM(net_amount),0) v, COALESCE(SUM(discount_amount),0) d')->first();

        $quality = function (Carbon $a, Carbon $b) use ($receivedStatuses) {
            $r = DB::table('grn_items as gi')->join('goods_received_notes as g', 'g.id', '=', 'gi.grn_id')
                ->whereIn('g.status', $receivedStatuses)
                ->whereBetween('g.received_date', [$a->toDateString(), $b->toDateString()])
                ->selectRaw('COALESCE(SUM(gi.received_quantity),0) rcv, COALESCE(SUM(gi.rejected_quantity),0) rej')->first();
            return ['received' => (float) $r->rcv, 'rejected' => (float) $r->rej, 'rate' => $r->rcv > 0 ? round($r->rej / $r->rcv * 100, 1) : null];
        };

        // Only the latest payment date is stored per GRN, so payments are dated by paid_at.
        $paid = fn (Carbon $a, Carbon $b) => round((float) DB::table('goods_received_notes')->whereIn('status', $receivedStatuses)
            ->whereNotNull('paid_at')->whereBetween(DB::raw('DATE(paid_at)'), [$a->toDateString(), $b->toDateString()])->sum('paid_amount'), 2);

        $owedAt = function (Carbon $on) use ($receivedStatuses) {
            $rows = DB::table('goods_received_notes')->whereIn('status', $receivedStatuses)->whereDate('received_date', '<=', $on)->get(['net_amount', 'paid_amount', 'paid_at']);
            $isCurrent = $on->gte(now()->startOfDay());
            return round($rows->sum(function ($g) use ($on, $isCurrent) {
                $paid = (float) $g->paid_amount;
                if (!$isCurrent && $g->paid_at && Carbon::parse($g->paid_at)->gt($on->copy()->endOfDay())) {
                    $paid = 0.0;
                }
                return max(0, (float) $g->net_amount - $paid);
            }), 2);
        };

        [$a, $b, $pa, $pb] = [$this->from, $this->to, $this->prevFrom, $this->prevTo];
        $po = $pos($a, $b);
        $poPrev = $pos($pa, $pb);
        $grn = $grns($a, $b);
        $grnPrev = $grns($pa, $pb);
        $q = $quality($a, $b);
        $qPrev = $quality($pa, $pb);

        $byStatus = DB::table('purchase_orders')->whereBetween('order_date', [$a->toDateString(), $b->toDateString()])
            ->groupBy('status')->selectRaw('status, COUNT(*) n, COALESCE(SUM(total_amount),0) v')->get()
            ->map(fn ($r) => ['status' => ucfirst($r->status), 'orders' => (int) $r->n, 'value' => round((float) $r->v, 2)]);

        $topSuppliers = DB::table('goods_received_notes as g')
            ->join('purchase_orders as p', 'p.id', '=', 'g.purchase_order_id')
            ->leftJoin('suppliers as s', 's.id', '=', 'p.supplier_id')
            ->whereIn('g.status', $receivedStatuses)
            ->whereBetween('g.received_date', [$a->toDateString(), $b->toDateString()])
            ->groupBy('s.name')
            ->selectRaw("COALESCE(s.name, 'Unknown supplier') supplier, COUNT(*) grns, COALESCE(SUM(g.net_amount),0) v, COALESCE(SUM(GREATEST(g.net_amount - g.paid_amount, 0)),0) owed")
            ->orderByDesc('v')->limit(10)->get()
            ->map(fn ($r) => ['supplier' => $r->supplier, 'grns' => (int) $r->grns, 'value' => round((float) $r->v, 2), 'share' => $grn->v > 0 ? round($r->v / $grn->v * 100, 1) : 0, 'owed' => round((float) $r->owed, 2)]);

        $open = DB::table('purchase_orders')->whereIn('status', ['pending', 'approved'])->selectRaw('COUNT(*) n, COALESCE(SUM(total_amount),0) v')->first();

        return [
            'title' => 'Purchasing summary',
            'kpis' => [
                $this->kpi('po_value', 'Purchase orders raised', round((float) $po->v, 2), round((float) $poPrev->v, 2), 'lkr', null, "{$po->n} orders"),
                $this->kpi('grn_value', 'Goods received (value)', round((float) $grn->v, 2), round((float) $grnPrev->v, 2), 'lkr', null, "{$grn->n} GRNs"),
                $this->kpi('rejection', 'Rejected on receipt', $q['rate'], $qPrev['rate'], 'pct', 'down'),
                $this->kpi('paid', 'Paid to suppliers', $paid($a, $b), $paid($pa, $pb), 'lkr', null),
                $this->kpi('owed', 'Owed to suppliers at period end', $owedAt($b), $owedAt($pb), 'lkr', 'down'),
                $this->kpi('open_pos', 'Open purchase orders (now)', (int) $open->n, null, 'count', null, $this->fmtLkr($open->v)),
            ],
            'sections' => [
                [
                    'title' => 'Top suppliers by value received',
                    'columns' => [
                        ['key' => 'supplier', 'label' => 'Supplier'],
                        ['key' => 'grns', 'label' => 'GRNs', 'unit' => 'count'],
                        ['key' => 'value', 'label' => 'Value received', 'unit' => 'lkr'],
                        ['key' => 'share', 'label' => 'Share', 'unit' => 'pct'],
                        ['key' => 'owed', 'label' => 'Still owed', 'unit' => 'lkr'],
                    ],
                    'rows' => $topSuppliers->values(),
                ],
                [
                    'title' => 'Purchase orders by status',
                    'description' => 'Orders dated inside the period.',
                    'columns' => [
                        ['key' => 'status', 'label' => 'Status'],
                        ['key' => 'orders', 'label' => 'Orders', 'unit' => 'count'],
                        ['key' => 'value', 'label' => 'Value', 'unit' => 'lkr'],
                    ],
                    'rows' => $byStatus->values(),
                ],
                [
                    'title' => 'Quality on receipt',
                    'columns' => [
                        ['key' => 'item', 'label' => ''],
                        ['key' => 'current', 'label' => 'This period', 'unit' => 'qty'],
                        ['key' => 'previous', 'label' => 'Previous period', 'unit' => 'qty'],
                    ],
                    'rows' => [
                        ['item' => 'Quantity received', 'current' => $q['received'], 'previous' => $qPrev['received']],
                        ['item' => 'Quantity rejected', 'current' => $q['rejected'], 'previous' => $qPrev['rejected']],
                    ],
                ],
            ],
            'notes' => [
                'Purchase orders raised exclude cancelled orders. Goods received counts GRNs in received, inspected or approved status, at net amount (after discount).',
                'Rejected on receipt = rejected quantity ÷ received quantity on those GRNs.',
                'Paid to suppliers uses each GRN\'s payment date. Only the latest payment date is stored, so a GRN paid in parts appears in the month of its last payment.',
                'Owed to suppliers = GRN net amount − amount paid, for GRNs received by the period end.',
            ],
        ];
    }

    // ---------------------------------------------------------------------
    // Production
    // ---------------------------------------------------------------------

    private function production(): array
    {
        $completed = fn (Carbon $a, Carbon $b) => DB::table('production_orders')->where('status', 'completed')
            ->whereNotNull('completed_at')->whereBetween(DB::raw('DATE(completed_at)'), [$a->toDateString(), $b->toDateString()])
            ->selectRaw('COUNT(*) n, COALESCE(SUM(production_quantity),0) target, COALESCE(SUM(produced_quantity),0) produced, COALESCE(SUM(wastage_quantity),0) waste')->first();

        $qc = fn (Carbon $a, Carbon $b) => DB::table('qc_inspections')->whereBetween('inspection_date', [$a->toDateString(), $b->toDateString()])
            ->selectRaw("COUNT(*) n, COALESCE(SUM(approved_quantity),0) ok, COALESCE(SUM(rejected_quantity),0) bad, SUM(CASE WHEN quality_status = 'hold' THEN 1 ELSE 0 END) hold")->first();

        $packed = fn (Carbon $a, Carbon $b) => (float) DB::table('packaging_batches')->whereIn('status', ['packed', 'dispatched'])
            ->whereNotNull('packed_at')->whereBetween(DB::raw('DATE(packed_at)'), [$a->toDateString(), $b->toDateString()])->sum('packed_quantity');

        $pct = fn ($num, $den) => $den > 0 ? round($num / $den * 100, 1) : null;

        [$a, $b, $pa, $pb] = [$this->from, $this->to, $this->prevFrom, $this->prevTo];
        $c = $completed($a, $b);
        $cPrev = $completed($pa, $pb);
        $q = $qc($a, $b);
        $qPrev = $qc($pa, $pb);

        $plans = DB::table('production_plans')->whereBetween('plan_date', [$a->toDateString(), $b->toDateString()])
            ->groupBy('status')->selectRaw('status, COUNT(*) n, COALESCE(SUM(target_quantity),0) t')->get()
            ->map(fn ($r) => ['status' => ucfirst(str_replace('_', ' ', $r->status)), 'plans' => (int) $r->n, 'target' => round((float) $r->t, 2)]);

        $byProduct = DB::table('production_orders as o')->leftJoin('products as p', 'p.id', '=', 'o.product_id')
            ->where('o.status', 'completed')->whereNotNull('o.completed_at')
            ->whereBetween(DB::raw('DATE(o.completed_at)'), [$a->toDateString(), $b->toDateString()])
            ->groupBy('p.name', 'p.unit')
            ->selectRaw("COALESCE(p.name, 'Unknown product') product, COALESCE(p.unit, '') unit, COUNT(*) batches, COALESCE(SUM(o.production_quantity),0) target, COALESCE(SUM(o.produced_quantity),0) produced, COALESCE(SUM(o.wastage_quantity),0) waste")
            ->orderByDesc('produced')->limit(15)->get()
            ->map(fn ($r) => [
                'product' => trim($r->product . ($r->unit ? " ({$r->unit})" : '')),
                'batches' => (int) $r->batches,
                'produced' => round((float) $r->produced, 2),
                'achievement' => $r->target > 0 ? round($r->produced / $r->target * 100, 1) : null,
                'wastage' => ($r->produced + $r->waste) > 0 ? round($r->waste / ($r->produced + $r->waste) * 100, 1) : null,
            ]);

        $inProgress = DB::table('production_orders')->where('status', 'started')->count();

        return [
            'title' => 'Production summary',
            'kpis' => [
                $this->kpi('batches', 'Batches completed', (int) $c->n, (int) $cPrev->n, 'count', 'up'),
                $this->kpi('produced', 'Quantity produced', round((float) $c->produced, 2), round((float) $cPrev->produced, 2), 'qty', 'up'),
                $this->kpi('achievement', 'Output vs batch target', $pct($c->produced, $c->target), $pct($cPrev->produced, $cPrev->target), 'pct', 'up'),
                $this->kpi('wastage', 'Wastage', $pct($c->waste, $c->produced + $c->waste), $pct($cPrev->waste, $cPrev->produced + $cPrev->waste), 'pct', 'down'),
                $this->kpi('qc_pass', 'QC pass rate', $pct($q->ok, $q->ok + $q->bad), $pct($qPrev->ok, $qPrev->ok + $qPrev->bad), 'pct', 'up'),
                $this->kpi('packed', 'Quantity packed', round($packed($a, $b), 2), round($packed($pa, $pb), 2), 'qty', 'up'),
                $this->kpi('in_progress', 'Batches in production (now)', $inProgress, null, 'count', null),
            ],
            'sections' => [
                [
                    'title' => 'Output by product',
                    'columns' => [
                        ['key' => 'product', 'label' => 'Product'],
                        ['key' => 'batches', 'label' => 'Batches', 'unit' => 'count'],
                        ['key' => 'produced', 'label' => 'Produced', 'unit' => 'qty'],
                        ['key' => 'achievement', 'label' => 'Vs target', 'unit' => 'pct'],
                        ['key' => 'wastage', 'label' => 'Wastage', 'unit' => 'pct'],
                    ],
                    'rows' => $byProduct->values(),
                ],
                [
                    'title' => 'Production plans by status',
                    'description' => 'Plans dated inside the period.',
                    'columns' => [
                        ['key' => 'status', 'label' => 'Status'],
                        ['key' => 'plans', 'label' => 'Plans', 'unit' => 'count'],
                        ['key' => 'target', 'label' => 'Target quantity', 'unit' => 'qty'],
                    ],
                    'rows' => $plans->values(),
                ],
                [
                    'title' => 'Quality control',
                    'columns' => [
                        ['key' => 'item', 'label' => ''],
                        ['key' => 'current', 'label' => 'This period', 'unit' => 'qty'],
                        ['key' => 'previous', 'label' => 'Previous period', 'unit' => 'qty'],
                    ],
                    'rows' => [
                        ['item' => 'Inspections', 'current' => (int) $q->n, 'previous' => (int) $qPrev->n],
                        ['item' => 'Quantity approved', 'current' => (float) $q->ok, 'previous' => (float) $qPrev->ok],
                        ['item' => 'Quantity rejected', 'current' => (float) $q->bad, 'previous' => (float) $qPrev->bad],
                        ['item' => 'Inspections on hold', 'current' => (int) $q->hold, 'previous' => (int) $qPrev->hold],
                    ],
                ],
            ],
            'notes' => [
                'Batches completed counts production orders marked completed with a completion date inside the period.',
                'Output vs batch target = quantity produced ÷ planned batch quantity of those completed batches.',
                'Wastage = wasted quantity ÷ (produced + wasted).',
                'QC pass rate = approved ÷ (approved + rejected) quantity on inspections dated inside the period.',
                'Quantities are added across products in their own units; compare like-for-like products in the table.',
            ],
        ];
    }

    // ---------------------------------------------------------------------
    // Stock
    // ---------------------------------------------------------------------

    private function stock(): array
    {
        $items = DB::table('inventory_items')->where(fn ($q) => $q->whereNull('status')->orWhere('status', '!=', 'inactive'))
            ->get(['type', 'category', 'current_stock', 'minimum_stock', 'purchase_price', 'unit_price']);

        $cost = fn ($i) => (float) $i->purchase_price > 0 ? (float) $i->purchase_price : ((float) $i->unit_price > 0 ? (float) $i->unit_price : null);
        $typeLabel = fn ($t) => match ($t) {
            'raw_material' => 'Raw materials',
            'finished_good', 'finished_product' => 'Finished goods',
            'office_asset' => 'Office assets',
            default => 'Other',
        };

        $byType = $items->groupBy(fn ($i) => $typeLabel($i->type))->map(function ($rows, $type) use ($cost) {
            $inStock = $rows->filter(fn ($i) => (float) $i->current_stock > 0);
            return [
                'type' => $type,
                'items' => $rows->count(),
                'in_stock' => $inStock->count(),
                'value' => round($inStock->sum(fn ($i) => $cost($i) !== null ? (float) $i->current_stock * $cost($i) : 0), 2),
                'no_cost' => $inStock->filter(fn ($i) => $cost($i) === null)->count(),
                'low' => $rows->filter(fn ($i) => (float) $i->current_stock > 0 && (float) $i->minimum_stock > 0 && (float) $i->current_stock <= (float) $i->minimum_stock)->count(),
                'out' => $rows->filter(fn ($i) => (float) $i->current_stock <= 0)->count(),
            ];
        })->sortByDesc('value')->values();

        $valueOf = fn (string $label) => (float) ($byType->firstWhere('type', $label)['value'] ?? 0);
        $totalValue = round($byType->whereIn('type', ['Raw materials', 'Finished goods'])->sum('value'), 2);

        $received = fn (Carbon $a, Carbon $b) => round((float) DB::table('grn_items as gi')->join('goods_received_notes as g', 'g.id', '=', 'gi.grn_id')
            ->whereIn('g.status', ['received', 'inspected', 'approved'])
            ->where('g.store_status', 'accepted')
            ->whereBetween('g.received_date', [$a->toDateString(), $b->toDateString()])
            ->sum(DB::raw('gi.accepted_quantity * gi.purchase_price')), 2);

        $transfers = fn (Carbon $a, Carbon $b) => (float) DB::table('stock_transfers')->whereNotNull('transferred_at')
            ->whereBetween(DB::raw('DATE(transferred_at)'), [$a->toDateString(), $b->toDateString()])->sum('quantity');

        [$a, $b, $pa, $pb] = [$this->from, $this->to, $this->prevFrom, $this->prevTo];

        $byCategory = $items->filter(fn ($i) => (float) $i->current_stock > 0 && $cost($i) !== null)
            ->groupBy(fn ($i) => $i->category ?: 'Uncategorised')
            ->map(fn ($rows, $cat) => ['category' => $cat, 'items' => $rows->count(), 'value' => round($rows->sum(fn ($i) => (float) $i->current_stock * $cost($i)), 2)])
            ->sortByDesc('value')->take(12)->values()
            ->map(fn ($r) => [...$r, 'share' => $totalValue > 0 ? round($r['value'] / $totalValue * 100, 1) : 0]);

        $noCost = $byType->sum('no_cost');
        $notes = [
            'Stock levels are the current quantities on hand. The system keeps no dated stock history, so stock value is "now", not at the period end.',
            'Stock value = quantity on hand × purchase price (selling price is not used). Items with neither a purchase price nor a unit price are not valued.',
            'Low stock = at or below the minimum level set on the item. Items with no minimum level are never counted as low.',
            'Goods received = accepted quantity × purchase price on GRNs received inside the period.',
        ];
        if ($noCost) {
            array_unshift($notes, "{$noCost} item(s) in stock have no cost price, so their value is missing from the totals. Add a purchase price to those items.");
        }

        return [
            'title' => 'Stock summary',
            'kpis' => [
                $this->kpi('stock_value', 'Stock value at cost (now)', $totalValue, null, 'lkr', null),
                $this->kpi('raw_value', 'Raw materials (now)', round($valueOf('Raw materials'), 2), null, 'lkr', null),
                $this->kpi('fg_value', 'Finished goods (now)', round($valueOf('Finished goods'), 2), null, 'lkr', null),
                $this->kpi('low', 'Items at or below minimum', (int) $byType->sum('low'), null, 'count', 'down'),
                $this->kpi('out', 'Items out of stock', (int) $byType->sum('out'), null, 'count', 'down'),
                $this->kpi('received', 'Goods received (value)', $received($a, $b), $received($pa, $pb), 'lkr', null),
                $this->kpi('transfers', 'Transferred to outlets (qty)', round($transfers($a, $b), 2), round($transfers($pa, $pb), 2), 'qty', null),
            ],
            'sections' => [
                [
                    'title' => 'Stock by type (now)',
                    'columns' => [
                        ['key' => 'type', 'label' => 'Type'],
                        ['key' => 'items', 'label' => 'Items', 'unit' => 'count'],
                        ['key' => 'in_stock', 'label' => 'In stock', 'unit' => 'count'],
                        ['key' => 'low', 'label' => 'Low', 'unit' => 'count'],
                        ['key' => 'out', 'label' => 'Out of stock', 'unit' => 'count'],
                        ['key' => 'value', 'label' => 'Value at cost', 'unit' => 'lkr'],
                    ],
                    'rows' => $byType->map(fn ($r) => collect($r)->except('no_cost')->all())->values(),
                ],
                [
                    'title' => 'Largest stock categories by value (now)',
                    'columns' => [
                        ['key' => 'category', 'label' => 'Category'],
                        ['key' => 'items', 'label' => 'Items', 'unit' => 'count'],
                        ['key' => 'value', 'label' => 'Value at cost', 'unit' => 'lkr'],
                        ['key' => 'share', 'label' => 'Share', 'unit' => 'pct'],
                    ],
                    'rows' => $byCategory,
                ],
            ],
            'notes' => $notes,
        ];
    }

    // ---------------------------------------------------------------------
    // Vehicle loading
    // ---------------------------------------------------------------------

    private function vehicleLoading(): array
    {
        $loads = fn (Carbon $a, Carbon $b) => DB::table('loads')->whereBetween('load_date', [$a->toDateString(), $b->toDateString()]);

        $stats = function (Carbon $a, Carbon $b) use ($loads) {
            $ids = (clone $loads($a, $b))->where('status', '!=', 'cancelled')->pluck('id');
            $value = DB::table('load_items')->whereIn('load_id', $ids)
                ->selectRaw('COALESCE(SUM(loaded_qty * sell_price),0) sell, COALESCE(SUM(loaded_qty * out_price),0) cost')->first();
            $sales = DB::table('distribution_invoices')->whereIn('load_id', $ids)->where('status', '!=', 'cancelled')
                ->where(fn ($q) => $q->whereNull('is_dispatch_order')->orWhere('is_dispatch_order', false))
                ->selectRaw('COALESCE(SUM(subtotal - discount),0) v')->value('v');
            $expenses = DB::table('load_expenses')->whereIn('load_id', $ids)->sum('amount');
            $delivered = (clone $loads($a, $b))->where('status', 'delivered')->count();
            return [
                'loads' => $ids->count(),
                'delivered' => $delivered,
                'completion' => $ids->count() > 0 ? round($delivered / $ids->count() * 100, 1) : null,
                'vehicles' => (clone $loads($a, $b))->where('status', '!=', 'cancelled')->distinct()->count('vehicle_id'),
                'sell' => round((float) $value->sell, 2),
                'cost' => round((float) $value->cost, 2),
                'sales' => round((float) $sales, 2),
                'expenses' => round((float) $expenses, 2),
            ];
        };

        [$a, $b, $pa, $pb] = [$this->from, $this->to, $this->prevFrom, $this->prevTo];
        $s = $stats($a, $b);
        $sp = $stats($pa, $pb);

        $byStatus = $loads($a, $b)->groupBy('status')->selectRaw('status, COUNT(*) n')->get()
            ->map(fn ($r) => ['status' => ucfirst(str_replace('_', ' ', $r->status)), 'loads' => (int) $r->n]);

        $byVehicle = DB::table('loads as l')->leftJoin('vehicles as v', 'v.id', '=', 'l.vehicle_id')
            ->where('l.status', '!=', 'cancelled')
            ->whereBetween('l.load_date', [$a->toDateString(), $b->toDateString()])
            ->groupBy('v.registration_number')
            ->selectRaw("COALESCE(v.registration_number, 'No vehicle') vehicle, COUNT(*) loads, SUM(CASE WHEN l.status = 'delivered' THEN 1 ELSE 0 END) delivered,
                COALESCE(SUM((SELECT SUM(li.loaded_qty * li.sell_price) FROM load_items li WHERE li.load_id = l.id)),0) loaded,
                COALESCE(SUM((SELECT SUM(le.amount) FROM load_expenses le WHERE le.load_id = l.id)),0) expenses")
            ->orderByDesc('loaded')->limit(15)->get()
            ->map(fn ($r) => ['vehicle' => $r->vehicle, 'loads' => (int) $r->loads, 'delivered' => (int) $r->delivered, 'loaded' => round((float) $r->loaded, 2), 'expenses' => round((float) $r->expenses, 2)]);

        $expenseTypes = DB::table('load_expenses as e')->join('loads as l', 'l.id', '=', 'e.load_id')
            ->where('l.status', '!=', 'cancelled')->whereBetween('l.load_date', [$a->toDateString(), $b->toDateString()])
            ->groupBy('e.expense_type')->selectRaw('e.expense_type type, COUNT(*) n, COALESCE(SUM(e.amount),0) v')->orderByDesc('v')->get()
            ->map(fn ($r) => ['type' => ucfirst(str_replace('_', ' ', (string) $r->type)) ?: 'Other', 'entries' => (int) $r->n, 'amount' => round((float) $r->v, 2)]);

        return [
            'title' => 'Vehicle loading summary',
            'kpis' => [
                $this->kpi('loads', 'Loads dispatched', $s['loads'], $sp['loads'], 'count', null),
                $this->kpi('completion', 'Loads delivered', $s['completion'], $sp['completion'], 'pct', 'up', "{$s['delivered']} of {$s['loads']}"),
                $this->kpi('loaded_value', 'Value loaded (selling price)', $s['sell'], $sp['sell'], 'lkr', null),
                $this->kpi('sales', 'Sales invoiced from loads', $s['sales'], $sp['sales'], 'lkr', 'up'),
                $this->kpi('expenses', 'Load expenses', $s['expenses'], $sp['expenses'], 'lkr', 'down'),
                $this->kpi('vehicles', 'Vehicles used', $s['vehicles'], $sp['vehicles'], 'count', null),
            ],
            'sections' => [
                [
                    'title' => 'By vehicle',
                    'columns' => [
                        ['key' => 'vehicle', 'label' => 'Vehicle'],
                        ['key' => 'loads', 'label' => 'Loads', 'unit' => 'count'],
                        ['key' => 'delivered', 'label' => 'Delivered', 'unit' => 'count'],
                        ['key' => 'loaded', 'label' => 'Value loaded', 'unit' => 'lkr'],
                        ['key' => 'expenses', 'label' => 'Expenses', 'unit' => 'lkr'],
                    ],
                    'rows' => $byVehicle->values(),
                ],
                [
                    'title' => 'Loads by status',
                    'columns' => [
                        ['key' => 'status', 'label' => 'Status'],
                        ['key' => 'loads', 'label' => 'Loads', 'unit' => 'count'],
                    ],
                    'rows' => $byStatus->values(),
                ],
                [
                    'title' => 'Load expenses by type',
                    'columns' => [
                        ['key' => 'type', 'label' => 'Expense'],
                        ['key' => 'entries', 'label' => 'Entries', 'unit' => 'count'],
                        ['key' => 'amount', 'label' => 'Amount', 'unit' => 'lkr'],
                    ],
                    'rows' => $expenseTypes->values(),
                    'total' => ['type' => 'Total', 'entries' => (int) $expenseTypes->sum('entries'), 'amount' => round($expenseTypes->sum('amount'), 2)],
                ],
            ],
            'notes' => [
                'Loads are counted by load date and exclude cancelled loads.',
                'Value loaded = quantity originally loaded × selling price of each load item.',
                'Sales invoiced from loads = invoiced amount after discounts on those loads (dispatch orders and cancelled invoices excluded).',
                'Load expenses are the expenses recorded against those loads, whatever their expense date.',
            ],
        ];
    }

    // ---------------------------------------------------------------------
    // Distribution
    // ---------------------------------------------------------------------

    private function distribution(): array
    {
        $invoiceScope = fn (Carbon $a, Carbon $b, string $t = 'i') => DB::table("distribution_invoices as {$t}")
            ->where("{$t}.status", '!=', 'cancelled')
            ->where(fn ($q) => $q->whereNull("{$t}.is_dispatch_order")->orWhere("{$t}.is_dispatch_order", false))
            ->whereBetween("{$t}.invoice_date", [$a->toDateString(), $b->toDateString()]);

        $sales = function (Carbon $a, Carbon $b) use ($invoiceScope) {
            $r = $invoiceScope($a, $b)->selectRaw('COUNT(*) n, COUNT(DISTINCT customer_id) customers, COALESCE(SUM(subtotal),0) gross, COALESCE(SUM(discount),0) disc')->first();
            // Returns are dated by the return, not the invoice. Exchanges replace goods and do not reduce sales.
            $ret = DB::table('distribution_returns')->where('status', '!=', 'rejected')
                ->whereBetween('return_date', [$a->toDateString(), $b->toDateString()])
                ->selectRaw("COALESCE(SUM(CASE WHEN settlement_type IN ('bill_deduction','cash_refund') OR settlement_type IS NULL THEN COALESCE(settlement_amount, total_amount) ELSE 0 END),0) credited,
                    COALESCE(SUM(CASE WHEN settlement_type = 'item_exchange' THEN total_amount ELSE 0 END),0) exchanged, COUNT(*) n")
                ->first();
            $pay = DB::table('distribution_payments')->whereBetween('payment_date', [$a->toDateString(), $b->toDateString()])
                ->selectRaw("COALESCE(SUM(CASE WHEN status IN ('bounced','returned') THEN 0 ELSE amount END),0) collected,
                    COALESCE(SUM(CASE WHEN status = 'pending' THEN amount ELSE 0 END),0) pending,
                    COALESCE(SUM(CASE WHEN status IN ('bounced','returned') THEN amount ELSE 0 END),0) bounced")
                ->first();
            $gross = (float) $r->gross;
            $net = $gross - (float) $r->disc - (float) $ret->credited;
            return [
                'invoices' => (int) $r->n,
                'customers' => (int) $r->customers,
                'gross' => round($gross, 2),
                'discount' => round((float) $r->disc, 2),
                'returns' => round((float) $ret->credited, 2),
                'exchanged' => round((float) $ret->exchanged, 2),
                'return_count' => (int) $ret->n,
                'net' => round($net, 2),
                'collected' => round((float) $pay->collected, 2),
                'pending_cheques' => round((float) $pay->pending, 2),
                'bounced' => round((float) $pay->bounced, 2),
                'avg_invoice' => $r->n > 0 ? round(($gross - (float) $r->disc) / $r->n, 2) : null,
                'collection_rate' => $net > 0 ? round((float) $pay->collected / $net * 100, 1) : null,
            ];
        };

        // Receivables on a date: current balances, with payments made after that date added back.
        $receivableAt = function (Carbon $on) {
            $invoices = DB::table('distribution_invoices')->where('status', '!=', 'cancelled')
                ->where(fn ($q) => $q->whereNull('is_dispatch_order')->orWhere('is_dispatch_order', false))
                ->whereDate('invoice_date', '<=', $on)->get(['id', 'total', 'paid_amount']);
            $later = $on->gte(now()->startOfDay()) ? collect() : DB::table('distribution_payments')
                ->whereDate('payment_date', '>', $on)->whereNotIn('status', ['bounced', 'returned'])
                ->whereIn('distribution_invoice_id', $invoices->pluck('id'))
                ->groupBy('distribution_invoice_id')->selectRaw('distribution_invoice_id id, SUM(amount) v')->pluck('v', 'id');
            return round($invoices->sum(fn ($i) => max(0, (float) $i->total - (float) $i->paid_amount + (float) ($later[$i->id] ?? 0))), 2);
        };

        [$a, $b, $pa, $pb] = [$this->from, $this->to, $this->prevFrom, $this->prevTo];
        $s = $sales($a, $b);
        $sp = $sales($pa, $pb);

        $topCustomers = $invoiceScope($a, $b)
            ->leftJoin('distribution_customers as c', 'c.id', '=', 'i.customer_id')
            ->groupBy('c.shop_name', 'c.customer_code')
            ->selectRaw("COALESCE(c.shop_name, 'Unknown') customer, c.customer_code code, COUNT(*) invoices, COALESCE(SUM(i.subtotal - i.discount),0) sales, COALESCE(SUM(GREATEST(i.total - i.paid_amount, 0)),0) owed")
            ->orderByDesc('sales')->limit(10)->get()
            ->map(fn ($r) => ['customer' => trim($r->customer . ($r->code ? " ({$r->code})" : '')), 'invoices' => (int) $r->invoices, 'sales' => round((float) $r->sales, 2), 'owed' => round((float) $r->owed, 2)]);

        $byRoute = $invoiceScope($a, $b)
            ->leftJoin('distribution_customers as c', 'c.id', '=', 'i.customer_id')
            ->leftJoin('routes as r', 'r.id', '=', 'c.route_id')
            ->groupBy('r.name')
            ->selectRaw("COALESCE(r.name, 'No route') route, COUNT(DISTINCT i.customer_id) customers, COUNT(*) invoices, COALESCE(SUM(i.subtotal - i.discount),0) sales")
            ->orderByDesc('sales')->get()
            ->map(fn ($r) => ['route' => $r->route, 'customers' => (int) $r->customers, 'invoices' => (int) $r->invoices, 'sales' => round((float) $r->sales, 2)]);

        $topProducts = DB::table('distribution_invoice_items as it')
            ->join('distribution_invoices as i', 'i.id', '=', 'it.distribution_invoice_id')
            ->where('i.status', '!=', 'cancelled')
            ->where(fn ($q) => $q->whereNull('i.is_dispatch_order')->orWhere('i.is_dispatch_order', false))
            ->whereBetween('i.invoice_date', [$a->toDateString(), $b->toDateString()])
            ->groupBy('it.item_code', 'it.item_name', 'it.unit')
            ->selectRaw('it.item_code code, it.item_name name, it.unit unit, COALESCE(SUM(it.quantity),0) qty, COALESCE(SUM(it.line_total),0) value')
            ->orderByDesc('value')->limit(10)->get()
            ->map(fn ($r) => ['product' => trim(($r->name ?: $r->code) . ($r->unit ? " ({$r->unit})" : '')), 'quantity' => round((float) $r->qty, 2), 'value' => round((float) $r->value, 2), 'share' => $s['gross'] > 0 ? round($r->value / $s['gross'] * 100, 1) : 0]);

        $outlet = fn (Carbon $x, Carbon $y) => DB::table('outlet_sales')->where(fn ($q) => $q->whereNull('status')->orWhere('status', '!=', 'cancelled'))
            ->whereBetween(DB::raw('DATE(sale_date)'), [$x->toDateString(), $y->toDateString()])
            ->selectRaw('COUNT(*) n, COALESCE(SUM(total_amount),0) total, COALESCE(SUM(discount_amount),0) disc, COALESCE(SUM(paid_amount),0) paid')->first();
        $o = $outlet($a, $b);
        $op = $outlet($pa, $pb);

        return [
            'title' => 'Distribution summary',
            'kpis' => [
                $this->kpi('net_sales', 'Net sales', $s['net'], $sp['net'], 'lkr', 'up', "{$s['invoices']} invoices"),
                $this->kpi('gross_sales', 'Gross sales', $s['gross'], $sp['gross'], 'lkr', 'up'),
                $this->kpi('collected', 'Cash collected', $s['collected'], $sp['collected'], 'lkr', 'up'),
                $this->kpi('collection_rate', 'Collected vs net sales', $s['collection_rate'], $sp['collection_rate'], 'pct', 'up'),
                $this->kpi('receivables', 'Receivables at period end', $receivableAt($b), $receivableAt($pb), 'lkr', 'down'),
                $this->kpi('returns', 'Returns credited', $s['returns'], $sp['returns'], 'lkr', 'down'),
                $this->kpi('customers', 'Customers invoiced', $s['customers'], $sp['customers'], 'count', 'up'),
                $this->kpi('avg_invoice', 'Average invoice', $s['avg_invoice'], $sp['avg_invoice'], 'lkr', 'up'),
            ],
            'sections' => [
                [
                    'title' => 'Sales to cash',
                    'columns' => [
                        ['key' => 'item', 'label' => ''],
                        ['key' => 'current', 'label' => 'This period', 'unit' => 'lkr'],
                        ['key' => 'previous', 'label' => 'Previous period', 'unit' => 'lkr'],
                    ],
                    'rows' => [
                        ['item' => 'Gross sales (before discounts)', 'current' => $s['gross'], 'previous' => $sp['gross']],
                        ['item' => 'Less: discounts', 'current' => -$s['discount'], 'previous' => -$sp['discount']],
                        ['item' => 'Less: returns credited', 'current' => -$s['returns'], 'previous' => -$sp['returns']],
                        ['item' => 'Net sales', 'current' => $s['net'], 'previous' => $sp['net'], '_strong' => true],
                        ['item' => 'Cash collected (incl. cheques)', 'current' => $s['collected'], 'previous' => $sp['collected']],
                        ['item' => 'of which cheques not yet cleared', 'current' => $s['pending_cheques'], 'previous' => $sp['pending_cheques']],
                        ['item' => 'Bounced / returned cheques (not counted)', 'current' => $s['bounced'], 'previous' => $sp['bounced']],
                        ['item' => 'Goods exchanged (not a sales reduction)', 'current' => $s['exchanged'], 'previous' => $sp['exchanged']],
                    ],
                ],
                [
                    'title' => 'Top customers',
                    'columns' => [
                        ['key' => 'customer', 'label' => 'Customer'],
                        ['key' => 'invoices', 'label' => 'Invoices', 'unit' => 'count'],
                        ['key' => 'sales', 'label' => 'Sales after discount', 'unit' => 'lkr'],
                        ['key' => 'owed', 'label' => 'Still owed', 'unit' => 'lkr'],
                    ],
                    'rows' => $topCustomers->values(),
                ],
                [
                    'title' => 'Sales by route',
                    'columns' => [
                        ['key' => 'route', 'label' => 'Route'],
                        ['key' => 'customers', 'label' => 'Customers', 'unit' => 'count'],
                        ['key' => 'invoices', 'label' => 'Invoices', 'unit' => 'count'],
                        ['key' => 'sales', 'label' => 'Sales after discount', 'unit' => 'lkr'],
                    ],
                    'rows' => $byRoute->values(),
                    'total' => ['route' => 'Total', 'customers' => $s['customers'], 'invoices' => $s['invoices'], 'sales' => round($s['gross'] - $s['discount'], 2)],
                ],
                [
                    'title' => 'Top products',
                    'columns' => [
                        ['key' => 'product', 'label' => 'Product'],
                        ['key' => 'quantity', 'label' => 'Quantity', 'unit' => 'qty'],
                        ['key' => 'value', 'label' => 'Line value', 'unit' => 'lkr'],
                        ['key' => 'share', 'label' => 'Share of gross', 'unit' => 'pct'],
                    ],
                    'rows' => $topProducts->values(),
                ],
                [
                    'title' => 'Outlet (POS) sales',
                    'description' => 'Counter sales at outlets, reported separately from route invoices.',
                    'columns' => [
                        ['key' => 'item', 'label' => ''],
                        ['key' => 'current', 'label' => 'This period', 'unit' => 'lkr'],
                        ['key' => 'previous', 'label' => 'Previous period', 'unit' => 'lkr'],
                    ],
                    'rows' => [
                        ['item' => 'Sales', 'current' => round((float) $o->total, 2), 'previous' => round((float) $op->total, 2)],
                        ['item' => 'Discounts given', 'current' => round((float) $o->disc, 2), 'previous' => round((float) $op->disc, 2)],
                        ['item' => 'Paid at the counter', 'current' => round((float) $o->paid, 2), 'previous' => round((float) $op->paid, 2)],
                    ],
                ],
            ],
            'notes' => [
                'Sales are invoices dated inside the period. Cancelled invoices and dispatch orders are excluded.',
                'Net sales = gross sales − discounts − returns credited (bill deductions and cash refunds dated inside the period). Item exchanges replace goods and do not reduce sales.',
                'Cash collected = customer payments dated inside the period, including cheques not yet cleared; bounced and returned cheques are excluded.',
                'Collected vs net sales compares cash received in the period with net sales of the period; payments for older invoices are included, so it can exceed 100%.',
                'Receivables at period end = invoice totals − amounts paid, for invoices up to that date (payments made after the date are added back).',
            ],
        ];
    }

    // ---------------------------------------------------------------------
    // Helpers
    // ---------------------------------------------------------------------

    /**
     * @param string|null $better 'up' when a rise is good, 'down' when a fall is good, null when neutral
     */
    private function kpi(string $key, string $label, $value, $previous, string $unit, ?string $better, ?string $hint = null): array
    {
        $change = null;
        if ($value !== null && $previous !== null && is_numeric($value) && is_numeric($previous) && (float) $previous != 0.0) {
            $change = round(((float) $value - (float) $previous) / abs((float) $previous) * 100, 1);
        }

        return compact('key', 'label', 'value', 'previous', 'unit', 'better', 'hint', 'change');
    }

    private function fmtLkr($v): string
    {
        return 'LKR ' . number_format((float) $v, 2);
    }

    private function setPeriod(string $from, string $to): void
    {
        $this->from = Carbon::parse($from)->startOfDay();
        $this->to = Carbon::parse($to)->startOfDay();
        $wholeMonths = $this->from->day === 1 && $this->to->isSameDay($this->to->copy()->endOfMonth());
        if ($wholeMonths) {
            $months = ($this->to->year - $this->from->year) * 12 + $this->to->month - $this->from->month + 1;
            $this->prevFrom = $this->from->copy()->subMonthsNoOverflow($months);
            $this->prevTo = $this->from->copy()->subDay();
        } else {
            $days = $this->from->diffInDays($this->to) + 1;
            $this->prevTo = $this->from->copy()->subDay();
            $this->prevFrom = $this->prevTo->copy()->subDays($days - 1);
        }
    }

    /** Owners and management: admins, or roles holding a report permission. */
    private function authorizeSummary(Request $request): void
    {
        $user = $request->user();
        $roleNames = collect([$user->role ?? ''])->merge($user->roles()->pluck('name'))->map(fn ($r) => mb_strtolower(trim((string) $r)));
        $isAdmin = !$user->employee_id || $roleNames->contains(fn ($r) => str_contains($r, 'admin'));
        $hasReportPermission = $user->roles()->whereHas('permissions', fn ($q) => $q->where('name', 'like', '%report%'))->exists();

        if (!$isAdmin && !$hasReportPermission) {
            abort(response()->json(['message' => 'Summary reports are available to administrators and management only.'], 403));
        }
    }
}
