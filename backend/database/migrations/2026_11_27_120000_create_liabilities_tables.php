<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('liabilities')) {
            Schema::create('liabilities', function (Blueprint $table) {
                $table->id();
                $table->string('liability_code', 40)->unique();
                $table->string('name');
                $table->enum('classification', ['current', 'non_current']);
                $table->string('category', 80);
                $table->string('creditor');
                $table->string('reference', 120)->nullable(); // loan / account / bill number
                $table->foreignId('company_id')->nullable()->constrained('companies')->nullOnDelete();
                $table->decimal('original_amount', 15, 2);
                $table->decimal('interest_rate', 6, 3)->default(0); // % per year
                $table->enum('interest_method', ['reducing_balance', 'flat', 'none'])->default('reducing_balance');
                $table->enum('repayment_frequency', ['monthly', 'quarterly', 'annually', 'one_time'])->default('monthly');
                $table->date('start_date');
                $table->date('maturity_date')->nullable();
                $table->date('first_payment_date');
                $table->decimal('instalment_amount', 15, 2)->nullable();
                $table->decimal('outstanding_balance', 15, 2); // principal still owed
                $table->enum('status', ['active', 'settled', 'written_off'])->default('active');
                $table->date('settled_at')->nullable();
                $table->text('notes')->nullable();
                $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();

                $table->index(['status', 'classification']);
            });
        }

        if (!Schema::hasTable('liability_instalments')) {
            Schema::create('liability_instalments', function (Blueprint $table) {
                $table->id();
                $table->foreignId('liability_id')->constrained('liabilities')->cascadeOnDelete();
                $table->unsignedInteger('instalment_no');
                $table->date('due_date');
                $table->decimal('opening_balance', 15, 2);
                $table->decimal('principal_due', 15, 2);
                $table->decimal('interest_due', 15, 2)->default(0);
                $table->decimal('principal_paid', 15, 2)->default(0);
                $table->decimal('interest_paid', 15, 2)->default(0);
                $table->date('paid_at')->nullable();
                $table->timestamps();

                $table->unique(['liability_id', 'instalment_no']);
                $table->index('due_date');
            });
        }

        if (!Schema::hasTable('liability_payments')) {
            Schema::create('liability_payments', function (Blueprint $table) {
                $table->id();
                $table->foreignId('liability_id')->constrained('liabilities')->cascadeOnDelete();
                $table->date('payment_date');
                $table->decimal('amount', 15, 2);
                $table->decimal('principal_portion', 15, 2)->default(0);
                $table->decimal('interest_portion', 15, 2)->default(0);
                $table->decimal('penalty', 15, 2)->default(0); // late fee, not part of the schedule
                $table->enum('payment_method', ['cash', 'bank_transfer', 'cheque', 'standing_order', 'other'])->default('bank_transfer');
                $table->string('reference', 120)->nullable();
                $table->text('notes')->nullable();
                $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();

                $table->index(['liability_id', 'payment_date']);
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('liability_payments');
        Schema::dropIfExists('liability_instalments');
        Schema::dropIfExists('liabilities');
    }
};
