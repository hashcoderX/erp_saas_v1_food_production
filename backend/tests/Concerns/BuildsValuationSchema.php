<?php

namespace Tests\Concerns;

use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The project migrations use MySQL-only statements, so valuation tests build the
 * tables the valuation reads (same columns, in-memory SQLite) instead of migrating.
 */
trait BuildsValuationSchema
{
    protected function buildValuationSchema(): void
    {
        // Read by the API access policy (module locks) on every request.
        Schema::create('dashboard_widget_permissions', function (Blueprint $t) {
            $t->id();
            $t->unsignedBigInteger('user_id');
            $t->string('widget_key');
            $t->boolean('is_visible')->default(true);
            $t->timestamp('hidden_at')->nullable();
            $t->timestamps();
        });

        Schema::create('companies', function (Blueprint $t) {
            $t->id();
            $t->string('name');
            $t->decimal('current_cash_balance', 15, 2)->default(0);
            $t->decimal('current_bank_balance', 15, 2)->default(0);
            $t->decimal('current_cheque_balance', 15, 2)->default(0);
            $t->timestamps();
        });
        foreach (['company_bank_accounts', 'company_cheque_accounts'] as $table) {
            Schema::create($table, function (Blueprint $t) {
                $t->id();
                $t->foreignId('company_id');
                $t->decimal('current_balance', 15, 2)->default(0);
                $t->timestamps();
            });
        }
        foreach (['petty_cash_transactions', 'delivery_cash_transactions'] as $table) {
            Schema::create($table, function (Blueprint $t) {
                $t->id();
                $t->date('date');
                $t->string('type');
                $t->decimal('amount', 15, 2);
                $t->timestamps();
            });
        }
        Schema::create('inventory_items', function (Blueprint $t) {
            $t->id();
            $t->string('name')->default('Item');
            $t->string('type');
            $t->decimal('current_stock', 15, 3)->default(0);
            $t->decimal('purchase_price', 15, 2)->nullable();
            $t->decimal('unit_price', 15, 2)->nullable();
            $t->timestamps();
        });
        Schema::create('production_orders', function (Blueprint $t) {
            $t->id();
            $t->timestamp('started_at')->nullable();
            $t->timestamp('completed_at')->nullable();
            $t->timestamp('cancelled_at')->nullable();
            $t->timestamps();
        });
        Schema::create('distribution_invoices', function (Blueprint $t) {
            $t->id();
            $t->date('invoice_date');
            $t->decimal('total', 15, 2);
            $t->decimal('paid_amount', 15, 2)->default(0);
            $t->string('status')->default('pending');
            $t->boolean('is_dispatch_order')->default(false);
            $t->timestamps();
        });
        Schema::create('distribution_payments', function (Blueprint $t) {
            $t->id();
            $t->foreignId('distribution_invoice_id');
            $t->date('payment_date');
            $t->decimal('amount', 15, 2);
            $t->string('status')->default('received');
            $t->timestamps();
        });
        Schema::create('distribution_customers', function (Blueprint $t) {
            $t->id();
            $t->decimal('outstanding', 15, 2)->default(0);
            $t->timestamps();
        });
        Schema::create('outlet_sales', function (Blueprint $t) {
            $t->id();
            $t->date('sale_date');
            $t->string('status')->nullable();
            $t->decimal('balance_amount', 15, 2)->default(0);
            $t->timestamps();
        });
        Schema::create('advance_payments', function (Blueprint $t) {
            $t->id();
            $t->date('date');
            $t->string('advance_type');
            $t->string('accounting_classification');
            $t->string('entry_type');
            $t->decimal('amount', 15, 2);
            $t->foreignId('company_id')->nullable();
            $t->string('reference')->nullable();
            $t->timestamps();
        });
        Schema::create('suppliers', function (Blueprint $t) {
            $t->id();
            $t->string('name')->default('Supplier');
            $t->decimal('outstanding_balance', 15, 2)->default(0);
            $t->timestamps();
        });
        Schema::create('goods_received_notes', function (Blueprint $t) {
            $t->id();
            $t->string('grn_number');
            $t->date('received_date');
            $t->string('status')->default('approved');
            $t->decimal('net_amount', 15, 2);
            $t->decimal('paid_amount', 15, 2)->default(0);
            $t->timestamp('paid_at')->nullable();
            $t->foreignId('payment_company_id')->nullable();
            $t->timestamps();
        });
        Schema::create('payrolls', function (Blueprint $t) {
            $t->id();
            $t->foreignId('branch_id')->nullable();
            $t->string('month_year');
            $t->decimal('net_salary', 15, 2);
            $t->string('status')->default('pending');
            $t->timestamps();
        });
        Schema::create('departments', fn (Blueprint $t) => $t->id());
        Schema::create('employees', fn (Blueprint $t) => $t->id());

        Schema::create('assets', function (Blueprint $t) {
            $t->id();
            $t->string('asset_code')->unique();
            $t->string('name');
            $t->string('category');
            $t->foreignId('company_id')->nullable();
            $t->foreignId('department_id')->nullable();
            $t->foreignId('supplier_id')->nullable();
            $t->foreignId('responsible_employee_id')->nullable();
            $t->date('purchase_date');
            $t->decimal('purchase_cost', 15, 2);
            $t->string('serial_number')->nullable();
            $t->decimal('useful_life_years', 6, 2);
            $t->string('depreciation_method')->default('straight_line');
            $t->decimal('depreciation_rate', 6, 2)->nullable();
            $t->decimal('residual_value', 15, 2)->default(0);
            $t->decimal('current_market_value', 15, 2)->nullable();
            $t->decimal('book_value', 15, 2);
            $t->decimal('accumulated_depreciation', 15, 2)->default(0);
            $t->decimal('accumulated_impairment', 15, 2)->default(0);
            $t->date('depreciated_to')->nullable();
            $t->string('condition')->default('good');
            $t->string('status')->default('active');
            $t->date('last_verified_at')->nullable();
            $t->date('disposed_at')->nullable();
            $t->text('notes')->nullable();
            $t->foreignId('created_by')->nullable();
            $t->timestamps();
        });
        Schema::create('asset_events', function (Blueprint $t) {
            $t->id();
            $t->foreignId('asset_id');
            $t->string('event_type', 30);
            $t->date('event_date');
            $t->decimal('amount', 15, 2)->nullable();
            $t->decimal('book_value_before', 15, 2)->nullable();
            $t->decimal('book_value_after', 15, 2)->nullable();
            $t->foreignId('from_company_id')->nullable();
            $t->foreignId('to_company_id')->nullable();
            $t->foreignId('from_department_id')->nullable();
            $t->foreignId('to_department_id')->nullable();
            $t->json('details')->nullable();
            $t->text('notes')->nullable();
            $t->foreignId('created_by')->nullable();
            $t->timestamps();
        });

        Schema::create('liabilities', function (Blueprint $t) {
            $t->id();
            $t->string('liability_code')->unique();
            $t->string('name');
            $t->string('classification');
            $t->string('category');
            $t->string('creditor')->default('Creditor');
            $t->string('reference')->nullable();
            $t->foreignId('company_id')->nullable();
            $t->decimal('original_amount', 15, 2);
            $t->decimal('interest_rate', 6, 3)->default(0);
            $t->string('interest_method')->default('none');
            $t->string('repayment_frequency')->default('monthly');
            $t->date('start_date');
            $t->date('maturity_date')->nullable();
            $t->date('first_payment_date');
            $t->decimal('instalment_amount', 15, 2)->nullable();
            $t->decimal('outstanding_balance', 15, 2);
            $t->string('status')->default('active');
            $t->date('settled_at')->nullable();
            $t->text('notes')->nullable();
            $t->foreignId('created_by')->nullable();
            $t->timestamps();
        });
        Schema::create('liability_instalments', function (Blueprint $t) {
            $t->id();
            $t->foreignId('liability_id');
            $t->unsignedInteger('instalment_no');
            $t->date('due_date');
            $t->decimal('opening_balance', 15, 2);
            $t->decimal('principal_due', 15, 2);
            $t->decimal('interest_due', 15, 2)->default(0);
            $t->decimal('principal_paid', 15, 2)->default(0);
            $t->decimal('interest_paid', 15, 2)->default(0);
            $t->date('paid_at')->nullable();
            $t->timestamps();
        });
        Schema::create('liability_payments', function (Blueprint $t) {
            $t->id();
            $t->foreignId('liability_id');
            $t->date('payment_date');
            $t->decimal('amount', 15, 2);
            $t->decimal('principal_portion', 15, 2)->default(0);
            $t->decimal('interest_portion', 15, 2)->default(0);
            $t->decimal('penalty', 15, 2)->default(0);
            $t->string('payment_method')->default('cash');
            $t->string('reference')->nullable();
            $t->text('notes')->nullable();
            $t->foreignId('created_by')->nullable();
            $t->timestamps();
        });

        // Auth & permissions
        Schema::create('users', function (Blueprint $t) {
            $t->id();
            $t->string('name');
            $t->string('email')->unique();
            $t->string('password');
            $t->string('role')->nullable();
            $t->foreignId('employee_id')->nullable();
            $t->foreignId('branch_id')->nullable();
            $t->rememberToken();
            $t->timestamps();
        });
        Schema::create('roles', function (Blueprint $t) {
            $t->id();
            $t->string('name')->unique();
            $t->text('description')->nullable();
            $t->boolean('is_active')->default(true);
            $t->timestamps();
        });
        Schema::create('permissions', function (Blueprint $t) {
            $t->id();
            $t->string('name')->unique();
            $t->string('module')->nullable();
            $t->text('description')->nullable();
            $t->boolean('is_active')->default(true);
            $t->timestamps();
        });
        Schema::create('user_roles', function (Blueprint $t) {
            $t->id();
            $t->foreignId('user_id');
            $t->foreignId('role_id');
            $t->timestamp('assigned_at')->nullable();
            $t->foreignId('assigned_by')->nullable();
            $t->timestamps();
        });
        Schema::create('role_permissions', function (Blueprint $t) {
            $t->id();
            $t->foreignId('role_id');
            $t->foreignId('permission_id');
            $t->timestamps();
        });
        Schema::create('personal_access_tokens', function (Blueprint $t) {
            $t->id();
            $t->morphs('tokenable');
            $t->string('name');
            $t->string('token', 64)->unique();
            $t->text('abilities')->nullable();
            $t->timestamp('last_used_at')->nullable();
            $t->timestamp('expires_at')->nullable();
            $t->timestamps();
        });

        // Valuation tables: same columns as the real migration.
        Schema::create('valuation_adjustments', function (Blueprint $t) {
            $t->id();
            $t->string('reference', 40)->unique();
            $t->foreignId('company_id')->nullable();
            $t->string('side');
            $t->string('line_key', 60);
            $t->string('description');
            $t->date('effective_date');
            $t->decimal('book_amount', 15, 2);
            $t->decimal('adjusted_amount', 15, 2);
            $t->string('basis', 120);
            $t->string('evidence_reference', 120)->nullable();
            $t->text('notes')->nullable();
            $t->string('status')->default('pending');
            $t->foreignId('created_by')->nullable();
            $t->foreignId('reviewed_by')->nullable();
            $t->timestamp('reviewed_at')->nullable();
            $t->text('review_note')->nullable();
            $t->timestamps();
        });
        Schema::create('valuation_snapshots', function (Blueprint $t) {
            $t->id();
            $t->string('reference', 40)->unique();
            $t->foreignId('company_id')->nullable();
            $t->date('valuation_date');
            $t->string('method');
            foreach (['current_assets', 'non_current_assets', 'current_liabilities', 'non_current_liabilities', 'total_assets', 'total_liabilities', 'net_asset_value', 'adjustments_total', 'adjusted_net_asset_value'] as $col) {
                $t->decimal($col, 18, 2)->default(0);
            }
            $t->boolean('is_complete')->default(false);
            $t->json('breakdown');
            $t->text('notes')->nullable();
            $t->foreignId('created_by')->nullable();
            $t->timestamps();
        });
        Schema::create('valuation_audit_logs', function (Blueprint $t) {
            $t->id();
            $t->string('action', 40);
            $t->string('subject_type', 40)->nullable();
            $t->unsignedBigInteger('subject_id')->nullable();
            $t->foreignId('company_id')->nullable();
            $t->json('details')->nullable();
            $t->foreignId('user_id')->nullable();
            $t->string('ip_address', 45)->nullable();
            $t->timestamp('created_at')->nullable();
        });
    }
}
