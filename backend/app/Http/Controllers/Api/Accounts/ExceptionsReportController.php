<?php

namespace App\Http\Controllers\Api\Accounts;

use App\Http\Controllers\Controller;
use App\Services\Accounting\ExceptionsReport;
use App\Support\UserAccess;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Exceptions from the audit log, for administrators and management only. */
class ExceptionsReportController extends Controller
{
    public function show(Request $request, ExceptionsReport $report): JsonResponse
    {
        $user = $request->user();
        if (!UserAccess::isManager($user)) {
            return response()->json(['message' => 'The exceptions report is available to administrators and management.'], 403);
        }

        $data = $request->validate([
            'from' => 'required|date',
            'to' => 'required|date|after_or_equal:from',
        ]);

        return response()->json(['data' => $report->build($data['from'], $data['to'])]);
    }
}
