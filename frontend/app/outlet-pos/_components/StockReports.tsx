'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { posApi, posErrorMessage } from '@/lib/posApi';
import { formatDayTime, money, quantity } from './format';
import { dayLong, iso, Kpi, RANGES, rangeDays, ReportGroups, RepTable, saveCsv, ShareBar, type Range, type ReportGroup } from './reportKit';

/* ------------------------------------------------------------------ types */

type Level = 'ok' | 'low' | 'out';
type ItemRow = {
  id: number;
  code: string;
  name: string;
  unit: string | null;
  category: string;
  received: number;
  sold: number;
  returned: number;
  on_tables: number;
  available: number;
  minimum: number;
  price: number;
  outlet_price: number;
  value: number;
  outlet_value: number;
  per_day: number;
  days_cover: number | null;
  level: Level;
};
type MoveRow = { id: number; code: string; name: string; unit: string | null; category: string; price: number; opening: number; received: number; sold: number; returned: number; closing: number; closing_value: number };
type ReceivedRow = {
  reference: string;
  status: string;
  sent_at: string | null;
  at: string;
  received_by: string | null;
  note: string | null;
  lines: { name: string; unit: string | null; sent: number; received: number; sell_price: number; unit_price: number }[];
  items: number;
  sent: number;
  received: number;
  short: number;
  value: number;
  invoice: number;
};
type ReturnRow = { id: number; name: string; unit: string | null; returns: number; quantity: number; leftover: number; expired: number; damaged: number; pending: number; restocked: number; wasted: number; value: number; credit: number };
type ReturnRef = { reference: string; reason: string; status: string; sent_at: string; items: number; quantity: number };
type ReorderRow = ItemRow & { incoming: number; suggested: number; reason: string };
type SlowRow = ItemRow & { sold_in_period: number; sold_per_day: number; last_sale_at: string | null; days_since_sale: number | null; stock_days: number | null };

type Summary = Record<string, number> & { by_category?: { category: string; items: number; units: number; value: number }[] };
type StockData = {
  report: StockReport;
  from: string;
  to: string;
  rate_days: number;
  outlet: { name: string; code: string | null; business_model: string; discount_percent: number };
  generated_at: string;
  filters: { categories: string[] };
  rows: unknown[];
  list?: ReturnRef[];
  summary: Summary;
};

type StockReport = 'on_hand' | 'movement' | 'received' | 'returns' | 'reorder' | 'slow';
const STOCK_REPORTS: { key: StockReport; label: string; hint: string; period: boolean }[] = [
  { key: 'on_hand', label: 'Stock on hand', hint: 'What is here now and what it is worth', period: false },
  { key: 'movement', label: 'Stock movement', hint: 'Opening, received, sold, returned and closing for a period', period: true },
  { key: 'received', label: 'Received', hint: 'Stock received from the factory', period: true },
  { key: 'returns', label: 'Returned', hint: 'Stock sent back to the factory and what became of it', period: true },
  { key: 'reorder', label: 'Reorder list', hint: 'What to ask the factory for', period: false },
  { key: 'slow', label: 'Slow movers', hint: 'Stock that sold little or nothing', period: true },
];
const LEVEL_LABEL: Record<Level, string> = { ok: 'In stock', low: 'Running low', out: 'Sold out' };
const REASON_LABEL: Record<string, string> = { leftover: 'Leftover', expired: 'Expired', damaged: 'Damaged', other: 'Other' };
const STATUS_LABEL: Record<string, string> = { pending: 'Waiting', accepted: 'Received', received: 'Counted in', returned: 'Sent back', cancelled: 'Cancelled' };

type Filters = { range: Range; from: string; to: string; category: string; q: string; level: '' | Level };
const START: Filters = { range: 'month', ...rangeDays('month'), category: '', q: '', level: '' };

const days = (n: number | null) => (n === null ? '—' : n >= 99 ? '99+ d' : `${n} d`);

/* ------------------------------------------------------------------ view */

