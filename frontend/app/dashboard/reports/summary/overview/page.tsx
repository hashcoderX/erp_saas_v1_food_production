'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import PageSkeleton from '@/app/components/PageSkeleton';
import { createApiClient } from '@/lib/apiClient';
import { downloadReportPdf } from '../../_lib/reportPdf';

type Unit = 'lkr' | 'count' | 'pct' | 'qty' | 'days';
type Kpi = { key: string; label: string; value: number | null; previous: number | null; unit: Unit; better: 'up' | 'down' | null; hint: string | null; change: number | null };
type Column = { key: string; label: string; unit?: Unit };
type Row = Record<string, string | number | boolean | null>;
type Section = { title: string; description?: string; columns: Column[]; rows: Row[]; total?: Row };
type Area = { key: string; title: string; kpis: Kpi[]; section: Section | null; link: string; error?: string };
type Overview = {
  kpis: Kpi[];
  position: { label: string; value: number }[];
  attention: { label: string; count: number; link: string; area: string }[];
  areas: Area[];
  notes: string[];
  period: { from: string; to: string; previous_from: string; previous_to: string; days: number };
  generated_at: string;
  generated_by: string;
};

const AREAS = [
  { key: 'distribution', label: 'Distribution' },
  { key: 'outlet-sales', label: 'Outlet sales' },
  { key: 'orders', label: 'Orders' },
  { key: 'production', label: 'Production' },
  { key: 'purchasing', label: 'Purchasing' },
  { key: 'stock', label: 'Stock' },
  { key: 'vehicle-loading', label: 'Vehicle loading' },
  { key: 'hrm', label: 'HRM' },
];
const STORE_KEY = 'business-overview-areas';

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const presets = () => {
  const t = new Date();
  const y = t.getFullYear();
  const m = t.getMonth();
  const day = (n: number) => iso(new Date(y, m, t.getDate() + n));
  const monday = new Date(y, m, t.getDate() - ((t.getDay() + 6) % 7));
  const fy = m >= 3 ? y : y - 1;
  return [
    { key: 'today', label: 'Today', from: day(0), to: day(0) },
    { key: 'yesterday', label: 'Yesterday', from: day(-1), to: day(-1) },
    { key: 'week', label: 'This week', from: iso(monday), to: day(0) },
    { key: '7days', label: 'Last 7 days', from: day(-6), to: day(0) },
    { key: 'month', label: 'This month', from: iso(new Date(y, m, 1)), to: day(0) },
    { key: 'last_month', label: 'Last month', from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 0)) },
    { key: 'fy', label: 'Financial year to date', from: `${fy}-04-01`, to: day(0) },
  ];
};

