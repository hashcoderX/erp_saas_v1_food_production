<?php

namespace App\Services\Ledger;

use App\Services\Accounting\ProductCosting;
use App\Support\VatSettings;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * How each business document becomes a journal. Each rule returns the journal the document should have
 * right now (or null when it should have none: cancelled, rejected, pending, deleted). Ledger::sync()
 * compares that with what is posted and corrects the difference.
 *
 * Accounts are system keys from the chart ("receivables", "main_cash", ...) or "bank:<id>" for one
 * company bank account.
 *
 * Where the app does not record where money came from or went to, the rule says so in the line memo and
 * uses the most likely account; truly unknown counterparts go to Suspense, which should be cleared by a
 * manual journal. The trial balance's control checks show any difference from the app's own balances.
 */
class PostingRules
{
    /** Main-account entries the system writes itself; the documents behind them are posted instead. */
    private const SYSTEM_REFS = '/^(DEP-DISTPAY-|INV-PAY-|OUTLET-(CARD|CASH|START)-TRF-|LOAD-DELIVERY-CASH-TRF-|CHQ-(RET|ENDCLR)-)/i';
    /** Main-account payments that are moves of money, not expenses (same test as the Profit & Loss). */
    private const NOT_EXPENSE = '/(grn\s*payment|supplier|advance|transfer|deposit|withdraw|petty\s*cash|top[\s-]?up|bank\s*to|to\s*bank|cash\s*to|contra|cheque\s*deposit|loan\s*repay)/i';

    private array $costCache = [];

    public function __construct(private ProductCosting $costing)
    {
    }

    /** type => source table and how changes are found ("updated_at" or new "id"s only). */
    public function sources(): array
    {
        $all = [
            'invoice' => ['table' => 'distribution_invoices', 'changed' => 'updated_at'],
            'payment' => ['table' => 'distribution_payments', 'changed' => 'updated_at'],
            'return' => ['table' => 'distribution_returns', 'changed' => 'updated_at'],
            'outlet_sale' => ['table' => 'outlet_sales', 'changed' => 'updated_at'],
            'outlet_session' => ['table' => 'outlet_cash_drawer_sessions', 'changed' => 'updated_at'],
            'outlet_transfer' => ['table' => 'outlet_cash_drawer_transfers', 'changed' => 'updated_at'],
            'delivery_transfer' => ['table' => 'delivery_completion_cash_transfers', 'changed' => 'updated_at'],
            'grn' => ['table' => 'goods_received_notes', 'changed' => 'updated_at'],
            'grn_payment' => ['table' => 'grn_payments', 'changed' => 'updated_at'],
            'payroll' => ['table' => 'payrolls', 'changed' => 'updated_at'],
            'payroll_payment' => ['table' => 'payrolls', 'changed' => 'updated_at'],
            'main_cash' => ['table' => 'main_cash_transactions', 'changed' => 'updated_at'],
            'petty_cash' => ['table' => 'petty_cash_transactions', 'changed' => 'updated_at'],
            'delivery_cash' => ['table' => 'delivery_cash_transactions', 'changed' => 'updated_at'],
            'load_expense' => ['table' => 'load_expenses', 'changed' => 'updated_at'],
            'outlet_expense' => ['table' => 'outlet_expenses', 'changed' => 'updated_at'],
            'advance' => ['table' => 'advance_payments', 'changed' => 'updated_at'],
            'liability' => ['table' => 'liabilities', 'changed' => 'updated_at'],
            'liability_payment' => ['table' => 'liability_payments', 'changed' => 'updated_at'],
            'asset' => ['table' => 'assets', 'changed' => 'updated_at'],
            'asset_event' => ['table' => 'asset_events', 'changed' => 'updated_at'],
            'cheque' => ['table' => 'cheque_registry_entries', 'changed' => 'updated_at'],
            'bank_entry' => ['table' => 'bank_ledger_entries', 'changed' => 'id'],
            'production' => ['table' => 'production_orders', 'changed' => 'updated_at'],
            'packaging' => ['table' => 'packaging_batches', 'changed' => 'updated_at'],
        ];

        return array_filter($all, fn ($s) => Schema::hasTable($s['table']));
    }

    /** Plain name of a source type, for screens. */
    public static function label(string $type): string
    {
        return [
            'invoice' => 'Invoice', 'payment' => 'Customer payment', 'return' => 'Sales return', 'outlet_sale' => 'Outlet sale',
            'outlet_session' => 'Outlet opening float', 'outlet_transfer' => 'Outlet takings accepted', 'delivery_transfer' => 'Route cash handed over',
            'grn' => 'Goods received (GRN)', 'grn_payment' => 'Supplier payment', 'payroll' => 'Payroll', 'payroll_payment' => 'Salary payment',
            'main_cash' => 'Main account entry', 'petty_cash' => 'Petty cash entry', 'delivery_cash' => 'Delivery cash entry', 'load_expense' => 'Load expense', 'outlet_expense' => 'Outlet expense',
            'advance' => 'Advance or deposit', 'liability' => 'Loan', 'liability_payment' => 'Loan repayment', 'asset' => 'Fixed asset', 'asset_event' => 'Asset event',
            'cheque' => 'Cheque', 'bank_entry' => 'Bank entry', 'production' => 'Production run', 'packaging' => 'Packed goods to store',
        ][$type] ?? ucfirst(str_replace('_', ' ', $type));
    }

    public function build(string $type, int $id): ?array
    {
        $method = lcfirst(str_replace('_', '', ucwords($type, '_')));
        if (!method_exists($this, $method)) {
            return null;
        }
        $draft = $this->{$method}($id);
        if ($draft) {
            $draft['date'] = Carbon::parse($draft['date'] ?: now())->toDateString();
        }

        return $draft;
    }

