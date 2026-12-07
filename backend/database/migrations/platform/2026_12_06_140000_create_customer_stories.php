<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Customer stories shown on the public website (home page, "Customer stories"). The platform team adds and
 * publishes them in the admin panel (Admin › Customers). One story can be featured: it is shown large, with results.
 */
return new class extends Migration
{
    protected $connection = 'platform';

    public function up(): void
    {
        Schema::connection($this->connection)->create('customer_stories', function (Blueprint $table) {
            $table->id();
            $table->string('company', 120);
            $table->string('industry', 60);
            $table->string('place', 80)->nullable();
            $table->string('person', 100);
            $table->string('role', 100)->nullable();
            $table->text('quote');
            $table->json('results')->nullable();        // [{value, label}], shown with the featured story
            $table->string('logo_path', 255)->nullable(); // on the local disk, served by the API
            $table->boolean('is_featured')->default(false);
            $table->boolean('is_published')->default(false)->index();
            $table->unsignedInteger('sort_order')->default(0);
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::connection($this->connection)->dropIfExists('customer_stories');
    }
};
