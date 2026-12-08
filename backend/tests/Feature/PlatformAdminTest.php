<?php

namespace Tests\Feature;

use App\Jobs\ProvisionTenant;
use App\Models\Platform\Plan;
use App\Models\Platform\PlatformAdmin;
use App\Models\Platform\Tenant;
use App\Services\Billing\BillingService;
use App\Support\Tenancy\Features;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/** Super admin dashboard: sign-in, company actions, plans and features, and feature locking in the ERP. */
class PlatformAdminTest extends TestCase
{
    private string $token;

    protected function setUp(): void
    {
        parent::setUp();
        config(['database.connections.platform' => ['driver' => 'sqlite', 'database' => ':memory:', 'prefix' => '', 'foreign_key_constraints' => true]]);
        Artisan::call('migrate', ['--database' => 'platform', '--path' => 'database/migrations/platform', '--force' => true]);
        config(['tenancy.enabled' => true]);

        PlatformAdmin::create(['name' => 'Owner', 'email' => 'owner@ceylonerp.test', 'password' => 'Correct-horse-42']);
        $this->token = $this->postJson('/api/platform/admin/login', ['email' => 'owner@ceylonerp.test', 'password' => 'Correct-horse-42'])
            ->assertOk()->json('data.token');
    }

    private function admin(): array
    {
        return ['Authorization' => "Bearer {$this->token}"];
    }

    private function company(array $attrs = []): Tenant
    {
        return Tenant::create(array_merge([
            'code' => 'abc234', 'database' => 'ceylon_t_abc234', 'company_name' => 'Lanka Sweets', 'owner_name' => 'Nimal',
            'owner_email' => 'nimal@example.com', 'status' => Tenant::ACTIVE, 'plan' => 'basic', 'billing_status' => Tenant::TRIALING,
            'trial_ends_at' => now()->addDays(3), 'next_charge_at' => now()->addDays(3), 'setup_token_hash' => hash('sha256', 'x'),
        ], $attrs));
    }

    public function test_sign_in_is_required_and_wrong_passwords_are_refused(): void
    {
        $this->getJson('/api/platform/admin/overview')->assertStatus(401);
        $this->getJson('/api/platform/admin/overview', ['Authorization' => 'Bearer ' . str_repeat('a', 64)])->assertStatus(401);
        $this->postJson('/api/platform/admin/login', ['email' => 'owner@ceylonerp.test', 'password' => 'wrong'])->assertStatus(422);
        $this->getJson('/api/platform/admin/overview', $this->admin())->assertOk()->assertJsonPath('data.companies.total', 0);

        // Only the hash of the token is stored.
        $this->assertSame(0, DB::connection('platform')->table('platform_admin_tokens')->where('token_hash', $this->token)->count());

        $this->postJson('/api/platform/admin/logout', [], $this->admin())->assertOk();
        $this->getJson('/api/platform/admin/me', $this->admin())->assertStatus(401);
    }

    public function test_basic_plan_is_ten_dollars_a_week_with_every_feature(): void
    {
        $plan = Plan::default();
        $this->assertSame('basic', $plan->code);
        $this->assertSame(10.0, (float) $plan->price);
        $this->assertSame(7, $plan->interval_days);
        $this->assertSame(Features::keys(), $plan->features);

        // The plan new sign-ups get cannot be hidden.
        $this->putJson('/api/platform/admin/plans/basic', ['name' => 'Basic', 'price' => 10, 'interval_days' => 7, 'features' => Features::keys(), 'is_active' => false], $this->admin())
            ->assertOk()->assertJsonPath('data.is_active', true);
    }

