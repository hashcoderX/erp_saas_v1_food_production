<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The supplier directory: suppliers register on the public website, the platform team approves them, and
 * companies using Ceylon ERP find them inside the ERP and add them to their own supplier list.
 *   directory_suppliers  one row per registered supplier (pending → approved / rejected; hidden later if needed)
 *   supplier_links       which company added which supplier (one row per supplier per company database)
 */
return new class extends Migration
{
    protected $connection = 'platform';

    public function up(): void
    {
        $schema = Schema::connection($this->connection);

        $schema->create('directory_suppliers', function (Blueprint $table) {
            $table->id();
            $table->string('company_name', 120);
            $table->string('contact_person', 100);
            $table->string('email', 150)->index();
            $table->string('phone', 20);
            $table->string('address', 255)->nullable();
            $table->string('district', 40);            // where the supplier is based
            $table->json('serves');                    // districts delivered to, or ["Island-wide"]
            $table->json('categories');                // DirectorySupplier::CATEGORIES keys
            $table->text('description')->nullable();   // what they supply, brands, minimum orders…
            $table->string('website', 200)->nullable();
            $table->string('business_reg_no', 40)->nullable();
            $table->string('status', 12)->default('pending')->index(); // pending, approved, rejected, hidden
            $table->string('review_note', 255)->nullable();            // reason given when rejected or hidden
            $table->foreignId('reviewed_by')->nullable()->constrained('platform_admins')->nullOnDelete();
            $table->timestamp('reviewed_at')->nullable();
            $table->string('signup_ip', 45)->nullable();
            $table->timestamps();
        });

        $schema->create('supplier_links', function (Blueprint $table) {
            $table->id();
            $table->foreignId('directory_supplier_id')->constrained('directory_suppliers')->cascadeOnDelete();
            $table->foreignId('tenant_id')->nullable()->constrained('tenants')->nullOnDelete(); // null: the original installation
            $table->string('company_database', 64);
            $table->string('company_name', 120);
            $table->unsignedBigInteger('local_supplier_id')->nullable(); // suppliers.id in the company's database
            $table->string('added_by', 100)->nullable();
            $table->timestamps();
            $table->unique(['directory_supplier_id', 'company_database']);
        });
    }

    public function down(): void
    {
        Schema::connection($this->connection)->dropIfExists('supplier_links');
        Schema::connection($this->connection)->dropIfExists('directory_suppliers');
    }
};
