<?php

namespace App\Http\Controllers\Api\Accounts;

use App\Http\Controllers\Controller;
use App\Services\Accounting\ProfitAndLoss;
use App\Support\UserAccess;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class ProfitAndLossController extends Controller
{
    public function show(Request $request, ProfitAndLoss $report): JsonResponse
    {
        if (!UserAccess::isManager($request->user())) {
            return response()->json(['message' => 'The profit and loss statement is available to managers, accounts and directors.'], 403);
        }

        $data = $request->validate([
            'from' => 'required|date',
            'to' => 'required|date|after_or_equal:from',
        ]);

        return response()->json(['data' => $report->build($data['from'], $data['to'])]);
    }
}
