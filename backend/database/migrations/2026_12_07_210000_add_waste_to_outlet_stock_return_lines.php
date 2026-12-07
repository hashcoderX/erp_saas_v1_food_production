<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * When the factory counts an outlet return in, each unit that arrived either goes back into stock or is
 * marked as waste (damaged, expired, unusable). The waste is kept on the line with its reason and its cost.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('outlet_stock_return_lines')) {
            return;
        }
        Schema::table('outlet_stock_return_lines', function (Blueprint $table) {
            if (!Schema::hasColumn('outlet_stock_return_lines', 'wasted_quantity')) {
                $table->decimal('wasted_quantity', 12, 3)->nullable()->after('restocked_quantity');
            }
            if (!Schema::hasColumn('outlet_stock_return_lines', 'waste_reason')) {
                $table->string('waste_reason', 12)->nullable()->after('wasted_quantity'); // damaged, expired, unusable
            }
            if (!Schema::hasColumn('outlet_stock_return_lines', 'cost_price')) {
                $table->decimal('cost_price', 12, 2)->nullable()->after('unit_price'); // factory cost when counted in
            }
        });
    }

    public function down(): void
    {
        if (!Schema::hasTable('outlet_stock_return_lines')) {
            return;
        }
        Schema::table('outlet_stock_return_lines', function (Blueprint $table) {
            foreach (['wasted_quantity', 'waste_reason', 'cost_price'] as $col) {
                if (Schema::hasColumn('outlet_stock_return_lines', $col)) {
                    $table->dropColumn($col);
                }
            }
        });
    }
};
