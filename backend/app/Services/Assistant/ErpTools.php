<?php

namespace App\Services\Assistant;

use App\Http\Middleware\EnforceAccessPolicy;
use App\Models\User;
use App\Support\UserAccess;
use Carbon\Carbon;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Read-only lookups the assistant can make into the ERP's own data, for the user who asked.
 *
 * Access follows the user's screens: an administrator sees every module; outlet POS logins see none; anyone
 * else loses a module when the administrator has hidden and locked it for them (the same lock the API
 * enforces), and HR records are limited to their own branch. Payroll also needs an HR, management or admin
 * role. Nothing here writes, and the most personal fields (NIC, bank details, passwords) are never returned.
 */
class ErpTools
{
    /** Most rows any one lookup returns; totals are still computed over everything that matched. */
    public const MAX_ROWS = 50;

    /** tool name => module (dashboard widget key) it reads. */
    private const MODULE = [
        'find_employees' => 'hrm',
        'attendance' => 'hrm',
        'leaves' => 'hrm',
        'payroll' => 'hrm',
        'stock_items' => 'stock',
        'suppliers' => 'purchasing',
        'purchase_orders' => 'purchasing',
        'goods_received' => 'purchasing',
        'outlet_sales' => 'outlets',
        'distribution' => 'distribution',
        'production' => 'production',
        'cash_and_bank' => 'accounts',
        'assets_and_liabilities' => 'assets',
    ];

    public function __construct(private readonly User $user) {}

    /** Names of the lookups this user may make. */
    public function allowed(): array
    {
        $policy = app(EnforceAccessPolicy::class);
        if ($policy->isAdmin($this->user)) {
            return array_keys(self::MODULE);
        }
        if (UserAccess::isOutletUser($this->user)) {
            return [];
        }

        $allowed = [];
        foreach (self::MODULE as $tool => $module) {
            if ($policy->moduleLocked($this->user, $module)) {
                continue;
            }
            if ($tool === 'payroll' && !UserAccess::isHr($this->user) && !UserAccess::isManager($this->user)) {
                continue;
            }
            $allowed[] = $tool;
        }

        return $allowed;
    }

    /** Tool definitions for Claude: only the ones this user may use. */
    public function definitions(): array
    {
        $allowed = $this->allowed();

        return array_values(array_filter(self::catalogue(), static fn (array $t) => in_array($t['name'], $allowed, true)));
    }

    /**
     * Run one lookup. Returns JSON text for the tool result, and whether it was an error.
     *
     * @return array{0: string, 1: bool}
     */
    public function run(string $name, array $input): array
    {
        if (!in_array($name, $this->allowed(), true)) {
            return [$this->json(['error' => 'This user does not have access to that data.']), true];
        }

        try {
            $result = match ($name) {
                'find_employees' => $this->findEmployees($input),
                'attendance' => $this->attendance($input),
                'leaves' => $this->leaves($input),
                'payroll' => $this->payroll($input),
                'stock_items' => $this->stockItems($input),
                'suppliers' => $this->suppliers($input),
                'purchase_orders' => $this->purchaseOrders($input),
                'goods_received' => $this->goodsReceived($input),
                'outlet_sales' => $this->outletSales($input),
                'distribution' => $this->distribution($input),
                'production' => $this->production($input),
                'cash_and_bank' => $this->cashAndBank($input),
                'assets_and_liabilities' => $this->assetsAndLiabilities(),
            };
        } catch (\InvalidArgumentException $e) {
            return [$this->json(['error' => $e->getMessage()]), true];
        }

        return [$this->json($result), false];
    }

    // ---------------------------------------------------------------- HRM

