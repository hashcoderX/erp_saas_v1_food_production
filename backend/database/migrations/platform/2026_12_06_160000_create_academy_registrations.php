<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Ceylon ERP Academy registrations from the website (/learn#register): people who want to learn ERP, people looking
 * for a job, or both. The platform team follows them up in Admin › Learners.
 */
return new class extends Migration
{
    protected $connection = 'platform';

    public function up(): void
    {
        Schema::connection($this->connection)->create('academy_registrations', function (Blueprint $table) {
            $table->id();
            $table->string('reference', 20)->unique();
            $table->string('type', 20)->index();            // learner | job_seeker | both
            $table->string('name', 100);
            $table->string('email', 150)->index();
            $table->string('phone', 30);
            $table->string('country', 80);
            $table->string('city', 80)->nullable();
            $table->string('current_status', 30);           // student | employed | not_working | business_owner | other
            $table->string('education', 150)->nullable();
            $table->string('experience', 20);               // none | some | experienced (with ERP or accounts software)
            $table->json('interests')->nullable();          // training modules they care about
            $table->string('study_mode', 20)->nullable();   // online | classroom | either
            $table->string('job_roles', 200)->nullable();   // job seekers: the work they want
            $table->string('cv_link', 255)->nullable();     // job seekers: LinkedIn or an online CV
            $table->boolean('share_with_employers')->default(false);
            $table->text('message')->nullable();
            $table->string('status', 20)->default('new')->index(); // new | contacted | enrolled | certified | placed | closed
            $table->text('admin_notes')->nullable();
            $table->string('ip', 45)->nullable();
            $table->string('user_agent', 255)->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::connection($this->connection)->dropIfExists('academy_registrations');
    }
};
