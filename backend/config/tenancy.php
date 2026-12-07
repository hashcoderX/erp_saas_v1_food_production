<?php

/*
 * Ceylon ERP as a service: one database per company.
 *
 * A central "platform" database lists the companies (tenants). Each company signs up on the website,
 * gets a short random code, a database of its own, and its own address: https://<code>.<base_domain>.
 * Every API request is matched to its company by that address (or the X-Tenant header) and then runs
 * against that company's database only. See App\Http\Middleware\IdentifyTenant.
 */
return [
    // Turn on once the platform database exists. While off, the system runs as a single company, as before.
    'enabled' => (bool) env('TENANCY_ENABLED', false),

    // Company addresses are <code>.<base_domain>, e.g. abj7k2.ceylonerp.com.
    'base_domain' => env('TENANCY_BASE_DOMAIN', 'ceylonerp.com'),

    // Address scheme used in welcome emails and the sign-up result (http only for local testing).
    'scheme' => env('TENANCY_SCHEME', 'https'),

    // Port of the ERP frontend in company addresses; empty in production. Locally, with TENANCY_BASE_DOMAIN=localhost
    // and TENANCY_URL_PORT=3000, a company opens at http://abj7k2.localhost:3000.
    'url_port' => env('TENANCY_URL_PORT'),

    // Connection holding the company list. Defined in config/database.php.
    'platform_connection' => 'platform',

    // Requests with no company code (the bare domain, localhost, the server's IP) use the database in
    // DB_DATABASE, i.e. the original single-company installation. Set false once every company has a code.
    'default_database_without_code' => (bool) env('TENANCY_ALLOW_DEFAULT', true),

    // Company databases are named <prefix><code>.
    'database_prefix' => env('TENANCY_DATABASE_PREFIX', 'ceylon_t_'),

    // Codes: random, unambiguous characters (no 0/o, 1/l/i), so they can't be guessed or misread.
    'code_length' => 6,
    'code_alphabet' => 'abcdefghjkmnpqrstuvwxyz23456789',

    // Never issued as a company code.
    'reserved_codes' => ['www', 'api', 'app', 'admin', 'mail', 'smtp', 'ftp', 'platform', 'status', 'help', 'support', 'docs', 'blog', 'demo', 'test', 'dev', 'staging'],

    // How a sign-up is set up: 'after_response' runs it in the same PHP process once the website has its
    // answer (no worker needed); 'queue' hands it to the queue worker (php artisan queue:work).
    'provision_mode' => env('TENANCY_PROVISION_MODE', 'after_response'),

    // Supplier directory (suppliers register on the website, ERP users add them). Off until launched: while off,
    // its API answers 404 everywhere. The website and ERP frontend have their own switch (NEXT_PUBLIC_SUPPLIER_DIRECTORY).
    'supplier_directory' => (bool) env('SUPPLIER_DIRECTORY_ENABLED', false),
];
