<?php

namespace App\Http\Controllers\Api\HR;

use App\Http\Controllers\Controller;
use App\Models\Payroll;
use App\Models\PayrollSetting;
use App\Models\Employee;
use App\Models\Attendance;
use App\Models\Company;
use App\Models\EmployeeAllowanceDeduction;
use App\Services\Payroll\PayslipPdf;
use App\Services\Payroll\WorkedTimeSummary;
use Illuminate\Http\Request;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Schema;
use Carbon\Carbon;
use Barryvdh\DomPDF\Facade\Pdf;
use Symfony\Component\HttpFoundation\Response;

class PayrollController extends Controller
{
    private const STANDARD_DAILY_WORK_HOURS = 8;
    private ?array $payrollColumns = null;

    /**
     * Display a listing of the resource.
     */
    public function index(Request $request): JsonResponse
    {
        $tenantId = $request->input('tenant_id');
        $branchId = $request->input('branch_id');
        $monthYear = $request->input('month_year');

        $query = Payroll::with(['employee.department', 'employee.designation']);

        if ($tenantId) {
            $query->where('tenant_id', $tenantId);
        }

        if ($branchId) {
            $query->where('branch_id', $branchId);
        }

        // W-10: staff tied to one branch see only that branch's payroll. Admins, managers, accounts
        // and directors see every branch; the branch filter above is optional for them.
        $user = $request->user();
        $userBranch = (int) ($user?->branch_id ?: $user?->employee?->branch_id ?: 0);
        if ($userBranch > 0 && !\App\Support\UserAccess::isManager($user)) {
            $query->where('branch_id', $userBranch);
        }

        if ($monthYear) {
            $query->where('month_year', $monthYear);
        }

        // The payroll page loads a whole month at once and pages it on screen.
        $query->orderByDesc('month_year')->orderBy('employee_id');
        $perPage = min(max((int) $request->input('per_page', 15), 1), 1000);
        $payrolls = $query->paginate($perPage);
        $payrolls->getCollection()->transform(function (Payroll $payroll) {
            return $this->appendBreakdown($payroll);
        });

        return response()->json($payrolls);
    }

    /**
     * Generate payroll for a specific month
     */
    public function generate(Request $request): JsonResponse
    {
        $request->validate([
            'branch_id' => 'nullable|exists:companies,id',
            'month_year' => 'required|date_format:Y-m',
            'payroll_settings' => 'nullable|array',
            'persist_payroll_settings' => 'nullable|boolean',
            'payroll_settings.salary_mode' => 'nullable|in:monthly,daily',
            'payroll_settings.daily_rate' => 'nullable|numeric|min:0',
            'payroll_settings.standard_working_days' => 'nullable|integer|min:1|max:31',
            'payroll_settings.prorate_by_attendance' => 'nullable|boolean',
            'payroll_settings.sunday_payment_enabled' => 'nullable|boolean',
            'payroll_settings.sunday_payment_rate' => 'nullable|numeric|min:0',
            'payroll_settings.poya_payment_enabled' => 'nullable|boolean',
            'payroll_settings.poya_payment_rate' => 'nullable|numeric|min:0',
            'payroll_settings.late_grace_minutes' => 'nullable|integer|min:0|max:120',
        ]);

        $user = $request->user();
        $companyIds = Company::pluck('id')->map(fn ($id) => (int) $id)->values();
        $branchId = $this->firstValidCompanyId($companyIds, [
            $request->branch_id,
            $user?->branch_id,
            $user?->employee?->branch_id,
            $companyIds->first(),
        ]);
        $tenantId = $this->firstValidCompanyId($companyIds, [
            $user?->employee?->tenant_id,
            $branchId,
            $companyIds->first(),
        ]);
        $monthYear = $request->month_year;

        if (!$tenantId || !$branchId) {
            return response()->json([
                'message' => 'Unable to resolve valid tenant/branch for payroll generation.',
                'errors' => [
                    'branch_id' => ['Please select a valid branch/company.'],
                ],
            ], 422);
        }

        $payrollSettings = $this->resolvePayrollSettings(
            $tenantId,
            $branchId,
            $request->input('payroll_settings'),
            $request->boolean('persist_payroll_settings', true)
        );

        // Get all active employees for the branch
        $employees = Employee::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('status', 'active')
            ->get();

        $generatedPayrolls = [];

        foreach ($employees as $employee) {
            // Check if payroll already exists
            $existingPayroll = Payroll::where('employee_id', $employee->id)
                ->where('month_year', $monthYear)
                ->first();

            if ($existingPayroll) {
                continue; // Skip if already generated
            }

            $calculation = $this->calculatePayrollForEmployee($employee, $monthYear, $payrollSettings);

            $payroll = Payroll::create($this->filterPayrollPayload([
                'tenant_id' => $tenantId,
                'branch_id' => $branchId,
                'employee_id' => $employee->id,
                'month_year' => $monthYear,
                'basic_salary' => $calculation['basic_salary'],
                'earned_basic_salary' => $calculation['earned_basic_salary'],
                'allowances' => $calculation['allowances'],
                'deductions' => $calculation['deductions'],
                'commission_amount' => $calculation['commission_amount'],
                'attendance_deduction_amount' => $calculation['attendance_deduction_amount'],
                'late_hours' => $calculation['late_hours'],
                'late_deduction_amount' => $calculation['late_deduction_amount'],
                'epf_employee_amount' => $calculation['epf_employee_amount'],
                'epf_employer_amount' => $calculation['epf_employer_amount'],
                'etf_employee_amount' => $calculation['etf_employee_amount'],
                'etf_employer_amount' => $calculation['etf_employer_amount'],
                'gross_salary' => $calculation['gross_salary'],
                'apit_tax_amount' => $calculation['apit_tax_amount'],
                'net_salary' => $calculation['net_salary'],
                'working_days' => $calculation['working_days'],
                'present_days' => $calculation['present_days'],
                'absent_days' => $calculation['absent_days'],
                'overtime_hours' => $calculation['overtime_hours'],
                'overtime_amount' => $calculation['overtime_amount'],
                'calculation_details' => $calculation['calculation_details'],
                'status' => 'pending',
                'created_by' => $request->user()?->id,
            ]));

            $generatedPayrolls[] = $this->appendBreakdown($payroll->load(['employee.department', 'employee.designation']));
        }

        return response()->json([
            'message' => 'Payroll generated successfully',
            'payrolls' => $generatedPayrolls,
        ]);
    }

