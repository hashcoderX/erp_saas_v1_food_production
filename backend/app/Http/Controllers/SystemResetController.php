<?php

namespace App\Http\Controllers;

use App\Models\User;
use App\Services\System\SectionReset;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;
use Throwable;

class SystemResetController extends Controller
{
    private function isAdminUser(?User $user): bool
    {
        if (!$user) {
            return false;
        }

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

        return $roleNames->contains(function (string $roleName): bool {
            return str_contains($roleName, 'super admin')
                || str_contains($roleName, 'superadmin')
                || str_contains($roleName, 'administrator')
                || $roleName === 'admin';
        });
    }

    private function getSuperAdminRoleIds(User $user): Collection
    {
        $user->loadMissing('roles');

        return $user->roles
            ->filter(function ($role): bool {
                $name = strtolower(trim((string) ($role->name ?? '')));
                return str_contains($name, 'super admin') || str_contains($name, 'superadmin');
            })
            ->pluck('id')
            ->values();
    }

    /**
     * Tables to clear: every table except `migrations` that has rows or an auto-increment above 1.
     *
     * @return array<int, string>
     */
    private function tablesNeedingReset(): array
    {
        // Plain names (Laravel 12 returns "schema.table" by default, which made the old
        // `=== 'migrations'` check miss and wiped the migrations table on every reset).
        $tables = array_values(array_filter(
            // Only this app's database. With no schema, Laravel lists every database on the server
            // (other apps, phpmyadmin), and same-named tables here would be wiped or missing ones crash.
            Schema::getTableListing(DB::getDatabaseName(), false),
            fn ($table) => (string) $table !== 'migrations'
        ));

        $autoIncrementByTable = [];
        try {
            // MySQL 8 caches these statistics; ask for fresh values (ignored by MariaDB).
            try {
                DB::statement('SET SESSION information_schema_stats_expiry = 0');
            } catch (Throwable) {
                // Not supported on this server; the exists() check below still catches every row.
            }

            $rows = DB::select(
                'SELECT TABLE_NAME AS name, AUTO_INCREMENT AS next_id FROM information_schema.TABLES WHERE TABLE_SCHEMA = ?',
                [DB::getDatabaseName()]
            );
            foreach ($rows as $row) {
                $autoIncrementByTable[(string) $row->name] = (int) ($row->next_id ?? 0);
            }
        } catch (Throwable $exception) {
            Log::warning('System reset: could not read table statistics, clearing every table.', [
                'error' => $exception->getMessage(),
            ]);
            return $tables;
        }

        return array_values(array_filter($tables, function ($table) use ($autoIncrementByTable) {
            if (($autoIncrementByTable[(string) $table] ?? 0) > 1) {
                return true;
            }
            return DB::table($table)->exists();
        }));
    }

    /** Sections that can be reset on their own, with how much data each holds. */
    public function sections(Request $request, SectionReset $reset)
    {
        if (!$this->isAdminUser($request->user())) {
            return response()->json(['message' => 'Only Super Admin can reset data.'], 403);
        }

        return response()->json(['data' => $reset->overview()]);
    }

    /** What resetting the chosen sections would remove, including sections pulled in by links. */
    public function sectionsPlan(Request $request, SectionReset $reset)
    {
        if (!$this->isAdminUser($request->user())) {
            return response()->json(['message' => 'Only Super Admin can reset data.'], 403);
        }

        $data = $request->validate([
            'sections' => 'required|array|min:1',
            'sections.*.key' => 'required|string',
            'sections.*.setup' => 'boolean',
        ]);

        try {
            return response()->json(['data' => $reset->plan($data['sections'], (int) $request->user()->id)]);
        } catch (\RuntimeException $e) {
            return response()->json(['message' => \App\Support\SafeError::message($e)], 422);
        }
    }

