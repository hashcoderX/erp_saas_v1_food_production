<?php

namespace App\Services;

use App\Models\Asset;
use App\Models\Liability;
use App\Models\ValuationAdjustment;
use Carbon\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Central company valuation.
 *
 * There is no general ledger, so each balance is read once from the module that
 * owns it. Every figure carries its source and a status:
 *   ok             - complete for the requested date and scope
 *   partial        - included, but part of the figure is estimated or missing (see note)
 *   unavailable    - cannot be determined; excluded from totals (never treated as zero)
 *   not_allocated  - exists company-wide but has no branch allocation; excluded from branch views
 *
 * Duplicate prevention: GRNs are the authority for supplier payables, payroll for
 * salaries and advance payments for customer advances. Manual liability-register
 * entries that reference one of those source documents are excluded and listed.
 */
class ValuationService
{
    public const GROUPS = [
        'current_asset' => 'Current assets',
        'non_current_asset' => 'Non-current assets',
        'current_liability' => 'Current liabilities',
        'non_current_liability' => 'Non-current liabilities',
    ];

    /** Fixed line order. Keys are stable so charts can colour by identity. */
    public const LINES = [
        // Current assets
        'cash_in_hand' => ['current_asset', 'Cash in hand'],
        'bank_balances' => ['current_asset', 'Bank account balances'],
        'cheques_in_hand' => ['current_asset', 'Cheques in hand'],
        'raw_materials' => ['current_asset', 'Raw material inventory'],
        'work_in_progress' => ['current_asset', 'Work-in-progress inventory'],
        'finished_goods' => ['current_asset', 'Finished goods inventory'],
        'receivables' => ['current_asset', 'Accounts receivable'],
        'advances_recoverable' => ['current_asset', 'Recoverable advance payments'],
        'other_current_assets' => ['current_asset', 'Other current assets'],
        // Non-current assets
        'land' => ['non_current_asset', 'Land'],
        'buildings' => ['non_current_asset', 'Buildings'],
        'plant_machinery' => ['non_current_asset', 'Plant and machinery'],
        'motor_vehicles' => ['non_current_asset', 'Motor vehicles'],
        'furniture_fixtures' => ['non_current_asset', 'Furniture and fixtures'],
        'it_equipment' => ['non_current_asset', 'IT and electronic equipment'],
        'tools_equipment' => ['non_current_asset', 'Tools and equipment'],
        'intangibles' => ['non_current_asset', 'Recognised intangible assets'],
        'other_non_current_assets' => ['non_current_asset', 'Other non-current assets'],
        // Current liabilities
        'supplier_payables' => ['current_liability', 'Supplier outstanding payments'],
        'grn_payables' => ['current_liability', 'Outstanding GRN payments'],
        'salary_payable' => ['current_liability', 'Employee salary payable'],
        'short_term_loans' => ['current_liability', 'Short-term loans'],
        'current_portion_long_term' => ['current_liability', 'Current portion of long-term loans'],
        'tax_payable' => ['current_liability', 'Tax payable'],
        'utility_payable' => ['current_liability', 'Utility payments payable'],
        'customer_advances' => ['current_liability', 'Customer advances received'],
        'other_current_liabilities' => ['current_liability', 'Other short-term obligations'],
        // Non-current liabilities
        'long_term_bank_loans' => ['non_current_liability', 'Long-term bank loans'],
        'vehicle_finance' => ['non_current_liability', 'Vehicle finance'],
        'machinery_finance' => ['non_current_liability', 'Machinery finance'],
        'lease_liabilities' => ['non_current_liability', 'Long-term lease liabilities'],
        'director_loans' => ['non_current_liability', 'Long-term director loans'],
        'other_long_term' => ['non_current_liability', 'Other long-term obligations'],
    ];

    private const ASSET_CATEGORY_LINES = [
        'Land' => 'land',
        'Buildings' => 'buildings',
        'Plant & Machinery' => 'plant_machinery',
        'Motor Vehicles' => 'motor_vehicles',
        'Furniture & Fixtures' => 'furniture_fixtures',
        'IT & Electronic Equipment' => 'it_equipment',
        'Tools & Equipment' => 'tools_equipment',
        'Intangible Assets' => 'intangibles',
    ];

