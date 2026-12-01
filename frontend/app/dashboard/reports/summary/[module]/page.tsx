'use client';

import { useParams, useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import PageSkeleton from '@/app/components/PageSkeleton';
import axios from '@/lib/http';

type Unit = 'lkr' | 'count' | 'pct' | 'qty' | 'days';
type Kpi = {
  key: string;
  label: string;
  value: number | null;
  previous: number | null;
  unit: Unit;
  better: 'up' | 'down' | null;
  hint: string | null;
  change: number | null;
};
type Column = { key: string; label: string; unit?: Unit };
type Row = Record<string, string | number | boolean | null>;
type Section = { title: string; description?: string; columns: Column[]; rows: Row[]; total?: Row };
type Summary = {
  module: string;
  title: string;
  kpis: Kpi[];
  sections: Section[];
  notes: string[];
  period: { from: string; to: string; previous_from: string; previous_to: string; days: number };
  generated_at: string;
  generated_by: string;
};

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Common management periods. Sri Lankan financial year: 1 April – 31 March. */
const presets = () => {
  const t = new Date();
  const y = t.getFullYear();
  const m = t.getMonth();
  const fyStart = m >= 3 ? y : y - 1;
  const q = Math.floor(m / 3) * 3;
  return [
    { key: 'this_month', label: 'This month', from: iso(new Date(y, m, 1)), to: iso(new Date(y, m + 1, 0)) },
    { key: 'last_month', label: 'Last month', from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 0)) },
    { key: 'this_quarter', label: 'This quarter', from: iso(new Date(y, q, 1)), to: iso(new Date(y, q + 3, 0)) },
    { key: 'fy_to_date', label: 'Financial year to date', from: `${fyStart}-04-01`, to: iso(t) },
    { key: 'last_fy', label: 'Last financial year', from: `${fyStart - 1}-04-01`, to: `${fyStart}-03-31` },
  ];
};