    // ================================================================== sales

    private function invoice(int $id): ?array
    {
        $i = DB::table('distribution_invoices')->where('id', $id)->first();
        if (!$i || $i->status === 'cancelled' || (Schema::hasColumn('distribution_invoices', 'is_dispatch_order') && $i->is_dispatch_order)) {
            return null;
        }
        // Returns lower the invoice total; post the invoice as issued and each return on its own.
        $returned = Schema::hasTable('distribution_returns') ? (float) DB::table('distribution_returns')
            ->where('distribution_invoice_id', $id)->whereIn('settlement_type', ['bill_deduction', 'cash_refund'])
            ->where(fn ($q) => $q->whereNull('status')->orWhere('status', '!=', 'rejected'))->sum('settlement_amount') : 0.0;
        $total = round((float) $i->total + $returned, 2);
        $gross = max((float) $i->subtotal, $total);
        $party = ['customer', (int) $i->customer_id];

        $cost = 0.0;
        foreach (DB::table('distribution_invoice_items')->where('distribution_invoice_id', $id)->get() as $line) {
            $cost += (float) $line->quantity * $this->unitCost($line->inventory_item_id, (string) $line->item_code, (int) ($line->load_id ?: $i->load_id), $i->invoice_date);
        }

        return [
            'date' => $i->invoice_date,
            'description' => "Invoice {$i->invoice_number}",
            'source_ref' => $i->invoice_number,
            'lines' => [
                ['account' => 'receivables', 'debit' => $total, 'party' => $party],
                ...$this->salesLines('sales_distribution', $gross, $total, $i->invoice_date),
                ['account' => 'cogs', 'debit' => $cost, 'memo' => 'Cost of goods sold'],
                ['account' => 'inventory_finished', 'credit' => $cost, 'memo' => 'Goods out of stock'],
            ],
        ];
    }

    private function payment(int $id): ?array
    {
        $p = DB::table('distribution_payments')->where('id', $id)->first();
        if (!$p || in_array($p->status, ['pending', 'bounced', 'returned', 'cancelled'], true)) {
            return null;
        }
        [$pocket, $memo] = $this->paymentPocket($p);

        return [
            'date' => $p->payment_date,
            'description' => "Customer payment {$p->payment_number}",
            'source_ref' => $p->payment_number,
            'lines' => [
                ['account' => $pocket, 'debit' => (float) $p->amount, 'memo' => $memo],
                ['account' => 'receivables', 'credit' => (float) $p->amount, 'party' => ['customer', (int) $p->customer_id]],
            ],
        ];
    }

    /** Where a customer payment's money went: straight into the main account, or held until handed over. */
    public function paymentPocket(object $p): array
    {
        $method = strtolower((string) $p->payment_method);
        $invoiceNo = $p->distribution_invoice_id ? DB::table('distribution_invoices')->where('id', $p->distribution_invoice_id)->value('invoice_number') : null;
        $direct = $invoiceNo && DB::table('main_cash_transactions')->where('reference', 'INV-PAY-' . $invoiceNo)->exists();

        if ($method === 'bank_transfer') {
            $bank = $this->bankFromLedger(["Customer bank transfer accepted #{$p->id} %", "Customer payment #{$p->id} %"])
                ?? $this->bankByDetails($p->reference_no ?? null, $p->bank_name ?? null);

            return [$bank ? "bank:{$bank}" : 'bank_unspecified', 'Bank transfer'];
        }
        if ($direct) {
            return match ($method) {
                'cash' => ['main_cash', 'Paid at the outlet into main cash'],
                'check', 'cheque' => ['cheque_accounts', 'Cheque added to the company cheque balance'],
                default => ['card_in_transit', 'Paid at the outlet'],
            };
        }

        return match ($method) {
            'cash' => ['cash_with_reps', 'Cash collected by the sales rep'],
            'check', 'cheque' => ['cheques_in_hand', 'Cheque received, not yet cleared'],
            'card' => ['card_in_transit', 'Card payment'],
            default => ['suspense', 'Payment method "' . $method . '" - classify'],
        };
    }

    private function return(int $id): ?array
    {
        $r = DB::table('distribution_returns')->where('id', $id)->first();
        if (!$r || $r->status === 'rejected') {
            return null;
        }
        $party = ['customer', (int) $r->customer_id];
        $amount = (float) ($r->settlement_amount ?: $r->total_amount);
        $lines = [];
        if ($r->settlement_type === 'bill_deduction') {
            array_push($lines, ...$this->returnLines($amount, $r->return_date));
            $lines[] = ['account' => 'receivables', 'credit' => $amount, 'party' => $party];
        } elseif ($r->settlement_type === 'cash_refund') {
            array_push($lines, ...$this->returnLines($amount, $r->return_date));
            $lines[] = ['account' => 'cash_with_reps', 'credit' => $amount, 'memo' => 'Cash refunded by the sales rep'];
        } elseif ($r->settlement_type === 'item_exchange' && $r->exchange_inventory_item_id && (float) $r->exchange_quantity > 0) {
            $cost = (float) $r->exchange_quantity * $this->unitCost($r->exchange_inventory_item_id, '', 0, $r->return_date);
            $lines[] = ['account' => 'cogs', 'debit' => $cost, 'memo' => 'Goods given in exchange'];
            $lines[] = ['account' => 'inventory_finished', 'credit' => $cost];
        }

        return $lines ? ['date' => $r->return_date, 'description' => "Sales return {$r->return_number}", 'source_ref' => $r->return_number, 'lines' => $lines] : null;
    }

