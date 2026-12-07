<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/** The supplier directory is switched off (config tenancy.supplier_directory): its routes behave as if they did not exist. */
class EnsureSupplierDirectory
{
    public function handle(Request $request, Closure $next): Response
    {
        if (! config('tenancy.supplier_directory')) {
            return response()->json(['success' => false, 'message' => 'Not found.'], 404);
        }

        return $next($request);
    }
}
