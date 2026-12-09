<?php

namespace App\Http\Controllers;

use App\Models\DistributionReturn;
use App\Models\Load;
use App\Services\Distribution\ReturnService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;

/**
 * Customer returns. Stock and invoice effects (and undoing them) live in ReturnService.
 */
class DistributionReturnController extends Controller
{
    private const DETAIL_RELATIONS = [
        'customer:id,shop_name,customer_code',
        'invoice:id,invoice_number',
        'returnedItem:id,name,code,unit',
        'exchangeItem:id,name,code,unit',
    ];

    public function __construct(private readonly ReturnService $returns)
    {
    }

    public function index(Request $request): JsonResponse
    {
        $query = DistributionReturn::with(self::DETAIL_RELATIONS);

        $user = $request->user();

        if ($user) {
            $isAdmin = (!$user->employee_id) || $user->hasRole('Super Admin');

            if (!$isAdmin && $user->employee_id) {
                $routeIds = Load::where('sales_ref_id', $user->employee_id)
                    ->whereIn('status', ['pending', 'in_transit', 'delivered'])
                    ->pluck('route_id')
                    ->filter()
                    ->unique()
                    ->toArray();

                if (!empty($routeIds)) {
                    $query->whereHas('customer', function ($q) use ($routeIds) {
                        $q->whereIn('route_id', $routeIds);
                    });
                } else {
                    // No allocated routes for this sales ref - hide returns
                    $query->whereRaw('1 = 0');
                }
            }
        }

        if ($request->filled('customer_id')) {
            $query->where('customer_id', $request->customer_id);
        }

        if ($request->filled('status')) {
            $query->where('status', $request->status);
        }

        $returns = $query->orderByDesc('return_date')->orderByDesc('id')->paginate($request->get('per_page', 15));

        return response()->json([
            'success' => true,
            'data' => $returns,
            'message' => 'Distribution returns retrieved successfully',
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $validator = Validator::make($request->all(), ReturnService::rules());

        if ($validator->fails()) {
            return response()->json([
                'success' => false,
                'message' => 'Validation failed',
                'errors' => $validator->errors(),
            ], 422);
        }

        $payload = $validator->validated();

        try {
            // invoice_already_adjusted: the invoice form already took this return off the invoice total.
            $distributionReturn = DB::transaction(fn () => $this->returns->create(
                $payload,
                $request->user(),
                (bool) ($payload['invoice_already_adjusted'] ?? false)
            ));
        } catch (\RuntimeException $e) {
            return response()->json(['success' => false, 'message' => \App\Support\SafeError::message($e)], 422);
        }

        return response()->json([
            'success' => true,
            'data' => $distributionReturn->load(self::DETAIL_RELATIONS),
            'message' => 'Distribution return recorded successfully',
        ], 201);
    }

    public function show(string $id): JsonResponse
    {
        $distributionReturn = DistributionReturn::with(self::DETAIL_RELATIONS)->find($id);

        if (!$distributionReturn) {
            return response()->json([
                'success' => false,
                'message' => 'Distribution return not found',
            ], 404);
        }

        return response()->json([
            'success' => true,
            'data' => $distributionReturn,
            'message' => 'Distribution return retrieved successfully',
        ]);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $distributionReturn = DistributionReturn::find($id);

        if (!$distributionReturn) {
            return response()->json([
                'success' => false,
                'message' => 'Distribution return not found',
            ], 404);
        }

        $validator = Validator::make($request->all(), [
            'return_date' => 'required|date',
            'reason' => 'nullable|string|max:255',
            'status' => 'nullable|in:pending,approved,rejected',
            'notes' => 'nullable|string',
        ]);

        if ($validator->fails()) {
            return response()->json([
                'success' => false,
                'message' => 'Validation failed',
                'errors' => $validator->errors(),
            ], 422);
        }

        try {
            $distributionReturn = DB::transaction(fn () => $this->returns->update($distributionReturn, $validator->validated()));
        } catch (\RuntimeException $e) {
            return response()->json(['success' => false, 'message' => \App\Support\SafeError::message($e)], 422);
        }

        return response()->json([
            'success' => true,
            'data' => $distributionReturn->load(self::DETAIL_RELATIONS),
            'message' => 'Distribution return updated successfully',
        ]);
    }

    public function destroy(string $id): JsonResponse
    {
        $distributionReturn = DistributionReturn::find($id);

        if (!$distributionReturn) {
            return response()->json([
                'success' => false,
                'message' => 'Distribution return not found',
            ], 404);
        }

        try {
            DB::transaction(fn () => $this->returns->delete($distributionReturn));
        } catch (\RuntimeException $e) {
            return response()->json(['success' => false, 'message' => \App\Support\SafeError::message($e)], 422);
        }

        return response()->json([
            'success' => true,
            'message' => 'Distribution return deleted successfully',
        ]);
    }
}