    private const LIABILITY_CATEGORY_LINES = [
        'Supplier outstanding payments' => 'supplier_payables',
        'Employee salary payable' => 'salary_payable',
        'Tax payable' => 'tax_payable',
        'Utility bills payable' => 'utility_payable',
        'Short-term loans' => 'short_term_loans',
        'Customer advances received' => 'customer_advances',
        'Long-term bank loans' => 'long_term_bank_loans',
        'Vehicle finance' => 'vehicle_finance',
        'Machinery finance' => 'machinery_finance',
        'Long-term lease liabilities' => 'lease_liabilities',
        'Long-term director loans' => 'director_loans',
        'Other long-term debts' => 'other_long_term',
    ];

    private const STATUS_RANK = ['ok' => 0, 'partial' => 1, 'not_allocated' => 2, 'unavailable' => 3];

    private Carbon $asOf;
    private ?int $companyId;
    private bool $isCurrent;
    /** @var array<string, array<int, array{amount: ?float, status: string, source: string, note: ?string}>> */
    private array $parts = [];
    private array $warnings = [];
    private array $exclusions = [];
    private array $reconciliation = [];
    private float $accumulatedDepreciation = 0.0;
    private float $accumulatedImpairment = 0.0;
    private float $fixedAssetCost = 0.0;

    public function __construct(private AssetDepreciationCalculator $depreciation)
    {
    }

    /**
     * @param int|null $companyId null for a consolidated (company-wide) valuation
     */
    public function value(Carbon $asOf, ?int $companyId = null): array
    {
        $this->reset($asOf, $companyId);

        $this->cashAndBank();
        $this->inventory();
        $this->workInProgress();
        $this->receivables();
        $this->advances();
        $this->fixedAssets();
        $this->grnPayables();
        $this->salaryPayable();
        $this->liabilityRegister();

        $lines = $this->buildLines();
        $totals = $this->totals($lines);
        $adjustments = $this->approvedAdjustments();
        $adjusted = $this->adjustedTotals($totals, $adjustments);

        $this->warnings[] = [
            'level' => 'info',
            'message' => 'Consolidation: no inter-branch receivables or payables are recorded, and internal cash transfers and outlet stock transfers do not change these balances, so nothing needed eliminating.',
        ];

        return [
            'as_of' => $this->asOf->toDateString(),
            'company_id' => $this->companyId,
            'is_current_date' => $this->isCurrent,
            'lines' => $lines,
            'totals' => $totals,
            'ratios' => $this->ratios($totals),
            'adjustments' => $adjustments->values()->all(),
            'adjusted' => [...$adjusted, 'ratios' => $this->ratios($adjusted)],
            'is_complete' => collect($lines)->every(fn ($l) => $l['status'] === 'ok'),
            'warnings' => $this->warnings,
            'exclusions' => $this->exclusions,
            'reconciliation' => $this->reconciliation,
        ];
    }

    // ---------------------------------------------------------------------
    // Sources
    // ---------------------------------------------------------------------

