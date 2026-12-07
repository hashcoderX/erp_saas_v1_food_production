'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { posApi, posErrorMessage } from '@/lib/posApi';
import type { Bill, Dashboard, Period, PosSession } from './types';
import {
  COUNTER_STATE_LABELS,
  deviceLabel,
  formatDayTime,
  formatHeadingDate,
  hhmm,
  formatTime,
  money,
  paymentColour,
  paymentLabel,
  quantity,
  rupees,
  shortAmount,
  trend,
} from './format';

const REFRESH_MS = 60_000;
const PERIOD_KEY = 'pos_dashboard_period';
const PERIODS: { key: Period; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'week', label: 'This week' },
  { key: 'month', label: 'This month' },
];

type Props = {
  session: PosSession;
  onOpenSale: () => void;
  onOpenView: (view: 'bills' | 'stock' | 'counters' | 'receive') => void;
  onIncoming?: (count: number) => void;
};

/**
 * The outlet's live dashboard. The first load shows placeholders; after that figures are refreshed quietly
 * in the background (every minute while the screen is in view) and the page never blanks or reloads.
 */
export default function DashboardView({ session, onOpenSale, onOpenView, onIncoming }: Props) {
  const [period, setPeriod] = useState<Period>(() => {
    if (typeof window === 'undefined') return 'today';
    const saved = sessionStorage.getItem(PERIOD_KEY) as Period | null;
    return saved && PERIODS.some((p) => p.key === saved) ? saved : 'today';
  });
  const [data, setData] = useState<Dashboard | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [lastOk, setLastOk] = useState<Date | null>(null);
  const [now, setNow] = useState(() => new Date());
  const latest = useRef(0);
  const lastFetch = useRef(0);

  const load = useCallback(async (which: Period, quiet: boolean) => {
    const id = ++latest.current;
    lastFetch.current = Date.now();
    if (!quiet) setLoading(true);
    try {
      const res = await posApi().get('/outlet-pos/dashboard', { params: { period: which } });
      if (id !== latest.current) return; // a newer request (e.g. another period) has been sent
      setData(res.data?.data ?? null);
      onIncoming?.(Number(res.data?.data?.incoming_transfers ?? 0));
      setError('');
      setLastOk(new Date());
    } catch (err) {
      if (id !== latest.current) return;
      setError(posErrorMessage(err, "Couldn't update the figures."));
    } finally {
      if (id === latest.current) setLoading(false);
    }
  }, [onIncoming]);

  // Load when the period changes; keep the old figures on screen until the new ones arrive.
  useEffect(() => {
    try {
      sessionStorage.setItem(PERIOD_KEY, period);
    } catch {
      /* ignore */
    }
    load(period, false);
  }, [period, load]);

  // Quiet refresh: every minute while visible, straight away when the screen comes back or the internet returns.
  useEffect(() => {
    const tick = () => {
      setNow(new Date());
      if (!document.hidden) load(period, true);
    };
    const timer = window.setInterval(tick, REFRESH_MS);
    const onVisible = () => {
      if (!document.hidden && Date.now() - lastFetch.current > REFRESH_MS / 2) tick();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onVisible);
    };
  }, [period, load]);

  const compare = data?.period.compare_label ?? '';
  const outletName = data?.outlet.name ?? session.outlet.name;
  const live = !error;

  return (
    <>
      <header className="pos-head">
        <div>
          <div className="pos-label">
            <span className={`pos-live-dot${live ? '' : ' is-off'}`} aria-hidden />
            {outletName} · {live ? 'Live' : `Not updating${lastOk ? ` · last ${hhmm(lastOk)}` : ''}`}
          </div>
          <h1>{formatHeadingDate(now)}</h1>
        </div>
        <div className="pos-tools">
          <BillSearch />
          <select
            className="pos-field pos-select"
            value={period}
            onChange={(e) => setPeriod(e.target.value as Period)}
            aria-label="Period"
          >
            {PERIODS.map((p) => (
              <option key={p.key} value={p.key}>
                {p.label}
              </option>
            ))}
          </select>
          <button type="button" className="pos-btn pos-btn-accent" onClick={onOpenSale}>
            Open POS →
          </button>
        </div>
      </header>

      {!!data?.incoming_transfers && (
        <div className="pos-incoming" role="status">
          <span>
            <strong>{data.incoming_transfers === 1 ? 'A stock transfer' : `${data.incoming_transfers} stock transfers`}</strong> from the factory{' '}
            {data.incoming_transfers === 1 ? 'is' : 'are'} waiting to be received. The stock isn&apos;t counted here until it&apos;s received.
          </span>
          <button type="button" className="pos-btn pos-btn-accent" onClick={() => onOpenView('receive')}>
            Receive stock →
          </button>
        </div>
      )}

      {error && data && (
        <div className="pos-banner" role="status">
          <span>{error} Showing the figures from {lastOk ? hhmm(lastOk) : 'earlier'}.</span>
          <button type="button" className="pos-link" onClick={() => load(period, false)}>
            Try again
          </button>
        </div>
      )}

      {!data ? (
        error ? (
          <div className="pos-banner" role="alert">
            <span>{error}</span>
            <button type="button" className="pos-link" onClick={() => load(period, false)}>
              Try again
            </button>
          </div>
        ) : (
          <DashboardSkeleton />
        )
      ) : (
        <>
          <section className="pos-kpis" aria-label="Key figures" style={{ opacity: loading ? 0.6 : 1, transition: 'opacity .15s' }}>
            <KpiTile label="Sales" value={data.kpis.sales} compare={compare} money />
            <KpiTile label="Bills" value={data.kpis.bills} compare={compare} />
            <KpiTile label="Average bill" value={data.kpis.average_bill} compare={compare} money />
            <KpiTile label="Items sold" value={data.kpis.items} compare={compare} />
          </section>

          <div className="pos-grid-2" style={{ opacity: loading ? 0.6 : 1, transition: 'opacity .15s' }}>
            <SalesChart data={data} />
            <Payments payments={data.payments} />
          </div>

          <div className="pos-grid-3" style={{ opacity: loading ? 0.6 : 1, transition: 'opacity .15s' }}>
            <Cashiers rows={data.cashiers} />
            <Counters rows={data.counters} onManage={() => onOpenView('counters')} />
            <RunningLow low={data.low_stock} onOpen={() => onOpenView('stock')} />
          </div>

          <LatestBills bills={data.bills} periodKey={data.period.key} onAll={() => onOpenView('bills')} />
        </>
      )}
    </>
  );
}

