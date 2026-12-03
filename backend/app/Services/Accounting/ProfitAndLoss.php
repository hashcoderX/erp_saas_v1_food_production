<?php

namespace App\Services\Accounting;

use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Profit & Loss statement on an accrual basis, built from the operating records (the system has no
 * general ledger yet).
 *
 *   Sales (route invoices + outlet sales, before discounts)
 * − Discounts and sales returns                       = Net sales
 * − Cost of goods sold (quantity sold × cost price)   = Gross profit
 * − Operating expenses (salaries, route expenses, petty cash, other payments, free issues, depreciation)
 *                                                     = Operating profit
 * − Finance costs (loan interest and penalties)       = Net profit
 *
 * What it deliberately leaves out, because they are not income or expenses:
 *  - payments to suppliers (they settle what is owed; the cost appears as cost of goods sold),
 *  - advance payments and deposits (assets or liabilities),
 *  - transfers between cash, bank and petty cash, and cash collected from customers (already counted as sales),
 *  - delivery orders that are only proforma, cancelled invoices and rejected returns.
 */
class ProfitAndLoss
{
    private array $costCache = [];
    private array $notes = [];
    private int $linesWithoutCost = 0;
    private array $itemsWithoutCost = [];

    public function build(string $from, string $to): array
    {
        $from = Carbon::parse($from)->startOfDay();
        $to = Carbon::parse($to)->endOfDay();

        // ---------------- Sales ----------------
        $invoiceSales = $this->invoiceSales($from, $to);
        $outletSales = $this->outletSales($from, $to);
        $returns = $this->salesReturns($from, $to);

        $grossSales = $invoiceSales['gross'] + $outletSales['gross'];
        $discounts = $invoiceSales['discount'] + $outletSales['discount'];
        $netSales = round($grossSales - $discounts - $returns['amount'], 2);

        // ---------------- Cost of goods sold ----------------
        $cogsInvoice = $invoiceSales['cost'];
        $cogsOutlet = $outletSales['cost'];
        $cogsExchange = $returns['exchange_cost'];
        $cogs = round($cogsInvoice + $cogsOutlet + $cogsExchange, 2);
        $grossProfit = round($netSales - $cogs, 2);

        // ---------------- Operating expenses ----------------
        $salaries = $this->salaries($from, $to);
        $route = $this->routeExpenses($from, $to);
        $petty = $this->cashOut('petty_cash_transactions', $from, $to);
        $otherMain = $this->otherMainAccountPayments($from, $to);
        $freeIssues = round($outletSales['free_issue_cost'], 2);
        $depreciation = $this->depreciation($from, $to);
        $bankCharges = $this->bankLedger('bank_charge', $from, $to);

        $expenseLines = array_values(array_filter([
            ['key' => 'salaries', 'label' => 'Salaries and wages (incl. employer EPF 12% and ETF 3%)', 'amount' => $salaries['amount'], 'detail' => $salaries['detail']],
            ['key' => 'route', 'label' => 'Route and delivery expenses', 'amount' => $route['amount'], 'detail' => $route['detail']],
            ['key' => 'petty', 'label' => 'Petty cash expenses', 'amount' => $petty, 'detail' => null],
            ['key' => 'free_issues', 'label' => 'Free issues and samples (at cost)', 'amount' => $freeIssues, 'detail' => null],
            ['key' => 'depreciation', 'label' => 'Depreciation of fixed assets', 'amount' => $depreciation, 'detail' => null],
            ['key' => 'bank_charges', 'label' => 'Bank charges', 'amount' => $bankCharges, 'detail' => null],
            ['key' => 'other_main', 'label' => 'Other payments from the main account', 'amount' => $otherMain['amount'], 'detail' => $otherMain['detail'], 'review' => true],
        ], fn ($l) => abs($l['amount']) > 0.004));
        $operatingExpenses = round(array_sum(array_column($expenseLines, 'amount')), 2);
        $operatingProfit = round($grossProfit - $operatingExpenses, 2);

        // ---------------- Finance costs ----------------
        $finance = $this->financeCosts($from, $to);
        // Bank interest received (entered during bank reconciliation) is other income.
        $otherIncome = $this->bankLedger('bank_interest', $from, $to);
        $netProfit = round($operatingProfit + $otherIncome - $finance, 2);

        if ($this->linesWithoutCost > 0) {
            $this->notes[] = [
                'tone' => 'warning',
                'text' => "{$this->linesWithoutCost} sold line(s) have no cost price, so cost of goods sold is understated and gross profit is overstated. Set a purchase price for: " . implode(', ', array_slice(array_keys($this->itemsWithoutCost), 0, 8)) . (count($this->itemsWithoutCost) > 8 ? ' …' : '') . '.',
            ];
        }
        if ($otherMain['amount'] > 0) {
            $this->notes[] = [
                'tone' => 'info',
                'text' => 'Other payments from the main account are entries that are not supplier payments, advances or transfers. Check them; anything that bought an asset or repaid a loan should not be an expense.',
            ];
        }

        $pct = fn (float $v) => $netSales != 0.0 ? round($v / $netSales * 100, 1) : null;

        return [
            'period' => ['from' => $from->toDateString(), 'to' => $to->toDateString()],
            'basis' => 'accrual',
            'sales' => [
                'lines' => [
                    ['key' => 'invoice_sales', 'label' => 'Route and distribution sales (invoices)', 'amount' => round($invoiceSales['gross'], 2), 'count' => $invoiceSales['count']],
                    ['key' => 'outlet_sales', 'label' => 'Outlet sales', 'amount' => round($outletSales['gross'], 2), 'count' => $outletSales['count']],
                ],
                'gross_sales' => round($grossSales, 2),
                'discounts' => round($discounts, 2),
                'returns' => round($returns['amount'], 2),
                'returns_count' => $returns['count'],
                'net_sales' => $netSales,
            ],
            'cost_of_sales' => [
                'lines' => array_values(array_filter([
                    ['key' => 'cogs_invoice', 'label' => 'Cost of route and distribution sales', 'amount' => round($cogsInvoice, 2)],
                    ['key' => 'cogs_outlet', 'label' => 'Cost of outlet sales', 'amount' => round($cogsOutlet, 2)],
                    ['key' => 'cogs_exchange', 'label' => 'Cost of goods given in exchange for returns', 'amount' => round($cogsExchange, 2)],
                ], fn ($l) => abs($l['amount']) > 0.004)),
                'total' => $cogs,
            ],
            'gross_profit' => $grossProfit,
            'gross_margin_pct' => $pct($grossProfit),
            'expenses' => ['lines' => $expenseLines, 'total' => $operatingExpenses],
            'operating_profit' => $operatingProfit,
            'other_income' => $otherIncome,
            'finance_costs' => $finance,
            'net_profit' => $netProfit,
            'net_margin_pct' => $pct($netProfit),
            'excluded' => $this->excludedSummary($from, $to),
            'notes' => $this->notes,
        ];
    }

