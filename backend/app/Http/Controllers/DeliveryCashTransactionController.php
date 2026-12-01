<?php

namespace App\Http\Controllers;

use App\Models\DeliveryCashTransaction;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;

class DeliveryCashTransactionController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $query = DeliveryCashTransaction::query();

        if ($request->filled('type')) {
            $query->where('type', $request->input('type'));
        }

        if ($request->filled('search')) {
            $term = $request->input('search');
            $query->where(function ($q) use ($term) {
                $q->where('reference', 'like', "%{$term}%")
                    ->orWhere('note', 'like', "%{$term}%");
            });
        }

        $transactions = $query
            ->orderByDesc('date')
            ->orderByDesc('id')
            ->paginate($request->integer('per_page', 100));

        return response()->json([
            'success' => true,
            'data' => $transactions,
            'message' => 'Delivery cash transactions retrieved successfully',
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'date' => 'required|date',
            'type' => 'required|in:in,out',
            'amount' => 'required|numeric|gt:0',
            'reference' => 'nullable|string|max:100',
            'note' => 'nullable|string',
        ]);

        if ($validator->fails()) {
            return response()->json([
                'success' => false,
                'message' => 'Validation failed',
                'errors' => $validator->errors(),
            ], 422);
        }

        $payload = $validator->validated();

        $transaction = DeliveryCashTransaction::create([
            'date' => $payload['date'],
            'type' => $payload['type'],
            'amount' => $payload['amount'],
            'reference' => $payload['reference'] ?? null,
            'note' => $payload['note'] ?? null,
            'created_by' => $request->user()?->id,
        ]);

        return response()->json([
            'success' => true,
            'data' => $transaction,
            'message' => 'Delivery cash transaction recorded successfully',
        ], 201);
    }

    public function destroy(\Illuminate\Http\Request $request, string $id): JsonResponse
    {
        if ($denied = \App\Support\MoneyRecordGuard::check($request, 'a delivery cash entry')) {
            return $denied;
        }
        $transaction = DeliveryCashTransaction::find($id);

        if (!$transaction) {
            return response()->json([
                'success' => false,
                'message' => 'Delivery cash transaction not found',
            ], 404);
        }

        \App\Support\MoneyRecordGuard::recordDeletion($request, $transaction, 'delivery cash entry');
        $transaction->delete();

        return response()->json([
            'success' => true,
            'message' => 'Delivery cash transaction deleted successfully',
        ]);
    }
}
