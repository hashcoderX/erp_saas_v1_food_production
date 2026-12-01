<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // A GRN records what purchasing received; stock only goes up once the store keeper accepts it.
        Schema::table('goods_received_notes', function (Blueprint $table) {
            if (!Schema::hasColumn('goods_received_notes', 'store_status')) {
                $table->string('store_status', 20)->default('pending')->after('status'); // pending | accepted | rejected
                $table->unsignedBigInteger('store_action_by')->nullable()->after('store_status');
                $table->timestamp('store_action_at')->nullable()->after('store_action_by');
                $table->text('store_note')->nullable()->after('store_action_at');
                $table->index('store_status');
            }
        });

        // GRNs made before this change already added their stock.
        DB::table('goods_received_notes')->update(['store_status' => 'accepted']);
    }

    public function down(): void
    {
        Schema::table('goods_received_notes', function (Blueprint $table) {
            if (Schema::hasColumn('goods_received_notes', 'store_status')) {
                $table->dropIndex(['store_status']);
                $table->dropColumn(['store_status', 'store_action_by', 'store_action_at', 'store_note']);
            }
        });
    }
};