    private function cashAndBank(): void
    {
        $companies = DB::table('companies')->when($this->companyId, fn ($q) => $q->where('id', $this->companyId))->get();

        if ($this->isCurrent) {
            $this->add('cash_in_hand', round($companies->sum(fn ($c) => (float) $c->current_cash_balance), 2), 'ok', 'Accounts › Main cash (company balance)');

            // Bank / cheque accounts are the detail behind the company totals: use the accounts when they exist, never both.
            foreach (['bank_balances' => ['company_bank_accounts', 'current_bank_balance', 'Bank accounts'], 'cheques_in_hand' => ['company_cheque_accounts', 'current_cheque_balance', 'Cheque accounts']] as $line => [$table, $column, $label]) {
                $total = 0.0;
                foreach ($companies as $company) {
                    $accounts = Schema::hasTable($table) ? DB::table($table)->where('company_id', $company->id)->get() : collect();
                    $total += $accounts->isNotEmpty() ? $accounts->sum(fn ($a) => (float) $a->current_balance) : (float) $company->{$column};
                }
                $this->add($line, round($total, 2), 'ok', "Accounts › {$label}");
            }
        } else {
            $note = 'Only the current balance is stored; there is no dated cash book to rebuild this balance for a past date.';
            $this->add('cash_in_hand', null, 'unavailable', 'Accounts › Main cash', $note);
            $this->add('bank_balances', null, 'unavailable', 'Accounts › Bank accounts', $note);
            $this->add('cheques_in_hand', null, 'unavailable', 'Accounts › Cheque accounts', $note);
        }

        // Petty and delivery cash are separate funds kept as dated transactions.
        foreach (['petty_cash_transactions' => 'Petty cash', 'delivery_cash_transactions' => 'Delivery cash'] as $table => $label) {
            if (!Schema::hasTable($table)) {
                continue;
            }
            if ($this->companyId) {
                $this->add('cash_in_hand', null, 'not_allocated', "Accounts › {$label}", "{$label} is not recorded per branch.");
                continue;
            }
            $balance = (float) DB::table($table)
                ->whereDate('date', '<=', $this->asOf)
                ->selectRaw("COALESCE(SUM(CASE WHEN type = 'in' THEN amount ELSE -amount END), 0) as bal")
                ->value('bal');
            $this->add('cash_in_hand', round($balance, 2), 'ok', "Accounts › {$label}");
        }
    }

    private function inventory(): void
    {
        if ($this->companyId) {
            $note = 'Stock is held centrally and is not allocated to branches.';
            $this->add('raw_materials', null, 'not_allocated', 'Stock › Inventory items', $note);
            $this->add('finished_goods', null, 'not_allocated', 'Stock › Inventory items', $note);
            return;
        }
        if (!$this->isCurrent) {
            $note = 'Stock quantities are only kept as current levels, so past stock value cannot be rebuilt.';
            $this->add('raw_materials', null, 'unavailable', 'Stock › Inventory items', $note);
            $this->add('finished_goods', null, 'unavailable', 'Stock › Inventory items', $note);
            return;
        }

        $items = DB::table('inventory_items')->where('current_stock', '>', 0)->get(['type', 'current_stock', 'purchase_price', 'unit_price']);

        $officeAssets = $items->where('type', 'office_asset');
        if ($officeAssets->isNotEmpty()) {
            $this->warnings[] = [
                'level' => 'info',
                'message' => "{$officeAssets->count()} office-asset stock item(s) were left out of inventory. Register them in the Asset Register so they are valued once, as fixed assets.",
            ];
        }

        foreach (['raw_materials' => ['raw_material'], 'finished_goods' => ['finished_good', 'finished_product']] as $line => $types) {
            $rows = $items->whereIn('type', $types);
            $value = 0.0;
            $missing = 0;
            foreach ($rows as $row) {
                $cost = (float) $row->purchase_price > 0 ? (float) $row->purchase_price : ((float) $row->unit_price > 0 ? (float) $row->unit_price : null);
                if ($cost === null) {
                    $missing++;
                    continue;
                }
                $value += (float) $row->current_stock * $cost;
            }
            $note = $missing ? "{$missing} item(s) in stock have no cost price and are not valued." : null;
            $this->add($line, round($value, 2), $missing ? 'partial' : 'ok', 'Stock › Inventory items (quantity × purchase price)', $note);
        }
    }

    private function workInProgress(): void
    {
        $source = 'Production › Production orders';
        if (!Schema::hasTable('production_orders')) {
            $this->add('work_in_progress', null, 'unavailable', $source, 'Production orders are not set up.');
            return;
        }

        $inProgress = DB::table('production_orders')
            ->whereNotNull('started_at')
            ->whereDate('started_at', '<=', $this->asOf)
            ->where(fn ($q) => $q->whereNull('completed_at')->orWhereDate('completed_at', '>', $this->asOf))
            ->where(fn ($q) => $q->whereNull('cancelled_at')->orWhereDate('cancelled_at', '>', $this->asOf))
            ->count();

        if ($inProgress === 0) {
            $this->add('work_in_progress', 0.0, 'ok', $source, 'No batches were in production on this date.');
        } else {
            $this->add('work_in_progress', null, 'unavailable', $source, "{$inProgress} batch(es) were in production, but production orders carry no cost, so their value cannot be measured.");
        }
    }

