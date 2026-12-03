<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Bank ledger and bank reconciliation.
 *
 * Bank balances are changed in many places (GRN payments, cheques, customer transfers, advances,
 * manual edits), some through raw queries. Database triggers on company_bank_accounts write one
 * ledger line for every change, so the book side of a reconciliation is complete. Each API request
 * sets @erp_context (what was done, by whom), which becomes the line's description.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('bank_reconciliations')) {
            Schema::create('bank_reconciliations', function (Blueprint $t) {
                $t->id();
                $t->foreignId('company_bank_account_id')->constrained('company_bank_accounts')->cascadeOnDelete();
                $t->date('statement_date');
                $t->decimal('statement_balance', 15, 2);
                $t->decimal('book_balance', 15, 2);
                $t->decimal('deposits_in_transit', 15, 2)->default(0);
                $t->decimal('outstanding_payments', 15, 2)->default(0);
                $t->decimal('difference', 15, 2)->default(0);
                $t->unsignedInteger('cleared_count')->default(0);
                $t->text('notes')->nullable();
                $t->foreignId('reconciled_by')->nullable()->constrained('users')->nullOnDelete();
                $t->timestamps();
                $t->index(['company_bank_account_id', 'statement_date'], 'bank_rec_account_date_idx');
            });
        }

        if (!Schema::hasTable('bank_ledger_entries')) {
            Schema::create('bank_ledger_entries', function (Blueprint $t) {
                $t->id();
                $t->foreignId('company_bank_account_id')->constrained('company_bank_accounts')->cascadeOnDelete();
                $t->dateTime('entry_date');
                $t->decimal('amount', 15, 2);           // + money in, − money out
                $t->decimal('balance_after', 15, 2);
                $t->string('description', 500)->nullable();
                $t->string('source', 40)->default('system'); // system | opening | bank_charge | bank_interest | bank_adjustment
                $t->unsignedBigInteger('user_id')->nullable();
                $t->foreignId('bank_reconciliation_id')->nullable()->constrained('bank_reconciliations')->nullOnDelete();
                $t->date('cleared_date')->nullable();
                $t->timestamp('created_at')->useCurrent();
                $t->index(['company_bank_account_id', 'entry_date'], 'bank_ledger_account_date_idx');
                $t->index(['company_bank_account_id', 'bank_reconciliation_id'], 'bank_ledger_account_rec_idx');
            });
        }

        // Starting point: today's balance of each existing account, treated as agreed with the bank.
        $now = now();
        foreach (DB::table('company_bank_accounts')->get(['id', 'current_balance']) as $acc) {
            if (!DB::table('bank_ledger_entries')->where('company_bank_account_id', $acc->id)->exists()) {
                DB::table('bank_ledger_entries')->insert([
                    'company_bank_account_id' => $acc->id,
                    'entry_date' => $now,
                    'amount' => (float) $acc->current_balance,
                    'balance_after' => (float) $acc->current_balance,
                    'description' => 'Opening balance when the bank ledger started',
                    'source' => 'opening',
                    'cleared_date' => $now->toDateString(),
                    'created_at' => $now,
                ]);
            }
        }

        if (DB::getDriverName() !== 'mysql') {
            return; // the in-memory test database has no triggers; tests write ledger lines directly
        }

        DB::unprepared('DROP TRIGGER IF EXISTS bank_ledger_after_update');
        DB::unprepared('DROP TRIGGER IF EXISTS bank_ledger_after_insert');
        DB::unprepared(<<<'SQL'
CREATE TRIGGER bank_ledger_after_update AFTER UPDATE ON company_bank_accounts
FOR EACH ROW
BEGIN
    IF NOT (NEW.current_balance <=> OLD.current_balance) THEN
        INSERT INTO bank_ledger_entries (company_bank_account_id, entry_date, amount, balance_after, description, source, user_id, created_at)
        VALUES (NEW.id, NOW(), NEW.current_balance - OLD.current_balance, NEW.current_balance,
                LEFT(COALESCE(@erp_context, 'Balance changed outside the app'), 500),
                COALESCE(@erp_source, 'system'), @erp_user_id, NOW());
    END IF;
END
SQL);
        DB::unprepared(<<<'SQL'
CREATE TRIGGER bank_ledger_after_insert AFTER INSERT ON company_bank_accounts
FOR EACH ROW
BEGIN
    INSERT INTO bank_ledger_entries (company_bank_account_id, entry_date, amount, balance_after, description, source, user_id, cleared_date, created_at)
    VALUES (NEW.id, NOW(), COALESCE(NEW.current_balance, 0), COALESCE(NEW.current_balance, 0),
            'Opening balance when the account was added', 'opening', @erp_user_id, CURDATE(), NOW());
END
SQL);
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'mysql') {
            DB::unprepared('DROP TRIGGER IF EXISTS bank_ledger_after_update');
            DB::unprepared('DROP TRIGGER IF EXISTS bank_ledger_after_insert');
        }
        Schema::dropIfExists('bank_ledger_entries');
        Schema::dropIfExists('bank_reconciliations');
    }
};
