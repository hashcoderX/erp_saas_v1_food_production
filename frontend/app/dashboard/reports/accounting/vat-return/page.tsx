'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createApiClient } from '@/lib/apiClient';
import { downloadCsv, money, nice } from '../../_lib/usePeriodReport';
import { downloadReportPdf, pdfMoney } from '../../_lib/reportPdf';

type Doc = { journal_id: number; journal_no: string; date: string; document: string; reference: string; party: string | null; party_vat_number: string | null; taxable: number; vat: number };
type Report = {
  from: string;
  to: string;
  settings: { registered: boolean; number: string | null; from: string | null; rate: number; filing_period: 'monthly' | 'quarterly' };
  company: { name: string; address: string; tin: string | null };
  output: { taxable: number; vat: number; documents: Doc[] };
  input: { taxable: number; vat: number; documents: Doc[] };
  net: number;
  payable: number;
  carried_forward: number;
  balance_owed: number;
  due: string;
  notes: string[];
};

const pad = (n: number) => String(n).padStart(2, '0');
const lastDay = (y: number, m: number) => new Date(y, m, 0).getDate();
const monthRange = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return { from: `${ym}-01`, to: `${ym}-${pad(lastDay(y, m))}`, label: new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) };
};
const quarterRange = (key: string) => {
  const [y, q] = key.split('-Q').map(Number);
  const m1 = (q - 1) * 3 + 1;
  const m3 = m1 + 2;
  const name = (m: number) => new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'short' });
  return { from: `${y}-${pad(m1)}-01`, to: `${y}-${pad(m3)}-${pad(lastDay(y, m3))}`, label: `${name(m1)} – ${name(m3)} ${y}` };
};