/* ---------------------------------------------------------------------------------------------- */

function KpiTile({ label, value, compare, money: isMoney }: { label: string; value: { value: number; previous: number }; compare: string; money?: boolean }) {
  const t = trend(value.value, value.previous);
  return (
    <div className="pos-kpi">
      <span className="pos-label">{label}</span>
      <span className="pos-kpi-value">
        {isMoney && <small>Rs</small>}
        {isMoney ? rupees(value.value) : quantity(value.value)}
      </span>
      <span className={`pos-label ${t.dir === 'up' ? 'pos-up' : t.dir === 'down' ? 'pos-down' : ''}`}>
        {t.text} {compare}
      </span>
    </div>
  );
}

function SalesChart({ data }: { data: Dashboard }) {
  const buckets = data.buckets;
  const max = Math.max(0, ...buckets.map((b) => b.value));
  const peak = max > 0 ? buckets.find((b) => b.value === max) : undefined;
  const byHour = data.period.key === 'today' || data.period.key === 'yesterday';
  const many = buckets.length > 16;

  return (
    <section className="pos-span-2" aria-label={byHour ? 'Sales by hour' : 'Sales by day'}>
      <div className="pos-section-head">
        <h2>{byHour ? 'Sales by hour' : 'Sales by day'}</h2>
        <span className="pos-label">Rs{peak ? ` · peak ${peak.title}` : ' · no sales yet'}</span>
      </div>
      <div className="pos-chart" role="img" aria-label={buckets.map((b) => `${b.title}: Rs ${rupees(b.value)}`).join(', ')}>
        {buckets.map((b) => (
          <div className="pos-bar-col" key={b.title} title={`${b.title} · Rs ${money(b.value)}`}>
            <span className="pos-bar-val">{b.value > 0 && !many ? shortAmount(b.value) : ' '}</span>
            <div
              className={`pos-bar${b.value === 0 ? ' is-empty' : peak && b === peak ? ' is-peak' : ''}`}
              style={{ height: max > 0 && b.value > 0 ? `${Math.max(2, (b.value / max) * 100)}%` : '1px' }}
            />
          </div>
        ))}
      </div>
      <div className="pos-chart-axis" aria-hidden>
        {buckets.map((b, i) => (
          <span key={b.title}>{!many || i % 2 === 0 || b === peak ? b.label : ' '}</span>
        ))}
      </div>
    </section>
  );
}

function Payments({ payments }: { payments: Dashboard['payments'] }) {
  const total = payments.reduce((s, p) => s + p.amount, 0);
  return (
    <section aria-label="Payments">
      <div className="pos-section-head">
        <h2>Payments</h2>
        <span className="pos-label">Rs {rupees(total)}</span>
      </div>
      {total <= 0 ? (
        <p className="pos-empty">No payments in this period.</p>
      ) : (
        <>
          <div className="pos-stack" aria-hidden>
            {payments.map((p) => (
              <span key={p.type} style={{ width: `${(p.amount / total) * 100}%`, background: paymentColour(p.type) }} />
            ))}
          </div>
          {payments.map((p) => (
            <div className="pos-row pos-pay-row" key={p.type}>
              <span className="pos-swatch" style={{ background: paymentColour(p.type) }} />
              <span>{paymentLabel(p.type)}</span>
              <span className="pos-label pos-num" style={{ textAlign: 'right' }}>
                {Math.round((p.amount / total) * 100)}%
              </span>
              <span className="pos-amount">{rupees(p.amount)}</span>
            </div>
          ))}
        </>
      )}
    </section>
  );
}