    private function findEmployees(array $in): array
    {
        $q = $this->hrQuery('employees as e')
            ->leftJoin('departments as d', 'd.id', '=', 'e.department_id')
            ->leftJoin('designations as g', 'g.id', '=', 'e.designation_id')
            ->leftJoin('companies as b', 'b.id', '=', 'e.branch_id')
            ->leftJoin('employees as r', 'r.id', '=', 'e.reporting_person_id')
            ->whereNull('e.deleted_at');

        $status = $in['status'] ?? 'active';
        if ($status !== 'all') {
            $q->where('e.status', $status);
        }
        $this->search($q, $in['query'] ?? null, ['e.first_name', 'e.last_name', 'e.employee_code', 'e.email', 'e.mobile', DB::raw("CONCAT(e.first_name, ' ', e.last_name)")]);
        $this->search($q, $in['department'] ?? null, ['d.name']);
        $this->search($q, $in['designation'] ?? null, ['g.name']);
        $this->search($q, $in['branch'] ?? null, ['b.name']);

        $total = (clone $q)->count();
        $byDepartment = (clone $q)->selectRaw("COALESCE(d.name, '(none)') as department, COUNT(*) as employees")
            ->groupBy('d.name')->orderByDesc('employees')->limit(30)->get();
        $rows = $q->orderBy('e.first_name')->limit(self::MAX_ROWS)->get([
            'e.employee_code as code',
            DB::raw("TRIM(CONCAT(e.first_name, ' ', COALESCE(e.last_name, ''))) as name"),
            'd.name as department', 'g.name as designation', 'b.name as branch',
            'e.employee_type', 'e.mobile as phone', 'e.email', 'e.join_date', 'e.status', 'e.resigned_at',
            DB::raw("TRIM(CONCAT(COALESCE(r.first_name, ''), ' ', COALESCE(r.last_name, ''))) as reports_to"),
        ]);

        return ['total_matching' => $total, 'by_department' => $byDepartment, 'employees' => $rows, 'shown' => $rows->count()];
    }

    private function attendance(array $in): array
    {
        [$from, $to] = $this->range($in, self::today(), self::today());
        $q = $this->hrQuery('attendance as a')
            ->join('employees as e', 'e.id', '=', 'a.employee_id')
            ->leftJoin('departments as d', 'd.id', '=', 'e.department_id')
            ->whereBetween('a.date', [$from->toDateString(), $to->toDateString()]);
        $this->search($q, $in['employee'] ?? null, ['e.first_name', 'e.last_name', 'e.employee_code', DB::raw("CONCAT(e.first_name, ' ', e.last_name)")]);
        $this->search($q, $in['department'] ?? null, ['d.name']);
        if (!empty($in['status'])) {
            $q->where('a.status', $in['status']);
        }

        $summary = (clone $q)->selectRaw('a.status, COUNT(*) as records')->groupBy('a.status')->pluck('records', 'status');
        $rows = $q->orderByDesc('a.date')->orderBy('e.first_name')->limit(self::MAX_ROWS)->get([
            'a.date', 'e.employee_code as code', DB::raw("TRIM(CONCAT(e.first_name, ' ', COALESCE(e.last_name, ''))) as name"),
            'd.name as department', 'a.status', 'a.in_time', 'a.out_time', 'a.work_hours', 'a.notes',
        ]);

        $result = ['from' => $from->toDateString(), 'to' => $to->toDateString(), 'records_by_status' => $summary, 'records' => $rows, 'shown' => $rows->count()];

        // Active employees with nothing marked in the period: usually what "who is absent?" means.
        if ($from->equalTo($to)) {
            $notMarked = $this->hrQuery('employees as e')->whereNull('e.deleted_at')->where('e.status', 'active')
                ->whereNotExists(fn ($s) => $s->from('attendance as a2')->whereColumn('a2.employee_id', 'e.id')->whereDate('a2.date', $from->toDateString()))
                ->orderBy('e.first_name')->limit(self::MAX_ROWS)
                ->get(['e.employee_code as code', DB::raw("TRIM(CONCAT(e.first_name, ' ', COALESCE(e.last_name, ''))) as name")]);
            $result['active_employees_not_marked'] = $notMarked;
        }

        return $result;
    }