    private function outletSale(int $id): ?array
    {
        $s = DB::table('outlet_sales')->where('id', $id)->first();
        // POS sales are income when made; orders become income when they are invoiced.
        if (!$s || ($s->status !== null && $s->status !== 'exact_invoice')) {
            return null;
        }
        $gross = 0.0;
        $cost = 0.0;
        $free = 0.0;
        foreach (DB::table('outlet_sale_items')->where('outlet_sale_id', $id)->get() as $line) {
            $c = (float) $line->quantity * $this->unitCost($line->inventory_item_id, (string) $line->item_code, 0, $s->sale_date);
            if (in_array($line->issue_type, ['free', 'sample'], true)) {
                $free += $c;
                continue;
            }
            $gross += (float) $line->line_total + (float) $line->quantity * (float) $line->discount_amount;
            $cost += $c;
        }
        $total = round((float) $s->total_amount, 2);
        $gross = max($gross, $total);
        $paid = round(min(max((float) $s->paid_amount, 0), $total), 2);
        $pocket = match (strtolower((string) $s->payment_type)) {
            'cash', '' => 'outlet_drawers',
            'card', 'online', 'bank', 'bank_transfer', 'bank_deposit' => 'card_in_transit',
            'cheque', 'party_cheque' => 'cheques_in_hand',
            default => 'suspense',
        };

        // A counter bill split between cash and card: the cash goes to the drawer, the card part to the bank.
        $split = isset($s->cash_amount, $s->card_amount) && (float) $s->card_amount > 0 && (float) $s->cash_amount > 0;
        $paidLines = $split
            ? [
                ['account' => 'outlet_drawers', 'debit' => round(min((float) $s->cash_amount, $paid), 2), 'memo' => 'Paid in cash'],
                ['account' => 'card_in_transit', 'debit' => round(max($paid - (float) $s->cash_amount, 0), 2), 'memo' => 'Paid by card'],
            ]
            : [['account' => $pocket, 'debit' => $paid, 'memo' => 'Paid by ' . ($s->payment_type ?: 'cash')]];

        return [
            'date' => $s->sale_date,
            'description' => "Outlet sale {$s->sale_number}",
            'source_ref' => $s->sale_number,
            'lines' => [
                ...$paidLines,
                ['account' => 'receivables', 'debit' => $total - $paid, 'memo' => 'Balance on credit' . ($s->customer_name ? " - {$s->customer_name}" : '')],
                ...$this->salesLines('sales_outlet', $gross, $total, $s->sale_date),
                ['account' => 'cogs', 'debit' => $cost, 'memo' => 'Cost of goods sold'],
                ['account' => 'free_issues', 'debit' => $free, 'memo' => 'Free issues and samples at cost'],
                ['account' => 'inventory_finished', 'credit' => $cost + $free],
            ],
        ];
    }

    private function outletSession(int $id): ?array
    {
        $s = DB::table('outlet_cash_drawer_sessions')->where('id', $id)->first();
        if (!$s || (float) $s->opening_balance <= 0) {
            return null;
        }

        return [
            'date' => $s->session_date,
            'description' => 'Outlet opening float ' . $s->session_date,
            'source_ref' => "Outlet {$s->outlet_id} {$s->session_date}",
            'lines' => [
                ['account' => 'outlet_drawers', 'debit' => (float) $s->opening_balance, 'memo' => 'Float put in the drawer'],
                ['account' => 'main_cash', 'credit' => (float) $s->opening_balance, 'memo' => 'From main cash (returned with the day\'s takings)'],
            ],
        ];
    }

    private function outletTransfer(int $id): ?array
    {
        $t = DB::table('outlet_cash_drawer_transfers')->where('id', $id)->first();
        if (!$t || $t->status !== 'accepted') {
            return null;
        }
        $amount = fn (string $ref) => (float) DB::table('main_cash_transactions')->where('reference', $ref . $id)->sum('amount');
        $card = $amount('OUTLET-CARD-TRF-');
        $cash = $amount('OUTLET-CASH-TRF-');
        $start = $amount('OUTLET-START-TRF-');
        $bank = $this->bankFromLedger(["Outlet takings accepted #{$id} %"]);
        $date = DB::table('main_cash_transactions')->where('reference', 'like', "OUTLET-%-TRF-{$id}")->value('date') ?? $t->session_date;

        return [
            'date' => $date,
            'description' => "Outlet takings accepted ({$t->session_date})",
            'source_ref' => "Outlet transfer {$id}",
            'lines' => [
                ['account' => 'main_cash', 'debit' => $cash + $start, 'memo' => 'Cash takings and float into main cash'],
                ['account' => $bank ? "bank:{$bank}" : 'bank_unspecified', 'debit' => $card, 'memo' => 'Card takings banked'],
                ['account' => 'outlet_drawers', 'credit' => $cash + $start],
                ['account' => 'card_in_transit', 'credit' => $card],
            ],
        ];
    }

    private function deliveryTransfer(int $id): ?array
    {
        $t = DB::table('delivery_completion_cash_transfers')->where('id', $id)->first();
        if (!$t || $t->status !== 'accepted') {
            return null;
        }

        return [
            'date' => $t->delivery_date,
            'description' => "Route cash handed over - load {$t->load_number}",
            'source_ref' => (string) $t->load_number,
            'lines' => [
                ['account' => 'main_cash', 'debit' => (float) $t->amount],
                ['account' => 'cash_with_reps', 'credit' => (float) $t->amount, 'memo' => 'Cash collections handed over'],
            ],
        ];
    }

    // ================================================================== purchasing

