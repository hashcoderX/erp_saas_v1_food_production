<?php

namespace App\Support\Tenancy;

use App\Models\Platform\Tenant;
use Illuminate\Support\Facades\DB;

/**
 * Points the application's database connection at one company's database.
 *
 * Everything else in the system keeps using the default connection exactly as before, so once a company is
 * active every query, model, token check, cache entry and database queue job belongs to that company only.
 */
final class TenantContext
{
    private static ?Tenant $current = null;

    /** The installation's own database (DB_DATABASE), remembered before the first switch. */
    private static ?string $original = null;

    /**
     * Back to the installation's own database, with no company. Called at the start and end of every request,
     * so a long-running process (queue worker, tests) never carries one company's database into the next request.
     */
    public static function reset(): void
    {
        if (self::$original !== null) {
            self::useDatabase(self::$original);
        }
        self::$current = null;
    }

    /** The company for this request or command, or null for the single-company installation. */
    public static function current(): ?Tenant
    {
        return self::$current;
    }

    public static function activate(Tenant $tenant): void
    {
        self::useDatabase($tenant->database);
        self::$current = $tenant;
    }

    /** Runs $callback against the company's database, then switches back to whatever was active before. */
    public static function run(Tenant $tenant, callable $callback): mixed
    {
        $previousDatabase = self::currentDatabase();
        $previousTenant = self::$current;
        self::activate($tenant);
        try {
            return $callback($tenant);
        } finally {
            self::useDatabase($previousDatabase);
            self::$current = $previousTenant;
        }
    }

    public static function useDatabase(string $database): void
    {
        if (!preg_match('/^[A-Za-z0-9_]{1,64}$/', $database)) {
            throw new \InvalidArgumentException('Invalid company database name.');
        }

        $connection = config('database.default');
        self::$original ??= (string) config("database.connections.$connection.database");
        if (config("database.connections.$connection.database") === $database) {
            return;
        }

        config(["database.connections.$connection.database" => $database]);
        DB::purge($connection);

        // The database cache store keeps its own connection object: rebuild it so cached values
        // (and rate limits) are read from the newly selected company's database.
        app('cache')->forgetDriver(config('cache.default'));
    }

    public static function currentDatabase(): string
    {
        return (string) config('database.connections.' . config('database.default') . '.database');
    }
}