    public function test_company_actions_are_applied_and_recorded(): void
    {
        $t = $this->company();
        $act = fn (array $body) => $this->postJson("/api/platform/admin/tenants/{$t->code}/action", $body, $this->admin());

        $act(['action' => 'extend_trial', 'days' => 7])->assertOk();
        $this->assertTrue($t->fresh()->trial_ends_at->between(now()->addDays(9)->subMinute(), now()->addDays(10)->addMinute()));

        $act(['action' => 'suspend'])->assertStatus(422); // reason required
        $act(['action' => 'suspend', 'reason' => 'Fraud check'])->assertOk()->assertJsonPath('data.status', 'suspended');
        $this->getJson('/api/user', ['X-Tenant' => $t->code])->assertStatus(403);
        $act(['action' => 'reactivate'])->assertOk()->assertJsonPath('data.status', 'active');

        $act(['action' => 'cancel_subscription'])->assertOk()->assertJsonPath('data.billing_status', 'canceled');
        $this->assertNull($t->fresh()->next_charge_at);

        $act(['action' => 'notes', 'notes' => 'Called on Monday'])->assertOk()->assertJsonPath('data.admin_notes', 'Called on Monday');
        $act(['action' => 'nonsense'])->assertStatus(422);

        $history = $this->getJson("/api/platform/admin/tenants/{$t->code}", $this->admin())->assertOk()->json('data.history');
        $this->assertSame(['tenant.notes', 'tenant.cancel_subscription', 'tenant.reactivate', 'tenant.suspend', 'tenant.extend_trial'], array_column($history, 'action'));
        $this->assertSame('Owner', $history[0]['by']);
    }

    public function test_features_follow_the_plan_then_company_overrides_and_lock_changes(): void
    {
        $t = $this->company();

        // Plan without HRM.
        $this->putJson('/api/platform/admin/plans/basic', [
            'name' => 'Basic', 'price' => 10, 'interval_days' => 7,
            'features' => array_values(array_diff(Features::keys(), ['hrm'])),
        ], $this->admin())->assertOk();
        $this->assertNotContains('hrm', Features::enabledFor($t->fresh()));

        // Changes in HRM are refused for this company; reading is not blocked by the plan.
        $this->postJson('/api/hr/departments', ['name' => 'X'], ['X-Tenant' => $t->code])
            ->assertStatus(403)->assertJsonPath('message', 'HRM & payroll is not included in your plan. Call 070 293 2000 to add it.');

        // Turned on for this one company.
        $this->postJson("/api/platform/admin/tenants/{$t->code}/action", ['action' => 'set_features', 'overrides' => ['hrm' => true, 'assistant' => false]], $this->admin())->assertOk();
        $enabled = Features::enabledFor($t->fresh());
        $this->assertContains('hrm', $enabled);
        $this->assertNotContains('assistant', $enabled);

        // Unknown features are ignored; the original installation keeps everything.
        $this->assertSame(Features::keys(), Features::enabledFor(null));
        $this->assertSame('hrm', Features::forApiPath('api/hr/employees/5'));
        $this->assertSame('outlets', Features::forApiPath('api/outlet-pos/sales'));
        $this->assertNull(Features::forApiPath('api/users'));
    }

    public function test_charge_uses_the_company_plan_price(): void
    {
        Plan::create(['code' => 'pro', 'name' => 'Pro', 'price' => 25, 'currency' => 'USD', 'interval_days' => 7, 'features' => Features::keys()]);
        $t = $this->company(['plan' => 'pro']);
        $this->assertSame(['amount' => 25.0, 'currency' => 'USD', 'interval_days' => 7], $t->pricing());

        $this->postJson("/api/platform/admin/tenants/{$t->code}/action", ['action' => 'change_plan', 'plan' => 'missing'], $this->admin())->assertStatus(422);
        $this->postJson("/api/platform/admin/tenants/{$t->code}/action", ['action' => 'change_plan', 'plan' => 'basic'], $this->admin())->assertOk();
        $this->assertSame(10.0, $t->fresh()->pricing()['amount']);
    }

