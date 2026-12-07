<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * A supplier added from the Ceylon ERP supplier directory remembers which directory entry it came from,
 * so the same directory supplier is never added twice and the directory can show it as "Added".
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('suppliers', function (Blueprint $table) {
            $table->unsignedBigInteger('directory_supplier_id')->nullable()->after('status')->index();
        });
    }

    public function down(): void
    {
        Schema::table('suppliers', function (Blueprint $table) {
            $table->dropIndex(['directory_supplier_id']);
            $table->dropColumn('directory_supplier_id');
        });
    }
};
