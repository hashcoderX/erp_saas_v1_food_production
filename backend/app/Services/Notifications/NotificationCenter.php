<?php

namespace App\Services\Notifications;

use App\Models\User;
use App\Support\UserAccess;
use App\Support\VatSettings;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Notifications for one user, worked out from what is waiting right now and filtered by job role.
 *
 * Each notification has a key that includes the newest record behind it (or the deadline), so it reappears
 * as unread when something new arrives, and a link to where the user deals with it.
 */
class NotificationCenter
{
    /** Audience => words that mark a job role as belonging to it. */
    private const AUDIENCE_WORDS = [
        'management' => ['director', 'general manager', 'managing', 'owner', 'chairman', 'ceo'],
        'accounts' => ['account', 'finance'],
        'hr' => ['hr ', 'hr', 'human resource'],
        'store' => ['store', 'warehouse'],
        'purchasing' => ['purchas', 'procurement'],
        'production' => ['production', 'factory', 'quality', 'confectioner', 'machine', 'packing', 'shift supervisor'],
        'distribution' => ['distribution', 'sales manager', 'area sales', 'dispatch', 'marketing'],
        'sales_ref' => ['sales ref', 'sales executive', 'delivery driver', 'delivery helper', 'sales_ref'],
        'outlet' => ['outlet'],
    ];

    public const AUDIENCE_LABELS = [
        'admin' => 'Administrator', 'management' => 'Management', 'accounts' => 'Accounts', 'hr' => 'HR', 'store' => 'Store',
        'purchasing' => 'Purchasing', 'production' => 'Production', 'distribution' => 'Distribution', 'sales_ref' => 'Sales rep', 'outlet' => 'Outlet',
    ];

    /** Which audiences a user belongs to. Administrators and management see everything. */
    public function audiences(User $user): array
    {
        if (UserAccess::isAdmin($user)) {
            return ['admin'];
        }
        $names = UserAccess::roleNames($user);
        $out = [];
        foreach (self::AUDIENCE_WORDS as $audience => $words) {
            $hit = $names->contains(function ($n) use ($words, $audience) {
                if ($audience === 'hr') {
                    return preg_match('/(^|\s)hr(\s|$)/', $n) === 1 || str_contains($n, 'human resource');
                }
                foreach ($words as $w) {
                    if (str_contains($n, $w)) {
                        return true;
                    }
                }

                return false;
            });
            if ($hit) {
                $out[] = $audience;
            }
        }
        // Cashiers who are not outlet cashiers handle the main account.
        if (!in_array('outlet', $out, true) && $names->contains(fn ($n) => str_contains($n, 'cashier'))) {
            $out[] = 'accounts';
        }

        return array_values(array_unique($out));
    }

