<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Supplier payments against GRNs. Purchasing (or accounts) raises a payment; money leaves the company
 * accounts only when the main account approves it.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('grn_payments')) {
            return;
        }

        Schema::create('grn_payments', function (Blueprint $table) {
            $table->id();
            $table->string('payment_number', 30)->unique();
            $table->foreignId('goods_received_note_id')->constrained('goods_received_notes')->cascadeOnDelete();
            $table->foreignId('supplier_id')->nullable()->constrained('suppliers')->nullOnDelete();
            $table->string('source', 20)->default('settlement'); // on_time | settlement
            $table->string('payment_type', 30);
            $table->decimal('amount', 15, 2);
            $table->foreignId('company_id')->nullable()->constrained('companies')->nullOnDelete();
            $table->foreignId('bank_account_id')->nullable()->constrained('company_bank_accounts')->nullOnDelete();
            $table->string('reference')->nullable();
            $table->string('bank_name')->nullable();
            $table->string('cheque_number', 120)->nullable();
            $table->date('cheque_date')->nullable();
            $table->date('payment_date')->nullable();
            $table->text('note')->nullable();
            $table->string('status', 20)->default('pending'); // pending | approved | rejected
            $table->foreignId('requested_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('decided_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('decided_at')->nullable();
            $table->text('decision_note')->nullable();
            $table->foreignId('main_cash_transaction_id')->nullable()->constrained('main_cash_transactions')->nullOnDelete();
            $table->timestamps();

            $table->index(['status', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('grn_payments');
    }
};
