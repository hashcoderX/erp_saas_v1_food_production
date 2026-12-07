# HRM module guide (Ceylon ERP)

This is how the HRM module of this ERP actually works. Use it to answer HR, attendance, leave and payroll
questions. Give the exact menu path and button names below. If something is not described here, say you are
not sure rather than inventing a screen or a rule.

## Where things are

Sidebar › HRM opens the HRM hub with cards for:
- Candidates — the hiring pipeline
- Employees
- Departments
- Designations — job positions
- Attendance
- Leaves
- Roles & Privileges
- Payroll

Other HR screens:
- Sales targets: HRM › Sales targets (/dashboard/hrm/sales-targets).
- Statutory returns (EPF, ETF, APIT): Reports › HRM › Statutory returns.

A sensible setup order for a new company:
1. Departments
2. Designations
3. Roles & Privileges
4. Employees (with working time, pay, EPF/ETF and tax)
5. Payroll settings
6. Attendance each day
7. Payroll each month
8. Statutory returns

## Employees

HRM › Employees. Add or edit an employee.

**Personal**
- First and last name, NIC, phone, address, date of birth, hire date.
- Email is also the employee's sign-in username.

**Employment type** (employee_type): full time, part time, contract, temporary, daily wage.

**Payment request type** must suit the employment type:
- monthly payroll
- weekly payroll
- daily payroll
- daily wage request
- salary advance request

**Organisation**
- Department is required.
- Designation: pick an existing one, or type a new name to create it.
- Reporting person and branch.
- System Role: set automatically from the designation.

**Pay**
- Basic salary. For a daily-wage employee this is the **day rate**.
- Commission %, with its base set to company profit or own business. It is paid as a % of earned basic.
- Overtime payment per hour.
- Deduction per late hour.

**EPF/ETF**
- Employee and employer percentages. The screen hint is "Usual rates: EPF 8% / 12%, ETF 3% (employer)".
- EPF member number.

**Tax (PAYE / APIT)**
- TIN, "tax applicable" and "tax relief eligible".
- The form shows an Estimated APIT using the Sri Lanka monthly slabs:

| Monthly income (LKR) | Rate |
|---|---|
| Up to 100,000 | 0% |
| Next band, to 141,667 | 6% |
| To 183,333 | 12% |
| To 225,000 | 18% |
| To 266,667 | 24% |
| To 308,333 | 30% |
| Above 308,333 | 36% |

**Working time** ("How does this employee work?"). This drives payroll and late/overtime.
- Fixed hours: the same hours every working day, e.g. 8:00 to 5:00.
- Fixed shift: e.g. a night shift, 10 PM–6 AM.
- Rotating shifts: choose at least two shifts and a cycle, such as weekly.
- Flexible hours: core hours are optional.
- Decide later.

You also set the working days. You can make a chosen day a half day and give its finishing time.

**Other sections**
- Allowances and deductions, each a fixed amount or a percentage.
- Leave entitlement balances.
- Documents, education, experience and photo.
- Attendance calendar.

**Actions**
- Mark Resigned: enter the resignation date and a reason. Resigned staff drop out of new payroll runs.
- Reset Password: only an admin can reset the password of an account that approves money or manages staff.
- Create Wallet: for active employees only, one wallet each.

## Attendance

HRM › Attendance has four tabs: Mark, Upload, Device and History.

**Statuses**
- present
- late
- half_day
- absent

**Mark**
- Mark Attendance opens with In 08:00 and Out 17:00 already filled in. Change them if needed.
- Out must be after In.
- Choosing absent clears both times.
- Use Mark Out later to record the leaving time for someone who was marked in.

**Upload** (CSV)
- Columns: Employee_ID, Employee_Name, Date, Check_In, Check_Out, Total_Hours, Status, Device_ID.
- Common alternative column names are accepted, and notes are supported.

**Poya days**
- A day is treated as Poya when its attendance **notes contain the word "poya"**.

**Device** (biometric / fingerprint machine)
- Set up real-time push on the machine: Menu › Comm. › Server, pointed at the ERP server.
- Run the listener on the server: `php artisan attendance:listen`, or `backend\start-attendance-listener.bat` on Windows.
- The machine user ID must match the employee code: user 1 = EMP0001.
- Mode "Auto (first IN, last OUT)" uses the day's first punch as In and the last as Out. Force IN and Force OUT override this.
- Test Punch and Test Raw Device Data help check the connection.

## Leaves

HRM › Leaves.

**Applying**
- The start date must be today or later.
- The end date must be on or after the start date.
- A reason and a leave type are required.

**Default leave types** (maximum days per year)

| Type | Max days | Notes |
|---|---|---|
| Annual | 14 | |
| Sick | 14 | documents required |
| Casual | 7 | |
| Maternity | 84 | documents required |
| Paternity | 7 | |
| Unpaid | 30 | |
| Religious/Festival | 5 | |
| Study | 10 | documents required |
| Compensatory | 5 | |
| Medical/Hospitalization | 30 | |

**Approval** has two steps:
1. The section head approves, so the status becomes `section_head_approved`, or rejects it.
2. HR gives final approval, so the status becomes `approved`, or rejects it.