    private function grn(int $id): ?array
    {
        $g = DB::table('goods_received_notes')->where('id', $id)->first();
        if (!$g || $g->store_status === 'rejected' || in_array($g->status, ['cancelled', 'rejected'], true) || (float) $g->net_amount <= 0) {
            return null;
        }
        $supplier = DB::table('purchase_orders')->where('id', $g->purchase_order_id)->value('supplier_id');
        // Split the GRN value between raw materials and finished goods by what was received.
        $raw = 0.0;
        $finished = 0.0;
        $rows = DB::table('grn_items as gi')
            ->leftJoin('purchase_order_items as poi', 'poi.id', '=', 'gi.purchase_order_item_id')
            ->leftJoin('inventory_items as ii', 'ii.id', '=', 'poi.inventory_item_id')
            ->where('gi.grn_id', $id)
            ->get(['gi.accepted_quantity', 'gi.received_quantity', 'gi.purchase_price', 'poi.unit_price', 'ii.type']);
        foreach ($rows as $r) {
            $qty = (float) ($r->accepted_quantity ?? $r->received_quantity);
            $value = $qty * (float) ((float) $r->purchase_price > 0 ? $r->purchase_price : $r->unit_price);
            $r->type === 'finished_good' ? $finished += $value : $raw += $value;
        }
        $net = round((float) $g->net_amount, 2);
        // Input VAT can be claimed only on a VAT-registered supplier's invoice, while the company is registered.
        $rate = VatSettings::rateOn($g->received_date);
        $supplierVat = $supplier && (bool) DB::table('suppliers')->where('id', $supplier)->value('vat_registered');
        $vat = $rate && $supplierVat ? VatSettings::vatIn($net, $rate) : 0.0;
        $stock = $net - $vat;
        $base = $raw + $finished;
        $finishedPart = $base > 0 ? round($stock * $finished / $base, 2) : 0.0;

        return [
            'date' => $g->received_date,
            'description' => "Goods received {$g->grn_number}",
            'source_ref' => $g->grn_number,
            'lines' => [
                ['account' => 'inventory_raw', 'debit' => $stock - $finishedPart],
                ['account' => 'inventory_finished', 'debit' => $finishedPart],
                ['account' => 'vat_input', 'debit' => $vat, 'memo' => $vat ? "Input VAT {$rate}% on the supplier's invoice" : null],
                ['account' => 'payables', 'credit' => $net, 'party' => $supplier ? ['supplier', (int) $supplier] : null],
            ],
        ];
    }

    private function grnPayment(int $id): ?array
    {
        $p = DB::table('grn_payments')->where('id', $id)->first();
        if (!$p || $p->status !== 'approved') {
            return null;
        }
        $pocket = match ($p->payment_type) {
            'bank_transfer', 'bank_deposit' => $p->bank_account_id ? "bank:{$p->bank_account_id}" : 'bank_unspecified',
            'cash' => 'main_cash',
            'cheque', 'party_cheque' => 'cheque_accounts',
            default => 'bank_unspecified',
        };

        return [
            'date' => $p->payment_date,
            'description' => "Supplier payment {$p->payment_number}",
            'source_ref' => $p->payment_number,
            'lines' => [
                ['account' => 'payables', 'debit' => (float) $p->amount, 'party' => $p->supplier_id ? ['supplier', (int) $p->supplier_id] : null],
                ['account' => $pocket, 'credit' => (float) $p->amount, 'memo' => ucfirst(str_replace('_', ' ', (string) $p->payment_type))],
            ],
        ];
    }

    // ================================================================== payroll

    private function payroll(int $id): ?array
    {
        $p = DB::table('payrolls')->where('id', $id)->first();
        if (!$p || !in_array($p->status, ['processed', 'paid'], true)) {
            return null;
        }
        $ee = (float) $p->epf_employee_amount;
        $er = (float) $p->epf_employer_amount;
        $etfEe = (float) $p->etf_employee_amount;
        $etfEr = (float) $p->etf_employer_amount;
        $apit = (float) $p->apit_tax_amount;
        $net = (float) $p->net_salary;
        $gross = max((float) $p->gross_salary, $net + $ee + $etfEe + $apit);
        $other = $gross - $net - $ee - $etfEe - $apit;
        $employee = ['employee', (int) $p->employee_id];
        $monthEnd = Carbon::parse($p->month_year . '-01')->endOfMonth()->toDateString();

        return [
            'date' => $monthEnd,
            'description' => "Payroll {$p->month_year}",
            'source_ref' => "Payroll {$p->month_year} #{$p->employee_id}",
            'lines' => [
                ['account' => 'salaries', 'debit' => $gross, 'party' => $employee],
                ['account' => 'epf_employer', 'debit' => $er],
                ['account' => 'etf_employer', 'debit' => $etfEr],
                ['account' => 'epf_payable', 'credit' => $ee + $er, 'memo' => 'Employee 8% + employer 12%'],
                ['account' => 'etf_payable', 'credit' => $etfEr + $etfEe],
                ['account' => 'apit_payable', 'credit' => $apit],
                ['account' => 'payroll_deductions', 'credit' => $other, 'memo' => 'Other deductions', 'party' => $employee],
                ['account' => 'salaries_payable', 'credit' => $net, 'party' => $employee],
            ],
        ];
    }

