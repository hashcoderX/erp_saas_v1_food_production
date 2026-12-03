<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Notifications are worked out from live data (what is waiting for whom), so only each user's read and
 * dismissed marks are stored. A notification's key changes when something new arrives, so it shows again.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('notification_reads')) {
            return;
        }
        Schema::create('notification_reads', function (Blueprint $t) {
            $t->id();
            $t->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $t->string('notification_key', 120);
            $t->timestamp('read_at')->nullable();
            $t->timestamp('dismissed_at')->nullable();
            $t->timestamps();
            $t->unique(['user_id', 'notification_key']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('notification_reads');
    }
};
