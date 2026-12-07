<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

/**
 * Each outlet's POS link: /outlet-pos/access/{pos_access_key}. The key only says which outlet the POS
 * screen belongs to; staff still sign in, and only that outlet's own login and its active cashiers can.
 * Making a new key retires the old link.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('outlets', function (Blueprint $table) {
            $table->string('pos_access_key', 64)->nullable()->unique()->after('user_id');
        });

        DB::table('outlets')->whereNull('pos_access_key')->orderBy('id')->pluck('id')->each(function ($id) {
            DB::table('outlets')->where('id', $id)->update(['pos_access_key' => Str::random(32)]);
        });
    }

    public function down(): void
    {
        Schema::table('outlets', function (Blueprint $table) {
            $table->dropUnique(['pos_access_key']);
            $table->dropColumn('pos_access_key');
        });
    }
};