    public function test_a_company_waiting_for_its_card_can_be_activated_by_hand_with_a_licence(): void
    {
        Bus::fake([ProvisionTenant::class]);
        $t = $this->company(['status' => Tenant::AWAITING_CARD, 'billing_status' => null, 'trial_ends_at' => null, 'next_charge_at' => null, 'pending_admin_password' => 'hash']);
        $act = fn (array $body) => $this->postJson("/api/platform/admin/tenants/{$t->code}/action", ['action' => 'activate'] + $body, $this->admin());

        // The licence expiry is required, must be in the future and not before the free period ends.
        $act([])->assertStatus(422);
        $act(['license_expires_at' => now()->subDay()->toDateString()])->assertStatus(422);
        $act(['free_from' => now()->toDateString(), 'free_until' => now()->addDays(30)->toDateString(), 'license_expires_at' => now()->addDays(10)->toDateString()])->assertStatus(422);
        $act(['free_from' => now()->addDays(5)->toDateString(), 'free_until' => now()->addDays(2)->toDateString(), 'license_expires_at' => now()->addYear()->toDateString()])->assertStatus(422);
        Bus::assertNothingDispatched();

        $act(['free_from' => now()->toDateString(), 'free_until' => now()->addDays(14)->toDateString(), 'license_expires_at' => now()->addYear()->toDateString()])
            ->assertOk()->assertJsonPath('data.status', 'pending')->assertJsonPath('data.billing_status', 'licensed');
        Bus::assertDispatchedAfterResponse(ProvisionTenant::class);

        $t->refresh();
        $this->assertMatchesRegularExpression('/^CERP(-[A-HJKMNP-Z2-9]{4}){4}$/', $t->license_key);
        $this->assertSame(now()->addDays(14)->toDateString(), $t->trial_ends_at->toDateString());
        $this->assertSame(now()->addYear()->toDateString(), $t->license_expires_at->toDateString());
        $this->assertNull($t->next_charge_at);

        // Setting up keeps the chosen dates (no standard trial on top) and never schedules a card charge.
        $t->forceFill(['status' => Tenant::ACTIVE])->save();
        app(BillingService::class)->startTrial($t);
        $t->refresh();
        $this->assertSame('licensed', $t->billing_status);
        $this->assertSame(now()->addDays(14)->toDateString(), $t->trial_ends_at->toDateString());
        $this->assertNull($t->next_charge_at);
        $this->assertTrue($t->canWork());
        $this->assertSame(now()->addYear()->toDateString(), $t->accessUntil()->toDateString());

        // Only a company waiting for its card can be activated this way.
        $act(['license_expires_at' => now()->addYear()->toDateString()])->assertStatus(422);
    }

