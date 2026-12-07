<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Stock sent to an outlet now waits for the outlet to receive it. Until then it is "pending": it has left
 * the factory but is not yet counted in the outlet's stock. The outlet accepts it (noting anything that
 * arrived short) or sends it all back, which returns it to the factory's stock.
 *
 * Transfers made before this were counted at the outlet straight away, so they are marked as accepted.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('stock_transfers', function (Blueprint $table) {
            if (!Schema::hasColumn('stock_transfers', 'status')) {
                $table->string('status', 20)->default('accepted')->after('quantity');
                $table->index(['outlet_id', 'status']);
            }
            if (!Schema::hasColumn('stock_transfers', 'received_quantity')) {
                $table->decimal('received_quantity', 12, 2)->nullable()->after('status');
            }
            if (!Schema::hasColumn('stock_transfers', 'received_by')) {
                $table->foreignId('received_by')->nullable()->after('received_quantity');
            }
            if (!Schema::hasColumn('stock_transfers', 'received_at')) {
                $table->timestamp('received_at')->nullable()->after('received_by');
            }
            if (!Schema::hasColumn('stock_transfers', 'receive_note')) {
                $table->string('receive_note', 255)->nullable()->after('received_at');
            }
        });
    }

    public function down(): void
    {
        Schema::table('stock_transfers', function (Blueprint $table) {
            if (Schema::hasColumn('stock_transfers', 'status')) {
                $table->dropIndex(['outlet_id', 'status']);
            }
            foreach (['receive_note', 'received_at', 'received_by', 'received_quantity', 'status'] as $column) {
                if (Schema::hasColumn('stock_transfers', $column)) {
                    $table->dropColumn($column);
                }
            }
        });
    }
};
