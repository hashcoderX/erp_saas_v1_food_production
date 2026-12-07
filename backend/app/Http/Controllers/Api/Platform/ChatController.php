<?php

namespace App\Http\Controllers\Api\Platform;

use App\Http\Controllers\Controller;
use App\Models\Platform\ChatConversation;
use App\Models\Platform\ChatMessage;
use App\Services\Chat\WebsiteChat;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;

/**
 * Chat box on the public website (visitor side):
 *   POST /api/platform/chat/start      name, email and first message; returns the chat's secret token
 *   GET  /api/platform/chat?after=ID   new messages (header X-Chat-Token); also marks the team's replies as seen
 *   POST /api/platform/chat/messages   send a message (header X-Chat-Token)
 * The token is the only key to a chat: the browser keeps it, the database keeps only its hash.
 */
class ChatController extends Controller
{
    public function start(Request $request): JsonResponse
    {
        // Hidden field that people never see: anything in it means a bot filled the form.
        if (filled($request->input('fax'))) {
            return response()->json(['success' => false, 'message' => 'Please check the form and try again.'], 422);
        }

        $validator = Validator::make($request->all(), [
            'name' => ['required', 'string', 'min:2', 'max:100'],
            'email' => ['required', 'string', 'email:rfc', 'max:150'],
            'message' => ['required', 'string', 'max:' . WebsiteChat::MAX_LENGTH],
            'page' => ['nullable', 'string', 'max:255'],
        ], [], ['message' => 'message']);
        if ($validator->fails()) {
            return response()->json(['success' => false, 'message' => $validator->errors()->first(), 'errors' => $validator->errors()], 422);
        }
        $data = $validator->validated();
        $text = trim($data['message']);
        if ($text === '') {
            return response()->json(['success' => false, 'message' => 'Please write a message.', 'errors' => ['message' => ['Please write a message.']]], 422);
        }

        // 5 new chats per connection per hour (none when developing).
        if (!app()->environment('local', 'testing')) {
            $key = 'website-chat:' . $request->ip();
            if (RateLimiter::tooManyAttempts($key, 5)) {
                return response()->json(['success' => false, 'message' => 'Too many chats from this connection. Please call 070 293 2000 or try again later.'], 429);
            }
            RateLimiter::hit($key, 3600);
        }

        $token = Str::random(48);
        [$conversation, $message] = DB::connection('platform')->transaction(function () use ($data, $text, $token, $request) {
            $c = ChatConversation::create([
                'token_hash' => ChatConversation::hashToken($token),
                'name' => trim($data['name']),
                'email' => strtolower(trim($data['email'])),
                'status' => ChatConversation::OPEN,
                'admin_unread' => 1,
                'visitor_unread' => 0,
                'last_message_at' => now(),
                'visitor_seen_at' => now(),
                'page' => $data['page'] ?? null,
                'ip' => $request->ip(),
                'user_agent' => Str::limit((string) $request->userAgent(), 250, ''),
            ]);
            $m = $c->messages()->create(['sender' => ChatMessage::VISITOR, 'body' => $text]);

            return [$c, $m];
        });

        WebsiteChat::notifyTeam($conversation, $text);

        return response()->json(['success' => true, 'data' => [
            'token' => $token,
            'conversation' => $this->conversation($conversation),
            'messages' => [WebsiteChat::message($message->setRelation('conversation', $conversation))],
        ]], 201);
    }

    public function poll(Request $request): JsonResponse
    {
        $c = ChatConversation::findByToken($request->header('X-Chat-Token'));
        if (!$c) {
            return $this->gone();
        }

        $after = max(0, (int) $request->query('after', 0));
        $messages = $c->messages()->with('admin:id,name')->where('id', '>', $after)->orderBy('id')->limit(200)->get();
        $c->forceFill(['visitor_seen_at' => now(), 'visitor_unread' => $request->boolean('open') ? 0 : $c->visitor_unread])->save();

        return response()->json(['success' => true, 'data' => [
            'conversation' => $this->conversation($c),
            'messages' => $messages->map(fn ($m) => WebsiteChat::message($m->setRelation('conversation', $c)))->values(),
        ]]);
    }

    public function send(Request $request): JsonResponse
    {
        $c = ChatConversation::findByToken($request->header('X-Chat-Token'));
        if (!$c) {
            return $this->gone();
        }

        $text = trim((string) $request->input('body'));
        if ($text === '' || mb_strlen($text) > WebsiteChat::MAX_LENGTH) {
            return response()->json(['success' => false, 'message' => $text === '' ? 'Please write a message.' : 'Messages can be up to 2,000 characters.'], 422);
        }

        $message = DB::connection('platform')->transaction(function () use ($c, $text) {
            $m = $c->messages()->create(['sender' => ChatMessage::VISITOR, 'body' => $text]);
            // A message in a closed chat opens it again.
            $c->forceFill(['status' => ChatConversation::OPEN, 'last_message_at' => now(), 'visitor_seen_at' => now()])->save();
            $c->increment('admin_unread');

            return $m;
        });

        return response()->json(['success' => true, 'data' => [
            'conversation' => $this->conversation($c),
            'message' => WebsiteChat::message($message->setRelation('conversation', $c)),
        ]], 201);
    }

    private function conversation(ChatConversation $c): array
    {
        return ['id' => $c->id, 'name' => $c->name, 'email' => $c->email, 'status' => $c->status, 'unread' => $c->visitor_unread];
    }

    private function gone(): JsonResponse
    {
        return response()->json(['success' => false, 'message' => 'This chat is no longer available. Please start a new one.'], 404);
    }
}
