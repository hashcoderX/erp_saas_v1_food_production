<?php

namespace App\Support;

use Illuminate\Validation\ValidationException;

/**
 * An employee's planned working time.
 *
 * Arrangements:
 *  - fixed_hours     Same hours every working day, e.g. 08:00 to 17:00.
 *  - fixed_shift     Always the same shift, e.g. night 22:00 to 06:00.
 *  - rotating_shift  Moves through shifts on a cycle, e.g. morning, evening, night, changing weekly.
 *  - flexible        A set number of hours a day, worked any time (optionally inside core hours).
 *  - part_time       Fewer hours or days than full time, at set times.
 *
 * Times are "HH:MM". A shift whose end is earlier than its start runs past midnight.
 * The saved schedule always carries start/end times, so attendance can use it without lookups.
 */
class WorkSchedule
{
    public const ARRANGEMENTS = ['fixed_hours', 'fixed_shift', 'rotating_shift', 'flexible', 'part_time'];
    public const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

    /** Validation rules to merge into the employee create / update rules. */
    public static function rules(): array
    {
        $time = 'nullable|date_format:H:i';
        $days = 'in:' . implode(',', self::DAYS);

        return [
            'work_arrangement' => 'nullable|in:' . implode(',', self::ARRANGEMENTS),
            'work_schedule' => 'nullable|array',
            'work_schedule.start' => $time,
            'work_schedule.end' => $time,
            'work_schedule.break_minutes' => 'nullable|integer|min:0|max:240',
            'work_schedule.shift' => 'nullable|array',
            'work_schedule.shift.code' => 'nullable|string|max:30',
            'work_schedule.shift.label' => 'nullable|string|max:60',
            'work_schedule.shift.start' => $time,
            'work_schedule.shift.end' => $time,
            'work_schedule.rotation' => 'nullable|array|max:6',
            'work_schedule.rotation.*.code' => 'nullable|string|max:30',
            'work_schedule.rotation.*.label' => 'nullable|string|max:60',
            'work_schedule.rotation.*.start' => $time,
            'work_schedule.rotation.*.end' => $time,
            'work_schedule.rotate_every_days' => 'nullable|integer|min:1|max:31',
            'work_schedule.rotation_start' => 'nullable|date',
            'work_schedule.working_days' => 'nullable|array',
            'work_schedule.working_days.*' => $days,
            'work_schedule.half_day' => 'nullable|' . $days,
            'work_schedule.half_day_end' => $time,
            'work_schedule.daily_hours' => 'nullable|numeric|min:0.5|max:24',
        ];
    }

    /**
     * Clean the submitted schedule for the chosen arrangement and add weekly_hours.
     * Returns [arrangement, schedule] or [null, null] when nothing was set.
     */
    public static function normalize(?string $arrangement, ?array $input): array
    {
        if (!$arrangement) {
            return [null, null];
        }
        $in = $input ?? [];
        $errors = [];

        $days = array_values(array_intersect(self::DAYS, (array) ($in['working_days'] ?? [])));
        if (!$days) {
            $errors['work_schedule.working_days'] = 'Choose the days this employee works.';
        }
        $break = max(0, (int) ($in['break_minutes'] ?? 0));
        $out = ['working_days' => $days, 'break_minutes' => $break];

        $halfDay = $in['half_day'] ?? null;
        if ($halfDay && in_array($halfDay, $days, true) && !empty($in['half_day_end'])) {
            $out['half_day'] = $halfDay;
            $out['half_day_end'] = $in['half_day_end'];
        }

        $shiftFrom = function ($s): ?array {
            if (!is_array($s) || empty($s['start']) || empty($s['end'])) {
                return null;
            }
            return [
                'code' => (string) ($s['code'] ?? 'custom'),
                'label' => (string) ($s['label'] ?? 'Custom'),
                'start' => $s['start'],
                'end' => $s['end'],
            ];
        };

        $dailyHours = 0.0;
        switch ($arrangement) {
            case 'fixed_hours':
            case 'part_time':
                if (empty($in['start']) || empty($in['end'])) {
                    $errors['work_schedule.start'] = 'Enter the start and finish time.';
                    break;
                }
                $out['start'] = $in['start'];
                $out['end'] = $in['end'];
                $dailyHours = self::hoursBetween($in['start'], $in['end'], $break);
                break;

            case 'fixed_shift':
                $shift = $shiftFrom($in['shift'] ?? null);
                if (!$shift) {
                    $errors['work_schedule.shift'] = 'Choose the shift and its times.';
                    break;
                }
                $out['shift'] = $shift;
                $out['start'] = $shift['start'];
                $out['end'] = $shift['end'];
                $dailyHours = self::hoursBetween($shift['start'], $shift['end'], $break);
                break;

            case 'rotating_shift':
                $rotation = array_values(array_filter(array_map($shiftFrom, (array) ($in['rotation'] ?? []))));
                if (count($rotation) < 2) {
                    $errors['work_schedule.rotation'] = 'Choose at least two shifts to rotate between.';
                    break;
                }
                $out['rotation'] = $rotation;
                $out['rotate_every_days'] = (int) ($in['rotate_every_days'] ?? 7) ?: 7;
                $out['rotation_start'] = $in['rotation_start'] ?? null;
                $dailyHours = array_sum(array_map(fn ($s) => self::hoursBetween($s['start'], $s['end'], $break), $rotation)) / count($rotation);
                break;

            case 'flexible':
                $hours = (float) ($in['daily_hours'] ?? 0);
                if ($hours <= 0) {
                    $errors['work_schedule.daily_hours'] = 'Enter how many hours a day the employee works.';
                    break;
                }
                $out['daily_hours'] = $hours;
                if (!empty($in['start']) && !empty($in['end'])) {
                    $out['start'] = $in['start']; // core hours: must be present between these times
                    $out['end'] = $in['end'];
                }
                $dailyHours = $hours;
                break;
        }

        if ($errors) {
            throw ValidationException::withMessages($errors);
        }

        $weekly = $dailyHours * count($days);
        if (isset($out['half_day'], $out['start'])) {
            $fullDay = $dailyHours;
            $halfDayHours = self::hoursBetween($out['start'], $out['half_day_end'], 0);
            $weekly = $weekly - $fullDay + min($halfDayHours, $fullDay);
        }
        $out['daily_hours'] = round($dailyHours, 2);
        $out['weekly_hours'] = round($weekly, 2);

        return [$arrangement, $out];
    }

    /** Paid hours between two clock times, crossing midnight when end <= start. */
    public static function hoursBetween(string $start, string $end, int $breakMinutes = 0): float
    {
        [$sh, $sm] = array_map('intval', explode(':', $start));
        [$eh, $em] = array_map('intval', explode(':', $end));
        $minutes = ($eh * 60 + $em) - ($sh * 60 + $sm);
        if ($minutes <= 0) {
            $minutes += 24 * 60;
        }

        return max(0, ($minutes - $breakMinutes) / 60);
    }
}