    /**
     * Recalculate payroll for an existing month.
     */
    public function recalculate(Request $request): JsonResponse
    {
        $request->validate([
            'branch_id' => 'nullable|exists:companies,id',
            'month_year' => 'required|date_format:Y-m',
            'force_paid' => 'nullable|boolean',
            'payroll_settings' => 'nullable|array',
            'persist_payroll_settings' => 'nullable|boolean',
            'payroll_settings.salary_mode' => 'nullable|in:monthly,daily',
            'payroll_settings.daily_rate' => 'nullable|numeric|min:0',
            'payroll_settings.standard_working_days' => 'nullable|integer|min:1|max:31',
            'payroll_settings.prorate_by_attendance' => 'nullable|boolean',
            'payroll_settings.sunday_payment_enabled' => 'nullable|boolean',
            'payroll_settings.sunday_payment_rate' => 'nullable|numeric|min:0',
            'payroll_settings.poya_payment_enabled' => 'nullable|boolean',
            'payroll_settings.poya_payment_rate' => 'nullable|numeric|min:0',
            'payroll_settings.late_grace_minutes' => 'nullable|integer|min:0|max:120',
        ]);

        $user = $request->user();
        $companyIds = Company::pluck('id')->map(fn ($id) => (int) $id)->values();
        $branchId = $this->firstValidCompanyId($companyIds, [
            $request->branch_id,
            $user?->branch_id,
            $user?->employee?->branch_id,
            $companyIds->first(),
        ]);
        $tenantId = $this->firstValidCompanyId($companyIds, [
            $user?->employee?->tenant_id,
            $branchId,
            $companyIds->first(),
        ]);

        if (!$tenantId || !$branchId) {
            return response()->json([
                'message' => 'Unable to resolve valid tenant/branch for payroll recalculation.',
                'errors' => [
                    'branch_id' => ['Please select a valid branch/company.'],
                ],
            ], 422);
        }

        $payrollSettings = $this->resolvePayrollSettings(
            $tenantId,
            $branchId,
            $request->input('payroll_settings'),
            $request->boolean('persist_payroll_settings', true)
        );

        $monthYear = $request->month_year;

        $employees = Employee::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('status', 'active')
            ->get();

        $created = 0;
        $updated = 0;
        $skippedPaid = 0;

        foreach ($employees as $employee) {
            $calculation = $this->calculatePayrollForEmployee($employee, $monthYear, $payrollSettings);

            $payload = $this->filterPayrollPayload([
                'tenant_id' => $tenantId,
                'branch_id' => $branchId,
                'employee_id' => $employee->id,
                'month_year' => $monthYear,
                'basic_salary' => $calculation['basic_salary'],
                'earned_basic_salary' => $calculation['earned_basic_salary'],
                'allowances' => $calculation['allowances'],
                'deductions' => $calculation['deductions'],
                'commission_amount' => $calculation['commission_amount'],
                'attendance_deduction_amount' => $calculation['attendance_deduction_amount'],
                'late_hours' => $calculation['late_hours'],
                'late_deduction_amount' => $calculation['late_deduction_amount'],
                'epf_employee_amount' => $calculation['epf_employee_amount'],
                'epf_employer_amount' => $calculation['epf_employer_amount'],
                'etf_employee_amount' => $calculation['etf_employee_amount'],
                'etf_employer_amount' => $calculation['etf_employer_amount'],
                'gross_salary' => $calculation['gross_salary'],
                'apit_tax_amount' => $calculation['apit_tax_amount'],
                'net_salary' => $calculation['net_salary'],
                'working_days' => $calculation['working_days'],
                'present_days' => $calculation['present_days'],
                'absent_days' => $calculation['absent_days'],
                'overtime_hours' => $calculation['overtime_hours'],
                'overtime_amount' => $calculation['overtime_amount'],
                'calculation_details' => $calculation['calculation_details'],
            ]);

            $existing = Payroll::where('employee_id', $employee->id)
                ->where('month_year', $monthYear)
                ->first();

            if (!$existing) {
                Payroll::create(array_merge($payload, $this->filterPayrollPayload(['status' => 'pending', 'created_by' => $request->user()?->id])));
                $created++;
                continue;
            }

            // A paid payslip is final; it is never recalculated (W-07).
            if ($existing->status === 'paid') {
                $skippedPaid++;
                continue;
            }

            // An approved payslip whose pay changes must be approved again.
            if ($existing->status === 'processed' && abs((float) $existing->net_salary - (float) ($payload['net_salary'] ?? 0)) > 0.004) {
                $payload['status'] = 'pending';
                $payload['approved_by'] = null;
                $payload['approved_at'] = null;
            }

            $existing->update($payload);
            $updated++;
        }

        return response()->json([
            'message' => 'Payroll recalculation completed successfully.',
            'summary' => [
                'month_year' => $monthYear,
                'branch_id' => $branchId,
                'created' => $created,
                'updated' => $updated,
                'skipped_paid' => $skippedPaid,
            ],
        ]);
    }