    private function leaves(array $in): array
    {
        $q = $this->hrQuery('leaves as l')
            ->join('employees as e', 'e.id', '=', 'l.employee_id')
            ->leftJoin('leave_types as t', 't.code', '=', 'l.leave_type');
        if (!empty($in['status'])) {
            $q->where('l.status', $in['status']);
        }
        if (!empty($in['date_from']) || !empty($in['date_to'])) {
            [$from, $to] = $this->range($in, Carbon::create(2000), Carbon::create(2100));
            // Leave that overlaps the period at all.
            $q->where('l.start_date', '<=', $to->toDateString())->where('l.end_date', '>=', $from->toDateString());
        }
        $this->search($q, $in['employee'] ?? null, ['e.first_name', 'e.last_name', 'e.employee_code', DB::raw("CONCAT(e.first_name, ' ', e.last_name)")]);

        $summary = (clone $q)->selectRaw('l.status, COUNT(*) as requests, SUM(l.days_requested) as days')->groupBy('l.status')->get();
        $rows = $q->orderByDesc('l.start_date')->limit(self::MAX_ROWS)->get([
            'e.employee_code as code', DB::raw("TRIM(CONCAT(e.first_name, ' ', COALESCE(e.last_name, ''))) as name"),
            DB::raw('COALESCE(t.name, l.leave_type) as leave_type'), 'l.start_date', 'l.end_date', 'l.days_requested',
            'l.reason', 'l.status',
        ]);

        return ['by_status' => $summary, 'leaves' => $rows, 'shown' => $rows->count()];
    }

    private function payroll(array $in): array
    {
        $month = (string) ($in['month'] ?? self::today()->format('Y-m'));
        if (!preg_match('/^\d{4}-\d{2}$/', $month)) {
            throw new \InvalidArgumentException('month must look like 2026-12.');
        }
        $q = $this->hrQuery('payrolls as p')->join('employees as e', 'e.id', '=', 'p.employee_id')->where('p.month_year', $month);
        $this->search($q, $in['employee'] ?? null, ['e.first_name', 'e.last_name', 'e.employee_code', DB::raw("CONCAT(e.first_name, ' ', e.last_name)")]);

        $totals = (clone $q)->selectRaw('COUNT(*) as payslips, SUM(p.gross_salary) as gross, SUM(p.net_salary) as net, '
            . 'SUM(p.epf_employee_amount) as epf_employee, SUM(p.epf_employer_amount) as epf_employer, SUM(p.etf_employer_amount) as etf_employer, '
            . 'SUM(p.apit_tax_amount) as apit, SUM(p.overtime_amount) as overtime')->first();
        $byStatus = (clone $q)->selectRaw('p.status, COUNT(*) as payslips')->groupBy('p.status')->pluck('payslips', 'status');
        $rows = $q->orderBy('e.first_name')->limit(self::MAX_ROWS)->get([
            'e.employee_code as code', DB::raw("TRIM(CONCAT(e.first_name, ' ', COALESCE(e.last_name, ''))) as name"),
            'p.basic_salary', 'p.earned_basic_salary', 'p.working_days', 'p.present_days', 'p.absent_days',
            'p.overtime_hours', 'p.overtime_amount', 'p.commission_amount', 'p.late_deduction_amount',
            'p.epf_employee_amount', 'p.apit_tax_amount', 'p.gross_salary', 'p.net_salary', 'p.status',
        ]);

        return ['month' => $month, 'status_meaning' => ['pending' => 'Waiting for approval', 'processed' => 'Approved', 'paid' => 'Paid'],
            'by_status' => $byStatus, 'totals' => $totals, 'payslips' => $rows, 'shown' => $rows->count()];
    }

    // ---------------------------------------------------------------- Stock & purchasing

