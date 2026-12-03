<?php

namespace App\Services\Payroll;

use Carbon\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Data for the Sri Lankan statutory payroll returns, built from the payroll the system calculated.
 *
 *  - EPF (Employees' Provident Fund, Central Bank): employee 8% and employer 12% minimum, monthly
 *    "C Form" return, paid by the last working day of the following month.
 *  - ETF (Employees' Trust Fund Board): employer 3%, paid monthly by the last day of the following
 *    month, with a half-yearly member return (January–June and July–December).
 *  - APIT (Advance Personal Income Tax, Inland Revenue): deducted monthly, paid by the 15th of the
 *    following month, with an annual employee schedule for the year of assessment (1 April – 31 March).
 *
 * Each employee line carries checks (missing NIC or member number, rates below the legal minimum,
 * unapproved payslips) so problems are fixed before filing. Rates and dates should be confirmed
 * against the latest notices from the Central Bank, the ETF Board and the Inland Revenue Department.
 */
class StatutoryReturns
{
    public const EPF_EMPLOYEE_MIN = 8.0;
    public const EPF_EMPLOYER_MIN = 12.0;
    public const ETF_EMPLOYER_MIN = 3.0;
    /** Monthly pay above which APIT is normally due (tax-free threshold); a prompt to check, not a tax table. */
    public const APIT_CHECK_THRESHOLD = 150000.0;

    public function employer(?int $companyId = null): array
    {
        $c = DB::table('companies')->when($companyId, fn ($q) => $q->where('id', $companyId))->orderBy('id')->first();

        return [
            'name' => $c->name ?? '',
            'address' => $c->address ?? '',
            'epf_registration_number' => $c->epf_registration_number ?? null,
            'etf_registration_number' => $c->etf_registration_number ?? null,
            'tax_identification_number' => $c->tax_identification_number ?? null,
        ];
    }

    /** EPF C Form and ETF monthly contribution for one month (YYYY-MM). */
    public function epfEtfMonth(string $month): array
    {
        $rows = $this->payrollRows([$month]);
        $lines = [];
        $issues = 0;
        foreach ($rows as $r) {
            $earnings = round((float) $r->earned_basic_salary, 2);
            $eeEpf = round((float) $r->epf_employee_amount, 2);
            $erEpf = round((float) $r->epf_employer_amount, 2);
            $erEtf = round((float) $r->etf_employer_amount, 2);
            $checks = [];
            if (!$this->nic($r)) {
                $checks[] = 'No NIC';
            }
            if (!trim((string) $r->epf_member_number)) {
                $checks[] = 'No EPF member number';
            }
            if ($earnings > 0) {
                if ($eeEpf + 0.01 < $earnings * self::EPF_EMPLOYEE_MIN / 100) {
                    $checks[] = 'Employee EPF below 8%';
                }
                if ($erEpf + 0.01 < $earnings * self::EPF_EMPLOYER_MIN / 100) {
                    $checks[] = 'Employer EPF below 12%';
                }
                if ($erEtf + 0.01 < $earnings * self::ETF_EMPLOYER_MIN / 100) {
                    $checks[] = 'ETF below 3%';
                }
            }
            if ($r->status === 'pending') {
                $checks[] = 'Payslip not approved';
            }
            $issues += count($checks) ? 1 : 0;

            $lines[] = $this->person($r) + [
                'earnings' => $earnings,
                'epf_employee' => $eeEpf,
                'epf_employer' => $erEpf,
                'epf_total' => round($eeEpf + $erEpf, 2),
                'etf_employer' => $erEtf,
                'status' => $r->status,
                'checks' => $checks,
            ];
        }

        $sum = fn (string $k) => round(array_sum(array_column($lines, $k)), 2);
        $next = Carbon::createFromFormat('Y-m', $month)->startOfMonth()->addMonth();

        return [
            'month' => $month,
            'employer' => $this->employer(),
            'lines' => $lines,
            'totals' => [
                'members' => count($lines),
                'earnings' => $sum('earnings'),
                'epf_employee' => $sum('epf_employee'),
                'epf_employer' => $sum('epf_employer'),
                'epf_total' => $sum('epf_total'),
                'etf_employer' => $sum('etf_employer'),
            ],
            'due' => [
                'epf' => $this->lastWorkingDay($next)->toDateString(),
                'etf' => $next->copy()->endOfMonth()->toDateString(),
            ],
            'lines_with_issues' => $issues,
            'notes' => $this->notes($rows),
        ];
    }

    /** ETF half-yearly member return: $half 1 = January–June, 2 = July–December. */
    public function etfHalfYear(int $year, int $half): array
    {
        $startMonth = $half === 1 ? 1 : 7;
        $months = [];
        for ($i = 0; $i < 6; $i++) {
            $months[] = sprintf('%04d-%02d', $year, $startMonth + $i);
        }
        $rows = $this->payrollRows($months);

        $people = [];
        foreach ($rows as $r) {
            $k = (int) $r->employee_id;
            $people[$k] ??= $this->person($r) + ['months' => array_fill_keys($months, 0.0), 'earnings' => 0.0, 'total' => 0.0, 'checks' => []];
            $people[$k]['months'][$r->month_year] += round((float) $r->etf_employer_amount, 2);
            $people[$k]['earnings'] += (float) $r->earned_basic_salary;
            $people[$k]['total'] += (float) $r->etf_employer_amount;
        }
        foreach ($people as &$p) {
            $p['earnings'] = round($p['earnings'], 2);
            $p['total'] = round($p['total'], 2);
            if (!$p['nic']) {
                $p['checks'][] = 'No NIC';
            }
            if ($p['earnings'] > 0 && $p['total'] + 0.01 < $p['earnings'] * self::ETF_EMPLOYER_MIN / 100) {
                $p['checks'][] = 'ETF below 3%';
            }
        }
        unset($p);

        $monthTotals = [];
        foreach ($months as $m) {
            $monthTotals[$m] = round(array_sum(array_map(fn ($p) => $p['months'][$m], $people)), 2);
        }

        return [
            'year' => $year,
            'half' => $half,
            'period_label' => ($half === 1 ? 'January – June ' : 'July – December ') . $year,
            'months' => $months,
            'employer' => $this->employer(),
            'lines' => array_values($people),
            'month_totals' => $monthTotals,
            'total' => round(array_sum($monthTotals), 2),
            'due' => $half === 1 ? sprintf('%04d-07-31', $year) : sprintf('%04d-01-31', $year + 1),
            'notes' => $this->notes($rows),
        ];
    }

    /** APIT monthly schedule (YYYY-MM). */
    public function apitMonth(string $month): array
    {
        $rows = $this->payrollRows([$month]);
        $lines = [];
        foreach ($rows as $r) {
            $gross = round((float) $r->gross_salary, 2);
            $apit = round((float) $r->apit_tax_amount, 2);
            $checks = [];
            if ($apit > 0 && !trim((string) $r->tin)) {
                $checks[] = 'No TIN';
            }
            if ($apit <= 0 && $gross > self::APIT_CHECK_THRESHOLD) {
                $checks[] = 'Pay over ' . number_format(self::APIT_CHECK_THRESHOLD) . ' with no APIT — check the tax setting';
            }
            if (!$this->nic($r)) {
                $checks[] = 'No NIC';
            }
            if ($r->status === 'pending') {
                $checks[] = 'Payslip not approved';
            }
            $lines[] = $this->person($r) + ['gross' => $gross, 'apit' => $apit, 'status' => $r->status, 'checks' => $checks];
        }
        $next = Carbon::createFromFormat('Y-m', $month)->startOfMonth()->addMonth();

        return [
            'month' => $month,
            'employer' => $this->employer(),
            'lines' => $lines,
            'totals' => [
                'employees' => count($lines),
                'taxed' => count(array_filter($lines, fn ($l) => $l['apit'] > 0)),
                'gross' => round(array_sum(array_column($lines, 'gross')), 2),
                'apit' => round(array_sum(array_column($lines, 'apit')), 2),
            ],
            'due' => $next->copy()->day(15)->toDateString(),
            'lines_with_issues' => count(array_filter($lines, fn ($l) => $l['checks'])),
            'notes' => array_merge($this->notes($rows), [
                'APIT is shown as the payroll calculated it from each employee\'s tax setting (fixed amount or rate). Check it against the current Inland Revenue APIT tables.',
            ]),
        ];
    }

    /** APIT annual schedule for the year of assessment starting 1 April $startYear (for T-10 certificates). */
    public function apitYear(int $startYear): array
    {
        $months = [];
        $d = Carbon::create($startYear, 4, 1);
        for ($i = 0; $i < 12; $i++) {
            $months[] = $d->copy()->addMonths($i)->format('Y-m');
        }
        $rows = $this->payrollRows($months);

        $people = [];
        foreach ($rows as $r) {
            $k = (int) $r->employee_id;
            $people[$k] ??= $this->person($r) + ['gross' => 0.0, 'apit' => 0.0, 'months_paid' => 0, 'by_month' => array_fill_keys($months, ['gross' => 0.0, 'apit' => 0.0]), 'checks' => []];
            $people[$k]['gross'] += (float) $r->gross_salary;
            $people[$k]['apit'] += (float) $r->apit_tax_amount;
            $people[$k]['months_paid']++;
            $people[$k]['by_month'][$r->month_year]['gross'] += round((float) $r->gross_salary, 2);
            $people[$k]['by_month'][$r->month_year]['apit'] += round((float) $r->apit_tax_amount, 2);
        }
        foreach ($people as &$p) {
            $p['gross'] = round($p['gross'], 2);
            $p['apit'] = round($p['apit'], 2);
            if ($p['apit'] > 0 && !$p['tin']) {
                $p['checks'][] = 'No TIN';
            }
        }
        unset($p);

        return [
            'year_of_assessment' => sprintf('%d/%02d', $startYear, ($startYear + 1) % 100),
            'from' => $months[0],
            'to' => end($months),
            'months' => $months,
            'employer' => $this->employer(),
            'lines' => array_values($people),
            'totals' => [
                'gross' => round(array_sum(array_column($people, 'gross')), 2),
                'apit' => round(array_sum(array_column($people, 'apit')), 2),
            ],
            'notes' => $this->notes($rows),
        ];
    }

    // ------------------------------------------------------------------

    private function payrollRows(array $months)
    {
        return DB::table('payrolls as p')
            ->join('employees as e', 'e.id', '=', 'p.employee_id')
            ->whereIn('p.month_year', $months)
            ->orderBy('e.employee_code')
            ->get([
                'p.employee_id', 'p.month_year', 'p.status', 'p.earned_basic_salary', 'p.gross_salary',
                'p.epf_employee_amount', 'p.epf_employer_amount', 'p.etf_employer_amount', 'p.apit_tax_amount',
                'e.employee_code', 'e.first_name', 'e.last_name', 'e.employee_nic', 'e.nic_passport', 'e.tin', 'e.epf_member_number',
            ]);
    }

    private function nic(object $r): ?string
    {
        $v = trim((string) ($r->employee_nic ?: $r->nic_passport));

        return $v !== '' ? $v : null;
    }

    private function person(object $r): array
    {
        return [
            'employee_id' => (int) $r->employee_id,
            'code' => $r->employee_code,
            'name' => trim($r->first_name . ' ' . $r->last_name),
            'nic' => $this->nic($r),
            'epf_member_number' => $r->epf_member_number ?: null,
            'tin' => $r->tin ?: null,
        ];
    }

    private function notes($rows): array
    {
        $notes = [];
        $pending = $rows->where('status', 'pending')->count();
        if ($pending) {
            $notes[] = "{$pending} payslip(s) are not approved yet. Approve payroll before filing, so the return matches what is paid.";
        }
        $notes[] = 'Contributions are on earnings as the payroll calculated them (earned basic pay). EPF and ETF are due on total earnings, including allowances that count as earnings (overtime does not); if you pay such allowances, check the amounts.';

        return $notes;
    }

    /** Last working day (Monday–Friday) of the month that $monthStart is in. Public holidays are not known. */
    private function lastWorkingDay(Carbon $monthStart): Carbon
    {
        $d = $monthStart->copy()->endOfMonth()->startOfDay();
        while ($d->isWeekend()) {
            $d->subDay();
        }

        return $d;
    }
}
