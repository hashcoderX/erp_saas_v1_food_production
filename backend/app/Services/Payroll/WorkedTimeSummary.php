<?php

namespace App\Services\Payroll;

use App\Models\Attendance;
use App\Models\Employee;
use App\Support\WorkSchedule;
use Carbon\Carbon;
use Illuminate\Support\Collection;

/**
 * Compares one employee's attendance for a month with their planned working time.
 *
 * With a working time set (Employees > Working time):
 *  - scheduled days are the employee's own working days in the month, only while employed;
 *  - attendance on a scheduled day counts towards pay; on any other day it is extra work;
 *  - overtime is time worked beyond the day's planned span (start to finish, break included);
 *  - late time is minutes after the planned start, less the grace period.
 *
 * Without a working time the old rules apply: a fixed number of days a month (payroll setting),
 * an 8-hour day for overtime, and an hour for each "late" mark.
 */
class WorkedTimeSummary
{
    private const LEGACY_DAY_HOURS = 8;
    private const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

    public static function for(Employee $employee, Carbon $monthStart, Carbon $monthEnd, Collection $attendance, array $settings): array
    {
        $arrangement = (string) ($employee->work_arrangement ?? '');
        $schedule = is_array($employee->work_schedule) ? $employee->work_schedule : [];
        $workingDays = array_values(array_intersect(WorkSchedule::DAYS, (array) ($schedule['working_days'] ?? [])));
        $hasSchedule = $arrangement !== '' && $workingDays !== [];
        $grace = max(0, (int) ($settings['late_grace_minutes'] ?? 0));

        // Days employed in this month.
        $from = $monthStart->copy();
        $to = $monthEnd->copy()->startOfDay();
        if ($employee->join_date && Carbon::parse($employee->join_date)->gt($from)) {
            $from = Carbon::parse($employee->join_date)->startOfDay();
        }
        if ($employee->resigned_at && Carbon::parse($employee->resigned_at)->lt($to)) {
            $to = Carbon::parse($employee->resigned_at)->startOfDay();
        }
        $daysInMonth = $monthStart->daysInMonth;
        $employedCalendarDays = $from->gt($to) ? 0 : $from->diffInDays($to) + 1;

        if ($hasSchedule) {
            $scheduledInMonth = 0;
            $scheduledEmployed = 0;
            for ($d = $monthStart->copy(); $d->lte($monthEnd); $d->addDay()) {
                if (in_array(self::DAY_KEYS[$d->dayOfWeek], $workingDays, true)) {
                    $scheduledInMonth++;
                    if ($d->betweenIncluded($from, $to)) {
                        $scheduledEmployed++;
                    }
                }
            }
        } else {
            $scheduledInMonth = max(1, (int) ($settings['standard_working_days'] ?? 30));
            $scheduledEmployed = $employedCalendarDays >= $daysInMonth
                ? $scheduledInMonth
                : (int) round($scheduledInMonth * $employedCalendarDays / $daysInMonth);
        }

        $sundayPay = (bool) ($settings['sunday_payment_enabled'] ?? false);
        $poyaPay = (bool) ($settings['poya_payment_enabled'] ?? false);

        $present = 0.0;          // attendance on scheduled days
        $extraDays = 0.0;        // attendance on other days
        $extraDaysUnpaid = 0.0;  // extra days not already paid by Sunday / Poya pay
        $sundayDays = 0.0;
        $poyaDays = 0.0;
        $overtime = 0.0;
        $late = 0.0;

        foreach ($attendance as $row) {
            /** @var Attendance $row */
            if (!$row->date) {
                continue;
            }
            $date = Carbon::parse($row->date)->startOfDay();
            $equiv = match ($row->status) {
                'present', 'late' => 1.0,
                'half_day' => 0.5,
                default => 0.0,
            };
            if ($equiv <= 0) {
                continue;
            }

            $isPoya = str_contains(strtolower((string) ($row->notes ?? '')), 'poya');
            $isSunday = $date->isSunday();
            $scheduled = $hasSchedule ? in_array(self::DAY_KEYS[$date->dayOfWeek], $workingDays, true) : true;

            if ($isPoya) {
                $poyaDays += $equiv;
            }

            $worked = self::workedHours($row);

            if ($scheduled) {
                $present += $equiv;
                $plan = $hasSchedule ? self::planForDate($arrangement, $schedule, $date, $employee) : null;

                // Overtime beyond the planned span of the day.
                if ($worked !== null && $row->status !== 'half_day') {
                    $span = $plan['span'] ?? self::LEGACY_DAY_HOURS;
                    $overtime += max(0, $worked - $span);
                }

                // Late arrival.
                if ($hasSchedule) {
                    if (!empty($plan['start']) && $row->in_time) {
                        $diff = self::minutes((string) $row->in_time) - self::minutes($plan['start']);
                        if ($diff > 720) {
                            $diff -= 1440;
                        } elseif ($diff <= -720) {
                            $diff += 1440;
                        }
                        $late += max(0, $diff - $grace) / 60;
                    }
                } elseif ($row->status === 'late') {
                    $late += $row->work_hours !== null ? max(0, self::LEGACY_DAY_HOURS - (float) $row->work_hours) : 1;
                }
            } else {
                // Not one of their working days: extra work.
                $extraDays += $equiv;
                if ($isSunday) {
                    $sundayDays += $equiv;
                }
                $coveredByDayPay = ($isSunday && $sundayPay) || ($isPoya && $poyaPay);
                if (!$coveredByDayPay) {
                    $extraDaysUnpaid += $equiv;
                    $overtime += $worked ?? 0.0;
                }
            }
        }

        // Without a working time, Sundays worked count for Sunday pay as before.
        if (!$hasSchedule) {
            $sundayDays = (float) $attendance->filter(fn ($r) => $r->date && Carbon::parse($r->date)->isSunday())
                ->sum(fn ($r) => match ($r->status) { 'present', 'late' => 1.0, 'half_day' => 0.5, default => 0.0 });
        }

        return [
            'has_schedule' => $hasSchedule,
            'basis' => $hasSchedule
                ? self::describe($arrangement, $schedule)
                : "No working time set: {$scheduledInMonth} working days a month (payroll setting)",
            'scheduled_days_in_month' => $scheduledInMonth,
            'scheduled_days_employed' => $scheduledEmployed,
            'present_equivalent' => round($present, 2),
            'extra_days_worked' => round($extraDays, 2),
            'extra_days_unpaid' => round($extraDaysUnpaid, 2),
            'sunday_days_worked' => round($sundayDays, 2),
            'poya_days_worked' => round($poyaDays, 2),
            'overtime_hours' => round($overtime, 2),
            'late_hours' => round($late, 2),
            'late_grace_minutes' => $grace,
        ];
    }