    private function stockItems(array $in): array
    {
        $q = DB::table('inventory_items');
        $this->search($q, $in['query'] ?? null, ['name', 'code', 'category', 'supplier_name', 'description']);
        if (!empty($in['type'])) {
            $q->where('type', $in['type']);
        }
        if (!empty($in['low_stock_only'])) {
            $q->whereColumn('current_stock', '<=', 'minimum_stock');
        }

        $total = (clone $q)->count();
        $value = (clone $q)->selectRaw('SUM(current_stock * COALESCE(NULLIF(purchase_price, 0), unit_price, 0)) as v')->value('v');
        $rows = $q->orderBy('name')->limit(self::MAX_ROWS)->get([
            'code', 'name', 'type', 'category', 'unit', 'current_stock', 'minimum_stock', 'purchase_price', 'sell_price',
            'supplier_name', 'location', 'expiry_date', 'status',
        ]);

        return ['total_matching' => $total, 'stock_value_at_cost' => round((float) $value, 2), 'items' => $rows, 'shown' => $rows->count()];
    }

    private function suppliers(array $in): array
    {
        $q = DB::table('suppliers');
        $this->search($q, $in['query'] ?? null, ['name', 'contact_person', 'company', 'phone', 'email']);
        $total = (clone $q)->count();
        $outstanding = (clone $q)->sum('outstanding_balance');
        $rows = $q->orderByDesc('outstanding_balance')->limit(self::MAX_ROWS)
            ->get(['name', 'contact_person', 'phone', 'email', 'vat_registered', 'status', 'outstanding_balance']);

        return ['total_matching' => $total, 'total_outstanding' => round((float) $outstanding, 2), 'suppliers' => $rows, 'shown' => $rows->count()];
    }

    private function purchaseOrders(array $in): array
    {
        [$from, $to] = $this->range($in, self::today()->subDays(90), self::today());
        $q = DB::table('purchase_orders as o')->leftJoin('suppliers as s', 's.id', '=', 'o.supplier_id')
            ->whereBetween('o.order_date', [$from->toDateString(), $to->toDateString()]);
        if (Schema::hasColumn('purchase_orders', 'source')) {
            $q->where('o.source', '!=', 'direct_grn');   // the hidden orders behind "Receive without PO"
        }
        if (!empty($in['status'])) {
            $q->where('o.status', $in['status']);
        }
        $this->search($q, $in['supplier'] ?? null, ['s.name']);

        $byStatus = (clone $q)->selectRaw('o.status, COUNT(*) as orders, SUM(o.total_amount) as amount')->groupBy('o.status')->get();
        $rows = $q->orderByDesc('o.order_date')->limit(self::MAX_ROWS)
            ->get(['o.order_number', 's.name as supplier', 'o.purchase_type', 'o.order_date', 'o.expected_delivery_date', 'o.status', 'o.total_amount']);

        return ['from' => $from->toDateString(), 'to' => $to->toDateString(), 'by_status' => $byStatus, 'orders' => $rows, 'shown' => $rows->count()];
    }

    private function goodsReceived(array $in): array
    {
        [$from, $to] = $this->range($in, self::today()->subDays(90), self::today());
        $q = DB::table('goods_received_notes as g')
            ->leftJoin('purchase_orders as o', 'o.id', '=', 'g.purchase_order_id')
            ->leftJoin('suppliers as s', 's.id', '=', 'o.supplier_id')
            ->whereBetween('g.received_date', [$from->toDateString(), $to->toDateString()]);
        if (!empty($in['payment_status'])) {
            $q->where('g.payment_status', $in['payment_status']);
        }
        $this->search($q, $in['supplier'] ?? null, ['s.name']);

        $byPayment = (clone $q)->selectRaw('g.payment_status, COUNT(*) as grns, SUM(g.net_amount) as net_amount, SUM(g.paid_amount) as paid')
            ->groupBy('g.payment_status')->get();
        $rows = $q->orderByDesc('g.received_date')->limit(self::MAX_ROWS)->get([
            'g.grn_number', 's.name as supplier', 'o.order_number', 'g.received_date', 'g.status', 'g.store_status',
            'g.net_amount', 'g.paid_amount', 'g.payment_status',
            DB::raw("CASE WHEN o.source = 'direct_grn' THEN 1 ELSE 0 END as received_without_po"),
        ]);

        return ['from' => $from->toDateString(), 'to' => $to->toDateString(), 'by_payment_status' => $byPayment, 'grns' => $rows, 'shown' => $rows->count()];
    }

