'use client';

import { type CSSProperties, type ReactNode, useState } from 'react';
import { money, quantity, rupees } from './format';

/* Pieces shared by the report screens (sales, stock): date ranges, headline tiles, share bars, the bar chart and CSV. */

export const GROUPS = [
  { key: 'sales', label: 'Sales', ready: true },
  { key: 'stock', label: 'Stock', ready: true },
  { key: 'cash', label: 'Cash & expenses', ready: true },
  { key: 'returns', label: 'Returns & waste', ready: true },
  { key: 'pnl', label: 'Profit & loss', ready: true },
  { key: 'balance', label: 'Balance sheet', ready: true },
] as const;
export type ReportGroup = (typeof GROUPS)[number]['key'];

/** The row of report groups above every report screen. */
export function ReportGroups({ value, onChange }: { value: ReportGroup; onChange: (g: ReportGroup) => void }) {
  return (
    <nav className="pos-rep-groups pos-no-print" aria-label="Report groups">
      {GROUPS.map((g) => (
        <button type="button" key={g.key} className="pos-rep-group" aria-current={g.key === value ? 'page' : undefined} disabled={!g.ready} onClick={() => g.ready && onChange(g.key)}>
          {g.label}
          {!g.ready && <span className="pos-label"> · soon</span>}
        </button>
      ))}
    </nav>
  );
}

export type Range = 'today' | 'yesterday' | 'week' | 'last7' | 'month' | 'last_month' | 'custom';
export const RANGES: { key: Range; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'week', label: 'This week' },
  { key: 'last7', label: 'Last 7 days' },
  { key: 'month', label: 'This month' },
  { key: 'last_month', label: 'Last month' },
  { key: 'custom', label: 'Pick dates' },
];
export const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export function rangeDays(range: Range): { from: string; to: string } {
  const now = new Date();
  const day = (offset: number) => iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset));
  if (range === 'yesterday') return { from: day(-1), to: day(-1) };
  if (range === 'week') return { from: day(-((now.getDay() + 6) % 7)), to: day(0) };
  if (range === 'last7') return { from: day(-6), to: day(0) };
  if (range === 'month') return { from: iso(new Date(now.getFullYear(), now.getMonth(), 1)), to: day(0) };
  if (range === 'last_month') return { from: iso(new Date(now.getFullYear(), now.getMonth() - 1, 1)), to: iso(new Date(now.getFullYear(), now.getMonth(), 0)) };
  return { from: day(0), to: day(0) };
}
export const dayLong = (d: string) => {
  const x = new Date(`${d}T00:00:00`);
  return Number.isNaN(x.getTime()) ? d : x.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};
export const dayShort = (d: string) => {
  const x = new Date(`${d}T00:00:00`);
  return Number.isNaN(x.getTime()) ? d : x.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};

export function change(now: number, before: number): { text: string; dir: 'up' | 'down' | 'flat' } {
  if (!before) return now ? { text: 'new', dir: 'up' } : { text: '—', dir: 'flat' };
  const pct = ((now - before) / before) * 100;
  if (Math.abs(pct) < 0.5) return { text: 'same', dir: 'flat' };
  return { text: `${pct > 0 ? '▲' : '▼'} ${Math.abs(pct).toFixed(pct > -10 && pct < 10 ? 1 : 0)}%`, dir: pct > 0 ? 'up' : 'down' };
}

export function Kpi({ label, value, money: isMoney = true, before, note }: { label: string; value: number; money?: boolean; before?: number; note?: string }) {
  const c = before === undefined ? null : change(value, before);
  return (
    <div className="pos-kpi">
      <span className="pos-label">{label}</span>
      <span className="pos-kpi-value">
        {isMoney && <small>Rs</small>}
        {isMoney ? rupees(value) : quantity(value)}
      </span>
      <span className="pos-label">
        {c && <span className={`pos-rep-chg is-${c.dir}`}>{c.text}</span>}
        {c && before !== undefined ? ` vs ${isMoney ? `Rs ${money(before)}` : quantity(before)}` : ''}
        {note ? `${c ? ' · ' : ''}${note}` : ''}
      </span>
    </div>
  );
}

export function ShareBar({ pct }: { pct: number }) {
  return (
    <span className="pos-rep-share" aria-hidden="true">
      <span style={{ width: `${Math.min(Math.max(pct, 0), 100)}%` }} />
    </span>
  );
}

/**
 * One series of vertical bars (Rs). Bars sit on a shared baseline with a small gap between them; hovering or
 * focusing a bar shows its day/hour and figures. The numbers are always also in the table beside the chart.
 */