    private function payrollPayment(int $id): ?array
    {
        $p = DB::table('payrolls')->where('id', $id)->first();
        if (!$p || $p->status !== 'paid' || (float) $p->net_salary <= 0) {
            return null;
        }

        return [
            'date' => $p->updated_at ?: Carbon::parse($p->month_year . '-01')->endOfMonth(),
            'description' => "Salary paid {$p->month_year}",
            'source_ref' => "Payroll {$p->month_year} #{$p->employee_id}",
            'lines' => [
                ['account' => 'salaries_payable', 'debit' => (float) $p->net_salary, 'party' => ['employee', (int) $p->employee_id]],
                ['account' => 'main_cash', 'credit' => (float) $p->net_salary, 'memo' => 'Net pay - the app does not record the paying account; main cash assumed'],
            ],
        ];
    }

    // ================================================================== cash books

    private function mainCash(int $id): ?array
    {
        $t = DB::table('main_cash_transactions')->where('id', $id)->first();
        if (!$t || preg_match(self::SYSTEM_REFS, (string) $t->reference)) {
            return null;
        }
        foreach (['grn_payments', 'advance_payments'] as $table) {
            if (Schema::hasColumn($table, 'main_cash_transaction_id') && DB::table($table)->where('main_cash_transaction_id', $id)->exists()) {
                return null;
            }
        }
        if (str_starts_with((string) $t->note, 'GRN payment ')) {
            return null;
        }
        $text = trim(($t->reference ?? '') . ' ' . ($t->note ?? ''));
        $amount = (float) $t->amount;
        // An administrator typed a new cash balance (Main accounts → edit cash balance).
        if (str_starts_with((string) $t->reference, 'CSH-ADJ-')) {
            $opening = (bool) preg_match('/(opening|starting|start\s*amount|initial)/i', (string) $t->note);
            $counter = $opening ? 'opening_equity' : 'suspense';
            $memo = $opening ? 'Opening cash balance' : 'Cash balance adjusted - classify (cash over / short?)';
            $lines = $t->type === 'in'
                ? [['account' => 'main_cash', 'debit' => $amount], ['account' => $counter, 'credit' => $amount, 'memo' => $memo]]
                : [['account' => $counter, 'debit' => $amount, 'memo' => $memo], ['account' => 'main_cash', 'credit' => $amount]];

            return ['date' => $t->date, 'description' => ($opening ? 'Opening cash balance' : 'Cash balance adjustment') . " {$t->reference}", 'source_ref' => $t->reference, 'lines' => $lines];
        }
        $lines = $t->type === 'out'
            ? (preg_match(self::NOT_EXPENSE, $text)
                ? [['account' => 'suspense', 'debit' => $amount, 'memo' => 'Looks like a transfer or payment, not an expense - classify'], ['account' => 'main_cash', 'credit' => $amount]]
                : [['account' => 'other_expenses', 'debit' => $amount, 'memo' => $t->note], ['account' => 'main_cash', 'credit' => $amount]])
            : [['account' => 'main_cash', 'debit' => $amount], ['account' => 'suspense', 'credit' => $amount, 'memo' => 'Money in from an unrecorded source - classify']];

        return ['date' => $t->date, 'description' => 'Main account ' . ($t->type === 'out' ? 'payment' : 'receipt') . ($t->reference ? " {$t->reference}" : ''), 'source_ref' => $t->reference, 'lines' => $lines];
    }

    private function pettyCash(int $id): ?array
    {
        $t = DB::table('petty_cash_transactions')->where('id', $id)->first();
        if (!$t) {
            return null;
        }
        $a = (float) $t->amount;
        $lines = $t->type === 'out'
            ? [['account' => 'petty_expenses', 'debit' => $a, 'memo' => $t->note], ['account' => 'petty_cash', 'credit' => $a]]
            : [['account' => 'petty_cash', 'debit' => $a], ['account' => 'main_cash', 'credit' => $a, 'memo' => 'Petty cash top-up - main cash assumed']];

        return ['date' => $t->date, 'description' => 'Petty cash ' . ($t->type === 'out' ? 'payment' : 'top-up') . ($t->reference ? " {$t->reference}" : ''), 'source_ref' => $t->reference, 'lines' => $lines];
    }

    private function deliveryCash(int $id): ?array
    {
        $t = DB::table('delivery_cash_transactions')->where('id', $id)->first();
        if (!$t || (Schema::hasTable('load_expenses') && DB::table('load_expenses')->where('delivery_cash_transaction_id', $id)->exists())) {
            return null; // the load expense is posted instead
        }
        $a = (float) $t->amount;
        $lines = $t->type === 'out'
            ? [['account' => 'route_expenses', 'debit' => $a, 'memo' => $t->note], ['account' => 'delivery_cash', 'credit' => $a]]
            : [['account' => 'delivery_cash', 'debit' => $a], ['account' => 'main_cash', 'credit' => $a, 'memo' => 'Route float - main cash assumed']];

        return ['date' => $t->date, 'description' => 'Delivery cash ' . ($t->type === 'out' ? 'payment' : 'float') . ($t->reference ? " {$t->reference}" : ''), 'source_ref' => $t->reference, 'lines' => $lines];
    }

    private function loadExpense(int $id): ?array
    {
        $e = DB::table('load_expenses')->where('id', $id)->first();
        if (!$e) {
            return null;
        }
        $type = ucfirst(str_replace('_', ' ', (string) ($e->expense_type ?: 'expense')));

        return [
            'date' => $e->expense_date,
            'description' => "Load expense - {$type}",
            'source_ref' => $e->reference,
            'lines' => [
                ['account' => 'route_expenses', 'debit' => (float) $e->amount, 'memo' => $type],
                ['account' => 'delivery_cash', 'credit' => (float) $e->amount],
            ],
        ];
    }

