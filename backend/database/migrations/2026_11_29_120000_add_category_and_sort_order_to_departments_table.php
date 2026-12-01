<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Category and position come from the default department list, so the saved list
        // keeps the grouping and order people confirmed.
        Schema::table('departments', function (Blueprint $table) {
            if (!Schema::hasColumn('departments', 'category')) {
                $table->string('category', 100)->nullable()->after('name');
            }
            if (!Schema::hasColumn('departments', 'sort_order')) {
                $table->unsignedInteger('sort_order')->nullable()->after('category');
            }
        });
    }

    public function down(): void
    {
        Schema::table('departments', function (Blueprint $table) {
            foreach (['sort_order', 'category'] as $column) {
                if (Schema::hasColumn('departments', $column)) {
                    $table->dropColumn($column);
                }
            }
        });
    }
};