    // ------------------------------------------------------------------ sales

    private function invoiceSales(Carbon $from, Carbon $to): array
    {
        $out = ['gross' => 0.0, 'discount' => 0.0, 'cost' => 0.0, 'count' => 0];
        if (!Schema::hasTable('distribution_invoices')) {
            return $out;
        }

        $invoices = DB::table('distribution_invoices')
            ->whereBetween('invoice_date', [$from->toDateString(), $to->toDateString()])
            ->where(fn ($q) => $q->whereNull('status')->orWhere('status', '!=', 'cancelled'))
            ->when(Schema::hasColumn('distribution_invoices', 'is_dispatch_order'), fn ($q) => $q->where(fn ($w) => $w->whereNull('is_dispatch_order')->orWhere('is_dispatch_order', false)))
            ->get(['id', 'load_id', 'subtotal', 'discount', 'total']);

        $out['count'] = $invoices->count();
        $out['gross'] = (float) $invoices->sum('subtotal');
        $out['discount'] = (float) $invoices->sum('discount');
        // subtotal already includes line discounts as gross; total = subtotal − discount.

        $ids = $invoices->pluck('id')->all();
        if ($ids) {
            $loadByInvoice = $invoices->pluck('load_id', 'id');
            foreach (DB::table('distribution_invoice_items')->whereIn('distribution_invoice_id', $ids)->get(['distribution_invoice_id', 'inventory_item_id', 'item_code', 'item_name', 'quantity', 'load_id']) as $line) {
                $out['cost'] += (float) $line->quantity * $this->unitCost(
                    $line->inventory_item_id ? (int) $line->inventory_item_id : null,
                    (string) $line->item_code,
                    (string) $line->item_name,
                    (int) ($line->load_id ?: $loadByInvoice[$line->distribution_invoice_id] ?? 0)
                );
            }
        }

        return $out;
    }

