<?php

namespace App\Services\Billing;

/** The outcome of charging a saved card. */
final class ChargeResult
{
    public function __construct(
        public readonly bool $paid,
        public readonly ?string $paymentId = null,
        public readonly string $message = '',
    ) {
    }
}
