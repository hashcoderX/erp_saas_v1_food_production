<?php

namespace App\Http\Controllers\Api\Accounts;

use App\Http\Controllers\Controller;
use App\Services\Accounting\BankReconciliation;
use App\Support\UserAccess;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Bank reconciliation for accounts staff, managers and directors. */
class BankReconciliationController extends Controller
{
    public function __construct(private BankReconciliation $service)
    {
    }

    private function denied(Request $request): ?JsonResponse
    {
        return UserAccess::isManager($request->user())
            ? null
            : response()->json(['message' => 'Bank reconciliation is for accounts staff, managers and directors.'], 403);
    }

    public function accounts(Request $request): JsonResponse
    {
        return $this->denied($request) ?? response()->json(['data' => $this->service->accounts()]);
    }

    public function workspace(Request $request, int $account): JsonResponse
    {
        if ($r = $this->denied($request)) {
            return $r;
        }
        $data = $request->validate(['statement_date' => 'required|date']);

        return response()->json(['data' => $this->service->workspace($account, $data['statement_date'])]);
    }

    public function complete(Request $request, int $account): JsonResponse
    {
        if ($r = $this->denied($request)) {
            return $r;
        }
        $data = $request->validate([
            'statement_date' => 'required|date',
            'statement_balance' => 'required|numeric',
            'cleared_ids' => 'array',
            'cleared_ids.*' => 'integer',
            'adjustments' => 'array',
            'adjustments.*.type' => 'required|in:bank_charge,bank_interest,adjustment_in,adjustment_out',
            'adjustments.*.amount' => 'required|numeric|gt:0',
            'adjustments.*.description' => 'nullable|string|max:200',
            'adjustments.*.date' => 'nullable|date',
            'notes' => 'nullable|string|max:1000',
        ]);

        $result = $this->service->complete($account, $data['statement_date'], (float) $data['statement_balance'], $data['cleared_ids'] ?? [], $data['adjustments'] ?? [], $data['notes'] ?? null, $request->user());

        return response()->json(['message' => "Reconciled to {$data['statement_date']}. {$result['cleared']} item(s) cleared.", 'data' => $result], 201);
    }

    public function undo(Request $request, int $account): JsonResponse
    {
        if (!UserAccess::isAdmin($request->user())) {
            return response()->json(['message' => 'Only an administrator can undo a reconciliation.'], 403);
        }
        $this->service->undoLatest($account, $request->user());

        return response()->json(['message' => 'The latest reconciliation was undone. Its items are open again.']);
    }
}
