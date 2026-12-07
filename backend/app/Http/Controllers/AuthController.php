<?php

namespace App\Http\Controllers;

use App\Models\Outlet;
use App\Models\SystemSetting;
use App\Models\User;
use App\Support\SecurityPolicy;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

class AuthController extends Controller
{
    private function isAdminUser(User $user): bool
    {
        // A login without an employee record is the Super Admin, except outlet POS logins.
        if (\App\Support\UserAccess::hasNoEmployeeAdminAccess($user)) {
            return true;
        }

        $user->loadMissing('roles');

        $roleNames = $user->roles
            ->pluck('name')
            ->push((string) ($user->role ?? ''))
            ->map(fn ($name) => strtolower(trim((string) $name)))
            ->filter();

        return $roleNames->contains(function ($roleName) {
            return str_contains($roleName, 'super admin')
                || str_contains($roleName, 'superadmin')
                || str_contains($roleName, 'administrator')
                || $roleName === 'admin';
        });
    }

    /**
     * W-19: failures are counted per email AND computer (IP), so someone elsewhere can't lock you out
     * with a few wrong passwords. A separate, higher limit per email (3× the setting) still stops
     * guessing one account from many computers.
     */
    private function lockoutKey(string $email, ?string $ip = null): string
    {
        $base = 'login-lockout:' . Str::lower(trim($email));

        return $ip === null ? $base : $base . '|' . $ip;
    }

    /** Admin: lift a sign-in lockout straight away (for example after a user called in). */
    public function unlockAccount(Request $request)
    {
        $data = $request->validate(['email' => 'required|email']);
        $email = Str::lower(trim($data['email']));
        RateLimiter::clear($this->lockoutKey($email));
        RateLimiter::clear($this->lockoutKey($email, $request->ip()));
        // Per-computer counters expire by themselves after the lockout time; the account-wide one is what blocks the user.
        \App\Support\Audit::record('account_unlocked', User::where('email', $email)->first(), "Sign-in lockout lifted for {$email}");

        return response()->json(['message' => "Sign-in for {$email} is unlocked."]);
    }

    public function login(Request $request)
    {
        $request->validate([
            'email' => 'required|string|email|max:255',
            'password' => 'required|string|max:255',
            // Sent by an outlet's POS link (/outlet-pos/access/{key}): only that outlet's staff can sign in there.
            'outlet_access_key' => 'nullable|string|max:64',
        ]);

        $email = (string) $request->input('email');
        $policy = SecurityPolicy::all();
        $key = $this->lockoutKey($email, $request->ip());
        $accountKey = $this->lockoutKey($email);
        $accountMax = $policy['max_failed_attempts'] * 3;

        if ($policy['lockout_enabled'] && RateLimiter::tooManyAttempts($accountKey, $accountMax)) {
            $minutes = (int) ceil(RateLimiter::availableIn($accountKey) / 60);
            throw ValidationException::withMessages([
                'email' => ["This account had too many failed sign-ins from different places and is locked for {$minutes} minute" . ($minutes === 1 ? '' : 's') . '. An administrator can unlock it.'],
            ])->status(429);
        }

        if ($policy['lockout_enabled'] && RateLimiter::tooManyAttempts($key, $policy['max_failed_attempts'])) {
            $minutes = (int) ceil(RateLimiter::availableIn($key) / 60);
            throw ValidationException::withMessages([
                'email' => ["Too many failed sign-in attempts. Try again in {$minutes} minute" . ($minutes === 1 ? '' : 's') . ', or ask an administrator.'],
            ])->status(429);
        }

        $user = User::query()->where('email', $email)->first();
        // Hash::check runs even for unknown emails so response time doesn't reveal which emails exist.
        $passwordOk = Hash::check((string) $request->input('password'), $user?->password ?? '$2y$12$' . str_repeat('a', 53));

        if (!$user || !$passwordOk) {
            if ($policy['lockout_enabled']) {
                RateLimiter::hit($key, SecurityPolicy::LOCKOUT_MINUTES * 60);
                RateLimiter::hit($accountKey, SecurityPolicy::LOCKOUT_MINUTES * 60);
                $left = $policy['max_failed_attempts'] - RateLimiter::attempts($key);
                Log::warning('Failed sign-in', ['email' => $email, 'ip' => $request->ip(), 'attempts_left' => max($left, 0)]);
                if ($left <= 0) {
                    throw ValidationException::withMessages([
                        'email' => ['The email or password is incorrect. Sign-in for this account is now locked for ' . SecurityPolicy::LOCKOUT_MINUTES . ' minutes.'],
                    ]);
                }
                if ($left <= 2) {
                    throw ValidationException::withMessages([
                        'email' => ["The email or password is incorrect. {$left} attempt" . ($left === 1 ? '' : 's') . ' left before sign-in is locked for ' . SecurityPolicy::LOCKOUT_MINUTES . ' minutes.'],
                    ]);
                }
            }

            throw ValidationException::withMessages([
                'email' => ['The email or password is incorrect.'],
            ]);
        }

        // A cashier whose manager has switched them off can't sign in.
        if (Schema::hasTable('outlet_cashiers')
            && DB::table('outlet_cashiers')->where('user_id', $user->id)->where('status', 'inactive')->exists()) {
            throw ValidationException::withMessages([
                'email' => ['This cashier login is switched off. Ask the outlet manager to switch it back on.'],
            ]);
        }

        // Checked only after the password, so a POS link never tells a stranger which emails work there.
        $posOutlet = null;
        if ($request->filled('outlet_access_key')) {
            $posOutlet = Outlet::forPosAccessKey((string) $request->input('outlet_access_key'));
            if (!$posOutlet) {
                throw ValidationException::withMessages([
                    'email' => ["This POS link doesn't work any more. Ask your manager for the outlet's current link."],
                ]);
            }
            if (!$posOutlet->hasPosStaff($user)) {
                throw ValidationException::withMessages([
                    'email' => ["This login isn't registered at {$posOutlet->name}. Sign in with the outlet's login or your own cashier login."],
                ]);
            }
        }

        $systemSetting = SystemSetting::firstOrCreate(
            ['key' => 'system_enabled'],
            ['value' => '1']
        );

        $systemEnabled = filter_var($systemSetting->value, FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);
        $systemEnabled = $systemEnabled ?? ($systemSetting->value === '1');

        if (!$systemEnabled && !$this->isAdminUser($user)) {
            throw ValidationException::withMessages([
                'email' => ['System is currently disabled. Please contact your administrator.'],
            ]);
        }

        RateLimiter::clear($key);
        RateLimiter::clear($accountKey);
        $token = $user->createToken($posOutlet ? 'Outlet POS' : 'API Token')->plainTextToken;

        return response()->json([
            'user' => $user,
            'token' => $token,
            'session_timeout_minutes' => $policy['session_timeout_minutes'],
            'outlet' => $posOutlet?->only(['id', 'name', 'code']),
        ]);
    }

    /** W-20: sign out on every device (for a lost phone, a shared PC, or after a password change). */
    public function logoutAll(Request $request)
    {
        $count = $request->user()->tokens()->count();
        $request->user()->tokens()->delete();
        \App\Support\Audit::record('signed_out_everywhere', $request->user(), "Signed out of {$count} session" . ($count === 1 ? '' : 's'));

        return response()->json(['message' => 'Signed out on every device.']);
    }

    public function logout(Request $request)
    {
        $request->user()->currentAccessToken()->delete();

        return response()->json(['message' => 'Logged out']);
    }
}
