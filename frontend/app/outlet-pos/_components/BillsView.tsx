'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { posApi, posErrorMessage } from '@/lib/posApi';
import { formatDayTime, formatTime, money, quantity, rupees } from './format';
import { printReceipt } from './sale/print';
import type { Receipt } from './sale/useSale';
import type { PosSession } from './types';

type Payment = 'cash' | 'card' | 'split' | 'credit';
type OrderType = 'dine_in' | 'takeaway' | 'delivery';
type Sort = 'newest' | 'oldest' | 'highest' | 'lowest';
type Range = 'today' | 'yesterday' | 'week' | 'month' | 'custom';

type BillRow = {
  id: number;
  number: string;
  sold_at: string;
  cashier: string;
  counter: string | null;
  customer: string;
  order_type: OrderType | null;
  note: string | null;
  items: number;
  quantity: number;
  discount: number;
  amount: number;
  cash: number;
  card: number;
  balance: number;
  payment: Payment;
};
type BillList = {
  data: BillRow[];
  meta: { page: number; per_page: number; total: number; last_page: number; from: string; to: string };
  summary: { bills: number; total: number; average: number; discount: number; cash: number; card: number; credit: number };
  cashiers: { id: number; name: string; counter: string | null }[];
};
type BillDetail = Receipt & { note: string | null; payment: Payment };

const PAYMENTS: { key: Payment | ''; label: string }[] = [
  { key: '', label: 'All' },
  { key: 'cash', label: 'Cash' },
  { key: 'card', label: 'Card' },
  { key: 'split', label: 'Split' },
  { key: 'credit', label: 'Credit' },
];
const PAYMENT_LABEL: Record<Payment, string> = { cash: 'Cash', card: 'Card', split: 'Cash + card', credit: 'Credit' };
const ORDER_LABEL: Record<OrderType, string> = { dine_in: 'Dine-in', takeaway: 'Takeaway', delivery: 'Delivery' };
const RANGES: { key: Range; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'week', label: 'Last 7 days' },
  { key: 'month', label: 'This month' },
  { key: 'custom', label: 'Pick days' },
];

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function rangeDays(range: Range): { from: string; to: string } {
  const now = new Date();
  const day = (offset: number) => iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset));
  if (range === 'yesterday') return { from: day(-1), to: day(-1) };
  if (range === 'week') return { from: day(-6), to: day(0) };
  if (range === 'month') return { from: iso(new Date(now.getFullYear(), now.getMonth(), 1)), to: day(0) };
  return { from: day(0), to: day(0) };
}

type Filters = { range: Range; from: string; to: string; q: string; payment: Payment | ''; orderType: OrderType | ''; cashier: string; min: string; max: string; sort: Sort };
const START: Filters = { range: 'today', ...rangeDays('today'), q: '', payment: '', orderType: '', cashier: '', min: '', max: '', sort: 'newest' };

