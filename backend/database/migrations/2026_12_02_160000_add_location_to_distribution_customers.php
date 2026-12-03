<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Where each shop is: picked on Google Maps or taken from the phone's GPS when the shop is registered. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('distribution_customers', function (Blueprint $t) {
            if (!Schema::hasColumn('distribution_customers', 'latitude')) {
                $t->decimal('latitude', 10, 7)->nullable()->after('address');
                $t->decimal('longitude', 10, 7)->nullable()->after('latitude');
                $t->decimal('location_accuracy', 8, 2)->nullable()->after('longitude'); // metres, when taken by GPS
                $t->string('location_source', 10)->nullable()->after('location_accuracy'); // gps | map | manual
                $t->timestamp('location_captured_at')->nullable()->after('location_source');
            }
        });
    }

    public function down(): void
    {
        Schema::table('distribution_customers', fn (Blueprint $t) => $t->dropColumn(['latitude', 'longitude', 'location_accuracy', 'location_source', 'location_captured_at']));
    }
};
