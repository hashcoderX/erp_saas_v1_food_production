<?php

namespace App\Support;

use App\Models\SystemSetting;
use Illuminate\Support\Facades\Cache;
use Illuminate\Validation\Rules\Password;

/**
 * The security settings an admin chooses in Security settings, read in one place so that login,
 * sessions and password changes all follow them.
 */
class SecurityPolicy
{
    private const CACHE_KEY = 'security_policy_v1';

    public static function all(): array
    {
        return Cache::remember(self::CACHE_KEY, 60, function () {
            $values = SystemSetting::query()
                ->whereIn('key', [
                    'security_enforce_strong_passwords',
                    'security_lockout_enabled',
                    'security_max_failed_attempts',
                    'security_session_timeout_minutes',
                ])
                ->pluck('value', 'key');

            $bool = fn (string $key, bool $default) => isset($values[$key]) ? in_array((string) $values[$key], ['1', 'true'], true) : $default;
            $int = fn (string $key, int $default) => isset($values[$key]) && is_numeric($values[$key]) ? (int) $values[$key] : $default;

            return [
                'strong_passwords' => $bool('security_enforce_strong_passwords', true),
                'lockout_enabled' => $bool('security_lockout_enabled', true),
                'max_failed_attempts' => max(3, min(10, $int('security_max_failed_attempts', 5))),
                'session_timeout_minutes' => max(15, min(1440, $int('security_session_timeout_minutes', 120))),
            ];
        });
    }

    public static function forget(): void
    {
        Cache::forget(self::CACHE_KEY);
    }

    /** Minutes a failed-login lockout lasts. */
    public const LOCKOUT_MINUTES = 15;

    /** Validation rules for a new password, following the strong-password setting. */
    public static function passwordRules(bool $confirmed = false): array
    {
        $rule = self::all()['strong_passwords']
            ? Password::min(8)->letters()->mixedCase()->numbers()->symbols()
            : Password::min(8);

        return array_values(array_filter(['required', 'string', $confirmed ? 'confirmed' : null, $rule]));
    }

    public static function passwordHint(): string
    {
        return self::all()['strong_passwords']
            ? 'At least 8 characters with upper and lower case letters, a number and a symbol.'
            : 'At least 8 characters.';
    }
}
