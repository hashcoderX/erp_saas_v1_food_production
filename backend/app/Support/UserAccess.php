<?php

namespace App\Support;

use App\Models\User;

/**
 * Who a user is, in one place.
 *
 * Historic rule: a login without an employee record is an administrator (the Super Admin account).
 * Outlet POS logins are also created without an employee record, so they are excluded here;
 * otherwise every outlet cashier would be treated as an administrator.
 */
class UserAccess
{
    private const ADMIN_WORDS = ['super admin', 'superadmin', 'administrator'];
    private const MANAGER_WORDS = ['manager', 'director', 'owner', 'chairman', 'ceo', 'supervisor', 'account', 'finance'];

    public static function roleNames(?User $user)
    {
        if (!$user) {
            return collect();
        }
        $user->loadMissing('roles');

        return $user->roles->pluck('name')->push((string) ($user->role ?? ''))
            ->map(fn ($n) => strtolower(trim((string) $n)))
            ->filter()
            ->values();
    }

    public static function isOutletUser(?User $user): bool
    {
        return self::roleNames($user)->contains(fn ($n) => str_contains($n, 'outlet_user'));
    }

    /** The account without an employee record that isn't an outlet login, or anyone with an admin role. */
    public static function hasNoEmployeeAdminAccess(?User $user): bool
    {
        return $user !== null && !$user->employee_id && !self::isOutletUser($user);
    }

    public static function isAdmin(?User $user): bool
    {
        if (!$user) {
            return false;
        }
        if (self::hasNoEmployeeAdminAccess($user)) {
            return true;
        }

        return self::roleNames($user)->contains(
            fn ($n) => $n === 'admin' || collect(self::ADMIN_WORDS)->contains(fn ($w) => str_contains($n, $w))
        );
    }

    /** HR staff (HR Manager, HR Executive, …) or an administrator. */
    public static function isHr(?User $user): bool
    {
        return self::isAdmin($user)
            || self::roleNames($user)->contains(fn ($n) => preg_match('/(^|\s)hr(\s|$)/', $n) === 1 || str_contains($n, 'human resource'));
    }

    /** Managers, supervisors, accounts and directors: may approve discounts, free issues and the like. */
    public static function isManager(?User $user): bool
    {
        return self::isAdmin($user)
            || self::roleNames($user)->contains(fn ($n) => collect(self::MANAGER_WORDS)->contains(fn ($w) => str_contains($n, $w)));
    }
}
