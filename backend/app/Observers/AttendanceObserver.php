<?php

namespace App\Observers;

use App\Models\Attendance;
use App\Support\Audit;

/**
 * W-18: attendance drives payroll, so every change made by a person (marking, editing, deleting,
 * CSV import) is written to the audit log with the old and new values. Punches from the fingerprint
 * listener have no signed-in user and are already kept in biometric_punch_logs, so they are skipped here.
 */
class AttendanceObserver
{
    private const FIELDS = ['employee_id', 'date', 'in_time', 'out_time', 'work_hours', 'status', 'notes'];

    private function byPerson(): bool
    {
        // The fingerprint listener runs without a signed-in user, so only people's changes are logged.
        return request()?->user() !== null;
    }

    private function label(Attendance $a): string
    {
        $date = $a->date ? (is_string($a->date) ? $a->date : $a->date->toDateString()) : '?';

        return "attendance of employee #{$a->employee_id} on {$date}";
    }

    public function created(Attendance $attendance): void
    {
        if ($this->byPerson()) {
            Audit::record('attendance_marked', $attendance, 'Marked ' . $this->label($attendance), null, $attendance->only(self::FIELDS));
        }
    }

    public function updated(Attendance $attendance): void
    {
        $changed = array_intersect(array_keys($attendance->getChanges()), self::FIELDS);
        if ($this->byPerson() && $changed) {
            $before = array_intersect_key($attendance->getOriginal(), array_flip($changed));
            Audit::record('attendance_changed', $attendance, 'Changed ' . $this->label($attendance) . ': ' . implode(', ', $changed), $before, $attendance->only($changed));
        }
    }

    public function deleted(Attendance $attendance): void
    {
        if ($this->byPerson()) {
            Audit::record('attendance_deleted', $attendance, 'Deleted ' . $this->label($attendance), $attendance->only(self::FIELDS));
        }
    }
}