    private function receivables(): void
    {
        $source = 'Distribution › Invoices';
        if ($this->companyId) {
            $this->add('receivables', null, 'not_allocated', $source, 'Customer invoices are not recorded per branch.');
            return;
        }

        $invoices = DB::table('distribution_invoices')
            ->whereDate('invoice_date', '<=', $this->asOf)
            ->where('status', '!=', 'cancelled')
            ->where(fn ($q) => $q->whereNull('is_dispatch_order')->orWhere('is_dispatch_order', false))
            ->get(['id', 'total', 'paid_amount']);

        // Payments received after the as-of date are added back to rebuild the balance on that date.
        $laterPayments = $this->isCurrent ? collect() : DB::table('distribution_payments')
            ->whereDate('payment_date', '>', $this->asOf)
            ->whereNotIn('status', ['bounced', 'returned'])
            ->whereIn('distribution_invoice_id', $invoices->pluck('id'))
            ->selectRaw('distribution_invoice_id, SUM(amount) as total')
            ->groupBy('distribution_invoice_id')
            ->pluck('total', 'distribution_invoice_id');

        $outstanding = round($invoices->sum(fn ($i) => max(0, (float) $i->total - (float) $i->paid_amount + (float) ($laterPayments[$i->id] ?? 0))), 2);
        $this->add('receivables', $outstanding, 'ok', $source);

        if (Schema::hasTable('outlet_sales')) {
            $credit = (float) DB::table('outlet_sales')
                ->whereDate('sale_date', '<=', $this->asOf)
                ->where(fn ($q) => $q->whereNull('status')->orWhere('status', '!=', 'cancelled'))
                ->where('balance_amount', '>', 0)
                ->sum('balance_amount');
            $this->add('receivables', round($credit, 2), $this->isCurrent ? 'ok' : 'partial', 'Outlets › Credit sales', $this->isCurrent ? null : 'Outlet credit balances are current figures; past settlements are not dated.');
        }

        if ($this->isCurrent && Schema::hasColumn('distribution_customers', 'outstanding')) {
            $ledger = round((float) DB::table('distribution_customers')->sum('outstanding'), 2);
            $this->reconcile('Customer receivables', 'Invoices (total − paid)', $outstanding, 'Customer outstanding balances', $ledger);
        }
    }

    private function advances(): void
    {
        if (!Schema::hasTable('advance_payments')) {
            return;
        }
        $rows = DB::table('advance_payments')
            ->whereDate('date', '<=', $this->asOf)
            ->when($this->companyId, fn ($q) => $q->where('company_id', $this->companyId))
            ->get(['advance_type', 'accounting_classification', 'entry_type', 'amount', 'reference']);

        $given = round($rows->whereIn('accounting_classification', ['current_asset', 'prepaid_asset', 'deposit_asset'])->where('entry_type', 'out')->sum(fn ($r) => (float) $r->amount), 2);
        $received = round($rows->where('advance_type', 'customer_advance')->sum(fn ($r) => (float) $r->amount), 2);

        $note = 'Settlement of advances is not tracked, so this is the total advanced, not what is still recoverable.';
        $this->add('advances_recoverable', $given, $given > 0 ? 'partial' : 'ok', 'Accounts › Advance payments', $given > 0 ? $note : null);
        $this->add('customer_advances', $received, $received > 0 ? 'partial' : 'ok', 'Accounts › Advance payments (customer advances)', $received > 0 ? 'Settlement against sales is not tracked; this is the total received.' : null);
    }