    /**
     * Store a newly created resource in storage.
     */
    public function store(Request $request): JsonResponse
    {
        // Typed-in payslips skip the calculation, so only an administrator may add one (W-07).
        if (!\App\Support\UserAccess::isAdmin($request->user())) {
            return response()->json(['message' => 'Payslips are made with Make payroll, which calculates pay from attendance. Only an administrator can add one by hand.'], 403);
        }

        $validated = $request->validate([
            'employee_id' => 'required|exists:employees,id',
            'month_year' => 'required|date_format:Y-m',
            'basic_salary' => 'required|numeric|min:0',
            'earned_basic_salary' => 'nullable|numeric|min:0',
            'allowances' => 'numeric|min:0',
            'deductions' => 'numeric|min:0',
            'commission_amount' => 'nullable|numeric|min:0',
            'attendance_deduction_amount' => 'nullable|numeric|min:0',
            'late_hours' => 'nullable|numeric|min:0',
            'late_deduction_amount' => 'nullable|numeric|min:0',
            'epf_employee_amount' => 'nullable|numeric|min:0',
            'epf_employer_amount' => 'nullable|numeric|min:0',
            'etf_employee_amount' => 'nullable|numeric|min:0',
            'etf_employer_amount' => 'nullable|numeric|min:0',
            'gross_salary' => 'nullable|numeric|min:0',
            'apit_tax_amount' => 'nullable|numeric|min:0',
            'net_salary' => 'required|numeric|min:0',
            'working_days' => 'required|integer|min:0',
            'present_days' => 'required|integer|min:0',
            'absent_days' => 'required|integer|min:0',
            'overtime_hours' => 'numeric|min:0',
            'overtime_amount' => 'numeric|min:0',
            'status' => 'in:pending,processed,paid',
        ]);

        // Get tenant_id and branch_id from authenticated user context
        $user = $request->user();
        $companyIds = Company::pluck('id')->map(fn ($id) => (int) $id)->values();
        $validated['branch_id'] = $this->firstValidCompanyId($companyIds, [
            $user?->branch_id,
            $user?->employee?->branch_id,
            $companyIds->first(),
        ]);
        $validated['tenant_id'] = $this->firstValidCompanyId($companyIds, [
            $user?->employee?->tenant_id,
            $validated['branch_id'],
            $companyIds->first(),
        ]);

        if (!$validated['tenant_id'] || !$validated['branch_id']) {
            return response()->json([
                'message' => 'Unable to resolve valid tenant/branch for payroll record.',
                'errors' => [
                    'branch_id' => ['Please configure a valid branch/company for this user.'],
                ],
            ], 422);
        }

        $payroll = Payroll::create($this->filterPayrollPayload($validated));

        return response()->json($this->appendBreakdown($payroll->load(['employee.department', 'employee.designation'])), 201);
    }

