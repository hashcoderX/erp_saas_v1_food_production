'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';

export interface PickerStockItem {
  id: number;
  name: string;
  code?: string | null;
  unit?: string | null;
  type: string;
  status?: string | null;
  category?: string | null;
  description?: string | null;
  current_stock?: number | string | null;
  minimum_stock?: number | string | null;
  purchase_price?: number | string | null;
  unit_price?: number | string | null;
  sell_price?: number | string | null;
  expiry_date?: string | null;
  supplier_id?: number | null;
  supplier_name?: string | null;
  supplier?: { id?: number; name?: string } | null;
}

type Kind = 'raw_material' | 'finished_good';

const KIND_LABEL: Record<Kind, string> = { raw_material: 'raw materials', finished_good: 'finished products' };

const num = (v: unknown) => Number(v || 0);
const qty = (v: unknown) => num(v).toLocaleString(undefined, { maximumFractionDigits: 3 });
const money = (v: unknown) => num(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const supplierOf = (i: PickerStockItem) => i.supplier?.name || i.supplier_name || '';
const isLow = (i: PickerStockItem) => num(i.current_stock) <= num(i.minimum_stock);

/** Every word typed must appear somewhere in the item (name, code, category, supplier, description, unit). */
function matches(item: PickerStockItem, words: string[]) {
  if (!words.length) return true;
  const hay = [item.name, item.code, item.category, supplierOf(item), item.description, item.unit].join(' ').toLowerCase();
  return words.every((w) => hay.includes(w));
}

/** Lower is better: exact name, name starts with, code starts with, word in name, anywhere. */
function rank(item: PickerStockItem, q: string) {
  if (!q) return 5;
  const name = item.name.toLowerCase();
  const code = String(item.code || '').toLowerCase();
  if (name === q || code === q) return 0;
  if (name.startsWith(q)) return 1;
  if (code.startsWith(q)) return 2;
  if (name.split(/\s+/).some((w) => w.startsWith(q))) return 3;
  return 4;
}

function Highlight({ text, words }: { text: string; words: string[] }) {
  if (!words.length || !text) return <>{text}</>;
  const pattern = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  return (
    <>
      {text.split(pattern).map((part, i) =>
        words.includes(part.toLowerCase()) ? (
          <mark key={i} className="rounded-sm bg-amber-100 px-0 text-inherit">
            {part}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        )
      )}
    </>
  );
}

/**
 * Search box with a list of stock items for a GRN line. Picking an item adds it; typing a name that isn't
 * in stock offers to add it as a new item.
 */
export default function StockItemPicker({
  items,
  loading,
  kind,
  supplierId,
  supplierName,
  takenIds,
  onPick,
  onCreate,
  onSwitchKind,
}: {
  items: PickerStockItem[];
  loading: boolean;
  kind: Kind;
  supplierId: number;
  supplierName: string;
  takenIds: number[];
  onPick: (item: PickerStockItem) => void;
  onCreate: (name: string) => void;
  onSwitchKind: (kind: Kind) => void;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [category, setCategory] = useState('');
  const [supplierOnly, setSupplierOnly] = useState(false);
  const [lowOnly, setLowOnly] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  const q = query.trim().toLowerCase();
  const words = useMemo(() => q.split(/\s+/).filter(Boolean), [q]);
  const ofKind = useMemo(() => items.filter((i) => i.type === kind && i.status !== 'inactive'), [items, kind]);
  const categories = useMemo(
    () => Array.from(new Set(ofKind.map((i) => String(i.category || '').trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b)),
    [ofKind]
  );
  const fromSupplier = useMemo(() => (supplierId ? ofKind.filter((i) => Number(i.supplier_id || i.supplier?.id || 0) === supplierId).length : 0), [ofKind, supplierId]);

  const results = useMemo(() => {
    const list = ofKind.filter(
      (i) =>
        matches(i, words) &&
        (!category || String(i.category || '').trim() === category) &&
        (!supplierOnly || Number(i.supplier_id || i.supplier?.id || 0) === supplierId) &&
        (!lowOnly || isLow(i))
    );
    const mine = (i: PickerStockItem) => (supplierId && Number(i.supplier_id || i.supplier?.id || 0) === supplierId ? 0 : 1);
    return list.sort((a, b) => rank(a, q) - rank(b, q) || mine(a) - mine(b) || a.name.localeCompare(b.name)).slice(0, 200);
  }, [ofKind, words, q, category, supplierOnly, supplierId, lowOnly]);

  const otherKind: Kind = kind === 'raw_material' ? 'finished_good' : 'raw_material';
  const otherMatches = useMemo(
    () => (words.length ? items.filter((i) => i.type === otherKind && i.status !== 'inactive' && matches(i, words)).length : 0),
    [items, otherKind, words]
  );
  const exact = ofKind.some((i) => i.name.trim().toLowerCase() === q);
  const canCreate = q.length > 1 && !exact;
  const optionCount = results.length + (canCreate ? 1 : 0);
  const filtersOn = !!category || supplierOnly || lowOnly;

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const choose = (index: number) => {
    if (index < results.length) {
      const item = results[index];
      if (takenIds.includes(item.id)) return;
      onPick(item);
    } else if (canCreate) {
      onCreate(query.trim());
    } else {
      return;
    }
    setQuery('');
    setActive(0);
    inputRef.current?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(a + 1, Math.max(optionCount - 1, 0)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (open && optionCount > 0) choose(active);
    } else if (e.key === 'Escape') {
      if (open) {
        e.stopPropagation();
        setOpen(false);
      }
    }
  };

  const chip = (on: boolean) =>
    `rounded-full border px-2.5 py-1 text-xs transition ${on ? 'border-stone-900 bg-stone-900 text-white' : 'border-stone-300 bg-white text-stone-600 hover:bg-stone-50'}`;

  return (
    <div ref={boxRef} className="relative">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <svg className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="m21 21-4.35-4.35M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0Z" />
          </svg>
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={open && optionCount ? `${listId}-${active}` : undefined}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={onKeyDown}
            placeholder={loading ? 'Loading stock items…' : `Search ${ofKind.length} ${KIND_LABEL[kind]} by name, code, category or supplier`}
            className="w-full rounded-md border border-stone-300 bg-white py-2 pl-9 pr-8 text-sm text-stone-900 placeholder-stone-400 outline-none transition focus:border-stone-500 focus:ring-2 focus:ring-emerald-600/20"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded px-1 text-stone-400 hover:text-stone-700"
              aria-label="Clear search"
            >
              ×
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={() => setShowFilters((v) => !v)}
          aria-expanded={showFilters}
          className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-2 text-sm ${filtersOn ? 'border-stone-900 text-stone-900' : 'border-stone-300 text-stone-600'} bg-white hover:bg-stone-50`}
        >
          Filters{filtersOn && <span className="rounded-full bg-stone-900 px-1.5 text-[11px] text-white">{[category, supplierOnly, lowOnly].filter(Boolean).length}</span>}
        </button>
      </div>

      {showFilters && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md bg-stone-50 p-2">
          <select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setOpen(true);
            }}
            aria-label="Category"
            className="rounded-md border border-stone-300 bg-white px-2 py-1 text-xs text-stone-700"
          >
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <button type="button" disabled={!supplierId} onClick={() => { setSupplierOnly((v) => !v); setOpen(true); }} className={`${chip(supplierOnly)} disabled:opacity-40`} title={supplierId ? undefined : 'Choose the supplier first'}>
            {supplierName ? `From ${supplierName}` : 'This supplier'} ({fromSupplier})
          </button>
          <button type="button" onClick={() => { setLowOnly((v) => !v); setOpen(true); }} className={chip(lowOnly)}>
            Low on stock
          </button>
          {filtersOn && (
            <button type="button" onClick={() => { setCategory(''); setSupplierOnly(false); setLowOnly(false); }} className="text-xs text-stone-500 underline hover:text-stone-800">
              Clear filters
            </button>
          )}
        </div>
      )}

      {open && (
        <div className="absolute left-0 right-0 z-20 mt-1 overflow-hidden rounded-md border border-stone-200 bg-white shadow-lg">
          <div className="flex items-center justify-between border-b border-stone-100 px-3 py-1.5 text-[11px] text-stone-500">
            <span>
              {loading ? 'Loading…' : `${results.length}${results.length === 200 ? '+' : ''} of ${ofKind.length} ${KIND_LABEL[kind]}`}
              {filtersOn && ' · filtered'}
            </span>
            <span className="hidden sm:inline">↑ ↓ to move · Enter to add · Esc to close</span>
          </div>
          <ul ref={listRef} id={listId} role="listbox" className="max-h-80 overflow-y-auto py-1">
            {results.map((item, index) => {
              const taken = takenIds.includes(item.id);
              const buy = num(item.purchase_price) || num(item.unit_price);
              const sup = supplierOf(item);
              const mine = supplierId && Number(item.supplier_id || item.supplier?.id || 0) === supplierId;
              return (
                <li
                  key={item.id}
                  id={`${listId}-${index}`}
                  data-index={index}
                  role="option"
                  aria-selected={index === active}
                  aria-disabled={taken}
                  onMouseEnter={() => setActive(index)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    choose(index);
                  }}
                  className={`grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] gap-3 px-3 py-2 text-sm ${index === active ? 'bg-stone-100' : ''} ${taken ? 'cursor-default opacity-50' : ''}`}
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-stone-900">
                      <Highlight text={item.name} words={words} />
                      {item.code && (
                        <span className="ml-1.5 text-xs font-normal text-stone-500">
                          <Highlight text={item.code} words={words} />
                        </span>
                      )}
                      {taken && <span className="ml-1.5 text-xs font-normal text-emerald-700">· added</span>}
                    </p>
                    <p className="truncate text-xs text-stone-500">
                      {[item.category, sup && (mine ? `${sup} ✓` : sup), item.unit].filter(Boolean).join(' · ') || '—'}
                    </p>
                  </div>
                  <div className="text-right text-xs tabular-nums">
                    <p className={isLow(item) ? 'font-medium text-amber-700' : 'text-stone-700'}>
                      {qty(item.current_stock)} {item.unit || ''} in stock
                    </p>
                    <p className="text-stone-500">{buy > 0 ? `buy ${money(buy)}` : 'no buy price'}</p>
                  </div>
                </li>
              );
            })}
            {canCreate && (
              <li
                id={`${listId}-${results.length}`}
                data-index={results.length}
                role="option"
                aria-selected={active === results.length}
                onMouseEnter={() => setActive(results.length)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(results.length);
                }}
                className={`cursor-pointer border-t border-stone-100 px-3 py-2 text-sm ${active === results.length ? 'bg-emerald-50' : ''}`}
              >
                <span className="font-medium text-emerald-700">+ Add “{query.trim()}” as a new {kind === 'finished_good' ? 'finished product' : 'raw material'}</span>
                <span className="block text-xs text-stone-500">It is added to stock when the GRN is saved.</span>
              </li>
            )}
            {!loading && results.length === 0 && !canCreate && (
              <li className="px-3 py-6 text-center text-sm text-stone-500">
                {ofKind.length === 0
                  ? `There are no ${KIND_LABEL[kind]} in stock yet. Type a name to add a new one.`
                  : filtersOn
                    ? 'Nothing matches these filters.'
                    : 'Type to search.'}
              </li>
            )}
          </ul>
          {otherMatches > 0 && (
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                onSwitchKind(otherKind);
              }}
              className="block w-full border-t border-stone-100 bg-amber-50 px-3 py-2 text-left text-xs text-amber-900 hover:bg-amber-100"
            >
              {otherMatches} match{otherMatches === 1 ? '' : 'es'} in {KIND_LABEL[otherKind]}. Switch this GRN to {KIND_LABEL[otherKind]} →
            </button>
          )}
        </div>
      )}
    </div>
  );
}
