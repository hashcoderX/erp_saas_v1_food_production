<?php

namespace App\Http\Controllers\Api\HR;

use App\Http\Controllers\Controller;
use App\Services\Payroll\StatutoryReturns;
use App\Support\UserAccess;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** EPF, ETF and APIT returns, for HR, accounts and management. */
class StatutoryReturnController extends Controller
{
    public function __construct(private StatutoryReturns $returns)
    {
    }

    private function denied(Request $request): ?JsonResponse
    {
        $u = $request->user();

        return UserAccess::isHr($u) || UserAccess::isManager($u)
            ? null
            : response()->json(['message' => 'Statutory returns are for HR, accounts and management.'], 403);
    }

    public function epfEtf(Request $request): JsonResponse
    {
        if ($r = $this->denied($request)) {
            return $r;
        }
        $d = $request->validate(['month' => ['required', 'regex:/^\d{4}-(0[1-9]|1[0-2])$/']]);

        return response()->json(['data' => $this->returns->epfEtfMonth($d['month'])]);
    }

    public function etfHalfYear(Request $request): JsonResponse
    {
        if ($r = $this->denied($request)) {
            return $r;
        }
        $d = $request->validate(['year' => 'required|integer|min:2000|max:2100', 'half' => 'required|in:1,2']);

        return response()->json(['data' => $this->returns->etfHalfYear((int) $d['year'], (int) $d['half'])]);
    }

    public function apitMonth(Request $request): JsonResponse
    {
        if ($r = $this->denied($request)) {
            return $r;
        }
        $d = $request->validate(['month' => ['required', 'regex:/^\d{4}-(0[1-9]|1[0-2])$/']]);

        return response()->json(['data' => $this->returns->apitMonth($d['month'])]);
    }

    public function apitYear(Request $request): JsonResponse
    {
        if ($r = $this->denied($request)) {
            return $r;
        }
        $d = $request->validate(['start_year' => 'required|integer|min:2000|max:2100']);

        return response()->json(['data' => $this->returns->apitYear((int) $d['start_year'])]);
    }
}