export function BarChart({ bars }: { bars: { key: string; label: string; value: number; detail?: string }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(...bars.map((b) => b.value), 0);
  const top = niceMax(max);
  const every = bars.length > 31 ? Math.ceil(bars.length / 12) : bars.length > 16 ? 2 : 1;
  const h = hover === null ? null : bars[hover];
  return (
    <figure className="pos-rep-chart" onMouseLeave={() => setHover(null)}>
      <div className="pos-rep-axis" aria-hidden="true">
        <span>{shortRs(top)}</span>
        <span>{shortRs(top / 2)}</span>
        <span>0</span>
      </div>
      <div className="pos-rep-plot">
        <div className="pos-rep-grid" aria-hidden="true">
          <span />
          <span />
        </div>
        <div className="pos-rep-bars" style={{ gridTemplateColumns: `repeat(${bars.length}, minmax(0, 1fr))` }}>
          {bars.map((b, i) => (
            <button
              type="button"
              key={b.key}
              className={`pos-rep-bar${hover === i ? ' is-on' : ''}`}
              onMouseEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              aria-label={`${b.label}: Rs ${money(b.value)}${b.detail ? `, ${b.detail}` : ''}`}
            >
              <span style={{ height: top ? `${(b.value / top) * 100}%` : 0 }} />
            </button>
          ))}
        </div>
        <div className="pos-rep-xlabels" style={{ gridTemplateColumns: `repeat(${bars.length}, minmax(0, 1fr))` }} aria-hidden="true">
          {bars.map((b, i) => (
            <span key={b.key}>{i % every === 0 ? b.label : ''}</span>
          ))}
        </div>
        {h && hover !== null && (
          <div className="pos-rep-tip" style={{ left: `${((hover + 0.5) / bars.length) * 100}%` }} role="status">
            <strong>{h.label}</strong>
            <span>Rs {money(h.value)}</span>
            {h.detail && <span className="pos-label">{h.detail}</span>}
          </div>
        )}
      </div>
    </figure>
  );
}

export function niceMax(v: number): number {
  if (v <= 0) return 0;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}
export function shortRs(v: number): string {
  if (v >= 1_000_000) return `${+(v / 1_000_000).toFixed(1)}M`;
  if (v >= 1000) return `${+(v / 1000).toFixed(1)}k`;
  return String(Math.round(v));
}

/** Saves rows as a CSV file Excel opens directly (UTF-8 with BOM), headed by the outlet, report and period. */
export function saveCsv(head: string[], rows: (string | number)[][], filename: string) {
  const all = [...head.map((h) => [h]), [], ...rows];
  const csv = all.map((r) => r.map((c) => (/[",\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : String(c))).join(',')).join('\r\n');
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export type Col<T> = { label: string; w: string; right?: boolean; keep?: boolean; cell: (r: T) => ReactNode; total?: ReactNode };

/**
 * A report table. Columns marked `keep` stay on narrow screens; the rest hide there (they are still printed
 * and in the CSV).
 */
export function RepTable<T>({ label, cols, rows, rowKey, rowClass, total }: { label: string; cols: Col<T>[]; rows: T[]; rowKey: (r: T) => string; rowClass?: (r: T) => string; total?: boolean }) {
  const style = { '--cols': cols.map((c) => c.w).join(' '), '--cols-sm': cols.filter((c) => c.keep).map((c) => c.w).join(' ') } as CSSProperties;
  const cls = (c: Col<T>, extra = '') => [c.right ? 'pos-r' : '', c.keep ? '' : 'pos-hide-sm', extra].filter(Boolean).join(' ');
  return (
    <div className="pos-table" role="table" aria-label={label}>
      <div className="pos-tr pos-tr-rep-grid is-head" role="row" style={style}>
        {cols.map((c) => (
          <span key={c.label} className={cls(c, 'pos-label')}>
            {c.label}
          </span>
        ))}
      </div>
      {rows.map((r) => (
        <div className={`pos-tr pos-tr-rep-grid${rowClass ? ` ${rowClass(r)}` : ''}`} role="row" key={rowKey(r)} style={style}>
          {cols.map((c) => (
            <span key={c.label} className={cls(c, c.right ? 'pos-num' : '')}>
              {c.cell(r)}
            </span>
          ))}
        </div>
      ))}
      {total && (
        <div className="pos-tr pos-tr-rep-grid is-total" role="row" style={style}>
          {cols.map((c) => (
            <span key={c.label} className={cls(c, c.right ? 'pos-num' : '')}>
              {c.total ?? null}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
