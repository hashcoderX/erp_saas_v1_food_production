<?php

namespace App\Services\Purchasing;

use App\Models\Company;
use App\Models\PurchaseOrder;
use App\Models\User;
use App\Services\Payroll\PayslipPdf;
use Barryvdh\DomPDF\Facade\Pdf;
use Carbon\Carbon;
use Illuminate\Support\Facades\Storage;

/**
 * Printable purchase order, in the same house style as the payslip.
 *
 * Sizes: a4, letter, a5 (half sheet) and dotmatrix (9.5 x 11 in continuous paper:
 * monospace, no logo, shading or grey, thin dashed rules).
 */
class PurchaseOrderPdf
{
    public const SIZES = ['a4', 'a5', 'letter', 'dotmatrix'];

    private const DEVELOPER = 'Software by SoftCode LK (Pvt) Ltd · 070 293 2000';

    public static function make(PurchaseOrder $order, ?User $printedBy, string $size = 'a4')
    {
        $size = in_array($size, self::SIZES, true) ? $size : 'a4';
        $pdf = Pdf::loadHTML(self::html($order, $printedBy, $size))->setOption('isFontSubsettingEnabled', true);
        if ($size === 'dotmatrix') {
            $pdf->setPaper([0, 0, 684, 792]); // 9.5 x 11 inches
        } else {
            $pdf->setPaper($size, 'portrait');
        }

        return $pdf;
    }

