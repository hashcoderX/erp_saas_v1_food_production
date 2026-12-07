<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The POS hardware each outlet runs on (device, screen, counters, receipt printer and add-ons),
 * so the outlet POS can show the screen layout that suits that hardware.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('outlets', function (Blueprint $table) {
            $table->string('pos_device', 20)->nullable()->after('status');
            $table->string('pos_screen_size', 20)->nullable()->after('pos_device');
            $table->unsignedTinyInteger('pos_counters')->default(1)->after('pos_screen_size');
            $table->string('printer_paper', 10)->nullable()->after('pos_counters');
            $table->string('printer_connection', 20)->nullable()->after('printer_paper');
            $table->boolean('has_barcode_scanner')->default(false)->after('printer_connection');
            $table->boolean('has_cash_drawer')->default(false)->after('has_barcode_scanner');
            $table->boolean('has_weighing_scale')->default(false)->after('has_cash_drawer');
            $table->text('pos_notes')->nullable()->after('has_weighing_scale');
        });
    }

    public function down(): void
    {
        Schema::table('outlets', function (Blueprint $table) {
            $table->dropColumn([
                'pos_device', 'pos_screen_size', 'pos_counters', 'printer_paper', 'printer_connection',
                'has_barcode_scanner', 'has_cash_drawer', 'has_weighing_scale', 'pos_notes',
            ]);
        });
    }
};
