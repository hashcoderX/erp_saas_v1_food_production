<?php

namespace App\Services\Billing;

use App\Jobs\ProvisionTenant;
use App\Models\Platform\Plan;
use App\Models\Platform\Tenant;
use App\Models\Platform\TenantPayment;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;

/**
 * Ceylon ERP subscriptions:
 *   1. Registration: the customer saves a card on the provider's page (nothing is charged).
 *   2. The company's system is set up; the free trial starts (config billing.trial_days, 7).
 *   3. When the trial ends, the card is charged config billing.amount (10 USD), and again every
 *      billing.interval_days (7). A failed charge is retried; while unpaid, records can be viewed but not changed.
 */
class BillingService
{
    private ?PaymentGateway $gateway = null;

    public function gateway(): PaymentGateway
    {
        if ($this->gateway) {
            return $this->gateway;
        }

        $driver = config('billing.driver');
        if ($driver === 'payhere') {
            return $this->gateway = new PayHereGateway((array) config('billing.payhere'));
        }
        if ($driver === 'fake' && !app()->environment('production')) {
            return $this->gateway = new FakeGateway();
        }

        throw new \RuntimeException('No payment provider is configured (BILLING_DRIVER).');
    }

    /** Used by tests to put a gateway in place. */
    public function useGateway(PaymentGateway $gateway): void
    {
        $this->gateway = $gateway;
    }

    /** A fresh card page for a company that has not saved a card yet. */
    public function cardCheckout(Tenant $tenant): array
    {
        $tenant->forceFill(['card_order_id' => 'CARD' . $tenant->id . '-' . Str::upper(Str::random(10))])->save();

        $site = config('billing.website_url');

        return $this->gateway()->cardCheckout(
            $tenant,
            $tenant->card_order_id,
            $site . '/register/complete',
            $site . '/register?card=cancelled',
            config('billing.api_public_url') . '/api/platform/payhere/notify',
        );
    }

    /**
     * The provider says how the card page ended. Returns false when the notification is not genuine.
     * Saving the card starts the company's setup.
     */
    public function handleCardNotification(array $post): bool
    {
        $result = $this->gateway()->parseCardNotification($post);
        if (!$result) {
            Log::warning('Card notification rejected', ['order_id' => $post['order_id'] ?? null]);

            return false;
        }

        $tenant = Tenant::where('card_order_id', $result->orderId)->first();
        if (!$tenant || !$result->saved) {
            return true; // genuine but nothing to do (unknown order, cancelled or failed card)
        }

        // All or nothing, and only once: a repeated notification can't save twice or start a second setup.
        $saved = DB::connection($tenant->getConnectionName())->transaction(function () use ($tenant, $result) {
            $locked = Tenant::whereKey($tenant->id)->lockForUpdate()->first();
            if (!$locked || $locked->status !== Tenant::AWAITING_CARD) {
                return false;
            }
            $locked->forceFill([
                'status' => Tenant::PENDING,
                'card_token' => $result->token,
                'card_brand' => $result->brand,
                'card_masked' => $result->masked,
                'card_expiry' => $result->expiry,
                'card_saved_at' => now(),
            ])->save();

            return true;
        });

        if ($saved) {
            ProvisionTenant::start($tenant->id);
        }

        return true;
    }

    /** Called once the company's system is ready: the free trial starts now. */
    public function startTrial(Tenant $tenant): void
    {
        // Activated by the platform team: the free period and licence dates were chosen there; no card charges.
        if ($tenant->billing_status === Tenant::LICENSED) {
            $tenant->forceFill(['plan' => $tenant->plan ?: (Plan::default()?->code ?? 'basic'), 'next_charge_at' => null, 'charge_attempts' => 0])->save();

            return;
        }

        $trialEnds = now()->addDays((int) config('billing.trial_days', 7));
        $tenant->forceFill([
            'plan' => $tenant->plan ?: (Plan::default()?->code ?? 'basic'),
            'billing_status' => Tenant::TRIALING,
            'trial_ends_at' => $trialEnds,
            'next_charge_at' => $trialEnds,
            'charge_attempts' => 0,
        ])->save();
    }

    /** Charges every company whose next charge is due. Run hourly by the scheduler (billing:charge-due). */
    public function chargeDue(?Carbon $now = null): array
    {
        $now ??= now();
        $summary = ['paid' => 0, 'failed' => 0, 'skipped' => 0];

        $due = Tenant::where('status', Tenant::ACTIVE)
            ->whereIn('billing_status', [Tenant::TRIALING, Tenant::PAID, Tenant::PAST_DUE])
            ->whereNotNull('card_token')
            ->where('next_charge_at', '<=', $now)
            ->orderBy('next_charge_at')
            ->pluck('id');

        foreach ($due as $id) {
            $outcome = $this->chargeTenant($id, $now);
            $summary[$outcome]++;
        }

        return $summary;
    }