function Cashiers({ rows }: { rows: Dashboard['cashiers'] }) {
  const top = Math.max(0, ...rows.map((r) => r.sales));
  return (
    <section aria-label="Cashiers">
      <div className="pos-section-head">
        <h2>Cashiers</h2>
        <span className="pos-label">By sales</span>
      </div>
      {rows.length === 0 ? (
        <p className="pos-empty">No cashiers registered yet. A manager adds them in the ERP.</p>
      ) : (
        rows.map((r, i) => (
          <div className="pos-cashier" key={`${r.name}-${i}`}>
            <div className="pos-cashier-top">
              <span>{r.name}</span>
              <span className="pos-num">{rupees(r.sales)}</span>
            </div>
            <div className={`pos-meter${i === 0 && r.sales > 0 ? ' is-top' : ''}`}>
              <span style={{ width: top > 0 ? `${(r.sales / top) * 100}%` : '0%' }} />
            </div>
            <span className="pos-label">
              {[r.counter_name, `${r.bills} ${r.bills === 1 ? 'bill' : 'bills'}`, r.status !== 'active' ? 'switched off' : null].filter(Boolean).join(' · ')}
            </span>
          </div>
        ))
      )}
    </section>
  );
}

function Counters({ rows, onManage }: { rows: Dashboard['counters']; onManage: () => void }) {
  const usable = rows.filter((r) => r.state !== 'off');
  const up = usable.filter((r) => r.state === 'selling' || r.state === 'online').length;
  return (
    <section aria-label="Counters">
      <div className="pos-section-head">
        <h2>Counters</h2>
        <span className="pos-label">{rows.length ? `${up}/${usable.length} online` : 'None yet'}</span>
      </div>
      {rows.length === 0 ? (
        <p className="pos-empty">
          No counters yet.{' '}
          <button type="button" className="pos-link" onClick={onManage}>
            Counters →
          </button>
        </p>
      ) : (
        rows.map((r, i) => (
          <div className="pos-row pos-counter-row" key={`${r.counter_name}-${i}`}>
            <span className={`pos-dot is-${r.state}`} aria-hidden />
            <span style={{ minWidth: 0 }}>
              <strong style={{ fontWeight: 700 }}>{r.counter_name}</strong>
              <span style={{ color: 'var(--pos-muted)' }}> · {r.cashier}</span>
              <span className="pos-label" style={{ display: 'block', marginTop: 2 }}>
                {deviceLabel(r.pos_device)}
                {r.last_sale_at ? ` · last bill ${formatTime(r.last_sale_at)}` : ''}
              </span>
            </span>
            <span className={`pos-label pos-state-${r.state}`}>{COUNTER_STATE_LABELS[r.state] ?? r.state}</span>
          </div>
        ))
      )}
    </section>
  );
}

function RunningLow({ low, onOpen }: { low: Dashboard['low_stock']; onOpen: () => void }) {
  return (
    <section aria-label="Running low">
      <div className="pos-section-head">
        <h2>Running low</h2>
        <span className="pos-label">{low.count ? `${low.count} ${low.count === 1 ? 'item' : 'items'}` : 'All stocked'}</span>
      </div>
      {low.items.length === 0 ? (
        <p className="pos-empty">Nothing is at or below its minimum stock.</p>
      ) : (
        <>
          {low.items.map((item, i) => (
            <div className="pos-row pos-low-row" key={`${item.name}-${i}`}>
              <span style={{ minWidth: 0 }}>
                {item.name}
                <span className="pos-label" style={{ display: 'block', marginTop: 2 }}>
                  Minimum {quantity(item.minimum)}
                  {item.unit ? ` ${item.unit}` : ''}
                </span>
              </span>
              <span className={`pos-amount ${item.available <= 0 ? 'pos-down' : 'pos-accent'}`}>
                {item.available <= 0 ? 'Out' : `${quantity(item.available)}${item.unit ? ` ${item.unit}` : ''}`}
              </span>
            </div>
          ))}
          <div style={{ paddingTop: 12 }}>
            <button type="button" className="pos-link" onClick={onOpen}>
              {low.count > low.items.length ? `All ${low.count} · ` : ''}Request stock →
            </button>
          </div>
        </>
      )}
    </section>
  );
}

