'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';

export type SearchOption = {
  value: string;
  label: string;
  /** Shown under the label and searched too, e.g. a category or an employee code. */
  hint?: string | null;
};

type Props = {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: SearchOption[];
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  /** Lets the person clear the choice (for optional fields). */
  clearable?: boolean;
  emptyText?: string;
  /** Group options under their hint, e.g. departments under their category. */
  groupByHint?: boolean;
};

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').trim();

/** Every typed word must appear in the label or hint, in any order: "prod plan" finds "Production Planning". */
const matches = (o: SearchOption, query: string) => {
  const words = norm(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const hay = norm(`${o.label} ${o.hint || ''}`);
  return words.every((w) => hay.includes(w));
};

/** Earlier and whole-word matches first. */
const score = (o: SearchOption, query: string) => {
  const q = norm(query);
  const label = norm(o.label);
  if (!q) return 0;
  if (label === q) return 0;
  if (label.startsWith(q)) return 1;
  if (label.split(/\s+/).some((w) => w.startsWith(q))) return 2;
  if (label.includes(q)) return 3;
  return 4;
};

export default function SearchSelect({
  id,
  value,
  onChange,
  options,
  placeholder = 'Type to search',
  required = false,
  disabled = false,
  clearable = false,
  emptyText = 'No matches',
  groupByHint = false,
}: Props) {
  const autoId = useId();
  const inputId = id || `search-select-${autoId}`;
  const listId = `${inputId}-list`;
  const wrapRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);

  const selected = options.find((o) => o.value === value) || null;

  const results = useMemo(() => {
    const found = options.filter((o) => matches(o, query));
    if (!query.trim()) return found;
    return found
      .map((o, i) => ({ o, i, s: score(o, query) }))
      .sort((a, b) => a.s - b.s || a.i - b.i)
      .map((x) => x.o);
  }, [options, query]);

  // Close when clicking outside.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  // Keep the highlighted option in view.
  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const choose = (o: SearchOption) => {
    onChange(o.value);
    setQuery('');
    setOpen(false);
  };

  const openList = () => {
    if (disabled) return;
    setOpen(true);
    const i = results.findIndex((o) => o.value === value);
    setActive(i >= 0 ? i : 0);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) return openList();
      setActive((i) => Math.min(i + 1, results.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      if (open && results[active]) {
        e.preventDefault();
        choose(results[active]);
      }
    } else if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        setQuery('');
      }
    } else if (e.key === 'Tab') {
      setOpen(false);
      setQuery('');
    }
  };

  // While typing, show the query; otherwise show the chosen option.
  const shown = open ? query : selected?.label || '';

  let lastGroup: string | null | undefined;

  return (
    <div ref={wrapRef} className="relative">
      <input
        id={inputId}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && results[active] ? `${listId}-${active}` : undefined}
        autoComplete="off"
        disabled={disabled}
        value={shown}
        placeholder={open && selected ? selected.label : placeholder}
        onFocus={openList}
        onClick={openList}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          if (!open) setOpen(true);
        }}
        onKeyDown={onKeyDown}
        className="w-full rounded-md border border-stone-300 bg-white py-2 pl-3 pr-16 text-sm text-stone-900 placeholder-stone-400 outline-none transition focus:border-stone-500 focus:ring-2 focus:ring-emerald-600/20 disabled:cursor-not-allowed disabled:bg-stone-100"
      />
      {/* Keeps native "required" validation working, since the visible input holds search text. */}
      {required && (
        <input
          tabIndex={-1}
          aria-hidden="true"
          required
          value={value}
          onChange={() => {}}
          className="pointer-events-none absolute bottom-0 left-1/2 h-px w-px opacity-0"
        />
      )}
      <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center gap-1 pr-2">
        {clearable && value && !disabled && (
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              onChange('');
              setQuery('');
            }}
            className="pointer-events-auto rounded p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
            aria-label="Clear"
          >
            <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>
        )}
        <svg className={`h-4 w-4 text-stone-400 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="m6 9 6 6 6-6" />
        </svg>
      </div>

      {open && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-md border border-stone-200 bg-white py-1 text-sm shadow-lg"
        >
          {results.length === 0 ? (
            <li className="px-3 py-2 text-stone-500">{options.length === 0 ? 'Nothing to choose from yet' : emptyText}</li>
          ) : (
            results.map((o, i) => {
              const showGroup = groupByHint && !query.trim() && o.hint !== lastGroup;
              lastGroup = o.hint;
              return (
                <li key={o.value} role="presentation">
                  {showGroup && (
                    <p className="border-t border-stone-100 px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-stone-400 first:border-t-0">
                      {o.hint || 'Other'}
                    </p>
                  )}
                  <div
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={o.value === value}
                    data-index={i}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => choose(o)}
                    className={`flex cursor-pointer items-center justify-between gap-3 px-3 py-1.5 ${
                      i === active ? 'bg-stone-100' : ''
                    } ${o.value === value ? 'font-medium text-stone-900' : 'text-stone-700'}`}
                  >
                    <span className="min-w-0">
                      <span className="block truncate">{o.label}</span>
                      {o.hint && (!groupByHint || query.trim()) && <span className="block truncate text-xs text-stone-500">{o.hint}</span>}
                    </span>
                    {o.value === value && (
                      <svg className="h-4 w-4 shrink-0 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="m5 13 4 4L19 7" />
                      </svg>
                    )}
                  </div>
                </li>
              );
            })
          )}
        </ul>
      )}
    </div>
  );
}
