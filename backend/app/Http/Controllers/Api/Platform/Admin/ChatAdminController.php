<?php

namespace App\Http\Controllers\Api\Platform\Admin;

use App\Http\Controllers\Controller;
use App\Models\Platform\ChatConversation;
use App\Models\Platform\ChatMessage;
use App\Models\Platform\PlatformAdmin;
use App\Models\Platform\PlatformAuditLog;
use App\Services\Chat\WebsiteChat;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Website chats in the super admin dashboard (Admin › Chats):
 *   GET  chats               list (status, search), newest activity first, with unread counts
 *   GET  chats/unread        unread total for the menu badge
 *   GET  chats/{id}?after=   one chat and its messages after ID; opening it marks the visitor's messages read
 *   POST chats/{id}/messages reply (emailed to the visitor if they have left the website)
 *   POST chats/{id}/status   close or reopen
 */
class ChatAdminController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $q = ChatConversation::query()->orderByDesc('last_message_at')->orderByDesc('id');

        $status = (string) $request->query('status', ChatConversation::OPEN);
        if (in_array($status, [ChatConversation::OPEN, ChatConversation::CLOSED], true)) {
            $q->where('status', $status);
        }
        if ($search = trim((string) $request->query('q', ''))) {
            $like = '%' . str_replace(['%', '_'], ['\%', '\_'], $search) . '%';
            $q->where(fn ($w) => $w->where('name', 'like', $like)->orWhere('email', 'like', $like));
        }

        $page = $q->paginate(min(100, max(10, (int) $request->query('per_page', 30))));
        $last = ChatMessage::whereIn('id', ChatMessage::selectRaw('MAX(id)')->whereIn('conversation_id', collect($page->items())->pluck('id'))->groupBy('conversation_id'))
            ->get()->keyBy('conversation_id');

        return response()->json([
            'success' => true,
            'data' => collect($page->items())->map(fn (ChatConversation $c) => $this->row($c, $last[$c->id] ?? null)),
            'meta' => [
                'total' => $page->total(), 'page' => $page->currentPage(), 'last_page' => $page->lastPage(),
                'counts' => ChatConversation::selectRaw('status, COUNT(*) n')->groupBy('status')->pluck('n', 'status'),
                'unread' => (int) ChatConversation::sum('admin_unread'),
            ],
        ]);
    }

    public function unread(): JsonResponse
    {
        return response()->json(['success' => true, 'data' => [
            'unread' => (int) ChatConversation::sum('admin_unread'),
            'open' => ChatConversation::where('status', ChatConversation::OPEN)->count(),
        ]]);
    }

    public function show(Request $request, int $id): JsonResponse
    {
        $c = ChatConversation::findOrFail($id);
        $after = max(0, (int) $request->query('after', 0));
        $messages = $c->messages()->with('admin:id,name')->where('id', '>', $after)->orderBy('id')->limit(500)->get();
        if ($c->admin_unread > 0) {
            $c->forceFill(['admin_unread' => 0])->save();
        }

        return response()->json(['success' => true, 'data' => $this->detail($c) + [
            'messages' => $messages->map(fn ($m) => WebsiteChat::message($m->setRelation('conversation', $c), true))->values(),
        ]]);
    }

    public function reply(Request $request, int $id): JsonResponse
    {
        $c = ChatConversation::findOrFail($id);
        /** @var PlatformAdmin|null $admin */
        $admin = $request->attributes->get('platform_admin');
        $text = trim((string) $request->input('body'));
        if ($text === '' || mb_strlen($text) > WebsiteChat::MAX_LENGTH) {
            return response()->json(['success' => false, 'message' => $text === '' ? 'Write a reply first.' : 'Replies can be up to 2,000 characters.'], 422);
        }

        $message = DB::connection('platform')->transaction(function () use ($c, $admin, $text) {
            $m = $c->messages()->create(['sender' => ChatMessage::ADMIN, 'platform_admin_id' => $admin?->id, 'body' => $text]);
            $c->forceFill(['status' => ChatConversation::OPEN, 'last_message_at' => now(), 'admin_unread' => 0])->save();
            $c->increment('visitor_unread');

            return $m;
        });
        $message->setRelation('admin', $admin)->setRelation('conversation', $c);

        // Not on the website any more: send the reply by email too.
        $emailed = !$c->visitorOnline();
        if ($emailed) {
            WebsiteChat::emailReply($c, $message);
        }

        return response()->json([
            'success' => true,
            'message' => $emailed ? 'Sent. The visitor is not on the website, so we emailed the reply too.' : 'Sent.',
            'data' => ['message' => WebsiteChat::message($message, true), 'conversation' => $this->detail($c->refresh())],
        ], 201);
    }

    public function status(Request $request, int $id): JsonResponse
    {
        $c = ChatConversation::findOrFail($id);
        $status = (string) $request->input('status');
        if (!in_array($status, [ChatConversation::OPEN, ChatConversation::CLOSED], true)) {
            return response()->json(['success' => false, 'message' => 'Choose open or closed.'], 422);
        }
        $c->forceFill(['status' => $status] + ($status === ChatConversation::CLOSED ? ['admin_unread' => 0] : []))->save();
        PlatformAuditLog::record($request->attributes->get('platform_admin'), null, $status === ChatConversation::CLOSED ? 'chat.close' : 'chat.reopen', ['conversation_id' => $c->id, 'visitor' => $c->email]);

        return response()->json([
            'success' => true,
            'message' => $status === ChatConversation::CLOSED ? 'Chat closed. It opens again if the visitor writes.' : 'Chat reopened.',
            'data' => $this->detail($c),
        ]);
    }

    private function row(ChatConversation $c, ?ChatMessage $last): array
    {
        return [
            'id' => $c->id,
            'name' => $c->name,
            'email' => $c->email,
            'status' => $c->status,
            'unread' => $c->admin_unread,
            'online' => $c->visitorOnline(),
            'last_message' => $last ? ['from' => $last->sender === ChatMessage::ADMIN ? 'team' : 'visitor', 'body' => Str::limit($last->body, 120)] : null,
            'last_message_at' => $c->last_message_at?->toIso8601String(),
        ];
    }

    private function detail(ChatConversation $c): array
    {
        return [
            'id' => $c->id,
            'name' => $c->name,
            'email' => $c->email,
            'status' => $c->status,
            'online' => $c->visitorOnline(),
            'visitor_seen_at' => $c->visitor_seen_at?->toIso8601String(),
            'visitor_unread' => $c->visitor_unread,
            'page' => $c->page,
            'ip' => $c->ip,
            'user_agent' => $c->user_agent,
            'created_at' => $c->created_at?->toIso8601String(),
        ];
    }
}