    private function outletSales(Carbon $from, Carbon $to): array
    {
        $out = ['gross' => 0.0, 'discount' => 0.0, 'cost' => 0.0, 'free_issue_cost' => 0.0, 'count' => 0];
        if (!Schema::hasTable('outlet_sales')) {
            return $out;
        }

        // A POS sale ("exact_invoice") is income when it is made. Orders are income only once they are
        // invoiced or delivered, which happens through route invoices, so they are not counted here.
        $sales = DB::table('outlet_sales')
            ->whereBetween('sale_date', [$from->copy()->startOfDay(), $to])
            ->when(Schema::hasColumn('outlet_sales', 'status'), fn ($q) => $q->where(fn ($w) => $w->whereNull('status')->orWhere('status', 'exact_invoice')))
            ->get(['id', 'total_amount', 'discount_amount']);

        $out['count'] = $sales->count();
        $ids = $sales->pluck('id')->all();
        $out['discount'] = (float) $sales->sum('discount_amount');

        if ($ids) {
            foreach (DB::table('outlet_sale_items')->whereIn('outlet_sale_id', $ids)->get(['inventory_item_id', 'item_code', 'item_name', 'issue_type', 'discount_amount', 'quantity', 'unit_price', 'line_total']) as $line) {
                $cost = (float) $line->quantity * $this->unitCost($line->inventory_item_id ? (int) $line->inventory_item_id : null, (string) $line->item_code, (string) $line->item_name, 0);
                if (in_array($line->issue_type, ['free', 'sample'], true)) {
                    $out['free_issue_cost'] += $cost;   // a marketing expense, not a sale
                    continue;
                }
                // Gross = price before the line discount; the line discount counts as a discount.
                $out['gross'] += (float) $line->line_total + (float) $line->quantity * (float) $line->discount_amount;
                $out['discount'] += (float) $line->quantity * (float) $line->discount_amount;
                $out['cost'] += $cost;
            }
        }

        return $out;
    }

    private function salesReturns(Carbon $from, Carbon $to): array
    {
        $out = ['amount' => 0.0, 'exchange_cost' => 0.0, 'count' => 0];
        if (!Schema::hasTable('distribution_returns')) {
            return $out;
        }

        $rows = DB::table('distribution_returns')
            ->whereBetween('return_date', [$from->toDateString(), $to->toDateString()])
            ->where(fn ($q) => $q->whereNull('status')->orWhere('status', 'approved'))
            ->get(['settlement_type', 'total_amount', 'exchange_inventory_item_id', 'exchange_quantity']);

        foreach ($rows as $r) {
            $out['count']++;
            if ($r->settlement_type === 'item_exchange') {
                // Goods swapped for goods: sales don't change, but the goods given out are a cost.
                if ($r->exchange_inventory_item_id && (float) $r->exchange_quantity > 0) {
                    $out['exchange_cost'] += (float) $r->exchange_quantity * $this->unitCost((int) $r->exchange_inventory_item_id, '', '', 0);
                }
                continue;
            }
            $out['amount'] += (float) $r->total_amount;
        }

        $pending = DB::table('distribution_returns')->whereBetween('return_date', [$from->toDateString(), $to->toDateString()])->where('status', 'pending')->count();
        if ($pending > 0) {
            $this->notes[] = ['tone' => 'info', 'text' => "{$pending} sales return(s) in this period are still pending approval and are not deducted yet."];
        }

        return $out;
    }

    // ------------------------------------------------------------------ costs

    /**
     * Cost of one unit: the item's purchase price; else its unit price when that is clearly a cost
     * (lower than the selling price); else the load's "out" price for that item. Missing costs are reported.
     */
    private function unitCost(?int $itemId, string $code, string $name, int $loadId): float
    {
        $key = $itemId ? "i{$itemId}" : "c{$code}|l{$loadId}";
        if (array_key_exists($key, $this->costCache)) {
            $cost = $this->costCache[$key];
        } else {
            $cost = 0.0;
            $item = $itemId
                ? DB::table('inventory_items')->where('id', $itemId)->first(['id', 'code', 'name'])
                : ($code !== '' ? DB::table('inventory_items')->where('code', $code)->first(['id', 'code', 'name']) : null);
            if ($item) {
                // Same costing as the production cost and product margin reports: production cost for
                // packed goods, weighted average GRN price for bought-in items.
                $cost = (float) app(ProductCosting::class)->saleUnitCost((int) $item->id)['cost'];
                $code = $code ?: (string) $item->code;
                $name = $name ?: (string) $item->name;
            }
            if ($cost <= 0 && $code !== '' && Schema::hasTable('load_items')) {
                $cost = (float) DB::table('load_items')->where('product_code', $code)
                    ->when($loadId > 0, fn ($q) => $q->where('load_id', $loadId))
                    ->orderByDesc('id')->value('out_price');
            }
            $this->costCache[$key] = $cost;
        }

        if ($cost <= 0) {
            $this->linesWithoutCost++;
            $this->itemsWithoutCost[$name ?: ($code ?: "item {$itemId}")] = true;
        }

        return $cost;
    }

