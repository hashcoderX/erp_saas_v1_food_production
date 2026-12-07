'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { posApi, posErrorMessage } from '@/lib/posApi';
import { formatDayTime, money, quantity } from './format';
import { BarChart, dayLong, dayShort, iso, Kpi, RANGES, rangeDays, ReportGroups, RepTable, saveCsv, ShareBar, type Range, type ReportGroup } from './reportKit';

/* ------------------------------------------------------------------ types */

type Share = { key: string; label: string; count: number; quantity: number; value: number; share: number };
type DayRow = { date: string; weekday: string; quantity: number; value: number; returns: number };
type TopItem = { id: number; name: string; unit: string | null; quantity: number; value: number };
type ReturnLine = {
  id: number;
  name: string;
  unit: string | null;
  quantity: number;
  received_quantity: number | null;
  restocked_quantity: number | null;
  wasted_quantity: number | null;
  waste_reason: string | null;
};
type ReturnRow = {
  id: number;
  reference: string;
  reason: string;
  note: string | null;
  status: string;
  sent_by: string | null;
  sent_at: string;
  received_by: string | null;
  received_at: string | null;
  receive_note: string | null;
  item_count: number;
  total_quantity: number;
  received_total: number | null;
  restocked_total: number | null;
  wasted_total: number | null;
  waste_cost: number | null;
  value_at_sell_price: number;
  credit_value: number | null;
  lines: ReturnLine[];
};
type WasteLine = { id: number; reference: string; counted_at: string; reason: string; name: string; unit: string | null; sent: number; wasted: number; waste_reason: string; cost_price: number; sell_price: number; cost: number; value: number; note: string | null };
type WasteItem = { id: number; name: string; unit: string | null; times: number; quantity: number; damaged: number; expired: number; unusable: number; cost: number; value: number };
type ItemRow = {
  id: number;
  code: string;
  name: string;
  unit: string | null;
  category: string;
  received: number;
  sold: number;
  returned: number;
  wasted: number;
  return_rate: number | null;
  waste_rate: number | null;
  sell_rate: number | null;
  returned_value: number;
  waste_cost: number;
};
type DeliveryRow = { reference: string; status: 'short' | 'refused'; at: string; by: string | null; note: string | null; lines: { name: string; unit: string | null; sent: number; received: number; short: number; value: number }[]; sent: number; short: number; value: number };
type VoidRow = { id: number; at: string; table: string; kind: 'line' | 'table'; name: string; unit: string | null; quantity: number; value: number; reason: string | null; by: string | null };
type FreeRow = { id: number; at: string; bill: string; type: string; name: string; unit: string | null; quantity: number; value: number; cost: number; by: string | null };

type WasteData = {
  report: WasteReport;
  from: string;
  to: string;
  days: number;
  outlet: { name: string; code: string | null; business_model: string; discount_percent: number };
  generated_at: string;
  options: { reasons: { key: string; label: string }[]; waste_reasons: { key: string; label: string }[] };
  rows?: unknown[];
  free?: FreeRow[];
  by_item?: WasteItem[];
  series?: DayRow[];
  by_reason?: Share[];
  by_waste_reason?: Share[];
  top_items?: TopItem[];
  summary: Record<string, number>;
};

type WasteReport = 'overview' | 'returns' | 'waste' | 'items' | 'deliveries' | 'voids';
const WASTE_REPORTS: { key: WasteReport; label: string; hint: string; search: boolean }[] = [
  { key: 'overview', label: 'Overview', hint: 'How much went back, what it was worth, how much was wasted', search: false },
  { key: 'returns', label: 'Returns', hint: 'Every return sent to the factory', search: true },
  { key: 'waste', label: 'Waste', hint: 'What the factory wrote off: damaged, expired, unusable', search: true },
  { key: 'items', label: 'By item', hint: 'Return and waste rates per item', search: true },
  { key: 'deliveries', label: 'Delivery issues', hint: 'Deliveries that came in short or were refused', search: true },
  { key: 'voids', label: 'Voids & free items', hint: 'Items taken off table bills; items given away', search: true },
];
const REASON_LABEL: Record<string, string> = { leftover: 'Leftover', expired: 'Expired', damaged: 'Damaged', other: 'Other', unusable: 'Unusable' };
const STATUS_LABEL: Record<string, string> = { pending: 'Waiting for the factory', received: 'Counted in', cancelled: 'Cancelled' };

