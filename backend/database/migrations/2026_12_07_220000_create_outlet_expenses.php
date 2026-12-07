<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Running costs of an outlet (rent, electricity, water, cleaning, repairs…), recorded at the outlet POS.
 * Paid from the cash drawer, by bank, or by head office. A mistake is voided with a reason, never deleted.
 * Company-owned outlets' expenses go to the ledger under "Outlet running expenses".
 */
return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('outlet_expenses')) {
            Schema::create('outlet_expenses', function (Blueprint $table) {
                $table->id();
                $table->foreignId('outlet_id');
                $table->string('reference', 40)->unique();
                $table->string('client_ref', 64)->nullable(); // the same form sent twice is saved once
                $table->string('category', 20); // rent, electricity, water, phone_internet, transport, cleaning, repairs, supplies, staff_welfare, licences, other
                $table->string('payee', 120)->nullable();
                $table->string('description')->nullable();
                $table->decimal('amount', 14, 2);
                $table->date('expense_date');
                $table->string('period', 7)->nullable(); // YYYY-MM the bill or rent is for
                $table->string('paid_from', 12); // drawer, bank, head_office
                $table->string('payment_reference', 60)->nullable(); // bill, receipt or cheque number
                $table->string('business_model', 20)->nullable();
                $table->string('status', 10)->default('recorded'); // recorded, void
                $table->foreignId('recorded_by')->nullable();
                $table->foreignId('voided_by')->nullable();
                $table->timestamp('voided_at')->nullable();
                $table->string('void_reason')->nullable();
                $table->timestamps();
                $table->index(['outlet_id', 'expense_date']);
                $table->index(['outlet_id', 'category', 'period']);
                $table->unique(['outlet_id', 'client_ref']);
            });
        }

        // Its own expense account, so outlet running costs show separately in the profit and loss.
        if (Schema::hasTable('gl_accounts') && !DB::table('gl_accounts')->where('system_key', 'outlet_expenses')->exists()) {
            $code = '6600';
            while (DB::table('gl_accounts')->where('code', $code)->exists()) {
                $code = (string) ((int) $code + 1);
            }
            DB::table('gl_accounts')->insert([
                'code' => $code, 'name' => 'Outlet running expenses', 'type' => 'expense', 'subtype' => 'operating',
                'system_key' => 'outlet_expenses', 'is_active' => true, 'created_at' => now(), 'updated_at' => now(),
            ]);
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('outlet_expenses');
    }
};
