<?php

use App\Support\Tenancy\Features;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Platform control: plans (price + included features), per-company feature overrides,
 * the platform team's own logins, and a record of everything they change.
 */
return new class extends Migration
{
    protected $connection = 'platform';

    public function up(): void
    {
        $schema = Schema::connection($this->connection);

        $schema->create('plans', function (Blueprint $table) {
            $table->id();
            $table->string('code', 30)->unique();          // stored on tenants.plan
            $table->string('name', 60);
            $table->decimal('price', 10, 2);
            $table->char('currency', 3)->default('USD');
            $table->unsignedSmallInteger('interval_days')->default(7);
            $table->json('features');                      // list of Features keys
            $table->boolean('is_default')->default(false); // given to new registrations
            $table->boolean('is_active')->default(true);
            $table->timestamps();
        });

        $schema->table('tenants', function (Blueprint $table) {
            $table->json('feature_overrides')->nullable()->after('plan'); // {"assistant": false, ...}
            $table->text('admin_notes')->nullable()->after('feature_overrides');
            $table->string('suspended_reason', 255)->nullable()->after('admin_notes');
        });

        $schema->create('platform_admins', function (Blueprint $table) {
            $table->id();
            $table->string('name', 100);
            $table->string('email', 150)->unique();
            $table->string('password');
            $table->boolean('is_active')->default(true);
            $table->timestamp('last_login_at')->nullable();
            $table->timestamps();
        });

        $schema->create('platform_admin_tokens', function (Blueprint $table) {
            $table->id();
            $table->foreignId('platform_admin_id')->constrained('platform_admins')->cascadeOnDelete();
            $table->char('token_hash', 64)->unique();
            $table->string('ip', 45)->nullable();
            $table->timestamp('last_used_at')->nullable();
            $table->timestamp('expires_at');
            $table->timestamp('created_at')->nullable();
        });

        $schema->create('platform_audit_logs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('platform_admin_id')->nullable()->constrained('platform_admins')->nullOnDelete();
            $table->foreignId('tenant_id')->nullable()->constrained('tenants')->nullOnDelete();
            $table->string('action', 40);
            $table->json('details')->nullable();
            $table->string('ip', 45)->nullable();
            $table->timestamp('created_at')->nullable();
            $table->index(['tenant_id', 'created_at']);
        });

        // The $10 Basic plan, with every feature to start with (the platform team can switch features off).
        DB::connection($this->connection)->table('plans')->insert([
            'code' => 'basic',
            'name' => 'Basic',
            'price' => 10.00,
            'currency' => 'USD',
            'interval_days' => 7,
            'features' => json_encode(Features::keys()),
            'is_default' => true,
            'is_active' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        DB::connection($this->connection)->table('tenants')->whereIn('plan', ['weekly', 'trial'])->update(['plan' => 'basic']);
    }

    public function down(): void
    {
        $schema = Schema::connection($this->connection);
        $schema->dropIfExists('platform_audit_logs');
        $schema->dropIfExists('platform_admin_tokens');
        $schema->dropIfExists('platform_admins');
        $schema->table('tenants', fn (Blueprint $t) => $t->dropColumn(['feature_overrides', 'admin_notes', 'suspended_reason']));
        $schema->dropIfExists('plans');
    }
};
