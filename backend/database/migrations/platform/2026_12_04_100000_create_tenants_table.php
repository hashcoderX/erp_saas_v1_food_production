<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The central company list for Ceylon ERP as a service. Lives in the platform database only:
 *   php artisan migrate --database=platform --path=database/migrations/platform
 * (A plain `php artisan migrate` does not read this folder, so company databases never get this table.)
 */
return new class extends Migration
{
    protected $connection = 'platform';

    public function up(): void
    {
        Schema::connection($this->connection)->create('tenants', function (Blueprint $table) {
            $table->id();
            $table->string('code', 32)->unique();          // the subdomain: abj7k2.ceylonerp.com
            $table->string('database', 64)->unique();      // ceylon_t_abj7k2
            $table->string('company_name', 120);
            $table->string('industry', 60)->nullable();
            $table->string('owner_name', 100);
            $table->string('owner_email', 150)->index();
            $table->string('owner_phone', 20)->nullable();

            // pending → provisioning → trial → active; or failed / suspended.
            $table->string('status', 20)->default('pending')->index();
            $table->string('plan', 30)->default('trial');
            $table->timestamp('trial_ends_at')->nullable();
            $table->timestamp('provisioned_at')->nullable();
            $table->text('failure_reason')->nullable();      // for the platform team, never shown to the customer

            // Sign-up follow-up: the website polls with this token (only its SHA-256 is stored).
            $table->char('setup_token_hash', 64)->unique();
            // The first admin's password hash, kept only until the company database is ready.
            $table->string('pending_admin_password')->nullable();

            $table->string('signup_ip', 45)->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::connection($this->connection)->dropIfExists('tenants');
    }
};
