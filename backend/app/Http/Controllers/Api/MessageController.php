<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Internal messages. Only participants can read or write a conversation; people can edit or delete only
 * their own messages (deleted messages stay as "This message was deleted" so the thread still reads right).
 */
class MessageController extends Controller
{
    private const PAGE = 50;
    private const EDIT_MINUTES = 15;

    // ------------------------------------------------------------------ people

    /** People you can message: everyone with a sign-in except yourself. */
    public function users(Request $request): JsonResponse
    {
        $search = trim((string) $request->query('search', ''));
        $me = $request->user()->id;
        $rows = DB::table('users as u')
            ->leftJoin('employees as e', 'e.id', '=', 'u.employee_id')
            ->leftJoin('designations as d', 'd.id', '=', 'e.designation_id')
            ->where('u.id', '!=', $me)
            ->when($search !== '', fn ($q) => $q->where(fn ($w) => $w->where('u.name', 'like', "%{$search}%")->orWhere('u.email', 'like', "%{$search}%")->orWhere('d.name', 'like', "%{$search}%")))
            ->orderBy('u.name')->limit(50)
            ->get(['u.id', 'u.name', 'u.email', 'd.name as designation']);
        $roles = $this->roleNames($rows->pluck('id')->all());

        return response()->json(['data' => $rows->map(fn ($u) => [
            'id' => (int) $u->id, 'name' => $u->name,
            'role' => $u->designation ?: ($roles[$u->id] ?? null),
        ])]);
    }

    // ------------------------------------------------------------------ conversations

    public function conversations(Request $request): JsonResponse
    {
        $me = $request->user()->id;
        $convs = DB::table('conversations as c')
            ->join('conversation_participants as p', fn ($j) => $j->on('p.conversation_id', '=', 'c.id')->where('p.user_id', $me)->whereNull('p.left_at'))
            ->orderByDesc(DB::raw('COALESCE(c.last_message_at, c.created_at)'))
            ->limit(200)
            ->get(['c.*', 'p.last_read_message_id']);

        return response()->json(['data' => $this->present($convs, $me)]);
    }

    /** Start a conversation: one person = direct (re-uses the existing one), several = a group. */
    public function start(Request $request): JsonResponse
    {
        $data = $request->validate([
            'user_ids' => 'required|array|min:1|max:50',
            'user_ids.*' => 'integer|exists:users,id',
            'title' => 'nullable|string|max:120',
            'body' => 'nullable|string|max:4000',
        ]);
        $me = $request->user();
        $others = array_values(array_diff(array_unique(array_map('intval', $data['user_ids'])), [$me->id]));
        if (!$others) {
            return response()->json(['message' => 'Choose at least one other person.'], 422);
        }

        $id = DB::transaction(function () use ($others, $data, $me) {
            if (count($others) === 1 && empty($data['title'])) {
                $pair = [min($me->id, $others[0]), max($me->id, $others[0])];
                $key = implode('-', $pair);
                $existing = DB::table('conversations')->where('direct_key', $key)->value('id');
                if ($existing) {
                    DB::table('conversation_participants')->where('conversation_id', $existing)->update(['left_at' => null]);

                    return (int) $existing;
                }
                $cid = DB::table('conversations')->insertGetId(['type' => 'direct', 'direct_key' => $key, 'created_by' => $me->id, 'created_at' => now(), 'updated_at' => now()]);
                foreach ($pair as $uid) {
                    $this->join($cid, $uid, 'member');
                }

                return $cid;
            }
            $title = trim((string) ($data['title'] ?? '')) ?: $this->defaultTitle([$me->id, ...$others]);
            $cid = DB::table('conversations')->insertGetId(['type' => 'group', 'title' => $title, 'created_by' => $me->id, 'created_at' => now(), 'updated_at' => now()]);
            $this->join($cid, $me->id, 'owner');
            foreach ($others as $uid) {
                $this->join($cid, $uid, 'member');
            }
            $this->system($cid, "{$me->name} started the group \"{$title}\"");

            return $cid;
        });

        if (!empty($data['body'])) {
            $this->write($id, $me->id, $data['body']);
        }

        return response()->json(['data' => $this->conversationFor($id, $me->id)], 201);
    }

