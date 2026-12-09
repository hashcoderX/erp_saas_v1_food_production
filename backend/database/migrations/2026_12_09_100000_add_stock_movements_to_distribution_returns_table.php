<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Returns now remember what they did to stock, so a reject or delete can undo exactly that.
 *
 *  - stock_movements: one entry per return line (plus one per exchange replacement given out), with the
 *    product, qty, where the stock went ("load" or "warehouse") and whether it is applied right now.
 *    Returns saved before this column have no entries, so rejecting them changes no stock.
 *  - invoice_already_adjusted: the invoice form folds the return value into the invoice discount before
 *    saving, so the return must not take it off the invoice total again. Returns the invoice form saved
 *    earlier are marked by their "Return mode: DEDUCT FROM INVOICE" note.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('distribution_returns')) {
            return;
        }

        Schema::table('distribution_returns', function (Blueprint $table) {
            if (!Schema::hasColumn('distribution_returns', 'stock_movements')) {
                $table->json('stock_movements')->nullable()->after('exchange_quantity');
            }
            if (!Schema::hasColumn('distribution_returns', 'invoice_already_adjusted')) {
                $table->boolean('invoice_already_adjusted')->default(false)->after('settlement_amount');
            }
        });

        DB::table('distribution_returns')
            ->whereNotNull('distribution_invoice_id')
            ->whereIn('settlement_type', ['bill_deduction', 'cash_refund'])
            ->where('notes', 'like', '%Return mode: DEDUCT FROM INVOICE%')
            ->update(['invoice_already_adjusted' => true]);
    }

    public function down(): void
    {
        if (!Schema::hasTable('distribution_returns')) {
            return;
        }

        Schema::table('distribution_returns', function (Blueprint $table) {
            if (Schema::hasColumn('distribution_returns', 'stock_movements')) {
                $table->dropColumn('stock_movements');
            }
            if (Schema::hasColumn('distribution_returns', 'invoice_already_adjusted')) {
                $table->dropColumn('invoice_already_adjusted');
            }
        });
    }
};