    /**
     * A company-owned outlet's running cost. A franchise pays its own costs, so its expenses stay off the
     * company's books. A voided expense has no journal (the earlier one is reversed).
     */
    private function outletExpense(int $id): ?array
    {
        $e = DB::table('outlet_expenses')->where('id', $id)->first();
        if (!$e || $e->status !== 'recorded' || $e->business_model === 'franchise' || (float) $e->amount <= 0) {
            return null;
        }
        $what = \App\Http\Controllers\OutletPosExpensesController::categoryLabel((string) $e->category)
            . ($e->period ? ' ' . Carbon::parse("{$e->period}-01")->format('M Y') : '');
        $from = match ($e->paid_from) {
            'drawer' => ['account' => 'outlet_drawers', 'memo' => 'Cash from the outlet drawer'],
            'bank' => ['account' => 'bank_unspecified', 'memo' => 'Bank transfer or cheque' . ($e->payment_reference ? " {$e->payment_reference}" : '')],
            default => ['account' => 'main_cash', 'memo' => 'Paid by head office'],
        };

        return [
            'date' => $e->expense_date,
            'description' => "Outlet expense - {$what}" . ($e->payee ? " - {$e->payee}" : ''),
            'source_ref' => $e->reference,
            'lines' => [
                ['account' => 'outlet_expenses', 'debit' => (float) $e->amount, 'memo' => trim($what . ' ' . ($e->description ?? ''))],
                ['account' => $from['account'], 'credit' => (float) $e->amount, 'memo' => $from['memo']],
            ],
        ];
    }

    private function advance(int $id): ?array
    {
        $a = DB::table('advance_payments')->where('id', $id)->first();
        if (!$a) {
            return null;
        }
        $pocket = match ($a->payment_method) {
            'bank_transfer' => $a->company_bank_account_id ? "bank:{$a->company_bank_account_id}" : 'bank_unspecified',
            'cash' => 'main_cash',
            'cheque', 'check' => 'cheque_accounts',
            default => 'suspense',
        };
        $amount = (float) $a->amount;
        $label = ucfirst(str_replace('_', ' ', (string) $a->advance_type)) . ($a->beneficiary_name ? " - {$a->beneficiary_name}" : '');
        $other = $a->advance_type === 'customer_advance' ? 'customer_advances' : 'advances_paid';
        $lines = $a->entry_type === 'out'
            ? [['account' => $other, 'debit' => $amount, 'memo' => $label], ['account' => $pocket, 'credit' => $amount]]
            : [['account' => $pocket, 'debit' => $amount], ['account' => $other, 'credit' => $amount, 'memo' => $label]];

        return ['date' => $a->date, 'description' => "Advance: {$label}", 'source_ref' => $a->reference, 'lines' => $lines];
    }

    // ================================================================== loans and assets

    private function liability(int $id): ?array
    {
        $l = DB::table('liabilities')->where('id', $id)->first();
        if (!$l || in_array($l->status, ['cancelled'], true)) {
            return null;
        }
        $loan = $l->classification === 'non_current' ? 'loans_non_current' : 'loans_current';

        return [
            'date' => $l->start_date ?: $l->created_at,
            'description' => "Loan {$l->liability_code} - {$l->name}",
            'source_ref' => $l->liability_code,
            'lines' => [
                ['account' => 'suspense', 'debit' => (float) $l->original_amount, 'memo' => 'Loan received - record where the money went (or opening balance)'],
                ['account' => $loan, 'credit' => (float) $l->original_amount, 'memo' => $l->creditor],
            ],
        ];
    }

    private function liabilityPayment(int $id): ?array
    {
        $p = DB::table('liability_payments')->where('id', $id)->first();
        $l = $p ? DB::table('liabilities')->where('id', $p->liability_id)->first() : null;
        if (!$p || !$l) {
            return null;
        }
        $loan = $l->classification === 'non_current' ? 'loans_non_current' : 'loans_current';
        $amount = (float) $p->amount;
        $finance = (float) $p->interest_portion + (float) $p->penalty;
        $pocket = match ($p->payment_method) {
            'cash' => 'main_cash',
            'bank_transfer', 'standing_order' => 'bank_unspecified',
            'cheque' => 'cheque_accounts',
            default => 'suspense',
        };

        return [
            'date' => $p->payment_date,
            'description' => "Loan repayment {$l->liability_code}",
            'source_ref' => $p->reference ?: $l->liability_code,
            'lines' => [
                ['account' => $loan, 'debit' => $amount - $finance, 'memo' => 'Principal'],
                ['account' => 'finance_costs', 'debit' => $finance, 'memo' => 'Interest and penalty'],
                ['account' => $pocket, 'credit' => $amount],
            ],
        ];
    }

    private function asset(int $id): ?array
    {
        $a = DB::table('assets')->where('id', $id)->first();
        if (!$a || (float) $a->purchase_cost <= 0) {
            return null;
        }

        return [
            'date' => $a->purchase_date ?: $a->created_at,
            'description' => "Fixed asset {$a->asset_code} - {$a->name}",
            'source_ref' => $a->asset_code,
            'lines' => [
                ['account' => 'ppe_cost', 'debit' => (float) $a->purchase_cost],
                ['account' => 'suspense', 'credit' => (float) $a->purchase_cost, 'memo' => 'How the asset was paid for is not recorded - classify'],
            ],
        ];
    }

