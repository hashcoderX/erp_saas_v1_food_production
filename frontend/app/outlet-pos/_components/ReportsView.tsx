'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { posApi, posErrorMessage } from '@/lib/posApi';
import { formatDayTime, formatTime, money, quantity } from './format';
import { BarChart, dayLong, dayShort, iso, Kpi, RANGES, rangeDays, ReportGroups, saveCsv, ShareBar, type Range, type ReportGroup } from './reportKit';
import StockReports from './StockReports';
import CashReports from './CashReports';
import WasteReports from './WasteReports';
import BalanceSheetReport from './BalanceSheetReport';
import ProfitLossReport from './ProfitLossReport';

/* ------------------------------------------------------------------ types */

type Totals = {
  bills: number;
  sales: number;
  gross: number;
  discount: number;
  cash: number;
  card: number;
  credit: number;
  items: number;
  average: number;
  items_per_bill: number;
  free_quantity: number;
  free_cost: number;
  cost: number;
  margin: number;
};
type DayRow = { date: string; weekday: string; bills: number; sales: number; gross: number; discount: number; cash: number; card: number; credit: number; items: number; average: number };
type ItemRow = {
  id: number | null;
  code: string | null;
  name: string;
  unit: string | null;
  category: string;
  quantity: number;
  bills: number;
  gross: number;
  discount: number;
  net: number;
  average_price: number;
  cost: number;
  margin: number;
  share: number;
  free_quantity: number;
};
type CategoryRow = { category: string; items: number; quantity: number; bills: number; gross: number; discount: number; net: number; margin: number; share: number };
type HourRow = { hour: number; label: string; bills: number; sales: number; average: number };
type WeekdayRow = { day: number; label: string; bills: number; sales: number; trading_days: number; per_day: number };
type CashierRow = {
  user_id: number | null;
  name: string;
  counter: string | null;
  share: number;
  first_sale_at: string | null;
  last_sale_at: string | null;
  bills: number;
  sales: number;
  discount: number;
  cash: number;
  card: number;
  credit: number;
  items: number;
  average: number;
};
type MixRow = { key: string; label: string; bills: number; sales: number; share: number };
type Mix = { payment_types: MixRow[]; order_types: MixRow[]; tenders: { key: string; label: string; amount: number }[] };

type Base = {
  report: SalesReport;
  from: string;
  to: string;
  days: number;
  outlet: { name: string; code: string | null };
  generated_at: string;
  totals: Totals;
  filters: { cashiers: { id: number; name: string; counter: string | null }[]; categories: string[] };
};
type ReportData = Base &
  Partial<{
    previous: Totals & { from: string; to: string };
    series: DayRow[];
    top_items: ItemRow[];
    mix: Mix;
    busiest: HourRow | null;
    rows: (DayRow | ItemRow | CategoryRow | CashierRow)[];
    hours: HourRow[];
    weekdays: WeekdayRow[];
    payment_types: MixRow[];
    order_types: MixRow[];
    tenders: Mix['tenders'];
  }>;

type SalesReport = 'overview' | 'daily' | 'items' | 'categories' | 'hours' | 'cashiers' | 'payments';
const SALES_REPORTS: { key: SalesReport; label: string; hint: string }[] = [
  { key: 'overview', label: 'Overview', hint: 'Headline figures against the period before' },
  { key: 'daily', label: 'Daily sales', hint: 'One line per day' },
  { key: 'items', label: 'By item', hint: 'What sold, how many, for how much' },
  { key: 'categories', label: 'By category', hint: 'Sales per product category' },
  { key: 'hours', label: 'Busy hours', hint: 'Sales by hour and day of the week' },
  { key: 'cashiers', label: 'By cashier', hint: 'Who sold what' },
  { key: 'payments', label: 'Payments & orders', hint: 'Cash, card, credit; dine-in, takeaway, delivery' },
];

const ORDER_LABEL: Record<string, string> = { dine_in: 'Dine-in', takeaway: 'Takeaway', delivery: 'Delivery' };
const PAY_LABEL: Record<string, string> = { cash: 'Cash', card: 'Card', split: 'Cash + card', credit: 'Credit' };

