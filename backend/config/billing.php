<?php

/*
 * Ceylon ERP subscriptions: a card is saved at registration (on the payment provider's page, never on our
 * servers), the first 7 days are free, then the card is charged every 7 days. See App\Services\Billing.
 */
return [
    // 'payhere' in production. 'fake' imitates PayHere for local testing only (refused when APP_ENV=production).
    'driver' => env('BILLING_DRIVER', 'fake'),

    'trial_days' => (int) env('BILLING_TRIAL_DAYS', 7),
    'interval_days' => (int) env('BILLING_INTERVAL_DAYS', 7),
    'amount' => (float) env('BILLING_AMOUNT', 10.00),
    'currency' => env('BILLING_CURRENCY', 'USD'),

    // A failed charge is tried again after this many hours, up to max_attempts times in a row.
    'retry_hours' => (int) env('BILLING_RETRY_HOURS', 24),
    'max_attempts' => (int) env('BILLING_MAX_ATTEMPTS', 3),

    // The public website: where the customer returns after entering the card.
    'website_url' => rtrim((string) env('WEBSITE_URL', 'http://localhost:3100'), '/'),

    // This backend's public address, for the provider's server-to-server notification (must not be localhost for PayHere).
    'api_public_url' => rtrim((string) env('BILLING_API_PUBLIC_URL', env('APP_URL', 'http://localhost')), '/'),

    'payhere' => [
        'sandbox' => (bool) env('PAYHERE_SANDBOX', true),
        'merchant_id' => env('PAYHERE_MERCHANT_ID'),
        'merchant_secret' => env('PAYHERE_MERCHANT_SECRET'),
        // Settings > API Keys in the PayHere dashboard, with "Automated Charging API" ticked.
        'app_id' => env('PAYHERE_APP_ID'),
        'app_secret' => env('PAYHERE_APP_SECRET'),
    ],
];