    // ---------------------------------------------------------------- Sales & operations

    private function outletSales(array $in): array
    {
        [$from, $to] = $this->range($in, self::today(), self::today());
        $q = DB::table('outlet_sales as s')->join('outlets as o', 'o.id', '=', 's.outlet_id')
            ->whereBetween('s.sale_date', $this->storedRange($from, $to));
        $this->search($q, $in['outlet'] ?? null, ['o.name', 'o.code']);

        $byOutlet = (clone $q)->selectRaw('o.name as outlet, COUNT(*) as sales, SUM(s.total_amount) as total, SUM(s.discount_amount) as discount, SUM(s.paid_amount) as paid, SUM(s.balance_amount) as balance')
            ->groupBy('o.name')->orderByDesc('total')->get();
        $byPayment = (clone $q)->selectRaw('s.payment_type, COUNT(*) as sales, SUM(s.total_amount) as total')->groupBy('s.payment_type')->get();
        $topItems = DB::table('outlet_sale_items as i')->joinSub((clone $q)->select('s.id'), 'f', 'f.id', '=', 'i.outlet_sale_id')
            ->selectRaw('i.item_name, SUM(i.quantity) as quantity, SUM(i.line_total) as amount')
            ->groupBy('i.item_name')->orderByDesc('amount')->limit(10)->get();

        return ['from' => $from->toDateString(), 'to' => $to->toDateString(), 'by_outlet' => $byOutlet, 'by_payment_type' => $byPayment, 'top_items' => $topItems];
    }

    private function distribution(array $in): array
    {
        $kind = $in['kind'] ?? 'customers';
        if ($kind === 'customers') {
            $q = DB::table('distribution_customers as c')->leftJoin('routes as r', 'r.id', '=', 'c.route_id');
            $this->search($q, $in['query'] ?? null, ['c.shop_name', 'c.customer_code', 'c.owner_name', 'c.phone', 'r.name']);
            if (!empty($in['unpaid_only'])) {
                $q->where('c.outstanding', '>', 0);
            }
            $total = (clone $q)->count();
            $outstanding = (clone $q)->sum('c.outstanding');
            $rows = $q->orderByDesc('c.outstanding')->limit(self::MAX_ROWS)
                ->get(['c.customer_code', 'c.shop_name', 'c.owner_name', 'c.phone', 'r.name as route', 'c.outstanding', 'c.status']);

            return ['total_matching' => $total, 'total_outstanding' => round((float) $outstanding, 2), 'customers' => $rows, 'shown' => $rows->count()];
        }

        [$from, $to] = $this->range($in, self::today()->subDays(90), self::today());
        $q = DB::table('distribution_invoices as i')->leftJoin('distribution_customers as c', 'c.id', '=', 'i.customer_id')
            ->whereBetween('i.invoice_date', [$from->toDateString(), $to->toDateString()]);
        $this->search($q, $in['query'] ?? null, ['c.shop_name', 'c.customer_code', 'i.invoice_number']);
        if (!empty($in['unpaid_only'])) {
            $q->whereColumn('i.paid_amount', '<', 'i.total');
        }
        $byStatus = (clone $q)->selectRaw('i.status, COUNT(*) as invoices, SUM(i.total) as total, SUM(i.paid_amount) as paid')->groupBy('i.status')->get();
        $rows = $q->orderByDesc('i.invoice_date')->limit(self::MAX_ROWS)->get([
            'i.invoice_number', 'c.shop_name as customer', 'i.invoice_date', 'i.due_date', 'i.total', 'i.paid_amount',
            DB::raw('i.total - i.paid_amount as balance'), 'i.payment_type', 'i.status',
        ]);

        return ['from' => $from->toDateString(), 'to' => $to->toDateString(), 'by_status' => $byStatus, 'invoices' => $rows, 'shown' => $rows->count()];
    }

