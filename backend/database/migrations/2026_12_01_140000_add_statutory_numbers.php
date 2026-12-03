<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Registration numbers needed on EPF, ETF and APIT returns. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('companies', function (Blueprint $t) {
            if (!Schema::hasColumn('companies', 'epf_registration_number')) {
                $t->string('epf_registration_number', 40)->nullable()->after('currency');
            }
            if (!Schema::hasColumn('companies', 'etf_registration_number')) {
                $t->string('etf_registration_number', 40)->nullable()->after('epf_registration_number');
            }
            if (!Schema::hasColumn('companies', 'tax_identification_number')) {
                $t->string('tax_identification_number', 40)->nullable()->after('etf_registration_number');
            }
        });
        Schema::table('employees', function (Blueprint $t) {
            if (!Schema::hasColumn('employees', 'epf_member_number')) {
                $t->string('epf_member_number', 30)->nullable()->after('tin');
            }
        });
    }

    public function down(): void
    {
        Schema::table('companies', fn (Blueprint $t) => $t->dropColumn(['epf_registration_number', 'etf_registration_number', 'tax_identification_number']));
        Schema::table('employees', fn (Blueprint $t) => $t->dropColumn('epf_member_number'));
    }
};
