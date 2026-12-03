<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\Notifications\NotificationCenter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/** Each user's notifications, for their job role, with read and dismissed marks. */
class NotificationController extends Controller
{
    public function __construct(private NotificationCenter $center)
    {
    }

    public function index(Request $request): JsonResponse
    {
        $user = $request->user();
        $items = $this->center->for($user);
        $marks = DB::table('notification_reads')->where('user_id', $user->id)
            ->whereIn('notification_key', array_column($items, 'key'))->get()->keyBy('notification_key');

        $visible = [];
        $dismissed = 0;
        foreach ($items as $item) {
            $mark = $marks[$item['key']] ?? null;
            if ($mark?->dismissed_at) {
                $dismissed++;
                continue;
            }
            $visible[] = $item + ['read' => (bool) $mark?->read_at];
        }

        $audiences = $this->center->audiences($user);

        return response()->json(['data' => [
            'items' => $visible,
            'unread' => count(array_filter($visible, fn ($i) => !$i['read'])),
            'dismissed' => $dismissed,
            'audiences' => array_map(fn ($a) => NotificationCenter::AUDIENCE_LABELS[$a] ?? $a, $audiences),
            'sees_everything' => (bool) array_intersect(['admin', 'management'], $audiences),
            'checked_at' => now()->toIso8601String(),
        ]]);
    }

    /** Unread count for the badge in the menu. */
    public function count(Request $request): JsonResponse
    {
        $user = $request->user();
        $keys = array_column($this->center->for($user), 'key');
        $marked = DB::table('notification_reads')->where('user_id', $user->id)->whereIn('notification_key', $keys)
            ->where(fn ($q) => $q->whereNotNull('read_at')->orWhereNotNull('dismissed_at'))->count();

        return response()->json(['data' => ['unread' => max(count($keys) - $marked, 0)]]);
    }

    public function markRead(Request $request): JsonResponse
    {
        $data = $request->validate(['keys' => 'required|array|max:200', 'keys.*' => 'string|max:120', 'unread' => 'nullable|boolean']);
        $this->mark($request->user()->id, $data['keys'], ['read_at' => !empty($data['unread']) ? null : now()]);

        return response()->json(['message' => 'Saved.']);
    }

    public function markAllRead(Request $request): JsonResponse
    {
        $user = $request->user();
        $this->mark($user->id, array_column($this->center->for($user), 'key'), ['read_at' => now()]);

        return response()->json(['message' => 'All marked as read.']);
    }

    public function dismiss(Request $request): JsonResponse
    {
        $data = $request->validate(['keys' => 'required|array|max:200', 'keys.*' => 'string|max:120']);
        $this->mark($request->user()->id, $data['keys'], ['dismissed_at' => now(), 'read_at' => now()]);

        return response()->json(['message' => 'Dismissed. It comes back if something new arrives.']);
    }

    /** Brings back everything this user dismissed (that is still current). */
    public function restore(Request $request): JsonResponse
    {
        DB::table('notification_reads')->where('user_id', $request->user()->id)->whereNotNull('dismissed_at')->update(['dismissed_at' => null, 'updated_at' => now()]);

        return response()->json(['message' => 'Dismissed notifications are back.']);
    }

    private function mark(int $userId, array $keys, array $values): void
    {
        foreach (array_unique($keys) as $key) {
            DB::table('notification_reads')->updateOrInsert(
                ['user_id' => $userId, 'notification_key' => $key],
                $values + ['updated_at' => now(), 'created_at' => now()]
            );
        }
    }
}