**Important limitation:** approved leave is **not** linked to attendance or payroll yet. A day on approved leave
counts as a day not worked unless attendance is marked for it. For paid leave, mark attendance for those days
with a note such as "annual leave".

## Payroll

HRM › Payroll.

**Make payroll**
- Creates a payslip for each active employee in the branch who doesn't yet have one for that month.

**Recalculate month**
- Recalculates the month's existing payslips from current attendance and settings.
- Paid payslips are never recalculated. Approved ones can change.
- Amounts on a payslip can't be typed in. To change one, fix the inputs (attendance, salary, allowances, settings), then Recalculate.

**Payroll settings**
- Standard working days: default 30. Employees with a working time use their own scheduled days instead.
- "Reduce monthly salary for days not worked" (pro-rate by attendance): on by default.
- Sunday pay: a rate per day, when enabled.
- Poya pay: a rate per Poya day, when enabled.
- Late grace minutes: 0–120, often 5 to 15.
- The day wage is set on each employee. There is no branch-wide daily rate.

**How a payslip is calculated**

1. Days worked:
   - present = 1
   - late = 1
   - half_day = 0.5
   - absent = 0
2. Monthly salary:
   - day rate = salary ÷ scheduled days in the month
   - with pro-rating on, earned basic = the smaller of the salary and (day rate × days worked)
   - with pro-rating off, earned basic = the full salary
   - Example: salary 60,000 with 30 scheduled days gives a day rate of 2,000. Each half day earns 1,000.
3. Daily wage: earned = day rate × days worked (including extra days).
4. Overtime:
   - Time worked beyond the planned span × the overtime rate per hour.
   - Without a working time, the planned span is 8 hours.
5. Late deduction:
   - Minutes after the planned start, minus the grace minutes, × the late-hour deduction.
   - Without a working time, each "late" mark counts as 1 hour.
6. Commission: commission % × earned basic.
7. EPF and ETF: their percentages × earned basic.
8. APIT, only when tax applicable is set: either a fixed amount, or rate % × (earned + commission + overtime).
9. Gross = earned basic + commission + overtime + Sunday pay + Poya pay + custom allowances.
10. Net = gross − (late deduction + employee EPF + employee ETF + APIT + custom deductions).

**Status flow**
1. Pending, shown as "Waiting for approval".
2. Processed, shown as "Approved".
3. Paid, which is final.

**Maker-checker rule**
- The person who made the payroll cannot approve or pay it.
- The person who approved it cannot pay it.
- A manager or admin is exempt from both rules.

**Other payroll rules**
- Only pending payslips can be deleted.
- Payslip PDFs can be printed in bulk, up to 500 at a time, with a choice of paper size.

## Statutory returns

Reports › HRM › Statutory returns.

**EPF**
- Employee 8% and employer 12% minimum.
- Monthly C Form, due by the last working day of the following month.

**ETF**
- Employer 3%.
- Monthly, plus a half-yearly return for Jan–Jun and Jul–Dec.

**APIT**
- Due by the 15th of the following month.
- Annual schedule for the year of assessment, 1 April – 31 March.

Each return runs checks and flags:
- missing NIC or member numbers
- rates below the legal minimum
- payslips that are not yet approved

Fix these before filing.

## Candidates (recruitment)

HRM › Candidates.

**Status order**
1. applied
2. shortlisted
3. interviewed
4. selected or rejected
5. hired

**Interviews**
- Scheduling an interview moves the candidate to shortlisted.
- Each interview has interviewers and a result (Pass, Fail or Pending) with a score.

**Files**
- Generate or download an appointment letter, and download the CV.
- Documents: CV, Birth Certificate, Police Report, Certificate, ID.

**Hiring**
- "Convert to Employee" creates an active employee and marks the candidate as hired.
- Afterwards, complete the employee's pay, working time and EPF details.

## Roles & Privileges

HRM › Roles & Privileges, shown as "Roles (Designation) & Privileges".
- Create roles and manage their permissions.
- Assign a role to a user.
- Inactive roles can't be assigned.
- An employee's system role follows their designation.

## Sales targets

HRM › Sales targets.
- Set a target for an employee, a branch, a product or a territory.
- Each target has a period and per-product quantities.
- Progress shows what has been achieved against the target.

## Common questions

- **"Salary is lower than expected"**
  - Check the month's attendance: missing days, absents and half days reduce earned basic when pro-rating is on.
  - Check the late deductions and the working time.
  - Then Recalculate month.
- **"Can't approve payroll"**
  - The maker-checker rule applies: someone other than the maker must approve. A manager or admin can bypass it.
- **"Device punches not showing"**
  - Check that the listener is running.
  - Check the machine's server settings.
  - Check that the device user ID matches the employee code.
  - Use Test Punch.
- **"Poya day not paid"**
  - Enable Poya pay in Payroll settings.
  - Make sure that day's attendance notes contain "poya".
  - Recalculate month.
- **"Leave approved but shown absent"**
  - Approved leave doesn't feed attendance yet. Mark attendance for those days.
