<?php

namespace App\Http\Controllers;

use Carbon\Carbon;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Performance snapshot for one branch (a row in `companies`) over a period,
 * with the previous period of the same length for comparison.
 *
 * Only people, payroll, assets and liabilities are recorded against a branch.
 * Production, purchasing, sales and returns are not, so those are reported for the
 * whole business and flagged as such; they are never split or estimated per branch.
 */
class BranchSnapshotController extends Controller
{
    private const GRN_RECEIVED = ['received', 'inspected', 'approved'];

    public function show(Request $request, int $company): JsonResponse
    {
        $branch = DB::table('companies')->where('id', $company)->first(['id', 'name', 'email', 'phone', 'address', 'country', 'currency']);
        if (!$branch) {
            return response()->json(['message' => 'Branch not found.'], 404);
        }

        $validated = $request->validate([
            'from' => 'nullable|date',
            'to' => 'nullable|date|after_or_equal:from',
        ]);
        $from = Carbon::parse($validated['from'] ?? now()->startOfMonth())->startOfDay();
        $to = Carbon::parse($validated['to'] ?? now())->startOfDay();
        [$prevFrom, $prevTo] = $this->previousPeriod($from, $to);

        $branchCount = DB::table('companies')->count();

        return response()->json(['data' => [
            'branch' => $branch,
            'period' => [
                'from' => $from->toDateString(),
                'to' => $to->toDateString(),
                'previous_from' => $prevFrom->toDateString(),
                'previous_to' => $prevTo->toDateString(),
            ],
            'branch_count' => $branchCount,
            // True when the business-wide figures below can only be read as this branch's own.
            'business_wide_is_this_branch' => $branchCount === 1,
            'people' => $this->pair(fn ($a, $b) => $this->people($company, $a, $b), $from, $to, $prevFrom, $prevTo),
            'balance_sheet' => $this->balanceSheet($company),
            'production' => $this->pair(fn ($a, $b) => $this->production($a, $b), $from, $to, $prevFrom, $prevTo),
            'top_products' => $this->topProducts($from, $to),
            'purchasing' => $this->pair(fn ($a, $b) => $this->purchasing($a, $b), $from, $to, $prevFrom, $prevTo),
            'top_suppliers' => $this->topSuppliers($from, $to),
            'sales' => $this->pair(fn ($a, $b) => $this->sales($a, $b), $from, $to, $prevFrom, $prevTo),
            'returns' => $this->pair(fn ($a, $b) => $this->returns($a, $b), $from, $to, $prevFrom, $prevTo),
            'return_reasons' => $this->returnReasons($from, $to),
            'generated_at' => now()->toIso8601String(),
        ]]);
    }

    // ---------------------------------------------------------------------
    // Recorded per branch
    // ---------------------------------------------------------------------

    /** Rows that belong to the branch: branch_id, or tenant_id when no branch was set. */
    private function ofBranch(Builder $q, int $id, string $t = ''): Builder
    {
        $p = $t ? "{$t}." : '';

        return $q->where(fn ($w) => $w->where("{$p}branch_id", $id)
            ->orWhere(fn ($x) => $x->whereNull("{$p}branch_id")->where("{$p}tenant_id", $id)));
    }