export default function VatReturnPage() {
  const router = useRouter();
  const [token] = useState(() => (typeof window === 'undefined' ? '' : localStorage.getItem('token') || ''));
  const api = useMemo(() => createApiClient(token), [token]);
  const now = new Date();
  const prevMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const [mode, setMode] = useState<'monthly' | 'quarterly' | null>(null);
  const [month, setMonth] = useState(`${prevMonth.getFullYear()}-${pad(prevMonth.getMonth() + 1)}`);
  const prevQ = Math.floor(now.getMonth() / 3) === 0 ? { y: now.getFullYear() - 1, q: 4 } : { y: now.getFullYear(), q: Math.floor(now.getMonth() / 3) };
  const [quarter, setQuarter] = useState(`${prevQ.y}-Q${prevQ.q}`);
  const [data, setData] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const effective = mode ?? data?.settings.filing_period ?? 'monthly';
  const range = effective === 'quarterly' ? quarterRange(quarter) : monthRange(month);

  useEffect(() => {
    if (!token) router.push('/');
  }, [token, router]);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      setLoading(true);
      setError('');
      const r = await api.get('/ledger/vat-return', { params: { from: range.from, to: range.to } });
      setData(r.data.data);
    } catch (e) {
      setError((e as { response?: { data?: { message?: string } } })?.response?.data?.message || 'The VAT return could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [api, token, range.from, range.to]);

  useEffect(() => {
    load();
  }, [load]);

  if (!token) return <PageSkeleton />;

  const quarters = Array.from({ length: 6 }, (_, i) => {
    const idx = now.getFullYear() * 4 + Math.floor(now.getMonth() / 3) - i;
    return `${Math.floor(idx / 4)}-Q${(idx % 4) + 1}`;
  });

  const docRows = (docs: Doc[], withVatNo: boolean) => docs.map((d) => [nice(d.date), d.journal_no, `${d.document}: ${d.reference}`, d.party ?? '', ...(withVatNo ? [d.party_vat_number ?? ''] : []), pdfMoney(d.taxable), pdfMoney(d.vat)]);

  const pdf = () => {
    if (!data) return;
    downloadReportPdf({
      fileName: `vat-return-${range.from}-to-${range.to}`,
      title: 'VAT return',
      company: { name: data.company.name, address: data.company.address },
      orientation: 'landscape',
      meta: [['VAT registration no.', data.settings.number], ['TIN', data.company.tin], ['Taxable period', range.label]],
      summary: [
        ['Output VAT on sales', pdfMoney(data.output.vat)],
        ['Input VAT on purchases', pdfMoney(data.input.vat)],
        [data.net >= 0 ? `VAT payable (by ${nice(data.due)})` : 'Excess carried forward', pdfMoney(Math.abs(data.net))],
      ],
      tables: [
        { heading: `Sales (output VAT ${data.settings.rate}%)`, head: ['Date', 'Journal', 'Document', 'Customer', 'Value excl. VAT', 'VAT'], numeric: [4, 5], body: docRows(data.output.documents, false), foot: ['', '', 'Total', '', pdfMoney(data.output.taxable), pdfMoney(data.output.vat)], empty: 'No VAT on sales in this period.' },
        { heading: 'Purchases (input VAT)', head: ['Date', 'Journal', 'Document', 'Supplier', 'Supplier VAT no.', 'Value excl. VAT', 'VAT'], numeric: [5, 6], body: docRows(data.input.documents, true), foot: ['', '', 'Total', '', '', pdfMoney(data.input.taxable), pdfMoney(data.input.vat)], empty: 'No input VAT in this period.' },
      ],
      notes: data.notes,
      statement: 'I declare that the information given in this return is true and complete.',
      signatures: ['Prepared by (name, signature, date)', 'Authorised signatory (name, designation, signature)'],
    });
  };

  const table = (title: string, docs: Doc[], party: string, totals: { taxable: number; vat: number }, withVatNo: boolean) => (
    <section className="rounded-lg border border-stone-200 bg-white">
      <h2 className="border-b border-stone-200 px-5 py-3 text-sm font-semibold text-stone-900">{title}</h2>
      <div className="overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead className="border-b border-stone-200 text-xs text-stone-500">
            <tr>
              <th className="px-5 py-2 text-left font-medium">Date</th>
              <th className="px-3 py-2 text-left font-medium">Document</th>
              <th className="px-3 py-2 text-left font-medium">{party}</th>
              {withVatNo && <th className="px-3 py-2 text-left font-medium">VAT no.</th>}
              <th className="px-3 py-2 text-right font-medium">Value excl. VAT</th>
              <th className="px-5 py-2 text-right font-medium">VAT</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {docs.map((d) => (
              <tr key={d.journal_id}>
                <td className="whitespace-nowrap px-5 py-2">{nice(d.date)}</td>
                <td className="px-3 py-2">
                  {d.document}: {d.reference} <span className="text-xs text-stone-400">{d.journal_no}</span>
                </td>
                <td className="px-3 py-2">{d.party ?? '—'}</td>
                {withVatNo && <td className={`px-3 py-2 ${d.party_vat_number ? '' : 'text-amber-700'}`}>{d.party_vat_number ?? 'missing'}</td>}
                <td className="px-3 py-2 text-right tabular-nums">{money(d.taxable)}</td>
                <td className="px-5 py-2 text-right tabular-nums">{money(d.vat)}</td>
              </tr>
            ))}
            {docs.length === 0 && (
              <tr>
                <td colSpan={withVatNo ? 6 : 5} className="px-5 py-6 text-center text-stone-500">Nothing in this period.</td>
              </tr>
            )}
          </tbody>
          <tfoot className="border-t-2 border-stone-900 font-semibold">
            <tr>
              <td colSpan={withVatNo ? 4 : 3} className="px-5 py-2">Total</td>
              <td className="px-3 py-2 text-right tabular-nums">{money(totals.taxable)}</td>
              <td className="px-5 py-2 text-right tabular-nums">{money(totals.vat)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );

  return (
    <div className="space-y-5">
      <div>
        <Link href="/dashboard/reports" className="text-xs text-stone-500 hover:text-stone-800">← Reports</Link>
        <h1 className="mt-1 text-xl font-semibold text-stone-900">VAT return</h1>
        <p className="mt-0.5 max-w-3xl text-sm text-stone-500">Output VAT on sales less input VAT on purchases, read from the general ledger. Every line traces to its journal.</p>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-3 rounded-lg border border-stone-200 bg-white p-4">
        <div className="flex flex-wrap items-end gap-2">
          <div className="flex gap-1.5">
            {(['monthly', 'quarterly'] as const).map((m) => (
              <button key={m} type="button" onClick={() => setMode(m)} className={`rounded-md px-3 py-1.5 text-sm ${effective === m ? 'bg-stone-900 text-white' : 'border border-stone-300 bg-white text-stone-700 hover:bg-stone-50'}`}>
                {m === 'monthly' ? 'Monthly' : 'Quarterly'}
              </button>
            ))}
          </div>
          {effective === 'monthly' ? (
            <label className="text-xs text-stone-600">
              Month
              <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="mt-1 block rounded-md border border-stone-300 px-2 py-1.5 text-sm text-stone-900" />
            </label>
          ) : (
            <label className="text-xs text-stone-600">
              Quarter
              <select value={quarter} onChange={(e) => setQuarter(e.target.value)} className="mt-1 block rounded-md border border-stone-300 px-2 py-1.5 text-sm text-stone-900">
                {quarters.map((q) => (
                  <option key={q} value={q}>{quarterRange(q).label}</option>
                ))}
              </select>
            </label>
          )}
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={!data}
            onClick={() => data && downloadCsv(`vat-return-${range.from}-to-${range.to}.csv`, [['Type', 'Date', 'Journal', 'Document', 'Reference', 'Party', 'Party VAT no.', 'Value excl. VAT', 'VAT'], ...data.output.documents.map((d) => ['Output', d.date, d.journal_no, d.document, d.reference, d.party ?? '', '', d.taxable, d.vat]), ...data.input.documents.map((d) => ['Input', d.date, d.journal_no, d.document, d.reference, d.party ?? '', d.party_vat_number ?? '', d.taxable, d.vat])])}
            className="rounded-md border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50"
          >
            Export CSV
          </button>
          <button type="button" disabled={!data} onClick={pdf} className="rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-50">
            Download PDF
          </button>
        </div>
      </div>

      {error && <p className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}

      {data && !data.settings.registered && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-900">
          This company is not VAT registered, so no VAT is charged or reported.{' '}
          <Link href="/dashboard/company-settings" className="font-medium underline">Turn VAT on in Company settings</Link> if the business registers.
        </div>
      )}

      {loading && !data ? (
        <div className="rounded-lg border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">Preparing the return…</div>
      ) : !data ? null : (
        <>
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-stone-200 bg-stone-200 text-sm md:grid-cols-4">
            <div className="bg-white px-4 py-3">
              <dt className="text-xs text-stone-500">Output VAT on sales</dt>
              <dd className="mt-0.5 text-lg font-semibold tabular-nums">{money(data.output.vat)}</dd>
            </div>
            <div className="bg-white px-4 py-3">
              <dt className="text-xs text-stone-500">Input VAT on purchases</dt>
              <dd className="mt-0.5 text-lg font-semibold tabular-nums">{money(data.input.vat)}</dd>
            </div>
            <div className="bg-white px-4 py-3">
              <dt className="text-xs text-stone-500">{data.net >= 0 ? 'VAT payable' : 'Excess carried forward'}</dt>
              <dd className={`mt-0.5 text-lg font-semibold tabular-nums ${data.net > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>{money(Math.abs(data.net))}</dd>
              {data.net > 0 && <dd className="text-xs text-stone-500">pay by {nice(data.due)}</dd>}
            </div>
            <div className="bg-white px-4 py-3">
              <dt className="text-xs text-stone-500">VAT owed per ledger at {nice(data.to)}</dt>
              <dd className="mt-0.5 text-lg font-semibold tabular-nums">{money(data.balance_owed)}</dd>
              <dd className="text-xs text-stone-500">after VAT payments journalled</dd>
            </div>
          </dl>
          {data.settings.registered && (
            <p className="text-xs text-stone-500">
              {range.label} · VAT no. {data.settings.number || '—'} · rate {data.settings.rate}% · {data.settings.filing_period} returns
            </p>
          )}
          {table(`Sales — output VAT`, data.output.documents, 'Customer', data.output, false)}
          {table('Purchases — input VAT', data.input.documents, 'Supplier', data.input, true)}
          <div className="space-y-1.5">
            {data.notes.map((n, i) => (
              <p key={i} className="text-xs text-stone-500">{n}</p>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
