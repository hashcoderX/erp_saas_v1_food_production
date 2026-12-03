<?php

namespace App\Http\Controllers\Api\Accounts;

use App\Http\Controllers\Controller;
use App\Services\Accounting\ProductProfitability;
use App\Support\UserAccess;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Production cost per batch and gross margin by product, for managers, accounts and directors. */
class ProductProfitabilityController extends Controller
{
    public function productionCost(Request $request, ProductProfitability $report): JsonResponse
    {
        if (!UserAccess::isManager($request->user())) {
            return response()->json(['message' => 'Production costs are available to managers, accounts and directors.'], 403);
        }
        $data = $request->validate(['from' => 'required|date', 'to' => 'required|date|after_or_equal:from', 'product_id' => 'nullable|integer']);

        return response()->json(['data' => $report->productionCost($data['from'], $data['to'], $data['product_id'] ?? null)]);
    }

    public function grossMargin(Request $request, ProductProfitability $report): JsonResponse
    {
        if (!UserAccess::isManager($request->user())) {
            return response()->json(['message' => 'Product margins are available to managers, accounts and directors.'], 403);
        }
        $data = $request->validate(['from' => 'required|date', 'to' => 'required|date|after_or_equal:from']);

        return response()->json(['data' => $report->grossMarginByProduct($data['from'], $data['to'])]);
    }
}