    private function fixedAssets(): void
    {
        $assets = Asset::query()
            ->when($this->companyId, fn ($q) => $q->where('company_id', $this->companyId))
            ->whereDate('purchase_date', '<=', $this->asOf)
            ->where(fn ($q) => $q->whereNull('disposed_at')->orWhereDate('disposed_at', '>', $this->asOf))
            ->with(['events' => fn ($q) => $q->whereDate('event_date', '<=', $this->asOf)->orderBy('event_date')->orderBy('id')])
            ->get();

        if ($this->companyId) {
            $this->noteUnallocated('assets', Asset::query()->whereNull('company_id')->whereNull('disposed_at')->count());
        }

        $byLine = [];
        $unposted = 0.0;
        $unpostedCount = 0;

        foreach ($assets as $asset) {
            $category = Asset::LEGACY_CATEGORY_MAP[$asset->category] ?? $asset->category;
            $line = self::ASSET_CATEGORY_LINES[$category] ?? 'other_non_current_assets';

            if ($this->isCurrent) {
                $book = (float) $asset->book_value;
                $depreciation = (float) $asset->accumulated_depreciation;
                $impairment = (float) $asset->accumulated_impairment;
                $calc = $this->depreciation->calculate($asset, $this->asOf);
                if ($calc['amount'] > 0) {
                    $unposted += $calc['amount'];
                    $unpostedCount++;
                }
            } else {
                $lastValued = $asset->events->filter(fn ($e) => $e->book_value_after !== null)->last();
                $book = $lastValued ? (float) $lastValued->book_value_after : (float) $asset->purchase_cost;
                $depreciation = (float) $asset->events->where('event_type', 'depreciation')->sum('amount');
                $impairment = (float) $asset->events->where('event_type', 'impairment')->sum('amount');
            }

            $byLine[$line] = ($byLine[$line] ?? 0) + $book;
            $this->accumulatedDepreciation += $depreciation;
            $this->accumulatedImpairment += $impairment;
            $this->fixedAssetCost += (float) $asset->purchase_cost;
        }

        foreach ($byLine as $line => $amount) {
            $this->add($line, round($amount, 2), 'ok', 'Asset Register › Net book value');
        }

        if ($unpostedCount) {
            $this->warnings[] = [
                'level' => 'warning',
                'message' => sprintf(
                    'Depreciation up to %s has not been posted for %d asset(s) (about Rs. %s). Book values are shown as posted; post depreciation in Assets › Depreciation to bring them up to date.',
                    $this->asOf->toFormattedDateString(),
                    $unpostedCount,
                    number_format($unposted, 2)
                ),
            ];
        }
    }

    private function grnPayables(): void
    {
        $source = 'Purchasing › GRN payments';
        $grns = DB::table('goods_received_notes')
            ->whereIn('status', ['received', 'inspected', 'approved'])
            ->whereDate('received_date', '<=', $this->asOf)
            ->get(['grn_number', 'net_amount', 'paid_amount', 'paid_at', 'payment_company_id']);

        $unallocated = 0.0;
        $estimated = false;
        $total = 0.0;
        foreach ($grns as $grn) {
            $paid = (float) $grn->paid_amount;
            if (!$this->isCurrent && $grn->paid_at && Carbon::parse($grn->paid_at)->gt($this->asOf->copy()->endOfDay())) {
                $paid = 0.0; // paid after the as-of date (part payments before then are not dated)
                $estimated = true;
            }
            $owed = max(0, (float) $grn->net_amount - $paid);
            if ($this->companyId && (int) $grn->payment_company_id !== $this->companyId) {
                if (!$grn->payment_company_id) {
                    $unallocated += $owed;
                }
                continue;
            }
            $total += $owed;
        }

        $note = collect([
            $estimated ? 'Some GRNs were paid after this date; earlier part payments are not dated, so those balances may be overstated.' : null,
            $unallocated > 0 ? sprintf('Rs. %s of unpaid GRNs has no paying branch yet and is excluded from this branch view.', number_format($unallocated, 2)) : null,
        ])->filter()->implode(' ');

        $this->add('grn_payables', round($total, 2), ($estimated || $unallocated > 0) ? 'partial' : 'ok', $source, $note ?: null);

        if ($this->isCurrent && !$this->companyId && Schema::hasColumn('suppliers', 'outstanding_balance')) {
            $ledger = round((float) DB::table('suppliers')->sum('outstanding_balance'), 2);
            $this->reconcile('Supplier payables', 'GRNs (net − paid)', round($total, 2), 'Supplier outstanding balances', $ledger);
        }
    }