    /** One weekly charge. Returns 'paid', 'failed' or 'skipped'. */
    public function chargeTenant(int $tenantId, Carbon $now): string
    {
        // Claim this charge: push next_charge_at forward first, so a second scheduler run can't charge twice.
        $claimed = Tenant::whereKey($tenantId)->where('next_charge_at', '<=', $now)
            ->update(['next_charge_at' => $now->copy()->addHours(2)]);
        if (!$claimed) {
            return 'skipped';
        }

        $tenant = Tenant::findOrFail($tenantId);
        ['amount' => $amount, 'currency' => $currency, 'interval_days' => $intervalDays] = $tenant->pricing();
        // On time: the new week follows on from the trial or last paid week (no drift from the hourly run).
        // After failed attempts the company was blocked, so the paid week starts when the payment succeeds.
        $until = $tenant->accessUntil();
        $periodStart = ($tenant->charge_attempts === 0 && $until) ? $until->copy() : $now->copy();
        if ($until && $until->greaterThan($periodStart)) {
            $periodStart = $until->copy(); // never shorten time already paid for
        }
        $periodEnd = $periodStart->copy()->addDays($intervalDays);

        try {
            $payment = TenantPayment::create([
                'tenant_id' => $tenant->id,
                'order_id' => 'SUB' . $tenant->id . '-' . $now->format('YmdHis') . '-' . ($tenant->charge_attempts + 1),
                'amount' => $amount,
                'currency' => $currency,
                'status' => 'pending',
                'provider' => $this->gateway()->name(),
                'period_start' => $periodStart,
                'period_end' => $periodEnd,
            ]);
        } catch (UniqueConstraintViolationException) {
            return 'skipped';
        }

        try {
            $result = $this->gateway()->charge($tenant, $payment->order_id, $amount, $currency, "Ceylon ERP weekly subscription ({$tenant->code})");
        } catch (\Throwable $e) {
            $result = new ChargeResult(false, null, Str::limit('Payment provider error: ' . $e->getMessage(), 250));
        }

        if ($result->paid) {
            $payment->update(['status' => 'paid', 'provider_payment_id' => $result->paymentId, 'message' => $result->message]);
            $tenant->forceFill([
                'billing_status' => Tenant::PAID,
                'paid_until' => $periodEnd,
                'next_charge_at' => $periodEnd,
                'charge_attempts' => 0,
                'last_charge_error' => null,
            ])->save();
            $this->email($tenant, 'Payment received', [
                sprintf('We received %s %.2f for your Ceylon ERP subscription.', $currency, $amount),
                'Paid until: ' . $periodEnd->format('j F Y') . '.',
            ]);

            return 'paid';
        }

        $attempts = $tenant->charge_attempts + 1;
        $retry = $attempts < (int) config('billing.max_attempts', 3);
        $payment->update(['status' => 'failed', 'message' => $result->message]);
        $tenant->forceFill([
            'billing_status' => Tenant::PAST_DUE,
            'charge_attempts' => $attempts,
            'last_charge_error' => Str::limit($result->message, 250),
            // After the last attempt, charging stops until the card is updated.
            'next_charge_at' => $retry ? $now->copy()->addHours((int) config('billing.retry_hours', 24)) : null,
        ])->save();
        $this->email($tenant, 'Payment failed', [
            sprintf('We could not charge %s %.2f to your card ending %s.', $currency, $amount, substr((string) $tenant->card_masked, -4)),
            $retry ? 'We will try again in ' . config('billing.retry_hours', 24) . ' hours.' : 'Please call us to update your card.',
            'Until the payment goes through you can view your records but not change them.',
        ]);

        return 'failed';
    }

    private function email(Tenant $tenant, string $subject, array $lines): void
    {
        $body = implode("\n", array_merge(["Hello {$tenant->owner_name},", ''], $lines, ['', "Company address: {$tenant->url()}", 'Questions? Call 070 293 2000.', '', 'Ceylon ERP']));
        try {
            Mail::raw($body, fn ($m) => $m->to($tenant->owner_email, $tenant->owner_name)->subject("Ceylon ERP: $subject"));
        } catch (\Throwable $e) {
            Log::warning('Billing email not sent', ['tenant' => $tenant->code, 'error' => $e->getMessage()]);
        }
    }
}
