<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Third Party Services
    |--------------------------------------------------------------------------
    |
    | This file is for storing the credentials for third party services such
    | as Mailgun, Postmark, AWS and more. This file provides the de facto
    | location for this type of information, allowing packages to have
    | a conventional file to locate the various service credentials.
    |
    */

    'postmark' => [
        'key' => env('POSTMARK_API_KEY'),
    ],

    'resend' => [
        'key' => env('RESEND_API_KEY'),
    ],

    'ses' => [
        'key' => env('AWS_ACCESS_KEY_ID'),
        'secret' => env('AWS_SECRET_ACCESS_KEY'),
        'region' => env('AWS_DEFAULT_REGION', 'us-east-1'),
    ],

    'slack' => [
        'notifications' => [
            'bot_user_oauth_token' => env('SLACK_BOT_USER_OAUTH_TOKEN'),
            'channel' => env('SLACK_BOT_USER_DEFAULT_CHANNEL'),
        ],
    ],

    // AI assistant (Dashboard › Assistant). The key stays on the server; the browser never sees it.
    'anthropic' => [
        'key' => env('ANTHROPIC_API_KEY'),
        'model' => env('ANTHROPIC_MODEL', 'claude-haiku-5-5'),
        'max_tokens' => (int) env('ANTHROPIC_MAX_TOKENS', 4096),
        'timeout' => (float) env('ANTHROPIC_TIMEOUT', 60),
        // The business's local time, for "today" in assistant lookups (the app itself runs on UTC).
        'timezone' => env('ASSISTANT_TIMEZONE', 'Asia/Colombo'),
    ],

    'traccar' => [
        'enabled' => env('TRACCAR_ENABLED', false),
        'endpoint' => env('TRACCAR_ENDPOINT'),
        'api_token' => env('TRACCAR_API_TOKEN'),
        'device_id' => env('TRACCAR_DEVICE_ID'),
    ],

];