    private function salaryPayable(): void
    {
        $source = 'HRM › Payroll';
        $month = $this->asOf->format('Y-m');
        $base = DB::table('payrolls')
            ->where('month_year', '<=', $month)
            ->when($this->companyId, fn ($q) => $q->where('branch_id', $this->companyId));

        $processed = (clone $base)->where('status', 'processed')->sum('net_salary');
        $pending = (clone $base)->where('status', 'pending')->count();

        $notes = [];
        if (!$this->isCurrent) {
            $notes[] = 'Payroll payment dates are not recorded, so payrolls paid after this date are not included.';
        }
        if ($pending) {
            $notes[] = "{$pending} payroll(s) are still pending (not processed) and are not counted.";
        }
        $this->add('salary_payable', round((float) $processed, 2), $this->isCurrent ? 'ok' : 'partial', $source . ' (processed, unpaid net salaries)', $notes ? implode(' ', $notes) : null);

        $this->warnings[] = [
            'level' => 'info',
            'message' => 'EPF, ETF and APIT remittances are not tracked as payables. Record any unpaid statutory dues in the liability register under "Tax payable" or "Other short-term obligations".',
        ];
    }

    private function liabilityRegister(): void
    {
        $source = 'Liability Management';
        $liabilities = Liability::query()
            ->whereDate('start_date', '<=', $this->asOf)
            ->when($this->companyId, fn ($q) => $q->where('company_id', $this->companyId))
            ->where(fn ($q) => $q->where('status', '!=', 'written_off')->orWhereDate('settled_at', '>', $this->asOf))
            ->with(['instalments', 'payments' => fn ($q) => $q->whereDate('payment_date', '<=', $this->asOf)])
            ->get();

        // Source documents that already create these liabilities elsewhere.
        $grnRefs = DB::table('goods_received_notes')->pluck('grn_number')->map(fn ($r) => mb_strtolower(trim((string) $r)))->filter()->flip();
        $advanceRefs = Schema::hasTable('advance_payments')
            ? DB::table('advance_payments')->where('advance_type', 'customer_advance')->pluck('reference')->map(fn ($r) => mb_strtolower(trim((string) $r)))->filter()->flip()
            : collect();
        $payrollMonths = DB::table('payrolls')->distinct()->pluck('month_year')->map(fn ($r) => mb_strtolower(trim((string) $r)))->filter()->flip();

        if ($this->companyId) {
            $this->noteUnallocated('liabilities', Liability::query()->whereNull('company_id')->where('status', 'active')->count());
        }

        $horizon = $this->asOf->copy()->addYear();

        foreach ($liabilities as $liability) {
            $outstanding = $this->isCurrent
                ? (float) $liability->outstanding_balance
                : max(0, (float) $liability->original_amount - (float) $liability->payments->sum('principal_portion'));
            if ($outstanding <= 0.004) {
                continue;
            }

            $ref = mb_strtolower(trim((string) $liability->reference));
            $duplicateOf = match (true) {
                $ref === '' => null,
                $liability->category === 'Supplier outstanding payments' && $grnRefs->has($ref) => "GRN {$liability->reference}",
                $liability->category === 'Customer advances received' && $advanceRefs->has($ref) => "advance payment {$liability->reference}",
                $liability->category === 'Employee salary payable' && $payrollMonths->has($ref) => "payroll {$liability->reference}",
                default => null,
            };
            if ($duplicateOf) {
                $this->exclusions[] = [
                    'label' => "{$liability->liability_code} · {$liability->name}",
                    'amount' => round($outstanding, 2),
                    'reason' => "Already counted from {$duplicateOf}.",
                ];
                continue;
            }

            $line = self::LIABILITY_CATEGORY_LINES[$liability->category] ?? null;
            if (!$line || self::LINES[$line][0] !== ($liability->classification === 'current' ? 'current_liability' : 'non_current_liability')) {
                $line = $liability->classification === 'current' ? 'other_current_liabilities' : 'other_long_term';
            }

            if ($liability->classification === 'non_current') {
                // Principal scheduled after the next 12 months stays non-current; the rest is current.
                $laterPrincipal = $liability->instalments
                    ->filter(fn ($i) => $i->due_date->gt($horizon))
                    ->sum(fn ($i) => max(0, (float) $i->principal_due - (float) $i->principal_paid));
                $current = round(max(0, $outstanding - $laterPrincipal), 2);
                $this->add('current_portion_long_term', $current, 'ok', $source . ' (principal due within 12 months)');
                $this->add($line, round($outstanding - $current, 2), 'ok', $source);
            } else {
                $this->add($line, round($outstanding, 2), 'ok', $source);
            }
        }
    }