    /** Messages in a conversation: the latest page, older ones (before_id) or new ones since after_id. */
    public function show(Request $request, int $id): JsonResponse
    {
        $me = $request->user()->id;
        if (!$this->participant($id, $me)) {
            return response()->json(['message' => 'You are not part of this conversation.'], 403);
        }
        $after = (int) $request->query('after_id', 0);
        $before = (int) $request->query('before_id', 0);
        $q = DB::table('messages as m')->leftJoin('users as u', 'u.id', '=', 'm.user_id')->where('m.conversation_id', $id);
        if ($after > 0) {
            $rows = $q->where('m.id', '>', $after)->orderBy('m.id')->limit(200)->get(['m.*', 'u.name as author']);
        } else {
            $rows = $q->when($before > 0, fn ($w) => $w->where('m.id', '<', $before))->orderByDesc('m.id')->limit(self::PAGE)->get(['m.*', 'u.name as author'])->reverse()->values();
        }

        // Edits and deletions since the client last looked (so open threads stay right while polling).
        $changedSince = $request->query('changed_since');
        $changed = $changedSince ? DB::table('messages as m')->leftJoin('users as u', 'u.id', '=', 'm.user_id')->where('m.conversation_id', $id)
            ->where('m.updated_at', '>', $changedSince)->where('m.id', '<=', $after ?: PHP_INT_MAX)->whereColumn('m.updated_at', '>', 'm.created_at')
            ->get(['m.*', 'u.name as author']) : collect();

        $participants = DB::table('conversation_participants as p')->join('users as u', 'u.id', '=', 'p.user_id')
            ->where('p.conversation_id', $id)->whereNull('p.left_at')->get(['u.id', 'u.name', 'p.role', 'p.last_read_message_id']);

        return response()->json(['data' => [
            'conversation' => $this->conversationFor($id, $me),
            'messages' => $rows->map(fn ($m) => $this->message($m, $me))->values(),
            'changed' => $changed->map(fn ($m) => $this->message($m, $me))->values(),
            'has_more' => $after === 0 && $rows->count() === self::PAGE,
            'participants' => $participants->map(fn ($p) => ['id' => (int) $p->id, 'name' => $p->name, 'role' => $p->role, 'last_read_message_id' => (int) $p->last_read_message_id]),
            'me' => $me,
            'server_time' => now()->toDateTimeString(),
        ]]);
    }

    public function send(Request $request, int $id): JsonResponse
    {
        $me = $request->user()->id;
        if (!$this->participant($id, $me)) {
            return response()->json(['message' => 'You are not part of this conversation.'], 403);
        }
        $data = $request->validate(['body' => 'required|string|max:4000']);
        $body = trim($data['body']);
        if ($body === '') {
            return response()->json(['message' => 'Write a message first.'], 422);
        }
        $mid = $this->write($id, $me, $body);
        $m = DB::table('messages as m')->leftJoin('users as u', 'u.id', '=', 'm.user_id')->where('m.id', $mid)->first(['m.*', 'u.name as author']);

        return response()->json(['data' => $this->message($m, $me)], 201);
    }

    public function markRead(Request $request, int $id): JsonResponse
    {
        $me = $request->user()->id;
        if (!$this->participant($id, $me)) {
            return response()->json(['message' => 'You are not part of this conversation.'], 403);
        }
        $upTo = (int) ($request->input('message_id') ?: DB::table('messages')->where('conversation_id', $id)->max('id'));
        DB::table('conversation_participants')->where('conversation_id', $id)->where('user_id', $me)
            ->where('last_read_message_id', '<', $upTo)->update(['last_read_message_id' => $upTo, 'updated_at' => now()]);

        return response()->json(['data' => ['unread_total' => $this->unreadTotal($me)]]);
    }