    private function salaries(Carbon $from, Carbon $to): array
    {
        if (!Schema::hasTable('payrolls')) {
            return ['amount' => 0.0, 'detail' => null];
        }
        // Payroll is monthly: a month counts when it falls inside the period.
        $months = [];
        for ($m = $from->copy()->startOfMonth(); $m->lte($to); $m->addMonth()) {
            $months[] = $m->format('Y-m');
        }
        $rows = DB::table('payrolls')->whereIn('month_year', $months)->get(['gross_salary', 'net_salary', 'epf_employee_amount', 'apit_tax_amount', 'epf_employer_amount', 'etf_employer_amount', 'status']);

        $gross = 0.0;
        $employer = 0.0;
        foreach ($rows as $r) {
            // Gross pay is what the payroll calculation works out. Only for old hand-made payslips with
            // no gross figure is it rebuilt from net pay plus the employee's EPF and tax. A gross of 0
            // (no attendance) stays 0: the "deductions" field holds unearned pay, not a cost.
            $g = (float) $r->gross_salary > 0
                ? (float) $r->gross_salary
                : ((float) $r->net_salary > 0 ? (float) $r->net_salary + (float) $r->epf_employee_amount + (float) $r->apit_tax_amount : 0.0);
            $gross += $g;
            $employer += (float) $r->epf_employer_amount + (float) $r->etf_employer_amount;
        }
        if ($from->day !== 1 || !$to->copy()->endOfMonth()->isSameDay($to)) {
            $this->notes[] = ['tone' => 'info', 'text' => 'Salaries are monthly, so the whole month is counted for every month the period touches (' . implode(', ', $months) . ').'];
        }
        $unapproved = $rows->where('status', 'pending')->count();
        if ($unapproved > 0) {
            $this->notes[] = ['tone' => 'info', 'text' => "{$unapproved} payslip(s) in this period are not approved yet; they are included at their calculated amount."];
        }

        return [
            'amount' => round($gross + $employer, 2),
            'detail' => 'Gross pay ' . number_format($gross, 2) . ' + employer EPF/ETF ' . number_format($employer, 2) . ' · ' . $rows->count() . ' payslip(s)',
        ];
    }

    private function routeExpenses(Carbon $from, Carbon $to): array
    {
        $amount = 0.0;
        $linkedCashIds = [];
        $byType = [];
        if (Schema::hasTable('load_expenses')) {
            $rows = DB::table('load_expenses')->whereBetween('expense_date', [$from->toDateString(), $to->toDateString()])->get(['expense_type', 'amount', 'delivery_cash_transaction_id']);
            foreach ($rows as $r) {
                $amount += (float) $r->amount;
                $type = ucfirst(str_replace('_', ' ', (string) ($r->expense_type ?: 'other')));
                $byType[$type] = ($byType[$type] ?? 0) + (float) $r->amount;
                if ($r->delivery_cash_transaction_id) {
                    $linkedCashIds[] = (int) $r->delivery_cash_transaction_id;
                }
            }
        }
        // Delivery-cash payments not already recorded as a load expense.
        if (Schema::hasTable('delivery_cash_transactions')) {
            $extra = (float) DB::table('delivery_cash_transactions')
                ->where('type', 'out')
                ->whereBetween('date', [$from->toDateString(), $to->toDateString()])
                ->when($linkedCashIds, fn ($q) => $q->whereNotIn('id', $linkedCashIds))
                ->sum('amount');
            if ($extra > 0) {
                $byType['Other delivery cash payments'] = $extra;
                $amount += $extra;
            }
        }
        arsort($byType);

        return [
            'amount' => round($amount, 2),
            'detail' => $byType ? implode(' · ', array_map(fn ($k, $v) => $k . ' ' . number_format($v, 2), array_keys($byType), $byType)) : null,
        ];
    }

