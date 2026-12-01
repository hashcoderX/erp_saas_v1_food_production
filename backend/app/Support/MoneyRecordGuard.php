<?php

namespace App\Support;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * W-06: posted money records are not deleted casually. Only an administrator can delete one, a reason
 * is required, and a full copy of the record is kept in the audit log.
 */
class MoneyRecordGuard
{
    /** Returns an error response when the delete isn't allowed, or null to go ahead. */
    public static function check(Request $request, string $label): ?JsonResponse
    {
        if (!UserAccess::isAdmin($request->user())) {
            return response()->json([
                'success' => false,
                'message' => "Only an administrator can delete {$label}. Posted money records are kept for the accounts; ask an administrator, or post a correcting entry instead.",
            ], 403);
        }

        $reason = trim((string) $request->input('reason', ''));
        if (mb_strlen($reason) < 5) {
            return response()->json([
                'success' => false,
                'message' => "Give a reason for deleting {$label} (at least 5 characters). It is kept in the audit log.",
                'errors' => ['reason' => ['A reason is required.']],
            ], 422);
        }

        return null;
    }

    public static function recordDeletion(Request $request, Model $record, string $label): void
    {
        Audit::record(
            'deleted',
            $record,
            "Deleted {$label}",
            $record->toArray(),
            null,
            trim((string) $request->input('reason', ''))
        );
    }
}