    /**
     * Display the specified resource.
     */
    public function show(Payroll $payroll): JsonResponse
    {
        return response()->json($this->appendBreakdown($payroll->load(['employee.department', 'employee.designation'])));
    }

    /**
     * Update the specified resource in storage.
     */
    public function update(Request $request, Payroll $payroll): JsonResponse
    {
        // W-07: amounts are never typed in. They come from the payroll calculation (Make payroll /
        // Recalculate), so only the status can be changed here, and in this order:
        // pending → processed (approved) → paid. A paid payslip is final.
        if ($request->hasAny(['allowances', 'deductions', 'net_salary', 'basic_salary', 'gross_salary'])) {
            return response()->json([
                'message' => 'Pay amounts can\'t be edited directly. Change the employee\'s pay details or attendance, then use Recalculate.',
            ], 422);
        }

        $validated = $request->validate([
            'status' => 'required|in:pending,processed,paid',
            'processed_at' => 'nullable|date',
        ]);
        $user = $request->user();
        $isAdmin = \App\Support\UserAccess::isAdmin($user);
        $from = (string) $payroll->status;
        $to = (string) $validated['status'];
        $name = trim(($payroll->employee?->first_name ?? '') . ' ' . ($payroll->employee?->last_name ?? '')) ?: 'this employee';

        if ($from === 'paid') {
            return response()->json(['message' => "The payslip for {$name} ({$payroll->month_year}) is already paid and can't be changed."], 422);
        }
        $allowed = ['pending' => ['processed'], 'processed' => ['paid', 'pending']];
        if ($from !== $to && !in_array($to, $allowed[$from] ?? [], true)) {
            return response()->json(['message' => 'A payslip must be approved before it is paid.'], 422);
        }

        // Maker-checker: the person who made the payroll doesn't approve or pay it.
        if (in_array($to, ['processed', 'paid'], true) && $from !== $to && !$isAdmin
            && $payroll->created_by && (int) $payroll->created_by === (int) $user?->id) {
            return response()->json(['message' => "You made {$name}'s payroll, so someone else must approve and pay it."], 403);
        }
        if ($to === 'paid' && $from !== 'paid' && !$isAdmin && $payroll->approved_by && (int) $payroll->approved_by === (int) $user?->id
            && !\App\Support\UserAccess::isManager($user)) {
            return response()->json(['message' => 'The person who approved this payslip can\'t also mark it paid.'], 403);
        }

        $before = $payroll->only(['status', 'approved_by', 'approved_at', 'paid_by', 'paid_at', 'net_salary']);

        // Record who approved or paid, for the payslip.
        if ($to === 'processed' && $from !== 'processed') {
            $validated['approved_by'] = $user?->id;
            $validated['approved_at'] = now();
        }
        if ($to === 'pending' && $from === 'processed') {
            $validated['approved_by'] = null;
            $validated['approved_at'] = null;
        }
        if ($to === 'paid' && $from !== 'paid') {
            $validated['paid_by'] = $user?->id;
            $validated['paid_at'] = now();
        }

        $payroll->update($this->filterPayrollPayload($validated));
        \App\Support\Audit::record("payroll_{$to}", $payroll, "Payroll {$payroll->month_year} for {$name}: {$from} → {$to}", $before, $payroll->only(array_keys($before)));

        return response()->json($this->appendBreakdown($payroll->load(['employee.department', 'employee.designation'])));
    }

    /**
     * Remove the specified resource from storage.
     */
    public function destroy(Request $request, Payroll $payroll): JsonResponse
    {
        if ($payroll->status !== 'pending') {
            return response()->json(['message' => 'Only payslips that are not yet approved can be deleted.'], 422);
        }
        \App\Support\Audit::record('payroll_deleted', $payroll, "Deleted pending payroll {$payroll->month_year}", $payroll->toArray());
        $payroll->delete();

        return response()->json(['message' => 'Payroll record deleted successfully']);
    }

