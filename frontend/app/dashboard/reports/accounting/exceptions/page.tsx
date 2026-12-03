'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useMemo, useState } from 'react';
import PeriodBar from '../../_components/PeriodBar';
import { downloadCsv, nice, usePeriodReport } from '../../_lib/usePeriodReport';
import { downloadReportPdf } from '../../_lib/reportPdf';

type Severity = 'high' | 'medium' | 'low';
type Change = { field: string; before: string | number | boolean | null; after: string | number | boolean | null; changed: boolean };
type Item = {
  id: string;
  at: string;
  category: string;
  severity: Severity;
  label: string;
  summary: string;
  user: string | null;
  subject: { type: string; id: number | null; label: string } | null;
  reason: string | null;
  changes: Change[];
  ip: string | null;
  flags: string[];
  out_of_hours: boolean;
};
type Report = {
  company: { name: string; address: string };
  from: string;
  to: string;
  totals: { items: number; out_of_hours: number; high: number; medium: number; low: number };
  by_category: { category: string; count: number; high: number }[];
  by_user: { user: string; count: number; high: number; out_of_hours: number }[];
  items: Item[];
  notes: string[];
};

const SEVERITY: Record<Severity, { label: string; dot: string; text: string }> = {
  high: { label: 'High', dot: 'bg-rose-600', text: 'text-rose-700' },
  medium: { label: 'Medium', dot: 'bg-amber-500', text: 'text-amber-800' },
  low: { label: 'Low', dot: 'bg-stone-400', text: 'text-stone-600' },
};

const when = (s: string) => new Date(s.replace(' ', 'T')).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const fieldName = (f: string) => f.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const show = (v: Change['before']) => (v === null || v === '' ? '—' : String(v));

