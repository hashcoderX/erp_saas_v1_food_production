<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Where a purchase order came from: an order raised in advance ("order"), or a direct purchase made when
 * goods were received without one ("direct_grn"). A direct purchase gets an order behind it so stock,
 * payments and the supplier balance work exactly as they do for ordered goods.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasColumn('purchase_orders', 'source')) {
            Schema::table('purchase_orders', function (Blueprint $table) {
                $table->string('source', 20)->default('order')->after('purchase_type');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('purchase_orders', 'source')) {
            Schema::table('purchase_orders', function (Blueprint $table) {
                $table->dropColumn('source');
            });
        }
    }
};
