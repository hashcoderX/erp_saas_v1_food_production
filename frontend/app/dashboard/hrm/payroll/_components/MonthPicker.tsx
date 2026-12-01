'use client';

import { useEffect, useRef, useState } from 'react';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const toYm = (y: number, m: number) => `${y}-${String(m + 1).padStart(2, '0')}`;
const parseYm = (v: string) => {
  const match = /^(\d{4})-(\d{2})$/.exec(v || '');
  return match ? { y: Number(match[1]), m: Number(match[2]) - 1 } : null;
};
export const monthText = (v: string) => {
  const p = parseYm(v);
  return p ? new Date(p.y, p.m, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) : '';
};

/**
 * Month selector that works in every browser (the native month input is blank in Firefox).
 * Value is "YYYY-MM", or "" for no month when `allowEmpty` is set.
 */
export default function MonthPicker({
  id,
  value,
  onChange,
  allowEmpty = false,
  emptyLabel = 'All months',
  required = false,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  allowEmpty?: boolean;
  emptyLabel?: string;
  required?: boolean;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const current = parseYm(value);
  const now = new Date();
  const [viewYear, setViewYear] = useState(current?.y ?? now.getFullYear());

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const step = (delta: number) => {
    const base = current ?? { y: now.getFullYear(), m: now.getMonth() };
    const d = new Date(base.y, base.m + delta, 1);
    onChange(toYm(d.getFullYear(), d.getMonth()));
  };

  const pick = (m: number) => {
    onChange(toYm(viewYear, m));
    setOpen(false);
  };

  const arrow = 'flex h-full w-8 shrink-0 items-center justify-center text-stone-500 hover:bg-stone-100 hover:text-stone-800';

  return (
    <div ref={wrapRef} className="relative">
      <div className="flex h-[38px] items-stretch overflow-hidden rounded-md border border-stone-300 bg-white focus-within:border-stone-500 focus-within:ring-2 focus-within:ring-emerald-600/20">
        <button type="button" onClick={() => step(-1)} className={arrow} aria-label="Previous month">
          <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="m15 18-6-6 6-6" />
          </svg>
        </button>
        <button
          id={id}
          type="button"
          onClick={() => {
            setViewYear(current?.y ?? now.getFullYear());
            setOpen((o) => !o);
          }}
          aria-haspopup="dialog"
          aria-expanded={open}
          className="min-w-0 flex-1 truncate border-x border-stone-200 px-2 text-center text-sm text-stone-900 outline-none hover:bg-stone-50"
        >
          {current ? monthText(value) : <span className="text-stone-500">{allowEmpty ? emptyLabel : 'Choose month'}</span>}
        </button>
        <button type="button" onClick={() => step(1)} className={arrow} aria-label="Next month">
          <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="m9 18 6-6-6-6" />
          </svg>
        </button>
      </div>
      {/* Keeps native "required" validation working inside forms. */}
      {required && (
        <input tabIndex={-1} aria-hidden="true" required value={value} onChange={() => {}} className="pointer-events-none absolute bottom-0 left-1/2 h-px w-px opacity-0" />
      )}

      {open && (
        <div role="dialog" aria-label="Choose month" className="absolute left-0 z-40 mt-1 w-64 rounded-md border border-stone-200 bg-white p-3 shadow-lg">
          <div className="mb-2 flex items-center justify-between">
            <button type="button" onClick={() => setViewYear((y) => y - 1)} className="rounded p-1 text-stone-500 hover:bg-stone-100" aria-label="Previous year">
              ‹
            </button>
            <span className="text-sm font-semibold text-stone-900">{viewYear}</span>
            <button type="button" onClick={() => setViewYear((y) => y + 1)} className="rounded p-1 text-stone-500 hover:bg-stone-100" aria-label="Next year">
              ›
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1">
            {MONTHS.map((label, m) => {
              const selected = current?.y === viewYear && current?.m === m;
              const isNow = now.getFullYear() === viewYear && now.getMonth() === m;
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() => pick(m)}
                  className={`rounded px-2 py-1.5 text-sm transition-colors ${
                    selected ? 'bg-stone-900 text-white' : isNow ? 'border border-stone-300 text-stone-900 hover:bg-stone-100' : 'text-stone-700 hover:bg-stone-100'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
          <div className="mt-2 flex justify-between border-t border-stone-100 pt-2 text-xs">
            <button
              type="button"
              onClick={() => {
                onChange(toYm(now.getFullYear(), now.getMonth()));
                setOpen(false);
              }}
              className="text-stone-600 hover:text-stone-900"
            >
              This month
            </button>
            {allowEmpty && (
              <button
                type="button"
                onClick={() => {
                  onChange('');
                  setOpen(false);
                }}
                className="text-stone-600 hover:text-stone-900"
              >
                {emptyLabel}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