    public function resetSections(Request $request, SectionReset $reset)
    {
        $user = $request->user();
        if (!$user instanceof User || !$this->isAdminUser($user)) {
            return response()->json(['message' => 'Only Super Admin can reset data.'], 403);
        }

        $data = $request->validate([
            'sections' => 'required|array|min:1',
            'sections.*.key' => 'required|string',
            'sections.*.setup' => 'boolean',
            'confirmed_groups' => 'required|array|min:1',
            'confirmed_groups.*' => 'string',
            'confirm' => 'required|in:RESET',
        ]);

        ignore_user_abort(true);
        @set_time_limit(600);

        try {
            $result = $reset->run($data['sections'], $data['confirmed_groups'], $user);
        } catch (\RuntimeException $e) {
            return response()->json(['message' => \App\Support\SafeError::message($e)], 422);
        } catch (Throwable $e) {
            Log::error('Section reset failed.', ['user_id' => $user->id, 'error' => $e->getMessage()]);

            return response()->json(['message' => 'The reset failed and nothing was deleted. ' . $e->getMessage()], 500);
        }

        if ($result['changed']) {
            return response()->json([
                'message' => 'The data changed since you checked, so the reset now reaches more sections. Nothing was deleted. Check the list again.',
                'plan' => $result['plan'],
            ], 409);
        }

        $labels = array_column($result['plan']['sections'], 'label');

        return response()->json([
            'message' => 'Reset finished: ' . implode(', ', $labels) . '. ' . number_format($result['plan']['total_rows']) . ' records were deleted.',
            'plan' => $result['plan'],
        ]);
    }

    public function reset(Request $request)
    {
        $superAdmin = $request->user();

        if (!$superAdmin instanceof User || !$this->isAdminUser($superAdmin)) {
            return response()->json(['message' => 'Only Super Admin can reset the system.'], 403);
        }

        $superAdminRoleIds = $this->getSuperAdminRoleIds($superAdmin)->all();
        $snapshot = [
            'name' => (string) $superAdmin->name,
            'email' => (string) $superAdmin->email,
            'password' => (string) $superAdmin->password,
            'role' => 'Super Admin',
            'employee_id' => null,
            'branch_id' => null,
            'remember_token' => $superAdmin->remember_token,
        ];

        // A reset must never stop half-way: keep running even if the browser request times out.
        ignore_user_abort(true);
        @set_time_limit(600);

        try {
            DB::statement('SET FOREIGN_KEY_CHECKS=0');

            // TRUNCATE is slow on MySQL/MariaDB (it rebuilds the table), so only touch tables that
            // actually hold rows or whose auto-increment has moved. Empty, unused tables are skipped.
            foreach ($this->tablesNeedingReset() as $table) {
                DB::table($table)->truncate();
            }

            DB::statement('SET FOREIGN_KEY_CHECKS=1');

            $newSuperAdmin = User::create($snapshot);

            if (!empty($superAdminRoleIds) && Schema::hasTable('user_roles')) {
                foreach ($superAdminRoleIds as $roleId) {
                    DB::table('user_roles')->insert([
                        'user_id' => $newSuperAdmin->id,
                        'role_id' => $roleId,
                    ]);
                }
            }

            $token = $newSuperAdmin->createToken('API Token')->plainTextToken;

            return response()->json([
                'message' => 'System reset completed. Database cleared and Super Admin account preserved.',
                'token' => $token,
                'user' => $newSuperAdmin->fresh()->loadMissing(['employee', 'roles.permissions']),
            ]);
        } catch (Throwable $exception) {
            try {
                DB::statement('SET FOREIGN_KEY_CHECKS=1');
            } catch (Throwable $toggleException) {
                Log::warning('Failed to re-enable foreign key checks after reset error.', [
                    'error' => $toggleException->getMessage(),
                ]);
            }

            Log::error('System reset failed.', [
                'user_id' => $superAdmin?->id,
                'error' => $exception->getMessage(),
            ]);

            return response()->json([
                'message' => 'Failed to reset system.',
                'error' => \App\Support\SafeError::message($exception),
            ], 500);
        }
    }
}