    private function people(int $id, Carbon $a, Carbon $b): array
    {
        $employees = fn () => $this->ofBranch(DB::table('employees'), $id)->whereNull('deleted_at');

        $headcount = $employees()->whereNotNull('join_date')->whereDate('join_date', '<=', $b)
            ->where(fn ($q) => $q->whereNull('resigned_at')->orWhereDate('resigned_at', '>', $b))->count();
        $joined = $employees()->whereBetween('join_date', [$a->toDateString(), $b->toDateString()])->count();
        $left = $employees()->whereNotNull('resigned_at')->whereBetween(DB::raw('DATE(resigned_at)'), [$a->toDateString(), $b->toDateString()])->count();

        $att = $this->ofBranch(DB::table('attendance'), $id)->whereBetween('date', [$a->toDateString(), $b->toDateString()])
            ->selectRaw("COUNT(*) total,
                SUM(CASE WHEN status IN ('present','late') THEN 1 WHEN status = 'half_day' THEN 0.5 ELSE 0 END) attended,
                SUM(CASE WHEN status = 'late' THEN 1 ELSE 0 END) late")
            ->first();

        $leaveDays = (float) $this->ofBranch(DB::table('leaves'), $id)->where('status', 'approved')
            ->whereBetween('start_date', [$a->toDateString(), $b->toDateString()])->sum('days_requested');

        $pay = $this->ofBranch(DB::table('payrolls'), $id)->whereBetween('month_year', [$a->format('Y-m'), $b->format('Y-m')])
            ->selectRaw('COALESCE(SUM(gross_salary),0) gross, COALESCE(SUM(epf_employer_amount),0) + COALESCE(SUM(etf_employer_amount),0) employer, COALESCE(SUM(net_salary),0) net')
            ->first();

        return [
            'headcount' => $headcount,
            'joined' => $joined,
            'left' => $left,
            'attendance_rate' => $att->total > 0 ? round($att->attended / $att->total * 100, 1) : null,
            'late' => (int) $att->late,
            'leave_days' => $leaveDays,
            'payroll_cost' => round((float) $pay->gross + (float) $pay->employer, 2),
            'net_pay' => round((float) $pay->net, 2),
        ];
    }

    /** Position today, not for the period. */
    private function balanceSheet(int $id): array
    {
        $assets = DB::table('assets')->where('company_id', $id)->whereIn('status', ['active', 'in_maintenance', 'idle'])
            ->selectRaw('COUNT(*) n, COALESCE(SUM(book_value),0) book, SUM(CASE WHEN status = \'in_maintenance\' THEN 1 ELSE 0 END) maint')
            ->first();

        $liabilities = DB::table('liabilities')->where('company_id', $id)->where('status', 'active')
            ->selectRaw('COUNT(*) n, COALESCE(SUM(outstanding_balance),0) owed')->first();

        $overdue = DB::table('liability_instalments as i')->join('liabilities as l', 'l.id', '=', 'i.liability_id')
            ->where('l.company_id', $id)->where('l.status', 'active')
            ->whereDate('i.due_date', '<', now()->toDateString())
            ->whereRaw('COALESCE(i.principal_paid,0) + COALESCE(i.interest_paid,0) < COALESCE(i.principal_due,0) + COALESCE(i.interest_due,0)')
            ->selectRaw('COUNT(*) n, COALESCE(SUM(COALESCE(i.principal_due,0) + COALESCE(i.interest_due,0) - COALESCE(i.principal_paid,0) - COALESCE(i.interest_paid,0)),0) amount')
            ->first();

        return [
            'assets' => (int) $assets->n,
            'assets_in_maintenance' => (int) $assets->maint,
            'asset_book_value' => round((float) $assets->book, 2),
            'liabilities' => (int) $liabilities->n,
            'liabilities_outstanding' => round((float) $liabilities->owed, 2),
            'overdue_instalments' => (int) $overdue->n,
            'overdue_amount' => round((float) $overdue->amount, 2),
        ];
    }

    // ---------------------------------------------------------------------
    // Recorded for the whole business
    // ---------------------------------------------------------------------

    private function production(Carbon $a, Carbon $b): array
    {
        $c = DB::table('production_orders')->where('status', 'completed')->whereNotNull('completed_at')
            ->whereBetween(DB::raw('DATE(completed_at)'), [$a->toDateString(), $b->toDateString()])
            ->selectRaw('COUNT(*) n, COALESCE(SUM(production_quantity),0) target, COALESCE(SUM(produced_quantity),0) produced, COALESCE(SUM(wastage_quantity),0) waste')
            ->first();

        $qc = DB::table('qc_inspections')->whereBetween('inspection_date', [$a->toDateString(), $b->toDateString()])
            ->selectRaw('COALESCE(SUM(approved_quantity),0) ok, COALESCE(SUM(rejected_quantity),0) bad')->first();

        $inspected = (float) $qc->ok + (float) $qc->bad;
        $made = (float) $c->produced + (float) $c->waste;

        return [
            'batches' => (int) $c->n,
            'produced' => (float) $c->produced,
            'target' => (float) $c->target,
            'achievement' => $c->target > 0 ? round($c->produced / $c->target * 100, 1) : null,
            'wastage' => (float) $c->waste,
            'wastage_rate' => $made > 0 ? round((float) $c->waste / $made * 100, 1) : null,
            'qc_pass_rate' => $inspected > 0 ? round((float) $qc->ok / $inspected * 100, 1) : null,
        ];
    }

    private function topProducts(Carbon $a, Carbon $b): array
    {
        return DB::table('production_orders as o')->leftJoin('products as p', 'p.id', '=', 'o.product_id')
            ->where('o.status', 'completed')->whereNotNull('o.completed_at')
            ->whereBetween(DB::raw('DATE(o.completed_at)'), [$a->toDateString(), $b->toDateString()])
            ->groupBy('o.product_id', 'p.name', 'p.unit')
            ->selectRaw("COALESCE(p.name, 'Unknown product') name, p.unit, COUNT(*) batches, COALESCE(SUM(o.produced_quantity),0) produced, COALESCE(SUM(o.wastage_quantity),0) wastage")
            ->orderByDesc('produced')->limit(5)->get()
            ->map(fn ($r) => ['name' => $r->name, 'unit' => $r->unit, 'batches' => (int) $r->batches, 'produced' => (float) $r->produced, 'wastage' => (float) $r->wastage])
            ->all();
    }

    private function purchasing(Carbon $a, Carbon $b): array
    {
        $po = DB::table('purchase_orders')->where('status', '!=', 'cancelled')
            ->whereBetween('order_date', [$a->toDateString(), $b->toDateString()])
            ->selectRaw('COUNT(*) n, COALESCE(SUM(total_amount),0) v')->first();

        $grn = DB::table('goods_received_notes')->whereIn('status', self::GRN_RECEIVED)
            ->whereBetween('received_date', [$a->toDateString(), $b->toDateString()])
            ->selectRaw('COUNT(*) n, COALESCE(SUM(net_amount),0) v, COALESCE(SUM(GREATEST(net_amount - COALESCE(paid_amount,0),0)),0) unpaid')->first();

        $q = DB::table('grn_items as gi')->join('goods_received_notes as g', 'g.id', '=', 'gi.grn_id')
            ->whereIn('g.status', self::GRN_RECEIVED)
            ->whereBetween('g.received_date', [$a->toDateString(), $b->toDateString()])
            ->selectRaw('COALESCE(SUM(gi.received_quantity),0) rcv, COALESCE(SUM(gi.rejected_quantity),0) rej')->first();

        return [
            'orders' => (int) $po->n,
            'ordered_value' => round((float) $po->v, 2),
            'grns' => (int) $grn->n,
            'received_value' => round((float) $grn->v, 2),
            'unpaid' => round((float) $grn->unpaid, 2),
            'rejection_rate' => $q->rcv > 0 ? round($q->rej / $q->rcv * 100, 1) : null,
        ];
    }

    private function topSuppliers(Carbon $a, Carbon $b): array
    {
        return DB::table('goods_received_notes as g')
            ->join('purchase_orders as po', 'po.id', '=', 'g.purchase_order_id')
            ->leftJoin('suppliers as s', 's.id', '=', 'po.supplier_id')
            ->whereIn('g.status', self::GRN_RECEIVED)
            ->whereBetween('g.received_date', [$a->toDateString(), $b->toDateString()])
            ->groupBy('po.supplier_id', 's.name')
            ->selectRaw("COALESCE(s.name, 'Unknown supplier') name, COUNT(*) grns, COALESCE(SUM(g.net_amount),0) value")
            ->orderByDesc('value')->limit(5)->get()
            ->map(fn ($r) => ['name' => $r->name, 'grns' => (int) $r->grns, 'value' => round((float) $r->value, 2)])
            ->all();
    }

    private function sales(Carbon $a, Carbon $b): array
    {
        $r = DB::table('distribution_invoices')->where('status', '!=', 'cancelled')
            ->where(fn ($q) => $q->whereNull('is_dispatch_order')->orWhere('is_dispatch_order', false))
            ->whereBetween('invoice_date', [$a->toDateString(), $b->toDateString()])
            ->selectRaw('COUNT(*) n, COALESCE(SUM(subtotal),0) gross, COALESCE(SUM(discount),0) disc')->first();

        return [
            'invoices' => (int) $r->n,
            'sales' => round((float) $r->gross - (float) $r->disc, 2),
        ];
    }

    private function returns(Carbon $a, Carbon $b): array
    {
        $r = DB::table('distribution_returns')->where('status', '!=', 'rejected')
            ->whereBetween('return_date', [$a->toDateString(), $b->toDateString()])
            ->selectRaw("COUNT(*) n, COALESCE(SUM(total_quantity),0) qty, COALESCE(SUM(total_amount),0) value,
                COALESCE(SUM(CASE WHEN settlement_type IN ('bill_deduction','cash_refund') OR settlement_type IS NULL THEN COALESCE(settlement_amount, total_amount) ELSE 0 END),0) credited,
                COALESCE(SUM(CASE WHEN settlement_type = 'item_exchange' THEN total_amount ELSE 0 END),0) exchanged,
                SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) pending")
            ->first();

        $sales = $this->sales($a, $b)['sales'];

        return [
            'count' => (int) $r->n,
            'quantity' => (float) $r->qty,
            'value' => round((float) $r->value, 2),
            'credited' => round((float) $r->credited, 2),
            'exchanged' => round((float) $r->exchanged, 2),
            'pending' => (int) $r->pending,
            'return_rate' => $sales > 0 ? round((float) $r->value / $sales * 100, 1) : null,
        ];
    }

    private function returnReasons(Carbon $a, Carbon $b): array
    {
        return DB::table('distribution_returns')->where('status', '!=', 'rejected')
            ->whereBetween('return_date', [$a->toDateString(), $b->toDateString()])
            ->groupBy('reason_label')
            ->selectRaw("COALESCE(NULLIF(TRIM(reason),''), 'No reason given') reason_label, COUNT(*) n, COALESCE(SUM(total_amount),0) value")
            ->orderByDesc('value')->limit(5)->get()
            ->map(fn ($r) => ['reason' => $r->reason_label, 'count' => (int) $r->n, 'value' => round((float) $r->value, 2)])
            ->all();
    }

    // ---------------------------------------------------------------------
    // Helpers
    // ---------------------------------------------------------------------

    /** Same figures for the period and the previous period. */
    private function pair(callable $fn, Carbon $a, Carbon $b, Carbon $pa, Carbon $pb): array
    {
        return ['current' => $fn($a, $b), 'previous' => $fn($pa, $pb)];
    }

    /** Whole months compare with the previous months; any other range with the same number of days before it. */
    private function previousPeriod(Carbon $from, Carbon $to): array
    {
        if ($from->day === 1 && $to->isSameDay($to->copy()->endOfMonth())) {
            $months = ($to->year - $from->year) * 12 + $to->month - $from->month + 1;

            return [$from->copy()->subMonthsNoOverflow($months), $from->copy()->subDay()];
        }
        $days = $from->diffInDays($to) + 1;
        $prevTo = $from->copy()->subDay();

        return [$prevTo->copy()->subDays($days - 1), $prevTo];
    }
}