    public function test_a_company_can_be_registered_by_hand_without_a_card_or_payment(): void
    {
        Bus::fake([ProvisionTenant::class]);
        $register = fn (array $body) => $this->postJson('/api/platform/admin/tenants', $body, $this->admin());
        $base = ['company_name' => 'Kandy Spices', 'owner_name' => 'Sunil', 'email' => 'Sunil@Example.com', 'license_expires_at' => now()->addYear()->toDateString()];

        // Sign-in is required, and the details and licence are checked.
        $this->postJson('/api/platform/admin/tenants', $base)->assertStatus(401);
        $register(['company_name' => 'Kandy Spices'])->assertStatus(422);
        $register(array_merge($base, ['license_expires_at' => now()->subDay()->toDateString()]))->assertStatus(422);
        $register(array_merge($base, ['password' => 'short1']))->assertStatus(422);
        $register(array_merge($base, ['plan' => 'nope']))->assertStatus(422);
        Bus::assertNothingDispatched();

        // No password given: one is made and shown once.
        $r = $register(array_merge($base, ['free_from' => now()->toDateString(), 'free_until' => now()->addDays(30)->toDateString(), 'phone' => '077 123 4567']))
            ->assertCreated()
            ->assertJsonPath('data.tenant.status', 'pending')
            ->assertJsonPath('data.tenant.billing_status', 'licensed');
        Bus::assertDispatchedAfterResponse(ProvisionTenant::class);
        $password = $r->json('data.password');
        $this->assertMatchesRegularExpression('/^[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}$/', $password);

        $t = Tenant::where('owner_email', 'sunil@example.com')->firstOrFail();
        $this->assertTrue(\Illuminate\Support\Facades\Hash::check($password, $t->pending_admin_password));
        $this->assertSame('basic', $t->plan);
        $this->assertNull($t->card_token);
        $this->assertNull($t->next_charge_at);
        $this->assertNull($t->signup_ip);
        $this->assertNotNull($t->license_key);
        $this->assertSame(now()->addDays(30)->toDateString(), $t->trial_ends_at->toDateString());
        $this->assertSame('tenant.create', $this->getJson("/api/platform/admin/tenants/{$t->code}", $this->admin())->json('data.history.0.action'));

        // The same email cannot be registered twice; a website sign-up waiting for its card points to Activate.
        $register($base)->assertStatus(422)->assertJsonValidationErrors('email');
        $this->company(['code' => 'wait22', 'database' => 'ceylon_t_wait22', 'owner_email' => 'ruwan@example.com', 'status' => Tenant::AWAITING_CARD]);
        $this->assertStringContainsString('Activate', $register(array_merge($base, ['email' => 'ruwan@example.com']))->assertStatus(422)->json('message'));

        // A chosen password is used and not sent back.
        $r = $register(array_merge($base, ['email' => 'kamal@example.com', 'password' => 'Welcome-2026']))->assertCreated();
        $this->assertNull($r->json('data.password'));
        $this->assertTrue(\Illuminate\Support\Facades\Hash::check('Welcome-2026', Tenant::where('owner_email', 'kamal@example.com')->value('pending_admin_password')));
    }

    public function test_a_live_company_can_be_moved_to_a_licence_renewed_and_given_a_new_key(): void
    {
        $t = $this->company(['card_token' => 'tok', 'card_masked' => '************4242']);
        $act = fn (array $body) => $this->postJson("/api/platform/admin/tenants/{$t->code}/action", ['action' => 'license'] + $body, $this->admin());

        $act(['license_expires_at' => now()->addMonths(6)->toDateString()])->assertOk()->assertJsonPath('data.billing_status', 'licensed');
        $t->refresh();
        $key = $t->license_key;
        $this->assertNotNull($key);
        $this->assertNull($t->next_charge_at);
        $this->assertSame($key, $this->getJson("/api/platform/admin/tenants/{$t->code}", $this->admin())->json('data.license.key'));

        // A licensed company is never charged by card, even when its old charge date comes.
        $t->forceFill(['next_charge_at' => now()->subHour()])->save();
        $this->assertSame(['paid' => 0, 'failed' => 0, 'skipped' => 0], app(BillingService::class)->chargeDue());

        // Renewing keeps the key unless a new one is asked for.
        $act(['license_expires_at' => now()->addYear()->toDateString()])->assertOk();
        $this->assertSame($key, $t->fresh()->license_key);
        $act(['license_expires_at' => now()->addYear()->toDateString(), 'regenerate_key' => true])->assertOk();
        $this->assertNotSame($key, $t->fresh()->license_key);

        // Free days keep a licensed company licensed (no card charge scheduled).
        $this->postJson("/api/platform/admin/tenants/{$t->code}/action", ['action' => 'grant_days', 'days' => 7], $this->admin())->assertOk()->assertJsonPath('data.billing_status', 'licensed');
        $this->assertNull($t->fresh()->next_charge_at);

        // An expired licence leaves the company view-only, with a licence message.
        $t->refresh()->forceFill(['trial_ends_at' => now()->subDay(), 'paid_until' => null, 'license_expires_at' => now()->subMinute()])->save();
        $this->assertFalse($t->fresh()->canWork());
        $this->postJson('/api/hr/departments', ['name' => 'X'], ['X-Tenant' => $t->code])->assertStatus(402)->assertJsonPath('message', fn ($m) => str_contains($m, 'licence has expired'));

        $history = array_column($this->getJson("/api/platform/admin/tenants/{$t->code}", $this->admin())->json('data.history'), 'action');
        $this->assertContains('tenant.license', $history);
    }

