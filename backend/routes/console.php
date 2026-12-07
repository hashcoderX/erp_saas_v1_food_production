<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

// Keeps the general ledger up to date with every document (also runs before each ledger report).
Artisan::command('ledger:sync', function () {
    $r = app(\App\Services\Ledger\Ledger::class)->syncPending();
    $this->info("Posted {$r['posted']}, corrected {$r['corrected']}, removed {$r['removed']}" . (isset($r['skipped']) ? " ({$r['skipped']})" : ''));
    foreach ($r['errors'] as $e) {
        $this->warn("{$e['source']} #{$e['id']}: {$e['message']}");
    }
})->purpose('Post new and changed documents to the general ledger');

\Illuminate\Support\Facades\Schedule::command('ledger:sync')->everyFiveMinutes()->withoutOverlapping();

/*
 * Ceylon ERP as a service: commands that look after every company database (see config/tenancy.php).
 * The platform database itself is migrated with:
 *   php artisan migrate --database=platform --path=database/migrations/platform
 */

// Runs any artisan command once per company, e.g. `php artisan tenants:run ledger:sync` or `tenants:run migrate --force`.
Artisan::command('tenants:run {cmd : The artisan command to run} {--tenant=* : Only these company codes} {--option=* : Options for the command, e.g. --option=force}', function () {
    $tenants = \App\Models\Platform\Tenant::whereIn('status', \App\Models\Platform\Tenant::LIVE)
        ->when($this->option('tenant'), fn ($q, $codes) => $q->whereIn('code', $codes))
        ->orderBy('id')->get();

    $options = [];
    foreach ($this->option('option') as $opt) {
        [$key, $value] = array_pad(explode('=', $opt, 2), 2, true);
        $options['--' . ltrim($key, '-')] = $value;
    }

    $failed = 0;
    foreach ($tenants as $tenant) {
        try {
            $exit = \App\Support\Tenancy\TenantContext::run($tenant, fn () => Artisan::call($this->argument('cmd'), $options));
            $output = trim(Artisan::output());
            $exit === 0 ? $this->info("{$tenant->code}: done") : $this->error("{$tenant->code}: exit $exit");
            if ($output !== '') {
                $this->line('  ' . str_replace("\n", "\n  ", $output));
            }
            $failed += $exit === 0 ? 0 : 1;
        } catch (\Throwable $e) {
            $failed++;
            $this->error("{$tenant->code}: {$e->getMessage()}");
        }
    }

    $this->info($tenants->count() . ' companies, ' . $failed . ' failed.');

    return $failed ? 1 : 0;
})->purpose('Run an artisan command in every company database');

// Brings every company database up to date after a release.
Artisan::command('tenants:migrate', function () {
    return $this->call('tenants:run', ['cmd' => 'migrate', '--option' => ['force']]);
})->purpose('Run new migrations in every company database');

// Sets up (again) a company whose sign-up is still pending or failed.
Artisan::command('tenants:provision {code}', function () {
    $tenant = \App\Models\Platform\Tenant::where('code', $this->argument('code'))->firstOrFail();
    app(\App\Services\Tenancy\TenantProvisioner::class)->provision($tenant);
    $tenant->refresh();
    $tenant->status === \App\Models\Platform\Tenant::FAILED
        ? $this->error("Failed: {$tenant->failure_reason}")
        : $this->info("{$tenant->code} is {$tenant->status}: {$tenant->url()}");
})->purpose('Set up a pending or failed company sign-up');

// Weekly subscriptions: charges every company whose trial or paid week has ended (and retries failed charges).
Artisan::command('billing:charge-due', function () {
    $r = app(\App\Services\Billing\BillingService::class)->chargeDue();
    $this->info("Paid {$r['paid']}, failed {$r['failed']}, skipped {$r['skipped']}.");
})->purpose('Charge the weekly subscription for companies that are due');

// Creates (or resets the password of) a super admin for the platform dashboard (ceylonerp.com/admin).
Artisan::command('platform:admin {email} {--name=Platform admin} {--deactivate}', function () {
    $email = strtolower(trim($this->argument('email')));
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
        return $this->error('Not a valid email address.');
    }
    $admin = \App\Models\Platform\PlatformAdmin::firstOrNew(['email' => $email]);
    if ($this->option('deactivate')) {
        if (!$admin->exists) {
            return $this->error('No such admin.');
        }
        $admin->forceFill(['is_active' => false])->save();
        \Illuminate\Support\Facades\DB::connection('platform')->table('platform_admin_tokens')->where('platform_admin_id', $admin->id)->delete();

        return $this->info("$email can no longer sign in.");
    }

    $password = \Illuminate\Support\Str::password(16, symbols: false);
    $admin->forceFill(['name' => $admin->name ?: $this->option('name'), 'password' => $password, 'is_active' => true])->save();
    \Illuminate\Support\Facades\DB::connection('platform')->table('platform_admin_tokens')->where('platform_admin_id', $admin->id)->delete();
    $this->info(($admin->wasRecentlyCreated ? 'Created' : 'Password reset for') . " $email");
    $this->line("Password: $password");
    $this->warn('Shown once. Sign in at /admin on the website and keep the password safe.');
})->purpose('Create a super admin, reset their password, or --deactivate them');

// After the customer has fixed the card problem (e.g. topped up), charge again now instead of waiting.
Artisan::command('billing:retry {code}', function () {
    $tenant = \App\Models\Platform\Tenant::where('code', $this->argument('code'))->firstOrFail();
    $tenant->forceFill(['next_charge_at' => now(), 'charge_attempts' => min($tenant->charge_attempts, (int) config('billing.max_attempts') - 1)])->save();
    $outcome = app(\App\Services\Billing\BillingService::class)->chargeTenant($tenant->id, now());
    $tenant->refresh();
    $outcome === 'paid'
        ? $this->info("Paid. {$tenant->code} is paid until {$tenant->paid_until}.")
        : $this->error("Not paid ($outcome): {$tenant->last_charge_error}");
})->purpose('Charge a past-due company now');

if (config('tenancy.enabled')) {
    \Illuminate\Support\Facades\Schedule::command('tenants:run ledger:sync')->everyFiveMinutes()->withoutOverlapping();
    \Illuminate\Support\Facades\Schedule::command('billing:charge-due')->hourly()->withoutOverlapping();
}