    /**
     * Generate PDF payslip
     */
    /**
     * Many payslips in one PDF for printing, one per page, sorted by employee number.
     */
    public function bulkPayslips(Request $request): Response
    {
        $validated = $request->validate([
            'ids' => 'required|array|min:1|max:500',
            'ids.*' => 'integer|exists:payrolls,id',
            'size' => 'nullable|in:' . implode(',', PayslipPdf::SIZES),
        ], [
            'ids.required' => 'Choose at least one payslip to print.',
            'ids.max' => 'Print up to 500 payslips at a time.',
        ]);

        $payrolls = Payroll::with(['employee.department', 'employee.designation'])
            ->whereIn('id', $validated['ids'])
            ->get()
            ->sortBy(fn (Payroll $p) => [(string) $p->month_year, (string) ($p->employee->employee_code ?? '')])
            ->map(fn (Payroll $p) => $this->appendBreakdown($p))
            ->values();

        $size = (string) ($validated['size'] ?? 'a4');
        $months = $payrolls->pluck('month_year')->unique();
        $label = $months->count() === 1 ? str_replace('/', '-', (string) $months->first()) : 'multiple-months';

        return PayslipPdf::makeMany($payrolls, $request->user(), $size)
            ->stream("payslips_{$label}_{$payrolls->count()}_{$size}.pdf");
    }

    public function payslip(Request $request, Payroll $payroll): Response
    {
        $request->validate(['size' => 'nullable|in:' . implode(',', PayslipPdf::SIZES)]);
        $payroll = $this->appendBreakdown($payroll->load(['employee.department', 'employee.designation']));
        $code = $payroll->employee->employee_code ?? 'EMP';
        $safeMonth = str_replace('/', '-', (string) $payroll->month_year);
        $size = (string) $request->input('size', 'a4');

        return PayslipPdf::make($payroll, $request->user(), $size)->download("payslip_{$code}_{$safeMonth}_{$size}.pdf");
    }