    private function cashOut(string $table, Carbon $from, Carbon $to): float
    {
        if (!Schema::hasTable($table)) {
            return 0.0;
        }

        return round((float) DB::table($table)->where('type', 'out')->whereBetween('date', [$from->toDateString(), $to->toDateString()])->sum('amount'), 2);
    }

    /** Main-account payments that are real expenses: not supplier payments, advances or transfers. */
    private function otherMainAccountPayments(Carbon $from, Carbon $to): array
    {
        if (!Schema::hasTable('main_cash_transactions')) {
            return ['amount' => 0.0, 'detail' => null];
        }
        $excludedIds = [];
        foreach (['grn_payments', 'advance_payments'] as $t) {
            if (Schema::hasTable($t) && Schema::hasColumn($t, 'main_cash_transaction_id')) {
                $excludedIds = array_merge($excludedIds, DB::table($t)->whereNotNull('main_cash_transaction_id')->pluck('main_cash_transaction_id')->all());
            }
        }
        $rows = DB::table('main_cash_transactions')
            ->where('type', 'out')
            ->whereBetween('date', [$from->toDateString(), $to->toDateString()])
            ->when($excludedIds, fn ($q) => $q->whereNotIn('id', $excludedIds))
            ->get(['amount', 'note', 'reference']);

        $notExpense = '/(grn\s*payment|supplier|advance|transfer|deposit|withdraw|petty\s*cash|top[\s-]?up|bank\s*to|to\s*bank|cash\s*to|contra|cheque\s*deposit|loan\s*repay)/i';
        $amount = 0.0;
        $count = 0;
        foreach ($rows as $r) {
            if (preg_match($notExpense, (string) $r->note . ' ' . (string) $r->reference)) {
                continue;
            }
            $amount += (float) $r->amount;
            $count++;
        }

        return ['amount' => round($amount, 2), 'detail' => $count ? "{$count} entr" . ($count === 1 ? 'y' : 'ies') . ' — check these' : null];
    }

    private function depreciation(Carbon $from, Carbon $to): float
    {
        if (!Schema::hasTable('asset_events')) {
            return 0.0;
        }

        return round((float) DB::table('asset_events')->where('event_type', 'depreciation')->whereBetween('event_date', [$from->toDateString(), $to->toDateString()])->sum('amount'), 2);
    }

    /** Bank charges or interest recorded in the bank ledger (always a positive amount). */
    private function bankLedger(string $source, Carbon $from, Carbon $to): float
    {
        if (!Schema::hasTable('bank_ledger_entries')) {
            return 0.0;
        }

        return round(abs((float) DB::table('bank_ledger_entries')->where('source', $source)->whereBetween('entry_date', [$from, $to])->sum('amount')), 2);
    }

    private function financeCosts(Carbon $from, Carbon $to): float
    {
        if (!Schema::hasTable('liability_payments')) {
            return 0.0;
        }

        return round((float) DB::table('liability_payments')
            ->whereBetween('payment_date', [$from->toDateString(), $to->toDateString()])
            ->selectRaw('COALESCE(SUM(interest_portion),0) + COALESCE(SUM(penalty),0) as total')
            ->value('total'), 2);
    }

    /** What was paid out in the period but is not an expense, so readers can see it was considered. */
    private function excludedSummary(Carbon $from, Carbon $to): array
    {
        $rows = [];
        if (Schema::hasTable('grn_payments')) {
            $v = (float) DB::table('grn_payments')->where('status', 'approved')->whereBetween('payment_date', [$from->toDateString(), $to->toDateString()])->sum('amount');
            $rows[] = ['label' => 'Payments to suppliers (settle amounts owed; the cost is in cost of goods sold)', 'amount' => round($v, 2)];
        }
        if (Schema::hasTable('advance_payments')) {
            $v = (float) DB::table('advance_payments')->whereBetween('date', [$from->toDateString(), $to->toDateString()])->where('entry_type', 'out')->sum('amount');
            $rows[] = ['label' => 'Advances and deposits paid (assets until used)', 'amount' => round($v, 2)];
        }
        if (Schema::hasTable('liability_payments')) {
            $v = (float) DB::table('liability_payments')->whereBetween('payment_date', [$from->toDateString(), $to->toDateString()])->sum('principal_portion');
            $rows[] = ['label' => 'Loan principal repaid (reduces the loan, not an expense)', 'amount' => round($v, 2)];
        }

        return array_values(array_filter($rows, fn ($r) => $r['amount'] > 0.004));
    }
}
