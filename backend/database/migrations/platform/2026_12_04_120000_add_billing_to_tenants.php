<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Subscriptions: the saved card (as the provider's token, never the card number), the paid-up date,
 * the next charge, and a record of every charge.
 */
return new class extends Migration
{
    protected $connection = 'platform';

    public function up(): void
    {
        Schema::connection($this->connection)->table('tenants', function (Blueprint $table) {
            // trialing → active; past_due when a charge fails; canceled.
            $table->string('billing_status', 20)->nullable()->after('plan')->index();
            $table->timestamp('paid_until')->nullable()->after('trial_ends_at');
            $table->timestamp('next_charge_at')->nullable()->after('paid_until')->index();
            $table->unsignedTinyInteger('charge_attempts')->default(0)->after('next_charge_at');
            $table->string('last_charge_error', 255)->nullable()->after('charge_attempts');

            $table->string('card_order_id', 40)->nullable()->unique()->after('last_charge_error');
            $table->text('card_token')->nullable()->after('card_order_id');   // encrypted provider token
            $table->string('card_brand', 20)->nullable()->after('card_token');
            $table->string('card_masked', 30)->nullable()->after('card_brand'); // ************4242
            $table->string('card_expiry', 4)->nullable()->after('card_masked'); // MMYY
            $table->timestamp('card_saved_at')->nullable()->after('card_expiry');
        });

        Schema::connection($this->connection)->create('tenant_payments', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->string('order_id', 60)->unique();
            $table->decimal('amount', 10, 2);
            $table->char('currency', 3);
            $table->string('status', 12); // pending, paid, failed
            $table->string('provider', 20);
            $table->string('provider_payment_id', 60)->nullable();
            $table->string('message', 255)->nullable();
            $table->timestamp('period_start')->nullable();
            $table->timestamp('period_end')->nullable();
            $table->timestamps();
            $table->index(['tenant_id', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::connection($this->connection)->dropIfExists('tenant_payments');
        Schema::connection($this->connection)->table('tenants', function (Blueprint $table) {
            $table->dropColumn(['billing_status', 'paid_until', 'next_charge_at', 'charge_attempts', 'last_charge_error',
                'card_order_id', 'card_token', 'card_brand', 'card_masked', 'card_expiry', 'card_saved_at']);
        });
    }
};
