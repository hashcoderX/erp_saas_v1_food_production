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
