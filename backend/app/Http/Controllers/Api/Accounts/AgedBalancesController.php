<?php

namespace App\Http\Controllers\Api\Accounts;

use App\Http\Controllers\Controller;
use App\Services\Accounting\AgedBalances;
use App\Support\UserAccess;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Aged receivables and aged payables for managers, accounts and directors. */
class AgedBalancesController extends Controller
{
    public function receivables(Request $request, AgedBalances $report): JsonResponse
    {
        return $this->run($request, fn (string $asOf) => $report->receivables($asOf));
    }

    public function payables(Request $request, AgedBalances $report): JsonResponse
    {
        return $this->run($request, fn (string $asOf) => $report->payables($asOf));
    }

    private function run(Request $request, callable $build): JsonResponse
    {
        if (!UserAccess::isManager($request->user())) {
            return response()->json(['message' => 'Aged balances are available to managers, accounts and directors.'], 403);
        }
        $data = $request->validate(['as_of' => 'nullable|date']);

        return response()->json(['data' => $build($data['as_of'] ?? now()->toDateString())]);
    }
}