    private function calculatePayrollForEmployee($employee, string $monthYear, array $settings): array
    {
        $monthStart = Carbon::createFromFormat('Y-m', $monthYear)->startOfMonth();
        $monthEnd = (clone $monthStart)->endOfMonth();

        $attendance = Attendance::where('employee_id', $employee->id)
            ->whereBetween('date', [$monthStart->toDateString(), $monthEnd->toDateString()])
            ->get();

        // Days, overtime and late time measured against the employee's own working time.
        $time = WorkedTimeSummary::for($employee, $monthStart, $monthEnd, $attendance, $settings);

        $prorate = (bool) ($settings['prorate_by_attendance'] ?? true);
        $isDailyWage = ($employee->employee_type ?? '') === 'daily_wage';
        $scheduledInMonth = max(1, (int) $time['scheduled_days_in_month']);
        $scheduledEmployed = (int) $time['scheduled_days_employed'];
        $present = (float) $time['present_equivalent'];
        $workingDays = $scheduledEmployed;
        $salaryInput = round((float) ($employee->basic_salary ?? 0), 2);

        if ($isDailyWage) {
            // Daily wage staff: the salary entered is a day rate, paid for each day worked.
            $dailyRate = $salaryInput;
            $basicSalary = round($dailyRate * $scheduledEmployed, 2);
            $earnedBasicSalary = round($dailyRate * ($present + (float) $time['extra_days_unpaid']), 2);
            $absentDays = max(0, $scheduledEmployed - $present);
        } else {
            // Monthly salary: a day is worth salary / scheduled days in the full month.
            $dailyRate = $salaryInput / $scheduledInMonth;
            $basicSalary = $salaryInput;
            $earnedBasicSalary = $prorate
                ? round(min($basicSalary, $dailyRate * $present), 2)
                : round($basicSalary * min(1, $scheduledEmployed / $scheduledInMonth), 2);
            $absentDays = $prorate ? max(0, $scheduledEmployed - $present) : 0;
        }
        $attendanceDeductionAmount = round(max(0, $basicSalary - $earnedBasicSalary), 2);

        $commissionPct = (float) ($employee->commission ?? 0);
        $commissionAmount = round($earnedBasicSalary * ($commissionPct / 100), 2);

        $overtimeHours = (float) $time['overtime_hours'];
        $overtimeRate = (float) ($employee->overtime_payment_per_hour ?? 0);
        $overtimeAmount = round($overtimeHours * $overtimeRate, 2);

        // Sunday / Poya pay: only for days that are not already one of the employee's working days.
        $sundayDaysWorked = (float) $time['sunday_days_worked'];
        $sundayPaymentEnabled = (bool) ($settings['sunday_payment_enabled'] ?? false);
        $sundayPaymentAmount = $sundayPaymentEnabled ? round($sundayDaysWorked * (float) ($settings['sunday_payment_rate'] ?? 0), 2) : 0.0;

        $poyaDaysWorked = (float) $time['poya_days_worked'];
        $poyaPaymentEnabled = (bool) ($settings['poya_payment_enabled'] ?? false);
        $poyaPaymentAmount = $poyaPaymentEnabled ? round($poyaDaysWorked * (float) ($settings['poya_payment_rate'] ?? 0), 2) : 0.0;

        $lateHours = (float) $time['late_hours'];
        $presentDays = $present;

        $lateDeductionRate = (float) ($employee->deduction_late_hour ?? 0);
        $lateDeductionAmount = round($lateHours * $lateDeductionRate, 2);

        $epfEmployeeAmount = round($earnedBasicSalary * ((float) ($employee->epf_employee_contribution ?? 0) / 100), 2);
        $epfEmployerAmount = round($earnedBasicSalary * ((float) ($employee->epf_employer_contribution ?? 0) / 100), 2);
        $etfEmployeeAmount = round($earnedBasicSalary * ((float) ($employee->etf_employee_contribution ?? 0) / 100), 2);
        $etfEmployerAmount = round($earnedBasicSalary * ((float) ($employee->etf_employer_contribution ?? 0) / 100), 2);

        $taxApplicable = (bool) ($employee->tax_applicable ?? false);
        $apitTaxAmount = 0.0;
        if ($taxApplicable) {
            $apitFixed = (float) ($employee->apit_tax_amount ?? 0);
            $apitRate = (float) ($employee->apit_tax_rate ?? 0);
            $apitTaxAmount = $apitFixed > 0
                ? $apitFixed
                : round(($earnedBasicSalary + $commissionAmount + $overtimeAmount) * ($apitRate / 100), 2);
        }

            $adjustments = $this->calculateEmployeeAdjustments((int) $employee->id, $earnedBasicSalary);
            $customAllowancesTotal = $adjustments['allowances_total'];
            $customDeductionsTotal = $adjustments['deductions_total'];
            $customAllowanceItems = $adjustments['allowance_items'];
            $customDeductionItems = $adjustments['deduction_items'];

            $allowances = round($commissionAmount + $overtimeAmount + $sundayPaymentAmount + $poyaPaymentAmount + $customAllowancesTotal, 2);
            $deductions = round($attendanceDeductionAmount + $lateDeductionAmount + $epfEmployeeAmount + $etfEmployeeAmount + $apitTaxAmount + $customDeductionsTotal, 2);
        $grossSalary = round($earnedBasicSalary + $allowances, 2);
        // Gross already starts from the salary earned (days not worked are taken off there), so the
        // attendance amount must not be deducted again. "deductions" still lists it for the payslip record.
        $netSalary = round(max(0, $grossSalary - ($deductions - $attendanceDeductionAmount)), 2);

        return [
            'basic_salary' => $basicSalary,
            'earned_basic_salary' => $earnedBasicSalary,
            'allowances' => $allowances,
            'deductions' => $deductions,
            'commission_amount' => $commissionAmount,
            'attendance_deduction_amount' => $attendanceDeductionAmount,
            'late_hours' => $lateHours,
            'late_deduction_amount' => $lateDeductionAmount,
            'epf_employee_amount' => $epfEmployeeAmount,
            'epf_employer_amount' => $epfEmployerAmount,
            'etf_employee_amount' => $etfEmployeeAmount,
            'etf_employer_amount' => $etfEmployerAmount,
            'gross_salary' => $grossSalary,
            'apit_tax_amount' => $apitTaxAmount,
            'net_salary' => $netSalary,
            'working_days' => (int) $workingDays,
            'present_days' => (int) floor($presentDays),
            'absent_days' => (int) ceil($absentDays),
            'overtime_hours' => $overtimeHours,
            'overtime_amount' => $overtimeAmount,
            'sunday_days_worked' => $sundayDaysWorked,
            'sunday_payment_amount' => $sundayPaymentAmount,
            'poya_days_worked' => $poyaDaysWorked,
            'poya_payment_amount' => $poyaPaymentAmount,
            'custom_allowances_total' => $customAllowancesTotal,
            'custom_deductions_total' => $customDeductionsTotal,
            'custom_allowance_items' => $customAllowanceItems,
            'custom_deduction_items' => $customDeductionItems,
            'calculation_details' => [
                'pay_type' => $isDailyWage ? 'daily_wage' : 'monthly',
                'basis' => $time['basis'],
                'has_working_time' => $time['has_schedule'],
                'scheduled_days' => $scheduledEmployed,
                'scheduled_days_in_month' => $scheduledInMonth,
                'days_worked' => $present,
                'extra_days_worked' => (float) $time['extra_days_worked'],
                'day_rate' => round($dailyRate, 2),
                'sunday_days_paid' => $sundayPaymentEnabled ? $sundayDaysWorked : 0,
                'sunday_payment_amount' => $sundayPaymentAmount,
                'poya_days_paid' => $poyaPaymentEnabled ? $poyaDaysWorked : 0,
                'poya_payment_amount' => $poyaPaymentAmount,
                'late_grace_minutes' => $time['late_grace_minutes'],
            ],
        ];
    }

