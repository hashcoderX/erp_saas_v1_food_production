<?php

namespace App\Services\Billing;

use App\Models\Platform\Tenant;
use Illuminate\Support\Str;

/**
 * Stands in for PayHere during local testing, where PayHere cannot reach this machine.
 * The "card page" is a small page on this backend with two buttons (save test card / cancel).
 * Charges succeed, unless the company name contains "decline" (to try failed payments).
 * Refused when APP_ENV=production (see BillingService::gateway()).
 */
class FakeGateway implements PaymentGateway
{
    public function name(): string
    {
        return 'fake';
    }

    public function cardCheckout(Tenant $tenant, string $orderId, string $returnUrl, string $cancelUrl, string $notifyUrl): array
    {
        return [
            'action' => url('/api/platform/test-card/' . $orderId), // this backend, at the address the website called
            'method' => 'GET',
            'fields' => [],
        ];
    }

    public function parseCardNotification(array $post): ?CardResult
    {
        if (($post['fake_signature'] ?? null) !== self::signature((string) ($post['order_id'] ?? ''))) {
            return null;
        }
        $saved = ($post['result'] ?? '') === 'saved';

        return new CardResult(
            orderId: (string) $post['order_id'],
            saved: $saved,
            token: $saved ? 'test_' . Str::random(24) : null,
            brand: $saved ? 'VISA' : null,
            masked: $saved ? '************4242' : null,
            expiry: $saved ? now()->addYears(3)->format('my') : null,
            message: $saved ? 'Test card saved' : 'Cancelled',
        );
    }

    public function charge(Tenant $tenant, string $orderId, float $amount, string $currency, string $description): ChargeResult
    {
        if (str_contains(strtolower($tenant->company_name), 'decline')) {
            return new ChargeResult(false, null, 'Test card declined');
        }

        return new ChargeResult(true, 'test-' . Str::lower(Str::random(10)), 'Test charge approved');
    }

    /** Signs the test notification so only this backend's own test page can save a card. */
    public static function signature(string $orderId): string
    {
        $key = (string) config('app.key');
        if ($key === '') {
            throw new \RuntimeException('APP_KEY is not set (php artisan key:generate).');
        }

        return hash_hmac('sha256', 'test-card:' . $orderId, $key);
    }
}
