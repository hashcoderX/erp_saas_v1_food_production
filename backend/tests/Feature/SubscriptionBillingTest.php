<?php

namespace Tests\Feature;

use App\Models\Platform\Tenant;
use App\Models\Platform\TenantPayment;
use App\Services\Billing\BillingService;
use App\Services\Billing\CardResult;
use App\Services\Billing\ChargeResult;
use App\Services\Billing\PaymentGateway;
use App\Services\Billing\PayHereGateway;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

/** Weekly subscriptions: card saved at registration, 7 free days, then 10 USD every 7 days. */
class SubscriptionBillingTest extends TestCase
{
    private BillingService $billing;
    private array $charges = [];
    private bool $decline = false;

    protected function setUp(): void
    {
        parent::setUp();

        // The platform database, in memory for the test.
        config(['database.connections.platform' => ['driver' => 'sqlite', 'database' => ':memory:', 'prefix' => '', 'foreign_key_constraints' => true]]);
        Artisan::call('migrate', ['--database' => 'platform', '--path' => 'database/migrations/platform', '--force' => true]);
        config(['billing.amount' => 10.0, 'billing.currency' => 'USD', 'billing.trial_days' => 7, 'billing.interval_days' => 7, 'billing.retry_hours' => 24, 'billing.max_attempts' => 3]);

        Mail::fake();
        Bus::fake();

        $test = $this;
        $this->billing = app(BillingService::class);
        $this->billing->useGateway(new class($test) implements PaymentGateway {
            public function __construct(private SubscriptionBillingTest $t) {}
            public function name(): string { return 'test'; }
            public function cardCheckout(Tenant $tenant, string $orderId, string $r, string $c, string $n): array { return ['action' => 'x', 'method' => 'GET', 'fields' => []]; }
            public function parseCardNotification(array $post): ?CardResult
            {
                return ($post['sig'] ?? '') === 'ok' ? new CardResult($post['order_id'], ($post['status'] ?? '') === 'saved', 'tok_123', 'VISA', '************4242', '1229') : null;
            }
            public function charge(Tenant $tenant, string $orderId, float $amount, string $currency, string $description): ChargeResult
            {
                return $this->t->recordCharge($orderId, $amount, $currency);
            }
        });
        $this->app->instance(BillingService::class, $this->billing);
    }

    public function recordCharge(string $orderId, float $amount, string $currency): ChargeResult
    {
        $this->charges[] = compact('orderId', 'amount', 'currency');

        return $this->decline ? new ChargeResult(false, null, 'Insufficient funds') : new ChargeResult(true, 'pay-' . count($this->charges), 'Approved');
    }

    private function tenant(array $attrs = []): Tenant
    {
        static $n = 0;
        $n++;

        return Tenant::create(array_merge([
            'code' => "test$n", 'database' => "ceylon_t_test$n", 'company_name' => "Test $n", 'owner_name' => 'Owner',
            'owner_email' => "owner$n@example.com", 'status' => Tenant::AWAITING_CARD, 'setup_token_hash' => hash('sha256', "t$n"),
        ], $attrs));
    }

    public function test_saving_the_card_starts_setup_once_and_keeps_only_the_token(): void
    {
        $tenant = $this->tenant();
        $this->billing->cardCheckout($tenant);
        $order = $tenant->fresh()->card_order_id;

        $this->assertFalse($this->billing->handleCardNotification(['order_id' => $order, 'status' => 'saved', 'sig' => 'forged']));
        $this->assertSame(Tenant::AWAITING_CARD, $tenant->fresh()->status);

        $this->assertTrue($this->billing->handleCardNotification(['order_id' => $order, 'status' => 'saved', 'sig' => 'ok']));
        $this->assertTrue($this->billing->handleCardNotification(['order_id' => $order, 'status' => 'saved', 'sig' => 'ok'])); // repeated

        $fresh = $tenant->fresh();
        $this->assertSame(Tenant::PENDING, $fresh->status);
        $this->assertSame('tok_123', $fresh->card_token);
        $this->assertSame('************4242', $fresh->card_masked);
        $this->assertNotSame('tok_123', \DB::connection('platform')->table('tenants')->where('id', $tenant->id)->value('card_token'), 'token is stored encrypted');
        Bus::assertDispatchedTimes(\App\Jobs\ProvisionTenant::class, 1);
    }

    public function test_cancelled_card_leaves_the_registration_waiting(): void
    {
        $tenant = $this->tenant();
        $this->billing->cardCheckout($tenant);
        $this->billing->handleCardNotification(['order_id' => $tenant->fresh()->card_order_id, 'status' => 'cancelled', 'sig' => 'ok']);

        $this->assertSame(Tenant::AWAITING_CARD, $tenant->fresh()->status);
        Bus::assertNotDispatched(\App\Jobs\ProvisionTenant::class);
    }

