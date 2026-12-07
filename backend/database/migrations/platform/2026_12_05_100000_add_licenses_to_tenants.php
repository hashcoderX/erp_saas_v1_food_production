<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Manual licences: the platform team can activate a company without a card, choose its free period
 * and the date its licence expires, and issue it a licence key. A licensed company is never charged by card.
 */
return new class extends Migration
{
    protected $connection = 'platform';

    public function up(): void
    {
        Schema::connection($this->connection)->table('tenants', function (Blueprint $table) {
            $table->timestamp('trial_starts_at')->nullable()->after('plan');
            $table->string('license_key', 40)->nullable()->unique()->after('card_saved_at');
            $table->timestamp('license_issued_at')->nullable()->after('license_key');
            $table->timestamp('license_expires_at')->nullable()->after('license_issued_at');
        });
    }

    public function down(): void
    {
        Schema::connection($this->connection)->table('tenants', function (Blueprint $table) {
            $table->dropUnique(['license_key']);
            $table->dropColumn(['trial_starts_at', 'license_key', 'license_issued_at', 'license_expires_at']);
        });
    }
};
