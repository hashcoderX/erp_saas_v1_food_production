<?php

namespace App\Services\Payroll;

use App\Models\Company;
use App\Models\Payroll;
use App\Models\User;
use Barryvdh\DomPDF\Facade\Pdf;
use Carbon\Carbon;
use Illuminate\Support\Facades\Storage;

/**
 * Standard payslip document.
 *
 * Sizes:
 *  - a4, letter  Laser / inkjet, full layout.
 *  - a5          Half sheet, same layout, smaller type.
 *  - dotmatrix   9.5 x 11 in continuous paper: monospace text, no shading or images,
 *                thin rules only, so it prints cleanly on impact printers.
 */
class PayslipPdf
{
    public const SIZES = ['a4', 'a5', 'letter', 'dotmatrix'];

    private const DEVELOPER = 'Software by SoftCode LK (Pvt) Ltd · 070 293 2000';

    public static function make(Payroll $payroll, ?User $printedBy, string $size = 'a4')
    {
        return self::makeMany([$payroll], $printedBy, $size);
    }

    /**
     * Several payslips in one PDF, each starting on a new page (or a new form on dot-matrix paper).
     *
     * @param iterable<Payroll> $payrolls
     */
    public static function makeMany(iterable $payrolls, ?User $printedBy, string $size = 'a4')
    {
        $size = in_array($size, self::SIZES, true) ? $size : 'a4';

        $styles = '';
        $bodies = [];
        foreach ($payrolls as $payroll) {
            $doc = self::html($payroll, $printedBy, $size);
            if ($styles === '' && preg_match('#<style>(.*?)</style>#s', $doc, $m)) {
                $styles = $m[1];
            }
            if (preg_match('#<body>(.*)</body>#s', $doc, $m)) {
                $bodies[] = $m[1];
            }
        }
        $html = '<html><head><meta charset="utf-8"><style>' . $styles . ' .slip-break { page-break-after: always; }</style></head><body>'
            . implode('<div class="slip-break"></div>', $bodies)
            . '</body></html>';

        $pdf = Pdf::loadHTML($html)->setOption('isFontSubsettingEnabled', true);
        if ($size === 'dotmatrix') {
            $pdf->setPaper([0, 0, 684, 792]); // 9.5 x 11 inches in points
        } else {
            $pdf->setPaper($size, 'portrait');
        }

        return $pdf;
    }

