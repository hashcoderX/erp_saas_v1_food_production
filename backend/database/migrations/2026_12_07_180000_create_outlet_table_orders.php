<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Table bills at the outlet POS: a bill opened for a table that guests keep ordering on (in rounds) and
 * pay at the end of the meal. Every round is kept with who added it and when; removed items are kept too,
 * marked void with the reason. When the bill is paid it becomes an ordinary outlet sale.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('outlet_table_orders')) {
            Schema::create('outlet_table_orders', function (Blueprint $table) {
                $table->id();
                $table->foreignId('outlet_id');
                $table->string('table_label', 20);
                $table->unsignedSmallInteger('guests')->nullable();
                $table->string('customer_name', 120)->nullable();
                $table->foreignId('loyalty_customer_id')->nullable();
                $table->string('status', 12)->default('open'); // open, billed, cancelled
                $table->foreignId('opened_by')->nullable();
                $table->timestamp('opened_at')->nullable();
                $table->foreignId('closed_by')->nullable();
                $table->timestamp('closed_at')->nullable();
                $table->foreignId('outlet_sale_id')->nullable();
                $table->string('cancel_reason')->nullable();
                $table->timestamps();

                $table->index(['outlet_id', 'status']);
            });
        }

        if (!Schema::hasTable('outlet_table_order_lines')) {
            Schema::create('outlet_table_order_lines', function (Blueprint $table) {
                $table->id();
                $table->foreignId('table_order_id')->index();
                $table->foreignId('inventory_item_id');
                $table->string('item_name');
                $table->decimal('quantity', 12, 3);
                $table->unsignedSmallInteger('round')->default(1);
                $table->string('round_ref', 64)->nullable();
                $table->foreignId('added_by')->nullable();
                $table->timestamp('added_at')->nullable();
                $table->foreignId('voided_by')->nullable();
                $table->timestamp('voided_at')->nullable();
                $table->string('void_reason')->nullable();
                $table->timestamps();

                $table->index(['table_order_id', 'round_ref']);
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('outlet_table_order_lines');
        Schema::dropIfExists('outlet_table_orders');
    }
};
