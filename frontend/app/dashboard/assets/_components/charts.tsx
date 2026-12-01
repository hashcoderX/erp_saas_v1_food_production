'use client';

import { useMemo, useRef, useState, type ReactNode } from 'react';
import { compactLkr, lkr } from '../_lib/valuation';

/*
 * Small SVG charts for the valuation dashboard.
 * Thin marks, recessive grid, one y-axis, hover tooltips, a legend for >= 2 series,
 * and a table view on every chart so values never depend on colour alone.
 */

const GRID = '#e7e5e4';
const AXIS_TEXT = '#78716c';
const SURFACE = '#ffffff';

type Series = { key: string; label: string; color: string };

const niceMax = (value: number) => {
  if (value <= 0) return 1;
  const exp = Math.pow(10, Math.floor(Math.log10(value)));
  const f = value / exp;
  const step = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return step * exp;
};

const monthLabel = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'short' });
};

// ---------------------------------------------------------------------------

export function ChartCard({
  title,
  subtitle,
  table,
  children,
  empty,
  className = '',
}: {
  title: string;
  subtitle?: string;
  table: ReactNode;
  children: ReactNode;
  empty?: string | null;
  className?: string;
}) {
  const [view, setView] = useState<'chart' | 'table'>('chart');
  return (
    <section className={`rounded-lg border border-stone-200 bg-white ${className}`}>
      <div className="flex items-start justify-between gap-3 border-b border-stone-100 px-4 py-3">
        <div>
          <h3 className="text-sm font-semibold text-stone-900">{title}</h3>
          {subtitle && <p className="text-xs text-stone-500">{subtitle}</p>}
        </div>
        {!empty && (
          <div className="inline-flex shrink-0 rounded-md border border-stone-200 p-0.5 text-xs" role="tablist" aria-label={`${title} view`}>
            {(['chart', 'table'] as const).map((v) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={view === v}
                onClick={() => setView(v)}
                className={`rounded px-2 py-0.5 capitalize ${view === v ? 'bg-stone-900 text-white' : 'text-stone-600 hover:bg-stone-50'}`}
              >
                {v}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="p-4">{empty ? <p className="py-10 text-center text-sm text-stone-500">{empty}</p> : view === 'chart' ? children : table}</div>
    </section>
  );
}

export function Legend({ series }: { series: Series[] }) {
  return (
    <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-600">
      {series.map((s) => (
        <li key={s.key} className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} aria-hidden="true" />
          {s.label}
        </li>
      ))}
    </ul>
  );
}

function Tooltip({ x, y, children, containerWidth }: { x: number; y: number; children: ReactNode; containerWidth: number }) {
  const flip = x > containerWidth - 200;
  return (
    <div
      className="pointer-events-none absolute z-10 min-w-[11rem] rounded-md border border-stone-200 bg-white px-3 py-2 text-xs shadow-lg"
      style={{ left: flip ? undefined : x + 12, right: flip ? containerWidth - x + 12 : undefined, top: Math.max(0, y - 10) }}
    >
      {children}
    </div>
  );
}

export function DataTable({ headers, rows }: { headers: string[]; rows: (string | number)[][] }) {
  return (
    <div className="max-h-72 overflow-auto">
      <table className="min-w-full text-sm">
        <thead className="sticky top-0 bg-stone-50">
          <tr>
            {headers.map((h, i) => (
              <th key={h} className={`px-3 py-2 text-xs font-medium text-stone-500 ${i === 0 ? 'text-left' : 'text-right'}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-stone-100">
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((cell, j) => (
                <td key={j} className={`px-3 py-1.5 ${j === 0 ? 'text-stone-700' : 'text-right tabular-nums text-stone-900'}`}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Donut

export function Donut({ data, centerLabel }: { data: { key: string; label: string; value: number; color: string }[]; centerLabel: string }) {
  const [hover, setHover] = useState<string | null>(null);
  const total = data.reduce((s, d) => s + Math.max(0, d.value), 0);
  const size = 180;
  const r = 78;
  const inner = 50;
  const c = size / 2;

  const arcs = useMemo(() => {
    const visible = data.filter((d) => d.value > 0);
    return visible.map((d, idx) => {
        const before = visible.slice(0, idx).reduce((sum, v) => sum + v.value, 0);
        const sweep = (d.value / total) * Math.PI * 2;
        const start = -Math.PI / 2 + (before / total) * Math.PI * 2;
        const end = start + sweep;
        const large = sweep > Math.PI ? 1 : 0;
        const p = (rad: number, radius: number) => [c + radius * Math.cos(rad), c + radius * Math.sin(rad)];
        const full = sweep >= Math.PI * 2 - 0.0001;
        const path = full
          ? `M ${c} ${c - r} A ${r} ${r} 0 1 1 ${c - 0.01} ${c - r} L ${c - 0.01} ${c - inner} A ${inner} ${inner} 0 1 0 ${c} ${c - inner} Z`
          : (() => {
              const [x1, y1] = p(start, r);
              const [x2, y2] = p(end, r);
              const [x3, y3] = p(end, inner);
              const [x4, y4] = p(start, inner);
              return `M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} L ${x3} ${y3} A ${inner} ${inner} 0 ${large} 0 ${x4} ${y4} Z`;
            })();
        return { ...d, path };
      });
  }, [data, total, c]);

  const active = data.find((d) => d.key === hover);

  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center">
      <svg viewBox={`0 0 ${size} ${size}`} className="h-44 w-44 shrink-0" role="img" aria-label={`${centerLabel} breakdown`}>
        {arcs.map((a) => (
          <path
            key={a.key}
            d={a.path}
            fill={a.color}
            stroke={SURFACE}
            strokeWidth={2}
            opacity={hover && hover !== a.key ? 0.35 : 1}
            onMouseEnter={() => setHover(a.key)}
            onMouseLeave={() => setHover(null)}
          >
            <title>{`${a.label}: ${lkr(a.value)}`}</title>
          </path>
        ))}
        <text x={c} y={c - 4} textAnchor="middle" className="fill-stone-500" fontSize="10">
          {active ? active.label.split(' ')[0] : centerLabel}
        </text>
        <text x={c} y={c + 12} textAnchor="middle" className="fill-stone-900" fontSize="13" fontWeight="600">
          {compactLkr(active ? active.value : total)}
        </text>
      </svg>
      <ul className="w-full space-y-1.5 text-sm">
        {data.map((d) => (
          <li
            key={d.key}
            className={`flex items-center justify-between gap-3 rounded px-1 ${hover === d.key ? 'bg-stone-50' : ''}`}
            onMouseEnter={() => setHover(d.key)}
            onMouseLeave={() => setHover(null)}
          >
            <span className="inline-flex min-w-0 items-center gap-2 text-stone-700">
              <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: d.color }} aria-hidden="true" />
              <span className="truncate">{d.label}</span>
            </span>
            <span className="shrink-0 tabular-nums text-stone-900">
              {total > 0 ? `${((Math.max(0, d.value) / total) * 100).toFixed(1)}%` : '—'}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Horizontal paired bars (e.g. assets vs liabilities, cost vs book value)

export function PairedBars({ rows, series }: { rows: { label: string; values: number[] }[]; series: Series[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<{ x: number; y: number; row: number; w: number } | null>(null);
  const max = niceMax(Math.max(1, ...rows.flatMap((r) => r.values)));
  const barH = 10;
  const gap = 2;
  const groupH = series.length * (barH + gap) + 14;
  const labelW = 130;
  const width = 520;
  const plotW = width - labelW - 10;
  const height = rows.length * groupH + 18;

  return (
    <div ref={ref} className="relative" onMouseLeave={() => setTip(null)}>
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full" role="img" aria-label="Bar chart">
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <g key={f}>
            <line x1={labelW + f * plotW} x2={labelW + f * plotW} y1={0} y2={height - 16} stroke={GRID} strokeWidth={1} />
            <text x={labelW + f * plotW} y={height - 4} textAnchor="middle" fontSize="9" fill={AXIS_TEXT}>
              {compactLkr(max * f)}
            </text>
          </g>
        ))}
        {rows.map((row, i) => {
          const y0 = i * groupH + 4;
          return (
            <g
              key={row.label}
              onMouseMove={(e) => {
                const box = ref.current?.getBoundingClientRect();
                if (box) setTip({ x: e.clientX - box.left, y: e.clientY - box.top, row: i, w: box.width });
              }}
            >
              <rect x={0} y={y0 - 2} width={width} height={groupH - 4} fill="transparent" />
              <text x={0} y={y0 + (series.length * (barH + gap)) / 2 + 3} fontSize="11" fill="#44403c">
                {row.label.length > 20 ? `${row.label.slice(0, 19)}…` : row.label}
              </text>
              {row.values.map((v, j) => {
                const w = Math.max(0, (v / max) * plotW);
                return (
                  <rect
                    key={j}
                    x={labelW}
                    y={y0 + j * (barH + gap)}
                    width={w}
                    height={barH}
                    rx={Math.min(4, w / 2)}
                    fill={series[j].color}
                    opacity={tip && tip.row !== i ? 0.45 : 1}
                  />
                );
              })}
            </g>
          );
        })}
      </svg>
      <Legend series={series} />
      {tip && (
        <Tooltip x={tip.x} y={tip.y} containerWidth={tip.w}>
          <p className="mb-1 font-medium text-stone-900">{rows[tip.row].label}</p>
          {series.map((s, j) => (
            <p key={s.key} className="flex items-center justify-between gap-4 text-stone-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-sm" style={{ background: s.color }} />
                {s.label}
              </span>
              <span className="tabular-nums text-stone-900">{lkr(rows[tip.row].values[j])}</span>
            </p>
          ))}
        </Tooltip>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Monthly grouped bars

export function MonthlyBars({ months, series }: { months: { month: string; values: number[] }[]; series: Series[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<{ x: number; y: number; i: number; w: number } | null>(null);
  const width = 560;
  const height = 200;
  const left = 44;
  const bottom = 20;
  const plotW = width - left - 6;
  const plotH = height - bottom - 8;
  const max = niceMax(Math.max(1, ...months.flatMap((m) => m.values)));
  const slot = plotW / Math.max(1, months.length);
  const barW = Math.max(3, Math.min(14, (slot - 6) / series.length - 2));

  return (
    <div ref={ref} className="relative" onMouseLeave={() => setTip(null)}>
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full" role="img" aria-label="Monthly bar chart">
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={left} x2={width - 6} y1={8 + plotH * (1 - f)} y2={8 + plotH * (1 - f)} stroke={GRID} strokeWidth={1} />
            <text x={left - 6} y={8 + plotH * (1 - f) + 3} textAnchor="end" fontSize="9" fill={AXIS_TEXT}>
              {compactLkr(max * f)}
            </text>
          </g>
        ))}
        {months.map((m, i) => {
          const gx = left + i * slot + (slot - series.length * (barW + 2)) / 2;
          return (
            <g
              key={m.month}
              onMouseMove={(e) => {
                const box = ref.current?.getBoundingClientRect();
                if (box) setTip({ x: e.clientX - box.left, y: e.clientY - box.top, i, w: box.width });
              }}
            >
              <rect x={left + i * slot} y={0} width={slot} height={height - bottom} fill={tip?.i === i ? '#f5f5f4' : 'transparent'} />
              {m.values.map((v, j) => {
                const h = Math.max(0, (v / max) * plotH);
                return (
                  <path
                    key={j}
                    d={
                      h > 0
                        ? `M ${gx + j * (barW + 2)} ${8 + plotH} v ${-(h - Math.min(4, h))} q 0 ${-Math.min(4, h)} ${Math.min(4, barW / 2)} ${-Math.min(4, h)} h ${barW - 2 * Math.min(4, barW / 2)} q ${Math.min(4, barW / 2)} 0 ${Math.min(4, barW / 2)} ${Math.min(4, h)} v ${h - Math.min(4, h)} Z`
                        : ''
                    }
                    fill={series[j].color}
                  />
                );
              })}
              <text x={left + i * slot + slot / 2} y={height - 6} textAnchor="middle" fontSize="9" fill={AXIS_TEXT}>
                {monthLabel(m.month)}
              </text>
            </g>
          );
        })}
        <line x1={left} x2={width - 6} y1={8 + plotH} y2={8 + plotH} stroke="#a8a29e" strokeWidth={1} />
      </svg>
      {series.length > 1 && <Legend series={series} />}
      {tip && (
        <Tooltip x={tip.x} y={tip.y} containerWidth={tip.w}>
          <p className="mb-1 font-medium text-stone-900">
            {new Date(`${months[tip.i].month}-01T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
          </p>
          {series.map((s, j) => (
            <p key={s.key} className="flex items-center justify-between gap-4 text-stone-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-sm" style={{ background: s.color }} />
                {s.label}
              </span>
              <span className="tabular-nums text-stone-900">{lkr(months[tip.i].values[j])}</span>
            </p>
          ))}
        </Tooltip>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Trend line with crosshair

export function TrendLine({ points, series }: { points: { label: string; values: (number | null)[] }[]; series: Series[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<{ x: number; y: number; i: number; w: number } | null>(null);
  const width = 560;
  const height = 200;
  const left = 50;
  const bottom = 22;
  const plotW = width - left - 12;
  const plotH = height - bottom - 10;
  const all = points.flatMap((p) => p.values.filter((v): v is number => v !== null));
  const hi = niceMax(Math.max(1, ...all.map(Math.abs)));
  const lo = Math.min(0, ...all) < 0 ? -niceMax(Math.abs(Math.min(...all))) : 0;
  const y = (v: number) => 10 + plotH * (1 - (v - lo) / (hi - lo));
  const x = (i: number) => left + (points.length === 1 ? plotW / 2 : (i / (points.length - 1)) * plotW);

  return (
    <div
      ref={ref}
      className="relative"
      onMouseLeave={() => setTip(null)}
      onMouseMove={(e) => {
        const box = ref.current?.getBoundingClientRect();
        if (!box || !points.length) return;
        const scale = width / box.width;
        const px = (e.clientX - box.left) * scale;
        const i = Math.max(0, Math.min(points.length - 1, Math.round(((px - left) / plotW) * (points.length - 1))));
        setTip({ x: e.clientX - box.left, y: e.clientY - box.top, i, w: box.width });
      }}
    >
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full" role="img" aria-label="Trend line chart">
        {[lo, (lo + hi) / 2, hi].map((v) => (
          <g key={v}>
            <line x1={left} x2={width - 12} y1={y(v)} y2={y(v)} stroke={v === 0 ? '#a8a29e' : GRID} strokeWidth={1} />
            <text x={left - 6} y={y(v) + 3} textAnchor="end" fontSize="9" fill={AXIS_TEXT}>
              {compactLkr(v)}
            </text>
          </g>
        ))}
        {series.map((s, j) => {
          const pts = points.map((p, i) => (p.values[j] === null ? null : [x(i), y(p.values[j] as number)])).filter(Boolean) as number[][];
          return (
            <g key={s.key}>
              <polyline points={pts.map((p) => p.join(',')).join(' ')} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" />
              {pts.map((p, i) => (
                <circle key={i} cx={p[0]} cy={p[1]} r={tip?.i === i ? 4.5 : 3} fill={s.color} stroke={SURFACE} strokeWidth={2} />
              ))}
            </g>
          );
        })}
        {tip && <line x1={x(tip.i)} x2={x(tip.i)} y1={10} y2={10 + plotH} stroke="#a8a29e" strokeDasharray="3 3" />}
        {points.map((p, i) =>
          points.length <= 8 || i % Math.ceil(points.length / 8) === 0 ? (
            <text key={i} x={x(i)} y={height - 6} textAnchor="middle" fontSize="9" fill={AXIS_TEXT}>
              {p.label}
            </text>
          ) : null
        )}
      </svg>
      {series.length > 1 && <Legend series={series} />}
      {tip && (
        <Tooltip x={tip.x} y={tip.y} containerWidth={tip.w}>
          <p className="mb-1 font-medium text-stone-900">{points[tip.i].label}</p>
          {series.map((s, j) => (
            <p key={s.key} className="flex items-center justify-between gap-4 text-stone-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
                {s.label}
              </span>
              <span className="tabular-nums text-stone-900">{lkr(points[tip.i].values[j])}</span>
            </p>
          ))}
        </Tooltip>
      )}
    </div>
  );
}
