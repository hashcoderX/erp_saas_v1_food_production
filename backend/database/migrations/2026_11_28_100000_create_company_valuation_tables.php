<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    private const PERMISSIONS = [
        'valuation.view' => 'View company valuation',
        'valuation.view_details' => 'View valuation source balances and financial details',
        'valuation.create_snapshot' => 'Save company valuation snapshots',
        'valuation.adjust' => 'Enter market-value adjustments',
        'valuation.approve' => 'Approve or reject market-value adjustments',
        'valuation.export' => 'Export and print valuation reports',
    ];

    public function up(): void
    {
        // Impairment is tracked separately from depreciation (NBV = cost - depreciation - impairment).
        if (Schema::hasTable('assets') && !Schema::hasColumn('assets', 'accumulated_impairment')) {
            Schema::table('assets', function (Blueprint $table) {
                $table->decimal('accumulated_impairment', 15, 2)->default(0)->after('accumulated_depreciation');
            });
        }

        // Widen the event type so new event kinds (impairment) need no enum rebuild.
        if (Schema::hasTable('asset_events')) {
            Schema::table('asset_events', function (Blueprint $table) {
                $table->string('event_type', 30)->change();
            });
        }

        if (!Schema::hasTable('valuation_adjustments')) {
            Schema::create('valuation_adjustments', function (Blueprint $table) {
                $table->id();
                $table->string('reference', 40)->unique();
                $table->foreignId('company_id')->nullable()->constrained('companies')->nullOnDelete();
                $table->enum('side', ['asset', 'liability']);
                $table->string('line_key', 60); // valuation line the adjustment applies to
                $table->string('description');
                $table->date('effective_date');
                $table->decimal('book_amount', 15, 2); // book value of the item at entry time
                $table->decimal('adjusted_amount', 15, 2); // documented market value
                $table->string('basis', 120); // e.g. "Independent valuer report"
                $table->string('evidence_reference', 120)->nullable();
                $table->text('notes')->nullable();
                $table->enum('status', ['pending', 'approved', 'rejected', 'withdrawn'])->default('pending');
                $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
                $table->foreignId('reviewed_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamp('reviewed_at')->nullable();
                $table->text('review_note')->nullable();
                $table->timestamps();

                $table->index(['status', 'effective_date']);
            });
        }

        if (!Schema::hasTable('valuation_snapshots')) {
            Schema::create('valuation_snapshots', function (Blueprint $table) {
                $table->id();
                $table->string('reference', 40)->unique();
                $table->foreignId('company_id')->nullable()->constrained('companies')->nullOnDelete(); // null = consolidated
                $table->date('valuation_date');
                $table->enum('method', ['book_value', 'adjusted_nav']);
                $table->decimal('current_assets', 18, 2);
                $table->decimal('non_current_assets', 18, 2);
                $table->decimal('current_liabilities', 18, 2);
                $table->decimal('non_current_liabilities', 18, 2);
                $table->decimal('total_assets', 18, 2);
                $table->decimal('total_liabilities', 18, 2);
                $table->decimal('net_asset_value', 18, 2);
                $table->decimal('adjustments_total', 18, 2)->default(0);
                $table->decimal('adjusted_net_asset_value', 18, 2);
                $table->boolean('is_complete')->default(false); // false when any source was unavailable
                $table->json('breakdown'); // lines, adjustments, ratios and data warnings, frozen
                $table->text('notes')->nullable();
                $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();

                $table->index(['company_id', 'valuation_date']);
            });
        }

        if (!Schema::hasTable('valuation_audit_logs')) {
            Schema::create('valuation_audit_logs', function (Blueprint $table) {
                $table->id();
                $table->string('action', 40); // adjustment_created, adjustment_approved, snapshot_created, report_exported ...
                $table->string('subject_type', 40)->nullable();
                $table->unsignedBigInteger('subject_id')->nullable();
                $table->foreignId('company_id')->nullable()->constrained('companies')->nullOnDelete();
                $table->json('details')->nullable();
                $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
                $table->string('ip_address', 45)->nullable();
                $table->timestamp('created_at')->useCurrent();

                $table->index(['subject_type', 'subject_id']);
            });
        }

        if (Schema::hasTable('permissions')) {
            $now = now();
            foreach (self::PERMISSIONS as $name => $description) {
                if (!DB::table('permissions')->where('name', $name)->exists()) {
                    DB::table('permissions')->insert([
                        'name' => $name,
                        'module' => 'valuation',
                        'description' => $description,
                        'is_active' => true,
                        'created_at' => $now,
                        'updated_at' => $now,
                    ]);
                }
            }
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('valuation_audit_logs');
        Schema::dropIfExists('valuation_snapshots');
        Schema::dropIfExists('valuation_adjustments');

        if (Schema::hasTable('permissions')) {
            DB::table('permissions')->whereIn('name', array_keys(self::PERMISSIONS))->delete();
        }
        if (Schema::hasColumn('assets', 'accumulated_impairment')) {
            Schema::table('assets', fn (Blueprint $table) => $table->dropColumn('accumulated_impairment'));
        }
    }
};
