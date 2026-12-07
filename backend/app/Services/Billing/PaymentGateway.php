<?php

namespace App\Services\Billing;

use App\Models\Platform\Tenant;

/**
 * A card payment provider that can save a card (as a token) on its own page and charge that token later.
 * Card numbers never reach this system: only the provider's token and the masked number.
 */
interface PaymentGateway
{
    public function name(): string;

    /**
     * Where to send the customer to enter the card: a form the browser posts to the provider's page.
     *
     * @return array{action: string, method: string, fields: array<string, string>}
     */
    public function cardCheckout(Tenant $tenant, string $orderId, string $returnUrl, string $cancelUrl, string $notifyUrl): array;

    /** Reads and verifies the provider's server notification after the card page; null if it is not genuine. */
    public function parseCardNotification(array $post): ?CardResult;

    /** Charges the saved card now. */
    public function charge(Tenant $tenant, string $orderId, float $amount, string $currency, string $description): ChargeResult;
}
