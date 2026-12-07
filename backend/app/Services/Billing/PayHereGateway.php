<?php

namespace App\Services\Billing;

use App\Models\Platform\Tenant;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;

/**
 * PayHere (payhere.lk): the Preapproval API saves the card on PayHere's page without charging it, and the
 * Charging API charges the saved customer_token each week.
 * Docs: support.payhere.lk → API & Mobile SDK → Preapproval API / Charging API.
 */
class PayHereGateway implements PaymentGateway
{
    public function __construct(private array $config)
    {
        foreach (['merchant_id', 'merchant_secret', 'app_id', 'app_secret'] as $key) {
            if (blank($config[$key] ?? null)) {
                throw new \RuntimeException("PayHere is not configured: set PAYHERE_" . strtoupper($key) . '.');
            }
        }
    }

    public function name(): string
    {
        return 'payhere';
    }

    private function base(): string
    {
        return $this->config['sandbox'] ? 'https://sandbox.payhere.lk' : 'https://www.payhere.lk';
    }

    private function secretHash(): string
    {
        return strtoupper(md5((string) $this->config['merchant_secret']));
    }

    public function cardCheckout(Tenant $tenant, string $orderId, string $returnUrl, string $cancelUrl, string $notifyUrl): array
    {
        $currency = (string) config('billing.currency');
        // Card saved without a charge: PayHere's hash then uses 10.00 for LKR and 0.51 for other currencies.
        $hashAmount = $currency === 'LKR' ? '10.00' : '0.51';
        [$first, $last] = array_pad(explode(' ', trim($tenant->owner_name), 2), 2, '');

        return [
            'action' => $this->base() . '/pay/preapprove',
            'method' => 'POST',
            'fields' => [
                'merchant_id' => (string) $this->config['merchant_id'],
                'return_url' => $returnUrl,
                'cancel_url' => $cancelUrl,
                'notify_url' => $notifyUrl,
                'first_name' => $first,
                'last_name' => $last !== '' ? $last : $first,
                'email' => $tenant->owner_email,
                'phone' => (string) $tenant->owner_phone,
                'address' => $tenant->company_name,
                'city' => 'Colombo',
                'country' => 'Sri Lanka',
                'order_id' => $orderId,
                'items' => 'Ceylon ERP subscription (' . $tenant->code . ')',
                'currency' => $currency,
                'custom_1' => $tenant->code,
                'hash' => strtoupper(md5($this->config['merchant_id'] . $orderId . $hashAmount . $currency . $this->secretHash())),
            ],
        ];
    }

    public function parseCardNotification(array $post): ?CardResult
    {
        $orderId = (string) ($post['order_id'] ?? '');
        $status = (string) ($post['status_code'] ?? '');
        $expected = strtoupper(md5(
            ($post['merchant_id'] ?? '') . $orderId . ($post['payhere_amount'] ?? '') . ($post['payhere_currency'] ?? '') . $status . $this->secretHash()
        ));

        if ($orderId === '' || !hash_equals($expected, strtoupper((string) ($post['md5sig'] ?? '')))
            || (string) ($post['merchant_id'] ?? '') !== (string) $this->config['merchant_id']) {
            return null;
        }

        $saved = $status === '2' && filled($post['customer_token'] ?? null);

        return new CardResult(
            orderId: $orderId,
            saved: $saved,
            token: $saved ? (string) $post['customer_token'] : null,
            brand: isset($post['method']) ? Str::limit((string) $post['method'], 20, '') : null,
            masked: isset($post['card_no']) ? Str::limit((string) $post['card_no'], 30, '') : null,
            expiry: isset($post['card_expiry']) ? substr(preg_replace('/\D/', '', (string) $post['card_expiry']), 0, 4) : null,
            message: (string) ($post['status_message'] ?? ''),
        );
    }

    public function charge(Tenant $tenant, string $orderId, float $amount, string $currency, string $description): ChargeResult
    {
        $response = Http::withToken($this->accessToken())
            ->acceptJson()
            ->timeout(30)
            ->post($this->base() . '/merchant/v1/payment/charge', [
                'type' => 'PAYMENT',
                'order_id' => $orderId,
                'items' => $description,
                'currency' => $currency,
                'amount' => round($amount, 2),
                'customer_token' => $tenant->card_token,
                'custom_1' => $tenant->code,
            ]);

        $body = $response->json() ?? [];
        if ($response->status() === 401 || ($body['error'] ?? null) === 'invalid_token') {
            Cache::store('file')->forget($this->tokenCacheKey()); // expired token: the next attempt gets a fresh one
        }

        $paid = (int) ($body['status'] ?? 0) === 1 && (int) ($body['data']['status_code'] ?? 0) === 2;

        return new ChargeResult(
            paid: $paid,
            paymentId: isset($body['data']['payment_id']) ? (string) $body['data']['payment_id'] : null,
            message: Str::limit((string) ($body['data']['status_message'] ?? $body['msg'] ?? $body['error_description'] ?? 'HTTP ' . $response->status()), 250),
        );
    }

    private function tokenCacheKey(): string
    {
        return 'payhere_token:' . md5((string) $this->config['app_id'] . ($this->config['sandbox'] ? 's' : 'l'));
    }

    /** OAuth access token for the Charging API, reused until shortly before it expires. */
    private function accessToken(): string
    {
        return Cache::store('file')->get($this->tokenCacheKey()) ?? $this->freshToken();
    }

    private function freshToken(): string
    {
        $response = Http::asForm()
            ->withHeaders(['Authorization' => 'Basic ' . base64_encode($this->config['app_id'] . ':' . $this->config['app_secret'])])
            ->timeout(20)
            ->post($this->base() . '/merchant/v1/oauth/token', ['grant_type' => 'client_credentials']);

        $token = $response->json('access_token');
        if (!$response->ok() || !$token) {
            throw new \RuntimeException('PayHere sign-in failed: ' . Str::limit($response->body(), 200));
        }

        $ttl = max(30, (int) $response->json('expires_in', 300) - 60);
        Cache::store('file')->put($this->tokenCacheKey(), $token, $ttl);

        return $token;
    }
}
