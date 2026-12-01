<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Validator;
use Laravel\Sanctum\Sanctum;
use Tests\Concerns\BuildsValuationSchema;
use Tests\TestCase;

/** Production hardening: removed public routes, sign-in lockout, access policy, session timeout, passwords. */
class SecurityHardeningTest extends TestCase
{
    use BuildsValuationSchema;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildValuationSchema();
        Schema::create('system_settings', function (Blueprint $t) {
            $t->id();
            $t->string('key')->unique();
            $t->text('value')->nullable();
            $t->timestamps();
        });
        \App\Support\SecurityPolicy::forget();
    }

    private function employee(string $role): User
    {
        static $n = 100;
        $n++;

        return User::create(['name' => "{$role} {$n}", 'email' => "u{$n}@example.test", 'password' => Hash::make('Secret#123'), 'role' => $role, 'employee_id' => $n]);
    }

    public function test_public_user_list_and_sign_up_are_gone(): void
    {
        $this->getJson('/api/users')->assertNotFound();
        $this->postJson('/api/register', ['name' => 'x', 'email' => 'x@example.test', 'password' => 'whatever1'])->assertNotFound();
    }

    public function test_sign_in_locks_after_too_many_wrong_passwords(): void
    {
        $user = $this->employee('Accountant');
        for ($i = 1; $i <= 5; $i++) {
            $this->postJson('/api/login', ['email' => $user->email, 'password' => 'wrong'])->assertStatus(422);
        }
        // Even the right password is refused while locked.
        $this->postJson('/api/login', ['email' => $user->email, 'password' => 'Secret#123'])
            ->assertStatus(429)
            ->assertJsonPath('errors.email.0', fn ($m) => str_contains($m, 'Too many failed sign-in attempts'));
    }

    public function test_correct_sign_in_works_and_returns_a_token(): void
    {
        $user = $this->employee('Accountant');
        $this->postJson('/api/login', ['email' => $user->email, 'password' => 'Secret#123'])
            ->assertOk()
            ->assertJsonStructure(['token', 'user', 'session_timeout_minutes']);
    }

    public function test_responses_carry_security_headers(): void
    {
        $this->getJson('/api/user')
            ->assertHeader('X-Content-Type-Options', 'nosniff')
            ->assertHeader('X-Frame-Options', 'SAMEORIGIN');
    }

    public function test_non_admins_cannot_manage_roles_or_reset_data(): void
    {
        Sanctum::actingAs($this->employee('Sales Ref'));
        $this->postJson('/api/roles', ['name' => 'Anything'])->assertForbidden();
        $this->postJson('/api/roles/assign-to-user', ['user_id' => 1, 'role_id' => 1])->assertForbidden();
        $this->postJson('/api/system/reset/sections/plan', ['sections' => [['key' => 'hrm']]])->assertForbidden();
    }

    public function test_no_one_can_create_an_admin_designation_without_being_admin(): void
    {
        Sanctum::actingAs($this->employee('HR Manager'));
        $this->postJson('/api/hr/designations', ['name' => 'System Admin'])
            ->assertForbidden()
            ->assertJsonPath('message', 'Only an administrator can create admin roles or designations.');
    }

    public function test_only_accounts_roles_can_move_money(): void
    {
        $companyId = DB::table('companies')->insertGetId(['name' => 'Main']);

        Sanctum::actingAs($this->employee('Sales Ref'));
        $this->putJson("/api/companies/{$companyId}", ['name' => 'Changed'])->assertForbidden();
        $this->postJson('/api/outlet-cash-drawer-transfers/1/accept')->assertForbidden();
    }

    public function test_a_locked_module_blocks_changes_and_payroll_reads(): void
    {
        $user = $this->employee('Sales Ref');
        DB::table('dashboard_widget_permissions')->insert([
            ['user_id' => $user->id, 'widget_key' => 'hrm', 'is_visible' => false],
            ['user_id' => $user->id, 'widget_key' => '__widget_controls_lock__', 'is_visible' => true],
        ]);
        Sanctum::actingAs($user);

        $this->postJson('/api/hr/departments', ['name' => 'X'])->assertForbidden();
        $this->getJson('/api/hr/payrolls')->assertForbidden();
    }

    public function test_an_idle_sign_in_expires(): void
    {
        $user = User::create(['name' => 'Owner', 'email' => 'owner@example.test', 'password' => Hash::make('Secret#123')]);
        $plain = $user->createToken('t')->plainTextToken;
        [$id] = explode('|', $plain);

        $this->withToken($plain)->getJson('/api/user')->assertOk();

        DB::table('personal_access_tokens')->where('id', $id)->update(['last_used_at' => now()->subMinutes(121)]);
        app('auth')->forgetGuards();
        $this->withToken($plain)->getJson('/api/user')->assertUnauthorized();
        $this->assertDatabaseMissing('personal_access_tokens', ['id' => $id]);
    }

    public function test_strong_password_rule(): void
    {
        $rules = ['password' => \App\Support\SecurityPolicy::passwordRules()];
        $this->assertTrue(Validator::make(['password' => 'password1'], $rules)->fails());
        $this->assertTrue(Validator::make(['password' => 'Ceyl0ne!Erp'], $rules)->passes());
    }
}
