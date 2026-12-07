<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * An outlet can have several cashiers, each with a login and a counter of their own.
 * The POS hardware (device, screen, receipt printer and add-ons) belongs to the counter, so it moves here
 * from the outlet. An outlet that already had hardware recorded gets it as its first cashier,
 * linked to the outlet's existing login.
 */
return new class extends Migration
{
    private const HARDWARE = [
        'pos_device', 'pos_screen_size', 'printer_paper', 'printer_connection',
        'has_barcode_scanner', 'has_cash_drawer', 'has_weighing_scale', 'pos_notes',
    ];

    public function up(): void
    {
        Schema::create('outlet_cashiers', function (Blueprint $table) {
            $table->id();
            $table->foreignId('outlet_id')->constrained('outlets')->cascadeOnDelete();
            $table->foreignId('user_id')->unique()->constrained('users')->cascadeOnDelete();
            $table->string('name');
            $table->string('phone', 20)->nullable();
            $table->string('counter_name', 50);
            $table->string('status', 20)->default('active');
            $table->string('pos_device', 20);
            $table->string('pos_screen_size', 20)->nullable();
            $table->string('printer_paper', 10);
            $table->string('printer_connection', 20)->nullable();
            $table->boolean('has_barcode_scanner')->default(false);
            $table->boolean('has_cash_drawer')->default(false);
            $table->boolean('has_weighing_scale')->default(false);
            $table->text('pos_notes')->nullable();
            $table->timestamps();
            $table->index(['outlet_id', 'status']);
        });

        $outlets = DB::table('outlets')->whereNotNull('pos_device')->whereNotNull('printer_paper')->whereNotNull('user_id')->get();
        foreach ($outlets as $outlet) {
            $user = DB::table('users')->where('id', $outlet->user_id)->first();
            if (!$user) {
                continue;
            }
            DB::table('outlet_cashiers')->insert([
                'outlet_id' => $outlet->id,
                'user_id' => $user->id,
                'name' => $user->name,
                'phone' => null,
                'counter_name' => 'Counter 1',
                'status' => 'active',
                'pos_device' => $outlet->pos_device,
                'pos_screen_size' => $outlet->pos_screen_size,
                'printer_paper' => $outlet->printer_paper,
                'printer_connection' => $outlet->printer_connection,
                'has_barcode_scanner' => $outlet->has_barcode_scanner,
                'has_cash_drawer' => $outlet->has_cash_drawer,
                'has_weighing_scale' => $outlet->has_weighing_scale,
                'pos_notes' => $outlet->pos_notes,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }

        Schema::table('outlets', function (Blueprint $table) {
            $table->dropColumn([...self::HARDWARE, 'pos_counters']);
        });
    }

    public function down(): void
    {
        Schema::table('outlets', function (Blueprint $table) {
            $table->string('pos_device', 20)->nullable()->after('credit_days');
            $table->string('pos_screen_size', 20)->nullable()->after('pos_device');
            $table->unsignedTinyInteger('pos_counters')->default(1)->after('pos_screen_size');
            $table->string('printer_paper', 10)->nullable()->after('pos_counters');
            $table->string('printer_connection', 20)->nullable()->after('printer_paper');
            $table->boolean('has_barcode_scanner')->default(false)->after('printer_connection');
            $table->boolean('has_cash_drawer')->default(false)->after('has_barcode_scanner');
            $table->boolean('has_weighing_scale')->default(false)->after('has_cash_drawer');
            $table->text('pos_notes')->nullable()->after('has_weighing_scale');
        });

        // Put the first cashier's counter back on the outlet.
        foreach (DB::table('outlet_cashiers')->orderBy('id')->get()->groupBy('outlet_id') as $outletId => $cashiers) {
            $first = $cashiers->first();
            DB::table('outlets')->where('id', $outletId)->update(
                collect(self::HARDWARE)->mapWithKeys(fn ($c) => [$c => $first->{$c}])->all() + ['pos_counters' => min(255, $cashiers->count())]
            );
        }

        Schema::dropIfExists('outlet_cashiers');
    }
};