/**
 * Stock reports. What is on hand and what it is worth, how each item moved over a period, what came in from
 * the factory and what went back, what to reorder, and what isn't selling. Print or save any of them as CSV.
 */
export default function StockReports({ active, onGroup }: { active: boolean; onGroup: (g: ReportGroup) => void }) {
  const [report, setReport] = useState<StockReport>('on_hand');
  const [filters, setFilters] = useState<Filters>(START);
  const [search, setSearch] = useState('');
  const [data, setData] = useState<StockData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const t = window.setTimeout(() => setFilters((f) => (f.q === search.trim() ? f : { ...f, q: search.trim() })), 300);
    return () => window.clearTimeout(t);
  }, [search]);

  const info = STOCK_REPORTS.find((r) => r.key === report)!;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await posApi().get('/outlet-pos/reports/stock', {
        params: {
          report,
          from: info.period ? filters.from : undefined,
          to: info.period ? filters.to : undefined,
          category: filters.category || undefined,
          q: filters.q || undefined,
          level: report === 'on_hand' && filters.level ? filters.level : undefined,
        },
      });
      setData(res.data?.data ?? null);
      setError('');
    } catch (err) {
      setError(posErrorMessage(err, "Couldn't make the report."));
    } finally {
      setLoading(false);
    }
  }, [report, filters, info.period]);

  useEffect(() => {
    if (active) load();
  }, [active, load]);

  const set = (patch: Partial<Filters>) => setFilters((f) => ({ ...f, ...patch }));
  const shown = data && data.report === report ? data : null;
  const franchise = data?.outlet.business_model === 'franchise';
  const filtered = !!(filters.category || filters.q || (report === 'on_hand' && filters.level));

  const filterText = useMemo(() => {
    const parts: string[] = [];
    if (filters.category) parts.push(`Category: ${filters.category}`);
    if (filters.q) parts.push(`Item: “${filters.q}”`);
    if (report === 'on_hand' && filters.level) parts.push(LEVEL_LABEL[filters.level]);
    return parts.join(' · ');
  }, [filters, report]);

  const period = info.period ? (filters.from === filters.to ? dayLong(filters.from) : `${dayLong(filters.from)} – ${dayLong(filters.to)}`) : `As at ${data ? formatDayTime(data.generated_at) : 'now'}`;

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

      <ReportGroups value="stock" onChange={onGroup} />

      <div className="pos-rep-tabs pos-no-print" role="tablist" aria-label="Stock reports">
        {STOCK_REPORTS.map((r) => (
          <button type="button" key={r.key} role="tab" aria-selected={report === r.key} className="pos-rep-tab" onClick={() => setReport(r.key)} title={r.hint}>
            {r.label}
          </button>
        ))}
      </div>

      <section className="pos-bill-filters pos-no-print" aria-label="Filters">
        {info.period && (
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
        )}
        <div className="pos-bill-row">
          <div className="pos-tools">
            {report === 'on_hand' && (
              <div className="pos-stock-chips" role="tablist" aria-label="Stock level">
                {(['', 'low', 'out'] as const).map((l) => (
                  <button type="button" key={l || 'all'} role="tab" aria-selected={filters.level === l} className="pos-stock-chip" onClick={() => set({ level: l })}>
                    {l ? LEVEL_LABEL[l] : 'All items'}
                  </button>
                ))}
              </div>
            )}
            <select className="pos-field pos-select" value={filters.category} onChange={(e) => set({ category: e.target.value })} aria-label="Category">
              <option value="">All categories</option>
              {(data?.filters.categories ?? []).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <div className="pos-search">
              <input className="pos-field" type="search" placeholder="Item name or code" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Find item" />
            </div>
            {filtered && (
              <button
                type="button"
                className="pos-link"
                onClick={() => {
                  setSearch('');
                  set({ category: '', q: '', level: '' });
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

      <div className="pos-rep-title">
        <div>
          <span className="pos-label">Stock report · {info.label}</span>
          <h2>
            {data?.outlet.name ?? ''} · {period}
          </h2>
          {filterText && <span className="pos-label">{filterText}</span>}
        </div>
        <span className="pos-label">{data ? `Made ${formatDayTime(data.generated_at)}` : ''}</span>
      </div>

      {!shown ? (
        <div className="pos-skel" style={{ height: 320 }} />
      ) : (
        <div className={loading ? 'pos-rep-loading' : undefined}>
          {report === 'on_hand' && <OnHand d={shown} franchise={franchise} />}
          {report === 'movement' && <Movement d={shown} />}
          {report === 'received' && <Received d={shown} franchise={franchise} />}
          {report === 'returns' && <Returns d={shown} franchise={franchise} />}
          {report === 'reorder' && <Reorder d={shown} franchise={franchise} />}
          {report === 'slow' && <Slow d={shown} />}
        </div>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ table */

const nameCell = (r: { name: string; code?: string; unit: string | null }) => (
  <>
    {r.name}
    <span className="pos-label" style={{ display: 'block' }}>
      {[r.code, r.unit].filter(Boolean).join(' · ')}
    </span>
  </>
);
const levelTag = (l: Level) => <span className={`pos-stock-tag is-${l}`}>{LEVEL_LABEL[l]}</span>;
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/* ------------------------------------------------------------------ reports */

function OnHand({ d, franchise }: { d: StockData; franchise: boolean }) {
  const rows = d.rows as ItemRow[];
  const s = d.summary;
  const cats = s.by_category ?? [];
  return (
    <>
      <section className="pos-kpis" aria-label="Headline figures">
        <Kpi label="Items in stock" value={s.items - s.out} money={false} note={`of ${s.items} items sent here`} />
        <Kpi label="Units on hand" value={s.units} money={false} note={s.on_tables ? `${quantity(s.on_tables)} more on open tables` : undefined} />
        <Kpi label="Value at sell price" value={s.value} note={franchise ? `Rs ${money(s.outlet_value)} at outlet price` : undefined} />
        <Kpi label="Running low · sold out" value={s.low + s.out} money={false} note={`${s.low} low · ${s.out} sold out`} />
      </section>

      {rows.length ? (
        <RepTable<ItemRow>
          label="Stock on hand"
          rows={rows}
          rowKey={(r) => String(r.id)}
          rowClass={(r) => (r.level === 'out' ? 'is-quiet' : '')}
          total
          cols={[
            { label: 'Item', w: 'minmax(170px, 2fr)', keep: true, cell: nameCell, total: <strong>{count(rows.length, 'item')}</strong> },
            { label: 'Category', w: 'minmax(90px, 1fr)', cell: (r) => r.category },
            { label: 'Received', w: '80px', right: true, cell: (r) => quantity(r.received), total: quantity(sum(rows, 'received')) },
            { label: 'Sold', w: '70px', right: true, cell: (r) => quantity(r.sold), total: quantity(sum(rows, 'sold')) },
            { label: 'Returned', w: '80px', right: true, cell: (r) => quantity(r.returned), total: quantity(sum(rows, 'returned')) },
            { label: 'On tables', w: '80px', right: true, cell: (r) => (r.on_tables ? quantity(r.on_tables) : '—'), total: quantity(sum(rows, 'on_tables')) },
            { label: 'Available', w: '80px', right: true, keep: true, cell: (r) => <strong>{quantity(r.available)}</strong>, total: <strong>{quantity(rows.reduce((t, r) => t + Math.max(r.available, 0), 0))}</strong> },
            { label: 'Min', w: '60px', right: true, cell: (r) => (r.minimum ? quantity(r.minimum) : '—') },
            { label: `Lasts (${d.rate_days}-day rate)`, w: '110px', right: true, cell: (r) => (r.available > 0 ? days(r.days_cover) : '—') },
            { label: franchise ? 'Value (outlet price)' : 'Value', w: '110px', right: true, keep: true, cell: (r) => money(franchise ? r.outlet_value : r.value), total: <strong>{money(franchise ? s.outlet_value : s.value)}</strong> },
            { label: 'Status', w: '110px', cell: (r) => levelTag(r.level) },
          ]}
        />
      ) : (
        <p className="pos-empty">No stock matches.</p>
      )}

      {cats.length > 1 && (
        <section aria-label="Stock by category" style={{ marginTop: 20 }}>
          <div className="pos-section-head">
            <h2>Value by category</h2>
            <span className="pos-label">at sell price</span>
          </div>
          <RepTable
            label="Value by category"
            rows={cats}
            rowKey={(c) => c.category}
            cols={[
              { label: 'Category', w: 'minmax(140px, 1.4fr)', keep: true, cell: (c) => <strong>{c.category}</strong> },
              { label: 'Items', w: '70px', right: true, cell: (c) => c.items },
              { label: 'Units', w: '90px', right: true, cell: (c) => quantity(c.units) },
              { label: 'Value', w: '120px', right: true, keep: true, cell: (c) => <strong>{money(c.value)}</strong> },
              {
                label: 'Share of value',
                w: 'minmax(140px, 1.2fr)',
                cell: (c) => (
                  <span className="pos-rep-sharecell">
                    <ShareBar pct={s.value ? (c.value / s.value) * 100 : 0} />
                    <span className="pos-num">{s.value ? ((c.value / s.value) * 100).toFixed(1) : '0.0'}%</span>
                  </span>
                ),
              },
            ]}
          />
        </section>
      )}
      <p className="pos-label pos-rep-foot">
        Available = received − sold − sent back to the factory − served on open tables. &ldquo;Lasts&rdquo; is how many days the stock covers at the average sale of the last {d.rate_days} days.
      </p>
    </>
  );
}

function Movement({ d }: { d: StockData }) {
  const rows = d.rows as MoveRow[];
  const s = d.summary;
  return (
    <>
      <section className="pos-kpis" aria-label="Headline figures">
        <Kpi label="Opening stock" value={s.opening} money={false} note={`on ${dayLong(d.from)}`} />
        <Kpi label="Received" value={s.received} money={false} />
        <Kpi label="Sold" value={s.sold} money={false} />
        <Kpi label="Sent back" value={s.returned} money={false} note={`closing ${quantity(s.closing)} · Rs ${money(s.closing_value)}`} />
      </section>
      {rows.length ? (
        <RepTable<MoveRow>
          label="Stock movement"
          rows={rows}
          rowKey={(r) => String(r.id)}
          total
          cols={[
            { label: 'Item', w: 'minmax(170px, 2fr)', keep: true, cell: nameCell, total: <strong>{count(rows.length, 'item')}</strong> },
            { label: 'Category', w: 'minmax(90px, 1fr)', cell: (r) => r.category },
            { label: 'Opening', w: '80px', right: true, cell: (r) => quantity(r.opening), total: quantity(s.opening) },
            { label: '+ Received', w: '90px', right: true, cell: (r) => (r.received ? quantity(r.received) : '—'), total: quantity(s.received) },
            { label: '− Sold', w: '80px', right: true, keep: true, cell: (r) => (r.sold ? quantity(r.sold) : '—'), total: quantity(s.sold) },
            { label: '− Sent back', w: '90px', right: true, cell: (r) => (r.returned ? quantity(r.returned) : '—'), total: quantity(s.returned) },
            { label: 'Closing', w: '80px', right: true, keep: true, cell: (r) => <strong>{quantity(r.closing)}</strong>, total: <strong>{quantity(s.closing)}</strong> },
            { label: 'Closing value', w: '110px', right: true, cell: (r) => money(r.closing_value), total: <strong>{money(s.closing_value)}</strong> },
          ]}
        />
      ) : (
        <p className="pos-empty">No stock moved in this period.</p>
      )}
      <p className="pos-label pos-rep-foot">
        Opening = everything received before {dayLong(d.from)}, less what was sold or sent back before it. Closing = opening + received − sold − sent back. Items on open table bills
        aren&apos;t sold yet, so they are still in the closing figure. Value is at today&apos;s sell price.
      </p>
    </>
  );
}

function Received({ d, franchise }: { d: StockData; franchise: boolean }) {
  const rows = d.rows as ReceivedRow[];
  const s = d.summary;
  return (
    <>
      <section className="pos-kpis" aria-label="Headline figures">
        <Kpi label="Deliveries received" value={s.transfers ?? 0} money={false} note={s.pending ? `${s.pending} waiting to be checked in` : undefined} />
        <Kpi label="Units received" value={s.units ?? 0} money={false} note={s.short ? `${quantity(s.short)} short` : 'nothing short'} />
        <Kpi label="Value at sell price" value={s.value ?? 0} />
        {franchise ? (
          <Kpi label="Factory invoice" value={s.invoice ?? 0} note={`after ${d.outlet.discount_percent}% discount`} />
        ) : (
          <Kpi label="Sent back on arrival" value={s.sent_back ?? 0} money={false} note="whole deliveries refused" />
        )}
      </section>
      {rows.length ? (
        <RepTable<ReceivedRow>
          label="Stock received"
          rows={rows}
          rowKey={(r) => r.reference || r.at}
          rowClass={(r) => (r.status === 'pending' || r.status === 'returned' ? 'is-quiet' : '')}
          total
          cols={[
            { label: 'Received', w: '130px', keep: true, cell: (r) => <span className="pos-mono-cell">{formatDayTime(r.at)}</span>, total: <strong>{count(s.transfers ?? 0, 'delivery', 'deliveries')}</strong> },
            {
              label: 'Delivery',
              w: 'minmax(200px, 2fr)',
              keep: true,
              cell: (r) => (
                <>
                  <strong>{r.reference || 'Direct transfer'}</strong>
                  {r.status !== 'accepted' && <span className="pos-label"> · {STATUS_LABEL[r.status] ?? r.status}</span>}
                  <span className="pos-label" style={{ display: 'block' }}>
                    {r.lines.map((l) => `${l.name} ${quantity(l.received || l.sent)}`).join(' · ')}
                  </span>
                  {r.note && <span className="pos-label" style={{ display: 'block' }}>Note: {r.note}</span>}
                </>
              ),
            },
            { label: 'By', w: 'minmax(90px, 1fr)', cell: (r) => r.received_by ?? '—' },
            { label: 'Sent', w: '70px', right: true, cell: (r) => quantity(r.sent) },
            { label: 'Received', w: '80px', right: true, keep: true, cell: (r) => <strong>{quantity(r.received)}</strong>, total: <strong>{quantity(s.units ?? 0)}</strong> },
            { label: 'Short', w: '70px', right: true, cell: (r) => (r.short ? <span className="pos-down">{quantity(r.short)}</span> : '—'), total: quantity(s.short ?? 0) },
            { label: 'Value', w: '110px', right: true, cell: (r) => money(r.value), total: money(s.value ?? 0) },
            ...(franchise ? [{ label: 'Invoice', w: '110px', right: true, cell: (r: ReceivedRow) => money(r.invoice), total: <strong>{money(s.invoice ?? 0)}</strong> }] : []),
          ]}
        />
      ) : (
        <p className="pos-empty">Nothing received in this period.</p>
      )}
    </>
  );
}

function Returns({ d, franchise }: { d: StockData; franchise: boolean }) {
  const rows = d.rows as ReturnRow[];
  const list = d.list ?? [];
  const s = d.summary;
  return (
    <>
      <section className="pos-kpis" aria-label="Headline figures">
        <Kpi label="Returns sent" value={s.returns ?? 0} money={false} note={s.cancelled ? `${s.cancelled} cancelled` : undefined} />
        <Kpi label="Units sent back" value={s.units ?? 0} money={false} note={`${quantity(s.leftover ?? 0)} leftover`} />
        <Kpi label="Back in factory stock" value={s.restocked ?? 0} money={false} note={s.pending ? `${quantity(s.pending)} not counted in yet` : undefined} />
        <Kpi label="Written off as waste" value={s.wasted ?? 0} money={false} note={`Rs ${money(s.value ?? 0)} at sell price sent back`} />
      </section>
      {rows.length ? (
        <RepTable<ReturnRow>
          label="Returns by item"
          rows={rows}
          rowKey={(r) => String(r.id)}
          total
          cols={[
            { label: 'Item', w: 'minmax(170px, 2fr)', keep: true, cell: nameCell, total: <strong>{count(rows.length, 'item')}</strong> },
            { label: 'Returns', w: '70px', right: true, cell: (r) => r.returns },
            { label: 'Sent back', w: '80px', right: true, keep: true, cell: (r) => <strong>{quantity(r.quantity)}</strong>, total: <strong>{quantity(s.units ?? 0)}</strong> },
            { label: 'Leftover', w: '80px', right: true, cell: (r) => (r.leftover ? quantity(r.leftover) : '—'), total: quantity(s.leftover ?? 0) },
            { label: 'Expired', w: '70px', right: true, cell: (r) => (r.expired ? quantity(r.expired) : '—') },
            { label: 'Damaged', w: '80px', right: true, cell: (r) => (r.damaged ? quantity(r.damaged) : '—') },
            { label: 'Not counted', w: '90px', right: true, cell: (r) => (r.pending ? quantity(r.pending) : '—'), total: quantity(s.pending ?? 0) },
            { label: 'To stock', w: '80px', right: true, cell: (r) => (r.restocked ? quantity(r.restocked) : '—'), total: quantity(s.restocked ?? 0) },
            { label: 'Waste', w: '70px', right: true, keep: true, cell: (r) => (r.wasted ? <span className="pos-down">{quantity(r.wasted)}</span> : '—'), total: quantity(s.wasted ?? 0) },
            { label: 'Value', w: '100px', right: true, cell: (r) => money(r.value), total: money(s.value ?? 0) },
            ...(franchise ? [{ label: 'Credit', w: '100px', right: true, cell: (r: ReturnRow) => money(r.credit), total: <strong>{money(s.credit ?? 0)}</strong> }] : []),
          ]}
        />
      ) : (
        <p className="pos-empty">Nothing sent back in this period.</p>
      )}
      {list.length > 0 && (
        <section aria-label="Returns" style={{ marginTop: 20 }}>
          <div className="pos-section-head">
            <h2>Returns</h2>
            <span className="pos-label">{count(list.length, 'return')}</span>
          </div>
          <RepTable<ReturnRef>
            label="Returns list"
            rows={list}
            rowKey={(r) => r.reference}
            rowClass={(r) => (r.status === 'cancelled' ? 'is-quiet' : '')}
            cols={[
              { label: 'Sent', w: '130px', keep: true, cell: (r) => <span className="pos-mono-cell">{formatDayTime(r.sent_at)}</span> },
              { label: 'Reference', w: 'minmax(150px, 1.4fr)', keep: true, cell: (r) => <strong>{r.reference}</strong> },
              { label: 'Reason', w: '100px', cell: (r) => REASON_LABEL[r.reason] ?? r.reason },
              { label: 'Status', w: '100px', cell: (r) => STATUS_LABEL[r.status] ?? r.status },
              { label: 'Items', w: '60px', right: true, cell: (r) => r.items },
              { label: 'Qty', w: '70px', right: true, keep: true, cell: (r) => quantity(r.quantity) },
            ]}
          />
        </section>
      )}
      {franchise && <p className="pos-label pos-rep-foot">Credit is what the factory credits back at the outlet price ({d.outlet.discount_percent}% off the sell price) for what it counted in.</p>}
    </>
  );
}

function Reorder({ d, franchise }: { d: StockData; franchise: boolean }) {
  const rows = d.rows as ReorderRow[];
  const s = d.summary;
  return (
    <>
      <section className="pos-kpis" aria-label="Headline figures">
        <Kpi label="Items to reorder" value={s.items} money={false} />
        <Kpi label="Sold out" value={s.out} money={false} />
        <Kpi label="Suggested units" value={s.units} money={false} />
        <Kpi label={franchise ? 'Cost at outlet price' : 'Value at sell price'} value={s.value} />
      </section>
      {rows.length ? (
        <RepTable<ReorderRow>
          label="Reorder list"
          rows={rows}
          rowKey={(r) => String(r.id)}
          total
          cols={[
            { label: 'Item', w: 'minmax(170px, 2fr)', keep: true, cell: nameCell, total: <strong>{count(rows.length, 'item')}</strong> },
            { label: 'Why', w: '150px', cell: (r) => <span className={`pos-stock-tag is-${r.level === 'ok' ? 'low' : r.level}`}>{r.reason}</span> },
            { label: 'Available', w: '80px', right: true, cell: (r) => quantity(r.available) },
            { label: 'Min', w: '60px', right: true, cell: (r) => (r.minimum ? quantity(r.minimum) : '—') },
            { label: 'Sells / day', w: '90px', right: true, cell: (r) => (r.per_day ? quantity(r.per_day) : '—') },
            { label: 'Lasts', w: '70px', right: true, cell: (r) => (r.available > 0 ? days(r.days_cover) : '—') },
            { label: 'On the way', w: '90px', right: true, cell: (r) => (r.incoming ? quantity(r.incoming) : '—') },
            { label: 'Ask for', w: '80px', right: true, keep: true, cell: (r) => <strong>{r.suggested ? quantity(r.suggested) : '—'}</strong>, total: <strong>{quantity(s.units)}</strong> },
          ]}
        />
      ) : (
        <p className="pos-empty">Nothing needs reordering: every item is above its minimum with at least three days of stock.</p>
      )}
      <p className="pos-label pos-rep-foot">
        Listed: items sold out, at or below their minimum, or with less than three days left at the average sale of the last {d.rate_days} days. &ldquo;Ask for&rdquo; tops each up to a
        week of sales (and at least twice its minimum), less what is already on the way.
      </p>
    </>
  );
}

function Slow({ d }: { d: StockData }) {
  const rows = d.rows as SlowRow[];
  const s = d.summary;
  return (
    <>
      <section className="pos-kpis" aria-label="Headline figures">
        <Kpi label="Items in stock" value={s.items} money={false} />
        <Kpi label="Not sold in the period" value={s.not_sold} money={false} note={`over ${count(s.days, 'day')}`} />
        <Kpi label="Value not selling" value={s.value_not_sold} note="at sell price" />
      </section>
      {rows.length ? (
        <RepTable<SlowRow>
          label="Slow movers"
          rows={rows}
          rowKey={(r) => String(r.id)}
          cols={[
            { label: 'Item', w: 'minmax(170px, 2fr)', keep: true, cell: nameCell },
            { label: 'Category', w: 'minmax(90px, 1fr)', cell: (r) => r.category },
            { label: 'Available', w: '80px', right: true, cell: (r) => quantity(r.available) },
            { label: 'Value', w: '100px', right: true, cell: (r) => money(r.value) },
            { label: 'Sold in period', w: '100px', right: true, keep: true, cell: (r) => (r.sold_in_period ? quantity(r.sold_in_period) : <span className="pos-down">none</span>) },
            { label: 'Per day', w: '70px', right: true, cell: (r) => (r.sold_per_day ? quantity(r.sold_per_day) : '—') },
            { label: 'Last sold', w: '130px', right: true, keep: true, cell: (r) => (r.last_sale_at ? (r.days_since_sale ? `${count(r.days_since_sale, 'day')} ago` : 'today') : 'never') },
            { label: 'Stock lasts', w: '90px', right: true, cell: (r) => days(r.stock_days) },
          ]}
        />
      ) : (
        <p className="pos-empty">No stock on hand.</p>
      )}
      <p className="pos-label pos-rep-foot">Slowest first. &ldquo;Stock lasts&rdquo; is how long what&apos;s here would last at the period&apos;s rate of sale; leftovers can go back to the factory from Returns.</p>
    </>
  );
}

function sum<T>(rows: T[], k: keyof T): number {
  return rows.reduce((t, r) => t + Number(r[k] || 0), 0);
}

/* ------------------------------------------------------------------ export */

function downloadCsv(d: StockData, title: string) {
  const rows: (string | number)[][] = [];
  const rep = d.report;
  if (rep === 'on_hand') {
    rows.push(['Code', 'Item', 'Category', 'Unit', 'Received', 'Sold', 'Returned', 'On tables', 'Available', 'Minimum', 'Sell price', 'Outlet price', 'Value', 'Value at outlet price', 'Sells per day', 'Days cover', 'Status']);
    (d.rows as ItemRow[]).forEach((r) =>
      rows.push([r.code, r.name, r.category, r.unit ?? '', r.received, r.sold, r.returned, r.on_tables, r.available, r.minimum, r.price, r.outlet_price, r.value, r.outlet_value, r.per_day, r.days_cover ?? '', LEVEL_LABEL[r.level]]),
    );
  } else if (rep === 'movement') {
    rows.push(['Code', 'Item', 'Category', 'Unit', 'Opening', 'Received', 'Sold', 'Sent back', 'Closing', 'Closing value']);
    (d.rows as MoveRow[]).forEach((r) => rows.push([r.code, r.name, r.category, r.unit ?? '', r.opening, r.received, r.sold, r.returned, r.closing, r.closing_value]));
    const s = d.summary;
    rows.push(['', 'Total', '', '', s.opening, s.received, s.sold, s.returned, s.closing, s.closing_value]);
  } else if (rep === 'received') {
    rows.push(['Received', 'Delivery', 'Status', 'Received by', 'Item', 'Unit', 'Sent', 'Received', 'Sell price', 'Outlet price']);
    (d.rows as ReceivedRow[]).forEach((r) => r.lines.forEach((l) => rows.push([r.at, r.reference, STATUS_LABEL[r.status] ?? r.status, r.received_by ?? '', l.name, l.unit ?? '', l.sent, l.received, l.sell_price, l.unit_price])));
  } else if (rep === 'returns') {
    rows.push(['Item', 'Unit', 'Returns', 'Sent back', 'Leftover', 'Expired', 'Damaged', 'Not counted yet', 'To stock', 'Waste', 'Value at sell price', 'Credit']);
    (d.rows as ReturnRow[]).forEach((r) => rows.push([r.name, r.unit ?? '', r.returns, r.quantity, r.leftover, r.expired, r.damaged, r.pending, r.restocked, r.wasted, r.value, r.credit]));
  } else if (rep === 'reorder') {
    rows.push(['Code', 'Item', 'Unit', 'Why', 'Available', 'Minimum', 'Sells per day', 'Days left', 'On the way', 'Ask for', 'Outlet price']);
    (d.rows as ReorderRow[]).forEach((r) => rows.push([r.code, r.name, r.unit ?? '', r.reason, r.available, r.minimum, r.per_day, r.days_cover ?? '', r.incoming, r.suggested, r.outlet_price]));
  } else {
    rows.push(['Code', 'Item', 'Category', 'Available', 'Value', 'Sold in period', 'Per day', 'Last sold', 'Days since sold', 'Stock lasts (days)']);
    (d.rows as SlowRow[]).forEach((r) => rows.push([r.code, r.name, r.category, r.available, r.value, r.sold_in_period, r.sold_per_day, r.last_sale_at ?? 'never', r.days_since_sale ?? '', r.stock_days ?? '']));
  }
  const when = STOCK_REPORTS.find((r) => r.key === rep)?.period ? `${d.from} to ${d.to}` : `As at ${d.generated_at.slice(0, 16).replace('T', ' ')}`;
  saveCsv([`${d.outlet.name} - Stock report - ${title}`, when], rows, `stock-${rep}-${STOCK_REPORTS.find((r) => r.key === rep)?.period ? `${d.from}-to-${d.to}` : d.generated_at.slice(0, 10)}.csv`);
}
