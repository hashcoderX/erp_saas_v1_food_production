<?php

namespace App\Http\Controllers\Api\HR;

use App\Http\Controllers\Controller;
use App\Models\Employee;
use App\Support\WorkSchedule;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Day-by-day attendance and leave for one employee, for the calendar grid in the employee profile.
 */
class EmployeeCalendarController extends Controller
{
    public function show(Request $request, Employee $employee): JsonResponse
    {
        $validated = $request->validate([
            'from' => 'nullable|date',
            'to' => 'nullable|date|after_or_equal:from',
        ]);

        $to = Carbon::parse($validated['to'] ?? now())->startOfDay();
        $from = Carbon::parse($validated['from'] ?? $to->copy()->subDays(364))->startOfDay();
        if ($from->diffInDays($to) > 400) {
            $from = $to->copy()->subDays(400);
        }

        $days = [];
        DB::table('attendance')
            ->where('employee_id', $employee->id)
            ->whereBetween('date', [$from->toDateString(), $to->toDateString()])
            ->orderBy('date')
            ->get(['date', 'status', 'in_time', 'out_time', 'work_hours', 'notes'])
            ->each(function ($row) use (&$days) {
                $days[substr((string) $row->date, 0, 10)] = [
                    'status' => $row->status,
                    'in' => $row->in_time ? substr((string) $row->in_time, 0, 5) : null,
                    'out' => $row->out_time ? substr((string) $row->out_time, 0, 5) : null,
                    'hours' => $row->work_hours !== null ? (float) $row->work_hours : null,
                    'poya' => str_contains(strtolower((string) $row->notes), 'poya'),
                ];
            });

        // Leave overlapping the range, with the leave type name where the type is stored as an id.
        $typeNames = DB::table('leave_types')->pluck('name', 'id');
        $leaves = DB::table('leaves')
            ->where('employee_id', $employee->id)
            ->whereNotIn('status', ['rejected', 'cancelled'])
            ->whereDate('start_date', '<=', $to)
            ->whereDate('end_date', '>=', $from)
            ->orderBy('start_date')
            ->get(['start_date', 'end_date', 'leave_type', 'status', 'days_requested'])
            ->map(fn ($l) => [
                'start' => substr((string) $l->start_date, 0, 10),
                'end' => substr((string) $l->end_date, 0, 10),
                'type' => is_numeric($l->leave_type) ? ($typeNames[(int) $l->leave_type] ?? 'Leave') : ($l->leave_type ?: 'Leave'),
                'approved' => $l->status === 'approved',
                'status' => $l->status,
            ])
            ->values();

        $schedule = is_array($employee->work_schedule) ? $employee->work_schedule : [];
        $workingDays = array_values(array_intersect(WorkSchedule::DAYS, (array) ($schedule['working_days'] ?? [])));

        return response()->json(['data' => [
            'from' => $from->toDateString(),
            'to' => $to->toDateString(),
            'today' => now()->toDateString(),
            'join_date' => $employee->join_date ? Carbon::parse($employee->join_date)->toDateString() : null,
            'resigned_at' => $employee->resigned_at ? Carbon::parse($employee->resigned_at)->toDateString() : null,
            // Without a working time, Monday to Saturday is assumed.
            'working_days' => $workingDays ?: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'],
            'has_working_time' => (bool) $workingDays,
            'days' => (object) $days,
            'leaves' => $leaves,
        ]]);
    }
}
