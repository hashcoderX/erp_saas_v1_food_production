<?php

namespace App\Providers;

use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        \App\Models\Attendance::observe(\App\Observers\AttendanceObserver::class);

        // W-14: a general limit for signed-in API calls, per user. Generous for normal use (dashboards
        // load many lists at once) but stops scripted bulk downloading.
        // Company registration form: a loose guard against abuse; the real limit (successful registrations per
        // connection) is applied in SignupController after the form passes validation. No limit when developing.
        \Illuminate\Support\Facades\RateLimiter::for('platform-register', function (\Illuminate\Http\Request $request) {
            return app()->environment('local', 'testing')
                ? \Illuminate\Cache\RateLimiting\Limit::none()
                : \Illuminate\Cache\RateLimiting\Limit::perHour(30)->by($request->ip());
        });

        // Academy registration form (/learn): its own counter, so a visitor's chat polling cannot use it up.
        // The stricter limit on saved registrations is in AcademyController. No limit when developing.
        \Illuminate\Support\Facades\RateLimiter::for('academy-register', function (\Illuminate\Http\Request $request) {
            return app()->environment('local', 'testing')
                ? \Illuminate\Cache\RateLimiting\Limit::none()
                : \Illuminate\Cache\RateLimiting\Limit::perHour(30)->by('academy|' . $request->ip());
        });

        // Custom ERP request form (/custom-erp): same idea; the limit on saved requests is in CustomErpController.
        \Illuminate\Support\Facades\RateLimiter::for('custom-erp', function (\Illuminate\Http\Request $request) {
            return app()->environment('local', 'testing')
                ? \Illuminate\Cache\RateLimiting\Limit::none()
                : \Illuminate\Cache\RateLimiting\Limit::perHour(30)->by('custom-erp|' . $request->ip());
        });

        // AI assistant: every request is billed by Anthropic, so each user gets a small allowance.
        \Illuminate\Support\Facades\RateLimiter::for('assistant', function (\Illuminate\Http\Request $request) {
            $key = 'assistant|' . ($request->user()?->id ?: $request->ip());

            return [
                \Illuminate\Cache\RateLimiting\Limit::perMinute(10)->by($key),
                \Illuminate\Cache\RateLimiting\Limit::perDay(300)->by($key . '|day'),
            ];
        });

        \Illuminate\Support\Facades\RateLimiter::for('erp-api', function (\Illuminate\Http\Request $request) {
            return \Illuminate\Cache\RateLimiting\Limit::perMinute(600)->by($request->user()?->id ?: $request->ip());
        });

        // Session timeout from Security settings: a token not used for that many minutes stops working.
        // This runs before Sanctum records the new "last used" time, so it sees the real idle period.
        \Laravel\Sanctum\Sanctum::authenticateAccessTokensUsing(function ($token, bool $isValid): bool {
            if (!$isValid) {
                return false;
            }
            $lastActive = $token->last_used_at ?? $token->created_at;
            if (!$lastActive) {
                return true;
            }
            $timeout = \App\Support\SecurityPolicy::all()['session_timeout_minutes'];
            if ($lastActive->lt(now()->subMinutes($timeout))) {
                $token->delete();

                return false;
            }

            return true;
        });
    }
}
