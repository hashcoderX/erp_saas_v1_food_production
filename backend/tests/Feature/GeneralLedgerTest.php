<?php

namespace Tests\Feature;

use App\Services\Ledger\Ledger;
use App\Services\Ledger\LedgerReports;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use RuntimeException;
use Tests\Concerns\BuildsValuationSchema;
use Tests\TestCase;

/** The double-entry rules every statement depends on. */
class GeneralLedgerTest extends TestCase
{
    use BuildsValuationSchema;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildValuationSchema();
        if (!Schema::hasTable('petty_cash_transactions')) {
            Schema::create('petty_cash_transactions', function (Blueprint $t) {
                $t->id();
                $t->date('date');
                $t->string('type');
                $t->decimal('amount', 15, 2);
                $t->string('reference')->nullable();
                $t->text('note')->nullable();
                $t->timestamps();
            });
        }
        foreach (['reference' => 'string', 'note' => 'text'] as $col => $type) {
            if (!Schema::hasColumn('petty_cash_transactions', $col)) {
                Schema::table('petty_cash_transactions', fn (Blueprint $t) => $t->{$type}($col)->nullable());
            }
        }
        (require base_path('database/migrations/2026_12_02_100000_create_general_ledger.php'))->up();
    }

    private function ledger(): Ledger
    {
        return app(Ledger::class);
    }

    private function balance(string $key): float
    {
        return round((float) DB::table('gl_journal_lines')->where('gl_account_id', $this->ledger()->account($key))->sum(DB::raw('debit - credit')), 2);
    }

    public function test_a_journal_that_does_not_balance_is_refused(): void
    {
        $this->expectException(RuntimeException::class);
        $this->ledger()->post(['date' => '2026-11-01', 'description' => 'Bad', 'lines' => [
            ['account' => 'main_cash', 'debit' => 100],
            ['account' => 'other_income', 'credit' => 90],
        ]]);
    }

    public function test_journals_are_numbered_without_gaps_and_reversal_restores_balances(): void
    {
        $id = $this->ledger()->post(['date' => '2026-11-01', 'description' => 'Opening cash', 'lines' => [
            ['account' => 'main_cash', 'debit' => 5000],
            ['account' => 'opening_equity', 'credit' => 5000],
        ]], 'opening');
        $this->assertSame('JV000001', DB::table('gl_journals')->where('id', $id)->value('journal_no'));
        $this->assertSame(5000.0, $this->balance('main_cash'));

        $rid = $this->ledger()->reverse($id, '2026-11-02', 'typing error');
        $this->assertSame('JV000002', DB::table('gl_journals')->where('id', $rid)->value('journal_no'));
        $this->assertSame(0.0, $this->balance('main_cash'));
        $this->assertSame($rid, (int) DB::table('gl_journals')->where('id', $id)->value('reversed_by_journal_id'));

        $this->expectException(RuntimeException::class);
        $this->ledger()->reverse($id); // a journal can only be reversed once
    }

    public function test_closed_months_cannot_be_posted_into(): void
    {
        DB::table('gl_periods')->insert(['period' => '2026-10', 'closed_at' => now()]);
        $this->expectException(RuntimeException::class);
        $this->ledger()->post(['date' => '2026-10-15', 'description' => 'Late', 'lines' => [
            ['account' => 'main_cash', 'debit' => 10],
            ['account' => 'other_income', 'credit' => 10],
        ]]);
    }

    public function test_documents_post_once_and_corrections_go_through_reversals(): void
    {
        $id = DB::table('petty_cash_transactions')->insertGetId(['date' => '2026-11-10', 'type' => 'out', 'amount' => 1200, 'note' => 'Tea', 'created_at' => now(), 'updated_at' => now()]);

        $this->assertSame('posted', $this->ledger()->sync('petty_cash', $id));
        $this->assertSame('unchanged', $this->ledger()->sync('petty_cash', $id));
        $this->assertSame(1200.0, $this->balance('petty_expenses'));

        DB::table('petty_cash_transactions')->where('id', $id)->update(['amount' => 1300]);
        $this->assertSame('corrected', $this->ledger()->sync('petty_cash', $id));
        $this->assertSame(1300.0, $this->balance('petty_expenses'));
        $this->assertSame(3, DB::table('gl_journals')->where('source_type', 'petty_cash')->count()); // original, reversal, new

        DB::table('petty_cash_transactions')->where('id', $id)->delete();
        $report = $this->ledger()->syncPending();
        $this->assertSame(1, $report['removed']);
        $this->assertSame(0.0, $this->balance('petty_expenses'));
    }

    public function test_trial_balance_balances_and_shows_profit(): void
    {
        DB::table('companies')->insert(['name' => 'Test Co', 'current_cash_balance' => 0]);
        DB::table('petty_cash_transactions')->insert([
            ['date' => '2026-11-10', 'type' => 'in', 'amount' => 5000, 'note' => 'Top-up', 'created_at' => now(), 'updated_at' => now()],
            ['date' => '2026-11-11', 'type' => 'out', 'amount' => 700, 'note' => 'Stationery', 'created_at' => now(), 'updated_at' => now()],
        ]);
        $this->ledger()->syncPending();

        $tb = app(LedgerReports::class)->trialBalance('2026-11-01', '2026-11-30');
        $this->assertTrue($tb['balanced']);
        $this->assertSame(-700.0, $tb['profit']['net']);
        $this->assertSame(4300.0, $this->balance('petty_cash'));
        $this->assertSame(-5000.0, $this->balance('main_cash')); // top-up taken from main cash
    }

    public function test_outlet_expenses_post_for_company_outlets_and_a_void_reverses_them(): void
    {
        (require base_path('database/migrations/2026_12_07_220000_create_outlet_expenses.php'))->up();
        $row = fn (array $x) => DB::table('outlet_expenses')->insertGetId($x + [
            'outlet_id' => 1, 'category' => 'rent', 'amount' => 45000, 'expense_date' => '2026-11-05', 'period' => '2026-11',
            'paid_from' => 'bank', 'business_model' => 'company_owned', 'status' => 'recorded', 'created_at' => now(), 'updated_at' => now(),
        ]);
        $rent = $row(['reference' => 'EXP-1']);
        $light = $row(['reference' => 'EXP-2', 'category' => 'electricity', 'amount' => 3200, 'paid_from' => 'drawer']);
        $franchise = $row(['reference' => 'EXP-3', 'business_model' => 'franchise']);

        $this->assertSame('posted', $this->ledger()->sync('outlet_expense', $rent));
        $this->assertSame('posted', $this->ledger()->sync('outlet_expense', $light));
        $this->assertSame('unchanged', $this->ledger()->sync('outlet_expense', $franchise)); // a franchise pays its own costs
        $this->assertSame(48200.0, $this->balance('outlet_expenses'));
        $this->assertSame(-45000.0, $this->balance('bank_unspecified'));
        $this->assertSame(-3200.0, $this->balance('outlet_drawers'));

        DB::table('outlet_expenses')->where('id', $light)->update(['status' => 'void']);
        $this->assertSame('removed', $this->ledger()->sync('outlet_expense', $light));
        $this->assertSame(45000.0, $this->balance('outlet_expenses'));
        $this->assertSame(0.0, $this->balance('outlet_drawers'));
    }
}