    private function assetEvent(int $id): ?array
    {
        $e = DB::table('asset_events')->where('id', $id)->first();
        $a = $e ? DB::table('assets')->where('id', $e->asset_id)->first() : null;
        if (!$e || !$a) {
            return null;
        }
        $amount = (float) $e->amount;
        $base = ['date' => $e->event_date, 'source_ref' => $a->asset_code];

        return match ($e->event_type) {
            'depreciation' => $base + ['description' => "Depreciation {$a->asset_code}", 'lines' => [
                ['account' => 'depreciation', 'debit' => $amount], ['account' => 'ppe_depreciation', 'credit' => $amount],
            ]],
            'impairment' => $base + ['description' => "Impairment {$a->asset_code}", 'lines' => [
                ['account' => 'impairment', 'debit' => $amount], ['account' => 'ppe_depreciation', 'credit' => $amount],
            ]],
            'disposal' => (function () use ($base, $a, $e, $amount) {
                $cost = (float) $a->purchase_cost;
                $book = (float) $e->book_value_before;
                $gain = round($amount - $book, 2);

                return $base + ['description' => "Disposal {$a->asset_code}", 'lines' => [
                    ['account' => 'ppe_depreciation', 'debit' => $cost - $book, 'memo' => 'Depreciation to date'],
                    ['account' => 'suspense', 'debit' => $amount, 'memo' => 'Sale proceeds - record where received'],
                    ['account' => 'disposal_loss', 'debit' => $gain < 0 ? -$gain : 0],
                    ['account' => 'disposal_gain', 'credit' => $gain > 0 ? $gain : 0],
                    ['account' => 'ppe_cost', 'credit' => $cost],
                ]];
            })(),
            default => null, // maintenance and transfers move no money here; revaluation is not posted yet
        };
    }

    // ================================================================== bank and cheques

    private function bankEntry(int $id): ?array
    {
        $e = DB::table('bank_ledger_entries')->where('id', $id)->first();
        if (!$e) {
            return null;
        }
        $desc = (string) $e->description;
        [$counter, $label] = match (true) {
            $e->source === 'opening' => ['opening_equity', 'Opening bank balance'],
            $e->source === 'bank_charge' => ['bank_charges', 'Bank charges'],
            $e->source === 'bank_interest' => ['bank_interest', 'Bank interest'],
            $e->source === 'bank_adjustment' => ['suspense', 'Bank adjustment - classify'],
            str_starts_with($desc, 'Balance changed outside the app') => ['suspense', 'Bank balance changed outside the app'],
            str_starts_with($desc, 'Bank balance edited in company settings') => ['suspense', 'Bank balance typed over in company settings'],
            default => [null, null], // made by a document that is posted on its own
        };
        if (!$counter) {
            return null;
        }
        $amount = (float) $e->amount;

        return [
            'date' => $e->entry_date,
            'description' => $label,
            'source_ref' => "Bank entry {$id}",
            'lines' => [
                ['account' => "bank:{$e->company_bank_account_id}", 'debit' => $amount, 'memo' => $desc],
                ['account' => $counter, 'credit' => $amount],
            ],
        ];
    }

    private function cheque(int $id): ?array
    {
        $c = DB::table('cheque_registry_entries')->where('id', $id)->first();
        if (!$c) {
            return null;
        }
        $base = ['source_ref' => "Cheque {$c->cheque_no}"];
        $amount = (float) $c->amount;

        if ($c->direction === 'issued') {
            $from = $c->company_cheque_account_id ? 'cheque_accounts' : ($c->company_bank_account_id ? "bank:{$c->company_bank_account_id}" : 'bank_unspecified');
            $to = $c->source_module === 'supplier_payment' ? 'payables' : 'suspense';

            return $base + ['date' => $c->cheque_date ?: $c->created_at, 'description' => "Company cheque {$c->cheque_no} issued" . ($c->counterparty_name ? " to {$c->counterparty_name}" : ''), 'lines' => [
                ['account' => $to, 'debit' => $amount, 'memo' => $to === 'suspense' ? 'What the cheque paid for is not recorded - classify' : $c->counterparty_name],
                ['account' => $from, 'credit' => $amount],
            ]];
        }

        // Received cheque: it sits in the account the payment put it in until it clears or bounces.
        $payment = $c->distribution_payment_id ? DB::table('distribution_payments')->where('id', $c->distribution_payment_id)->first() : null;
        $holding = $payment ? $this->paymentPocket($payment)[0] : 'cheques_in_hand';
        $bank = $c->company_bank_account_id ? "bank:{$c->company_bank_account_id}" : 'bank_unspecified';
        $date = $c->deposit_date ?: ($c->cheque_date ?: $c->updated_at);

        if ($c->lifecycle_status === 'cleared') {
            return $base + ['date' => $date, 'description' => "Cheque {$c->cheque_no} cleared", 'lines' => [
                ['account' => $bank, 'debit' => $amount],
                ['account' => $payment ? $holding : 'suspense', 'credit' => $amount, 'memo' => $payment ? null : 'Cheque registered without a customer payment - classify'],
            ]];
        }
        if ($c->lifecycle_status === 'bounced') {
            // The customer owes the money again, unless the payment itself was marked bounced (then it is unposted).
            if (!$payment || in_array($payment->status, ['bounced', 'returned', 'cancelled'], true)) {
                return null;
            }

            return $base + ['date' => $c->updated_at, 'description' => "Cheque {$c->cheque_no} returned unpaid", 'lines' => [
                ['account' => 'receivables', 'debit' => $amount, 'party' => ['customer', (int) $payment->customer_id]],
                ['account' => $holding, 'credit' => $amount],
            ]];
        }
        if (!$payment && in_array($c->lifecycle_status, ['registered', 'deposited'], true)) {
            return $base + ['date' => $c->cheque_date ?: $c->created_at, 'description' => "Cheque {$c->cheque_no} received", 'lines' => [
                ['account' => 'cheques_in_hand', 'debit' => $amount],
                ['account' => 'suspense', 'credit' => $amount, 'memo' => 'Cheque registered without a customer payment - classify'],
            ]];
        }

        return null;
    }