    private function createPro(): void
    {
        $this->postJson('/api/platform/admin/plans', ['code' => 'pro', 'name' => 'Pro', 'price' => 25, 'currency' => 'usd', 'interval_days' => 30, 'features' => Features::keys()], $this->admin())
            ->assertCreated()->assertJsonPath('data.code', 'pro')->assertJsonPath('data.currency', 'USD');
    }

    public function test_plans_can_be_created(): void
    {
        $this->createPro();
        $this->postJson('/api/platform/admin/plans', ['code' => 'pro', 'name' => 'Again', 'price' => 1, 'currency' => 'USD', 'interval_days' => 7, 'features' => []], $this->admin())->assertStatus(422);
        $this->postJson('/api/platform/admin/plans', ['code' => 'Bad Code', 'name' => 'X', 'price' => 1, 'currency' => 'USD', 'interval_days' => 7, 'features' => []], $this->admin())->assertStatus(422);
        $this->assertFalse(Plan::where('code', 'pro')->first()->is_default);
    }

    public function test_a_plan_code_can_be_changed_and_its_companies_move_with_it(): void
    {
        $t = $this->company();
        $body = ['name' => 'Premium', 'price' => 100, 'interval_days' => 30, 'features' => Features::keys(), 'is_active' => true];

        $this->createPro();
        $this->putJson('/api/platform/admin/plans/basic', ['code' => 'pro'] + $body, $this->admin())->assertStatus(422); // taken
        $this->putJson('/api/platform/admin/plans/basic', ['code' => 'premium'] + $body, $this->admin())->assertOk()->assertJsonPath('data.code', 'premium')->assertJsonPath('data.companies', 1);

        $this->assertSame('premium', $t->fresh()->plan);
        $this->assertSame('premium', Plan::default()->code); // still the plan new sign-ups get

        // The old code is free again, e.g. for a new, cheaper Basic plan.
        $this->postJson('/api/platform/admin/plans', ['code' => 'basic', 'name' => 'Basic', 'price' => 30, 'currency' => 'USD', 'interval_days' => 30, 'features' => ['hrm']], $this->admin())->assertCreated();
    }

    public function test_a_trial_company_is_upgraded_to_pro_after_the_trial_or_now_with_a_payment(): void
    {
        $this->createPro();
        $t = $this->company();
        $act = fn (array $body) => $this->postJson("/api/platform/admin/tenants/{$t->code}/action", $body, $this->admin());

        // After the trial: plan changes, trial stays, first charge at the Pro price.
        $act(['action' => 'upgrade', 'plan' => 'pro', 'start' => 'after_trial'])->assertOk()->assertJsonPath('data.plan', 'pro')->assertJsonPath('data.plan_name', 'Pro')->assertJsonPath('data.billing_status', 'trialing');
        $this->assertSame(25.0, $t->fresh()->pricing()['amount']);

        // Now, with a payment: payment details are checked before anything changes.
        $act(['action' => 'upgrade', 'plan' => 'basic', 'start' => 'now_payment', 'method' => 'cash'])->assertStatus(422);
        $this->assertSame('pro', $t->fresh()->plan);
        $act(['action' => 'upgrade', 'plan' => 'pro', 'start' => 'now_payment', 'amount' => 25, 'method' => 'bank_transfer', 'reference' => 'SLIP-881', 'days' => 30])
            ->assertOk()->assertJsonPath('data.billing_status', 'active');
        $t->refresh();
        $this->assertFalse($t->trial_ends_at->isFuture()); // the trial ended today; the paid month starts now
        $this->assertSame(now()->addDays(30)->toDateString(), $t->paid_until->toDateString());
        $this->assertNull($t->next_charge_at); // no saved card

        $payment = $this->getJson("/api/platform/admin/tenants/{$t->code}", $this->admin())->json('data.payments.0');
        $this->assertSame(['paid', 'manual', 'Bank transfer', 'SLIP-881', 'Owner'], [$payment['status'], $payment['provider'], $payment['method'], $payment['reference'], $payment['recorded_by']]);
        $this->getJson('/api/platform/admin/overview', $this->admin())->assertJsonPath('data.revenue.last_7_days.USD', fn ($v) => (float) $v === 25.0);

        // Not on a trial any more: "after the trial" is refused.
        $act(['action' => 'upgrade', 'plan' => 'pro', 'start' => 'after_trial'])->assertStatus(422);
    }

