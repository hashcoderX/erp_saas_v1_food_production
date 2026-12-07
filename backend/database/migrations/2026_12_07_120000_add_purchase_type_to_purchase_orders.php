<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * What a purchase order buys: raw materials for production, or finished products bought in to sell as
 * they are. Orders made before this were all for raw materials, except ones whose lines are all finished
 * goods, which are marked as finished-product orders.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasColumn('purchase_orders', 'purchase_type')) {
            Schema::table('purchase_orders', function (Blueprint $table) {
                $table->string('purchase_type', 20)->default('raw_material')->after('supplier_id');
            });
        }

        if (Schema::hasTable('purchase_order_items') && Schema::hasTable('inventory_items')) {
            $finishedOnly = DB::table('purchase_order_items as poi')
                ->join('inventory_items as ii', 'ii.id', '=', 'poi.inventory_item_id')
                ->groupBy('poi.purchase_order_id')
                ->havingRaw("SUM(CASE WHEN ii.type = 'finished_good' THEN 0 ELSE 1 END) = 0")
                ->pluck('poi.purchase_order_id');
            if ($finishedOnly->isNotEmpty()) {
                DB::table('purchase_orders')->whereIn('id', $finishedOnly)->update(['purchase_type' => 'finished_good']);
            }
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('purchase_orders', 'purchase_type')) {
            Schema::table('purchase_orders', function (Blueprint $table) {
                $table->dropColumn('purchase_type');
            });
        }
    }
};
