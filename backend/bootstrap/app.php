<?php

use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->append(\Illuminate\Http\Middleware\HandleCors::class);
        $middleware->append(\App\Http\Middleware\SecurityHeaders::class);

        // Ceylon ERP as a service: pick the company's database before anything else in the API reads data.
        $middleware->api(prepend: [\App\Http\Middleware\IdentifyTenant::class]);

        $middleware->alias([
            'verified' => \Illuminate\Auth\Middleware\EnsureEmailIsVerified::class,
            'permission' => \App\Http\Middleware\CheckPermission::class,
            'access.policy' => \App\Http\Middleware\EnforceAccessPolicy::class,
            'page.limit' => \App\Http\Middleware\LimitPageSize::class,
            'ledger.context' => \App\Http\Middleware\SetLedgerContext::class,
            'platform.admin' => \App\Http\Middleware\AuthenticatePlatformAdmin::class,
            'supplier.directory' => \App\Http\Middleware\EnsureSupplierDirectory::class,
        ]);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        // Business rules enforced by the database (SQLSTATE 45000, e.g. "stock cannot go below zero",
        // "posted journals cannot be changed") are shown to the user as plain messages, not as a server error.
        $exceptions->render(function (\Illuminate\Database\QueryException $e, \Illuminate\Http\Request $request) {
            if (($e->errorInfo[0] ?? null) === '45000' || str_contains($e->getMessage(), 'SQLSTATE[45000]')) {
                $message = $e->errorInfo[2] ?? preg_replace('/^.*?1644\s*/s', '', $e->getMessage());
                $message = trim(preg_replace('/\s*\(Connection:.*$/s', '', (string) $message));

                return response()->json(['success' => false, 'message' => $message], 422);
            }

            return null;
        });
    })->create();