    // ================================================================== production

    private function production(int $id): ?array
    {
        $o = DB::table('production_orders')->where('id', $id)->first();
        if (!$o || in_array($o->status, ['cancelled', 'planned', 'pending', 'draft'], true) || (!$o->started_at && !$o->completed_at)) {
            return null;
        }
        $cost = round((float) ($this->costing->orderCost($o)['material_cost'] ?? 0), 2);

        return [
            'date' => $o->started_at ?: $o->completed_at,
            'description' => "Production run {$o->batch_no}",
            'source_ref' => $o->batch_no,
            'lines' => [
                ['account' => 'wip', 'debit' => $cost, 'memo' => 'Materials issued to production'],
                ['account' => 'inventory_raw', 'credit' => $cost],
            ],
        ];
    }

    private function packaging(int $id): ?array
    {
        $b = DB::table('packaging_batches')->where('id', $id)->first();
        if (!$b || !$b->main_store_synced_at) {
            return null;
        }
        $packs = (float) ($b->main_store_synced_quantity ?: $b->packed_quantity);
        $pc = $this->costing->packCost($b);

        return [
            'date' => $b->main_store_synced_at,
            'description' => "Packed goods to store {$b->batch_no}",
            'source_ref' => $b->batch_no,
            'lines' => [
                ['account' => 'inventory_finished', 'debit' => round($pc['per_pack'] * $packs, 2), 'memo' => "{$packs} packs of {$b->final_product_name}"],
                ['account' => 'wip', 'credit' => round($pc['product_part'] * $packs, 2), 'memo' => 'Product from production'],
                ['account' => 'inventory_raw', 'credit' => round($pc['per_pack'] * $packs, 2) - round($pc['product_part'] * $packs, 2), 'memo' => 'Packing materials'],
            ],
        ];
    }

    // ================================================================== helpers

    /**
     * Sales and discount lines for a VAT-inclusive sale. When the company is VAT registered on that date,
     * the VAT inside the amount charged goes to Output VAT and sales are shown without VAT.
     */
    private function salesLines(string $salesAccount, float $gross, float $total, $date): array
    {
        $rate = VatSettings::rateOn($date);
        if (!$rate) {
            return [
                ['account' => 'sales_discounts', 'debit' => $gross - $total],
                ['account' => $salesAccount, 'credit' => $gross],
            ];
        }
        $vat = VatSettings::vatIn($total, $rate);
        $grossEx = round($gross * 100 / (100 + $rate), 2);

        return [
            ['account' => 'sales_discounts', 'debit' => round($grossEx + $vat - $total, 2)],
            ['account' => $salesAccount, 'credit' => $grossEx],
            ['account' => 'vat_output', 'credit' => $vat, 'memo' => "Output VAT {$rate}% included in " . number_format($total, 2)],
        ];
    }

    /** A return reduces sales and, when VAT applied, the Output VAT on them. */
    private function returnLines(float $amount, $date): array
    {
        $rate = VatSettings::rateOn($date);
        $vat = $rate ? VatSettings::vatIn($amount, $rate) : 0.0;

        return [
            ['account' => 'sales_returns', 'debit' => $amount - $vat],
            ['account' => 'vat_output', 'debit' => $vat, 'memo' => $vat ? "Output VAT {$rate}% on the return" : null],
        ];
    }

    /** Bank account a balance change was posted to, found from the bank ledger's description. */
    private function bankFromLedger(array $patterns): ?int
    {
        if (!Schema::hasTable('bank_ledger_entries')) {
            return null;
        }
        $q = DB::table('bank_ledger_entries')->where(function ($w) use ($patterns) {
            foreach ($patterns as $p) {
                $w->orWhere('description', 'like', $p);
            }
        });
        $id = $q->orderBy('id')->value('company_bank_account_id');

        return $id ? (int) $id : null;
    }

    private function bankByDetails(?string $accountNo, ?string $bankName): ?int
    {
        if ($accountNo && ($id = DB::table('company_bank_accounts')->where('account_no', trim($accountNo))->value('id'))) {
            return (int) $id;
        }
        if ($bankName && ($id = DB::table('company_bank_accounts')->where('bank_name', trim($bankName))->orderBy('id')->value('id'))) {
            return (int) $id;
        }

        return null;
    }

    /** Cost of one unit sold, on the date of the sale (same costing as the Profit & Loss). */
    private function unitCost($itemId, string $code, int $loadId, $date): float
    {
        $asOf = $date ? Carbon::parse($date)->endOfDay() : null;
        $key = ($itemId ? "i{$itemId}" : "c{$code}|{$loadId}") . '@' . ($asOf?->toDateString() ?? '');
        if (array_key_exists($key, $this->costCache)) {
            return $this->costCache[$key];
        }
        $cost = 0.0;
        $item = $itemId ? DB::table('inventory_items')->where('id', $itemId)->first(['id', 'code'])
            : ($code !== '' ? DB::table('inventory_items')->where('code', $code)->first(['id', 'code']) : null);
        if ($item) {
            $cost = (float) $this->costing->saleUnitCost((int) $item->id, $asOf)['cost'];
            $code = $code ?: (string) $item->code;
        }
        if ($cost <= 0 && $code !== '' && Schema::hasTable('load_items')) {
            $cost = (float) DB::table('load_items')->where('product_code', $code)
                ->when($loadId > 0, fn ($q) => $q->where('load_id', $loadId))->orderByDesc('id')->value('out_price');
        }

        return $this->costCache[$key] = round($cost, 4);
    }
}
