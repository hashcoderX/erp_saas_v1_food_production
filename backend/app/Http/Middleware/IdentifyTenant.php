<?php

namespace App\Http\Middleware;

use App\Models\Platform\Tenant;
use App\Support\Tenancy\Features;
use App\Support\Tenancy\TenantContext;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Works out which company a request is for, and switches the database to that company's.
 *
 * The company code comes from the address (abj7k2.ceylonerp.com, or abj7k2.localhost when testing),
 * or, when the API is called on a shared address such as api.ceylonerp.com, from the X-Tenant header.
 * Runs first in the API group, before login checks and route-model binding touch the database.
 */
class IdentifyTenant
{
    public function handle(Request $request, Closure $next): Response
    {
        // Every request starts on the installation's own database, whatever an earlier request in this process used.
        TenantContext::reset();

        // Sign-up and its status checks belong to the platform itself, not to a company.
        if (!config('tenancy.enabled') || $request->is('api/platform/*')) {
            return $next($request);
        }

        $code = self::codeFrom($request);

        if ($code === null) {
            if (config('tenancy.default_database_without_code')) {
                return $next($request); // the original single-company installation
            }

            return $this->refuse(404, 'Open your company address, for example https://yourcode.' . config('tenancy.base_domain'));
        }

        $tenant = Tenant::where('code', $code)->first();

        if (!$tenant) {
            return $this->refuse(404, 'No company uses this address. Check the link in your welcome email.');
        }

        switch ($tenant->status) {
            case Tenant::AWAITING_CARD:
                return $this->refuse(402, 'Registration is not finished: add your card on the Ceylon ERP website to set up your system.');
            case Tenant::PENDING:
            case Tenant::PROVISIONING:
                return $this->refuse(503, 'Your company system is still being set up. Please try again in a minute.');
            case Tenant::FAILED:
                return $this->refuse(503, 'Your company system could not be set up. Our team has been told and will contact you.');
            case Tenant::SUSPENDED:
                return $this->refuse(403, 'This company account is suspended. Please contact Ceylon ERP support.');
        }

        // When the free trial or the paid week runs out without a successful charge, records can still be
        // viewed (and people can sign in and out) but nothing can be changed until the payment goes through.
        if (!$tenant->canWork() && !$request->isMethodSafe() && !$request->is('api/login', 'api/logout')) {
            if ($tenant->billing_status === Tenant::LICENSED) {
                return $this->refuse(402, 'Your Ceylon ERP licence has expired. You can still view your records; once the licence is renewed you can work again. Call 070 293 2000 to renew.');
            }

            return $this->refuse(402, 'Your subscription payment is overdue. You can still view your records; once the weekly payment goes through you can work again. Call 070 293 2000 for help.');
        }

        // Features outside the company's plan: changes are refused; reading stays open for other modules' lookups.
        if (!$request->isMethodSafe()) {
            $feature = Features::forApiPath($request->path());
            if ($feature !== null && !in_array($feature, Features::enabledFor($tenant), true)) {
                return $this->refuse(403, Features::CATALOGUE[$feature]['label'] . ' is not included in your plan. Call 070 293 2000 to add it.');
            }
        }

        TenantContext::activate($tenant);

        return $next($request);
    }

    /** After the response is sent: leave nothing switched for after-response jobs or the next request. */
    public function terminate(Request $request, Response $response): void
    {
        TenantContext::reset();
    }

    /** The company code in the request, or null when there is none. */
    public static function codeFrom(Request $request): ?string
    {
        $host = strtolower($request->getHost());
        $base = strtolower((string) config('tenancy.base_domain'));

        foreach ([$base, 'localhost'] as $domain) {
            if ($domain !== '' && str_ends_with($host, '.' . $domain)) {
                $label = substr($host, 0, -strlen('.' . $domain));
                if (self::isCode($label)) {
                    return $label;
                }
            }
        }

        $header = strtolower(trim((string) $request->header('X-Tenant', '')));

        return self::isCode($header) ? $header : null;
    }

    private static function isCode(string $label): bool
    {
        return preg_match('/^[a-z0-9]{3,32}$/', $label) === 1
            && !in_array($label, config('tenancy.reserved_codes', []), true);
    }

    private function refuse(int $status, string $message): Response
    {
        return response()->json(['success' => false, 'message' => $message], $status);
    }
}
