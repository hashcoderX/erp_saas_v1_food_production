<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * VAT is optional per company. When a company is VAT registered (from a date), the ledger separates VAT
 * from sales and from purchases made from VAT-registered suppliers, invoices show the VAT number, and the
 * VAT return report works out what is payable. Selling prices in the system are VAT inclusive.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('companies', function (Blueprint $t) {
            if (!Schema::hasColumn('companies', 'vat_registered')) {
                $t->boolean('vat_registered')->default(false)->after('tax_identification_number');
                $t->string('vat_number', 30)->nullable()->after('vat_registered');
                $t->date('vat_registered_from')->nullable()->after('vat_number');
                $t->decimal('vat_rate', 5, 2)->default(18)->after('vat_registered_from');
                $t->string('vat_filing_period', 10)->default('monthly')->after('vat_rate');
            }
        });
        Schema::table('suppliers', function (Blueprint $t) {
            if (!Schema::hasColumn('suppliers', 'vat_registered')) {
                $t->boolean('vat_registered')->default(false)->after('company');
                $t->string('vat_number', 30)->nullable()->after('vat_registered');
            }
        });
    }

    public function down(): void
    {
        Schema::table('companies', fn (Blueprint $t) => $t->dropColumn(['vat_registered', 'vat_number', 'vat_registered_from', 'vat_rate', 'vat_filing_period']));
        Schema::table('suppliers', fn (Blueprint $t) => $t->dropColumn(['vat_registered', 'vat_number']));
    }
};
