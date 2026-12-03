'use client';

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import type { AxiosInstance } from 'axios';
import { downloadReportPdf, pdfMoney } from '@/app/dashboard/reports/_lib/reportPdf';
import { downloadCsv, periodPresets } from '@/app/dashboard/reports/_lib/usePeriodReport';
import { TYPE_LABEL, amount, btn, errorText, input, label, money, nice, type AccountType, type TrialBalance } from '../_lib';

const ORDER: AccountType[] = ['asset', 'liability', 'equity', 'income', 'expense'];

export default function TrialBalanceView({ api, company, onAccount }: {
  api: AxiosInstance;
  company?: { name?: string | null; address?: string | null };
  onAccount: (id: number, from: string, to: string) => void;
}) {
  const presets = useMemo(() => periodPresets(), []);
  const [preset, setPreset] = useState('this-month');
  const [from, setFrom] = useState(presets[0].from);
  const [to, setTo] = useState(presets[0].to);
  const [data, setData] = useState<TrialBalance | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showZero, setShowZero] = useState(false);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const r = await api.get('/ledger/trial-balance', { params: { from, to } });
      setData(r.data.data);
    } catch (e) {
      setError(errorText(e, 'The trial balance could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, [api, from, to]);

  useEffect(() => {
    load();
  }, [load]);

  const rows = useMemo(() => (data?.accounts || []).filter((a) => showZero || Math.abs(a.closing_debit - a.closing_credit) > 0.004 || a.debit > 0 || a.credit > 0), [data, showZero]);
  const failed = (data?.checks || []).filter((c) => !c.ok);

  const pdf = () => {
    if (!data) return;
    downloadReportPdf({
      fileName: `trial-balance-${from}-to-${to}`,
      title: 'Trial balance',
      company,
      orientation: 'landscape',
      meta: [['Period', `${nice(from)} - ${nice(to)}`], ['Status', data.balanced ? 'Balanced' : 'NOT BALANCED']],
      summary: [['Income', pdfMoney(data.profit.income)], ['Expenses', pdfMoney(data.profit.expenses)], [data.profit.net >= 0 ? 'Net profit' : 'Net loss', pdfMoney(Math.abs(data.profit.net))]],
      tables: [
        {
          head: ['Code', 'Account', 'Opening Dr', 'Opening Cr', 'Debits', 'Credits', 'Closing Dr', 'Closing Cr'],
          numeric: [2, 3, 4, 5, 6, 7],
          body: rows.map((a) => [a.code, a.name, amount(a.opening_debit), amount(a.opening_credit), amount(a.debit), amount(a.credit), amount(a.closing_debit), amount(a.closing_credit)]),
          foot: ['', 'Total', pdfMoney(data.totals.opening_debit), pdfMoney(data.totals.opening_credit), pdfMoney(data.totals.debit), pdfMoney(data.totals.credit), pdfMoney(data.totals.closing_debit), pdfMoney(data.totals.closing_credit)],
        },
        {
          heading: 'Control checks',
          head: ['Check', 'Ledger', 'App', 'Difference', 'Result'],
          numeric: [1, 2, 3],
          body: data.checks.map((c) => [c.label, pdfMoney(c.ledger), c.app === null ? '-' : pdfMoney(c.app), c.difference === null ? '-' : pdfMoney(c.difference), c.ok ? 'OK' : 'Check']),
        },
      ],
      signatures: ['Prepared by (name, signature, date)', 'Reviewed by (name, signature, date)'],
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-lg border border-stone-200 bg-white p-4">
        <div className="flex flex-wrap items-end gap-2">
          <div className="flex flex-wrap gap-1.5">
            {presets.map((p) => (
              <button key={p.key} type="button" onClick={() => { setPreset(p.key); setFrom(p.from); setTo(p.to); }} className={`rounded-md px-3 py-1.5 text-sm ${preset === p.key ? 'bg-stone-900 text-white' : 'border border-stone-300 bg-white text-stone-700 hover:bg-stone-50'}`}>
                {p.label}
              </button>
            ))}
          </div>
          <label>
            <span className={label}>From</span>
            <input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPreset('custom'); }} className={`mt-1 ${input}`} />
          </label>
          <label>
            <span className={label}>To</span>
            <input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPreset('custom'); }} className={`mt-1 ${input}`} />
          </label>
        </div>
        <div className="flex gap-2">
          <button type="button" className={btn} disabled={!data} onClick={() => data && downloadCsv(`trial-balance-${from}-to-${to}.csv`, [['Code', 'Account', 'Type', 'Opening Dr', 'Opening Cr', 'Debits', 'Credits', 'Closing Dr', 'Closing Cr'], ...rows.map((a) => [a.code, a.name, a.type, a.opening_debit, a.opening_credit, a.debit, a.credit, a.closing_debit, a.closing_credit])])}>
            Export CSV
          </button>
          <button type="button" className={btn} disabled={!data} onClick={pdf}>
            Download PDF
          </button>
        </div>
      </div>

      {error && <p className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
      {data && data.sync_errors.length > 0 && (
        <div className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <p className="font-medium">{data.sync_errors.length} document(s) could not be posted:</p>
          <ul className="mt-1 list-disc pl-5 text-xs">
            {data.sync_errors.slice(0, 8).map((e, i) => (
              <li key={i}>{e.source} #{e.id}: {e.message}</li>
            ))}
          </ul>
        </div>
      )}

      {loading && !data ? (
        <div className="rounded-lg border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">Bringing the ledger up to date…</div>
      ) : !data ? null : (
        <>
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-stone-200 bg-stone-200 text-sm md:grid-cols-4">
            <div className="bg-white px-4 py-3">
              <dt className="text-xs text-stone-500">Ledger</dt>
              <dd className={`mt-0.5 text-lg font-semibold ${data.balanced ? 'text-emerald-700' : 'text-rose-700'}`}>{data.balanced ? 'Balanced' : 'Not balanced'}</dd>
              <dd className="text-xs text-stone-500">Debits = credits {money(data.totals.closing_debit)}</dd>
            </div>
            <div className="bg-white px-4 py-3">
              <dt className="text-xs text-stone-500">Income in the period</dt>
              <dd className="mt-0.5 text-lg font-semibold tabular-nums">{money(data.profit.income)}</dd>
            </div>
            <div className="bg-white px-4 py-3">
              <dt className="text-xs text-stone-500">Expenses in the period</dt>
              <dd className="mt-0.5 text-lg font-semibold tabular-nums">{money(data.profit.expenses)}</dd>
            </div>
            <div className="bg-white px-4 py-3">
              <dt className="text-xs text-stone-500">{data.profit.net >= 0 ? 'Net profit' : 'Net loss'}</dt>
              <dd className={`mt-0.5 text-lg font-semibold tabular-nums ${data.profit.net >= 0 ? 'text-stone-900' : 'text-rose-700'}`}>{money(Math.abs(data.profit.net))}</dd>
            </div>
          </dl>

          <section className="rounded-lg border border-stone-200 bg-white">
            <div className="flex items-center justify-between border-b border-stone-200 px-5 py-3">
              <p className="text-sm text-stone-600">Click an account to see every entry behind its balance.</p>
              <label className="flex items-center gap-2 text-xs text-stone-600">
                <input type="checkbox" checked={showZero} onChange={(e) => setShowZero(e.target.checked)} /> Show accounts with no balance
              </label>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="border-b border-stone-300 text-xs text-stone-500">
                  <tr>
                    <th className="px-5 py-2 text-left font-medium" rowSpan={2}>Account</th>
                    <th className="px-2 pt-2 text-center font-medium" colSpan={2}>Opening</th>
                    <th className="px-2 pt-2 text-center font-medium" colSpan={2}>Movement</th>
                    <th className="px-5 pt-2 text-center font-medium" colSpan={2}>Closing</th>
                  </tr>
                  <tr>
                    {['Debit', 'Credit', 'Debit', 'Credit', 'Debit', 'Credit'].map((h, i) => (
                      <th key={i} className={`py-1.5 text-right font-medium ${i === 5 ? 'pr-5 pl-2' : 'px-2'}`}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {ORDER.map((type) => {
                    const group = rows.filter((r) => r.type === type);
                    if (!group.length) return null;
                    return (
                      <Fragment key={type}>
                        <tr className="bg-stone-50">
                          <td colSpan={7} className="px-5 py-1.5 text-xs font-semibold uppercase tracking-wide text-stone-500">{TYPE_LABEL[type]}</td>
                        </tr>
                        {group.map((a) => (
                          <tr key={a.id} onClick={() => onAccount(a.id, from, to)} className="cursor-pointer border-b border-stone-100 hover:bg-stone-50">
                            <td className="px-5 py-2">
                              <span className="mr-2 text-xs text-stone-400">{a.code}</span>
                              {a.name}
                            </td>
                            <td className="px-2 py-2 text-right tabular-nums text-stone-500">{amount(a.opening_debit)}</td>
                            <td className="px-2 py-2 text-right tabular-nums text-stone-500">{amount(a.opening_credit)}</td>
                            <td className="px-2 py-2 text-right tabular-nums">{amount(a.debit)}</td>
                            <td className="px-2 py-2 text-right tabular-nums">{amount(a.credit)}</td>
                            <td className="px-2 py-2 text-right font-medium tabular-nums">{amount(a.closing_debit)}</td>
                            <td className="py-2 pr-5 pl-2 text-right font-medium tabular-nums">{amount(a.closing_credit)}</td>
                          </tr>
                        ))}
                      </Fragment>
                    );
                  })}
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-5 py-8 text-center text-stone-500">Nothing posted yet.</td>
                    </tr>
                  )}
                </tbody>
                <tfoot className="border-t-2 border-stone-900 font-semibold">
                  <tr>
                    <td className="px-5 py-2">Total</td>
                    <td className="px-2 py-2 text-right tabular-nums">{money(data.totals.opening_debit)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{money(data.totals.opening_credit)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{money(data.totals.debit)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{money(data.totals.credit)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{money(data.totals.closing_debit)}</td>
                    <td className="py-2 pr-5 pl-2 text-right tabular-nums">{money(data.totals.closing_credit)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>

          <section className="rounded-lg border border-stone-200 bg-white px-5 py-4">
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold text-stone-900">Control checks</h2>
              <p className="text-xs text-stone-500">{failed.length ? `${failed.length} to look at` : 'All agree'} · as at {nice(to)}</p>
            </div>
            <ul className="divide-y divide-stone-100 text-sm">
              {data.checks.map((c, i) => (
                <li key={i} className="grid gap-1 py-2.5 sm:grid-cols-[1fr_auto]">
                  <div>
                    <p className="flex items-center gap-2">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${c.ok ? 'bg-emerald-600' : 'bg-amber-500'}`} />
                      <span className="text-stone-900">{c.label}</span>
                    </p>
                    {!c.ok && <p className="ml-4 mt-0.5 text-xs text-stone-500">{c.hint}</p>}
                  </div>
                  <p className="ml-4 text-right text-xs tabular-nums text-stone-600 sm:ml-0">
                    Ledger {money(c.ledger)}
                    {c.app !== null && <> · app {money(c.app)}</>}
                    {c.difference !== null && Math.abs(c.difference) > 0.004 && <span className="ml-1 font-medium text-amber-800">· difference {money(c.difference)}</span>}
                  </p>
                </li>
              ))}
            </ul>
          </section>
          <p className="text-xs text-stone-500">
            The ledger posts every document automatically (and again every five minutes). {data.sync ? `Last brought up to date ${new Date(data.sync.replace(' ', 'T')).toLocaleString('en-GB')}.` : ''}
          </p>
        </>
      )}
    </div>
  );
}