type Filters = { range: Range; from: string; to: string; cashier: string; orderType: string; payment: string; category: string; q: string; sort: string };
const START: Filters = { range: 'today', ...rangeDays('today'), cashier: '', orderType: '', payment: '', category: '', q: '', sort: 'net' };

/* ------------------------------------------------------------------ view */

/**
 * Reports, in groups (sales, stock, …). Sales: an overview against the period before, then daily, item, category, hour, cashier and
 * payment reports, all with the same filters. Every report can be printed or saved as a spreadsheet (CSV).
 */
export default function ReportsView({ active }: { active: boolean }) {
  const [group, setGroup] = useState<ReportGroup>('sales');
  if (group === 'stock') return <StockReports active={active} onGroup={setGroup} />;
  if (group === 'cash') return <CashReports active={active} onGroup={setGroup} />;
  if (group === 'returns') return <WasteReports active={active} onGroup={setGroup} />;
  if (group === 'pnl') return <ProfitLossReport active={active} onGroup={setGroup} />;
  if (group === 'balance') return <BalanceSheetReport active={active} onGroup={setGroup} />;
  return <SalesReports active={active} onGroup={setGroup} />;
}

function SalesReports({ active, onGroup }: { active: boolean; onGroup: (g: ReportGroup) => void }) {
  const [report, setReport] = useState<SalesReport>('overview');
  const [filters, setFilters] = useState<Filters>(START);
  const [search, setSearch] = useState('');
  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const t = window.setTimeout(() => setFilters((f) => (f.q === search.trim() ? f : { ...f, q: search.trim() })), 300);
    return () => window.clearTimeout(t);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await posApi().get('/outlet-pos/reports/sales', {
        params: {
          report,
          from: filters.from,
          to: filters.to,
          cashier: filters.cashier || undefined,
          order_type: filters.orderType || undefined,
          payment: filters.payment || undefined,
          category: filters.category || undefined,
          q: filters.q || undefined,
          sort: report === 'items' ? filters.sort : undefined,
        },
      });
      setData(res.data?.data ?? null);
      setError('');
    } catch (err) {
      setError(posErrorMessage(err, "Couldn't make the report."));
    } finally {
      setLoading(false);
    }
  }, [report, filters]);

  useEffect(() => {
    if (active) load();
  }, [active, load]);

  const set = (patch: Partial<Filters>) => setFilters((f) => ({ ...f, ...patch }));
  const itemReport = report === 'items' || report === 'categories';
  const filtered = !!(filters.cashier || filters.orderType || filters.payment || (itemReport && (filters.category || filters.q)));
  const info = SALES_REPORTS.find((r) => r.key === report)!;
  const shown = data && data.report === report ? data : null;

  const filterText = useMemo(() => {
    const parts: string[] = [];
    const cashier = data?.filters.cashiers.find((c) => String(c.id) === filters.cashier);
    if (cashier) parts.push(`Cashier: ${cashier.name}`);
    if (filters.orderType) parts.push(ORDER_LABEL[filters.orderType]);
    if (filters.payment) parts.push(`Paid by ${PAY_LABEL[filters.payment].toLowerCase()}`);
    if (itemReport && filters.category) parts.push(`Category: ${filters.category}`);
    if (itemReport && filters.q) parts.push(`Item: “${filters.q}”`);
    return parts.join(' · ');
  }, [data, filters, itemReport]);

  return (
    <>
      <header className="pos-head pos-no-print">
        <div>
          <div className="pos-label">This outlet</div>
          <h1>Reports</h1>
        </div>
        <div className="pos-tools">
          <button type="button" className="pos-btn" onClick={() => shown && downloadCsv(shown, info.label)} disabled={!shown || loading}>
            Save as CSV
          </button>
          <button type="button" className="pos-btn" onClick={() => window.print()} disabled={!shown || loading}>
            Print
          </button>
        </div>
      </header>

      <ReportGroups value="sales" onChange={onGroup} />

      <div className="pos-rep-tabs pos-no-print" role="tablist" aria-label="Sales reports">
        {SALES_REPORTS.map((r) => (
          <button type="button" key={r.key} role="tab" aria-selected={report === r.key} className="pos-rep-tab" onClick={() => setReport(r.key)} title={r.hint}>
            {r.label}
          </button>
        ))}
      </div>

      <section className="pos-bill-filters pos-no-print" aria-label="Filters">
        <div className="pos-bill-row">
          <div className="pos-stock-chips" role="tablist" aria-label="Days">
            {RANGES.map((r) => (
              <button
                type="button"
                key={r.key}
                role="tab"
                aria-selected={filters.range === r.key}
                className="pos-stock-chip"
                onClick={() => (r.key === 'custom' ? set({ range: r.key }) : set({ range: r.key, ...rangeDays(r.key) }))}
              >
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
          <div className="pos-tools">
            <select className="pos-field pos-select" value={filters.cashier} onChange={(e) => set({ cashier: e.target.value })} aria-label="Cashier">
              <option value="">All cashiers</option>
              {(data?.filters.cashiers ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.counter ? ` · ${c.counter}` : ''}
                </option>
              ))}
            </select>
            <select className="pos-field pos-select" value={filters.orderType} onChange={(e) => set({ orderType: e.target.value })} aria-label="Order type">
              <option value="">All order types</option>
              {Object.entries(ORDER_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <select className="pos-field pos-select" value={filters.payment} onChange={(e) => set({ payment: e.target.value })} aria-label="Payment">
              <option value="">Any payment</option>
              {Object.entries(PAY_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            {itemReport && (
              <select className="pos-field pos-select" value={filters.category} onChange={(e) => set({ category: e.target.value })} aria-label="Category">
                <option value="">All categories</option>
                {(data?.filters.categories ?? []).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            )}
            {report === 'items' && (
              <>
                <div className="pos-search">
                  <input className="pos-field" type="search" placeholder="Item name or code" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Find item" />
                </div>
                <select className="pos-field pos-select" value={filters.sort} onChange={(e) => set({ sort: e.target.value })} aria-label="Sort">
                  <option value="net">Highest sales</option>
                  <option value="quantity">Most sold</option>
                  <option value="bills">On most bills</option>
                  <option value="name">Name A–Z</option>
                </select>
              </>
            )}
            {filtered && (
              <button
                type="button"
                className="pos-link"
                onClick={() => {
                  setSearch('');
                  set({ cashier: '', orderType: '', payment: '', category: '', q: '' });
                }}
              >
                Clear filters
              </button>
            )}
          </div>
        </div>
      </section>

      {error && (
        <div className="pos-banner pos-no-print" role="alert">
          <span>{error}</span>
          <button type="button" className="pos-link" onClick={load}>
            Try again
          </button>
        </div>
      )}

      {/* The report's title block: this is what heads a printout. */}
      <div className="pos-rep-title">
        <div>
          <span className="pos-label">Sales report · {info.label}</span>
          <h2>
            {data?.outlet.name ?? ''} · {filters.from === filters.to ? dayLong(filters.from) : `${dayLong(filters.from)} – ${dayLong(filters.to)}`}
          </h2>
          {filterText && <span className="pos-label">{filterText}</span>}
        </div>
        <span className="pos-label">{data ? `Made ${formatDayTime(data.generated_at)}` : ''}</span>
      </div>

      {!shown ? (
        <div className="pos-skel" style={{ height: 320 }} />
      ) : (
        <div className={loading ? 'pos-rep-loading' : undefined}>
          {report === 'overview' && <Overview d={shown} />}
          {report === 'daily' && <Daily d={shown} />}
          {report === 'items' && <Items d={shown} />}
          {report === 'categories' && <Categories d={shown} />}
          {report === 'hours' && <Hours d={shown} />}
          {report === 'cashiers' && <Cashiers d={shown} />}
          {report === 'payments' && <Payments mix={shown as unknown as Mix} total={shown.totals.sales} />}
        </div>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ reports */


function Overview({ d }: { d: ReportData }) {
  const t = d.totals;
  const p = d.previous;
  const series = d.series ?? [];
  return (
    <>
      <p className="pos-label pos-rep-compare">
        Compared with {p ? (p.from === p.to ? dayLong(p.from) : `${dayLong(p.from)} – ${dayLong(p.to)}`) : 'the period before'}
      </p>
      <section className="pos-kpis" aria-label="Headline figures">
        <Kpi label="Net sales" value={t.sales} before={p?.sales} />
        <Kpi label="Bills" value={t.bills} money={false} before={p?.bills} note={`avg Rs ${money(t.average)}`} />
        <Kpi label="Items sold" value={t.items} money={false} before={p?.items} note={`${t.items_per_bill} per bill`} />
        <Kpi label="Discounts given" value={t.discount} before={p?.discount} />
      </section>
      <section className="pos-kpis pos-rep-kpis-sm" aria-label="How it was paid">
        <Kpi label="Cash taken" value={t.cash} />
        <Kpi label="Card taken" value={t.card} />
        <Kpi label="Left on credit" value={t.credit} />
        <Kpi label="Est. margin" value={t.margin} note={t.free_quantity ? `free issues ${quantity(t.free_quantity)} (cost Rs ${money(t.free_cost)})` : 'at current cost'} />
      </section>

      {series.length > 1 && (
        <section aria-label="Sales per day">
          <div className="pos-section-head">
            <h2>Net sales per day</h2>
            <span className="pos-label">Rs · hover a bar for the figures</span>
          </div>
          <BarChart
            bars={series.map((r) => ({ key: r.date, label: series.length > 14 ? dayShort(r.date) : `${r.weekday} ${dayShort(r.date)}`, value: r.sales, detail: `${r.bills} bills · avg Rs ${money(r.average)}` }))}
          />
        </section>
      )}

      <div className="pos-rep-two">
        <section aria-label="Top items">
          <div className="pos-section-head">
            <h2>Top items</h2>
            <span className="pos-label">by sales</span>
          </div>
          {d.top_items?.length ? (
            <div className="pos-table" role="table">
              {d.top_items.map((r, i) => (
                <div className="pos-tr pos-tr-rep-top" role="row" key={`${r.id}-${r.name}`}>
                  <span className="pos-mono-cell">{i + 1}</span>
                  <span>
                    {r.name}
                    <ShareBar pct={r.share} />
                  </span>
                  <span className="pos-r pos-num">{quantity(r.quantity)}</span>
                  <span className="pos-r pos-num">
                    <strong>{money(r.net)}</strong>
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="pos-empty">No sales in this period.</p>
          )}
        </section>
        <section aria-label="Payment and order mix">
          <div className="pos-section-head">
            <h2>How bills were paid</h2>
            {d.busiest && d.busiest.sales > 0 && <span className="pos-label">Busiest hour {d.busiest.label}</span>}
          </div>
          {d.mix && <MixTable rows={d.mix.payment_types} />}
          <div className="pos-section-head" style={{ marginTop: 16 }}>
            <h2>Order types</h2>
          </div>
          {d.mix && <MixTable rows={d.mix.order_types} />}
        </section>
      </div>
    </>
  );
}

function Daily({ d }: { d: ReportData }) {
  const rows = (d.rows ?? []) as DayRow[];
  const t = d.totals;
  return (
    <>
      {rows.length > 1 && <BarChart bars={rows.map((r) => ({ key: r.date, label: dayShort(r.date), value: r.sales, detail: `${r.bills} bills` }))} />}
      <div className="pos-table" role="table" aria-label="Daily sales">
        <div className="pos-tr pos-tr-rep-day is-head" role="row">
          <span className="pos-label">Day</span>
          <span className="pos-label pos-r">Bills</span>
          <span className="pos-label pos-r pos-hide-sm">Items</span>
          <span className="pos-label pos-r pos-hide-sm">Gross</span>
          <span className="pos-label pos-r pos-hide-sm">Discount</span>
          <span className="pos-label pos-r">Net sales</span>
          <span className="pos-label pos-r pos-hide-sm">Cash</span>
          <span className="pos-label pos-r pos-hide-sm">Card</span>
          <span className="pos-label pos-r pos-hide-sm">Credit</span>
          <span className="pos-label pos-r pos-hide-sm">Avg bill</span>
        </div>
        {rows.map((r) => (
          <div className={`pos-tr pos-tr-rep-day${r.bills ? '' : ' is-quiet'}`} role="row" key={r.date}>
            <span className="pos-mono-cell">
              {r.weekday} {dayLong(r.date)}
            </span>
            <span className="pos-r pos-num">{r.bills}</span>
            <span className="pos-r pos-num pos-hide-sm">{quantity(r.items)}</span>
            <span className="pos-r pos-num pos-hide-sm">{money(r.gross)}</span>
            <span className="pos-r pos-num pos-hide-sm">{money(r.discount)}</span>
            <span className="pos-r pos-num">
              <strong>{money(r.sales)}</strong>
            </span>
            <span className="pos-r pos-num pos-hide-sm">{money(r.cash)}</span>
            <span className="pos-r pos-num pos-hide-sm">{money(r.card)}</span>
            <span className="pos-r pos-num pos-hide-sm">{money(r.credit)}</span>
            <span className="pos-r pos-num pos-hide-sm">{money(r.average)}</span>
          </div>
        ))}
        <div className="pos-tr pos-tr-rep-day is-total" role="row">
          <span>
            <strong>Total · {rows.length} days</strong>
          </span>
          <span className="pos-r pos-num">{t.bills}</span>
          <span className="pos-r pos-num pos-hide-sm">{quantity(t.items)}</span>
          <span className="pos-r pos-num pos-hide-sm">{money(t.gross)}</span>
          <span className="pos-r pos-num pos-hide-sm">{money(t.discount)}</span>
          <span className="pos-r pos-num">
            <strong>{money(t.sales)}</strong>
          </span>
          <span className="pos-r pos-num pos-hide-sm">{money(t.cash)}</span>
          <span className="pos-r pos-num pos-hide-sm">{money(t.card)}</span>
          <span className="pos-r pos-num pos-hide-sm">{money(t.credit)}</span>
          <span className="pos-r pos-num pos-hide-sm">{money(t.average)}</span>
        </div>
      </div>
    </>
  );
}

function Items({ d }: { d: ReportData }) {
  const rows = (d.rows ?? []) as ItemRow[];
  const sum = (k: keyof ItemRow) => rows.reduce((s, r) => s + Number(r[k] || 0), 0);
  const free = rows.filter((r) => r.free_quantity > 0);
  if (!rows.length) return <p className="pos-empty">No items sold that match.</p>;
  return (
    <>
      <div className="pos-table" role="table" aria-label="Sales by item">
        <div className="pos-tr pos-tr-rep-item is-head" role="row">
          <span className="pos-label">Item</span>
          <span className="pos-label pos-hide-sm">Category</span>
          <span className="pos-label pos-r">Qty</span>
          <span className="pos-label pos-r pos-hide-sm">Bills</span>
          <span className="pos-label pos-r pos-hide-sm">Avg price</span>
          <span className="pos-label pos-r pos-hide-sm">Discount</span>
          <span className="pos-label pos-r">Net sales</span>
          <span className="pos-label pos-r pos-hide-sm">Est. margin</span>
          <span className="pos-label pos-r pos-hide-sm">Share</span>
        </div>
        {rows.map((r) => (
          <div className="pos-tr pos-tr-rep-item" role="row" key={`${r.id}-${r.name}`}>
            <span>
              {r.name}
              <span className="pos-label" style={{ display: 'block' }}>
                {[r.code, r.unit].filter(Boolean).join(' · ')}
                {r.free_quantity > 0 ? ` · ${quantity(r.free_quantity)} free` : ''}
              </span>
            </span>
            <span className="pos-hide-sm">{r.category}</span>
            <span className="pos-r pos-num">
              <strong>{quantity(r.quantity)}</strong>
            </span>
            <span className="pos-r pos-num pos-hide-sm">{r.bills}</span>
            <span className="pos-r pos-num pos-hide-sm">{money(r.average_price)}</span>
            <span className="pos-r pos-num pos-hide-sm">{money(r.discount)}</span>
            <span className="pos-r pos-num">
              <strong>{money(r.net)}</strong>
            </span>
            <span className={`pos-r pos-num pos-hide-sm${r.margin < 0 ? ' pos-down' : ''}`}>{money(r.margin)}</span>
            <span className="pos-r pos-hide-sm">
              <span className="pos-num">{r.share.toFixed(1)}%</span>
              <ShareBar pct={r.share} />
            </span>
          </div>
        ))}
        <div className="pos-tr pos-tr-rep-item is-total" role="row">
          <span>
            <strong>
              {rows.length} {rows.length === 1 ? 'item' : 'items'}
            </strong>
          </span>
          <span className="pos-hide-sm" />
          <span className="pos-r pos-num">{quantity(sum('quantity'))}</span>
          <span className="pos-hide-sm" />
          <span className="pos-hide-sm" />
          <span className="pos-r pos-num pos-hide-sm">{money(sum('discount'))}</span>
          <span className="pos-r pos-num">
            <strong>{money(sum('net'))}</strong>
          </span>
          <span className="pos-r pos-num pos-hide-sm">{money(sum('margin'))}</span>
          <span className="pos-hide-sm" />
        </div>
      </div>
      <p className="pos-label pos-rep-foot">
        Item figures are the bill lines before any whole-bill discount. Margin uses each item&apos;s current cost.
        {free.length ? ` Free issues and samples (${free.length} ${free.length === 1 ? 'item' : 'items'}) are not counted as sales.` : ''}
      </p>
    </>
  );
}

function Categories({ d }: { d: ReportData }) {
  const rows = (d.rows ?? []) as CategoryRow[];
  if (!rows.length) return <p className="pos-empty">No sales in this period.</p>;
  return (
    <div className="pos-table" role="table" aria-label="Sales by category">
      <div className="pos-tr pos-tr-rep-cat is-head" role="row">
        <span className="pos-label">Category</span>
        <span className="pos-label pos-r pos-hide-sm">Items</span>
        <span className="pos-label pos-r">Qty</span>
        <span className="pos-label pos-r pos-hide-sm">Bills</span>
        <span className="pos-label pos-r pos-hide-sm">Discount</span>
        <span className="pos-label pos-r">Net sales</span>
        <span className="pos-label pos-r pos-hide-sm">Est. margin</span>
        <span className="pos-label">Share of sales</span>
      </div>
      {rows.map((r) => (
        <div className="pos-tr pos-tr-rep-cat" role="row" key={r.category}>
          <span>
            <strong>{r.category}</strong>
          </span>
          <span className="pos-r pos-num pos-hide-sm">{r.items}</span>
          <span className="pos-r pos-num">{quantity(r.quantity)}</span>
          <span className="pos-r pos-num pos-hide-sm">{r.bills}</span>
          <span className="pos-r pos-num pos-hide-sm">{money(r.discount)}</span>
          <span className="pos-r pos-num">
            <strong>{money(r.net)}</strong>
          </span>
          <span className="pos-r pos-num pos-hide-sm">{money(r.margin)}</span>
          <span className="pos-rep-sharecell">
            <ShareBar pct={r.share} />
            <span className="pos-num">{r.share.toFixed(1)}%</span>
          </span>
        </div>
      ))}
    </div>
  );
}

function Hours({ d }: { d: ReportData }) {
  const hours = d.hours ?? [];
  const used = hours.filter((h) => h.bills > 0);
  const first = used.length ? used[0].hour : 8;
  const last = used.length ? used[used.length - 1].hour : 20;
  const shownHours = hours.filter((h) => h.hour >= Math.min(first, 8) && h.hour <= Math.max(last, 20));
  const weekdays = d.weekdays ?? [];
  return (
    <>
      <section aria-label="Sales by hour">
        <div className="pos-section-head">
          <h2>Net sales by hour of the day</h2>
          <span className="pos-label">All days in the period added together</span>
        </div>
        <BarChart bars={shownHours.map((h) => ({ key: String(h.hour), label: h.label.slice(0, 2), value: h.sales, detail: `${h.bills} bills · avg Rs ${money(h.average)}` }))} />
      </section>
      <div className="pos-rep-two">
        <section aria-label="Hour table">
          <div className="pos-table" role="table">
            <div className="pos-tr pos-tr-rep-hour is-head" role="row">
              <span className="pos-label">Hour</span>
              <span className="pos-label pos-r">Bills</span>
              <span className="pos-label pos-r">Net sales</span>
              <span className="pos-label pos-r">Avg bill</span>
            </div>
            {used.map((h) => (
              <div className="pos-tr pos-tr-rep-hour" role="row" key={h.hour}>
                <span className="pos-mono-cell">
                  {h.label}–{String(h.hour + 1).padStart(2, '0')}:00
                </span>
                <span className="pos-r pos-num">{h.bills}</span>
                <span className="pos-r pos-num">
                  <strong>{money(h.sales)}</strong>
                </span>
                <span className="pos-r pos-num">{money(h.average)}</span>
              </div>
            ))}
            {!used.length && <p className="pos-empty">No sales in this period.</p>}
          </div>
        </section>
        <section aria-label="By day of the week">
          <div className="pos-section-head">
            <h2>Day of the week</h2>
            <span className="pos-label">Average per trading day</span>
          </div>
          <div className="pos-table" role="table">
            <div className="pos-tr pos-tr-rep-hour is-head" role="row">
              <span className="pos-label">Day</span>
              <span className="pos-label pos-r">Days</span>
              <span className="pos-label pos-r">Bills</span>
              <span className="pos-label pos-r">Per day</span>
            </div>
            {weekdays.map((w) => (
              <div className={`pos-tr pos-tr-rep-hour${w.bills ? '' : ' is-quiet'}`} role="row" key={w.day}>
                <span>{w.label}</span>
                <span className="pos-r pos-num">{w.trading_days}</span>
                <span className="pos-r pos-num">{w.bills}</span>
                <span className="pos-r pos-num">
                  <strong>{money(w.per_day)}</strong>
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}

function Cashiers({ d }: { d: ReportData }) {
  const rows = (d.rows ?? []) as CashierRow[];
  const oneDay = d.from === d.to;
  if (!rows.length) return <p className="pos-empty">No sales in this period.</p>;
  return (
    <div className="pos-table" role="table" aria-label="Sales by cashier">
      <div className="pos-tr pos-tr-rep-cash is-head" role="row">
        <span className="pos-label">Cashier</span>
        <span className="pos-label pos-r">Bills</span>
        <span className="pos-label pos-r">Net sales</span>
        <span className="pos-label pos-r pos-hide-sm">Cash</span>
        <span className="pos-label pos-r pos-hide-sm">Card</span>
        <span className="pos-label pos-r pos-hide-sm">Credit</span>
        <span className="pos-label pos-r pos-hide-sm">Discounts</span>
        <span className="pos-label pos-r pos-hide-sm">Avg bill</span>
        <span className="pos-label pos-r pos-hide-sm">{oneDay ? 'First – last' : 'Items'}</span>
      </div>
      {rows.map((r) => (
        <div className="pos-tr pos-tr-rep-cash" role="row" key={`${r.user_id}`}>
          <span>
            <strong>{r.name}</strong>
            {r.counter && <span className="pos-label"> · {r.counter}</span>}
            <ShareBar pct={r.share} />
          </span>
          <span className="pos-r pos-num">{r.bills}</span>
          <span className="pos-r pos-num">
            <strong>{money(r.sales)}</strong>
          </span>
          <span className="pos-r pos-num pos-hide-sm">{money(r.cash)}</span>
          <span className="pos-r pos-num pos-hide-sm">{money(r.card)}</span>
          <span className="pos-r pos-num pos-hide-sm">{money(r.credit)}</span>
          <span className="pos-r pos-num pos-hide-sm">{money(r.discount)}</span>
          <span className="pos-r pos-num pos-hide-sm">{money(r.average)}</span>
          <span className="pos-r pos-mono-cell pos-hide-sm">{oneDay ? (r.first_sale_at ? `${formatTime(r.first_sale_at)} – ${formatTime(r.last_sale_at)}` : '—') : quantity(r.items)}</span>
        </div>
      ))}
    </div>
  );
}

function Payments({ mix, total }: { mix: Mix; total: number }) {
  return (
    <div className="pos-rep-two">
      <section aria-label="Payment types">
        <div className="pos-section-head">
          <h2>Bills by payment</h2>
          <span className="pos-label">Rs {money(total)}</span>
        </div>
        <MixTable rows={mix.payment_types} />
        <div className="pos-section-head" style={{ marginTop: 16 }}>
          <h2>Money taken</h2>
          <span className="pos-label">A split bill counts in both</span>
        </div>
        <div className="pos-table" role="table">
          {mix.tenders.map((t) => (
            <div className="pos-tr pos-tr-rep-mix" role="row" key={t.key}>
              <span>{t.label}</span>
              <span />
              <span className="pos-r pos-num">
                <strong>{money(t.amount)}</strong>
              </span>
              <span />
            </div>
          ))}
        </div>
      </section>
      <section aria-label="Order types">
        <div className="pos-section-head">
          <h2>Bills by order type</h2>
        </div>
        <MixTable rows={mix.order_types} />
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ pieces */

function MixTable({ rows }: { rows: MixRow[] }) {
  return (
    <div className="pos-table" role="table">
      <div className="pos-tr pos-tr-rep-mix is-head" role="row">
        <span className="pos-label">Type</span>
        <span className="pos-label pos-r">Bills</span>
        <span className="pos-label pos-r">Net sales</span>
        <span className="pos-label">Share</span>
      </div>
      {rows.map((r) => (
        <div className={`pos-tr pos-tr-rep-mix${r.bills ? '' : ' is-quiet'}`} role="row" key={r.key}>
          <span>{r.label}</span>
          <span className="pos-r pos-num">{r.bills}</span>
          <span className="pos-r pos-num">
            <strong>{money(r.sales)}</strong>
          </span>
          <span className="pos-rep-sharecell">
            <ShareBar pct={r.share} />
            <span className="pos-num">{r.share.toFixed(0)}%</span>
          </span>
        </div>
      ))}
    </div>
  );
}


/* ------------------------------------------------------------------ export */

function downloadCsv(d: ReportData, title: string) {
  const rows: (string | number)[][] = [];
  const rep = d.report;
  if (rep === 'overview' || rep === 'daily') {
    const series = (rep === 'daily' ? d.rows : d.series) as DayRow[];
    rows.push(['Date', 'Day', 'Bills', 'Items', 'Gross', 'Discount', 'Net sales', 'Cash', 'Card', 'Credit', 'Average bill']);
    series.forEach((r) => rows.push([r.date, r.weekday, r.bills, r.items, r.gross, r.discount, r.sales, r.cash, r.card, r.credit, r.average]));
    const t = d.totals;
    rows.push(['Total', '', t.bills, t.items, t.gross, t.discount, t.sales, t.cash, t.card, t.credit, t.average]);
  } else if (rep === 'items') {
    rows.push(['Code', 'Item', 'Category', 'Unit', 'Quantity', 'Bills', 'Average price', 'Gross', 'Discount', 'Net sales', 'Cost', 'Est. margin', 'Share %', 'Free quantity']);
    (d.rows as ItemRow[]).forEach((r) => rows.push([r.code ?? '', r.name, r.category, r.unit ?? '', r.quantity, r.bills, r.average_price, r.gross, r.discount, r.net, r.cost, r.margin, r.share, r.free_quantity]));
  } else if (rep === 'categories') {
    rows.push(['Category', 'Items', 'Quantity', 'Bills', 'Gross', 'Discount', 'Net sales', 'Est. margin', 'Share %']);
    (d.rows as CategoryRow[]).forEach((r) => rows.push([r.category, r.items, r.quantity, r.bills, r.gross, r.discount, r.net, r.margin, r.share]));
  } else if (rep === 'hours') {
    rows.push(['Hour', 'Bills', 'Net sales', 'Average bill']);
    (d.hours ?? []).forEach((h) => rows.push([h.label, h.bills, h.sales, h.average]));
    rows.push([]);
    rows.push(['Day of week', 'Trading days', 'Bills', 'Net sales', 'Per day']);
    (d.weekdays ?? []).forEach((w) => rows.push([w.label, w.trading_days, w.bills, w.sales, w.per_day]));
  } else if (rep === 'cashiers') {
    rows.push(['Cashier', 'Counter', 'Bills', 'Net sales', 'Cash', 'Card', 'Credit', 'Discounts', 'Average bill', 'Items', 'Share %']);
    (d.rows as CashierRow[]).forEach((r) => rows.push([r.name, r.counter ?? '', r.bills, r.sales, r.cash, r.card, r.credit, r.discount, r.average, r.items, r.share]));
  } else {
    rows.push(['Group', 'Type', 'Bills', 'Net sales', 'Share %']);
    (d.payment_types ?? []).forEach((r) => rows.push(['Payment', r.label, r.bills, r.sales, r.share]));
    (d.order_types ?? []).forEach((r) => rows.push(['Order type', r.label, r.bills, r.sales, r.share]));
    (d.tenders ?? []).forEach((r) => rows.push(['Money taken', r.label, '', r.amount, '']));
  }
  saveCsv([`${d.outlet.name} - Sales report - ${title}`, `${d.from} to ${d.to}`], rows, `sales-${rep}-${d.from}${d.to !== d.from ? `-to-${d.to}` : ''}.csv`);
}