    /** Hours between punches (handles night shifts that end the next day), or the recorded hours. */
    private static function workedHours(Attendance $row): ?float
    {
        if ($row->in_time && $row->out_time) {
            $mins = self::minutes((string) $row->out_time) - self::minutes((string) $row->in_time);
            if ($mins <= 0) {
                $mins += 1440;
            }
            return $mins / 60;
        }

        return $row->work_hours !== null ? (float) $row->work_hours : null;
    }

    /** Planned start and span (hours, break included) for one date. */
    private static function planForDate(string $arrangement, array $s, Carbon $date, Employee $employee): array
    {
        $break = (int) ($s['break_minutes'] ?? 0);
        $start = $s['start'] ?? null;
        $end = $s['end'] ?? null;

        if ($arrangement === 'rotating_shift' && !empty($s['rotation'])) {
            $rotation = array_values($s['rotation']);
            $every = max(1, (int) ($s['rotate_every_days'] ?? 7));
            $anchor = Carbon::parse($s['rotation_start'] ?? $employee->join_date ?? $date->copy()->startOfMonth())->startOfDay();
            // Which block of $every days this date falls in, counted from the rotation start (dates before it count backwards).
            $index = (int) floor(floor($anchor->diffInDays($date, false)) / $every);
            $n = count($rotation);
            $shift = $rotation[(($index % $n) + $n) % $n];
            $start = $shift['start'] ?? null;
            $end = $shift['end'] ?? null;
        }

        if ($arrangement === 'flexible') {
            return [
                'start' => $start, // core hours start, if any
                'span' => (float) ($s['daily_hours'] ?? self::LEGACY_DAY_HOURS) + $break / 60,
            ];
        }

        $dayKey = self::DAY_KEYS[$date->dayOfWeek];
        if (!empty($s['half_day']) && $s['half_day'] === $dayKey && !empty($s['half_day_end'])) {
            $end = $s['half_day_end'];
        }

        return [
            'start' => $start,
            'span' => $start && $end ? WorkSchedule::hoursBetween($start, $end, 0) : self::LEGACY_DAY_HOURS + $break / 60,
        ];
    }

    private static function describe(string $arrangement, array $s): string
    {
        $days = implode(', ', array_map('ucfirst', (array) ($s['working_days'] ?? [])));
        $range = fn ($a, $b) => "{$a}-{$b}";

        return match ($arrangement) {
            'fixed_shift' => sprintf('%s shift %s, %s', $s['shift']['label'] ?? 'Fixed', $range($s['start'] ?? '', $s['end'] ?? ''), $days),
            'rotating_shift' => sprintf('Rotating %s every %d days, %s', implode(' / ', array_column($s['rotation'] ?? [], 'label')), (int) ($s['rotate_every_days'] ?? 7), $days),
            'flexible' => sprintf('Flexible %s h a day, %s', $s['daily_hours'] ?? '?', $days),
            'part_time' => sprintf('Part time %s, %s', $range($s['start'] ?? '', $s['end'] ?? ''), $days),
            default => sprintf('Fixed hours %s, %s', $range($s['start'] ?? '', $s['end'] ?? ''), $days),
        };
    }

    private static function minutes(string $time): int
    {
        $parts = array_map('intval', explode(':', $time));

        return ($parts[0] ?? 0) * 60 + ($parts[1] ?? 0);
    }
}
