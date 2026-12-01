<?php

namespace Tests\Feature;

use App\Models\Permission;
use App\Models\Role;
use App\Models\User;
use App\Models\ValuationAdjustment;
use App\Models\ValuationSnapshot;
use App\Services\ValuationService;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Laravel\Sanctum\Sanctum;
use LogicException;
use Tests\Concerns\BuildsValuationSchema;
use Tests\TestCase;

class CompanyValuationTest extends TestCase
{
    use BuildsValuationSchema;

    private int $main;
    private int $branch;

    protected function setUp(): void
    {
        parent::setUp();
        Carbon::setTestNow('2026-11-28 10:00:00');
        $this->buildValuationSchema();

        $this->main = DB::table('companies')->insertGetId(['name' => 'Main Factory', 'current_cash_balance' => 100000, 'current_bank_balance' => 999999, 'current_cheque_balance' => 20000]);
        $this->branch = DB::table('companies')->insertGetId(['name' => 'Kandy Branch', 'current_cash_balance' => 30000, 'current_bank_balance' => 0, 'current_cheque_balance' => 0]);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function valuation(?string $date = null, ?int $companyId = null): array
    {
        return app(ValuationService::class)->value(Carbon::parse($date ?? '2026-11-28'), $companyId);
    }

    private function line(array $v, string $key): array
    {
        return collect($v['lines'])->firstWhere('key', $key);
    }

    private function seedBooks(): void
    {
        // Bank account detail exists: company total (999,999) must NOT also be counted.
        DB::table('company_bank_accounts')->insert(['company_id' => $this->main, 'current_balance' => 400000]);
        DB::table('petty_cash_transactions')->insert([
            ['date' => '2026-11-01', 'type' => 'in', 'amount' => 10000],
            ['date' => '2026-11-20', 'type' => 'out', 'amount' => 2500],
        ]);
        DB::table('inventory_items')->insert([
            ['type' => 'raw_material', 'current_stock' => 100, 'purchase_price' => 50, 'unit_price' => 0],
            ['type' => 'finished_good', 'current_stock' => 10, 'purchase_price' => 0, 'unit_price' => 300],
        ]);
        DB::table('distribution_invoices')->insert([
            ['invoice_date' => '2026-11-10', 'total' => 80000, 'paid_amount' => 30000, 'status' => 'partial', 'is_dispatch_order' => false],
            ['invoice_date' => '2026-11-11', 'total' => 50000, 'paid_amount' => 0, 'status' => 'pending', 'is_dispatch_order' => true], // DO: not a receivable
        ]);
        DB::table('goods_received_notes')->insert([
            ['grn_number' => 'GRN-001', 'received_date' => '2026-11-05', 'status' => 'approved', 'net_amount' => 60000, 'paid_amount' => 10000, 'payment_company_id' => $this->main],
        ]);
        DB::table('assets')->insert([
            'asset_code' => 'AST00001', 'name' => 'Mixer', 'category' => 'Plant & Machinery', 'company_id' => $this->main,
            'purchase_date' => '2026-01-01', 'purchase_cost' => 1500000, 'useful_life_years' => 10, 'residual_value' => 100000,
            'book_value' => 1383333.33, 'accumulated_depreciation' => 116666.67, 'depreciated_to' => '2026-11-01',
        ]);
    }

    public function test_book_value_method_totals_and_net_asset_value(): void
    {
        $this->seedBooks();
        DB::table('liabilities')->insert([
            'liability_code' => 'LIB00001', 'name' => 'Machinery loan', 'classification' => 'non_current', 'category' => 'Machinery finance',
            'company_id' => $this->main, 'original_amount' => 600000, 'start_date' => '2026-06-01', 'first_payment_date' => '2026-07-01', 'outstanding_balance' => 500000,
        ]);
        $liabilityId = DB::getPdo()->lastInsertId();
        // 200,000 of principal falls due within 12 months; the rest later.
        DB::table('liability_instalments')->insert([
            ['liability_id' => $liabilityId, 'instalment_no' => 1, 'due_date' => '2027-06-01', 'opening_balance' => 500000, 'principal_due' => 200000],
            ['liability_id' => $liabilityId, 'instalment_no' => 2, 'due_date' => '2028-06-01', 'opening_balance' => 300000, 'principal_due' => 300000],
        ]);

        $v = $this->valuation();

        $this->assertSame(130000.0 + 7500.0, $this->line($v, 'cash_in_hand')['amount']); // 100k + 30k + petty 7.5k
        $this->assertSame(400000.0, $this->line($v, 'bank_balances')['amount']);
        $this->assertSame(5000.0, $this->line($v, 'raw_materials')['amount']);
        $this->assertSame(3000.0, $this->line($v, 'finished_goods')['amount']);
        $this->assertSame(50000.0, $this->line($v, 'receivables')['amount']);
        $this->assertSame(1383333.33, $this->line($v, 'plant_machinery')['amount']);
        $this->assertSame(50000.0, $this->line($v, 'grn_payables')['amount']);
        $this->assertSame(200000.0, $this->line($v, 'current_portion_long_term')['amount']);
        $this->assertSame(300000.0, $this->line($v, 'machinery_finance')['amount']);

        $t = $v['totals'];
        $this->assertSame(round(137500 + 400000 + 20000 + 5000 + 3000 + 50000, 2), $t['current_assets']);
        $this->assertSame(1383333.33, $t['non_current_assets']);
        $this->assertSame(250000.0, $t['current_liabilities']);
        $this->assertSame(300000.0, $t['non_current_liabilities']);
        $this->assertSame(round($t['total_assets'] - $t['total_liabilities'], 2), $t['net_asset_value']);
        $this->assertSame(116666.67, $t['accumulated_depreciation']);
    }

    public function test_unavailable_data_is_not_treated_as_zero(): void
    {
        $this->seedBooks();
        DB::table('production_orders')->insert(['started_at' => '2026-11-20 08:00:00']);

        $past = $this->valuation('2026-06-30');
        $this->assertNull($this->line($past, 'bank_balances')['amount']);
        $this->assertSame('unavailable', $this->line($past, 'bank_balances')['status']);
        $this->assertSame('unavailable', $this->line($past, 'raw_materials')['status']);
        $this->assertFalse($past['is_complete']);

        $today = $this->valuation();
        $this->assertNull($this->line($today, 'work_in_progress')['amount']);
        $this->assertSame('unavailable', $this->line($today, 'work_in_progress')['status']);
    }

    public function test_duplicate_liabilities_are_counted_once(): void
    {
        $this->seedBooks();
        DB::table('suppliers')->insert(['outstanding_balance' => 50000]); // reconciliation only, never added
        // Manual register entry for the same GRN must be excluded.
        DB::table('liabilities')->insert([
            'liability_code' => 'LIB00009', 'name' => 'GRN-001 owed', 'classification' => 'current', 'category' => 'Supplier outstanding payments',
            'reference' => 'GRN-001', 'company_id' => $this->main, 'original_amount' => 50000, 'start_date' => '2026-11-05',
            'first_payment_date' => '2026-12-05', 'outstanding_balance' => 50000,
        ]);

        $v = $this->valuation();

        $this->assertSame(50000.0, $this->line($v, 'grn_payables')['amount']);
        $this->assertSame(0.0, $this->line($v, 'supplier_payables')['amount']);
        $this->assertSame(50000.0, $v['totals']['current_liabilities']);
        $this->assertCount(1, $v['exclusions']);
        $this->assertTrue($v['reconciliation'][1]['reconciled'] ?? collect($v['reconciliation'])->firstWhere('label', 'Supplier payables')['reconciled']);
    }

    public function test_only_approved_adjustments_change_adjusted_nav_and_never_book_values(): void
    {
        $this->seedBooks();
        $book = $this->valuation()['totals'];

        foreach ([['approved', 2000000], ['pending', 9000000], ['rejected', 9000000]] as $i => [$status, $value]) {
            ValuationAdjustment::create([
                'reference' => "ADJ-{$i}", 'company_id' => $this->main, 'side' => 'asset', 'line_key' => 'plant_machinery',
                'description' => 'Mixer market value', 'effective_date' => '2026-11-01', 'book_amount' => 1383333.33,
                'adjusted_amount' => $value, 'basis' => 'Valuer report', 'status' => $status,
            ]);
        }

        $v = $this->valuation();
        $this->assertEquals($book, $v['totals'], 'Book values must not change');
        $this->assertSame(616666.67, $v['adjusted']['adjustments_total']);
        $this->assertSame(round($book['net_asset_value'] + 616666.67, 2), $v['adjusted']['net_asset_value']);
        $this->assertSame(1383333.33, (float) DB::table('assets')->value('book_value'));
    }

    public function test_ratios_handle_zero_denominators_and_negative_equity(): void
    {
        $service = app(ValuationService::class);

        $empty = $service->ratios(['current_assets' => 0, 'current_liabilities' => 0, 'total_assets' => 0, 'total_liabilities' => 0, 'net_asset_value' => 0]);
        $this->assertNull($empty['current_ratio']);
        $this->assertNull($empty['debt_to_assets']);
        $this->assertNull($empty['debt_to_equity']);
        $this->assertNull($empty['equity_ratio']);

        $negative = $service->ratios(['current_assets' => 100, 'current_liabilities' => 200, 'total_assets' => 100, 'total_liabilities' => 300, 'net_asset_value' => -200]);
        $this->assertNull($negative['debt_to_equity']);
        $this->assertTrue($negative['negative_equity']);
        $this->assertSame(0.5, $negative['current_ratio']);
        $this->assertSame(300.0, $negative['debt_to_assets']);
        $this->assertSame(-100.0, $negative['working_capital']);
    }

    public function test_snapshot_is_frozen_when_balances_change(): void
    {
        $this->seedBooks();
        Sanctum::actingAs($this->admin());

        $response = $this->postJson('/api/valuation/snapshots', ['as_of' => '2026-11-28', 'method' => 'book_value'])->assertCreated();
        $snapshot = ValuationSnapshot::findOrFail($response->json('data.id'));
        $navAtSnapshot = (float) $snapshot->net_asset_value;

        DB::table('companies')->where('id', $this->main)->update(['current_cash_balance' => 5000000]);

        $this->assertSame($navAtSnapshot, (float) $snapshot->fresh()->net_asset_value);
        $this->assertNotSame($navAtSnapshot, $this->valuation()['totals']['net_asset_value']);

        $this->expectException(LogicException::class);
        $snapshot->update(['notes' => 'tampered']);
    }

    public function test_branch_users_only_see_their_own_branch(): void
    {
        $this->seedBooks();
        DB::table('assets')->insert([
            'asset_code' => 'AST00002', 'name' => 'Kandy van', 'category' => 'Motor Vehicles', 'company_id' => $this->branch,
            'purchase_date' => '2026-02-01', 'purchase_cost' => 800000, 'useful_life_years' => 5, 'book_value' => 800000,
        ]);
        $user = $this->employeeWith(['valuation.view', 'valuation.view_details'], $this->branch);
        Sanctum::actingAs($user);

        // Asking for the main factory still returns the user's branch.
        $res = $this->getJson("/api/valuation?company_id={$this->main}")->assertOk();
        $this->assertSame($this->branch, $res->json('data.company_id'));
        $this->assertSame(800000.0, (float) $res->json('data.totals.non_current_assets'));
        $this->assertSame(30000.0, (float) collect($res->json('data.lines'))->firstWhere('key', 'cash_in_hand')['amount']);

        $other = ValuationSnapshot::create([
            'reference' => 'VAL-X', 'company_id' => $this->main, 'valuation_date' => '2026-11-01', 'method' => 'book_value',
            'current_assets' => 0, 'non_current_assets' => 0, 'current_liabilities' => 0, 'non_current_liabilities' => 0,
            'total_assets' => 0, 'total_liabilities' => 0, 'net_asset_value' => 0, 'adjusted_net_asset_value' => 0, 'breakdown' => [],
        ]);
        $this->getJson("/api/valuation/snapshots/{$other->id}")->assertForbidden();
    }

    public function test_permissions_are_enforced(): void
    {
        Sanctum::actingAs($this->employeeWith([]));
        $this->getJson('/api/valuation')->assertForbidden();

        $viewer = $this->employeeWith(['valuation.view']);
        Sanctum::actingAs($viewer);
        $res = $this->getJson('/api/valuation')->assertOk();
        $this->assertTrue($res->json('data.details_hidden'));
        $this->assertSame([], $res->json('data.lines'));
        $this->postJson('/api/valuation/snapshots', ['as_of' => '2026-11-28', 'method' => 'book_value'])->assertForbidden();
        $this->getJson('/api/valuation/report?type=company_valuation')->assertForbidden();
    }

    public function test_adjusters_cannot_approve_their_own_adjustments(): void
    {
        $user = $this->employeeWith(['valuation.view', 'valuation.adjust', 'valuation.approve']);
        Sanctum::actingAs($user);

        $id = $this->postJson('/api/valuation/adjustments', [
            'line_key' => 'land', 'description' => 'Land at market value', 'effective_date' => '2026-11-01',
            'book_amount' => 1000000, 'adjusted_amount' => 3000000, 'basis' => 'Valuer report', 'evidence_reference' => 'VR-22',
        ])->assertCreated()->json('data.id');

        $this->postJson("/api/valuation/adjustments/{$id}/review", ['decision' => 'approved'])->assertStatus(422);

        Sanctum::actingAs($this->employeeWith(['valuation.view', 'valuation.approve']));
        $this->postJson("/api/valuation/adjustments/{$id}/review", ['decision' => 'approved'])->assertOk();
        $this->assertSame('approved', ValuationAdjustment::find($id)->status);
        $this->assertSame(2, DB::table('valuation_audit_logs')->count()); // created + approved
    }

    // ------------------------------------------------------------------

    private function admin(): User
    {
        return User::create(['name' => 'Admin', 'email' => 'admin@example.test', 'password' => Hash::make('x'), 'role' => 'Super Admin']);
    }

    private function employeeWith(array $permissions, ?int $branchId = null): User
    {
        static $n = 0;
        $n++;
        $user = User::create(['name' => "Employee {$n}", 'email' => "e{$n}@example.test", 'password' => Hash::make('x'), 'employee_id' => $n, 'branch_id' => $branchId]);
        $role = Role::create(['name' => "Role {$n}"]);
        foreach ($permissions as $name) {
            $permission = Permission::firstOrCreate(['name' => $name], ['module' => 'valuation']);
            DB::table('role_permissions')->insert(['role_id' => $role->id, 'permission_id' => $permission->id]);
        }
        DB::table('user_roles')->insert(['user_id' => $user->id, 'role_id' => $role->id]);

        return $user;
    }
}
