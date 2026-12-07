<?php

namespace App\Http\Controllers\Api\Platform\Admin;

use App\Http\Controllers\Controller;
use App\Models\Platform\PlatformAdmin;
use App\Models\Platform\PlatformAuditLog;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

/** Sign-in for the super admin dashboard (POST /api/platform/admin/login, /logout, GET /me). */
class AdminAuthController extends Controller
{
    private const TOKEN_HOURS = 12;

    public function login(Request $request): JsonResponse
    {
        $data = $request->validate([
            'email' => ['required', 'string', 'email', 'max:150'],
            'password' => ['required', 'string', 'max:200'],
        ]);

        $admin = PlatformAdmin::where('email', Str::lower(trim($data['email'])))->first();
        // Same answer and similar time whether or not the email exists.
        $ok = Hash::check($data['password'], $admin?->password ?? Hash::make(Str::random(20)));
        if (!$admin || !$ok || !$admin->is_active) {
            PlatformAuditLog::record(null, null, 'admin.login_failed', ['email' => Str::limit($data['email'], 150)]);

            return response()->json(['success' => false, 'message' => 'Email or password is incorrect.'], 422);
        }

        $token = bin2hex(random_bytes(32));
        DB::connection('platform')->table('platform_admin_tokens')->insert([
            'platform_admin_id' => $admin->id,
            'token_hash' => hash('sha256', $token),
            'ip' => $request->ip(),
            'last_used_at' => now(),
            'expires_at' => now()->addHours(self::TOKEN_HOURS),
            'created_at' => now(),
        ]);
        // Old, expired sessions are not needed.
        DB::connection('platform')->table('platform_admin_tokens')->where('expires_at', '<', now())->delete();

        $admin->forceFill(['last_login_at' => now()])->save();
        PlatformAuditLog::record($admin, null, 'admin.login');

        return response()->json(['success' => true, 'data' => [
            'token' => $token,
            'expires_at' => now()->addHours(self::TOKEN_HOURS)->toIso8601String(),
            'admin' => ['name' => $admin->name, 'email' => $admin->email],
        ]]);
    }

    public function me(Request $request): JsonResponse
    {
        $admin = $request->attributes->get('platform_admin');

        return response()->json(['success' => true, 'data' => ['name' => $admin->name, 'email' => $admin->email]]);
    }

    public function logout(Request $request): JsonResponse
    {
        DB::connection('platform')->table('platform_admin_tokens')->where('id', $request->attributes->get('platform_admin_token_id'))->delete();

        return response()->json(['success' => true]);
    }
}
