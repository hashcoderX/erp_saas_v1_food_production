<?php

namespace App\Services\Accounting;

use App\Services\Ledger\Ledger;
use App\Services\Ledger\PostingRules;
use App\Support\VatSettings;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * VAT return for a period, read from the general ledger: output VAT on sales (less returns), input VAT on
 * purchases from VAT-registered suppliers, and the difference payable (or carried forward).
 * Every figure traces to a journal, so the return can be audited line by line.
 */
class VatReturn
{
    public function __construct(private Ledger $ledger)
    {
    }

    public function build(string $from, string $to): array
    {
        $from = Carbon::parse($from)->toDateString();
        $to = Carbon::parse($to)->toDateString();
        $settings = VatSettings::get();
        $company = DB::table('companies')->orderBy('id')->first(['name', 'address', 'tax_identification_number']);

        $outputId = $this->ledger->account('vat_output');
        $inputId = $this->ledger->account('vat_input');
        $income = DB::table('gl_accounts')->where('type', 'income')->whereIn('subtype', ['sales', 'contra_sales'])->pluck('id')->all();
        $stock = DB::table('gl_accounts')->where('subtype', 'inventory')->pluck('id')->all();

        $sales = $this->documents($outputId, $from, $to, -1, $income, 'customer');
        $purchases = $this->documents($inputId, $from, $to, 1, $stock, 'supplier');

        $output = round(array_sum(array_column($sales, 'vat')), 2);
        $input = round(array_sum(array_column($purchases, 'vat')), 2);
        $net = round($output - $input, 2);

        // Balance owed on the VAT accounts at the end of the period, after any VAT payments journalled.
        $owed = round(-(float) DB::table('gl_journal_lines as l')->join('gl_journals as j', 'j.id', '=', 'l.gl_journal_id')
            ->whereIn('l.gl_account_id', [$outputId, $inputId])->where('j.date', '<=', $to)
            ->selectRaw('COALESCE(SUM(l.debit - l.credit),0) b')->value('b'), 2);

        $notes = [];
        if (!$settings['registered']) {
            $notes[] = 'The company is not VAT registered. Turn VAT on in Company settings to charge and report VAT.';
        } elseif ($settings['from'] && $from < $settings['from']) {
            $notes[] = 'VAT applies from ' . Carbon::parse($settings['from'])->format('j M Y') . '; sales and purchases before that date carry no VAT.';
        }
        $notes[] = 'Selling prices include VAT: the VAT in each sale is amount × ' . $settings['rate'] . ' / ' . (100 + $settings['rate']) . '.';
        $notes[] = 'Input VAT is claimed only on GRNs from suppliers marked "VAT registered". Keep their tax invoices.';
        $notes[] = 'Record the VAT payment to the Inland Revenue with a manual journal: debit VAT payable (2400), credit the bank. Check the current filing and payment deadlines with the Inland Revenue.';

        return [
            'from' => $from,
            'to' => $to,
            'settings' => $settings,
            'company' => ['name' => $company->name ?? '', 'address' => $company->address ?? '', 'tin' => $company->tax_identification_number ?? null],
            'output' => ['taxable' => round(array_sum(array_column($sales, 'taxable')), 2), 'vat' => $output, 'documents' => $sales],
            'input' => ['taxable' => round(array_sum(array_column($purchases, 'taxable')), 2), 'vat' => $input, 'documents' => $purchases],
            'net' => $net,
            'payable' => max($net, 0.0),
            'carried_forward' => $net < 0 ? -$net : 0.0,
            'balance_owed' => $owed,
            'due' => Carbon::parse($to)->addMonthNoOverflow()->day(20)->toDateString(),
            'notes' => $notes,
        ];
    }

    /** One row per journal that touched the VAT account, with the taxable value from the same journal. */
    private function documents(int $vatAccount, string $from, string $to, int $sign, array $valueAccounts, string $partyType): array
    {
        $journals = DB::table('gl_journal_lines as l')->join('gl_journals as j', 'j.id', '=', 'l.gl_journal_id')
            ->where('l.gl_account_id', $vatAccount)->whereBetween('j.date', [$from, $to])
            ->groupBy('j.id', 'j.journal_no', 'j.date', 'j.description', 'j.source_type', 'j.source_ref', 'j.kind')
            ->orderBy('j.date')->orderBy('j.id')
            ->selectRaw('j.id, j.journal_no, j.date, j.description, j.source_type, j.source_ref, j.kind, SUM(l.debit - l.credit) as vat')
            ->get();
        if ($journals->isEmpty()) {
            return [];
        }
        $ids = $journals->pluck('id')->all();
        $values = DB::table('gl_journal_lines')->whereIn('gl_journal_id', $ids)->whereIn('gl_account_id', $valueAccounts)
            ->groupBy('gl_journal_id')->selectRaw('gl_journal_id, SUM(debit - credit) v')->pluck('v', 'gl_journal_id');
        $parties = DB::table('gl_journal_lines')->whereIn('gl_journal_id', $ids)->where('party_type', $partyType)
            ->pluck('party_id', 'gl_journal_id');
        $names = $partyType === 'customer'
            ? DB::table('distribution_customers')->whereIn('id', $parties->filter()->unique())->pluck('shop_name', 'id')
            : DB::table('suppliers')->whereIn('id', $parties->filter()->unique())->pluck('name', 'id');
        $vatNos = $partyType === 'supplier' ? DB::table('suppliers')->whereIn('id', $parties->filter()->unique())->pluck('vat_number', 'id') : collect();

        return $journals->map(function ($j) use ($sign, $values, $parties, $names, $vatNos) {
            $party = $parties[$j->id] ?? null;

            return [
                'journal_id' => (int) $j->id,
                'journal_no' => $j->journal_no,
                'date' => $j->date,
                'document' => $j->source_type ? PostingRules::label($j->source_type) : ($j->kind === 'manual' ? 'Manual journal' : ucfirst($j->kind)),
                'reference' => $j->source_ref ?: $j->description,
                'party' => $party ? ($names[$party] ?? null) : null,
                'party_vat_number' => $party ? ($vatNos[$party] ?? null) : null,
                'taxable' => round($sign * (float) ($values[$j->id] ?? 0), 2),
                'vat' => round($sign * (float) $j->vat, 2),
            ];
        })->all();
    }
}
