<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // How and when an employee is expected to work: fixed hours, a fixed shift,
        // rotating shifts, flexible hours or part time. Details live in work_schedule (JSON).
        Schema::table('employees', function (Blueprint $table) {
            if (!Schema::hasColumn('employees', 'work_arrangement')) {
                $table->string('work_arrangement', 30)->nullable()->after('payment_request_type');
            }
            if (!Schema::hasColumn('employees', 'work_schedule')) {
                $table->json('work_schedule')->nullable()->after('work_arrangement');
            }
        });
    }

    public function down(): void
    {
        Schema::table('employees', function (Blueprint $table) {
            foreach (['work_schedule', 'work_arrangement'] as $column) {
                if (Schema::hasColumn('employees', $column)) {
                    $table->dropColumn($column);
                }
            }
        });
    }
};