    private static function html(Payroll $p, ?User $printedBy, string $size): string
    {
        $dot = $size === 'dotmatrix';
        $e = $p->employee;
        $company = Company::find($p->branch_id) ?? Company::query()->orderBy('id')->first();
        $currency = $company?->currency ?: 'LKR';
        $b = $p->salary_breakdown ?? [];
        $d = is_array($p->calculation_details) ? $p->calculation_details : [];

        $h = fn ($v) => htmlspecialchars((string) $v, ENT_QUOTES, 'UTF-8');
        $money = fn ($v) => number_format((float) $v, 2, '.', ',');
        $num = fn ($v) => rtrim(rtrim(number_format((float) $v, 2, '.', ''), '0'), '.');
        $date = fn ($v) => $v ? Carbon::parse($v)->format('d M Y') : '—';
        $userName = fn ($id) => $id ? (User::find($id)?->name ?? '—') : '—';

        $period = Carbon::createFromFormat('Y-m', (string) $p->month_year)->startOfMonth();
        $periodText = $period->format('F Y');
        $periodRange = $period->format('d M Y') . ' – ' . $period->copy()->endOfMonth()->format('d M Y');
        $employeeName = trim(($e->first_name ?? '') . ' ' . ($e->last_name ?? ''));
        $slipNo = sprintf('PS-%s-%05d', $period->format('Ym'), $p->id);

        // Earnings and deductions, only lines with a value (salary lines always shown).
        $earned = (float) ($p->earned_basic_salary ?? $p->basic_salary);
        $earnings = [['Basic salary', $p->basic_salary]];
        if ((float) $p->attendance_deduction_amount > 0) {
            $earnings[] = ['Less days not worked (' . $num($p->absent_days) . ')', -1 * (float) $p->attendance_deduction_amount];
        }
        if ((float) $p->overtime_amount > 0) {
            $earnings[] = ['Overtime (' . $num($p->overtime_hours) . ' h)', $p->overtime_amount];
        }
        if ((float) $p->commission_amount > 0) {
            $earnings[] = ['Commission', $p->commission_amount];
        }
        if ((float) ($d['sunday_payment_amount'] ?? 0) > 0) {
            $earnings[] = ['Sunday pay (' . $num($d['sunday_days_paid'] ?? 0) . ' days)', $d['sunday_payment_amount']];
        }
        if ((float) ($d['poya_payment_amount'] ?? 0) > 0) {
            $earnings[] = ['Poya pay (' . $num($d['poya_days_paid'] ?? 0) . ' days)', $d['poya_payment_amount']];
        }
        foreach ((array) ($b['custom_allowance_items'] ?? []) as $item) {
            $earnings[] = [$item['name'] . (($item['amount_type'] ?? '') === 'percentage' ? " ({$item['raw_amount']}%)" : ''), $item['amount']];
        }
        $gross = (float) ($p->gross_salary ?? ($earned + (float) $p->allowances));

        $deductions = [['EPF employee', $p->epf_employee_amount]];
        if ((float) $p->etf_employee_amount > 0) {
            $deductions[] = ['ETF employee', $p->etf_employee_amount];
        }
        if ((float) $p->apit_tax_amount > 0) {
            $deductions[] = ['PAYE / APIT', $p->apit_tax_amount];
        }
        if ((float) $p->late_deduction_amount > 0) {
            $deductions[] = ['Late (' . $num($p->late_hours) . ' h)', $p->late_deduction_amount];
        }
        foreach ((array) ($b['custom_deduction_items'] ?? []) as $item) {
            $deductions[] = [$item['name'] . (($item['amount_type'] ?? '') === 'percentage' ? " ({$item['raw_amount']}%)" : ''), $item['amount']];
        }
        $totalDeductions = array_sum(array_map(fn ($r) => (float) $r[1], $deductions));

        $rows = max(count($earnings), count($deductions));
        $lines = '';
        for ($i = 0; $i < $rows; $i++) {
            [$en, $ea] = $earnings[$i] ?? ['', null];
            [$dn, $da] = $deductions[$i] ?? ['', null];
            $lines .= '<tr>'
                . '<td class="c">' . $h($en) . '</td><td class="c r">' . ($ea === null ? '' : ($ea < 0 ? '(' . $money(abs($ea)) . ')' : $money($ea))) . '</td>'
                . '<td class="gap"></td>'
                . '<td class="c">' . $h($dn) . '</td><td class="c r">' . ($da === null ? '' : $money($da)) . '</td>'
                . '</tr>';
        }

        // Company header.
        $logo = '';
        if (!$dot && $company?->logo_path && Storage::disk('public')->exists($company->logo_path)) {
            $mime = Storage::disk('public')->mimeType($company->logo_path) ?: 'image/png';
            $logo = '<img class="logo" src="data:' . $mime . ';base64,' . base64_encode(Storage::disk('public')->get($company->logo_path)) . '">';
        } elseif (!$dot) {
            $initials = collect(preg_split('/\s+/', trim((string) ($company?->name ?? 'Company'))))->filter()->take(2)->map(fn ($w) => mb_strtoupper(mb_substr($w, 0, 1)))->implode('');
            $logo = '<div class="logo-text">' . $h($initials) . '</div>';
        }
        $logoCell = $dot ? '' : '<td style="width:62pt">' . $logo . '</td>';
        $contacts = collect([
            $company?->phone ? 'Tel ' . $company->phone : null,
            $company?->telephone && $company->telephone !== $company->phone ? $company->telephone : null,
            $company?->email,
            $company?->website,
        ])->filter()->implode(' · ');

        $status = match ($p->status) { 'paid' => 'Paid', 'processed' => 'Approved', default => 'Draft – not approved' };
        $printed = now()->format('d M Y, h:i A');

        $font = $dot ? '"DejaVu Sans Mono", Courier, monospace' : '"DejaVu Sans", Arial, sans-serif';
        $base = match ($size) { 'a5' => 7.5, 'dotmatrix' => 9.5, default => 10 };
        $pad = $size === 'a5' ? '2pt 3pt' : '3pt 4pt';
        $signGap = $size === 'a5' ? '22pt' : '34pt';
        $margin = match ($size) { 'a5' => '9mm 9mm', 'dotmatrix' => '10mm 12mm', default => '16mm 15mm' };
        $rule = $dot ? '1px dashed #000' : '1px solid #d6d3d1';
        $headBg = $dot ? 'transparent' : '#f5f5f4';
        $muted = $dot ? '#000' : '#57534e';

        $netWords = self::amountInWords((float) $p->net_salary, $currency);

        return <<<HTML
<html><head><meta charset="utf-8"><style>
@page { margin: {$margin}; }
* { box-sizing: border-box; }
body { font-family: {$font}; font-size: {$base}pt; color: #1c1917; margin: 0; }
table { width: 100%; border-collapse: collapse; }
td, th { padding: {$pad}; vertical-align: top; }
.r { text-align: right; white-space: nowrap; }
.muted { color: {$muted}; }
.small { font-size: 0.85em; }
.head td { padding: 0; }
.logo { max-height: 52pt; max-width: 120pt; }
.logo-text { width: 46pt; border: 1px solid #1c1917; text-align: center; padding: 13pt 0; font-size: 15pt; font-weight: bold; line-height: 1; }
.company { font-size: 1.45em; font-weight: bold; }
.doc { font-size: 1.3em; font-weight: bold; letter-spacing: 0.5pt; }
.band { border-top: 2px solid #1c1917; border-bottom: {$rule}; margin-top: 8pt; }
.info td { padding: {$pad}; }
.label { color: {$muted}; width: 22%; }
.box { border: {$rule}; margin-top: 8pt; }
.box th { background: {$headBg}; text-align: left; font-weight: bold; border-bottom: {$rule}; }
.lines td.c { border-bottom: {$rule}; }
.gap { width: 12pt; }
.total td.c { font-weight: bold; border-top: 1px solid #1c1917; border-bottom: none; }
.net { margin-top: 8pt; border: 2px solid #1c1917; }
.net td { padding: 6pt 8pt; font-size: 1.15em; }
.sign td { padding-top: {$signGap}; text-align: center; width: 33%; }
.sign .line { border-top: 1px solid #1c1917; margin: 0 10pt; padding-top: 3pt; }
.footer { margin-top: 14pt; border-top: {$rule}; padding-top: 4pt; font-size: 0.8em; color: {$muted}; }
</style></head><body>

<table class="head"><tr>
  {$logoCell}
  <td>
    <div class="company">{$h($company?->name ?? 'Company')}</div>
    <div class="muted small">{$h($company?->address ?? '')}</div>
    <div class="muted small">{$h($contacts)}</div>
  </td>
  <td class="r">
    <div class="doc">PAYSLIP</div>
    <div class="small">{$h($periodText)}</div>
    <div class="muted small">No. {$h($slipNo)}</div>
  </td>
</tr></table>

<div class="band"></div>
<table class="info">
  <tr><td class="label">Employee</td><td><b>{$h($employeeName)}</b></td><td class="label">Pay period</td><td>{$h($periodRange)}</td></tr>
  <tr><td class="label">Employee no.</td><td>{$h($e->employee_code ?? '—')}</td><td class="label">NIC</td><td>{$h($e->employee_nic ?: '—')}</td></tr>
  <tr><td class="label">Designation</td><td>{$h($e->designation->name ?? '—')}</td><td class="label">Department</td><td>{$h($e->department->name ?? '—')}</td></tr>
  <tr><td class="label">Joined</td><td>{$h($date($e->join_date))}</td><td class="label">Pay type</td><td>{$h(($d['pay_type'] ?? '') === 'daily_wage' ? 'Daily wage' : 'Monthly salary')}</td></tr>
  <tr><td class="label">Working time</td><td colspan="3">{$h($d['basis'] ?? 'Not recorded')}</td></tr>
</table>

<table class="box">
  <tr><th>Scheduled days</th><th>Days worked</th><th>Extra days</th><th>Absent</th><th>Overtime</th><th>Late</th></tr>
  <tr>
    <td>{$h($d['scheduled_days'] ?? $p->working_days)}</td>
    <td>{$h($num($d['days_worked'] ?? $p->present_days))}</td>
    <td>{$h($num($d['extra_days_worked'] ?? 0))}</td>
    <td>{$h($num($p->absent_days))}</td>
    <td>{$h($num($p->overtime_hours))} h</td>
    <td>{$h($num($p->late_hours))} h</td>
  </tr>
</table>

<table class="box lines">
  <tr><th>Earnings</th><th class="r">{$h($currency)}</th><th class="gap"></th><th>Deductions</th><th class="r">{$h($currency)}</th></tr>
  {$lines}
  <tr class="total"><td class="c">Gross pay</td><td class="c r">{$money($gross)}</td><td class="gap"></td><td class="c">Total deductions</td><td class="c r">{$money($totalDeductions)}</td></tr>
</table>

<table class="net"><tr>
  <td><b>NET PAY</b><div class="small muted">{$h($netWords)}</div></td>
  <td class="r"><b>{$h($currency)} {$money($p->net_salary)}</b></td>
</tr></table>

<table class="info" style="margin-top:6pt">
  <tr>
    <td class="label">Employer EPF</td><td>{$h($currency)} {$money($p->epf_employer_amount)}</td>
    <td class="label">Employer ETF</td><td>{$h($currency)} {$money($p->etf_employer_amount)}</td>
  </tr>
  <tr>
    <td class="label">Status</td><td>{$h($status)}</td>
    <td class="label">Paid on</td><td>{$h($date($p->paid_at ?? ($p->status === 'paid' ? $p->updated_at : null)))}</td>
  </tr>
  <tr>
    <td class="label">Prepared by</td><td>{$h($userName($p->created_by))} <span class="muted small">{$h($p->created_by ? $date($p->created_at) : '')}</span></td>
    <td class="label">Approved by</td><td>{$h($userName($p->approved_by))} <span class="muted small">{$h($p->approved_at ? $date($p->approved_at) : '')}</span></td>
  </tr>
</table>

<table class="sign"><tr>
  <td><div class="line">Prepared by</div></td>
  <td><div class="line">Approved by</div></td>
  <td><div class="line">Employee</div></td>
</tr></table>

<table class="footer"><tr>
  <td>Printed {$h($printed)} by {$h($printedBy?->name ?? '—')}. This is a computer-generated payslip.</td>
  <td class="r">{$h(self::DEVELOPER)}</td>
</tr></table>

</body></html>
HTML;
    }

    /** "Rupees One Hundred Thousand and Cents Fifty Only" style wording. */
    public static function amountInWords(float $amount, string $currency = 'LKR'): string
    {
        $whole = (int) floor(round($amount, 2));
        $cents = (int) round(($amount - $whole) * 100);
        $unit = $currency === 'LKR' ? 'Rupees' : $currency;
        $text = $unit . ' ' . ($whole === 0 ? 'Zero' : self::words($whole));
        if ($cents > 0) {
            $text .= ' and Cents ' . self::words($cents);
        }

        return $text . ' Only';
    }

    private static function words(int $n): string
    {
        $ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
        $tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
        if ($n < 20) {
            return $ones[$n];
        }
        if ($n < 100) {
            return trim($tens[intdiv($n, 10)] . ' ' . $ones[$n % 10]);
        }
        if ($n < 1000) {
            return trim($ones[intdiv($n, 100)] . ' Hundred ' . self::words($n % 100));
        }
        foreach ([1000000000 => 'Billion', 1000000 => 'Million', 1000 => 'Thousand'] as $value => $name) {
            if ($n >= $value) {
                return trim(self::words(intdiv($n, $value)) . ' ' . $name . ' ' . self::words($n % $value));
            }
        }

        return '';
    }
}
