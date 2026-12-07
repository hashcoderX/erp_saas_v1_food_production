<?php

namespace Tests\Feature;

use App\Models\Platform\ChatConversation;
use App\Models\Platform\PlatformAdmin;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

/** Website chat: a visitor starts a chat, the team replies from the admin panel, unread counts and emails. */
class WebsiteChatTest extends TestCase
{
    private string $token;

    protected function setUp(): void
    {
        parent::setUp();
        config(['database.connections.platform' => ['driver' => 'sqlite', 'database' => ':memory:', 'prefix' => '', 'foreign_key_constraints' => true]]);
        Artisan::call('migrate', ['--database' => 'platform', '--path' => 'database/migrations/platform', '--force' => true]);
        config(['tenancy.enabled' => true]);

        PlatformAdmin::create(['name' => 'Nimal Perera', 'email' => 'owner@ceylonerp.test', 'password' => 'Correct-horse-42']);
        $this->token = $this->postJson('/api/platform/admin/login', ['email' => 'owner@ceylonerp.test', 'password' => 'Correct-horse-42'])
            ->assertOk()->json('data.token');
    }

    private function admin(): array
    {
        return ['Authorization' => "Bearer {$this->token}"];
    }

    public function test_visitor_and_team_chat(): void
    {

        // Bad input and bots are refused.
        $this->postJson('/api/platform/chat/start', ['name' => 'A', 'email' => 'nope', 'message' => ''])->assertStatus(422);
        $this->postJson('/api/platform/chat/start', ['name' => 'Bot', 'email' => 'b@x.test', 'message' => 'hi', 'fax' => '1'])->assertStatus(422);

        $start = $this->postJson('/api/platform/chat/start', ['name' => 'Kamala Silva', 'email' => 'Kamala@Bakery.test', 'message' => 'Do you support two bakeries?', 'page' => '/pricing'])
            ->assertCreated()->assertJsonPath('data.messages.0.from', 'visitor')->assertJsonPath('data.conversation.unread', 0);
        $visitor = ['X-Chat-Token' => $start->json('data.token')];
        $id = $start->json('data.conversation.id');
        $this->assertSame('kamala@bakery.test', ChatConversation::find($id)->email);
        $this->assertNull(ChatConversation::find($id)->getAttribute('token')); // only the hash is stored

        // The team sees it as unread, in the list and the menu badge.
        $this->getJson('/api/platform/admin/chats/unread', $this->admin())->assertJsonPath('data.unread', 1);
        $this->getJson('/api/platform/admin/chats', $this->admin())->assertOk()
            ->assertJsonPath('data.0.name', 'Kamala Silva')->assertJsonPath('data.0.unread', 1)->assertJsonPath('data.0.online', true);
        $this->getJson('/api/platform/admin/overview', $this->admin())->assertJsonPath('data.chats.unread', 1);

        // Opening it marks it read.
        $this->getJson("/api/platform/admin/chats/$id", $this->admin())->assertOk()->assertJsonCount(1, 'data.messages');
        $this->getJson('/api/platform/admin/chats/unread', $this->admin())->assertJsonPath('data.unread', 0);

        // Reply while the visitor is on the website: no email. Visitors see only the first name.
        Mail::fake();
        $this->postJson("/api/platform/admin/chats/$id/messages", ['body' => ''], $this->admin())->assertStatus(422);
        $this->postJson("/api/platform/admin/chats/$id/messages", ['body' => 'Yes, both on one plan.'], $this->admin())
            ->assertCreated()->assertJsonPath('message', 'Sent.')->assertJsonPath('data.message.name', 'Nimal Perera');
        Mail::assertNothingOutgoing();

        $poll = $this->getJson('/api/platform/chat?after=0&open=1', $visitor)->assertOk();
        $this->assertCount(2, $poll->json('data.messages'));
        $this->assertSame('Nimal', $poll->json('data.messages.1.name'));
        $this->assertSame('team', $poll->json('data.messages.1.from'));
        $last = $poll->json('data.messages.1.id');
        $this->getJson("/api/platform/chat?after=$last", $visitor)->assertJsonCount(0, 'data.messages');

        // The visitor writes again.
        $this->postJson('/api/platform/chat/messages', ['body' => '  '], $visitor)->assertStatus(422);
        $this->postJson('/api/platform/chat/messages', ['body' => 'Great, thanks!'], $visitor)->assertCreated();
        $this->getJson('/api/platform/admin/chats/unread', $this->admin())->assertJsonPath('data.unread', 1);

        // Close; a new visitor message opens it again.
        $this->postJson("/api/platform/admin/chats/$id/status", ['status' => 'closed'], $this->admin())->assertOk()->assertJsonPath('data.status', 'closed');
        $this->getJson('/api/platform/admin/chats', $this->admin())->assertJsonCount(0, 'data');
        $this->getJson('/api/platform/admin/chats?status=closed', $this->admin())->assertJsonCount(1, 'data');
        $this->postJson('/api/platform/chat/messages', ['body' => 'One more question'], $visitor)->assertCreated()->assertJsonPath('data.conversation.status', 'open');

        // The visitor has left: the reply is emailed too.
        ChatConversation::where('id', $id)->update(['visitor_seen_at' => now()->subMinutes(5)]);
        $this->postJson("/api/platform/admin/chats/$id/messages", ['body' => 'Answer by email'], $this->admin())
            ->assertCreated()->assertJsonPath('message', 'Sent. The visitor is not on the website, so we emailed the reply too.');

        // A wrong token gets nothing.
        $this->getJson('/api/platform/chat', ['X-Chat-Token' => 'wrong'])->assertNotFound();
        $this->postJson('/api/platform/chat/messages', ['body' => 'hi'])->assertNotFound();

        // Only the platform team can read chats.
        $this->getJson('/api/platform/admin/chats')->assertStatus(401);
    }
}
