<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Stock an outlet sends back to the factory: leftovers at closing time, or expired or damaged goods.
 * The outlet records what it is sending (it leaves the outlet's stock straight away); the factory counts
 * it in and says, per line, how much goes back on the shelf. Damaged or expired goods are written off.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('outlet_stock_returns')) {
            Schema::create('outlet_stock_returns', function (Blueprint $table) {
                $table->id();
                $table->foreignId('outlet_id');
                $table->string('reference', 40)->unique();
                $table->string('reason', 12)->default('leftover'); // leftover, expired, damaged, other
                $table->string('note')->nullable();
                $table->string('status', 12)->default('pending'); // pending, received, cancelled
                $table->string('business_model', 20)->nullable();
                $table->decimal('discount_percent', 5, 2)->default(0);
                $table->foreignId('sent_by')->nullable();
                $table->timestamp('sent_at')->nullable();
                $table->foreignId('received_by')->nullable();
                $table->timestamp('received_at')->nullable();
                $table->string('receive_note')->nullable();
                $table->foreignId('cancelled_by')->nullable();
                $table->timestamp('cancelled_at')->nullable();
                $table->timestamps();
                $table->index(['outlet_id', 'status']);
            });
        }

        if (!Schema::hasTable('outlet_stock_return_lines')) {
            Schema::create('outlet_stock_return_lines', function (Blueprint $table) {
                $table->id();
                $table->foreignId('return_id');
                $table->foreignId('inventory_item_id');
                $table->string('item_name', 150);
                $table->string('unit', 20)->nullable();
                $table->decimal('quantity', 12, 3);
                $table->decimal('received_quantity', 12, 3)->nullable();
                $table->decimal('restocked_quantity', 12, 3)->nullable();
                $table->decimal('sell_price', 12, 2)->default(0);
                $table->decimal('unit_price', 12, 2)->default(0); // what the outlet paid per unit (franchise credit)
                $table->timestamps();
                $table->index('return_id');
                $table->index('inventory_item_id');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('outlet_stock_return_lines');
        Schema::dropIfExists('outlet_stock_returns');
    }
};
