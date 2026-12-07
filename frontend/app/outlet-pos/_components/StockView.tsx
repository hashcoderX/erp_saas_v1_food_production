'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { posApi, posErrorMessage } from '@/lib/posApi';
import { hhmm, money, quantity, rupees } from './format';
import type { StockItem, StockList } from './types';

type Show = 'all' | 'low' | 'out' | 'incoming';
type Sort = 'name' | 'available' | 'price' | 'value';

const SHOWS: { key: Show; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'low', label: 'Running low' },
  { key: 'out', label: 'Sold out' },
  { key: 'incoming', label: 'On the way' },
];
const SORTS: { key: Sort; label: string }[] = [
  { key: 'name', label: 'Name' },
  { key: 'available', label: 'Least available first' },
  { key: 'price', label: 'Highest price first' },
  { key: 'value', label: 'Highest value first' },
];

const STATE_LABEL: Record<StockItem['state'], string> = { ok: 'In stock', low: 'Running low', out: 'Sold out' };

/**
 * Stock: everything this outlet holds, with the selling price and what's available to sell right now.
 * Available is what has been received, less what was sold and what is on open tables, so it matches the
 * selling screen. Stock still on the way from the factory is shown, but counts only once it's received.
 */
export default function StockView({ active, onReceive }: { active: boolean; onReceive: () => void }) {
  const [data, setData] = useState<StockList | null>(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('All');
  const [show, setShow] = useState<Show>('all');
  const [sort, setSort] = useState<Sort>('name');

  const load = useCallback(async () => {
    try {
      const res = await posApi().get('/outlet-pos/stock');
      setData(res.data.data);
      setError('');
    } catch (err) {
      setError(posErrorMessage(err, "Couldn't load the stock."));
    }
  }, []);

  // Load when opened, and keep it fresh every minute while it's on screen.
  useEffect(() => {
    if (!active) return;
    load();
    const timer = window.setInterval(() => !document.hidden && load(), 60_000);
    return () => window.clearInterval(timer);
  }, [active, load]);

  const rows = useMemo(() => {
    if (!data) return [];
    const term = q.trim().toLowerCase();
    const list = data.items.filter(
      (i) =>
        (category === 'All' || i.category === category) &&
        (show === 'all' || (show === 'incoming' ? i.incoming > 0 : i.state === show)) &&
        (!term || i.name.toLowerCase().includes(term) || i.code.toLowerCase().includes(term)),
    );
    const by: Record<Sort, (a: StockItem, b: StockItem) => number> = {
      name: (a, b) => a.name.localeCompare(b.name),
      available: (a, b) => a.available - b.available || a.name.localeCompare(b.name),
      price: (a, b) => b.price - a.price || a.name.localeCompare(b.name),
      value: (a, b) => b.value - a.value || a.name.localeCompare(b.name),
    };
    return [...list].sort(by[sort]);
  }, [data, q, category, show, sort]);

  const shownValue = rows.reduce((s, i) => s + i.value, 0);
  const s = data?.summary;
  const count = (k: Show) => (!s ? 0 : k === 'all' ? s.items : k === 'low' ? s.low : k === 'out' ? s.out : s.incoming);

  return (
    <>
      <header className="pos-head">
        <div>
          <div className="pos-label">This outlet{data ? ` · updated ${hhmm(new Date(data.generated_at))}` : ''}</div>
          <h1>Stock</h1>
        </div>
        <button type="button" className="pos-btn" onClick={load}>
          Refresh
        </button>
      </header>

      {error && (
        <div className="pos-banner" role="alert">
          <span>{error}</span>
          <button type="button" className="pos-link" onClick={load}>
            Try again
          </button>
        </div>
      )}

      <section className="pos-kpis" aria-label="Stock summary">
        <div className="pos-kpi">
          <span className="pos-label">Items in stock</span>
          <span className="pos-kpi-value">{s ? s.in_stock : '—'}</span>
          <span className="pos-label">{s ? `of ${s.items} items this outlet holds` : 'Loading'}</span>
        </div>
        <div className="pos-kpi">
          <span className="pos-label">Stock value</span>
          <span className="pos-kpi-value">
            <small>Rs</small>
            {s ? rupees(s.value) : '—'}
          </span>
          <span className="pos-label">At selling price</span>
        </div>
        <button type="button" className="pos-kpi pos-kpi-btn" onClick={() => setShow('low')} disabled={!s?.low}>
          <span className="pos-label">Running low</span>
          <span className={`pos-kpi-value${s?.low ? ' pos-accent' : ''}`}>{s ? s.low : '—'}</span>
          <span className="pos-label">At or below the minimum</span>
        </button>
        <button type="button" className="pos-kpi pos-kpi-btn" onClick={() => setShow('out')} disabled={!s?.out}>
          <span className="pos-label">Sold out</span>
          <span className={`pos-kpi-value${s?.out ? ' pos-down' : ''}`}>{s ? s.out : '—'}</span>
          <span className="pos-label">Nothing left to sell</span>
        </button>
      </section>

      {!!s?.incoming && (
        <div className="pos-incoming" role="status">
          <span>
            <strong>
              {s.incoming} {s.incoming === 1 ? 'item is' : 'items are'} on the way from the factory.
            </strong>{' '}
            They can be sold once they&apos;re received.
          </span>
          <button type="button" className="pos-btn pos-btn-accent" onClick={onReceive}>
            Receive stock →
          </button>
        </div>
      )}

      <section aria-label="Items">
        <div className="pos-section-head pos-stock-tools">
          <div className="pos-stock-chips" role="tablist" aria-label="Show">
            {SHOWS.map((x) => (
              <button type="button" key={x.key} role="tab" aria-selected={show === x.key} className="pos-stock-chip" onClick={() => setShow(x.key)}>
                {x.label}
                <span>{count(x.key)}</span>
              </button>
            ))}
          </div>
          <div className="pos-tools">
            <div className="pos-search">
              <input className="pos-field" type="search" placeholder="Item name or code" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find item" />
            </div>
            <select className="pos-field pos-select" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category">
              <option value="All">All categories</option>
              {(data?.categories ?? []).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select className="pos-field pos-select" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort">
              {SORTS.map((x) => (
                <option key={x.key} value={x.key}>
                  {x.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {!data ? (
          <div className="pos-skel" style={{ height: 240 }} />
        ) : data.items.length === 0 ? (
          <p className="pos-empty">Nothing has been received at this outlet yet. Stock the factory sends shows up here once it&apos;s checked in under Receive stock.</p>
        ) : rows.length === 0 ? (
          <p className="pos-empty">No items match.</p>
        ) : (
          <div className="pos-table" role="table" aria-label="Stock">
            <div className="pos-tr pos-tr-stock is-head" role="row">
              <span className="pos-label">Item</span>
              <span className="pos-label pos-r">Sell price</span>
              <span className="pos-label pos-r">Available</span>
              <span className="pos-label pos-r pos-hide-sm">Received</span>
              <span className="pos-label pos-r pos-hide-sm">Sold</span>
              <span className="pos-label pos-r pos-hide-sm">On tables</span>
              <span className="pos-label pos-r pos-hide-sm">On the way</span>
              <span className="pos-label pos-r pos-hide-sm">Value</span>
            </div>
            {rows.map((i) => (
              <div className={`pos-tr pos-tr-stock is-${i.state}`} role="row" key={i.id}>
                <span className="pos-stock-name">
                  <strong>{i.name}</strong>
                  <span className="pos-label">{[i.code, i.category].filter(Boolean).join(' · ')}</span>
                </span>
                <span className="pos-r pos-num">Rs {money(i.price)}</span>
                <span className="pos-r pos-stock-avail">
                  <strong className="pos-num">
                    {quantity(Math.max(i.available, 0))}
                    {i.unit ? <small> {i.unit}</small> : null}
                  </strong>
                  <span className={`pos-stock-tag is-${i.state}`}>
                    {STATE_LABEL[i.state]}
                    {i.state === 'low' && i.minimum > 0 ? ` · min ${quantity(i.minimum)}` : ''}
                  </span>
                </span>
                <span className="pos-r pos-num pos-hide-sm">{quantity(i.received)}</span>
                <span className="pos-r pos-num pos-hide-sm">{quantity(i.sold)}</span>
                <span className="pos-r pos-num pos-hide-sm">{i.on_tables ? quantity(i.on_tables) : '—'}</span>
                <span className="pos-r pos-num pos-hide-sm">{i.incoming ? <span className="pos-accent">+{quantity(i.incoming)}</span> : '—'}</span>
                <span className="pos-r pos-num pos-hide-sm">{money(i.value)}</span>
              </div>
            ))}
            <div className="pos-tr pos-tr-stock pos-stock-foot" role="row">
              <span className="pos-label">
                {rows.length} {rows.length === 1 ? 'item' : 'items'} shown
              </span>
              <span />
              <span />
              <span className="pos-hide-sm" />
              <span className="pos-hide-sm" />
              <span className="pos-hide-sm" />
              <span className="pos-hide-sm" />
              <strong className="pos-r pos-num">Rs {money(shownValue)}</strong>
            </div>
          </div>
        )}
        <p className="pos-stock-note">
          Available = received − sold − on open tables. Items on a table come off as soon as they&apos;re sent to the kitchen. Stock on the way counts once it&apos;s received.
        </p>
      </section>
    </>
  );
}
