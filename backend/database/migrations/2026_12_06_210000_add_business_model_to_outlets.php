<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * How each outlet does business with the factory.
 *  - company_owned: the factory's own shop. Stock is moved there at no charge and sold at the factory's prices.
 *  - franchise: an independent shop that buys stock at a discount off the selling price
 *    (sells for 100, 30% discount, so the outlet pays 70), on delivery or on credit.
 * Each transfer line keeps the prices used at the time, so later changes to an outlet's
 * discount or an item's price don't rewrite what was already supplied.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('outlets', function (Blueprint $table) {
            $table->string('business_model', 20)->default('company_owned')->after('status');
            $table->decimal('franchise_discount', 5, 2)->nullable()->after('business_model');
            $table->string('payment_terms', 20)->nullable()->after('franchise_discount');
            $table->unsignedSmallInteger('credit_days')->nullable()->after('payment_terms');
        });

        Schema::table('stock_transfers', function (Blueprint $table) {
            $table->string('business_model', 20)->nullable()->after('quantity');
            $table->decimal('sell_price', 15, 2)->nullable()->after('business_model');
            $table->decimal('discount_percent', 5, 2)->default(0)->after('sell_price');
            $table->decimal('unit_price', 15, 2)->nullable()->after('discount_percent');
            $table->decimal('line_total', 15, 2)->nullable()->after('unit_price');
        });
    }

    public function down(): void
    {
        Schema::table('stock_transfers', function (Blueprint $table) {
            $table->dropColumn(['business_model', 'sell_price', 'discount_percent', 'unit_price', 'line_total']);
        });

        Schema::table('outlets', function (Blueprint $table) {
            $table->dropColumn(['business_model', 'franchise_discount', 'payment_terms', 'credit_days']);
        });
    }
};