    public function edit(Request $request, int $messageId): JsonResponse
    {
        $me = $request->user()->id;
        $m = DB::table('messages')->where('id', $messageId)->first();
        if (!$m || (int) $m->user_id !== $me || $m->kind !== 'text' || $m->deleted_at) {
            return response()->json(['message' => 'You can only change your own messages.'], 403);
        }
        if (now()->diffInMinutes($m->created_at, true) > self::EDIT_MINUTES) {
            return response()->json(['message' => 'Messages can be edited for ' . self::EDIT_MINUTES . ' minutes after sending.'], 422);
        }
        $data = $request->validate(['body' => 'required|string|max:4000']);
        DB::table('messages')->where('id', $messageId)->update(['body' => trim($data['body']), 'edited_at' => now(), 'updated_at' => now()]);

        return response()->json(['message' => 'Message updated.']);
    }

    public function destroy(Request $request, int $messageId): JsonResponse
    {
        $me = $request->user()->id;
        $m = DB::table('messages')->where('id', $messageId)->first();
        if (!$m || (int) $m->user_id !== $me || $m->kind !== 'text') {
            return response()->json(['message' => 'You can only delete your own messages.'], 403);
        }
        DB::table('messages')->where('id', $messageId)->update(['body' => '', 'deleted_at' => now(), 'updated_at' => now()]);

        return response()->json(['message' => 'Message deleted.']);
    }

    // ------------------------------------------------------------------ groups

    public function addPeople(Request $request, int $id): JsonResponse
    {
        $me = $request->user();
        $conv = DB::table('conversations')->where('id', $id)->first();
        if (!$conv || $conv->type !== 'group' || !$this->participant($id, $me->id)) {
            return response()->json(['message' => 'Only group members can add people.'], 403);
        }
        $data = $request->validate(['user_ids' => 'required|array|min:1|max:50', 'user_ids.*' => 'integer|exists:users,id']);
        $added = [];
        foreach (array_unique($data['user_ids']) as $uid) {
            $p = DB::table('conversation_participants')->where('conversation_id', $id)->where('user_id', $uid)->first();
            if ($p && !$p->left_at) {
                continue;
            }
            $p ? DB::table('conversation_participants')->where('id', $p->id)->update(['left_at' => null, 'joined_at' => now(), 'updated_at' => now()]) : $this->join($id, (int) $uid, 'member');
            $added[] = User::find($uid)?->name;
        }
        if ($added) {
            $this->system($id, "{$me->name} added " . implode(', ', array_filter($added)));
        }

        return response()->json(['data' => $this->conversationFor($id, $me->id)]);
    }

    public function removePerson(Request $request, int $id, int $userId): JsonResponse
    {
        $me = $request->user();
        $conv = DB::table('conversations')->where('id', $id)->first();
        $mine = DB::table('conversation_participants')->where('conversation_id', $id)->where('user_id', $me->id)->whereNull('left_at')->first();
        if (!$conv || $conv->type !== 'group' || !$mine) {
            return response()->json(['message' => 'Not allowed.'], 403);
        }
        $leaving = $userId === $me->id;
        if (!$leaving && $mine->role !== 'owner') {
            return response()->json(['message' => 'Only the person who started the group can remove members.'], 403);
        }
        DB::table('conversation_participants')->where('conversation_id', $id)->where('user_id', $userId)->update(['left_at' => now(), 'updated_at' => now()]);
        $name = User::find($userId)?->name ?? 'Someone';
        $this->system($id, $leaving ? "{$name} left the group" : "{$me->name} removed {$name}");
        // If the owner leaves, the longest-standing member takes over.
        if ($leaving && $mine->role === 'owner') {
            $next = DB::table('conversation_participants')->where('conversation_id', $id)->whereNull('left_at')->orderBy('joined_at')->orderBy('id')->value('id');
            if ($next) {
                DB::table('conversation_participants')->where('id', $next)->update(['role' => 'owner']);
            }
        }

        return response()->json(['message' => $leaving ? 'You left the group.' : "{$name} was removed."]);
    }