    private static function html(PurchaseOrder $o, ?User $printedBy, string $size): string
    {
        $dot = $size === 'dotmatrix';
        $company = Company::query()->orderBy('id')->first();
        $currency = $company?->currency ?: 'LKR';
        $supplier = $o->supplier;

        $h = fn ($v) => htmlspecialchars((string) $v, ENT_QUOTES, 'UTF-8');
        $money = fn ($v) => number_format((float) $v, 2, '.', ',');
        $qty = fn ($v) => rtrim(rtrim(number_format((float) $v, 3, '.', ','), '0'), '.');
        $date = fn ($v) => $v ? Carbon::parse($v)->format('d M Y') : '—';

        // Lines.
        $rows = '';
        $total = 0.0;
        $missingPrice = 0;
        foreach ($o->items as $i => $item) {
            $inv = $item->inventoryItem;
            $lineTotal = (float) ($item->total_price ?? ((float) $item->quantity * (float) $item->unit_price));
            $total += $lineTotal;
            if ((float) $item->unit_price <= 0) {
                $missingPrice++;
            }
            $rows .= '<tr>'
                . '<td class="c">' . ($i + 1) . '</td>'
                . '<td class="c">' . $h($inv?->name ?? 'Removed item') . ($inv?->code ? '<div class="muted small">' . $h($inv->code) . '</div>' : '') . '</td>'
                . '<td class="c r">' . $h($qty($item->quantity)) . '</td>'
                . '<td class="c">' . $h($inv?->unit ?? '') . '</td>'
                . '<td class="c r">' . ((float) $item->unit_price > 0 ? $money($item->unit_price) : '—') . '</td>'
                . '<td class="c r">' . ((float) $item->unit_price > 0 ? $money($lineTotal) : '—') . '</td>'
                . '</tr>';
        }
        if ($rows === '') {
            $rows = '<tr><td class="c" colspan="6" style="text-align:center">No items</td></tr>';
        }
        $grand = (float) $o->total_amount > 0 ? (float) $o->total_amount : $total;

        // Company header.
        $logoCell = '';
        if (!$dot) {
            if ($company?->logo_path && Storage::disk('public')->exists($company->logo_path)) {
                $mime = Storage::disk('public')->mimeType($company->logo_path) ?: 'image/png';
                $logo = '<img class="logo" src="data:' . $mime . ';base64,' . base64_encode(Storage::disk('public')->get($company->logo_path)) . '">';
            } else {
                $initials = collect(preg_split('/\s+/', trim((string) ($company?->name ?? 'Company'))))->filter()->take(2)->map(fn ($w) => mb_strtoupper(mb_substr($w, 0, 1)))->implode('');
                $logo = '<div class="logo-text">' . $h($initials) . '</div>';
            }
            $logoCell = '<td style="width:62pt">' . $logo . '</td>';
        }
        $contacts = collect([
            $company?->phone ? 'Tel ' . $company->phone : null,
            $company?->telephone && $company->telephone !== $company->phone ? $company->telephone : null,
            $company?->email,
            $company?->website,
        ])->filter()->implode(' · ');

        $status = match ($o->status) {
            'approved' => 'Approved',
            'received' => 'Received',
            'cancelled' => 'Cancelled',
            default => 'Draft – waiting for approval',
        };
        $supplierLines = collect([
            $supplier?->contact_person ? 'Attn: ' . $supplier->contact_person : null,
            $supplier?->address,
            $supplier?->phone ? 'Tel ' . $supplier->phone : null,
            $supplier?->email,
        ])->filter()->map(fn ($l) => '<div>' . $h($l) . '</div>')->implode('');

        $font = $dot ? '"DejaVu Sans Mono", Courier, monospace' : '"DejaVu Sans", Arial, sans-serif';
        $base = match ($size) { 'a5' => 7.5, 'dotmatrix' => 9.5, default => 10 };
        $pad = $size === 'a5' ? '2pt 3pt' : '3pt 4pt';
        $margin = match ($size) { 'a5' => '9mm 9mm', 'dotmatrix' => '10mm 12mm', default => '16mm 15mm' };
        $signGap = $size === 'a5' ? '22pt' : '34pt';
        $rule = $dot ? '1px dashed #000' : '1px solid #d6d3d1';
        $headBg = $dot ? 'transparent' : '#f5f5f4';
        $muted = $dot ? '#000' : '#57534e';
        $words = PayslipPdf::amountInWords($grand, $currency);
        $printed = now()->format('d M Y, h:i A');
        $priceNote = $missingPrice > 0
            ? '<p class="small muted" style="margin:4pt 0 0">' . $missingPrice . ' item(s) have no agreed price yet. Please confirm prices before delivery.</p>'
            : '';
        $notes = $o->notes ? nl2br($h($o->notes)) : '<span class="muted">—</span>';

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
.band { border-top: 2px solid #1c1917; margin-top: 8pt; }
.parties td { width: 50%; padding: 6pt 6pt 6pt 0; }
.label { color: {$muted}; font-size: 0.85em; text-transform: uppercase; letter-spacing: 0.4pt; margin-bottom: 2pt; }
.name { font-weight: bold; font-size: 1.1em; }
.meta td { padding: 1.5pt 0; }
.meta .k { color: {$muted}; width: 45%; }
.items { margin-top: 8pt; border: {$rule}; }
.items th { background: {$headBg}; text-align: left; font-weight: bold; border-bottom: {$rule}; }
.items th.r { text-align: right; }
.items td.c { border-bottom: {$rule}; }
.totals td { padding: 3pt 4pt; }
.grand td { font-weight: bold; font-size: 1.1em; border-top: 2px solid #1c1917; border-bottom: 2px solid #1c1917; padding: 5pt 4pt; }
.box { border: {$rule}; padding: 5pt 6pt; margin-top: 8pt; }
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
    <div class="doc">PURCHASE ORDER</div>
    <div><b>{$h($o->order_number)}</b></div>
    <div class="muted small">{$h($status)}</div>
  </td>
</tr></table>
<div class="band"></div>

<table class="parties"><tr>
  <td>
    <div class="label">Supplier</div>
    <div class="name">{$h($supplier?->name ?? '—')}</div>
    <div class="small">{$supplierLines}</div>
  </td>
  <td>
    <div class="label">Order</div>
    <table class="meta">
      <tr><td class="k">PO number</td><td>{$h($o->order_number)}</td></tr>
      <tr><td class="k">Order date</td><td>{$h($date($o->order_date))}</td></tr>
      <tr><td class="k">Deliver by</td><td>{$h($o->expected_delivery_date ? $date($o->expected_delivery_date) : 'As soon as possible')}</td></tr>
      <tr><td class="k">Deliver to</td><td>{$h($company?->name ?? '')}{$h($company?->address ? ', ' . $company->address : '')}</td></tr>
      <tr><td class="k">Currency</td><td>{$h($currency)}</td></tr>
    </table>
  </td>
</tr></table>

<table class="items">
  <tr><th style="width:18pt">#</th><th>Item</th><th class="r" style="width:55pt">Qty</th><th style="width:50pt">Unit</th><th class="r" style="width:75pt">Unit price</th><th class="r" style="width:85pt">Amount</th></tr>
  {$rows}
</table>

<table class="totals" style="margin-top:4pt"><tr>
  <td style="width:55%">
    <div class="small"><b>Amount in words:</b> {$h($words)}</div>
    {$priceNote}
  </td>
  <td>
    <table>
      <tr class="grand"><td>Total ({$h($currency)})</td><td class="r">{$money($grand)}</td></tr>
    </table>
  </td>
</tr></table>

<div class="box">
  <div class="label">Notes</div>
  <div class="small">{$notes}</div>
</div>
<div class="box small">
  <b>Please note:</b> Quote PO number {$h($o->order_number)} on your invoice and delivery note.
  Goods are checked on arrival; items that do not match this order or fail quality checks may be returned.
</div>

<table class="sign"><tr>
  <td><div class="line">Prepared by</div></td>
  <td><div class="line">Approved by</div></td>
  <td><div class="line">Supplier acceptance</div></td>
</tr></table>

<table class="footer"><tr>
  <td>Printed {$h($printed)} by {$h($printedBy?->name ?? '—')}. This is a computer-generated purchase order.</td>
  <td class="r">{$h(self::DEVELOPER)}</td>
</tr></table>

</body></html>
HTML;
    }
}