    public function test_upgrade_now_charges_the_saved_card_and_changes_nothing_when_it_is_declined(): void
    {
        $this->createPro();
        $declined = $this->company(['company_name' => 'Decline Foods', 'card_token' => 'tok', 'card_masked' => '************0002']);
        $trialEnds = $declined->trial_ends_at->toIso8601String();
        $this->postJson("/api/platform/admin/tenants/{$declined->code}/action", ['action' => 'upgrade', 'plan' => 'pro', 'start' => 'now_card'], $this->admin())->assertStatus(422);
        $declined->refresh();
        $this->assertSame(['basic', 'trialing', $trialEnds], [$declined->plan, $declined->billing_status, $declined->trial_ends_at->toIso8601String()]);

        $ok = $this->company(['code' => 'def567', 'database' => 'ceylon_t_def567', 'owner_email' => 'b@example.com', 'setup_token_hash' => hash('sha256', 'y'), 'card_token' => 'tok', 'card_masked' => '************4242']);
        $this->postJson("/api/platform/admin/tenants/{$ok->code}/action", ['action' => 'upgrade', 'plan' => 'pro', 'start' => 'now_card'], $this->admin())
            ->assertOk()->assertJsonPath('data.billing_status', 'active')->assertJsonPath('data.payments.0.amount', 25);
        $ok->refresh();
        $this->assertSame(now()->addDays(30)->toDateString(), $ok->paid_until->toDateString());
        $this->assertSame(now()->addDays(30)->toDateString(), $ok->next_charge_at->toDateString());
    }

    public function test_recorded_payments_extend_paid_time_and_keep_licences(): void
    {
        $t = $this->company(['billing_status' => Tenant::PAID, 'trial_ends_at' => now()->subDays(10), 'paid_until' => now()->addDays(5), 'card_token' => 'tok', 'card_masked' => '************4242']);
        $act = fn (array $body) => $this->postJson("/api/platform/admin/tenants/{$t->code}/action", ['action' => 'record_payment'] + $body, $this->admin());

        $act(['amount' => 0, 'method' => 'cash', 'days' => 30])->assertStatus(422);
        $act(['amount' => 100, 'method' => 'barter', 'days' => 30])->assertStatus(422);

        // Starts after the 5 days already paid; the card is next charged when the new period ends.
        $act(['amount' => 100, 'method' => 'cash', 'days' => 30, 'note' => 'Paid at the office'])->assertOk();
        $t->refresh();
        $this->assertSame(now()->addDays(35)->toDateString(), $t->paid_until->toDateString());
        $this->assertSame(now()->addDays(35)->toDateString(), $t->next_charge_at->toDateString());

        // A licensed company stays licensed: its licence is extended, no card charge is scheduled.
        $this->postJson("/api/platform/admin/tenants/{$t->code}/action", ['action' => 'license', 'license_expires_at' => now()->addDays(60)->toDateString()], $this->admin())->assertOk();
        $act(['amount' => 100, 'currency' => 'LKR', 'method' => 'cheque', 'reference' => 'CHQ 1002', 'days' => 30])->assertOk()->assertJsonPath('data.billing_status', 'licensed');
        $t->refresh();
        $this->assertSame(now()->addDays(60)->endOfDay()->addDays(30)->toDateString(), $t->license_expires_at->toDateString());
        $this->assertNull($t->next_charge_at);
        $this->assertSame('LKR', $t->payments()->latest('id')->first()->currency);
    }
}