    /** All notifications this user should see (before read / dismissed marks). */
    public function for(User $user): array
    {
        $aud = $this->audiences($user);
        $all = in_array('admin', $aud, true) || in_array('management', $aud, true);
        $sees = fn (string ...$audiences) => $all || (bool) array_intersect($audiences, $aud);
        $items = [];
        $add = function (string $key, string $area, string $severity, string $title, string $body, string $link, $at, array $audiences) use (&$items) {
            $items[] = compact('key', 'area', 'severity', 'title', 'body', 'link', 'audiences') + ['at' => $at ? Carbon::parse($at)->toIso8601String() : now()->toIso8601String()];
        };
        $has = fn (string $t) => Schema::hasTable($t);
        $plural = fn (int $n, string $one, string $many) => $n === 1 ? "1 {$one}" : "{$n} {$many}";

        // ------------------------------------------------------------- accounts
        if ($sees('accounts')) {
            $q = fn ($table, $where) => $has($table) ? $where(DB::table($table))->selectRaw('COUNT(*) n, MAX(id) last, MIN(created_at) since, COALESCE(SUM(amount),0) total')->first() : null;
            if (($r = $q('grn_payments', fn ($t) => $t->where('status', 'pending'))) && $r->n) {
                $add("grn_payments:{$r->last}", 'Accounts', 'high', $plural($r->n, 'supplier payment waits', 'supplier payments wait') . ' for approval', 'LKR ' . number_format($r->total, 2) . ' requested from GRNs. Approve or reject them in the main account.', '/dashboard/accounts/main-account', $r->since, ['accounts']);
            }
            if (($r = $q('distribution_payments', fn ($t) => $t->where('status', 'pending')->where('payment_method', 'bank_transfer'))) && $r->n) {
                $add("bank_transfers:{$r->last}", 'Accounts', 'normal', $plural($r->n, 'customer bank transfer', 'customer bank transfers') . ' to accept', 'Check the bank statement, then accept LKR ' . number_format($r->total, 2) . ' into the bank account.', '/dashboard/accounts/main-account', $r->since, ['accounts']);
            }
            if (($r = $q('outlet_cash_drawer_transfers', fn ($t) => $t->where('status', 'pending'))) && $r->n) {
                $add("outlet_takings:{$r->last}", 'Accounts', 'normal', $plural($r->n, 'outlet takings transfer', 'outlet takings transfers') . ' to accept', 'LKR ' . number_format($r->total, 2) . ' handed over by outlets.', '/dashboard/accounts/main-account', $r->since, ['accounts']);
            }
            if (($r = $q('delivery_completion_cash_transfers', fn ($t) => $t->where('status', 'pending'))) && $r->n) {
                $add("route_cash:{$r->last}", 'Accounts', 'normal', $plural($r->n, 'route cash handover', 'route cash handovers') . ' to accept', 'LKR ' . number_format($r->total, 2) . ' collected on completed loads.', '/dashboard/accounts/main-account', $r->since, ['accounts']);
            }
            if ($has('cheque_registry_entries')) {
                $r = DB::table('cheque_registry_entries')->where('direction', 'received')->whereIn('lifecycle_status', ['registered', 'deposited'])
                    ->whereDate('cheque_date', '<=', now()->toDateString())->selectRaw('COUNT(*) n, MAX(id) last, MIN(cheque_date) since, COALESCE(SUM(amount),0) total')->first();
                if ($r->n) {
                    $add("cheques_due:{$r->last}:" . now()->toDateString(), 'Accounts', 'normal', $plural($r->n, 'received cheque is', 'received cheques are') . ' due and not cleared', 'LKR ' . number_format($r->total, 2) . '. Deposit them or mark them cleared.', '/dashboard/accounts/cheque-registry', $r->since, ['accounts']);
                }
            }
            if ($has('gl_journal_lines')) {
                $suspense = (float) DB::table('gl_journal_lines as l')->join('gl_accounts as a', 'a.id', '=', 'l.gl_account_id')->where('a.system_key', 'suspense')->sum(DB::raw('l.credit - l.debit'));
                if (abs($suspense) > 0.004) {
                    $add('suspense:' . round($suspense), 'Accounts', 'normal', 'The general ledger has entries to classify', 'Suspense holds LKR ' . number_format(abs($suspense), 2) . '. Move each entry to the right account with a journal.', '/dashboard/accounts/ledger?tab=trial', null, ['accounts']);
                }
            }
            $vat = VatSettings::get();
            if ($vat['registered']) {
                $due = now()->day <= 20 ? now()->copy()->day(20) : now()->copy()->addMonthNoOverflow()->day(20);
                if (now()->diffInDays($due, false) <= 7) {
                    $add('vat_due:' . $due->toDateString(), 'Accounts', now()->diffInDays($due, false) <= 2 ? 'high' : 'normal', 'VAT payment due ' . $due->format('j M'), 'Prepare the VAT return for ' . $due->copy()->subMonthNoOverflow()->format('F Y') . ' and pay the VAT due.', '/dashboard/reports/accounting/vat-return', null, ['accounts']);
                }
            }
        }

        // ------------------------------------------------------------- HR (and accounts for statutory payments)
        if ($sees('hr')) {
            if ($has('leaves') && ($r = DB::table('leaves')->whereIn('status', ['pending', 'section_head_approved'])->selectRaw('COUNT(*) n, MAX(id) last, MIN(created_at) since')->first()) && $r->n) {
                $add("leaves:{$r->last}", 'HR', 'normal', $plural($r->n, 'leave request waits', 'leave requests wait') . ' for a decision', 'Approve or reject them so attendance and payroll stay right.', '/dashboard/hrm/leaves', $r->since, ['hr']);
            }
            if ($has('payrolls') && ($r = DB::table('payrolls')->where('status', 'pending')->selectRaw('COUNT(*) n, MAX(id) last, MIN(created_at) since, MAX(month_year) month')->first()) && $r->n) {
                $add("payslips:{$r->last}", 'HR', 'normal', $plural($r->n, 'payslip is', 'payslips are') . ' not approved', 'Latest month ' . $r->month . '. Approve them before salaries are paid.', '/dashboard/hrm/payroll', $r->since, ['hr']);
            }
            if ($has('employees')) {
                $missing = DB::table('employees')->whereNull('deleted_at')->whereNull('resigned_at')
                    ->where(fn ($q) => $q->whereNull('epf_member_number')->orWhere('epf_member_number', ''))->count();
                if ($missing) {
                    $add("epf_numbers:{$missing}", 'HR', 'low', $plural($missing, 'employee has', 'employees have') . ' no EPF member number', 'The EPF return needs a member number for every employee.', '/dashboard/hrm/employees', null, ['hr']);
                }
            }
        }
        if ($sees('hr', 'accounts') && $has('payrolls')) {
            $last = now()->copy()->subMonthNoOverflow()->format('Y-m');
            if (DB::table('payrolls')->where('month_year', $last)->exists()) {
                $epfDue = now()->copy()->endOfMonth();
                while ($epfDue->isWeekend()) {
                    $epfDue->subDay();
                }
                $apitDue = now()->copy()->day(15);
                foreach ([['epf', 'EPF and ETF for ' . Carbon::parse("{$last}-01")->format('F'), $epfDue, '/dashboard/reports/hrm/statutory-returns'], ['apit', 'APIT for ' . Carbon::parse("{$last}-01")->format('F'), $apitDue, '/dashboard/reports/hrm/statutory-returns']] as [$k, $what, $due, $link]) {
                    $days = (int) now()->startOfDay()->diffInDays($due->copy()->startOfDay(), false);
                    if ($days >= 0 && $days <= 7) {
                        $add("{$k}_due:{$last}", 'HR', $days <= 2 ? 'high' : 'normal', "{$what} due " . $due->format('j M'), $days === 0 ? 'Due today. Pay it and file the return.' : "Due in {$days} day" . ($days === 1 ? '' : 's') . '. Prepare the return and the payment.', $link, null, ['hr', 'accounts']);
                    }
                }
            }
        }

        // ------------------------------------------------------------- store, purchasing, production
        if ($sees('store') && $has('goods_received_notes') && ($r = DB::table('goods_received_notes')->where('store_status', 'pending')->selectRaw('COUNT(*) n, MAX(id) last, MIN(created_at) since')->first()) && $r->n) {
            $add("grn_store:{$r->last}", 'Store', 'high', $plural($r->n, 'GRN waits', 'GRNs wait') . ' for the store', 'Check the goods and accept them into stock (or send them back).', '/dashboard/stock', $r->since, ['store']);
        }
        if ($sees('purchasing') && $has('goods_received_notes') && ($r = DB::table('goods_received_notes')->where('store_status', 'rejected')->selectRaw('COUNT(*) n, MAX(id) last, MAX(updated_at) since')->first()) && $r->n) {
            $add("grn_rejected:{$r->last}", 'Purchasing', 'normal', $plural($r->n, 'GRN was', 'GRNs were') . ' sent back by the store', 'Correct the quantities or prices and send them again.', '/dashboard/purchasing/grn', $r->since, ['purchasing']);
        }
        if ($sees('store', 'purchasing', 'production') && $has('inventory_items')) {
            $out = DB::table('inventory_items')->where('current_stock', '<=', 0)->selectRaw('COUNT(*) n, MAX(updated_at) since')->first();
            $low = DB::table('inventory_items')->where('minimum_stock', '>', 0)->where('current_stock', '>', 0)->whereColumn('current_stock', '<=', 'minimum_stock')->selectRaw('COUNT(*) n, MAX(updated_at) since')->first();
            $names = DB::table('inventory_items')->where('current_stock', '<=', 0)->orderBy('name')->limit(4)->pluck('name')->implode(', ');
            if ($out->n) {
                $add("stock_out:{$out->n}:" . substr((string) $out->since, 0, 10), 'Stock', 'high', $plural($out->n, 'item is', 'items are') . ' out of stock', $names . ($out->n > 4 ? ' …' : '') . '. Raise a purchase order.', '/dashboard/reports/stock/full', $out->since, ['store', 'purchasing', 'production']);
            }
            if ($low->n) {
                $add("stock_low:{$low->n}:" . substr((string) $low->since, 0, 10), 'Stock', 'normal', $plural($low->n, 'item is', 'items are') . ' at or below minimum stock', 'Reorder before they run out.', '/dashboard/reports/stock/full', $low->since, ['store', 'purchasing', 'production']);
            }
        }
        if ($sees('production') && $has('qc_inspections') && ($r = DB::table('qc_inspections')->where('quality_status', 'hold')->selectRaw('COUNT(*) n, MAX(id) last, MIN(created_at) since')->first()) && $r->n) {
            $add("qc_hold:{$r->last}", 'Production', 'normal', $plural($r->n, 'batch is', 'batches are') . ' on QC hold', 'Decide whether to release or reject them.', '/dashboard/production', $r->since, ['production']);
        }

        // ------------------------------------------------------------- distribution, sales reps, outlets
        if ($sees('distribution', 'outlet') && $has('orders')) {
            $orders = DB::table('orders')->where('status', 'pending');
            $outletId = null;
            if (!$all && in_array('outlet', $aud, true) && !in_array('distribution', $aud, true)) {
                $outletId = DB::table('outlets')->where('user_id', $user->id)->value('id');
                $orders->where('outlet_id', $outletId ?: 0);
            }
            if (($r = $orders->selectRaw('COUNT(*) n, MAX(id) last, MIN(created_at) since')->first()) && $r->n) {
                $add("orders_pending:{$r->last}", 'Orders', 'high', $plural($r->n, 'order waits', 'orders wait') . ' to be accepted', $outletId ? 'Your outlet\'s orders have not been accepted yet.' : 'Accept or reject them so they can be delivered.', '/dashboard/orders', $r->since, ['distribution', 'outlet']);
            }
            if ($outletId) {
                $r = DB::table('orders')->where('outlet_id', $outletId)->where('status', 'rejected')->where('updated_at', '>=', now()->subDays(7))->selectRaw('COUNT(*) n, MAX(id) last, MAX(updated_at) since')->first();
                if ($r->n) {
                    $add("orders_rejected:{$r->last}", 'Orders', 'normal', $plural($r->n, 'of your orders was', 'of your orders were') . ' rejected this week', 'Open the orders to see the reason.', '/dashboard/orders', $r->since, ['outlet']);
                }
            }
        }
        if ($sees('distribution') && $has('distribution_returns') && ($r = DB::table('distribution_returns')->where('status', 'pending')->selectRaw('COUNT(*) n, MAX(id) last, MIN(created_at) since')->first()) && $r->n) {
            $add("returns_pending:{$r->last}", 'Distribution', 'normal', $plural($r->n, 'sales return waits', 'sales returns wait') . ' for approval', 'Approve them so the customers\' bills are corrected.', '/dashboard/distribution/returns', $r->since, ['distribution']);
        }

        // Overdue customer invoices: everyone in distribution / accounts; a sales rep sees only their routes.
        if ($sees('distribution', 'accounts', 'sales_ref') && $has('distribution_invoices')) {
            $overdue = DB::table('distribution_invoices as i')
                ->where(fn ($q) => $q->whereNull('i.status')->orWhereNotIn('i.status', ['paid', 'cancelled']))
                ->where(fn ($q) => $q->whereNull('i.is_dispatch_order')->orWhere('i.is_dispatch_order', false))
                ->whereRaw('i.total - i.paid_amount > 0.004')
                ->whereDate(DB::raw('COALESCE(i.due_date, DATE_ADD(i.invoice_date, INTERVAL 30 DAY))'), '<', now()->toDateString());
            $repOnly = !$all && in_array('sales_ref', $aud, true) && !array_intersect(['distribution', 'accounts'], $aud);
            if ($repOnly) {
                $routes = $this->repRoutes($user);
                $overdue->join('distribution_customers as c', 'c.id', '=', 'i.customer_id')->whereIn('c.route_id', $routes ?: [0]);
            }
            $r = $overdue->selectRaw('COUNT(*) n, COUNT(DISTINCT i.customer_id) customers, COALESCE(SUM(i.total - i.paid_amount),0) owed, MAX(i.id) last')->first();
            if ($r->n) {
                $add("overdue:{$r->last}:" . now()->toDateString(), 'Distribution', 'normal', $plural((int) $r->customers, 'customer has', 'customers have') . ' overdue invoices' . ($repOnly ? ' on your routes' : ''), 'LKR ' . number_format($r->owed, 2) . ' on ' . $plural((int) $r->n, 'invoice', 'invoices') . ' past their due date. Collect on the next visit.', '/dashboard/reports/accounting/aged-receivables', null, ['distribution', 'accounts', 'sales_ref']);
            }
        }
        if ($sees('sales_ref') && $user->employee_id && $has('loads')) {
            $r = DB::table('loads')->where('sales_ref_id', $user->employee_id)->whereIn('status', ['pending', 'in_transit'])->selectRaw('COUNT(*) n, MAX(id) last, MIN(load_date) since')->first();
            if ($r->n) {
                $add("my_loads:{$r->last}", 'Vehicle loading', 'normal', $plural((int) $r->n, 'load is', 'loads are') . ' assigned to you', 'Complete the load when deliveries are done so the cash can be handed over.', '/dashboard/distribution', $r->since, ['sales_ref']);
            }
        }

        // ------------------------------------------------------------- management: exceptions from the audit log
        if ($all && $has('audit_logs')) {
            $r = DB::table('audit_logs')->whereIn('action', ['deleted', 'stock_shortage', 'superadmin_confirm_failed', 'password_reset_refused', 'bank_reconciliation_undone'])
                ->where('created_at', '>=', now()->subDays(7))->selectRaw('COUNT(*) n, MAX(id) last, MAX(created_at) since')->first();
            if ($r->n) {
                $add("exceptions:{$r->last}", 'Management', 'high', $plural((int) $r->n, 'exception', 'exceptions') . ' in the last 7 days', 'Deleted money records, stock shortfalls or failed confirmations. Review them in the exceptions report.', '/dashboard/reports/accounting/exceptions', $r->since, ['admin', 'management']);
            }
        }

        $order = ['high' => 0, 'normal' => 1, 'low' => 2];
        usort($items, fn ($a, $b) => [$order[$a['severity']], $b['at']] <=> [$order[$b['severity']], $a['at']]);

        return $items;
    }

    /** Routes on a sales rep's open loads. */
    private function repRoutes(User $user): array
    {
        if (!$user->employee_id || !Schema::hasTable('loads')) {
            return [];
        }
        $loads = DB::table('loads')->where('sales_ref_id', $user->employee_id)->whereIn('status', ['pending', 'in_transit', 'delivered'])->get(['id', 'route_id']);
        $ids = $loads->pluck('route_id')->filter()->all();
        if (Schema::hasTable('load_routes')) {
            $ids = array_merge($ids, DB::table('load_routes')->whereIn('load_id', $loads->pluck('id'))->pluck('route_id')->all());
        }

        return array_values(array_unique(array_map('intval', $ids)));
    }
}
