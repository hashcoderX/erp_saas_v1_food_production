<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Minutes an employee may arrive after their start time before it counts as late.
        if (Schema::hasTable('payroll_settings') && !Schema::hasColumn('payroll_settings', 'late_grace_minutes')) {
            Schema::table('payroll_settings', function (Blueprint $table) {
                $table->unsignedSmallInteger('late_grace_minutes')->default(0)->after('poya_payment_rate');
            });
        }

        // What each payslip was worked out against (working time, scheduled days, day rate), for the payslip.
        if (Schema::hasTable('payrolls') && !Schema::hasColumn('payrolls', 'calculation_details')) {
            Schema::table('payrolls', function (Blueprint $table) {
                $table->json('calculation_details')->nullable()->after('overtime_amount');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('payroll_settings', 'late_grace_minutes')) {
            Schema::table('payroll_settings', fn (Blueprint $table) => $table->dropColumn('late_grace_minutes'));
        }
        if (Schema::hasColumn('payrolls', 'calculation_details')) {
            Schema::table('payrolls', fn (Blueprint $table) => $table->dropColumn('calculation_details'));
        }
    }
};
