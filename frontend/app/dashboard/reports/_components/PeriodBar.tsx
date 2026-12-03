'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';

/** Title, period shortcuts, custom dates and actions, shared by the period reports. */
export default function PeriodBar({
  title,
  subtitle,
  presets,
  preset,
  from,
  to,
  onPreset,
  onFrom,
  onTo,
  actions,
}: {
  title: string;
  subtitle: string;
  presets: { key: string; label: string }[];
  preset: string;
  from: string;
  to: string;
  onPreset: (key: string) => void;
  onFrom: (v: string) => void;
  onTo: (v: string) => void;
  actions?: ReactNode;
}) {
  return (
    <div className="no-print space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/dashboard/reports" className="text-xs text-stone-500 hover:text-stone-800">
            ← Reports
          </Link>
          <h1 className="mt-1 text-xl font-semibold text-stone-900">{title}</h1>
          <p className="mt-0.5 max-w-3xl text-sm text-stone-500">{subtitle}</p>
        </div>
        <div className="flex gap-2">{actions}</div>
      </div>
      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-stone-200 bg-white p-4">
        <div className="flex flex-wrap gap-1.5">
          {presets.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => onPreset(p.key)}
              className={`rounded-md px-3 py-1.5 text-sm ${preset === p.key ? 'bg-stone-900 text-white' : 'border border-stone-300 bg-white text-stone-700 hover:bg-stone-50'}`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-end gap-2">
          <label className="text-xs text-stone-600">
            From
            <input type="date" value={from} max={to} onChange={(e) => onFrom(e.target.value)} className="mt-1 block rounded-md border border-stone-300 px-2 py-1.5 text-sm text-stone-900" />
          </label>
          <label className="text-xs text-stone-600">
            To
            <input type="date" value={to} min={from} onChange={(e) => onTo(e.target.value)} className="mt-1 block rounded-md border border-stone-300 px-2 py-1.5 text-sm text-stone-900" />
          </label>
        </div>
      </div>
    </div>
  );
}