type Filters = { range: Range; from: string; to: string; reason: string; status: string; q: string };
const START: Filters = { range: 'month', ...rangeDays('month'), reason: '', status: '', q: '' };

const pct = (v: number | null) => (v === null ? '—' : `${v.toFixed(1)}%`);
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/* ------------------------------------------------------------------ view */

/**
 * Returns & waste reports: what went back to the factory and why, what the factory wrote off, which items
 * come back most (send less of them), deliveries that arrived short, and items voided or given away.
 */
export default function WasteReports({ active, onGroup }: { active: boolean; onGroup: (g: ReportGroup) => void }) {
  const [report, setReport] = useState<WasteReport>('overview');
  const [filters, setFilters] = useState<Filters>(START);
  const [search, setSearch] = useState('');
  const [data, setData] = useState<WasteData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const t = window.setTimeout(() => setFilters((f) => (f.q === search.trim() ? f : { ...f, q: search.trim() })), 300);
    return () => window.clearTimeout(t);
  }, [search]);

  const info = WASTE_REPORTS.find((r) => r.key === report)!;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const isReturns = report === 'returns';
      const res = await posApi().get('/outlet-pos/reports/returns', {
        params: {
          report,
          from: filters.from,
          to: filters.to,
          reason: isReturns && filters.reason ? filters.reason : undefined,
          status: isReturns && filters.status ? filters.status : undefined,
          q: info.search && filters.q ? filters.q : undefined,
        },
      });
      setData(res.data?.data ?? null);
      setError('');
    } catch (err) {
      setError(posErrorMessage(err, "Couldn't make the report."));
    } finally {
      setLoading(false);
    }
  }, [report, filters, info.search]);

  useEffect(() => {
    if (active) load();
  }, [active, load]);

  const set = (patch: Partial<Filters>) => setFilters((f) => ({ ...f, ...patch }));
  const shown = data && data.report === report ? data : null;
  const franchise = data?.outlet.business_model === 'franchise';
  const isReturns = report === 'returns';
  const filtered = (info.search && !!filters.q) || (isReturns && !!(filters.reason || filters.status));

  const filterText = useMemo(() => {
    const parts: string[] = [];
    if (isReturns && filters.reason) parts.push(REASON_LABEL[filters.reason] ?? filters.reason);
    if (isReturns && filters.status) parts.push(STATUS_LABEL[filters.status] ?? filters.status);
    if (info.search && filters.q) parts.push(`“${filters.q}”`);
    return parts.join(' · ');
  }, [filters, isReturns, info.search]);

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

      <ReportGroups value="returns" onChange={onGroup} />

      <div className="pos-rep-tabs pos-no-print" role="tablist" aria-label="Returns and waste reports">
        {WASTE_REPORTS.map((r) => (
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
        {info.search && (
          <div className="pos-bill-row">
            <div className="pos-tools">
              {isReturns && (
                <>
                  <select className="pos-field pos-select" value={filters.reason} onChange={(e) => set({ reason: e.target.value })} aria-label="Reason">
                    <option value="">Any reason</option>
                    {(data?.options.reasons ?? []).map((r) => (
                      <option key={r.key} value={r.key}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                  <select className="pos-field pos-select" value={filters.status} onChange={(e) => set({ status: e.target.value })} aria-label="Status">
                    <option value="">Any status</option>
                    {Object.entries(STATUS_LABEL).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </>
              )}
              <div className="pos-search">
                <input
                  className="pos-field"
                  type="search"
                  placeholder={isReturns || report === 'deliveries' ? 'Item or reference' : 'Item name'}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  aria-label="Search"
                />
              </div>
              {filtered && (
                <button
                  type="button"
                  className="pos-link"
                  onClick={() => {
                    setSearch('');
                    set({ reason: '', status: '', q: '' });
                  }}
                >
                  Clear filters
                </button>
              )}
            </div>
          </div>
        )}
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
          <span className="pos-label">Returns &amp; waste · {info.label}</span>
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
          {report === 'overview' && <Overview d={shown} franchise={franchise} />}
          {report === 'returns' && <Returns d={shown} franchise={franchise} />}
          {report === 'waste' && <Waste d={shown} />}
          {report === 'items' && <Items d={shown} />}
          {report === 'deliveries' && <Deliveries d={shown} />}
          {report === 'voids' && <Voids d={shown} />}
        </div>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ reports */

function ShareTable({ rows, valueLabel }: { rows: Share[]; valueLabel: string }) {
  return (
    <RepTable<Share>
      label="Breakdown"
      rows={rows}
      rowKey={(r) => r.key}
      rowClass={(r) => (r.quantity ? '' : 'is-quiet')}
      cols={[
        { label: 'Reason', w: 'minmax(100px, 1fr)', keep: true, cell: (r) => r.label },
        { label: 'Qty', w: '70px', right: true, keep: true, cell: (r) => quantity(r.quantity) },
        { label: valueLabel, w: '100px', right: true, cell: (r) => money(r.value) },
        {
          label: 'Share',
          w: 'minmax(110px, 1fr)',
          cell: (r) => (
            <span className="pos-rep-sharecell">
              <ShareBar pct={r.share} />
              <span className="pos-num">{r.share.toFixed(0)}%</span>
            </span>
          ),
        },
      ]}
    />
  );
}

function Overview({ d, franchise }: { d: WasteData; franchise: boolean }) {
  const s = d.summary;
  const series = d.series ?? [];
  return (
    <>
      <section className="pos-kpis" aria-label="Headline figures">
        <Kpi label="Sent back to the factory" value={s.units} money={false} note={`${count(s.returns, 'return')} · Rs ${money(s.value)} at sell price`} />
        <Kpi label="Back in factory stock" value={s.restocked} money={false} note={[s.pending ? `${quantity(s.pending)} not counted yet` : '', s.missing ? `${quantity(s.missing)} missing` : ''].filter(Boolean).join(' · ') || undefined} />
        <Kpi label="Written off as waste" value={s.wasted} money={false} note={`cost Rs ${money(s.waste_cost)} · sell Rs ${money(s.waste_value)}`} />
        <Kpi label="Return rate %" value={s.return_rate} money={false} note={`of ${quantity(s.received)} received · waste ${s.waste_rate}%`} />
      </section>
      {franchise && s.credit > 0 && <p className="pos-label pos-rep-compare">Credit due from the factory for these returns: Rs {money(s.credit)} (at outlet price, {d.outlet.discount_percent}% off)</p>}

      {series.length > 1 && (
        <section aria-label="Sent back per day">
          <div className="pos-section-head">
            <h2>Value sent back per day</h2>
            <span className="pos-label">Rs at sell price · hover a bar for the figures</span>
          </div>
          <BarChart
            bars={series.map((r) => ({
              key: r.date,
              label: series.length > 14 ? dayShort(r.date) : `${r.weekday} ${dayShort(r.date)}`,
              value: r.value,
              detail: `${quantity(r.quantity)} units · ${count(r.returns, 'return')}`,
            }))}
          />
        </section>
      )}

      <div className="pos-rep-two">
        <section aria-label="Why it went back">
          <div className="pos-section-head">
            <h2>Why it went back</h2>
          </div>
          <ShareTable rows={d.by_reason ?? []} valueLabel="Sell value" />
          <div className="pos-section-head" style={{ marginTop: 16 }}>
            <h2>Why it was wasted</h2>
          </div>
          <ShareTable rows={d.by_waste_reason ?? []} valueLabel="Cost" />
        </section>
        <section aria-label="Items sent back most">
          <div className="pos-section-head">
            <h2>Sent back most</h2>
            <span className="pos-label">by value</span>
          </div>
          {d.top_items?.length ? (
            <RepTable<TopItem>
              label="Items sent back most"
              rows={d.top_items}
              rowKey={(r) => String(r.id)}
              cols={[
                { label: 'Item', w: 'minmax(0, 1fr)', keep: true, cell: (r) => r.name },
                { label: 'Qty', w: '70px', right: true, keep: true, cell: (r) => quantity(r.quantity) },
                { label: 'Sell value', w: '110px', right: true, keep: true, cell: (r) => <strong>{money(r.value)}</strong> },
              ]}
            />
          ) : (
            <p className="pos-empty">Nothing sent back in this period.</p>
          )}
        </section>
      </div>
      <p className="pos-label pos-rep-foot">
        Returns count on the day they were sent; waste counts on the day the factory counted it in. Return rate = units sent back ÷ units received from the factory in the period.
      </p>
    </>
  );
}

function Returns({ d, franchise }: { d: WasteData; franchise: boolean }) {
  const rows = (d.rows ?? []) as ReturnRow[];
  const s = d.summary;
  return (
    <>
      <section className="pos-kpis" aria-label="Headline figures">
        <Kpi label="Returns" value={s.returns} money={false} note={[s.pending ? `${s.pending} waiting` : '', s.cancelled ? `${s.cancelled} cancelled` : ''].filter(Boolean).join(' · ') || undefined} />
        <Kpi label="Units sent back" value={s.units} money={false} note={`Rs ${money(s.value)} at sell price`} />
        <Kpi label="Back in stock" value={s.restocked} money={false} />
        <Kpi label="Wasted" value={s.wasted} money={false} note={`cost Rs ${money(s.waste_cost)}`} />
      </section>
      {rows.length ? (
        <RepTable<ReturnRow>
          label="Returns"
          rows={rows}
          rowKey={(r) => String(r.id)}
          rowClass={(r) => (r.status === 'cancelled' ? 'is-quiet' : '')}
          total
          cols={[
            { label: 'Sent', w: '130px', keep: true, cell: (r) => <span className="pos-mono-cell">{formatDayTime(r.sent_at)}</span>, total: <strong>{count(s.returns, 'return')}</strong> },
            {
              label: 'Return',
              w: 'minmax(220px, 2.2fr)',
              keep: true,
              cell: (r) => (
                <>
                  <strong>{r.reference}</strong>
                  <span className="pos-label">
                    {' '}
                    · {REASON_LABEL[r.reason] ?? r.reason} · {STATUS_LABEL[r.status] ?? r.status}
                  </span>
                  <span className="pos-label" style={{ display: 'block' }}>
                    {r.lines
                      .map((l) => {
                        const out = l.wasted_quantity ? ` (${quantity(l.wasted_quantity)} ${REASON_LABEL[l.waste_reason ?? '']?.toLowerCase() ?? 'wasted'})` : '';
                        return `${l.name} ${quantity(l.quantity)}${out}`;
                      })
                      .join(' · ')}
                  </span>
                  {(r.note || r.receive_note) && <span className="pos-label" style={{ display: 'block' }}>{[r.note, r.receive_note && `Factory: ${r.receive_note}`].filter(Boolean).join(' · ')}</span>}
                </>
              ),
            },
            { label: 'Sent back', w: '80px', right: true, cell: (r) => quantity(r.total_quantity), total: quantity(s.units) },
            { label: 'To stock', w: '80px', right: true, cell: (r) => (r.restocked_total === null ? '—' : quantity(r.restocked_total)), total: quantity(s.restocked) },
            { label: 'Waste', w: '70px', right: true, keep: true, cell: (r) => (r.wasted_total ? <span className="pos-down">{quantity(r.wasted_total)}</span> : r.wasted_total === null ? '—' : '0'), total: quantity(s.wasted) },
            {
              label: 'Missing',
              w: '70px',
              right: true,
              cell: (r) => {
                const m = r.received_total === null ? 0 : r.total_quantity - r.received_total;
                return m > 0.0005 ? <span className="pos-down">{quantity(m)}</span> : '—';
              },
            },
            { label: 'Sell value', w: '100px', right: true, cell: (r) => money(r.value_at_sell_price), total: money(s.value) },
            ...(franchise ? [{ label: 'Credit', w: '100px', right: true, cell: (r: ReturnRow) => money(r.credit_value ?? 0), total: <strong>{money(s.credit)}</strong> }] : []),
          ]}
        />
      ) : (
        <p className="pos-empty">No returns match.</p>
      )}
    </>
  );
}

function Waste({ d }: { d: WasteData }) {
  const rows = (d.rows ?? []) as WasteLine[];
  const items = d.by_item ?? [];
  const s = d.summary;
  return (
    <>
      <section className="pos-kpis" aria-label="Headline figures">
        <Kpi label="Units wasted" value={s.units} money={false} note={count(s.items, 'item')} />
        <Kpi label="Cost of waste" value={s.cost} />
        <Kpi label="Lost sales value" value={s.value} note="at sell price" />
        <Kpi label="Write-offs" value={s.lines} money={false} note={`damaged ${quantity(s.damaged)} · expired ${quantity(s.expired)} · unusable ${quantity(s.unusable)}`} />
      </section>
      {items.length ? (
        <>
          <RepTable<WasteItem>
            label="Waste by item"
            rows={items}
            rowKey={(r) => String(r.id)}
            total
            cols={[
              { label: 'Item', w: 'minmax(170px, 2fr)', keep: true, cell: (r) => r.name, total: <strong>{count(items.length, 'item')}</strong> },
              { label: 'Times', w: '60px', right: true, cell: (r) => r.times },
              { label: 'Wasted', w: '80px', right: true, keep: true, cell: (r) => <strong>{quantity(r.quantity)}</strong>, total: <strong>{quantity(s.units)}</strong> },
              { label: 'Damaged', w: '80px', right: true, cell: (r) => (r.damaged ? quantity(r.damaged) : '—'), total: quantity(s.damaged) },
              { label: 'Expired', w: '80px', right: true, cell: (r) => (r.expired ? quantity(r.expired) : '—'), total: quantity(s.expired) },
              { label: 'Unusable', w: '80px', right: true, cell: (r) => (r.unusable ? quantity(r.unusable) : '—'), total: quantity(s.unusable) },
              { label: 'Cost', w: '100px', right: true, keep: true, cell: (r) => money(r.cost), total: <strong>{money(s.cost)}</strong> },
              { label: 'Sell value', w: '100px', right: true, cell: (r) => money(r.value), total: money(s.value) },
            ]}
          />
          <section aria-label="Each write-off" style={{ marginTop: 20 }}>
            <div className="pos-section-head">
              <h2>Each write-off</h2>
            </div>
            <RepTable<WasteLine>
              label="Write-offs"
              rows={rows}
              rowKey={(r) => String(r.id)}
              cols={[
                { label: 'Counted in', w: '130px', keep: true, cell: (r) => <span className="pos-mono-cell">{formatDayTime(r.counted_at)}</span> },
                { label: 'Return', w: 'minmax(130px, 1.2fr)', cell: (r) => <span className="pos-mono-cell">{r.reference}</span> },
                { label: 'Item', w: 'minmax(150px, 1.5fr)', keep: true, cell: (r) => r.name },
                { label: 'Why', w: '90px', cell: (r) => <span className="pos-stock-tag is-out">{REASON_LABEL[r.waste_reason] ?? r.waste_reason}</span> },
                { label: 'Sent', w: '60px', right: true, cell: (r) => quantity(r.sent) },
                { label: 'Wasted', w: '70px', right: true, keep: true, cell: (r) => <strong>{quantity(r.wasted)}</strong> },
                { label: 'Cost', w: '100px', right: true, cell: (r) => money(r.cost) },
              ]}
            />
          </section>
        </>
      ) : (
        <p className="pos-empty">Nothing was written off in this period.</p>
      )}
      <p className="pos-label pos-rep-foot">Cost is the factory&apos;s cost price when it counted the return in. Only what the factory marked as waste is here; what went back to its stock isn&apos;t a loss.</p>
    </>
  );
}

function Items({ d }: { d: WasteData }) {
  const rows = (d.rows ?? []) as ItemRow[];
  const s = d.summary;
  return (
    <>
      <section className="pos-kpis" aria-label="Headline figures">
        <Kpi label="Received" value={s.received} money={false} />
        <Kpi label="Sold" value={s.sold} money={false} />
        <Kpi label="Return rate %" value={s.return_rate} money={false} note={`${quantity(s.returned)} sent back`} />
        <Kpi label="Items returning 20%+" value={s.high_return} money={false} note={`waste rate ${s.waste_rate}%`} />
      </section>
      {rows.length ? (
        <RepTable<ItemRow>
          label="Returns by item"
          rows={rows}
          rowKey={(r) => String(r.id)}
          total
          cols={[
            {
              label: 'Item',
              w: 'minmax(170px, 2fr)',
              keep: true,
              cell: (r) => (
                <>
                  {r.name}
                  <span className="pos-label" style={{ display: 'block' }}>
                    {[r.code, r.category].filter(Boolean).join(' · ')}
                  </span>
                </>
              ),
              total: <strong>{count(rows.length, 'item')}</strong>,
            },
            { label: 'Received', w: '80px', right: true, cell: (r) => quantity(r.received), total: quantity(s.received) },
            { label: 'Sold', w: '70px', right: true, cell: (r) => quantity(r.sold), total: quantity(s.sold) },
            { label: 'Sent back', w: '80px', right: true, cell: (r) => quantity(r.returned), total: quantity(s.returned) },
            { label: 'Wasted', w: '70px', right: true, cell: (r) => (r.wasted ? <span className="pos-down">{quantity(r.wasted)}</span> : '—'), total: quantity(s.wasted) },
            { label: 'Sold %', w: '70px', right: true, cell: (r) => pct(r.sell_rate) },
            {
              label: 'Return %',
              w: '90px',
              right: true,
              keep: true,
              cell: (r) => ((r.return_rate ?? 0) >= 20 ? <span className="pos-stock-tag is-low">{pct(r.return_rate)}</span> : pct(r.return_rate)),
              total: <strong>{pct(s.return_rate)}</strong>,
            },
            { label: 'Waste %', w: '80px', right: true, keep: true, cell: (r) => pct(r.waste_rate), total: pct(s.waste_rate) },
            { label: 'Waste cost', w: '100px', right: true, cell: (r) => money(r.waste_cost) },
          ]}
        />
      ) : (
        <p className="pos-empty">No stock moved in this period.</p>
      )}
      <p className="pos-label pos-rep-foot">
        Highest return rate first. An item that keeps coming back at 20% or more is being over-sent: ask the factory for less of it. Rates are against what was received in the period.
      </p>
    </>
  );
}

function Deliveries({ d }: { d: WasteData }) {
  const rows = (d.rows ?? []) as DeliveryRow[];
  const s = d.summary;
  return (
    <>
      <section className="pos-kpis" aria-label="Headline figures">
        <Kpi label="Deliveries with problems" value={s.deliveries} money={false} />
        <Kpi label="Arrived short" value={s.short} money={false} note={`${quantity(s.short_units)} units missing`} />
        <Kpi label="Refused on arrival" value={s.refused} money={false} note={`${quantity(s.refused_units)} units sent back`} />
        <Kpi label="Value not received" value={s.value} note="at sell price" />
      </section>
      {rows.length ? (
        <RepTable<DeliveryRow>
          label="Delivery issues"
          rows={rows}
          rowKey={(r) => r.reference}
          total
          cols={[
            { label: 'Checked in', w: '130px', keep: true, cell: (r) => <span className="pos-mono-cell">{formatDayTime(r.at)}</span>, total: <strong>{count(rows.length, 'delivery', 'deliveries')}</strong> },
            {
              label: 'Delivery',
              w: 'minmax(220px, 2.2fr)',
              keep: true,
              cell: (r) => (
                <>
                  <strong>{r.reference}</strong>
                  <span className={`pos-stock-tag is-${r.status === 'refused' ? 'out' : 'low'}`} style={{ marginLeft: 6 }}>
                    {r.status === 'refused' ? 'Refused' : 'Short'}
                  </span>
                  <span className="pos-label" style={{ display: 'block' }}>
                    {r.lines.map((l) => `${l.name}: ${quantity(l.received)} of ${quantity(l.sent)}`).join(' · ')}
                  </span>
                  {r.note && <span className="pos-label" style={{ display: 'block' }}>Note: {r.note}</span>}
                </>
              ),
            },
            { label: 'By', w: 'minmax(90px, 1fr)', cell: (r) => r.by ?? '—' },
            { label: 'Sent', w: '70px', right: true, cell: (r) => quantity(r.sent) },
            { label: 'Not received', w: '100px', right: true, keep: true, cell: (r) => <strong className="pos-down">{quantity(r.short)}</strong>, total: <strong>{quantity(s.short_units + s.refused_units)}</strong> },
            { label: 'Value', w: '100px', right: true, cell: (r) => money(r.value), total: money(s.value) },
          ]}
        />
      ) : (
        <p className="pos-empty">Every delivery in this period arrived in full.</p>
      )}
    </>
  );
}

function Voids({ d }: { d: WasteData }) {
  const rows = (d.rows ?? []) as VoidRow[];
  const free = d.free ?? [];
  const s = d.summary;
  return (
    <>
      <section className="pos-kpis" aria-label="Headline figures">
        <Kpi label="Items voided from tables" value={s.void_units} money={false} note={`${count(s.voids, 'line')}${s.tables_cancelled ? ` · ${count(s.tables_cancelled, 'table')} cancelled` : ''}`} />
        <Kpi label="Value voided" value={s.void_value} note="at sell price" />
        <Kpi label="Given free / samples" value={s.free_units} money={false} note={count(s.free_lines, 'line')} />
        <Kpi label="Cost of free items" value={s.free_cost} note={`sell value Rs ${money(s.free_value)}`} />
      </section>
      <section aria-label="Voided from tables">
        <div className="pos-section-head">
          <h2>Taken off table bills</h2>
          <span className="pos-label">went back into stock</span>
        </div>
        {rows.length ? (
          <RepTable<VoidRow>
            label="Voids"
            rows={rows}
            rowKey={(r) => String(r.id)}
            cols={[
              { label: 'When', w: '130px', keep: true, cell: (r) => <span className="pos-mono-cell">{formatDayTime(r.at)}</span> },
              { label: 'Table', w: '80px', cell: (r) => `${r.table}${r.kind === 'table' ? ' (cancelled)' : ''}` },
              { label: 'Item', w: 'minmax(150px, 1.5fr)', keep: true, cell: (r) => r.name },
              { label: 'Qty', w: '60px', right: true, keep: true, cell: (r) => quantity(r.quantity) },
              { label: 'Value', w: '90px', right: true, cell: (r) => money(r.value) },
              { label: 'Reason', w: 'minmax(140px, 1.5fr)', cell: (r) => r.reason ?? '—' },
              { label: 'By', w: 'minmax(90px, 1fr)', cell: (r) => r.by ?? '—' },
            ]}
          />
        ) : (
          <p className="pos-empty">Nothing was voided from a table in this period.</p>
        )}
      </section>
      <section aria-label="Free and samples" style={{ marginTop: 20 }}>
        <div className="pos-section-head">
          <h2>Given free or as samples</h2>
        </div>
        {free.length ? (
          <RepTable<FreeRow>
            label="Free items"
            rows={free}
            rowKey={(r) => String(r.id)}
            cols={[
              { label: 'When', w: '130px', keep: true, cell: (r) => <span className="pos-mono-cell">{formatDayTime(r.at)}</span> },
              { label: 'Bill', w: 'minmax(120px, 1fr)', cell: (r) => <span className="pos-mono-cell">{r.bill}</span> },
              { label: 'Item', w: 'minmax(150px, 1.5fr)', keep: true, cell: (r) => r.name },
              { label: 'Type', w: '80px', cell: (r) => (r.type === 'sample' ? 'Sample' : 'Free') },
              { label: 'Qty', w: '60px', right: true, keep: true, cell: (r) => quantity(r.quantity) },
              { label: 'Cost', w: '90px', right: true, cell: (r) => money(r.cost) },
              { label: 'By', w: 'minmax(90px, 1fr)', cell: (r) => r.by ?? '—' },
            ]}
          />
        ) : (
          <p className="pos-empty">Nothing was given away in this period.</p>
        )}
      </section>
    </>
  );
}

/* ------------------------------------------------------------------ export */

function downloadCsv(d: WasteData, title: string) {
  const rows: (string | number)[][] = [];
  const rep = d.report;
  if (rep === 'overview') {
    rows.push(['Date', 'Day', 'Returns', 'Units sent back', 'Sell value']);
    (d.series ?? []).forEach((r) => rows.push([r.date, r.weekday, r.returns, r.quantity, r.value]));
    rows.push([]);
    rows.push(['Reason', 'Returns', 'Units', 'Sell value', 'Share %']);
    (d.by_reason ?? []).forEach((r) => rows.push([r.label, r.count, r.quantity, r.value, r.share]));
    rows.push([]);
    rows.push(['Waste reason', 'Lines', 'Units', 'Cost', 'Share %']);
    (d.by_waste_reason ?? []).forEach((r) => rows.push([r.label, r.count, r.quantity, r.value, r.share]));
  } else if (rep === 'returns') {
    rows.push(['Sent', 'Reference', 'Reason', 'Status', 'Item', 'Unit', 'Sent back', 'Counted in', 'To stock', 'Waste', 'Waste reason']);
    (d.rows as ReturnRow[]).forEach((r) =>
      r.lines.forEach((l) =>
        rows.push([r.sent_at, r.reference, REASON_LABEL[r.reason] ?? r.reason, STATUS_LABEL[r.status] ?? r.status, l.name, l.unit ?? '', l.quantity, l.received_quantity ?? '', l.restocked_quantity ?? '', l.wasted_quantity ?? '', l.waste_reason ?? '']),
      ),
    );
  } else if (rep === 'waste') {
    rows.push(['Counted in', 'Return', 'Item', 'Unit', 'Waste reason', 'Sent', 'Wasted', 'Cost price', 'Cost', 'Sell price', 'Sell value']);
    (d.rows as WasteLine[]).forEach((r) => rows.push([r.counted_at, r.reference, r.name, r.unit ?? '', REASON_LABEL[r.waste_reason] ?? r.waste_reason, r.sent, r.wasted, r.cost_price, r.cost, r.sell_price, r.value]));
  } else if (rep === 'items') {
    rows.push(['Code', 'Item', 'Category', 'Received', 'Sold', 'Sent back', 'Wasted', 'Sold %', 'Return %', 'Waste %', 'Sent back value', 'Waste cost']);
    (d.rows as ItemRow[]).forEach((r) => rows.push([r.code, r.name, r.category, r.received, r.sold, r.returned, r.wasted, r.sell_rate ?? '', r.return_rate ?? '', r.waste_rate ?? '', r.returned_value, r.waste_cost]));
  } else if (rep === 'deliveries') {
    rows.push(['Checked in', 'Delivery', 'Problem', 'Item', 'Sent', 'Received', 'Not received', 'Value', 'By', 'Note']);
    (d.rows as DeliveryRow[]).forEach((r) => r.lines.forEach((l) => rows.push([r.at, r.reference, r.status, l.name, l.sent, l.received, l.short, l.value, r.by ?? '', r.note ?? ''])));
  } else {
    rows.push(['Kind', 'When', 'Table / bill', 'Item', 'Qty', 'Value', 'Reason / type', 'By']);
    (d.rows as VoidRow[]).forEach((r) => rows.push([r.kind === 'table' ? 'Table cancelled' : 'Voided', r.at, r.table, r.name, r.quantity, r.value, r.reason ?? '', r.by ?? '']));
    (d.free ?? []).forEach((r) => rows.push(['Free', r.at, r.bill, r.name, r.quantity, r.value, r.type, r.by ?? '']));
  }
  saveCsv([`${d.outlet.name} - Returns & waste - ${title}`, `${d.from} to ${d.to}`], rows, `returns-${rep}-${d.from}${d.to !== d.from ? `-to-${d.to}` : ''}.csv`);
}