function paidBy(bill: Bill): string {
  if (bill.balance > 0 && bill.balance >= bill.amount) return 'On credit';
  if (bill.balance > 0) return `${paymentLabel(bill.payment_type)} + credit`;
  return paymentLabel(bill.payment_type);
}

function LatestBills({ bills, periodKey, onAll }: { bills: Bill[]; periodKey: Period; onAll: () => void }) {
  const showDay = periodKey === 'week' || periodKey === 'month';
  return (
    <section aria-label="Latest bills">
      <div className="pos-section-head">
        <h2>Latest bills</h2>
        <button type="button" className="pos-link" onClick={onAll}>
          All bills →
        </button>
      </div>
      {bills.length === 0 ? (
        <p className="pos-empty">No bills in this period.</p>
      ) : (
        <div className="pos-table" role="table">
          <div className="pos-tr is-head" role="row">
            <span className="pos-label">No.</span>
            <span className="pos-label">Counter</span>
            <span className="pos-label">Customer</span>
            <span className="pos-label">Paid by</span>
            <span className="pos-label" style={{ textAlign: 'right' }}>
              Amount
            </span>
            <span className="pos-label" style={{ textAlign: 'right' }}>
              {showDay ? 'When' : 'Time'}
            </span>
          </div>
          {bills.map((b) => (
            <div className="pos-tr" role="row" key={b.id}>
              <span className="pos-mono-cell">{b.number}</span>
              <span className="pos-hide-sm">{b.counter}</span>
              <span className="pos-hide-sm">{b.customer}</span>
              <span className={`pos-hide-sm${b.balance > 0 ? ' pos-accent' : ''}`}>{paidBy(b)}</span>
              <span className="pos-amount">{money(b.amount)}</span>
              <span className="pos-mono-cell pos-hide-sm" style={{ textAlign: 'right' }}>
                {showDay ? formatDayTime(b.sold_at) : formatTime(b.sold_at)}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function DashboardSkeleton() {
  return (
    <>
      <div className="pos-kpis" aria-busy>
        {[0, 1, 2, 3].map((i) => (
          <div className="pos-kpi" key={i}>
            <div className="pos-skel" style={{ height: 10, width: 70 }} />
            <div className="pos-skel" style={{ height: 34, width: '60%' }} />
            <div className="pos-skel" style={{ height: 10, width: 110 }} />
          </div>
        ))}
      </div>
      <div className="pos-grid-2">
        <div className="pos-span-2 pos-skel" style={{ height: 250 }} />
        <div className="pos-skel" style={{ height: 250 }} />
      </div>
    </>
  );
}

/* ---------------------------------------------------------------------------------------------- */

/** Finds bills at this outlet by number, customer or item. "/" focuses it from anywhere on the dashboard. */
function BillSearch() {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Bill[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const seq = useRef(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
      if (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    const onClick = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClick);
    };
  }, []);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      seq.current++;
      setResults(null);
      setSearching(false);
      return;
    }
    const id = ++seq.current;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await posApi().get('/outlet-pos/bills', { params: { q: term } });
        if (id === seq.current) setResults(res.data?.data ?? []);
      } catch {
        if (id === seq.current) setResults([]);
      } finally {
        if (id === seq.current) setSearching(false);
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [q]);

  const showPanel = open && q.trim().length >= 2;
  const summary = useMemo(() => (results ? `${results.length}${results.length === 20 ? '+' : ''} found` : ''), [results]);

  return (
    <div className="pos-search" ref={wrap}>
      <input
        ref={input}
        className="pos-field"
        type="search"
        placeholder="Bill, item or customer"
        aria-label="Search bills by number, item or customer"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            setOpen(false);
            input.current?.blur();
          }
        }}
      />
      {!q && <kbd aria-hidden>/</kbd>}
      {showPanel && (
        <div className="pos-results" role="listbox" aria-label="Matching bills">
          {searching && !results ? (
            <div className="pos-results-empty">Searching…</div>
          ) : results && results.length === 0 ? (
            <div className="pos-results-empty">No bills match “{q.trim()}”.</div>
          ) : (
            <>
              <div className="pos-results-empty pos-label" style={{ padding: '8px 12px', borderBottom: '1px solid var(--pos-ink)' }}>
                {searching ? 'Searching…' : summary}
              </div>
              {(results ?? []).map((b) => (
                <div className="pos-results-row" key={b.id} role="option" aria-selected={false}>
                  <span className="pos-mono-cell">{b.number}</span>
                  <span className="pos-amount">{money(b.amount)}</span>
                  <span className="pos-label">
                    {b.customer} · {paidBy(b)}
                  </span>
                  <span className="pos-label" style={{ textAlign: 'right' }}>
                    {formatDayTime(b.sold_at)}
                  </span>
                </div>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}
