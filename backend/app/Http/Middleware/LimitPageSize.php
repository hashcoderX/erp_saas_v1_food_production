<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * W-14: list endpoints take `per_page` from the request. Without a cap, `per_page=1000000` loads whole
 * tables (slow server, easy bulk copying). The largest page the screens ask for is 1000, so that is the cap.
 */
class LimitPageSize
{
    public const MAX = 1000;

    public function handle(Request $request, Closure $next): Response
    {
        foreach (['per_page', 'limit'] as $key) {
            $value = $request->query($key);
            if ($value === null || (is_string($value) && strtolower($value) === 'all')) {
                continue;
            }
            $number = is_numeric($value) ? (int) $value : 0;
            $clamped = max(1, min($number ?: 15, self::MAX));
            if ((string) $clamped !== (string) $value) {
                $request->query->set($key, (string) $clamped);
            }
        }

        return $next($request);
    }
}