    public function test_seven_free_days_then_ten_dollars_every_seven_days(): void
    {
        $this->travelTo('2026-12-04 10:00:00');
        $tenant = $this->tenant(['status' => Tenant::ACTIVE, 'card_token' => 'tok_123', 'card_masked' => '************4242']);
        $this->billing->startTrial($tenant);

        $this->assertTrue($tenant->fresh()->canWork());
        $this->assertSame('2026-12-11 10:00', $tenant->fresh()->next_charge_at->format('Y-m-d H:i'));

        // Day 6: nothing to charge.
        $this->assertSame(['paid' => 0, 'failed' => 0, 'skipped' => 0], $this->billing->chargeDue(now()->addDays(6)));

        // Day 7: first charge, paid until day 14.
        $this->travelTo('2026-12-11 10:30:00');
        $this->assertSame(1, $this->billing->chargeDue()['paid']);
        $this->assertSame([['orderId' => $this->charges[0]['orderId'], 'amount' => 10.0, 'currency' => 'USD']], $this->charges);
        $fresh = $tenant->fresh();
        $this->assertSame(Tenant::PAID, $fresh->billing_status);
        $this->assertSame('2026-12-18 10:00', $fresh->paid_until->format('Y-m-d H:i'));
        $this->assertSame('2026-12-18 10:00', $fresh->next_charge_at->format('Y-m-d H:i'));

        // Running again in the same hour charges nothing more.
        $this->assertSame(0, $this->billing->chargeDue()['paid']);

        // Day 14: second charge.
        $this->travelTo('2026-12-18 10:05:00');
        $this->billing->chargeDue();
        $this->assertCount(2, $this->charges);
        $this->assertSame('2026-12-25 10:00', $tenant->fresh()->paid_until->format('Y-m-d H:i'));
        $this->assertSame(2, TenantPayment::where('status', 'paid')->count());
    }

    public function test_failed_charges_retry_then_stop_and_work_is_blocked_until_paid(): void
    {
        $this->travelTo('2026-12-04 10:00:00');
        $tenant = $this->tenant(['status' => Tenant::ACTIVE, 'card_token' => 'tok_123', 'card_masked' => '************4242']);
        $this->billing->startTrial($tenant);
        $this->decline = true;

        foreach (['2026-12-11 10:00:00', '2026-12-12 10:00:00', '2026-12-13 10:00:00'] as $i => $when) {
            $this->travelTo($when);
            $this->assertSame(1, $this->billing->chargeDue()['failed'], "attempt $i");
        }

        $fresh = $tenant->fresh();
        $this->assertSame(Tenant::PAST_DUE, $fresh->billing_status);
        $this->assertSame(3, $fresh->charge_attempts);
        $this->assertNull($fresh->next_charge_at, 'stops after the last attempt');
        $this->assertFalse($fresh->canWork());
        $this->assertSame('Insufficient funds', $fresh->last_charge_error);

        // The middleware refuses changes (but not viewing) for this company.
        config(['tenancy.enabled' => true]);
        $this->postJson('/api/hr/departments', ['name' => 'X'], ['X-Tenant' => $tenant->code])->assertStatus(402);
    }

    public function test_payhere_signature_check(): void
    {
        $gateway = new PayHereGateway(['sandbox' => true, 'merchant_id' => '1211149', 'merchant_secret' => 'secret', 'app_id' => 'a', 'app_secret' => 'b']);
        $secret = strtoupper(md5('secret'));
        $post = ['merchant_id' => '1211149', 'order_id' => 'CARD1-ABC', 'payhere_amount' => '0.51', 'payhere_currency' => 'USD', 'status_code' => '2',
            'customer_token' => 'CT123', 'method' => 'VISA', 'card_no' => '************4564', 'card_expiry' => '1229'];
        $post['md5sig'] = strtoupper(md5('1211149CARD1-ABC0.51USD2' . $secret));

        $result = $gateway->parseCardNotification($post);
        $this->assertTrue($result->saved);
        $this->assertSame('CT123', $result->token);
        $this->assertSame('************4564', $result->masked);

        $this->assertNull($gateway->parseCardNotification(array_merge($post, ['status_code' => '-1']))); // tampered
        $this->assertFalse($gateway->parseCardNotification(array_merge($post, ['status_code' => '-1', 'md5sig' => strtoupper(md5('1211149CARD1-ABC0.51USD-1' . $secret))]))->saved);

        // Checkout hash for a card saved without a charge uses 0.51 for USD.
        config(['billing.currency' => 'USD']);
        $tenant = new Tenant(['code' => 'abc123', 'company_name' => 'Co', 'owner_name' => 'Jane Perera', 'owner_email' => 'j@example.com', 'owner_phone' => '0771234567']);
        $form = $gateway->cardCheckout($tenant, 'CARD1-ABC', 'r', 'c', 'n');
        $this->assertSame('https://sandbox.payhere.lk/pay/preapprove', $form['action']);
        $this->assertSame(strtoupper(md5('1211149CARD1-ABC0.51USD' . $secret)), $form['fields']['hash']);
        $this->assertArrayNotHasKey('amount', $form['fields']);
        $this->assertSame(['Jane', 'Perera'], [$form['fields']['first_name'], $form['fields']['last_name']]);
    }
}