    // ---------------------------------------------------------------------
    // Totals, adjustments and ratios
    // ---------------------------------------------------------------------

    private function buildLines(): array
    {
        $lines = [];
        foreach (self::LINES as $key => [$group, $label]) {
            $parts = $this->parts[$key] ?? [];
            $counted = array_filter($parts, fn ($p) => in_array($p['status'], ['ok', 'partial'], true));
            $statuses = array_column($parts, 'status');

            $status = 'ok';
            if ($parts) {
                $worst = collect($statuses)->sortByDesc(fn ($s) => self::STATUS_RANK[$s])->first();
                $status = $counted ? ($worst === 'ok' ? 'ok' : 'partial') : $worst;
            }

            $lines[] = [
                'key' => $key,
                'group' => $group,
                'label' => $label,
                'amount' => $counted ? round(array_sum(array_column($counted, 'amount')), 2) : ($parts ? null : 0.0),
                'status' => $status,
                'sources' => array_values(array_unique(array_column($parts, 'source'))) ?: ['No records'],
                'notes' => array_values(array_filter(array_column($parts, 'note'))),
            ];
        }

        return $lines;
    }

    private function totals(array $lines): array
    {
        $sum = fn (string $group) => round(collect($lines)->where('group', $group)->sum(fn ($l) => (float) ($l['amount'] ?? 0)), 2);
        $ca = $sum('current_asset');
        $nca = $sum('non_current_asset');
        $cl = $sum('current_liability');
        $ncl = $sum('non_current_liability');

        return [
            'current_assets' => $ca,
            'non_current_assets' => $nca,
            'total_assets' => round($ca + $nca, 2),
            'current_liabilities' => $cl,
            'non_current_liabilities' => $ncl,
            'total_liabilities' => round($cl + $ncl, 2),
            'net_asset_value' => round($ca + $nca - $cl - $ncl, 2),
            'accumulated_depreciation' => round($this->accumulatedDepreciation, 2),
            'accumulated_impairment' => round($this->accumulatedImpairment, 2),
            'fixed_asset_cost' => round($this->fixedAssetCost, 2),
        ];
    }

    private function approvedAdjustments(): Collection
    {
        return ValuationAdjustment::query()
            ->where('status', 'approved')
            ->whereDate('effective_date', '<=', $this->asOf)
            // A branch view uses that branch's adjustments; the consolidated view uses all of them.
            ->when($this->companyId, fn ($q) => $q->where('company_id', $this->companyId))
            ->orderBy('effective_date')
            ->get(['id', 'reference', 'company_id', 'side', 'line_key', 'description', 'effective_date', 'book_amount', 'adjusted_amount', 'basis', 'evidence_reference'])
            ->filter(fn ($a) => isset(self::LINES[$a->line_key]));
    }