/** Bills: every bill at this outlet, with filters, totals for what's shown, and details with reprint. */
export default function BillsView({ session, active }: { session: PosSession; active: boolean }) {
  const [filters, setFilters] = useState<Filters>(START);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<BillList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState<number | null>(null);
  const paper = session.counter?.printer_paper ?? '80mm';

  // Typing in the search waits a moment before asking the server.
  useEffect(() => {
    const t = window.setTimeout(() => {
      setFilters((f) => (f.q === search.trim() ? f : { ...f, q: search.trim() }));
      setPage(1);
    }, 300);
    return () => window.clearTimeout(t);
  }, [search]);

  const load = useCallback(
    async (quiet = false) => {
      if (!quiet) setLoading(true);
      try {
        const res = await posApi().get('/outlet-pos/bills/list', {
          params: {
            from: filters.from,
            to: filters.to,
            q: filters.q || undefined,
            payment: filters.payment || undefined,
            order_type: filters.orderType || undefined,
            cashier: filters.cashier || undefined,
            min: filters.min || undefined,
            max: filters.max || undefined,
            sort: filters.sort,
            page,
          },
        });
        setData(res.data);
        setError('');
      } catch (err) {
        setError(posErrorMessage(err, "Couldn't load the bills."));
      } finally {
        setLoading(false);
      }
    },
    [filters, page],
  );

  // While today is in view, new bills show up on their own.
  useEffect(() => {
    if (!active) return;
    load();
    if (filters.to !== iso(new Date())) return;
    const t = window.setInterval(() => !document.hidden && load(true), 60_000);
    return () => window.clearInterval(t);
  }, [active, load, filters.to]);

  const set = (patch: Partial<Filters>) => {
    setFilters((f) => ({ ...f, ...patch }));
    setPage(1);
  };
  const pickRange = (range: Range) => (range === 'custom' ? set({ range }) : set({ range, ...rangeDays(range) }));
  const filtered = filters.q || filters.payment || filters.orderType || filters.cashier || filters.min || filters.max;
  const clearAll = () => {
    setSearch('');
    set({ q: '', payment: '', orderType: '', cashier: '', min: '', max: '' });
  };

  const s = data?.summary;
  const meta = data?.meta;
  const manyDays = filters.from !== filters.to;
  const firstShown = meta && meta.total ? (meta.page - 1) * meta.per_page + 1 : 0;
  const lastShown = meta ? Math.min(meta.page * meta.per_page, meta.total) : 0;

  return (
    <>
      <header className="pos-head">
        <div>
          <div className="pos-label">This outlet</div>
          <h1>Bills</h1>
        </div>
        <button type="button" className="pos-btn" onClick={() => load()}>
          Refresh
        </button>
      </header>

      <section className="pos-bill-filters" aria-label="Filters">
        <div className="pos-bill-row">
          <div className="pos-stock-chips" role="tablist" aria-label="Days">
            {RANGES.map((r) => (
              <button type="button" key={r.key} role="tab" aria-selected={filters.range === r.key} className="pos-stock-chip" onClick={() => pickRange(r.key)}>
                {r.label}
              </button>
            ))}
          </div>
          {filters.range === 'custom' && (
            <div className="pos-tools">
              <input type="date" className="pos-field" value={filters.from} max={filters.to} onChange={(e) => e.target.value && set({ from: e.target.value })} aria-label="From" />
              <span className="pos-label">to</span>
              <input type="date" className="pos-field" value={filters.to} min={filters.from} max={iso(new Date())} onChange={(e) => e.target.value && set({ to: e.target.value })} aria-label="To" />
            </div>
          )}
        </div>
        <div className="pos-bill-row">
          <div className="pos-search">
            <input className="pos-field" type="search" placeholder="Bill no, customer, item or table" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search bills" />
          </div>
          <div className="pos-stock-chips" role="tablist" aria-label="Payment">
            {PAYMENTS.map((p) => (
              <button type="button" key={p.key || 'all'} role="tab" aria-selected={filters.payment === p.key} className="pos-stock-chip" onClick={() => set({ payment: p.key })}>
                {p.label}
              </button>
            ))}
          </div>
        </div>
        <div className="pos-bill-row">
          <div className="pos-tools">
            <select className="pos-field pos-select" value={filters.orderType} onChange={(e) => set({ orderType: e.target.value as OrderType | '' })} aria-label="Order type">
              <option value="">All order types</option>
              {Object.entries(ORDER_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <select className="pos-field pos-select" value={filters.cashier} onChange={(e) => set({ cashier: e.target.value })} aria-label="Cashier">
              <option value="">All cashiers</option>
              {(data?.cashiers ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.counter ? ` · ${c.counter}` : ''}
                </option>
              ))}
            </select>
            <span className="pos-bill-amount">
              <input className="pos-field" inputMode="decimal" placeholder="Rs min" value={filters.min} onChange={(e) => set({ min: e.target.value.replace(/[^0-9.]/g, '') })} aria-label="Smallest amount" />
              <span className="pos-label">–</span>
              <input className="pos-field" inputMode="decimal" placeholder="Rs max" value={filters.max} onChange={(e) => set({ max: e.target.value.replace(/[^0-9.]/g, '') })} aria-label="Largest amount" />
            </span>
            <select className="pos-field pos-select" value={filters.sort} onChange={(e) => set({ sort: e.target.value as Sort })} aria-label="Sort">
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="highest">Highest amount</option>
              <option value="lowest">Lowest amount</option>
            </select>
            {filtered && (
              <button type="button" className="pos-link" onClick={clearAll}>
                Clear filters
              </button>
            )}
          </div>
        </div>
      </section>

      {error && (
        <div className="pos-banner" role="alert">
          <span>{error}</span>
          <button type="button" className="pos-link" onClick={() => load()}>
            Try again
          </button>
        </div>
      )}

      <section className="pos-kpis" aria-label="Totals for the bills shown">
        <div className="pos-kpi">
          <span className="pos-label">Sales{filtered ? ' (filtered)' : ''}</span>
          <span className="pos-kpi-value">
            <small>Rs</small>
            {s ? rupees(s.total) : '—'}
          </span>
          <span className="pos-label">{s ? `${s.bills} ${s.bills === 1 ? 'bill' : 'bills'} · average Rs ${money(s.average)}` : 'Loading'}</span>
        </div>
        <div className="pos-kpi">
          <span className="pos-label">Cash</span>
          <span className="pos-kpi-value">
            <small>Rs</small>
            {s ? rupees(s.cash) : '—'}
          </span>
          <span className="pos-label">Into the drawer</span>
        </div>
        <div className="pos-kpi">
          <span className="pos-label">Card</span>
          <span className="pos-kpi-value">
            <small>Rs</small>
            {s ? rupees(s.card) : '—'}
          </span>
          <span className="pos-label">To the bank</span>
        </div>
        <div className="pos-kpi">
          <span className="pos-label">On credit</span>
          <span className={`pos-kpi-value${s?.credit ? ' pos-accent' : ''}`}>
            <small>Rs</small>
            {s ? rupees(s.credit) : '—'}
          </span>
          <span className="pos-label">{s ? `Discounts given Rs ${money(s.discount)}` : ''}</span>
        </div>
      </section>

      <section aria-label="Bills">
        <div className="pos-section-head">
          <h2>{manyDays ? `${dayShort(filters.from)} – ${dayShort(filters.to)}` : dayShort(filters.from)}</h2>
          <span className="pos-label">{meta ? (meta.total ? `${firstShown}–${lastShown} of ${meta.total}` : 'No bills') : 'Loading'}</span>
        </div>

        {!data ? (
          <div className="pos-skel" style={{ height: 260 }} />
        ) : data.data.length === 0 ? (
          <p className="pos-empty">{filtered ? 'No bills match these filters.' : 'No bills on these days.'}</p>
        ) : (
          <div className={`pos-table${loading ? ' is-loading' : ''}`} role="table" aria-label="Bills">
            <div className="pos-tr pos-tr-bills is-head" role="row">
              <span className="pos-label">{manyDays ? 'When' : 'Time'}</span>
              <span className="pos-label">Bill</span>
              <span className="pos-label pos-hide-sm">Customer</span>
              <span className="pos-label pos-hide-sm">Cashier</span>
              <span className="pos-label pos-hide-sm">Type</span>
              <span className="pos-label pos-r pos-hide-sm">Items</span>
              <span className="pos-label">Paid by</span>
              <span className="pos-label pos-r">Amount</span>
            </div>
            {data.data.map((b) => (
              <div
                className="pos-tr pos-tr-bills pos-tr-click"
                role="row"
                key={b.id}
                tabIndex={0}
                title="Show the bill"
                onClick={() => setOpenId(b.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setOpenId(b.id);
                  }
                }}
              >
                <span className="pos-mono-cell">{manyDays ? formatDayTime(b.sold_at) : formatTime(b.sold_at)}</span>
                <span className="pos-mono-cell">{b.number}</span>
                <span className="pos-hide-sm">{b.customer}</span>
                <span className="pos-hide-sm">
                  {b.cashier}
                  {b.counter ? <span className="pos-label"> · {b.counter}</span> : null}
                </span>
                <span className="pos-hide-sm">
                  {b.order_type ? ORDER_LABEL[b.order_type] : '—'}
                  {b.note && /^Table /.test(b.note) ? <span className="pos-label"> · {b.note}</span> : null}
                </span>
                <span className="pos-r pos-num pos-hide-sm">{quantity(b.quantity)}</span>
                <span>
                  <span className={`pos-pay-tag is-${b.payment}`}>{PAYMENT_LABEL[b.payment]}</span>
                </span>
                <span className="pos-r pos-num">
                  <strong>{money(b.amount)}</strong>
                  {b.balance > 0 && <span className="pos-label pos-accent" style={{ display: 'block' }}>owes {money(b.balance)}</span>}
                </span>
              </div>
            ))}
          </div>
        )}

        {meta && meta.last_page > 1 && (
          <div className="pos-pager">
            <button type="button" className="pos-btn" disabled={page <= 1 || loading} onClick={() => setPage((p) => p - 1)}>
              ← Newer
            </button>
            <span className="pos-label">
              Page {meta.page} of {meta.last_page}
            </span>
            <button type="button" className="pos-btn" disabled={page >= meta.last_page || loading} onClick={() => setPage((p) => p + 1)}>
              Older →
            </button>
          </div>
        )}
      </section>

      {openId !== null && <BillModal id={openId} paper={paper} onClose={() => setOpenId(null)} />}
    </>
  );
}

