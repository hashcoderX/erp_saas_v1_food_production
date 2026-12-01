<?php

namespace App\Support;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;

/** Writes one row to audit_logs. Never throws: a failed audit write is logged instead of breaking the action. */
class Audit
{
    public static function record(string $action, Model|string|null $subject, string $summary, ?array $before = null, ?array $after = null, ?string $reason = null): void
    {
        try {
            if (!Schema::hasTable('audit_logs')) {
                return;
            }
            $user = request()?->user();
            DB::table('audit_logs')->insert([
                'user_id' => $user?->id,
                'user_name' => $user?->name,
                'action' => $action,
                'subject_type' => $subject instanceof Model ? $subject::class : $subject,
                'subject_id' => $subject instanceof Model ? $subject->getKey() : null,
                'summary' => mb_substr($summary, 0, 500),
                'before' => $before !== null ? json_encode($before) : null,
                'after' => $after !== null ? json_encode($after) : null,
                'reason' => $reason,
                'ip' => request()?->ip(),
                'created_at' => now(),
            ]);
        } catch (\Throwable $e) {
            Log::warning('Audit log write failed', ['action' => $action, 'error' => $e->getMessage()]);
        }
    }
}