    private function calculateEmployeeAdjustments(int $employeeId, float $earnedBasicSalary): array
    {
        $rows = EmployeeAllowanceDeduction::query()
            ->where('employee_id', $employeeId)
            ->where('is_active', true)
            ->get();

        $allowanceItems = [];
        $deductionItems = [];
        $allowancesTotal = 0.0;
        $deductionsTotal = 0.0;

        foreach ($rows as $row) {
            $rawAmount = (float) ($row->amount ?? 0);
            $isPercentage = ($row->amount_type ?? 'fixed') === 'percentage';
            $calculatedAmount = $isPercentage
                ? round($earnedBasicSalary * ($rawAmount / 100), 2)
                : round($rawAmount, 2);

            $item = [
                'id' => (int) $row->id,
                'name' => (string) ($row->name ?? ''),
                'amount' => $calculatedAmount,
                'amount_type' => (string) ($row->amount_type ?? 'fixed'),
                'raw_amount' => $rawAmount,
            ];

            if (($row->type ?? '') === 'allowance') {
                $allowancesTotal += $calculatedAmount;
                $allowanceItems[] = $item;
            }

            if (($row->type ?? '') === 'deduction') {
                $deductionsTotal += $calculatedAmount;
                $deductionItems[] = $item;
            }
        }

        return [
            'allowances_total' => round($allowancesTotal, 2),
            'deductions_total' => round($deductionsTotal, 2),
            'allowance_items' => $allowanceItems,
            'deduction_items' => $deductionItems,
        ];
    }

    private function countWeekdaysInMonth(Carbon $start, Carbon $end): int
    {
        $count = 0;
        $cursor = $start->copy();

        while ($cursor->lte($end)) {
            if ($cursor->isWeekday()) {
                $count++;
            }
            $cursor->addDay();
        }

        return $count;
    }

    private function defaultPayrollSettings(): array
    {
        return [
            'salary_mode' => 'monthly',
            'daily_rate' => null,
            'standard_working_days' => 30,
            'prorate_by_attendance' => true,
            'sunday_payment_enabled' => false,
            'sunday_payment_rate' => null,
            'poya_payment_enabled' => false,
            'poya_payment_rate' => null,
            'late_grace_minutes' => 0,
        ];
    }

    private function normalizePayrollSettings(array $settings): array
    {
        $defaults = $this->defaultPayrollSettings();
        $merged = array_merge($defaults, $settings);

        $salaryMode = (string) ($merged['salary_mode'] ?? 'monthly');
        if (!in_array($salaryMode, ['monthly', 'daily'], true)) {
            $salaryMode = 'monthly';
        }

        $dailyRate = is_numeric($merged['daily_rate'] ?? null) ? round((float) $merged['daily_rate'], 2) : null;
        $standardWorkingDays = (int) ($merged['standard_working_days'] ?? 30);
        if ($standardWorkingDays <= 0 || $standardWorkingDays > 31) {
            $standardWorkingDays = 30;
        }

        $sundayEnabled = (bool) ($merged['sunday_payment_enabled'] ?? false);
        $sundayRate = is_numeric($merged['sunday_payment_rate'] ?? null) ? round((float) $merged['sunday_payment_rate'], 2) : null;
        if (!$sundayEnabled || ($sundayRate !== null && $sundayRate <= 0)) {
            $sundayRate = null;
            if ($sundayEnabled && ($merged['sunday_payment_rate'] ?? null) !== null && (float) $merged['sunday_payment_rate'] <= 0) {
                $sundayEnabled = false;
            }
        }

        $poyaEnabled = (bool) ($merged['poya_payment_enabled'] ?? false);
        $poyaRate = is_numeric($merged['poya_payment_rate'] ?? null) ? round((float) $merged['poya_payment_rate'], 2) : null;
        if (!$poyaEnabled || ($poyaRate !== null && $poyaRate <= 0)) {
            $poyaRate = null;
            if ($poyaEnabled && ($merged['poya_payment_rate'] ?? null) !== null && (float) $merged['poya_payment_rate'] <= 0) {
                $poyaEnabled = false;
            }
        }

        // The branch-wide daily rate is no longer used: daily wage is set on each employee (employment type).
        $salaryMode = 'monthly';
        $dailyRate = null;

        return [
            'salary_mode' => $salaryMode,
            'daily_rate' => $dailyRate,
            'standard_working_days' => $standardWorkingDays,
            'prorate_by_attendance' => (bool) ($merged['prorate_by_attendance'] ?? true),
            'sunday_payment_enabled' => $sundayEnabled,
            'sunday_payment_rate' => $sundayRate,
            'poya_payment_enabled' => $poyaEnabled,
            'poya_payment_rate' => $poyaRate,
            'late_grace_minutes' => max(0, min(120, (int) ($merged['late_grace_minutes'] ?? 0))),
        ];
    }