    private function production(array $in): array
    {
        [$from, $to] = $this->range($in, self::today()->subDays(30), self::today()->addDays(30));
        $plans = DB::table('production_plans as p')->leftJoin('products as pr', 'pr.id', '=', 'p.product_id')
            ->whereBetween('p.plan_date', [$from->toDateString(), $to->toDateString()]);
        $orders = DB::table('production_orders as o')->leftJoin('products as pr', 'pr.id', '=', 'o.product_id')
            ->whereBetween('o.created_at', $this->storedRange($from, $to));
        if (!empty($in['status'])) {
            $plans->where('p.status', $in['status']);
            $orders->where('o.status', $in['status']);
        }

        return [
            'from' => $from->toDateString(), 'to' => $to->toDateString(),
            'plans' => $plans->orderByDesc('p.plan_date')->limit(self::MAX_ROWS)
                ->get(['p.order_number', 'pr.name as product', 'p.plan_date', 'p.shift', 'p.target_quantity', 'p.priority', 'p.status']),
            'orders_by_status' => (clone $orders)->selectRaw('o.status, COUNT(*) as orders, SUM(o.produced_quantity) as produced, SUM(o.wastage_quantity) as wastage')->groupBy('o.status')->get(),
            'orders' => $orders->orderByDesc('o.created_at')->limit(self::MAX_ROWS)->get([
                'o.batch_no', 'pr.name as product', 'o.production_quantity', 'o.produced_quantity', 'o.wastage_quantity',
                'o.status', 'o.started_at', 'o.completed_at',
            ]),
        ];
    }

    // ---------------------------------------------------------------- Accounts & assets

    private function cashAndBank(array $in): array
    {
        [$from, $to] = $this->range($in, self::today()->startOfMonth(), self::today());
        $flows = static fn (string $table) => DB::table($table)->whereBetween('date', [$from->toDateString(), $to->toDateString()])
            ->selectRaw('type, COUNT(*) as entries, SUM(amount) as amount')->groupBy('type')->get();

        return [
            'from' => $from->toDateString(), 'to' => $to->toDateString(),
            'company_balances' => DB::table('companies')->get(['name', 'currency', 'current_cash_balance', 'current_bank_balance', 'current_cheque_balance']),
            // Account numbers are left out on purpose.
            'bank_accounts' => DB::table('company_bank_accounts')->get(['bank_name', 'branch', 'current_balance']),
            'main_cash_by_type' => $flows('main_cash_transactions'),
            'petty_cash_by_type' => $flows('petty_cash_transactions'),
            'cheques_by_status' => DB::table('cheque_registry_entries')->selectRaw('direction, lifecycle_status, COUNT(*) as cheques, SUM(amount) as amount')
                ->groupBy('direction', 'lifecycle_status')->get(),
        ];
    }

    private function assetsAndLiabilities(): array
    {
        return [
            'assets_by_category' => DB::table('assets')->selectRaw('category, status, COUNT(*) as assets, SUM(purchase_cost) as cost, SUM(book_value) as book_value')
                ->groupBy('category', 'status')->get(),
            'liabilities' => DB::table('liabilities')->where('status', '!=', 'settled')->orderBy('maturity_date')->limit(self::MAX_ROWS)
                ->get(['liability_code', 'name', 'category', 'creditor', 'original_amount', 'interest_rate', 'instalment_amount', 'outstanding_balance', 'maturity_date', 'status']),
        ];
    }

