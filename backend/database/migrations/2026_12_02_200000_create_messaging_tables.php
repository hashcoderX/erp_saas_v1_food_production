<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Internal messages between users: direct conversations (two people) and named groups.
 * A participant's last_read_message_id drives unread counts and "seen" marks.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('conversations')) {
            Schema::create('conversations', function (Blueprint $t) {
                $t->id();
                $t->string('type', 10);                          // direct | group
                $t->string('title', 120)->nullable();            // groups only
                $t->string('direct_key', 40)->nullable()->unique(); // "small-large" user ids, so a pair has one conversation
                $t->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
                $t->timestamp('last_message_at')->nullable();
                $t->timestamps();
                $t->index('last_message_at');
            });
        }
        if (!Schema::hasTable('conversation_participants')) {
            Schema::create('conversation_participants', function (Blueprint $t) {
                $t->id();
                $t->foreignId('conversation_id')->constrained('conversations')->cascadeOnDelete();
                $t->foreignId('user_id')->constrained('users')->cascadeOnDelete();
                $t->string('role', 10)->default('member');       // owner | member
                $t->unsignedBigInteger('last_read_message_id')->default(0);
                $t->timestamp('joined_at')->nullable();
                $t->timestamp('left_at')->nullable();
                $t->timestamps();
                $t->unique(['conversation_id', 'user_id']);
                $t->index(['user_id', 'left_at']);
            });
        }
        if (!Schema::hasTable('messages')) {
            Schema::create('messages', function (Blueprint $t) {
                $t->id();
                $t->foreignId('conversation_id')->constrained('conversations')->cascadeOnDelete();
                $t->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
                $t->string('kind', 10)->default('text');          // text | system ("Asela added Nimal")
                $t->text('body');
                $t->timestamp('edited_at')->nullable();
                $t->timestamp('deleted_at')->nullable();
                $t->timestamps();
                $t->index(['conversation_id', 'id']);
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('messages');
        Schema::dropIfExists('conversation_participants');
        Schema::dropIfExists('conversations');
    }
};
