<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Website chat: visitors of the public website chat with the Ceylon ERP team, who reply from the admin panel.
 *   chat_conversations  one per visitor chat; the visitor's browser holds a secret token (only its hash is kept)
 *   chat_messages       the messages, from the visitor or from a team member
 */
return new class extends Migration
{
    protected $connection = 'platform';

    public function up(): void
    {
        $schema = Schema::connection($this->connection);

        $schema->create('chat_conversations', function (Blueprint $table) {
            $table->id();
            $table->char('token_hash', 64)->unique();     // sha256 of the visitor's token
            $table->string('name', 100);
            $table->string('email', 150)->index();
            $table->string('status', 10)->default('open')->index(); // open | closed
            $table->unsignedInteger('admin_unread')->default(0);   // visitor messages the team has not opened
            $table->unsignedInteger('visitor_unread')->default(0); // team replies the visitor has not seen
            $table->timestamp('last_message_at')->nullable()->index();
            $table->timestamp('visitor_seen_at')->nullable();      // last time the visitor's browser checked in
            $table->string('page', 255)->nullable();               // where on the website the chat started
            $table->string('ip', 45)->nullable();
            $table->string('user_agent', 255)->nullable();
            $table->timestamps();
        });

        $schema->create('chat_messages', function (Blueprint $table) {
            $table->id();
            $table->foreignId('conversation_id')->constrained('chat_conversations')->cascadeOnDelete();
            $table->string('sender', 10); // visitor | admin
            $table->foreignId('platform_admin_id')->nullable()->constrained('platform_admins')->nullOnDelete();
            $table->text('body');
            $table->timestamps();
            $table->index(['conversation_id', 'id']);
        });
    }

    public function down(): void
    {
        $schema = Schema::connection($this->connection);
        $schema->dropIfExists('chat_messages');
        $schema->dropIfExists('chat_conversations');
    }
};