    private function resolvePayrollSettings(int $tenantId, int $branchId, ?array $inputSettings = null, bool $persistInputSettings = true): array
    {
        if (!Schema::hasTable('payroll_settings')) {
            return $this->normalizePayrollSettings(is_array($inputSettings) ? $inputSettings : $this->defaultPayrollSettings());
        }

        $stored = PayrollSetting::query()
            ->where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->first();

        $base = $stored ? $stored->only(array_keys($this->defaultPayrollSettings())) : $this->defaultPayrollSettings();
        $resolved = $this->normalizePayrollSettings($base);

        if (is_array($inputSettings) && !empty($inputSettings)) {
            $resolved = $this->normalizePayrollSettings(array_merge($resolved, $inputSettings));

            if ($persistInputSettings) {
                PayrollSetting::updateOrCreate(
                    ['tenant_id' => $tenantId, 'branch_id' => $branchId],
                    [
                        'salary_mode' => $resolved['salary_mode'],
                        'daily_rate' => $resolved['daily_rate'],
                        'standard_working_days' => $resolved['standard_working_days'],
                        'prorate_by_attendance' => $resolved['prorate_by_attendance'],
                        'sunday_payment_enabled' => $resolved['sunday_payment_enabled'],
                        'sunday_payment_rate' => $resolved['sunday_payment_rate'],
                        'poya_payment_enabled' => $resolved['poya_payment_enabled'],
                        'poya_payment_rate' => $resolved['poya_payment_rate'],
                        'late_grace_minutes' => $resolved['late_grace_minutes'],
                    ]
                );
            }
        }

        return $resolved;
    }

    private function appendBreakdown(Payroll $payroll): Payroll
    {
        $earnedBasicSalary = (float) ($payroll->earned_basic_salary ?? $payroll->basic_salary);
        $adjustments = $this->calculateEmployeeAdjustments((int) $payroll->employee_id, $earnedBasicSalary);

        $payroll->setAttribute('salary_breakdown', [
            'basic_salary' => (float) $payroll->basic_salary,
            'earned_basic_salary' => $earnedBasicSalary,
            'commission_amount' => (float) ($payroll->commission_amount ?? 0),
            'overtime_hours' => (float) ($payroll->overtime_hours ?? 0),
            'overtime_amount' => (float) ($payroll->overtime_amount ?? 0),
            'attendance_deduction_amount' => (float) ($payroll->attendance_deduction_amount ?? 0),
            'late_hours' => (float) ($payroll->late_hours ?? 0),
            'late_deduction_amount' => (float) ($payroll->late_deduction_amount ?? 0),
            'epf_employee_amount' => (float) ($payroll->epf_employee_amount ?? 0),
            'epf_employer_amount' => (float) ($payroll->epf_employer_amount ?? 0),
            'etf_employee_amount' => (float) ($payroll->etf_employee_amount ?? 0),
            'etf_employer_amount' => (float) ($payroll->etf_employer_amount ?? 0),
            'apit_tax_amount' => (float) ($payroll->apit_tax_amount ?? 0),
            'allowances' => (float) ($payroll->allowances ?? 0),
            'deductions' => (float) ($payroll->deductions ?? 0),
            'gross_salary' => (float) ($payroll->gross_salary ?? (($payroll->basic_salary ?? 0) + ($payroll->allowances ?? 0))),
            'net_salary' => (float) $payroll->net_salary,
            'custom_allowances_total' => (float) $adjustments['allowances_total'],
            'custom_deductions_total' => (float) $adjustments['deductions_total'],
            'custom_allowance_items' => $adjustments['allowance_items'],
            'custom_deduction_items' => $adjustments['deduction_items'],
            'calculation_details' => $payroll->calculation_details,
        ]);

        return $payroll;
    }

    private function firstValidCompanyId($companyIds, array $candidates): ?int
    {
        $validIds = $companyIds instanceof \Illuminate\Support\Collection
            ? $companyIds
            : collect($companyIds);

        foreach ($candidates as $candidate) {
            $id = (int) ($candidate ?? 0);
            if ($id > 0 && $validIds->contains($id)) {
                return $id;
            }
        }

        return null;
    }

    private function filterPayrollPayload(array $payload): array
    {
        $columns = $this->getPayrollColumns();
        if (empty($columns)) {
            return $payload;
        }

        return array_intersect_key($payload, array_flip($columns));
    }

    private function getPayrollColumns(): array
    {
        if ($this->payrollColumns !== null) {
            return $this->payrollColumns;
        }

        if (!Schema::hasTable('payrolls')) {
            $this->payrollColumns = [];
            return $this->payrollColumns;
        }

        $this->payrollColumns = Schema::getColumnListing('payrolls');
        return $this->payrollColumns;
    }
}
