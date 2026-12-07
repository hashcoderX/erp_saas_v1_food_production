<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\Assistant\ErpTools;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schema;
use Tests\Concerns\BuildsValuationSchema;
use Tests\TestCase;

/**
 * The assistant's data lookups: each user sees only what their screens allow, and only within their branch.
 */
class AssistantToolsTest extends TestCase
{
    use BuildsValuationSchema;

    private const HR_TOOLS = ['find_employees', 'attendance', 'leaves', 'payroll'];

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildValuationSchema();

        Schema::dropIfExists('employees');
        Schema::dropIfExists('departments');
        Schema::create('employees', function (Blueprint $t) {
            $t->id();
            $t->foreignId('branch_id')->nullable();
            $t->string('employee_code');
            $t->string('first_name');
            $t->string('last_name')->nullable();
            $t->string('employee_nic')->nullable();
            $t->string('email')->nullable();
            $t->string('mobile')->nullable();
            $t->foreignId('department_id')->nullable();
            $t->foreignId('designation_id')->nullable();
            $t->foreignId('reporting_person_id')->nullable();
            $t->date('join_date')->nullable();
            $t->decimal('basic_salary', 15, 2)->default(0);
            $t->string('employee_type')->nullable();
            $t->string('status')->default('active');
            $t->date('resigned_at')->nullable();
            $t->softDeletes();
            $t->timestamps();
        });
        Schema::create('departments', function (Blueprint $t) {
            $t->id();
            $t->string('name');
        });
        Schema::create('designations', function (Blueprint $t) {
            $t->id();
            $t->string('name');
        });

        DB::table('companies')->insert([['id' => 1, 'name' => 'Head Office'], ['id' => 2, 'name' => 'Kandy Branch']]);
        DB::table('departments')->insert(['id' => 1, 'name' => 'Production']);
        DB::table('employees')->insert([
            ['id' => 1, 'branch_id' => 1, 'employee_code' => 'EMP0001', 'first_name' => 'Nimal', 'last_name' => 'Perera', 'employee_nic' => '901234567V', 'department_id' => 1, 'basic_salary' => 85000, 'status' => 'active'],
            ['id' => 2, 'branch_id' => 2, 'employee_code' => 'EMP0002', 'first_name' => 'Kamal', 'last_name' => 'Silva', 'employee_nic' => '881234567V', 'department_id' => 1, 'basic_salary' => 60000, 'status' => 'active'],
            ['id' => 3, 'branch_id' => 1, 'employee_code' => 'EMP0003', 'first_name' => 'Sunil', 'last_name' => 'Fernando', 'employee_nic' => null, 'department_id' => null, 'basic_salary' => 50000, 'status' => 'resigned'],
        ]);
    }

    private function user(string $role, ?int $employeeId, ?int $branchId = null): User
    {
        return User::create([
            'name' => $role, 'email' => strtolower(str_replace(' ', '', $role)) . $employeeId . '@example.test',
            'password' => Hash::make('Secret#2026'), 'role' => $role, 'employee_id' => $employeeId, 'branch_id' => $branchId,
        ]);
    }

    public function test_each_role_gets_only_the_lookups_its_screens_allow(): void
    {
        $admin = $this->user('Super Admin', null);
        $hr = $this->user('HR Executive', 1, 1);
        $salesRef = $this->user('Sales Ref', 2, 2);
        $cashier = $this->user('outlet_user', null);

        $this->assertContains('payroll', (new ErpTools($admin))->allowed());
        $this->assertContains('cash_and_bank', (new ErpTools($admin))->allowed());
        $this->assertContains('payroll', (new ErpTools($hr))->allowed());

        // Pay is for HR, managers and admins only.
        $this->assertNotContains('payroll', (new ErpTools($salesRef))->allowed());
        $this->assertContains('find_employees', (new ErpTools($salesRef))->allowed());

        // Outlet POS logins work in the POS only.
        $this->assertSame([], (new ErpTools($cashier))->allowed());
        $this->assertSame([], (new ErpTools($cashier))->definitions());

        // An administrator hides and locks HRM for the sales ref: every HR lookup goes, the rest stays.
        DB::table('dashboard_widget_permissions')->insert([
            ['user_id' => $salesRef->id, 'widget_key' => 'hrm', 'is_visible' => false],
            ['user_id' => $salesRef->id, 'widget_key' => '__widget_controls_lock__', 'is_visible' => true],
        ]);
        $allowed = (new ErpTools($salesRef))->allowed();
        $this->assertSame([], array_intersect(self::HR_TOOLS, $allowed));
        $this->assertContains('stock_items', $allowed);

        [$out, $isError] = (new ErpTools($salesRef))->run('find_employees', []);
        $this->assertTrue($isError);
        $this->assertStringNotContainsString('Nimal', $out);
    }

    public function test_employee_lookup_stays_in_the_users_branch_and_leaves_out_personal_fields(): void
    {
        [$out, $isError] = (new ErpTools($this->user('HR Executive', 1, 1)))->run('find_employees', []);
        $this->assertFalse($isError);
        $data = json_decode($out, true);

        // Branch 1, active only: Nimal. Kamal is in another branch and Sunil has resigned.
        $this->assertSame(1, $data['total_matching']);
        $this->assertSame(['EMP0001'], array_column($data['employees'], 'code'));
        $this->assertSame('Nimal Perera', $data['employees'][0]['name']);
        $this->assertStringNotContainsString('901234567V', $out);
        $this->assertStringNotContainsString('85000', $out);

        // An administrator sees every branch, and can ask for resigned staff.
        $admin = new ErpTools($this->user('Super Admin', null));
        $this->assertSame(2, json_decode($admin->run('find_employees', [])[0], true)['total_matching']);
        $resigned = json_decode($admin->run('find_employees', ['status' => 'resigned'])[0], true);
        $this->assertSame(['EMP0003'], array_column($resigned['employees'], 'code'));
        $this->assertSame(['EMP0002'], array_column(json_decode($admin->run('find_employees', ['query' => 'kamal silva'])[0], true)['employees'], 'code'));
    }

    public function test_bad_input_comes_back_as_a_tool_error(): void
    {
        $tools = new ErpTools($this->user('Super Admin', null));

        [$out, $isError] = $tools->run('payroll', ['month' => 'December']);
        $this->assertTrue($isError);
        $this->assertStringContainsString('2026-12', $out);

        [, $isError] = $tools->run('attendance', ['date_from' => '2026-12-08', 'date_to' => '2026-12-01']);
        $this->assertTrue($isError);
    }
}
