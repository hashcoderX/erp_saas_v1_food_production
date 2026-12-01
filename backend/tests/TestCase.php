<?php

namespace Tests;

use Illuminate\Foundation\Testing\TestCase as BaseTestCase;
use RuntimeException;

abstract class TestCase extends BaseTestCase
{
    /**
     * Tests must never touch a real database. When `php artisan config:cache` has been run, Laravel
     * ignores phpunit.xml and would connect to the live MySQL database, so stop before any test runs.
     */
    protected function setUp(): void
    {
        parent::setUp();

        $default = config('database.default');
        $database = (string) config("database.connections.{$default}.database");
        if ($default !== 'sqlite' || $database !== ':memory:') {
            throw new RuntimeException(
                "Tests stopped: they would run against the '{$default}' database '{$database}'. "
                . 'Run `php artisan config:clear` first (or set APP_CONFIG_CACHE to a missing file) so the in-memory test database is used.'
            );
        }
    }
}
