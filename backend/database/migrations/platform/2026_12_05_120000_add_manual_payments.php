<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Payments recorded by the platform team (cash, bank transfer, cheque…), next to the automatic card charges:
 * how the company paid and which admin recorded it. The receipt or slip number goes in provider_payment_id.
 */
return new class extends Migration
{
    protected $connection = 'platform';

    public function up(): void
    {
        Schema::connection($this->connection)->table('tenant_payments', function (Blueprint $table) {
            $table->string('method', 20)->nullable()->after('provider');
            $table->unsignedBigInteger('recorded_by')->nullable()->after('message'); // platform_admins.id; null for card charges
        });
    }

    public function down(): void
    {
        Schema::connection($this->connection)->table('tenant_payments', function (Blueprint $table) {
            $table->dropColumn(['method', 'recorded_by']);
        });
    }
};
