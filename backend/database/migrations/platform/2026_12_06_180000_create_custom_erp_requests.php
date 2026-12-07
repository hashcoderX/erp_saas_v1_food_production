<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Custom ERP requests from the website (/custom-erp): businesses outside food manufacturing (a garment factory,
 * a pharmacy chain, a hardware store…) asking us to fit Ceylon ERP to their work. Followed up in Admin › Custom ERP.
 */
return new class extends Migration
{
    protected $connection = 'platform';

    public function up(): void
    {
        Schema::connection($this->connection)->create('custom_erp_requests', function (Blueprint $table) {
            $table->id();
            $table->string('reference', 20)->unique();
            $table->string('industry', 80)->index();
            $table->string('company', 150);
            $table->string('contact_name', 100);
            $table->string('role', 100)->nullable();
            $table->string('email', 150)->index();
            $table->string('phone', 30);
            $table->string('country', 80);
            $table->string('city', 80)->nullable();
            $table->string('company_size', 20);              // 1-10 | 11-50 | 51-200 | 201-500 | 500+
            $table->unsignedSmallInteger('locations')->nullable(); // factories, branches, shops or warehouses
            $table->json('modules')->nullable();             // what they want to manage
            $table->string('current_system', 150)->nullable();
            $table->string('timeline', 20);                  // asap | 1-3_months | 3-6_months | exploring
            $table->string('contact_by', 20)->nullable();    // phone | whatsapp | email | meeting
            $table->text('requirements');
            $table->string('status', 20)->default('new')->index(); // new | contacted | meeting | proposal | won | lost
            $table->text('admin_notes')->nullable();
            $table->string('ip', 45)->nullable();
            $table->string('user_agent', 255)->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::connection($this->connection)->dropIfExists('custom_erp_requests');
    }
};