    // ---------------------------------------------------------------- helpers

    public static function timezone(): string
    {
        return (string) config('services.anthropic.timezone', 'Asia/Colombo');
    }

    /** Today in the business's local time. */
    public static function today(): Carbon
    {
        return Carbon::today(self::timezone());
    }

    /** Local days as the app stores timestamps (UTC), for datetime columns such as sale time. */
    private function storedRange(Carbon $from, Carbon $to): array
    {
        $appTz = (string) config('app.timezone', 'UTC');

        return [
            $from->copy()->startOfDay()->setTimezone($appTz)->toDateTimeString(),
            $to->copy()->endOfDay()->setTimezone($appTz)->toDateTimeString(),
        ];
    }

    /** HR tables, limited to the user's own branch unless they are an administrator. */
    private function hrQuery(string $table): \Illuminate\Database\Query\Builder
    {
        $q = DB::table($table);
        $alias = str_contains($table, ' as ') ? trim(substr($table, strrpos($table, ' ') + 1)) : $table;
        $branch = (int) ($this->user->branch_id ?: $this->user->employee?->branch_id ?: 0);
        if ($branch > 0 && !app(EnforceAccessPolicy::class)->isAdmin($this->user)) {
            $q->where($alias . '.branch_id', $branch);
        }

        return $q;
    }

    /** Every word must appear in at least one of the columns. */
    private function search(\Illuminate\Database\Query\Builder|Builder $q, mixed $text, array $columns): void
    {
        $words = preg_split('/\s+/', trim((string) $text), -1, PREG_SPLIT_NO_EMPTY) ?: [];
        foreach (array_slice($words, 0, 6) as $word) {
            $like = '%' . addcslashes($word, '%_\\') . '%';
            $q->where(function ($w) use ($columns, $like) {
                foreach ($columns as $col) {
                    $w->orWhere($col, 'like', $like);
                }
            });
        }
    }

    /** @return array{0: Carbon, 1: Carbon} */
    private function range(array $in, Carbon $defaultFrom, Carbon $defaultTo): array
    {
        try {
            $from = !empty($in['date_from']) ? Carbon::parse((string) $in['date_from'], self::timezone())->startOfDay() : $defaultFrom->copy()->startOfDay();
            $to = !empty($in['date_to']) ? Carbon::parse((string) $in['date_to'], self::timezone())->startOfDay() : (!empty($in['date_from']) ? $from->copy() : $defaultTo->copy()->startOfDay());
        } catch (\Throwable) {
            throw new \InvalidArgumentException('Dates must look like 2026-12-08.');
        }
        if ($to->lessThan($from)) {
            throw new \InvalidArgumentException('date_to must be on or after date_from.');
        }
        if ($from->diffInDays($to) > 400) {
            throw new \InvalidArgumentException('Ask for at most about a year at a time.');
        }

        return [$from, $to];
    }

    private function json(mixed $data): string
    {
        return json_encode($data, JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION | JSON_PARTIAL_OUTPUT_ON_ERROR) ?: '{}';
    }