const fmt = (value: number | string | null | undefined, unit?: Unit) => {
  if (value === null || value === undefined || value === '') return '—';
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

const fmtDate = (v: string) => new Date(`${v}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** Direction of change in words, so the meaning never depends on colour alone. */
const trend = (k: Kpi) => {
  if (k.value === null || k.previous === null) return null;
  const diff = Number(k.value) - Number(k.previous);
  if (Math.abs(diff) < 0.005) return { arrow: '→', text: 'No change', tone: 'text-stone-500' };
  const up = diff > 0;
  const good = k.better === null ? null : (k.better === 'up') === up;
  const amount = k.unit === 'pct' ? `${Math.abs(diff).toLocaleString('en-LK', { maximumFractionDigits: 1 })} pts` : k.change !== null ? `${Math.abs(k.change)}%` : fmt(Math.abs(diff), k.unit);
  return {
    arrow: up ? '↑' : '↓',
    text: `${amount} ${good === null ? (up ? 'up' : 'down') : good ? 'better' : 'worse'}`,
    tone: good === null ? 'text-stone-500' : good ? 'text-emerald-700' : 'text-rose-700',
  };
};

export default function SummaryReportPage() {
  const params = useParams<{ module: string }>();
  const router = useRouter();
  const reportModule = params?.module || 'distribution';
  const options = useMemo(presets, []);

  const [preset, setPreset] = useState('this_month');
  const [from, setFrom] = useState(options[0].from);
  const [to, setTo] = useState(options[0].to);
  const [data, setData] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) {
      router.push('/');
      return;
    }
    if (!from || !to || from > to) return;
    let active = true;
    setLoading(true);
    setError('');
    axios
      .get(`/api/reports/summary/${reportModule}`, { params: { from, to }, headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, timeout: 60000 })
      .then((res) => active && setData(res.data?.data))
      .catch((err) => {
        if (!active) return;
        setData(null);
        setError(err?.response?.status === 403 ? 'Summary reports are available to administrators and management only.' : err?.response?.data?.message || 'Could not load this summary.');
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [reportModule, from, to, router]);

  const choosePreset = (key: string) => {
    setPreset(key);
    const p = options.find((o) => o.key === key);
    if (p) {
      setFrom(p.from);
      setTo(p.to);
    }
  };

  const periodLabel = data ? `${fmtDate(data.period.from)} – ${fmtDate(data.period.to)}` : '';
  const previousLabel = data ? `${fmtDate(data.period.previous_from)} – ${fmtDate(data.period.previous_to)}` : '';

  const downloadPdf = async () => {
    if (!data) return;
    const jsPDF = (await import('jspdf')).default;
    const autoTable = (await import('jspdf-autotable')).default;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
    const width = doc.internal.pageSize.getWidth();
    doc.setFontSize(15);
    doc.text(data.title, 40, 44);
    doc.setFontSize(9);
    doc.text(`${periodLabel}  ·  compared with ${previousLabel}`, 40, 60);
    doc.text(`Generated ${new Date(data.generated_at).toLocaleString('en-GB')} by ${data.generated_by}`, 40, 72);

    autoTable(doc, {
      startY: 88,
      head: [['Key figure', 'This period', 'Previous period', 'Change']],
      body: data.kpis.map((k) => [k.label + (k.hint ? ` (${k.hint})` : ''), fmt(k.value, k.unit), fmt(k.previous, k.unit), trend(k)?.text || '—']),
      theme: 'grid',
      styles: { fontSize: 8.5, cellPadding: 4 },
      headStyles: { fillColor: [41, 37, 36] },
      columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' } },
      margin: { left: 40, right: 40 },
    });
    let y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 18;

    for (const s of data.sections) {
      if (!s.rows.length) continue;
      autoTable(doc, {
        startY: y,
        head: [[{ content: s.title, colSpan: s.columns.length, styles: { halign: 'left', fillColor: [87, 83, 78] } }], s.columns.map((c) => c.label)],
        body: [...s.rows, ...(s.total ? [s.total] : [])].map((r) => s.columns.map((c) => fmt(r[c.key] as number | string | null, c.unit))),
        theme: 'grid',
        styles: { fontSize: 8, cellPadding: 3 },
        headStyles: { fillColor: [120, 113, 108] },
        columnStyles: Object.fromEntries(s.columns.map((c, i) => [i, { halign: c.unit ? 'right' : 'left' }])),
        margin: { left: 40, right: 40 },
      });
      y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 16;
    }

    doc.setFontSize(8);
    doc.text('How these figures are calculated', 40, y);
    y += 12;
    data.notes.forEach((n) => {
      const lines = doc.splitTextToSize(`• ${n}`, width - 80);
      if (y + lines.length * 10 > doc.internal.pageSize.getHeight() - 30) {
        doc.addPage();
        y = 40;
      }
      doc.text(lines, 40, y);
      y += lines.length * 10 + 3;
    });
    doc.save(`${data.module}-summary-${data.period.from}-to-${data.period.to}.pdf`);
  };

  const btn = 'inline-flex items-center justify-center rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium text-stone-700 transition-colors hover:bg-stone-50 disabled:opacity-50';

  return (
    <div className="space-y-6 print:space-y-4">
      {/* Header + period */}
      <div className="flex flex-col gap-4 border-b border-stone-200 pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-stone-900">{data?.title || 'Summary'}</h2>
          <p className="mt-0.5 text-sm text-stone-500">
            {data ? (
              <>
                {periodLabel} <span className="text-stone-400">· compared with {previousLabel}</span>
              </>
            ) : (
              'Key figures for the period, compared with the period before.'
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2 print:hidden">
          <label>
            <span className="mb-1 block text-xs text-stone-500">Period</span>
            <select value={preset} onChange={(e) => choosePreset(e.target.value)} className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm text-stone-900">
              {options.map((o) => (
                <option key={o.key} value={o.key}>
                  {o.label}
                </option>
              ))}
              <option value="custom">Custom dates</option>
            </select>
          </label>
          {preset === 'custom' && (
            <>
              <label>
                <span className="mb-1 block text-xs text-stone-500">From</span>
                <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm text-stone-900" />
              </label>
              <label>
                <span className="mb-1 block text-xs text-stone-500">To</span>
                <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm text-stone-900" />
              </label>
            </>
          )}
          <button type="button" onClick={() => window.print()} disabled={!data} className={btn}>
            Print
          </button>
          <button type="button" onClick={downloadPdf} disabled={!data} className={btn}>
            Download PDF
          </button>
        </div>
      </div>

      {error && <p className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
      {from > to && <p className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">The start date is after the end date.</p>}

      {loading && !data ? (
        <div className="flex min-h-[40vh] items-center justify-center">
          <PageSkeleton />
        </div>
      ) : (
        data && (
          <div className={`space-y-6 ${loading ? 'opacity-60 transition-opacity' : ''}`}>
            {/* Key figures */}
            <dl className="grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-stone-200 bg-stone-200 sm:grid-cols-2 xl:grid-cols-4">
              {data.kpis.map((k) => {
                const t = trend(k);
                return (
                  <div key={k.key} className="bg-white px-5 py-4">
                    <dt className="text-sm text-stone-500">{k.label}</dt>
                    <dd className="mt-1 text-2xl font-semibold tabular-nums tracking-tight text-stone-900">{fmt(k.value, k.unit)}</dd>
                    <dd className="mt-1 flex flex-wrap items-baseline gap-x-2 text-xs">
                      {t ? (
                        <span className={`font-medium ${t.tone}`}>
                          <span aria-hidden="true">{t.arrow}</span> {t.text}
                        </span>
                      ) : null}
                      {k.previous !== null ? <span className="text-stone-400">was {fmt(k.previous, k.unit)}</span> : !k.hint && <span className="text-stone-400">Current position</span>}
                      {k.hint && <span className="text-stone-400">{k.hint}</span>}
                    </dd>
                  </div>
                );
              })}
            </dl>

            {/* Detail tables */}
            <div className="grid gap-6 xl:grid-cols-2">
              {data.sections.map((s) => (
                <section key={s.title} className="overflow-hidden rounded-lg border border-stone-200 bg-white print:break-inside-avoid">
                  <div className="border-b border-stone-100 px-4 py-3">
                    <h3 className="text-sm font-semibold text-stone-900">{s.title}</h3>
                    {s.description && <p className="text-xs text-stone-500">{s.description}</p>}
                  </div>
                  {s.rows.length === 0 ? (
                    <p className="px-4 py-8 text-center text-sm text-stone-500">Nothing recorded in this period.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="min-w-full text-sm">
                        <thead className="bg-stone-50">
                          <tr>
                            {s.columns.map((c) => (
                              <th key={c.key} className={`px-4 py-2 text-xs font-medium text-stone-500 ${c.unit ? 'text-right' : 'text-left'}`}>
                                {c.label}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100">
                          {s.rows.map((r, i) => (
                            <tr key={i} className={r._strong ? 'font-semibold' : ''}>
                              {s.columns.map((c) => (
                                <td key={c.key} className={`px-4 py-2 ${c.unit ? 'whitespace-nowrap text-right tabular-nums text-stone-900' : 'text-stone-700'}`}>
                                  {fmt(r[c.key] as number | string | null, c.unit)}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                        {s.total && (
                          <tfoot className="border-t border-stone-200 bg-stone-50">
                            <tr className="font-semibold">
                              {s.columns.map((c) => (
                                <td key={c.key} className={`px-4 py-2 ${c.unit ? 'text-right tabular-nums text-stone-900' : 'text-stone-900'}`}>
                                  {fmt(s.total![c.key] as number | string | null, c.unit)}
                                </td>
                              ))}
                            </tr>
                          </tfoot>
                        )}
                      </table>
                    </div>
                  )}
                </section>
              ))}
            </div>

            {/* Definitions */}
            <section className="rounded-lg border border-stone-200 bg-white px-5 py-4">
              <h3 className="text-sm font-semibold text-stone-900">How these figures are calculated</h3>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-stone-600">
                {data.notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-stone-400">
                Generated {new Date(data.generated_at).toLocaleString('en-GB')} by {data.generated_by}. Figures come straight from the system records for the dates shown.
              </p>
            </section>
          </div>
        )
      )}
    </div>
  );
}
