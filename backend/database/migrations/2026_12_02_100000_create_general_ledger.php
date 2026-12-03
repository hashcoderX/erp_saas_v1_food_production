<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Double-entry general ledger.
 *
 *  gl_accounts       chart of accounts (system accounts have a system_key the posting rules use)
 *  gl_journals       one journal per business event; auto journals point at their source document
 *  gl_journal_lines  debit / credit lines; every journal balances
 *  gl_periods        closed months cannot be posted into
 *  gl_sync_state     how far the posting engine has read each source table
 *
 * Posted lines are never edited or deleted (database triggers refuse it). A correction is a reversal
 * journal plus a new journal, so the history of every figure stays visible.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('gl_accounts')) {
            Schema::create('gl_accounts', function (Blueprint $t) {
                $t->id();
                $t->string('code', 12)->unique();
                $t->string('name', 150);
                $t->enum('type', ['asset', 'liability', 'equity', 'income', 'expense']);
                $t->string('subtype', 40)->nullable();
                $t->string('system_key', 60)->nullable()->unique();
                $t->foreignId('company_bank_account_id')->nullable()->unique()->constrained('company_bank_accounts')->nullOnDelete();
                $t->foreignId('parent_id')->nullable()->constrained('gl_accounts')->nullOnDelete();
                $t->boolean('is_active')->default(true);
                $t->string('description', 255)->nullable();
                $t->timestamps();
            });
        }

        if (!Schema::hasTable('gl_journals')) {
            Schema::create('gl_journals', function (Blueprint $t) {
                $t->id();
                $t->string('journal_no', 20)->unique();
                $t->date('date');
                $t->enum('kind', ['auto', 'manual', 'reversal', 'opening']);
                $t->string('source_type', 40)->nullable();
                $t->unsignedBigInteger('source_id')->nullable();
                $t->string('source_ref', 80)->nullable();
                $t->string('description', 255);
                $t->decimal('total', 15, 2);
                $t->unsignedBigInteger('reverses_journal_id')->nullable();
                $t->unsignedBigInteger('reversed_by_journal_id')->nullable();
                $t->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
                $t->timestamp('created_at')->useCurrent();
                $t->index(['source_type', 'source_id'], 'gl_journals_source_idx');
                $t->index('date');
            });
        }

        if (!Schema::hasTable('gl_journal_lines')) {
            Schema::create('gl_journal_lines', function (Blueprint $t) {
                $t->id();
                $t->foreignId('gl_journal_id')->constrained('gl_journals')->restrictOnDelete();
                $t->foreignId('gl_account_id')->constrained('gl_accounts')->restrictOnDelete();
                $t->decimal('debit', 15, 2)->default(0);
                $t->decimal('credit', 15, 2)->default(0);
                $t->string('memo', 255)->nullable();
                $t->string('party_type', 20)->nullable();   // customer | supplier | employee
                $t->unsignedBigInteger('party_id')->nullable();
                $t->index(['gl_account_id', 'gl_journal_id'], 'gl_lines_account_idx');
                $t->index(['party_type', 'party_id'], 'gl_lines_party_idx');
            });
        }

        if (!Schema::hasTable('gl_periods')) {
            Schema::create('gl_periods', function (Blueprint $t) {
                $t->id();
                $t->char('period', 7)->unique();   // YYYY-MM
                $t->timestamp('closed_at')->nullable();
                $t->foreignId('closed_by')->nullable()->constrained('users')->nullOnDelete();
                $t->string('notes', 255)->nullable();
                $t->timestamps();
            });
        }

        if (!Schema::hasTable('gl_sync_state')) {
            Schema::create('gl_sync_state', function (Blueprint $t) {
                $t->string('source_type', 40)->primary();
                $t->timestamp('last_seen_at')->nullable();
                $t->unsignedBigInteger('last_id')->default(0);
                $t->timestamp('synced_at')->nullable();
            });
        }

        $this->seedChart();

        if (DB::getDriverName() !== 'mysql') {
            return;
        }

        // Posted figures cannot be changed or removed, by the app or by hand.
        DB::unprepared('DROP TRIGGER IF EXISTS gl_lines_no_update');
        DB::unprepared('DROP TRIGGER IF EXISTS gl_lines_no_delete');
        DB::unprepared('DROP TRIGGER IF EXISTS gl_journals_no_change');
        DB::unprepared('DROP TRIGGER IF EXISTS gl_journals_no_delete');
        DB::unprepared("CREATE TRIGGER gl_lines_no_update BEFORE UPDATE ON gl_journal_lines FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Posted journal lines cannot be changed. Post a reversal instead.'");
        DB::unprepared("CREATE TRIGGER gl_lines_no_delete BEFORE DELETE ON gl_journal_lines FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Posted journal lines cannot be deleted. Post a reversal instead.'");
        DB::unprepared(<<<'SQL'
CREATE TRIGGER gl_journals_no_change BEFORE UPDATE ON gl_journals FOR EACH ROW
BEGIN
    IF NOT (NEW.date <=> OLD.date) OR NOT (NEW.total <=> OLD.total) OR NOT (NEW.kind <=> OLD.kind)
       OR NOT (NEW.source_type <=> OLD.source_type) OR NOT (NEW.source_id <=> OLD.source_id)
       OR NOT (NEW.journal_no <=> OLD.journal_no) OR NOT (NEW.reverses_journal_id <=> OLD.reverses_journal_id)
       OR (OLD.reversed_by_journal_id IS NOT NULL AND NOT (NEW.reversed_by_journal_id <=> OLD.reversed_by_journal_id)) THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Posted journals cannot be changed. Post a reversal instead.';
    END IF;
END
SQL);
        DB::unprepared("CREATE TRIGGER gl_journals_no_delete BEFORE DELETE ON gl_journals FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Posted journals cannot be deleted. Post a reversal instead.'");
    }

    /** A standard chart for a Sri Lankan manufacturer and distributor. Accounts can be added later. */
    private function seedChart(): void
    {
        $now = now();
        $accounts = [
            // code, name, type, subtype, system_key
            ['1000', 'Cash and bank', 'asset', 'group', null],
            ['1010', 'Main cash', 'asset', 'cash', 'main_cash'],
            ['1020', 'Bank accounts', 'asset', 'bank', 'bank_unspecified'],
            ['1030', 'Cheques in hand (received, not yet cleared)', 'asset', 'cash', 'cheques_in_hand'],
            ['1035', 'Cheque accounts', 'asset', 'bank', 'cheque_accounts'],
            ['1040', 'Cash with sales reps (collections not yet handed over)', 'asset', 'cash', 'cash_with_reps'],
            ['1050', 'Outlet cash drawers', 'asset', 'cash', 'outlet_drawers'],
            ['1060', 'Card and online collections in transit', 'asset', 'cash', 'card_in_transit'],
            ['1070', 'Petty cash', 'asset', 'cash', 'petty_cash'],
            ['1080', 'Delivery cash (route float)', 'asset', 'cash', 'delivery_cash'],
            ['1100', 'Trade receivables (customers)', 'asset', 'receivable', 'receivables'],
            ['1110', 'Advances and deposits paid', 'asset', 'receivable', 'advances_paid'],
            ['1200', 'Inventory - raw and packing materials', 'asset', 'inventory', 'inventory_raw'],
            ['1210', 'Inventory - finished goods', 'asset', 'inventory', 'inventory_finished'],
            ['1220', 'Work in progress', 'asset', 'inventory', 'wip'],
            ['1300', 'VAT recoverable (input VAT)', 'asset', 'tax', 'vat_input'],
            ['1500', 'Property, plant and equipment - cost', 'asset', 'fixed_asset', 'ppe_cost'],
            ['1510', 'Accumulated depreciation and impairment', 'asset', 'fixed_asset', 'ppe_depreciation'],

            ['2000', 'Trade payables (suppliers)', 'liability', 'payable', 'payables'],
            ['2010', 'Company cheques issued, not yet presented', 'liability', 'payable', 'cheques_issued'],
            ['2100', 'Salaries payable', 'liability', 'payable', 'salaries_payable'],
            ['2110', 'EPF payable (employee 8% + employer 12%)', 'liability', 'tax', 'epf_payable'],
            ['2120', 'ETF payable (3%)', 'liability', 'tax', 'etf_payable'],
            ['2130', 'APIT payable', 'liability', 'tax', 'apit_payable'],
            ['2140', 'Other payroll deductions payable', 'liability', 'payable', 'payroll_deductions'],
            ['2200', 'Customer advances received', 'liability', 'payable', 'customer_advances'],
            ['2300', 'Loans and borrowings - current', 'liability', 'loan', 'loans_current'],
            ['2310', 'Loans and borrowings - non-current', 'liability', 'loan', 'loans_non_current'],
            ['2400', 'VAT payable (output VAT)', 'liability', 'tax', 'vat_output'],
            ['2900', 'Suspense - to be classified', 'liability', 'suspense', 'suspense'],

            ['3000', "Owner's capital", 'equity', 'equity', 'capital'],
            ['3100', 'Retained earnings', 'equity', 'equity', 'retained_earnings'],
            ['3200', 'Opening balance equity', 'equity', 'equity', 'opening_equity'],

            ['4000', 'Sales - distribution', 'income', 'sales', 'sales_distribution'],
            ['4010', 'Sales - outlets', 'income', 'sales', 'sales_outlet'],
            ['4100', 'Sales discounts', 'income', 'contra_sales', 'sales_discounts'],
            ['4110', 'Sales returns', 'income', 'contra_sales', 'sales_returns'],
            ['4500', 'Other income', 'income', 'other_income', 'other_income'],
            ['4510', 'Bank interest received', 'income', 'other_income', 'bank_interest'],
            ['4520', 'Gain on disposal of assets', 'income', 'other_income', 'disposal_gain'],

            ['5000', 'Cost of goods sold', 'expense', 'cogs', 'cogs'],
            ['5010', 'Free issues and samples', 'expense', 'cogs', 'free_issues'],
            ['6000', 'Salaries and wages', 'expense', 'operating', 'salaries'],
            ['6010', 'Employer EPF contribution (12%)', 'expense', 'operating', 'epf_employer'],
            ['6020', 'Employer ETF contribution (3%)', 'expense', 'operating', 'etf_employer'],
            ['6100', 'Route and delivery expenses', 'expense', 'operating', 'route_expenses'],
            ['6200', 'Petty cash expenses', 'expense', 'operating', 'petty_expenses'],
            ['6300', 'Depreciation', 'expense', 'operating', 'depreciation'],
            ['6310', 'Impairment of assets', 'expense', 'operating', 'impairment'],
            ['6320', 'Loss on disposal of assets', 'expense', 'operating', 'disposal_loss'],
            ['6400', 'Bank charges', 'expense', 'operating', 'bank_charges'],
            ['6500', 'Other expenses (main account payments)', 'expense', 'operating', 'other_expenses'],
            ['7000', 'Interest and finance costs', 'expense', 'finance', 'finance_costs'],
        ];

        foreach ($accounts as [$code, $name, $type, $subtype, $key]) {
            if (DB::table('gl_accounts')->where('code', $code)->exists()) {
                continue;
            }
            DB::table('gl_accounts')->insert([
                'code' => $code, 'name' => $name, 'type' => $type, 'subtype' => $subtype, 'system_key' => $key,
                'is_active' => true, 'created_at' => $now, 'updated_at' => $now,
            ]);
        }
        $group = DB::table('gl_accounts')->where('code', '1000')->value('id');
        DB::table('gl_accounts')->whereIn('code', ['1010', '1020', '1030', '1035', '1040', '1050', '1060', '1070', '1080'])->update(['parent_id' => $group]);
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'mysql') {
            foreach (['gl_lines_no_update', 'gl_lines_no_delete', 'gl_journals_no_change', 'gl_journals_no_delete'] as $t) {
                DB::unprepared("DROP TRIGGER IF EXISTS {$t}");
            }
        }
        Schema::dropIfExists('gl_sync_state');
        Schema::dropIfExists('gl_periods');
        Schema::dropIfExists('gl_journal_lines');
        Schema::dropIfExists('gl_journals');
        Schema::dropIfExists('gl_accounts');
    }
};