export default function ExceptionsReportPage() {
  const r = usePeriodReport<Report>('/accounts/reports/exceptions');
  const [severity, setSeverity] = useState<Severity | 'all'>('all');
  const [category, setCategory] = useState('all');
  const [user, setUser] = useState('all');
  const [offHoursOnly, setOffHoursOnly] = useState(false);
  const [open, setOpen] = useState<Item | null>(null);

  const data = r.data;
  const items = useMemo(
    () =>
      (data?.items || []).filter(
        (i) =>
          (severity === 'all' || i.severity === severity) &&
          (category === 'all' || i.category === category) &&
          (user === 'all' || (i.user || 'Not signed in / outside the app') === user) &&
          (!offHoursOnly || i.out_of_hours),
      ),
    [data, severity, category, user, offHoursOnly],
  );

  if (!r.token) return <PageSkeleton />;

  const exportCsv = () => {
    if (!data) return;
    downloadCsv(`exceptions-${r.from}-to-${r.to}.csv`, [
      ['When', 'Severity', 'Category', 'Exception', 'Details', 'By', 'Record', 'Reason given', 'Flags', 'IP address'],
      ...items.map((i) => [i.at, SEVERITY[i.severity].label, i.category, i.label, i.summary, i.user || '', i.subject?.label || '', i.reason || '', i.flags.join('; '), i.ip || '']),
    ]);
  };

  const filtered = severity !== 'all' || category !== 'all' || user !== 'all' || offHoursOnly;

  const exportPdf = () => {
    if (!data) return;
    const filterText = [
      severity !== 'all' && `${SEVERITY[severity].label} only`,
      category !== 'all' && category,
      user !== 'all' && `by ${user}`,
      offHoursOnly && 'out of hours only',
    ].filter(Boolean).join(', ');
    downloadReportPdf({
      fileName: `exceptions-${r.from}-to-${r.to}`,
      title: 'Exceptions report',
      company: data.company,
      orientation: 'landscape',
      meta: [['Period', `${nice(r.from)} - ${nice(r.to)}`], ['Showing', filterText || 'All exceptions']],
      summary: [['High', String(data.totals.high)], ['Medium', String(data.totals.medium)], ['Low', String(data.totals.low)], ['Out of hours', String(data.totals.out_of_hours)]],
      tables: [
        {
          heading: 'Exceptions',
          head: ['When', 'Severity', 'Exception', 'Details', 'By', 'Reason given'],
          body: items.map((i) => [
            when(i.at),
            SEVERITY[i.severity].label,
            `${i.label}\n${i.category}${i.flags.length ? `\n${i.flags.join(' · ')}` : ''}`,
            i.summary + (i.subject ? `\nRecord: ${i.subject.label}` : ''),
            i.user || 'No user',
            i.reason || '-',
          ]),
          empty: 'No exceptions in this period.',
        },
        ...(filtered || !data.by_user.length ? [] : [{
          heading: 'By person',
          head: ['Person', 'Exceptions', 'High', 'Out of hours'],
          numeric: [1, 2, 3],
          body: data.by_user.map((u) => [u.user, u.count, u.high, u.out_of_hours]),
        }]),
      ],
      notes: data.notes,
      signatures: ['Reviewed by (name, signature, date)', 'Follow-up agreed with'],
    });
  };
  const select = 'mt-1 block rounded-md border border-stone-300 bg-white px-2 py-1.5 text-sm text-stone-900';

  return (
    <div className="space-y-5">
      <style>{`@media print { .no-print { display: none !important; } body { background: #fff; } }`}</style>
      <PeriodBar
        title="Exceptions report"
        subtitle="Everything that broke the normal flow: deleted money records, stock shortfalls, reversed approvals, bank balances changed by hand. Review each one and follow up."
        presets={r.presets}
        preset={r.preset}
        from={r.from}
        to={r.to}
        onPreset={r.choose}
        onFrom={r.setFrom}
        onTo={r.setTo}
        actions={
          <>
            <button type="button" onClick={exportCsv} disabled={!data} className="rounded-md border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50">
              Export CSV
            </button>
            <button type="button" onClick={exportPdf} disabled={!data} className="rounded-md border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50">
              Download PDF
            </button>
          </>
        }
      />

      {r.error && <p className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{r.error}</p>}

      {r.loading && !data ? (
        <div className="rounded-lg border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">Reading the audit log…</div>
      ) : !data ? null : (
        <>
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-stone-200 bg-stone-200 text-sm md:grid-cols-4">
            {(['high', 'medium', 'low'] as Severity[]).map((s) => (
              <button key={s} type="button" onClick={() => setSeverity(severity === s ? 'all' : s)} className={`bg-white px-4 py-3 text-left hover:bg-stone-50 ${severity === s ? 'ring-2 ring-inset ring-stone-900' : ''}`}>
                <dt className="flex items-center gap-1.5 text-xs text-stone-500"><span className={`h-2 w-2 rounded-full ${SEVERITY[s].dot}`} />{SEVERITY[s].label}</dt>
                <dd className={`mt-0.5 text-2xl font-semibold tabular-nums ${data.totals[s] ? SEVERITY[s].text : 'text-stone-300'}`}>{data.totals[s]}</dd>
              </button>
            ))}
            <button type="button" onClick={() => setOffHoursOnly(!offHoursOnly)} className={`bg-white px-4 py-3 text-left hover:bg-stone-50 ${offHoursOnly ? 'ring-2 ring-inset ring-stone-900' : ''}`}>
              <dt className="text-xs text-stone-500">Out of hours</dt>
              <dd className={`mt-0.5 text-2xl font-semibold tabular-nums ${data.totals.out_of_hours ? 'text-stone-900' : 'text-stone-300'}`}>{data.totals.out_of_hours}</dd>
            </button>
          </dl>

          {data.totals.items === 0 ? (
            <div className="rounded-lg border border-stone-200 bg-white p-8 text-center">
              <p className="text-sm font-medium text-stone-800">No exceptions in this period.</p>
              <p className="mt-1 text-xs text-stone-500">Nothing was deleted, reversed or changed outside the normal flow.</p>
            </div>
          ) : (
            <>
              <div className="grid gap-4 md:grid-cols-2">
                <section className="rounded-lg border border-stone-200 bg-white px-5 py-4">
                  <h2 className="mb-2 text-sm font-semibold text-stone-900">By type</h2>
                  <ul className="divide-y divide-stone-100 text-sm">
                    {data.by_category.map((c) => (
                      <li key={c.category}>
                        <button type="button" onClick={() => setCategory(category === c.category ? 'all' : c.category)} className={`flex w-full items-center justify-between py-1.5 text-left hover:text-stone-900 ${category === c.category ? 'font-semibold text-stone-900' : 'text-stone-700'}`}>
                          <span>{c.category}</span>
                          <span className="tabular-nums">{c.count}{c.high > 0 && <span className="ml-2 text-xs text-rose-700">{c.high} high</span>}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
                <section className="rounded-lg border border-stone-200 bg-white px-5 py-4">
                  <h2 className="mb-2 text-sm font-semibold text-stone-900">By person</h2>
                  <ul className="divide-y divide-stone-100 text-sm">
                    {data.by_user.map((u) => (
                      <li key={u.user}>
                        <button type="button" onClick={() => setUser(user === u.user ? 'all' : u.user)} className={`flex w-full items-center justify-between py-1.5 text-left hover:text-stone-900 ${user === u.user ? 'font-semibold text-stone-900' : 'text-stone-700'}`}>
                          <span>{u.user}</span>
                          <span className="tabular-nums">
                            {u.count}
                            {u.high > 0 && <span className="ml-2 text-xs text-rose-700">{u.high} high</span>}
                            {u.out_of_hours > 0 && <span className="ml-2 text-xs text-stone-500">{u.out_of_hours} out of hours</span>}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              </div>

              <section className="rounded-lg border border-stone-200 bg-white">
                <div className="no-print flex flex-wrap items-end justify-between gap-3 border-b border-stone-200 px-5 py-3">
                  <p className="text-sm text-stone-600">
                    {items.length} of {data.totals.items} exception{data.totals.items === 1 ? '' : 's'}
                    {filtered && (
                      <button type="button" onClick={() => { setSeverity('all'); setCategory('all'); setUser('all'); setOffHoursOnly(false); }} className="ml-3 text-xs text-stone-500 underline hover:text-stone-800">
                        Clear filters
                      </button>
                    )}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <label className="text-xs text-stone-600">
                      Severity
                      <select value={severity} onChange={(e) => setSeverity(e.target.value as Severity | 'all')} className={select}>
                        <option value="all">All</option>
                        <option value="high">High</option>
                        <option value="medium">Medium</option>
                        <option value="low">Low</option>
                      </select>
                    </label>
                    <label className="text-xs text-stone-600">
                      Type
                      <select value={category} onChange={(e) => setCategory(e.target.value)} className={select}>
                        <option value="all">All</option>
                        {data.by_category.map((c) => <option key={c.category} value={c.category}>{c.category}</option>)}
                      </select>
                    </label>
                    <label className="text-xs text-stone-600">
                      Person
                      <select value={user} onChange={(e) => setUser(e.target.value)} className={select}>
                        <option value="all">All</option>
                        {data.by_user.map((u) => <option key={u.user} value={u.user}>{u.user}</option>)}
                      </select>
                    </label>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="min-w-full text-sm">
                    <thead className="border-b border-stone-200 text-xs text-stone-500">
                      <tr>
                        <th className="px-5 py-2 text-left font-medium">When</th>
                        <th className="px-3 py-2 text-left font-medium">Exception</th>
                        <th className="px-3 py-2 text-left font-medium">Details</th>
                        <th className="px-3 py-2 text-left font-medium">By</th>
                        <th className="px-5 py-2 text-left font-medium">Reason given</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {items.length === 0 ? (
                        <tr><td colSpan={5} className="px-5 py-8 text-center text-stone-500">Nothing matches these filters.</td></tr>
                      ) : (
                        items.map((i) => (
                          <tr key={i.id} onClick={() => setOpen(i)} className="cursor-pointer align-top hover:bg-stone-50">
                            <td className="whitespace-nowrap px-5 py-2.5 text-stone-700">{when(i.at)}</td>
                            <td className="px-3 py-2.5">
                              <span className="flex items-center gap-1.5 font-medium text-stone-900"><span className={`h-2 w-2 shrink-0 rounded-full ${SEVERITY[i.severity].dot}`} title={SEVERITY[i.severity].label} />{i.label}</span>
                              <span className="text-xs text-stone-500">{i.category}</span>
                              {i.flags.length > 0 && <span className="block text-xs text-amber-800">{i.flags.join(' · ')}</span>}
                            </td>
                            <td className="max-w-md px-3 py-2.5 text-stone-700">{i.summary}</td>
                            <td className="whitespace-nowrap px-3 py-2.5 text-stone-700">{i.user || <span className="text-rose-700">no user</span>}</td>
                            <td className="max-w-xs px-5 py-2.5 text-stone-600">{i.reason || '—'}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}

          <div className="space-y-1.5">
            {data.notes.map((n, k) => <p key={k} className="text-xs text-stone-500">{n}</p>)}
          </div>
        </>
      )}

      {open && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-stone-900/40 p-4" onClick={() => setOpen(null)}>
          <div role="dialog" aria-modal="true" className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-lg bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-4 border-b border-stone-200 px-6 py-4">
              <div>
                <p className={`flex items-center gap-1.5 text-xs font-medium ${SEVERITY[open.severity].text}`}><span className={`h-2 w-2 rounded-full ${SEVERITY[open.severity].dot}`} />{SEVERITY[open.severity].label} · {open.category}</p>
                <h2 className="mt-0.5 text-base font-semibold text-stone-900">{open.label}</h2>
              </div>
              <button type="button" onClick={() => setOpen(null)} className="rounded-md px-2 py-1 text-sm text-stone-500 hover:bg-stone-100 hover:text-stone-800">Close</button>
            </div>
            <div className="space-y-4 px-6 py-4 text-sm">
              <p className="text-stone-800">{open.summary}</p>
              <dl className="grid grid-cols-2 gap-x-6 gap-y-2">
                <div><dt className="text-xs text-stone-500">When</dt><dd className="text-stone-900">{when(open.at)}</dd></div>
                <div><dt className="text-xs text-stone-500">By</dt><dd className="text-stone-900">{open.user || 'No user (outside the app)'}</dd></div>
                <div><dt className="text-xs text-stone-500">Record</dt><dd className="text-stone-900">{open.subject?.label || '—'}</dd></div>
                <div><dt className="text-xs text-stone-500">IP address</dt><dd className="text-stone-900">{open.ip || '—'}</dd></div>
                <div className="col-span-2"><dt className="text-xs text-stone-500">Reason given</dt><dd className="text-stone-900">{open.reason || '—'}</dd></div>
                {open.flags.length > 0 && <div className="col-span-2"><dt className="text-xs text-stone-500">Flags</dt><dd className="text-amber-800">{open.flags.join(' · ')}</dd></div>}
              </dl>
              {open.changes.length > 0 && (
                <div>
                  <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-stone-500">Record before and after</h3>
                  <table className="w-full text-sm">
                    <thead className="border-b border-stone-200 text-xs text-stone-500">
                      <tr><th className="py-1.5 text-left font-medium">Field</th><th className="py-1.5 text-left font-medium">Before</th><th className="py-1.5 text-left font-medium">After</th></tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {open.changes.map((c) => (
                        <tr key={c.field} className={c.changed ? 'bg-amber-50' : ''}>
                          <td className="py-1.5 pr-3 text-stone-600">{fieldName(c.field)}</td>
                          <td className="break-all py-1.5 pr-3 text-stone-800">{show(c.before)}</td>
                          <td className="break-all py-1.5 text-stone-800">{show(c.after)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
