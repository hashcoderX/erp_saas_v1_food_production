'use client';

import { useCallback, useEffect, useState } from 'react';
import { posApi, posErrorMessage } from '@/lib/posApi';
import { formatDayTime, money, quantity } from './format';
import { dayLong, iso, Kpi, RANGES, rangeDays, ReportGroups, RepTable, saveCsv, type Range, type ReportGroup } from './reportKit';

/* ------------------------------------------------------------------ types */

type Line = { key: string; label: string; kind: 'line' | 'subtotal' | 'expense' | 'total'; note: string | null; amount: number; compare: number };
type Month = { month: string; label: string; net_sales: number; cost_of_sales: number; gross_profit: number; losses: number; expenses: number; net_profit: number };
type ItemRow = { id: number; name: string; quantity: number; sales: number; cost: number; profit: number; margin: number | null };
type PnlData = {
  report: 'pnl';
  from: string;
  to: string;
  days: number;
  previous: { from: string; to: string };
  outlet: { name: string; code: string | null; business_model: string; discount_percent: number };
  generated_at: string;
  statement: Line[];
  summary: { net_sales: number; cost_of_sales: number; gross_profit: number; losses: number; expenses: number; net_profit: number; bills: number; gross_margin: number; net_margin: number; break_even_per_day: number | null };
  previous_summary: { net_sales: number; gross_profit: number; losses: number; expenses: number; net_profit: number; gross_margin: number; net_margin: number };
  months: Month[];
  items: ItemRow[];
};

const range = (a: string, b: string) => (a === b ? dayLong(a) : `${dayLong(a)} – ${dayLong(b)}`);
const signedMoney = (v: number) => (Math.abs(v) < 0.005 ? '0.00' : v < 0 ? `(${money(-v)})` : money(v));
const change = (now: number, before: number) => {
  const d = Math.round((now - before) * 100) / 100;
  if (Math.abs(d) < 0.005) return <span className="pos-label">—</span>;
  return <span className={d > 0 ? 'pos-up' : 'pos-down'}>{`${d > 0 ? '+' : '−'}${money(Math.abs(d))}`}</span>;
};

/* ------------------------------------------------------------------ view */

/**
 * The outlet's profit & loss: net sales, less what the goods cost, stock losses, cash short at closing and
 * running expenses, against the period before; by month when the period runs over more than one.
 */
export default function ProfitLossReport({ active, onGroup }: { active: boolean; onGroup: (g: ReportGroup) => void }) {
  const [period, setPeriod] = useState<{ range: Range; from: string; to: string }>({ range: 'month', ...rangeDays('month') });
  const [data, setData] = useState<PnlData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await posApi().get('/outlet-pos/reports/profit-loss', { params: { from: period.from, to: period.to } });
      setData(res.data?.data ?? null);
      setError('');
    } catch (err) {
      setError(posErrorMessage(err, "Couldn't make the profit & loss."));
    } finally {
      setLoading(false);
    }
  }, [period.from, period.to]);

  useEffect(() => {
    if (active) load();
  }, [active, load]);

  return (
    <>
      <header className="pos-head pos-no-print">
        <div>
          <div className="pos-label">This outlet</div>
          <h1>Reports</h1>
        </div>
        <div className="pos-tools">
          <button type="button" className="pos-btn" onClick={() => data && downloadCsv(data)} disabled={!data || loading}>
            Save as CSV
          </button>
          <button type="button" className="pos-btn" onClick={() => window.print()} disabled={!data || loading}>
            Print
          </button>
        </div>
      </header>

      <ReportGroups value="pnl" onChange={onGroup} />

      <section className="pos-bill-filters pos-no-print" aria-label="Period">
        <div className="pos-bill-row">
          <div className="pos-stock-chips" role="tablist" aria-label="Days">
            {RANGES.map((r) => (
              <button
                type="button"
                key={r.key}
                role="tab"
                aria-selected={period.range === r.key}
                className="pos-stock-chip"
                onClick={() => setPeriod((p) => (r.key === 'custom' ? { ...p, range: r.key } : { range: r.key, ...rangeDays(r.key) }))}
              >
                {r.label}
              </button>
            ))}
          </div>
          {period.range === 'custom' && (
            <div className="pos-tools">
              <input type="date" className="pos-field" value={period.from} max={period.to} onChange={(e) => e.target.value && setPeriod((p) => ({ ...p, from: e.target.value }))} aria-label="From" />
              <span className="pos-label">to</span>
              <input type="date" className="pos-field" value={period.to} min={period.from} max={iso(new Date())} onChange={(e) => e.target.value && setPeriod((p) => ({ ...p, to: e.target.value }))} aria-label="To" />
            </div>
          )}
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
          <span className="pos-label">Profit &amp; loss</span>
          <h2>
            {data?.outlet.name ?? ''} · {range(period.from, period.to)}
          </h2>
          {data && <span className="pos-label">Compared with {range(data.previous.from, data.previous.to)}</span>}
        </div>
        <span className="pos-label">{data ? `Made ${formatDayTime(data.generated_at)}` : ''}</span>
      </div>

      {!data ? <div className="pos-skel" style={{ height: 320 }} /> : <Body d={data} loading={loading} />}
    </>
  );
}