    private static function catalogue(): array
    {
        $date = ['type' => 'string', 'description' => 'YYYY-MM-DD'];
        $tool = static fn (string $name, string $description, array $props = []) => [
            'name' => $name,
            'description' => $description,
            'inputSchema' => ['type' => 'object', 'properties' => (object) $props, 'additionalProperties' => false],
        ];

        return [
            $tool('find_employees', 'Find employees: code, name, department, designation, branch, type, phone, email, join date, status and who they report to, plus a count per department. No salary or NIC.', [
                'query' => ['type' => 'string', 'description' => 'Name, employee code, email or phone words.'],
                'department' => ['type' => 'string'], 'designation' => ['type' => 'string'], 'branch' => ['type' => 'string'],
                'status' => ['type' => 'string', 'enum' => ['active', 'resigned', 'inactive', 'all'], 'description' => 'Default active.'],
            ]),
            $tool('attendance', 'Attendance records (present, late, half_day, absent, with in/out times and hours) for a day or period. For a single day it also lists active employees with no attendance marked. Defaults to today.', [
                'date_from' => $date, 'date_to' => $date,
                'employee' => ['type' => 'string', 'description' => 'Name or employee code.'], 'department' => ['type' => 'string'],
                'status' => ['type' => 'string', 'enum' => ['present', 'late', 'half_day', 'absent']],
            ]),
            $tool('leaves', 'Leave requests with type, dates, days and status (pending, section_head_approved, approved, rejected). A date range returns leave overlapping it.', [
                'status' => ['type' => 'string', 'enum' => ['pending', 'section_head_approved', 'approved', 'rejected']],
                'date_from' => $date, 'date_to' => $date, 'employee' => ['type' => 'string'],
            ]),
            $tool('payroll', 'Payslips for a month: earned basic, days, overtime, commission, late deduction, EPF, APIT, gross, net and status, with totals.', [
                'month' => ['type' => 'string', 'description' => 'YYYY-MM. Default this month.'], 'employee' => ['type' => 'string'],
            ]),
            $tool('stock_items', 'Stock items with current stock, minimum stock, unit, prices, supplier, location and expiry, plus total stock value at cost.', [
                'query' => ['type' => 'string', 'description' => 'Name, code, category or supplier words.'],
                'type' => ['type' => 'string', 'enum' => ['raw_material', 'finished_good', 'office_asset']],
                'low_stock_only' => ['type' => 'boolean', 'description' => 'Only items at or below their minimum stock.'],
            ]),
            $tool('suppliers', 'Suppliers with contact details, VAT status and outstanding balance (what we owe), largest first.', [
                'query' => ['type' => 'string'],
            ]),
            $tool('purchase_orders', 'Purchase orders with supplier, dates, status and amount, with totals by status. Defaults to the last 90 days.', [
                'date_from' => $date, 'date_to' => $date, 'status' => ['type' => 'string'], 'supplier' => ['type' => 'string'],
            ]),
            $tool('goods_received', 'Goods received notes (GRNs) with supplier, amounts, paid amount and payment status (unpaid, partial, paid), including ones received without a PO. Defaults to the last 90 days.', [
                'date_from' => $date, 'date_to' => $date, 'payment_status' => ['type' => 'string'], 'supplier' => ['type' => 'string'],
            ]),
            $tool('outlet_sales', 'Outlet / POS sales totals per outlet and per payment type, and the top 10 items, for a day or period. Defaults to today.', [
                'date_from' => $date, 'date_to' => $date, 'outlet' => ['type' => 'string', 'description' => 'Outlet name or code.'],
            ]),
            $tool('distribution', 'Distribution: customers (shops) with route and outstanding balance, or invoices with totals, paid and balance. Invoices default to the last 90 days.', [
                'kind' => ['type' => 'string', 'enum' => ['customers', 'invoices'], 'description' => 'Default customers.'],
                'query' => ['type' => 'string'], 'unpaid_only' => ['type' => 'boolean'], 'date_from' => $date, 'date_to' => $date,
            ]),
            $tool('production', 'Production plans and production orders (batches) with product, quantities, wastage and status. Defaults to 30 days either side of today.', [
                'date_from' => $date, 'date_to' => $date, 'status' => ['type' => 'string'],
            ]),
            $tool('cash_and_bank', 'Company cash, bank and cheque balances, bank account balances, main and petty cash movements by type for a period (default this month), and cheques by status.', [
                'date_from' => $date, 'date_to' => $date,
            ]),
            $tool('assets_and_liabilities', 'Fixed assets by category (cost, book value) and open liabilities / loans with outstanding balance and maturity.'),
        ];
    }
}
