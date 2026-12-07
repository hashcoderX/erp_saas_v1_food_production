<?php

namespace App\Http\Middleware;

use App\Models\DashboardWidgetPermission;
use App\Models\User;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Server-side access rules, so that what the menu hides can't be reached by calling the API directly.
 *
 *  1. Admin-only:   roles, permissions, creating or deleting companies, system maintenance and reset,
 *                   and database backup downloads.
 *  2. Accounts:     releasing or accepting money (GRN payment approval, main-account postings,
 *                   accepting outlet / delivery / bank-transfer money, issuing cheques, editing
 *                   company balances) needs an accounts or management role, or admin.
 *  3. Module locks: when an admin hides a module for a user and locks that user's widget controls,
 *                   the user can't change data in that module, and can't read payroll.
 *  4. No self-promotion: non-admins can't create roles or designations with admin-like names
 *                   (an employee's login role is copied from their designation).
 */
class EnforceAccessPolicy
{
    private const ADMIN_WORDS = ['super admin', 'superadmin', 'administrator', 'admin'];
    private const ACCOUNTS_WORDS = ['account', 'finance', 'director', 'general manager', 'managing', 'owner', 'chairman', 'ceo'];

    /** Writes only admins may make: [method regex, path regex]. */
    private const ADMIN_ONLY = [
        ['/^(POST|PUT|PATCH|DELETE)$/', '#^(roles|permissions)(/|$)#'],
        ['/^(POST|DELETE)$/', '#^companies$|^companies/\d+$#'],
        ['/^(POST|PUT|PATCH|DELETE)$/', '#^system/#'],
        ['/^GET$/', '#^database-backup/#'],
        ['/^POST$/', '#^security/unlock-account$#'],
        ['/^POST$/', '#^ledger/periods$#'],
    ];

    /** Money-moving actions: need an accounts or management role. */
    private const ACCOUNTS_ONLY = [
        ['/^(POST|PUT|PATCH|DELETE)$/', '#^accounts/grn-payment-approvals/#'],
        ['/^(POST|PUT|PATCH|DELETE)$/', '#^main-cash-transactions#'],
        ['/^POST$/', '#^(outlet-cash-drawer-transfers|delivery-completion-cash-transfers)/\d+/(accept|reject)$#'],
        ['/^POST$/', '#^distribution/payments/\d+/(accept|reject)-main-account$#'],
        ['/^(PUT|PATCH)$/', '#^companies/\d+$#'],
        ['/^POST$/', '#^companies/\d+/bank-accounts#'],
        ['/^POST$/', '#^cheque-registry/issue$#'],
        ['/^(POST|PUT|PATCH|DELETE)$/', '#^cheque-print-formats#'],
        ['/^(POST|PUT|PATCH|DELETE)$/', '#^ledger/(journals|accounts)#'],
    ];

    /** Path prefix → module (dashboard widget key), checked in order. */
    private const MODULES = [
        '#^(accounts/|main-cash-transactions|petty-cash-transactions|advance-payments|cheque-registry|cheque-print-formats|outlet-cash-drawer-transfers|delivery-completion-cash-transfers)#' => 'accounts',
        '#^distribution/payments/\d+/(accept|reject)-main-account$#' => 'accounts',
        '#^hr/#' => 'hrm',
        '#^production/#' => 'production',
        '#^purchasing/#' => 'purchasing',
        '#^stock/#' => 'stock',
        '#^(distribution/|orders|sales-targets|delivery-cash-transactions)#' => 'distribution',
        '#^vehicle-loading/#' => 'vehicle-loading',
        '#^(outlets|outlet-pos/)#' => 'outlets',
        '#^(assets|valuation/|liabilities)#' => 'assets',
    ];

    /** Reads that a module lock also blocks (sensitive data). */
    private const LOCKED_READS = [
        // HRM: pay, personal documents, candidates, leave and attendance (W-10). The plain employee,
        // department and designation lists stay readable because other screens pick from them.
        '#^hr/(payrolls|payroll-settings|statutory|candidates|interviews|leaves|attendance)#',
        '#^hr/employees/\d+/(documents|allowances-deductions|wallet|photo|attendance-calendar)#',
        // Accounts: cash books, cheques, advances, liabilities and valuations.
        '#^(accounts/|main-cash-transactions|petty-cash-transactions|delivery-cash-transactions|advance-payments|cheque-registry|cheque-print-formats|liabilities|valuation/)#',
    ];

    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();
        if (!$user instanceof User) {
            return $next($request);
        }

        $method = strtoupper($request->method());
        $path = ltrim(preg_replace('#^api/#', '', ltrim($request->path(), '/')), '/');
        $admin = $this->isAdmin($user);

        if ($admin) {
            return $next($request);
        }

        // Outlet POS logins (an outlet's own login and its cashiers) work in the outlet POS only. They can't
        // read or change outlets, cashier logins or POS links, which are managed from the ERP.
        if (preg_match('#^outlets(/|$)#', $path) && \App\Support\UserAccess::isOutletUser($user)) {
            return $this->deny('Outlet POS logins cannot manage outlets. Ask an administrator.');
        }

        foreach (self::ADMIN_ONLY as [$m, $p]) {
            if (preg_match($m, $method) && preg_match($p, $path)) {
                return $this->deny('Only an administrator can do this.');
            }
        }

        foreach (self::ACCOUNTS_ONLY as [$m, $p]) {
            if (preg_match($m, $method) && preg_match($p, $path) && !$this->hasRoleLike($user, self::ACCOUNTS_WORDS)) {
                return $this->deny('Only Accounts or management can approve or post money.');
            }
        }

        $isWrite = in_array($method, ['POST', 'PUT', 'PATCH', 'DELETE'], true);
        $isLockedRead = !$isWrite && collect(self::LOCKED_READS)->contains(fn ($p) => preg_match($p, $path));
        if ($isWrite || $isLockedRead) {
            $module = $this->moduleFor($path);
            if ($module && $this->moduleLocked($user, $module)) {
                return $this->deny('This module is turned off for your account. Ask an administrator.');
            }
        }

        // W-18: attendance feeds payroll. Device sync, CSV import, test punches and device settings are
        // for HR only; manual marking and edits for HR or managers.
        if ($isWrite && preg_match('#^hr/attendance/(device-|upload-csv)#', $path) && !\App\Support\UserAccess::isHr($user)) {
            return $this->deny('Only HR can import attendance or change the fingerprint device settings.');
        }
        if ($isWrite && preg_match('#^hr/attendance(/|$)#', $path)
            && !\App\Support\UserAccess::isHr($user) && !\App\Support\UserAccess::isManager($user)) {
            return $this->deny('Only HR or a manager can mark or change attendance.');
        }

        if ($isWrite && preg_match('#^(roles|hr/designations)(/|$)#', $path)) {
            $name = strtolower(trim((string) $request->input('name', '')));
            if ($name !== '' && collect(self::ADMIN_WORDS)->contains(fn ($w) => str_contains($name, $w))) {
                return $this->deny('Only an administrator can create admin roles or designations.');
            }
        }

        return $next($request);
    }

    private function deny(string $message): Response
    {
        return response()->json(['message' => $message], 403);
    }

    private function moduleFor(string $path): ?string
    {
        foreach (self::MODULES as $pattern => $module) {
            if (preg_match($pattern, $path)) {
                return $module;
            }
        }

        return null;
    }

    /** Locked = the admin hid the module for this user and locked their widget controls. */
    public function moduleLocked(User $user, string $module): bool
    {
        $rows = DashboardWidgetPermission::query()
            ->where('user_id', $user->id)
            ->whereIn('widget_key', [$module, '__widget_controls_lock__'])
            ->pluck('is_visible', 'widget_key');

        return isset($rows[$module], $rows['__widget_controls_lock__'])
            && !(bool) $rows[$module]
            && (bool) $rows['__widget_controls_lock__'];
    }

    /** Same rule the rest of the system uses: a login without an employee record, or an admin role. */
    public function isAdmin(User $user): bool
    {
        // A login without an employee record is the Super Admin, except outlet POS logins.
        if (\App\Support\UserAccess::hasNoEmployeeAdminAccess($user)) {
            return true;
        }

        return $this->hasRoleLike($user, self::ADMIN_WORDS, exactAdmin: true);
    }

    private function hasRoleLike(User $user, array $words, bool $exactAdmin = false): bool
    {
        $user->loadMissing('roles');
        $names = $user->roles->pluck('name')->push((string) ($user->role ?? ''))
            ->map(fn ($n) => strtolower(trim((string) $n)))
            ->filter();

        return $names->contains(function (string $name) use ($words, $exactAdmin) {
            foreach ($words as $w) {
                if ($exactAdmin && $w === 'admin' ? $name === 'admin' : str_contains($name, $w)) {
                    return true;
                }
            }

            return false;
        });
    }
}
