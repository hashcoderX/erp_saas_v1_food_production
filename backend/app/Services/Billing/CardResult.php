<?php

namespace App\Services\Billing;

/** The outcome of the card page, from the provider's verified notification. */
final class CardResult
{
    public function __construct(
        public readonly string $orderId,
        public readonly bool $saved,
        public readonly ?string $token = null,
        public readonly ?string $brand = null,
        public readonly ?string $masked = null,
        public readonly ?string $expiry = null,
        public readonly string $message = '',
    ) {
    }
}