const fmt = (value: number | string | boolean | null | undefined, unit?: Unit) => {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'string' && Number.isNaN(Number(value))) return value;
  const n = Number(value);
  switch (unit) {
    case 'lkr':
      return `${n < 0 ? '−' : ''}LKR ${Math.abs(n).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    case 'pct':
      return `${n.toLocaleString('en-LK', { maximumFractionDigits: 1 })}%`;
    case 'days':
      return `${n.toLocaleString('en-LK', { maximumFractionDigits: 1 })} days`;
    case 'qty':
      return n.toLocaleString('en-LK', { maximumFractionDigits: 2 });
    default:
      return n.toLocaleString('en-LK', { maximumFractionDigits: 0 });
  }
};
const niceDate = (v: string) => new Date(`${v}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

/** Change against the previous period, in words and arrows (never colour alone). */
const trend = (k: Kpi) => {
  if (k.value === null || k.previous === null) return null;
  const diff = Number(k.value) - Number(k.previous);
  if (Math.abs(diff) < 0.005) return { text: '→ same as before', tone: 'text-stone-500' };
  const up = diff > 0;
  const good = k.better === null ? null : (k.better === 'up') === up;
  const amount = k.unit === 'pct' ? `${Math.abs(diff).toLocaleString('en-LK', { maximumFractionDigits: 1 })} pts` : k.change !== null ? `${Math.abs(k.change)}%` : fmt(Math.abs(diff), k.unit);
  return { text: `${up ? '↑' : '↓'} ${amount}`, tone: good === null ? 'text-stone-600' : good ? 'text-emerald-700' : 'text-rose-700' };
};

function KpiCard({ k, large }: { k: Kpi; large?: boolean }) {
  const t = trend(k);
  return (
    <div className="bg-white px-4 py-3" title={k.hint ?? undefined}>
      <p className="text-xs text-stone-500">{k.label}</p>
      <p className={`mt-0.5 font-semibold tabular-nums text-stone-900 ${large ? 'text-xl' : 'text-base'}`}>{fmt(k.value, k.unit)}</p>
      <p className="mt-0.5 text-xs">
        {t ? <span className={t.tone}>{t.text}</span> : <span className="text-stone-400">no comparison</span>}
        {k.previous !== null && <span className="text-stone-400"> · before {fmt(k.previous, k.unit)}</span>}
      </p>
    </div>
  );
}

export default function BusinessOverviewPage() {
  const router = useRouter();
  const [token] = useState(() => (typeof window === 'undefined' ? '' : localStorage.getItem('token') || ''));
  const api = useMemo(() => createApiClient(token), [token]);
  const list = useMemo(() => presets(), []);
  const [preset, setPreset] = useState('today');
  const [from, setFrom] = useState(list[0].from);
  const [to, setTo] = useState(list[0].to);
  const [shown, setShown] = useState<string[]>(() => {
    try {
      const saved = typeof window === 'undefined' ? null : JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
      return Array.isArray(saved) && saved.length ? saved : AREAS.map((a) => a.key);
    } catch {
      return AREAS.map((a) => a.key);
    }
  });
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!token) router.push('/');
  }, [token, router]);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      setLoading(true);
      setError('');
      const r = await api.get('/reports/summary/overview', { params: { from, to } });
      setData(r.data.data);
    } catch (e) {
      setError((e as { response?: { data?: { message?: string } } })?.response?.data?.message || 'The overview could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [api, token, from, to]);

  useEffect(() => {
    load();
  }, [load]);

  // Keep today's figures fresh while the page is open.
  useEffect(() => {
    if (preset !== 'today') return;
    const id = setInterval(load, 5 * 60 * 1000);
    return () => clearInterval(id);
  }, [preset, load]);

  const toggle = (key: string) =>
    setShown((s) => {
      const next = s.includes(key) ? s.filter((k) => k !== key) : [...s, key];
      try {
        localStorage.setItem(STORE_KEY, JSON.stringify(next));
      } catch {
        /* per-device preference only */
      }
      return next;
    });

  if (!token) return <PageSkeleton />;

  const areas = (data?.areas || []).filter((a) => shown.includes(a.key));
  const periodText = data ? (data.period.from === data.period.to ? niceDate(data.period.from) : `${niceDate(data.period.from)} – ${niceDate(data.period.to)}`) : '';
  const prevText = data ? (data.period.previous_from === data.period.previous_to ? niceDate(data.period.previous_from) : `${niceDate(data.period.previous_from)} – ${niceDate(data.period.previous_to)}`) : '';

  const pdf = () => {
    if (!data) return;
    const kpiRows = (kpis: Kpi[]) => kpis.map((k) => [k.label, fmt(k.value, k.unit), fmt(k.previous, k.unit), trend(k)?.text.replace('↑', '+').replace('↓', '-').replace('→', '') ?? '-']);
    downloadReportPdf({
      fileName: `business-overview-${from}-to-${to}`,
      title: 'Business overview',
      orientation: 'portrait',
      meta: [['Period', periodText], ['Compared with', prevText]],
      summary: data.position.map((p) => [p.label, fmt(p.value, 'lkr')]),
      tables: [
        { heading: 'Headline figures', head: ['Measure', 'This period', 'Previous period', 'Change'], numeric: [1, 2, 3], body: kpiRows(data.kpis) },
        ...(data.attention.length ? [{ heading: 'Needs attention now', head: ['Area', 'Item', 'Count'], numeric: [2], body: data.attention.map((a) => [a.area, a.label, a.count]) }] : []),
        ...areas.map((a) => ({ heading: a.title, head: ['Measure', 'This period', 'Previous period', 'Change'], numeric: [1, 2, 3], body: kpiRows(a.kpis), empty: a.error ?? 'No figures.' })),
      ],
      notes: data.notes,
      signatures: ['Reviewed by (name, signature, date)'],
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/dashboard/reports" className="text-xs text-stone-500 hover:text-stone-800">← Reports</Link>
          <h1 className="mt-1 text-xl font-semibold text-stone-900">Business overview</h1>
          <p className="mt-0.5 text-sm text-stone-500">
            {periodText || 'Every area of the business on one page.'}
            {prevText && <span className="text-stone-400"> · compared with {prevText}</span>}
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={load} disabled={loading} className="rounded-md border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50">
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
          <button type="button" onClick={pdf} disabled={!data} className="rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-50">
            Download PDF
          </button>
        </div>
      </div>

      <div className="space-y-3 rounded-lg border border-stone-200 bg-white p-4">
        <div className="flex flex-wrap items-end gap-2">
          <div className="flex flex-wrap gap-1.5">
            {list.map((p) => (
              <button key={p.key} type="button" onClick={() => { setPreset(p.key); setFrom(p.from); setTo(p.to); }} className={`rounded-md px-3 py-1.5 text-sm ${preset === p.key ? 'bg-stone-900 text-white' : 'border border-stone-300 bg-white text-stone-700 hover:bg-stone-50'}`}>
                {p.label}
              </button>
            ))}
          </div>
          <label className="text-xs text-stone-600">
            From
            <input type="date" value={from} max={to} onChange={(e) => { setFrom(e.target.value); setPreset('custom'); }} className="mt-1 block rounded-md border border-stone-300 px-2 py-1.5 text-sm text-stone-900" />
          </label>
          <label className="text-xs text-stone-600">
            To
            <input type="date" value={to} min={from} onChange={(e) => { setTo(e.target.value); setPreset('custom'); }} className="mt-1 block rounded-md border border-stone-300 px-2 py-1.5 text-sm text-stone-900" />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 border-t border-stone-100 pt-3">
          <span className="mr-1 text-xs text-stone-500">Show:</span>
          {AREAS.map((a) => (
            <button key={a.key} type="button" aria-pressed={shown.includes(a.key)} onClick={() => toggle(a.key)} className={`rounded-full px-3 py-1 text-xs ${shown.includes(a.key) ? 'bg-stone-800 text-white' : 'border border-stone-300 bg-white text-stone-500 hover:bg-stone-50'}`}>
              {a.label}
            </button>
          ))}
          <button type="button" onClick={() => { const all = AREAS.map((a) => a.key); setShown(all); try { localStorage.setItem(STORE_KEY, JSON.stringify(all)); } catch { /* ignore */ } }} className="ml-1 text-xs text-stone-500 underline hover:text-stone-800">
            all
          </button>
        </div>
      </div>

      {error && <p className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}

      {loading && !data ? (
        <div className="rounded-lg border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">Gathering figures from every area…</div>
      ) : !data ? null : (
        <>
          <section className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-stone-200 bg-stone-200 md:grid-cols-4 xl:grid-cols-7">
            {data.kpis.map((k) => <KpiCard key={k.key} k={k} large />)}
          </section>

          <div className="grid gap-4 lg:grid-cols-3">
            <section className="rounded-lg border border-stone-200 bg-white px-5 py-4">
              <h2 className="text-sm font-semibold text-stone-900">Money position now</h2>
              <dl className="mt-2 divide-y divide-stone-100 text-sm">
                {data.position.map((p) => (
                  <div key={p.label} className="flex justify-between gap-3 py-2">
                    <dt className="text-stone-600">{p.label}</dt>
                    <dd className="font-medium tabular-nums text-stone-900">{fmt(p.value, 'lkr')}</dd>
                  </div>
                ))}
              </dl>
            </section>
            <section className="rounded-lg border border-stone-200 bg-white px-5 py-4 lg:col-span-2">
              <h2 className="text-sm font-semibold text-stone-900">Needs attention now</h2>
              {data.attention.length === 0 ? (
                <p className="mt-2 text-sm text-stone-500">Nothing is waiting. All approvals and handovers are up to date.</p>
              ) : (
                <ul className="mt-2 grid gap-x-6 sm:grid-cols-2">
                  {data.attention.map((a) => (
                    <li key={a.label} className="border-b border-stone-100">
                      <Link href={a.link} className="flex items-center justify-between gap-3 py-2 text-sm hover:text-stone-900">
                        <span className="text-stone-700">
                          {a.label} <span className="text-xs text-stone-400">{a.area}</span>
                        </span>
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold tabular-nums text-amber-900">{a.count}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {areas.length === 0 && <p className="rounded-lg border border-stone-200 bg-white p-6 text-center text-sm text-stone-500">No areas selected. Choose one or more above.</p>}

          <div className="grid gap-4 xl:grid-cols-2">
            {areas.map((a) => (
              <section key={a.key} className="overflow-hidden rounded-lg border border-stone-200 bg-white">
                <div className="flex items-center justify-between border-b border-stone-200 px-5 py-3">
                  <h2 className="text-sm font-semibold text-stone-900">{a.title}</h2>
                  <Link href={`${a.link}`} className="text-xs text-stone-500 hover:text-stone-900">Full summary →</Link>
                </div>
                {a.error ? (
                  <p className="px-5 py-4 text-sm text-rose-700">{a.error}</p>
                ) : (
                  <>
                    <div className="grid grid-cols-2 gap-px bg-stone-100 sm:grid-cols-3">
                      {a.kpis.map((k) => <KpiCard key={k.key} k={k} />)}
                    </div>
                    {a.section && a.section.rows.length > 0 && (
                      <div className="overflow-x-auto border-t border-stone-200">
                        <p className="px-5 pt-3 text-xs font-medium uppercase tracking-wide text-stone-500">{a.section.title}</p>
                        <table className="min-w-full text-sm">
                          <thead className="text-xs text-stone-500">
                            <tr>
                              {a.section.columns.map((c, i) => (
                                <th key={c.key} className={`py-2 font-medium ${i === 0 ? 'pl-5 pr-3 text-left' : 'px-3 text-right'} ${i === a.section!.columns.length - 1 ? 'pr-5' : ''}`}>{c.label}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-stone-100">
                            {a.section.rows.map((r, ri) => (
                              <tr key={ri} className={r._strong ? 'font-medium' : ''}>
                                {a.section!.columns.map((c, i) => (
                                  <td key={c.key} className={`py-1.5 ${i === 0 ? 'pl-5 pr-3 text-left text-stone-700' : 'px-3 text-right tabular-nums'} ${i === a.section!.columns.length - 1 ? 'pr-5' : ''}`}>{fmt(r[c.key], c.unit)}</td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </>
                )}
              </section>
            ))}
          </div>

          <div className="space-y-1">
            {data.notes.map((n, i) => <p key={i} className="text-xs text-stone-500">{n}</p>)}
            <p className="text-xs text-stone-400">
              Prepared {new Date(data.generated_at).toLocaleString('en-GB')} for {data.generated_by}
              {preset === 'today' && ' · refreshes every 5 minutes while open'}
            </p>
          </div>
        </>
      )}
    </div>
  );
}
