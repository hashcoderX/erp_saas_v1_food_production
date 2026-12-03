'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createApiClient } from '@/lib/apiClient';

type Band = { key: string; label: string };
type Doc = {
  type: string;
  number: string;
  date: string;
  due_date: string | null;
  amount: number;
  paid: number;
  balance: number;
  days: number;
  band: string;
  overdue: boolean;
  awaiting_approval?: number;
};
type Party = {
  key: string;
  name: string;
  code: string | null;
  phone: string | null;
  bands: Record<string, number>;
  total: number;
  oldest_days: number;
  awaiting_approval: number;
  documents: Doc[];
};
type Report = {
  as_of: string;
  bands: Band[];
  parties: Party[];
  totals: Record<string, number>;
  band_share: Record<string, number>;
  over_90: number;
  past_due_date: number;
  document_count: number;
  awaiting_approval?: number;
  notes: string[];
};

const money = (v: number) => Number(v || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const nice = (s: string) => new Date(`${s.slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
// Older bands get stronger colours so risk stands out at a glance.
const bandTone = ['bg-emerald-500', 'bg-lime-500', 'bg-amber-500', 'bg-orange-500', 'bg-rose-600'];
/** Excel would run a cell starting with = + - @ as a formula (CSV injection). */
const csvCell = (v: unknown) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

export default function AgedReport({ kind }: { kind: 'receivables' | 'payables' }) {
  const router = useRouter();
  const isAR = kind === 'receivables';
  const [token, setToken] = useState('');
  const [asOf, setAsOf] = useState(today());
  const [data, setData] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    const stored = localStorage.getItem('token');
    if (!stored) {
      router.push('/');
      return;
    }
    setToken(stored);
  }, [router]);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      setLoading(true);
      setError('');
      const res = await createApiClient(token).get(`/accounts/reports/aged-${kind}`, { params: { as_of: asOf } });
      setData(res.data?.data || null);
    } catch (e) {
      const msg = (e as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(msg || 'The report could not be loaded.');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [token, kind, asOf]);

  useEffect(() => {
    load();
  }, [load]);

  const parties = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.parties || []).filter((p) => !q || `${p.name} ${p.code || ''} ${p.phone || ''}`.toLowerCase().includes(q));
  }, [data, search]);

  const exportCsv = () => {
    if (!data) return;
    const head = [isAR ? 'Customer' : 'Supplier', 'Code', 'Phone', ...data.bands.map((b) => b.label), 'Total', 'Oldest (days)'];
    if (!isAR) head.push('Awaiting approval');
    const rows = parties.map((p) => {
      const r: unknown[] = [p.name, p.code, p.phone, ...data.bands.map((b) => p.bands[b.key].toFixed(2)), p.total.toFixed(2), p.oldest_days];
      if (!isAR) r.push(p.awaiting_approval.toFixed(2));
      return r;
    });
    rows.push(['Total', '', '', ...data.bands.map((b) => data.totals[b.key].toFixed(2)), data.totals.total.toFixed(2), '']);
    const csv = [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `aged-${kind}-${data.as_of}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!token) return <PageSkeleton />;

  const title = isAR ? 'Aged Receivables' : 'Aged Payables';
  const partyWord = isAR ? 'customer' : 'supplier';

  return (
    <div className="space-y-5">
      <style>{`@media print { .no-print { display: none !important; } body { background: #fff; } }`}</style>

      <div className="no-print flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/dashboard/reports" className="text-xs text-stone-500 hover:text-stone-800">
            ← Reports
          </Link>
          <h1 className="mt-1 text-xl font-semibold text-stone-900">{title}</h1>
          <p className="mt-0.5 text-sm text-stone-500">
            {isAR
              ? 'What each customer still owes, grouped by how old the invoice is. Older amounts are harder to collect.'
              : 'What the business still owes each supplier, grouped by how old the GRN is. Use it to plan payments.'}
          </p>
        </div>
        <div className="flex items-end gap-2">
          <label className="text-xs text-stone-600">
            As of
            <input type="date" value={asOf} max={today()} onChange={(e) => setAsOf(e.target.value)} className="mt-1 block rounded-md border border-stone-300 px-2 py-1.5 text-sm text-stone-900" />
          </label>
          <button type="button" onClick={exportCsv} disabled={!data} className="rounded-md border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50">
            Export CSV
          </button>
          <button type="button" onClick={() => window.print()} disabled={!data} className="rounded-md border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50">
            Print
          </button>
        </div>
      </div>

      {error && <p className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}

      {loading && !data ? (
        <div className="rounded-lg border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">Working out balances…</div>
      ) : data ? (
        <>
          {/* Headline figures */}
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-stone-200 bg-stone-200 md:grid-cols-4">
            <div className="bg-white px-4 py-3">
              <dt className="text-xs text-stone-500">{isAR ? 'Total owed to you' : 'Total you owe'}</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums">{money(data.totals.total)}</dd>
              <dd className="text-xs text-stone-500">
                {data.parties.length} {partyWord}
                {data.parties.length === 1 ? '' : 's'} · {data.document_count} {isAR ? 'invoice' : 'GRN'}
                {data.document_count === 1 ? '' : 's'}
              </dd>
            </div>
            <div className="bg-white px-4 py-3">
              <dt className="text-xs text-stone-500">Over 90 days</dt>
              <dd className={`mt-1 text-lg font-semibold tabular-nums ${data.over_90 > 0 ? 'text-rose-700' : ''}`}>{money(data.over_90)}</dd>
              <dd className="text-xs text-stone-500">{data.totals.total ? `${((data.over_90 / data.totals.total) * 100).toFixed(1)}% of the total` : '—'}</dd>
            </div>
            <div className="bg-white px-4 py-3">
              <dt className="text-xs text-stone-500">{isAR ? 'Past the due date' : 'Awaiting approval'}</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums">{money(isAR ? data.past_due_date : data.awaiting_approval || 0)}</dd>
              <dd className="text-xs text-stone-500">{isAR ? 'invoices with a due date that has passed' : 'payments raised, not yet approved'}</dd>
            </div>
            <div className="bg-white px-4 py-3">
              <dt className="text-xs text-stone-500">As of</dt>
              <dd className="mt-1 text-lg font-semibold">{nice(data.as_of)}</dd>
              <dd className="text-xs text-stone-500">ages counted to this date</dd>
            </div>
          </dl>

          {/* Age mix */}
          {data.totals.total > 0 && (
            <div className="rounded-lg border border-stone-200 bg-white px-5 py-4">
              <div className="flex h-3 overflow-hidden rounded-full bg-stone-100" aria-hidden="true">
                {data.bands.map((b, i) => (
                  <span key={b.key} className={bandTone[i]} style={{ width: `${data.band_share[b.key]}%` }} />
                ))}
              </div>
              <div className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
                {data.bands.map((b, i) => (
                  <div key={b.key}>
                    <p className="flex items-center gap-1.5 text-xs text-stone-500">
                      <span className={`h-2 w-2 rounded-full ${bandTone[i]}`} aria-hidden="true" />
                      {b.label}
                    </p>
                    <p className="font-semibold tabular-nums">{money(data.totals[b.key])}</p>
                    <p className="text-xs text-stone-500">{data.band_share[b.key]}%</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {data.notes.length > 0 && (
            <div className="no-print space-y-2">
              {data.notes.map((n, i) => (
                <p key={i} className="rounded-md border border-stone-200 bg-stone-50 px-4 py-2.5 text-sm text-stone-700">
                  {n}
                </p>
              ))}
            </div>
          )}

          {/* By party */}
          <div className="overflow-hidden rounded-lg border border-stone-200 bg-white">
            <div className="no-print flex items-center justify-between gap-3 border-b border-stone-200 px-4 py-3">
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Find a ${partyWord}`}
                className="w-full max-w-xs rounded-md border border-stone-300 px-3 py-1.5 text-sm"
              />
              <span className="text-xs text-stone-500">Click a row to see its {isAR ? 'invoices' : 'GRNs'}</span>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="border-b border-stone-200 bg-stone-50 text-xs text-stone-500">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-medium">{isAR ? 'Customer' : 'Supplier'}</th>
                    {data.bands.map((b) => (
                      <th key={b.key} className="px-3 py-2.5 text-right font-medium">
                        {b.label}
                      </th>
                    ))}
                    <th className="px-4 py-2.5 text-right font-medium">Total</th>
                    {!isAR && <th className="px-3 py-2.5 text-right font-medium">Awaiting approval</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {parties.length === 0 ? (
                    <tr>
                      <td colSpan={data.bands.length + (isAR ? 2 : 3)} className="px-4 py-10 text-center text-stone-500">
                        {data.parties.length === 0 ? (isAR ? 'No customer owes anything on this date.' : 'Nothing is owed to suppliers on this date.') : 'No match.'}
                      </td>
                    </tr>
                  ) : (
                    parties.map((p) => {
                      const expanded = open === p.key;
                      return (
                        <Fragment key={p.key}>
                          <tr
                            onClick={() => setOpen(expanded ? null : p.key)}
                            onKeyDown={(e) => e.key === 'Enter' && setOpen(expanded ? null : p.key)}
                            tabIndex={0}
                            className="cursor-pointer hover:bg-stone-50 focus:bg-stone-50 focus:outline-none"
                          >
                            <td className="px-4 py-2.5">
                              <span className="font-medium text-stone-900">{p.name}</span>
                              <span className="block text-xs text-stone-500">
                                {[p.code, p.phone, `oldest ${p.oldest_days} day${p.oldest_days === 1 ? '' : 's'}`].filter(Boolean).join(' · ')}
                              </span>
                            </td>
                            {data.bands.map((b, i) => (
                              <td key={b.key} className={`px-3 py-2.5 text-right tabular-nums ${p.bands[b.key] ? (i >= 3 ? 'font-medium text-rose-700' : 'text-stone-800') : 'text-stone-300'}`}>
                                {p.bands[b.key] ? money(p.bands[b.key]) : '—'}
                              </td>
                            ))}
                            <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{money(p.total)}</td>
                            {!isAR && <td className="px-3 py-2.5 text-right tabular-nums text-amber-700">{p.awaiting_approval ? money(p.awaiting_approval) : '—'}</td>}
                          </tr>
                          {expanded && (
                            <tr className="bg-stone-50">
                              <td colSpan={data.bands.length + (isAR ? 2 : 3)} className="px-4 py-3">
                                <table className="w-full text-xs">
                                  <thead className="text-stone-500">
                                    <tr>
                                      <th className="py-1 text-left font-medium">{isAR ? 'Document' : 'GRN'}</th>
                                      <th className="py-1 text-left font-medium">Date</th>
                                      {isAR && <th className="py-1 text-left font-medium">Due</th>}
                                      <th className="py-1 text-right font-medium">Age</th>
                                      <th className="py-1 text-right font-medium">Amount</th>
                                      <th className="py-1 text-right font-medium">Paid</th>
                                      <th className="py-1 text-right font-medium">Balance</th>
                                      {!isAR && <th className="py-1 text-right font-medium">Awaiting approval</th>}
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-stone-200">
                                    {p.documents.map((d) => (
                                      <tr key={`${d.type}-${d.number}`}>
                                        <td className="py-1.5">
                                          {d.number}
                                          {d.type !== 'Invoice' && d.type !== 'GRN' && <span className="ml-1 text-stone-500">({d.type})</span>}
                                        </td>
                                        <td className="py-1.5">{nice(d.date)}</td>
                                        {isAR && <td className={`py-1.5 ${d.overdue ? 'font-medium text-rose-700' : ''}`}>{d.due_date ? nice(d.due_date) + (d.overdue ? ' · overdue' : '') : '—'}</td>}
                                        <td className="py-1.5 text-right tabular-nums">{d.days} days</td>
                                        <td className="py-1.5 text-right tabular-nums">{money(d.amount)}</td>
                                        <td className="py-1.5 text-right tabular-nums">{money(d.paid)}</td>
                                        <td className="py-1.5 text-right font-medium tabular-nums">{money(d.balance)}</td>
                                        {!isAR && <td className="py-1.5 text-right tabular-nums text-amber-700">{d.awaiting_approval ? money(d.awaiting_approval) : '—'}</td>}
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })
                  )}
                </tbody>
                {parties.length > 0 && (
                  <tfoot className="border-t border-stone-300 bg-stone-50 font-semibold">
                    <tr>
                      <td className="px-4 py-2.5">Total</td>
                      {data.bands.map((b) => (
                        <td key={b.key} className="px-3 py-2.5 text-right tabular-nums">
                          {money(data.totals[b.key])}
                        </td>
                      ))}
                      <td className="px-4 py-2.5 text-right tabular-nums">{money(data.totals.total)}</td>
                      {!isAR && <td className="px-3 py-2.5 text-right tabular-nums text-amber-700">{money(data.awaiting_approval || 0)}</td>}
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
          <p className="text-xs text-stone-400">
            Age is counted from the {isAR ? 'invoice' : 'GRN received'} date to the as-of date. Balances are as recorded today; payments and returns already entered are taken off.
          </p>
        </>
      ) : null}
    </div>
  );
}