    private function adjustedTotals(array $totals, Collection $adjustments): array
    {
        $byGroup = array_fill_keys(array_keys(self::GROUPS), 0.0);
        foreach ($adjustments as $adjustment) {
            $byGroup[self::LINES[$adjustment->line_key][0]] += $adjustment->difference;
        }

        $ca = round($totals['current_assets'] + $byGroup['current_asset'], 2);
        $nca = round($totals['non_current_assets'] + $byGroup['non_current_asset'], 2);
        $cl = round($totals['current_liabilities'] + $byGroup['current_liability'], 2);
        $ncl = round($totals['non_current_liabilities'] + $byGroup['non_current_liability'], 2);

        return [
            'current_assets' => $ca,
            'non_current_assets' => $nca,
            'total_assets' => round($ca + $nca, 2),
            'current_liabilities' => $cl,
            'non_current_liabilities' => $ncl,
            'total_liabilities' => round($cl + $ncl, 2),
            'net_asset_value' => round($ca + $nca - $cl - $ncl, 2),
            'asset_adjustments' => round($byGroup['current_asset'] + $byGroup['non_current_asset'], 2),
            'liability_adjustments' => round($byGroup['current_liability'] + $byGroup['non_current_liability'], 2),
            'adjustments_total' => round($byGroup['current_asset'] + $byGroup['non_current_asset'] - $byGroup['current_liability'] - $byGroup['non_current_liability'], 2),
        ];
    }

    /** Ratios are null when undefined (zero denominator) or not meaningful (negative equity). */
    public function ratios(array $t): array
    {
        $equity = $t['net_asset_value'];
        $ta = $t['total_assets'];
        $cl = $t['current_liabilities'];

        return [
            'current_ratio' => $cl > 0 ? round($t['current_assets'] / $cl, 2) : null,
            'debt_to_assets' => $ta > 0 ? round($t['total_liabilities'] / $ta * 100, 2) : null,
            'debt_to_equity' => $equity > 0 ? round($t['total_liabilities'] / $equity, 2) : null,
            'working_capital' => round($t['current_assets'] - $cl, 2),
            'equity_ratio' => $ta > 0 ? round($equity / $ta * 100, 2) : null,
            'equity' => round($equity, 2),
            'negative_equity' => $equity < 0,
        ];
    }

    // ---------------------------------------------------------------------
    // Helpers
    // ---------------------------------------------------------------------

    private function reset(Carbon $asOf, ?int $companyId): void
    {
        $this->asOf = $asOf->copy()->startOfDay();
        $this->companyId = $companyId ?: null;
        $this->isCurrent = $this->asOf->gte(now()->startOfDay());
        $this->parts = [];
        $this->warnings = [];
        $this->exclusions = [];
        $this->reconciliation = [];
        $this->accumulatedDepreciation = 0.0;
        $this->accumulatedImpairment = 0.0;
        $this->fixedAssetCost = 0.0;

        if ($this->asOf->gt(now()->startOfDay())) {
            $this->warnings[] = ['level' => 'warning', 'message' => 'The valuation date is in the future; current balances are used.'];
        }
    }

    private function noteUnallocated(string $what, int $count): void
    {
        if ($count > 0) {
            $this->warnings[] = [
                'level' => 'warning',
                'message' => "{$count} {$what} have no branch set and are only included in the consolidated (all branches) valuation.",
            ];
        }
    }

    private function add(string $line, ?float $amount, string $status, string $source, ?string $note = null): void
    {
        $this->parts[$line][] = compact('amount', 'status', 'source', 'note');
    }

    private function reconcile(string $label, string $sourceLabel, float $sourceValue, string $checkLabel, float $checkValue): void
    {
        $difference = round($sourceValue - $checkValue, 2);
        $this->reconciliation[] = [
            'label' => $label,
            'used' => ['label' => $sourceLabel, 'amount' => $sourceValue],
            'check' => ['label' => $checkLabel, 'amount' => $checkValue],
            'difference' => $difference,
            'reconciled' => abs($difference) < 1,
        ];
        if (abs($difference) >= 1) {
            $this->warnings[] = [
                'level' => 'warning',
                'message' => sprintf('%s do not reconcile: %s Rs. %s vs %s Rs. %s. The valuation uses %s; only one figure is counted.', $label, $sourceLabel, number_format($sourceValue, 2), $checkLabel, number_format($checkValue, 2), $sourceLabel),
            ];
        }
    }
}
