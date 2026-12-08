<?php

namespace App\Services\Tenancy;

use App\Models\Platform\Tenant;
use App\Services\Billing\BillingService;
use App\Support\Tenancy\TenantContext;
use Database\Seeders\LeaveTypeSeeder;
use Database\Seeders\RolePermissionSeeder;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;

/**
 * Sets up a new company: its own database, every migration, the starting data and the first admin login.
 *
 * A new database starts empty; the migrations build all tables, the safety triggers and the chart of
 * accounts. On any failure, the half-built database is removed and the sign-up is marked failed, so
 * it can be retried with `php artisan tenants:provision <code>`.
 */
class TenantProvisioner
{
    public function provision(Tenant $tenant): void
    {
        // Claim the sign-up, so two workers can never set up the same company at once.
        $claimed = Tenant::whereKey($tenant->id)
            ->whereIn('status', [Tenant::PENDING, Tenant::FAILED])
            ->update(['status' => Tenant::PROVISIONING, 'failure_reason' => null, 'updated_at' => now()]);
        if (!$claimed) {
            return;
        }
        $tenant->refresh();

        @set_time_limit(0);
        $created = false;

        try {
            $created = $this->createDatabase($tenant->database);

            TenantContext::run($tenant, function (Tenant $tenant) {
                $this->artisan('migrate', ['--force' => true]);
                $this->artisan('db:seed', ['--class' => RolePermissionSeeder::class, '--force' => true]);
                $this->artisan('db:seed', ['--class' => LeaveTypeSeeder::class, '--force' => true]);
                $this->createCompanyAndAdmin($tenant);
            });

            $tenant->forceFill([
                'status' => Tenant::ACTIVE,
                'provisioned_at' => now(),
                'pending_admin_password' => null,
            ])->save();
            app(BillingService::class)->startTrial($tenant);
        } catch (\Throwable $e) {
            Log::error('Company setup failed', ['tenant' => $tenant->code, 'error' => $e->getMessage()]);
            if ($created) {
                $this->dropDatabase($tenant->database);
            }
            $tenant->forceFill([
                'status' => Tenant::FAILED,
                'failure_reason' => Str::limit($e->getMessage(), 2000),
            ])->save();

            return;
        }

        $this->sendWelcome($tenant);
    }

    /** Creates the database; false if it already existed (it is then left alone and the setup stops). */
    private function createDatabase(string $name): bool
    {
        $this->assertSafeName($name);
        $platform = DB::connection(config('tenancy.platform_connection'));

        $exists = $platform->selectOne('SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?', [$name]);
        if ($exists) {
            throw new \RuntimeException("Database $name already exists; not touching it.");
        }

        $platform->statement("CREATE DATABASE `$name` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");

        return true;
    }

    private function dropDatabase(string $name): void
    {
        try {
            $this->assertSafeName($name);
            DB::connection(config('tenancy.platform_connection'))->statement("DROP DATABASE IF EXISTS `$name`");
        } catch (\Throwable $e) {
            Log::error('Could not remove a failed company database', ['database' => $name, 'error' => $e->getMessage()]);
        }
    }

    /** Only ever create or drop databases that carry the company prefix. */
    private function assertSafeName(string $name): void
    {
        $prefix = (string) config('tenancy.database_prefix');
        if ($prefix === '' || !str_starts_with($name, $prefix) || !preg_match('/^[a-z0-9_]{1,64}$/', $name)) {
            throw new \RuntimeException("Refusing to manage database '$name'.");
        }
    }

    private function createCompanyAndAdmin(Tenant $tenant): void
    {
        DB::transaction(function () use ($tenant) {
            $now = now();

            DB::table('companies')->insert([
                'name' => $tenant->company_name,
                'email' => $tenant->owner_email,
                'phone' => $tenant->owner_phone,
                'country' => 'Sri Lanka',
                'currency' => 'LKR',
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            // A login without an employee record is the company's administrator (the system's existing rule).
            $userId = DB::table('users')->insertGetId([
                'name' => $tenant->owner_name,
                'email' => $tenant->owner_email,
                'password' => $tenant->pending_admin_password, // already a bcrypt hash from the sign-up form
                'role' => 'admin',
                'employee_id' => null,
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            $roleId = DB::table('roles')->where('name', 'Super Admin')->value('id');
            if ($roleId) {
                DB::table('user_roles')->insert([
                    'user_id' => $userId,
                    'role_id' => $roleId,
                    'assigned_at' => $now,
                    'assigned_by' => $userId,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
            }
        });
    }

    private function artisan(string $command, array $options): void
    {
        $exit = Artisan::call($command, $options);
        if ($exit !== 0) {
            throw new \RuntimeException("`$command` failed: " . Str::limit(trim(Artisan::output()), 1500));
        }
    }

    private function sendWelcome(Tenant $tenant): void
    {
        $lines = [
            "Hello {$tenant->owner_name},",
            '',
            "Your Ceylon ERP system for {$tenant->company_name} is ready.",
            '',
            "Your company address: {$tenant->url()}",
            // Companies registered by hand in the platform admin (no website sign-up) get their password from the team.
            "Sign in with: {$tenant->owner_email} and " . ($tenant->signup_ip === null ? 'the password the Ceylon ERP team gave you.' : 'the password you chose.'),
            '',
            ...($tenant->billing_status === Tenant::LICENSED ? array_values(array_filter([
                $tenant->trial_ends_at ? 'Your free period runs until ' . $tenant->trial_ends_at->format('j F Y') . '.' : null,
                "Your licence key: {$tenant->license_key}",
                'Your licence is valid until ' . $tenant->license_expires_at?->format('j F Y') . '.',
            ])) : [
                'Your free trial runs until ' . $tenant->trial_ends_at?->format('j F Y') . '.',
                sprintf('After that, %s %.2f is charged to your card ending %s every %d days.',
                    $tenant->pricing()['currency'], $tenant->pricing()['amount'], substr((string) $tenant->card_masked, -4), $tenant->pricing()['interval_days']),
            ]),
            'Keep this address: it is where you and your staff sign in.',
            '',
            'Need help? Call 070 293 2000.',
            '',
            'Ceylon ERP',
        ];

        try {
            Mail::raw(implode("\n", $lines), function ($m) use ($tenant) {
                $m->to($tenant->owner_email, $tenant->owner_name)->subject("Your Ceylon ERP address: {$tenant->code}." . config('tenancy.base_domain'));
            });
        } catch (\Throwable $e) {
            // The system is ready either way; the address is also shown on the website after sign-up.
            Log::warning('Welcome email not sent', ['tenant' => $tenant->code, 'error' => $e->getMessage()]);
        }
    }
}
