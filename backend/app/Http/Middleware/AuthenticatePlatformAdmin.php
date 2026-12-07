<?php

namespace App\Http\Middleware;

use App\Models\Platform\PlatformAdmin;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\Response;

/**
 * Super admin dashboard sign-in: "Authorization: Bearer <token>" checked against platform_admin_tokens
 * (SHA-256 only, never the token itself). Separate from every company's logins and from Sanctum.
 */
class AuthenticatePlatformAdmin
{
    public function handle(Request $request, Closure $next): Response
    {
        $token = (string) $request->bearerToken();
        if (strlen($token) !== 64) {
            return $this->deny();
        }

        $row = DB::connection('platform')->table('platform_admin_tokens')
            ->where('token_hash', hash('sha256', $token))
            ->where('expires_at', '>', now())
            ->first();
        $admin = $row ? PlatformAdmin::where('id', $row->platform_admin_id)->where('is_active', true)->first() : null;
        if (!$admin) {
            return $this->deny();
        }

        // At most once a minute, to keep writes low.
        if (!$row->last_used_at || now()->diffInSeconds($row->last_used_at, true) > 60) {
            DB::connection('platform')->table('platform_admin_tokens')->where('id', $row->id)->update(['last_used_at' => now()]);
        }

        $request->attributes->set('platform_admin', $admin);
        $request->attributes->set('platform_admin_token_id', $row->id);

        return $next($request);
    }

    private function deny(): Response
    {
        return response()->json(['success' => false, 'message' => 'Please sign in again.'], 401);
    }
}
