<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Counter sales from the outlet POS: how the bill was paid when it is split between cash and card,
 * the cash handed over (for the change on the receipt), and whether it was dine-in, takeaway or delivery.
 * Older sales leave these empty; their payment is still described by payment_type and paid_amount.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('outlet_sales', function (Blueprint $table) {
            if (!Schema::hasColumn('outlet_sales', 'order_type')) {
                $table->string('order_type', 20)->nullable()->after('payment_type');
            }
            if (!Schema::hasColumn('outlet_sales', 'cash_amount')) {
                $table->decimal('cash_amount', 15, 2)->nullable()->after('order_type');
            }
            if (!Schema::hasColumn('outlet_sales', 'card_amount')) {
                $table->decimal('card_amount', 15, 2)->nullable()->after('cash_amount');
            }
            if (!Schema::hasColumn('outlet_sales', 'cash_tendered')) {
                $table->decimal('cash_tendered', 15, 2)->nullable()->after('card_amount');
            }
            // Set by the POS screen for each bill, so a bill sent twice (a double tap, a retry after the
            // connection dropped) is saved once.
            if (!Schema::hasColumn('outlet_sales', 'client_ref')) {
                $table->string('client_ref', 64)->nullable()->after('cash_tendered');
                $table->unique(['outlet_id', 'client_ref']);
            }
        });
    }

    public function down(): void
    {
        Schema::table('outlet_sales', function (Blueprint $table) {
            if (Schema::hasColumn('outlet_sales', 'client_ref')) {
                $table->dropUnique(['outlet_id', 'client_ref']);
                $table->dropColumn('client_ref');
            }
            foreach (['cash_tendered', 'card_amount', 'cash_amount', 'order_type'] as $column) {
                if (Schema::hasColumn('outlet_sales', $column)) {
                    $table->dropColumn($column);
                }
            }
        });
    }
};