function Body({ d, loading }: { d: PnlData; loading: boolean }) {
  const s = d.summary;
  const p = d.previous_summary;
  const prev = range(d.previous.from, d.previous.to);
  const now = range(d.from, d.to);
  const strong = (l: Line) => l.kind === 'subtotal' || l.kind === 'total';
  return (
    <div className={loading ? 'pos-rep-loading' : undefined}>
      <section className="pos-kpis" aria-label="Headline figures">
        <Kpi label="Net sales" value={s.net_sales} before={p.net_sales} note={`${s.bills} bills`} />
        <Kpi label="Gross profit" value={s.gross_profit} before={p.gross_profit} note={`margin ${s.gross_margin}%`} />
        <Kpi label="Expenses & losses" value={s.expenses + s.losses} before={p.expenses + p.losses} note={`expenses Rs ${money(s.expenses)} · losses Rs ${money(s.losses)}`} />
        <Kpi label={s.net_profit >= 0 ? 'Net profit' : 'Net loss'} value={s.net_profit} before={p.net_profit} note={`net margin ${s.net_margin}%`} />
      </section>
      {s.break_even_per_day !== null && s.break_even_per_day > 0 && (
        <p className="pos-label pos-rep-compare">
          To cover expenses and losses at a {s.gross_margin}% gross margin, the outlet needs about Rs {money(s.break_even_per_day)} of sales a day (it averaged Rs{' '}
          {money(s.net_sales / Math.max(d.days, 1))}).
        </p>
      )}

      <section aria-label="Statement">
        <RepTable<Line>
          label="Profit and loss"
          rows={d.statement}
          rowKey={(l) => l.key}
          rowClass={(l) => (l.kind === 'total' ? 'is-total' : l.kind === 'subtotal' ? 'pos-pnl-sub' : l.kind === 'expense' ? 'pos-pnl-exp' : '') + (Math.abs(l.amount) < 0.005 && Math.abs(l.compare) < 0.005 && !strong(l) ? ' is-quiet' : '')}
          cols={[
            {
              label: 'Item',
              w: 'minmax(240px, 2fr)',
              keep: true,
              cell: (l) => (
                <span style={l.kind === 'expense' ? { paddingLeft: 18, display: 'block' } : undefined}>
                  {strong(l) ? <strong>{l.label}</strong> : l.label}
                  {l.note && (
                    <span className="pos-label" style={{ display: 'block' }}>
                      {l.note}
                    </span>
                  )}
                </span>
              ),
            },
            { label: prev, w: '140px', right: true, cell: (l) => signedMoney(l.compare) },
            { label: now, w: '140px', right: true, keep: true, cell: (l) => (strong(l) ? <strong>{signedMoney(l.amount)}</strong> : signedMoney(l.amount)) },
            { label: 'Change', w: '110px', right: true, cell: (l) => change(l.amount, l.compare) },
          ]}
        />
        <p className="pos-label pos-rep-foot">Figures in brackets are taken off.</p>
      </section>

      {d.months.length > 1 && (
        <section aria-label="By month" style={{ marginTop: 20 }}>
          <div className="pos-section-head">
            <h2>By month</h2>
          </div>
          <RepTable<Month>
            label="By month"
            rows={d.months}
            rowKey={(m) => m.month}
            total
            cols={[
              { label: 'Month', w: 'minmax(110px, 1fr)', keep: true, cell: (m) => <strong>{m.label}</strong>, total: <strong>Total</strong> },
              { label: 'Net sales', w: '120px', right: true, keep: true, cell: (m) => money(m.net_sales), total: money(s.net_sales) },
              { label: 'Cost of sales', w: '120px', right: true, cell: (m) => money(m.cost_of_sales), total: money(s.cost_of_sales) },
              { label: 'Gross profit', w: '120px', right: true, cell: (m) => money(m.gross_profit), total: money(s.gross_profit) },
              { label: 'Losses', w: '100px', right: true, cell: (m) => money(m.losses), total: money(s.losses) },
              { label: 'Expenses', w: '110px', right: true, cell: (m) => money(m.expenses), total: money(s.expenses) },
              {
                label: 'Net profit',
                w: '120px',
                right: true,
                keep: true,
                cell: (m) => <strong className={m.net_profit < 0 ? 'pos-down' : ''}>{signedMoney(m.net_profit)}</strong>,
                total: <strong>{signedMoney(s.net_profit)}</strong>,
              },
            ]}
          />
        </section>
      )}

      <section aria-label="Profit by item" style={{ marginTop: 20 }}>
        <div className="pos-section-head">
          <h2>Profit by item</h2>
          <span className="pos-label">sales less cost, before expenses</span>
        </div>
        {d.items.length ? (
          <RepTable<ItemRow>
            label="Profit by item"
            rows={d.items}
            rowKey={(r) => String(r.id)}
            total
            cols={[
              { label: 'Item', w: 'minmax(170px, 2fr)', keep: true, cell: (r) => r.name, total: <strong>{d.items.length} items</strong> },
              { label: 'Qty', w: '70px', right: true, cell: (r) => quantity(r.quantity) },
              { label: 'Sales', w: '110px', right: true, cell: (r) => money(r.sales) },
              { label: 'Cost', w: '110px', right: true, cell: (r) => money(r.cost), total: money(s.cost_of_sales) },
              { label: 'Profit', w: '110px', right: true, keep: true, cell: (r) => <strong className={r.profit < 0 ? 'pos-down' : ''}>{money(r.profit)}</strong> },
              { label: 'Margin', w: '80px', right: true, keep: true, cell: (r) => (r.margin === null ? '—' : `${r.margin.toFixed(1)}%`) },
            ]}
          />
        ) : (
          <p className="pos-empty">No sales in this period.</p>
        )}
      </section>

      <p className="pos-label pos-rep-foot">
        Cost of sales is each item sold at {d.outlet.business_model === 'franchise' ? `the outlet price (${d.outlet.discount_percent}% off the sell price)` : "the factory's current cost"}. Stock losses
        count when the factory counts a return in. Rent and monthly bills count in the period holding the 1st of the month they are for, so a period that skips the 1st leaves them out;
        other expenses count on the day they were paid. Item sales are before any whole-bill discount.
      </p>
    </div>
  );
}

function downloadCsv(d: PnlData) {
  const prev = `${d.previous.from} to ${d.previous.to}`;
  const now = `${d.from} to ${d.to}`;
  const rows: (string | number)[][] = [['Item', prev, now, 'Note']];
  d.statement.forEach((l) => rows.push([l.kind === 'expense' ? `  ${l.label}` : l.label, l.compare, l.amount, l.note ?? '']));
  if (d.months.length > 1) {
    rows.push([]);
    rows.push(['Month', 'Net sales', 'Cost of sales', 'Gross profit', 'Losses', 'Expenses', 'Net profit']);
    d.months.forEach((m) => rows.push([m.label, m.net_sales, m.cost_of_sales, m.gross_profit, m.losses, m.expenses, m.net_profit]));
  }
  rows.push([]);
  rows.push(['Item', 'Quantity', 'Sales', 'Cost', 'Profit', 'Margin %']);
  d.items.forEach((r) => rows.push([r.name, r.quantity, r.sales, r.cost, r.profit, r.margin ?? '']));
  saveCsv([`${d.outlet.name} - Profit & loss`, now], rows, `profit-loss-${d.from}${d.to !== d.from ? `-to-${d.to}` : ''}.csv`);
}