function dayShort(isoDay: string): string {
  const d = new Date(`${isoDay}T00:00:00`);
  return Number.isNaN(d.getTime()) ? isoDay : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

/** One bill as it was printed, with how it was paid, and a reprint. */
function BillModal({ id, paper, onClose }: { id: number; paper: string; onClose: () => void }) {
  const [bill, setBill] = useState<BillDetail | null>(null);
  const [error, setError] = useState('');
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let live = true;
    posApi()
      .get(`/outlet-pos/bills/${id}`)
      .then((res) => live && setBill(res.data.data))
      .catch((err) => live && setError(posErrorMessage(err, "Couldn't load the bill.")));
    return () => {
      live = false;
    };
  }, [id]);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="pos-modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="pos-modal pos-bill-modal" role="dialog" aria-modal="true" aria-label={bill ? `Bill ${bill.number}` : 'Bill'}>
        <header className="pos-modal-head">
          <div>
            <span className="pos-label">Bill</span>
            <h2 className="pos-mono-cell">{bill?.number ?? '…'}</h2>
          </div>
          {bill && <span className={`pos-pay-tag is-${bill.payment}`}>{PAYMENT_LABEL[bill.payment]}</span>}
          <button ref={closeRef} type="button" className="pos-modal-x" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>

        {error ? (
          <p className="pos-error">{error}</p>
        ) : !bill ? (
          <div className="pos-skel" style={{ height: 220 }} />
        ) : (
          <>
            <div className="pos-rcv-meta">
              <div>
                <span className="pos-label">When</span>
                <strong>{formatDayTime(bill.sold_at)}</strong>
              </div>
              <div>
                <span className="pos-label">Cashier</span>
                <strong>{bill.cashier ?? '—'}</strong>
                {bill.counter && <span className="pos-label">{bill.counter}</span>}
              </div>
              <div>
                <span className="pos-label">Customer</span>
                <strong>{bill.customer}</strong>
              </div>
              <div>
                <span className="pos-label">Order</span>
                <strong>{bill.order_type ? ORDER_LABEL[bill.order_type] : '—'}</strong>
                {bill.note && <span className="pos-label">{bill.note}</span>}
              </div>
            </div>

            <div className="pos-table" role="table" aria-label="Items">
              <div className="pos-tr pos-tr-bill-items is-head" role="row">
                <span className="pos-label">Item</span>
                <span className="pos-label pos-r">Qty</span>
                <span className="pos-label pos-r">Price</span>
                <span className="pos-label pos-r">Discount</span>
                <span className="pos-label pos-r">Amount</span>
              </div>
              {bill.items.map((i, n) => (
                <div className="pos-tr pos-tr-bill-items" role="row" key={`${i.code}-${n}`}>
                  <span>
                    {i.name}
                    {i.code && <span className="pos-label" style={{ display: 'block' }}>{i.code}</span>}
                  </span>
                  <span className="pos-r pos-num">{quantity(i.quantity)}</span>
                  <span className="pos-r pos-num">{money(i.price)}</span>
                  <span className="pos-r pos-num">{i.discount > 0 ? `−${money(i.discount)}` : '—'}</span>
                  <span className="pos-r pos-num">
                    <strong>{money(i.amount)}</strong>
                  </span>
                </div>
              ))}
            </div>

            <div className="pos-rcv-sum">
              {bill.bill_discount > 0 && (
                <>
                  <div>
                    <span>Subtotal</span>
                    <span className="pos-num">Rs {money(bill.subtotal)}</span>
                  </div>
                  <div>
                    <span>Bill discount</span>
                    <span className="pos-num">− Rs {money(bill.bill_discount)}</span>
                  </div>
                </>
              )}
              <div className="is-total">
                <span>Total</span>
                <span className="pos-num">Rs {money(bill.total)}</span>
              </div>
              {bill.cash > 0 && (
                <div>
                  <span>Cash{bill.tendered > bill.cash ? ` (received Rs ${money(bill.tendered)})` : ''}</span>
                  <span className="pos-num">Rs {money(bill.cash)}</span>
                </div>
              )}
              {bill.change > 0 && (
                <div>
                  <span>Change given</span>
                  <span className="pos-num">Rs {money(bill.change)}</span>
                </div>
              )}
              {bill.card > 0 && (
                <div>
                  <span>Card</span>
                  <span className="pos-num">Rs {money(bill.card)}</span>
                </div>
              )}
              {bill.credit > 0 && (
                <div className="pos-accent">
                  <span>On credit</span>
                  <span className="pos-num">Rs {money(bill.credit)}</span>
                </div>
              )}
              {bill.points > 0 && (
                <div>
                  <span>Points earned</span>
                  <span className="pos-num">{money(bill.points)}</span>
                </div>
              )}
            </div>
          </>
        )}

        <footer className="pos-modal-foot">
          <button type="button" className="pos-btn" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="pos-btn pos-btn-accent"
            disabled={!bill || paper === 'none'}
            title={paper === 'none' ? 'This counter has no printer set' : 'Print this bill again'}
            onClick={() => bill && printReceipt(bill, paper)}
          >
            Reprint
          </button>
        </footer>
      </div>
    </div>
  );
}
