<?php

namespace Tests\Feature;

use App\Models\User;
use App\Support\UserAccess;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schema;
use Laravel\Sanctum\Sanctum;
use Tests\Concerns\BuildsValuationSchema;
use Tests\TestCase;

/** Fixes for the High findings of the weakness assessment (W-03, W-06 and the outlet-admin issue). */
class HighRiskFixesTest extends TestCase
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
        Schema::create('audit_logs', function (Blueprint $t) {
            $t->id();
            $t->unsignedBigInteger('user_id')->nullable();
            $t->string('user_name')->nullable();
            $t->string('action', 60);
            $t->string('subject_type', 120)->nullable();
            $t->unsignedBigInteger('subject_id')->nullable();
            $t->string('summary', 500)->nullable();
            $t->json('before')->nullable();
            $t->json('after')->nullable();
            $t->text('reason')->nullable();
            $t->string('ip', 45)->nullable();
            $t->timestamp('created_at')->nullable();
        });
    }

    private function user(array $attrs, ?string $roleName = null): User
    {
        static $n = 500;
        $n++;
        $user = User::create(array_merge(['name' => "User {$n}", 'email' => "x{$n}@example.test", 'password' => Hash::make('Secret#123')], $attrs));
        if ($roleName) {
            $roleId = DB::table('roles')->where('name', $roleName)->value('id') ?? DB::table('roles')->insertGetId(['name' => $roleName]);
            DB::table('user_roles')->insert(['user_id' => $user->id, 'role_id' => $roleId]);
        }

        return $user;
    }

    public function test_outlet_logins_are_not_administrators(): void
    {
        $owner = $this->user([]);                                 // no employee record: Super Admin
        $cashier = $this->user([], 'outlet_user');                // no employee record, but an outlet login

        $this->assertTrue(UserAccess::isAdmin($owner));
        $this->assertFalse(UserAccess::isAdmin($cashier));
        $this->assertFalse(UserAccess::isManager($cashier));

        Sanctum::actingAs($cashier);
        $this->postJson('/api/system/reset/sections/plan', ['sections' => [['key' => 'hrm']]])->assertForbidden();
        $this->postJson('/api/roles', ['name' => 'Anything'])->assertForbidden();
    }

    public function test_money_records_need_an_admin_and_a_reason_to_delete(): void
    {
        $id = DB::table('petty_cash_transactions')->insertGetId(['date' => '2026-12-01', 'type' => 'out', 'amount' => 500, 'created_at' => now(), 'updated_at' => now()]);

        Sanctum::actingAs($this->user(['role' => 'Accountant', 'employee_id' => 9]));
        $this->deleteJson("/api/petty-cash-transactions/{$id}", ['reason' => 'Entered twice'])->assertForbidden();

        Sanctum::actingAs($this->user([]));
        $this->deleteJson("/api/petty-cash-transactions/{$id}")->assertStatus(422)->assertJsonPath('errors.reason.0', 'A reason is required.');
        $this->deleteJson("/api/petty-cash-transactions/{$id}", ['reason' => 'Entered twice by mistake'])->assertOk();

        $this->assertDatabaseMissing('petty_cash_transactions', ['id' => $id]);
        $log = DB::table('audit_logs')->where('action', 'deleted')->first();
        $this->assertNotNull($log);
        $this->assertSame('Entered twice by mistake', $log->reason);
        $this->assertSame(500.0, (float) json_decode($log->before, true)['amount']);
    }
}