    public function rename(Request $request, int $id): JsonResponse
    {
        $me = $request->user();
        $conv = DB::table('conversations')->where('id', $id)->first();
        if (!$conv || $conv->type !== 'group' || !$this->participant($id, $me->id)) {
            return response()->json(['message' => 'Not allowed.'], 403);
        }
        $data = $request->validate(['title' => 'required|string|max:120']);
        DB::table('conversations')->where('id', $id)->update(['title' => trim($data['title']), 'updated_at' => now()]);
        $this->system($id, "{$me->name} renamed the group to \"" . trim($data['title']) . '"');

        return response()->json(['data' => $this->conversationFor($id, $me->id)]);
    }

    /** Total unread messages, for the menu badge. */
    public function unread(Request $request): JsonResponse
    {
        return response()->json(['data' => ['unread' => $this->unreadTotal($request->user()->id)]]);
    }

    // ------------------------------------------------------------------ helpers

    private function participant(int $conversationId, int $userId): bool
    {
        return DB::table('conversation_participants')->where('conversation_id', $conversationId)->where('user_id', $userId)->whereNull('left_at')->exists();
    }

    private function join(int $conversationId, int $userId, string $role): void
    {
        DB::table('conversation_participants')->insert([
            'conversation_id' => $conversationId, 'user_id' => $userId, 'role' => $role,
            'last_read_message_id' => (int) DB::table('messages')->where('conversation_id', $conversationId)->max('id'),
            'joined_at' => now(), 'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    private function write(int $conversationId, int $userId, string $body): int
    {
        $id = DB::table('messages')->insertGetId(['conversation_id' => $conversationId, 'user_id' => $userId, 'kind' => 'text', 'body' => trim($body), 'created_at' => now(), 'updated_at' => now()]);
        DB::table('conversations')->where('id', $conversationId)->update(['last_message_at' => now(), 'updated_at' => now()]);
        // Your own message counts as read; a direct conversation re-opens for the other person.
        DB::table('conversation_participants')->where('conversation_id', $conversationId)->where('user_id', $userId)->update(['last_read_message_id' => $id]);
        if (DB::table('conversations')->where('id', $conversationId)->value('type') === 'direct') {
            DB::table('conversation_participants')->where('conversation_id', $conversationId)->update(['left_at' => null]);
        }

        return $id;
    }

    private function system(int $conversationId, string $text): void
    {
        DB::table('messages')->insert(['conversation_id' => $conversationId, 'user_id' => null, 'kind' => 'system', 'body' => $text, 'created_at' => now(), 'updated_at' => now()]);
        DB::table('conversations')->where('id', $conversationId)->update(['last_message_at' => now()]);
    }

    private function unreadTotal(int $userId): int
    {
        return (int) DB::table('conversation_participants as p')
            ->join('messages as m', fn ($j) => $j->on('m.conversation_id', '=', 'p.conversation_id')->on('m.id', '>', 'p.last_read_message_id'))
            ->where('p.user_id', $userId)->whereNull('p.left_at')
            ->where(fn ($q) => $q->whereNull('m.user_id')->orWhere('m.user_id', '!=', $userId))
            ->where('m.kind', 'text')->whereNull('m.deleted_at')
            ->count();
    }

    private function conversationFor(int $id, int $me): ?array
    {
        $c = DB::table('conversations as c')->leftJoin('conversation_participants as p', fn ($j) => $j->on('p.conversation_id', '=', 'c.id')->where('p.user_id', $me))
            ->where('c.id', $id)->get(['c.*', 'p.last_read_message_id']);

        return $this->present($c, $me)[0] ?? null;
    }

    /** List rows: title (the other person for direct chats), last message, unread count. */
    private function present($convs, int $me): array
    {
        if ($convs->isEmpty()) {
            return [];
        }
        $ids = $convs->pluck('id')->all();
        $people = DB::table('conversation_participants as p')->join('users as u', 'u.id', '=', 'p.user_id')
            ->whereIn('p.conversation_id', $ids)->whereNull('p.left_at')->get(['p.conversation_id', 'u.id', 'u.name'])->groupBy('conversation_id');
        $lastIds = DB::table('messages')->whereIn('conversation_id', $ids)->groupBy('conversation_id')->selectRaw('conversation_id, MAX(id) id')->pluck('id', 'conversation_id');
        $last = DB::table('messages as m')->leftJoin('users as u', 'u.id', '=', 'm.user_id')->whereIn('m.id', $lastIds->values())->get(['m.*', 'u.name as author'])->keyBy('conversation_id');
        $unread = DB::table('messages as m')->join('conversation_participants as p', fn ($j) => $j->on('p.conversation_id', '=', 'm.conversation_id')->where('p.user_id', $me))
            ->whereIn('m.conversation_id', $ids)->whereColumn('m.id', '>', 'p.last_read_message_id')->where('m.kind', 'text')->whereNull('m.deleted_at')
            ->where(fn ($q) => $q->whereNull('m.user_id')->orWhere('m.user_id', '!=', $me))
            ->groupBy('m.conversation_id')->selectRaw('m.conversation_id, COUNT(*) n')->pluck('n', 'conversation_id');

        return $convs->map(function ($c) use ($people, $last, $unread, $me) {
            $members = ($people[$c->id] ?? collect())->values();
            $others = $members->where('id', '!=', $me);
            $l = $last[$c->id] ?? null;
            $preview = $l ? ($l->deleted_at ? 'Message deleted' : ($l->kind === 'system' ? $l->body : (((int) $l->user_id === $me ? 'You: ' : ($c->type === 'group' ? explode(' ', (string) $l->author)[0] . ': ' : '')) . mb_substr($l->body, 0, 80)))) : 'No messages yet';

            return [
                'id' => (int) $c->id,
                'type' => $c->type,
                'title' => $c->type === 'group' ? $c->title : ($others->first()->name ?? 'Just you'),
                'members' => $members->map(fn ($m) => ['id' => (int) $m->id, 'name' => $m->name])->all(),
                'member_count' => $members->count(),
                'last_message' => $preview,
                'last_at' => $c->last_message_at ?: $c->created_at,
                'unread' => (int) ($unread[$c->id] ?? 0),
            ];
        })->values()->all();
    }

    private function message(object $m, int $me): array
    {
        return [
            'id' => (int) $m->id,
            'kind' => $m->kind,
            'body' => $m->deleted_at ? '' : $m->body,
            'deleted' => (bool) $m->deleted_at,
            'edited' => (bool) $m->edited_at,
            'author' => $m->author,
            'author_id' => $m->user_id ? (int) $m->user_id : null,
            'mine' => (int) $m->user_id === $me,
            'at' => $m->created_at,
            'can_edit' => (int) $m->user_id === $me && $m->kind === 'text' && !$m->deleted_at && now()->diffInMinutes($m->created_at, true) <= self::EDIT_MINUTES,
        ];
    }

    private function defaultTitle(array $userIds): string
    {
        $names = DB::table('users')->whereIn('id', $userIds)->orderBy('name')->limit(4)->pluck('name')->map(fn ($n) => explode(' ', $n)[0])->all();

        return mb_substr(implode(', ', $names) . (count($userIds) > 4 ? ' …' : ''), 0, 120);
    }

    private function roleNames(array $userIds): array
    {
        if (!$userIds) {
            return [];
        }

        return DB::table('user_roles as ur')->join('roles as r', 'r.id', '=', 'ur.role_id')->whereIn('ur.user_id', $userIds)
            ->get(['ur.user_id', 'r.name'])->groupBy('user_id')->map(fn ($g) => $g->pluck('name')->implode(', '))->all();
    }
}
