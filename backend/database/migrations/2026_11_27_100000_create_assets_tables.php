<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('assets')) {
            Schema::create('assets', function (Blueprint $table) {
                $table->id();
                $table->string('asset_code', 40)->unique();
                $table->string('name');
                $table->string('category', 80);
                $table->foreignId('company_id')->nullable()->constrained('companies')->nullOnDelete();
                $table->foreignId('department_id')->nullable()->constrained('departments')->nullOnDelete();
                $table->foreignId('supplier_id')->nullable()->constrained('suppliers')->nullOnDelete();
                $table->foreignId('responsible_employee_id')->nullable()->constrained('employees')->nullOnDelete();
                $table->date('purchase_date');
                $table->decimal('purchase_cost', 15, 2);
                $table->string('serial_number', 120)->nullable();
                $table->decimal('useful_life_years', 6, 2);
                $table->enum('depreciation_method', ['straight_line', 'declining_balance'])->default('straight_line');
                $table->decimal('depreciation_rate', 6, 2)->nullable(); // % per year, declining balance only
                $table->decimal('residual_value', 15, 2)->default(0);
                $table->decimal('current_market_value', 15, 2)->nullable();
                // Carrying amount = cost + revaluation adjustments - accumulated depreciation
                $table->decimal('book_value', 15, 2);
                $table->decimal('accumulated_depreciation', 15, 2)->default(0);
                $table->date('depreciated_to')->nullable();
                $table->enum('condition', ['new', 'good', 'fair', 'poor', 'damaged'])->default('good');
                $table->enum('status', ['active', 'in_maintenance', 'idle', 'disposed', 'sold', 'lost'])->default('active');
                $table->date('last_verified_at')->nullable();
                $table->date('disposed_at')->nullable();
                $table->text('notes')->nullable();
                $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();

                $table->index(['status', 'category']);
                $table->index('company_id');
            });
        }

        if (!Schema::hasTable('asset_attachments')) {
            Schema::create('asset_attachments', function (Blueprint $table) {
                $table->id();
                $table->foreignId('asset_id')->constrained('assets')->cascadeOnDelete();
                $table->enum('attachment_type', ['invoice', 'warranty', 'photo', 'other'])->default('other');
                $table->string('file_path');
                $table->string('original_name');
                $table->string('mime_type', 120)->nullable();
                $table->unsignedBigInteger('file_size')->nullable();
                $table->foreignId('uploaded_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();
            });
        }

        if (!Schema::hasTable('asset_events')) {
            Schema::create('asset_events', function (Blueprint $table) {
                $table->id();
                $table->foreignId('asset_id')->constrained('assets')->cascadeOnDelete();
                $table->enum('event_type', [
                    'registered',
                    'updated',
                    'depreciation',
                    'revaluation',
                    'transfer',
                    'maintenance',
                    'disposal',
                    'verification',
                ]);
                $table->date('event_date');
                $table->decimal('amount', 15, 2)->nullable();
                $table->decimal('book_value_before', 15, 2)->nullable();
                $table->decimal('book_value_after', 15, 2)->nullable();
                $table->foreignId('from_company_id')->nullable()->constrained('companies')->nullOnDelete();
                $table->foreignId('to_company_id')->nullable()->constrained('companies')->nullOnDelete();
                $table->foreignId('from_department_id')->nullable()->constrained('departments')->nullOnDelete();
                $table->foreignId('to_department_id')->nullable()->constrained('departments')->nullOnDelete();
                $table->json('details')->nullable();
                $table->text('notes')->nullable();
                $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();

                $table->index(['asset_id', 'event_date']);
                $table->index(['event_type', 'event_date']);
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('asset_events');
        Schema::dropIfExists('asset_attachments');
        Schema::dropIfExists('assets');
    }
};
