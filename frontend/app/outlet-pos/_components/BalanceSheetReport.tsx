'use client';

import { useCallback, useEffect, useState } from 'react';
import { posApi, posErrorMessage } from '@/lib/posApi';
import { formatDayTime, money, quantity } from './format';
import { dayLong, iso, Kpi, ReportGroups, RepTable, saveCsv, type ReportGroup } from './reportKit';

/* ------------------------------------------------------------------ types */

type Line = { key: string; label: string; note: string | null; amount: number; compare: number | null };
type Section = { lines: Line[]; total: number; compare: number | null };
type StockRow = { id: number; name: string; code: string | null; unit: string | null; quantity: number; unit_value: number; value: number; sell_value: number };
type CustomerRow = { name: string; bills: number; amount: number; oldest: string };
type Memo = { label: string; amount: number; compare: number | null };
type BalanceData = {
  report: 'balance';
  as_at: string;
  compare: string | null;
  outlet: { name: string; code: string | null; business_model: string; discount_percent: number; payment_terms: string | null; credit_days: number | null };
  generated_at: string;
  assets: Section;
  liabilities: Section;
  net: { label: string; amount: number; compare: number | null };
  memo: Memo[];
  stock: StockRow[];
  customers: CustomerRow[];
  drawer: { amount: number; note: string; date: string | null; status: string | null; counted: number | null; handed_over: number };
  factory: { invoiced: number; credited: number; owed: number; overdue: number; terms: string | null; credit_days: number | null } | null;
};

type Compare = 'none' | 'yesterday' | 'last_month' | 'custom';
const COMPARES: { key: Compare; label: string }[] = [
  { key: 'none', label: 'No comparison' },
  { key: 'yesterday', label: 'vs the day before' },
  { key: 'last_month', label: 'vs end of last month' },
  { key: 'custom', label: 'vs a date' },
];
function compareDate(c: Compare, asAt: string, custom: string): string | undefined {
  const d = new Date(`${asAt}T00:00:00`);
  if (c === 'yesterday') return iso(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1));
  if (c === 'last_month') return iso(new Date(d.getFullYear(), d.getMonth(), 0));
  if (c === 'custom') return custom || undefined;
  return undefined;
}

const diff = (now: number, before: number | null) => {
  if (before === null) return null;
  const d = Math.round((now - before) * 100) / 100;
  if (Math.abs(d) < 0.005) return <span className="pos-label">—</span>;
  return <span className={d > 0 ? 'pos-up' : 'pos-down'}>{`${d > 0 ? '+' : '−'}${money(Math.abs(d))}`}</span>;
};

/* ------------------------------------------------------------------ view */

/**
 * The outlet's balance sheet: what it holds (cash, cash on its way to head office, stock, money customers
 * owe) and what it owes (a franchise's deliveries on credit) at the end of a day, against another day.
 */
export default function BalanceSheetReport({ active, onGroup }: { active: boolean; onGroup: (g: ReportGroup) => void }) {
  const [asAt, setAsAt] = useState(() => iso(new Date()));
  const [compare, setCompare] = useState<Compare>('last_month');
  const [customDate, setCustomDate] = useState('');
  const [data, setData] = useState<BalanceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const cmp = compareDate(compare, asAt, customDate);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await posApi().get('/outlet-pos/reports/balance', { params: { as_at: asAt, compare: cmp } });
      setData(res.data?.data ?? null);
      setError('');
    } catch (err) {
      setError(posErrorMessage(err, "Couldn't make the balance sheet."));
    } finally {
      setLoading(false);
    }
  }, [asAt, cmp]);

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
          <button type="button" className="pos-btn" onClick={() => data && downloadBalanceCsv(data)} disabled={!data || loading}>
            Save as CSV
          </button>
          <button type="button" className="pos-btn" onClick={() => window.print()} disabled={!data || loading}>
            Print
          </button>
        </div>
      </header>

      <ReportGroups value="balance" onChange={onGroup} />

      <section className="pos-bill-filters pos-no-print" aria-label="Date">
        <div className="pos-bill-row">
          <div className="pos-tools">
            <span className="pos-label">As at the end of</span>
            <input type="date" className="pos-field" value={asAt} max={iso(new Date())} onChange={(e) => e.target.value && setAsAt(e.target.value)} aria-label="As at" />
            <button type="button" className="pos-link" onClick={() => setAsAt(iso(new Date()))}>
              Today
            </button>
          </div>
          <div className="pos-stock-chips" role="tablist" aria-label="Compare with">
            {COMPARES.map((c) => (
              <button type="button" key={c.key} role="tab" aria-selected={compare === c.key} className="pos-stock-chip" onClick={() => setCompare(c.key)}>
                {c.label}
              </button>
            ))}
          </div>
          {compare === 'custom' && (
            <input type="date" className="pos-field" value={customDate} max={iso(new Date())} onChange={(e) => setCustomDate(e.target.value)} aria-label="Compare with date" />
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
          <span className="pos-label">Balance sheet</span>
          <h2>
            {data?.outlet.name ?? ''} · as at {dayLong(asAt)}
            {asAt === iso(new Date()) ? ' (now)' : ''}
          </h2>
          {data?.compare && <span className="pos-label">Compared with {dayLong(data.compare)}</span>}
        </div>
        <span className="pos-label">{data ? `Made ${formatDayTime(data.generated_at)}` : ''}</span>
      </div>

      {!data ? <div className="pos-skel" style={{ height: 320 }} /> : <BalanceSheetBody d={data} loading={loading} />}
    </>
  );
}

/** The statement: holds, owes, net position, then the detail behind it. */
function BalanceSheetBody({ d, loading }: { d: BalanceData; loading: boolean }) {
  const franchise = d.outlet.business_model === 'franchise';
  const hasCompare = d.compare !== null;
  const statementCols = (title: string, total: number, totalCompare: number | null) => [
    {
      label: title,
      w: 'minmax(220px, 2fr)',
      keep: true,
      cell: (l: Line) => (
        <>
          {l.label}
          {l.note && (
            <span className="pos-label" style={{ display: 'block' }}>
              {l.note}
            </span>
          )}
        </>
      ),
      total: <strong>Total</strong>,
    },
    ...(hasCompare
      ? [{ label: dayLong(d.compare!), w: '130px', right: true, cell: (l: Line) => money(l.compare ?? 0), total: <strong>{money(totalCompare ?? 0)}</strong> }]
      : []),
    { label: dayLong(d.as_at), w: '130px', right: true, keep: true, cell: (l: Line) => <strong>{money(l.amount)}</strong>, total: <strong>{money(total)}</strong> },
    ...(hasCompare ? [{ label: 'Change', w: '110px', right: true, cell: (l: Line) => diff(l.amount, l.compare), total: diff(total, totalCompare) }] : []),
  ];

  return (
    <div className={loading ? 'pos-rep-loading' : undefined}>
      <section className="pos-kpis" aria-label="Headline figures">
        <Kpi label="Holds" value={d.assets.total} before={d.assets.compare ?? undefined} />
        <Kpi label="Owes" value={d.liabilities.total} before={d.liabilities.compare ?? undefined} note={franchise ? undefined : 'a company outlet owes no one'} />
        <Kpi label={d.net.label} value={d.net.amount} before={d.net.compare ?? undefined} />
        <Kpi label="Cash (drawer + on its way)" value={(d.assets.lines.find((l) => l.key === 'drawer_cash')?.amount ?? 0) + (d.assets.lines.find((l) => l.key === 'cash_in_transit')?.amount ?? 0)} />
      </section>

      <section aria-label="What the outlet holds">
        <div className="pos-section-head">
          <h2>What the outlet holds</h2>
        </div>
        <RepTable<Line> label="Assets" rows={d.assets.lines} rowKey={(l) => l.key} total cols={statementCols('Item', d.assets.total, d.assets.compare)} />
      </section>

      <section aria-label="What the outlet owes" style={{ marginTop: 20 }}>
        <div className="pos-section-head">
          <h2>What the outlet owes</h2>
        </div>
        {d.liabilities.lines.length ? (
          <RepTable<Line> label="Liabilities" rows={d.liabilities.lines} rowKey={(l) => l.key} total cols={statementCols('Item', d.liabilities.total, d.liabilities.compare)} />
        ) : (
          <p className="pos-empty">Nothing. A company-owned outlet&apos;s stock and cash belong to head office, so it owes no one.</p>
        )}
      </section>

      <div className="pos-tr is-total" style={{ display: 'flex', justifyContent: 'space-between', marginTop: 16, padding: '12px 0', fontSize: 16 }}>
        <span>{d.net.label}</span>
        <span className="pos-num">
          {hasCompare && <span className="pos-label" style={{ marginRight: 16 }}>{dayLong(d.compare!)}: Rs {money(d.net.compare ?? 0)}</span>}
          <strong>Rs {money(d.net.amount)}</strong>
        </span>
      </div>

      <section aria-label="For information" style={{ marginTop: 20 }}>
        <div className="pos-section-head">
          <h2>For information</h2>
          <span className="pos-label">not in the totals</span>
        </div>
        <RepTable<Memo>
          label="Memo"
          rows={d.memo}
          rowKey={(m) => m.label}
          cols={[
            { label: 'Item', w: 'minmax(220px, 2fr)', keep: true, cell: (m) => m.label },
            ...(hasCompare ? [{ label: dayLong(d.compare!), w: '130px', right: true, cell: (m: Memo) => money(m.compare ?? 0) }] : []),
            { label: dayLong(d.as_at), w: '130px', right: true, keep: true, cell: (m) => money(m.amount) },
          ]}
        />
      </section>

      <div className="pos-rep-two" style={{ marginTop: 20 }}>
        <section aria-label="Stock">
          <div className="pos-section-head">
            <h2>Stock</h2>
            <span className="pos-label">{franchise ? `at outlet price (${d.outlet.discount_percent}% off)` : 'at cost'}</span>
          </div>
          {d.stock.length ? (
            <RepTable<StockRow>
              label="Stock on hand"
              rows={d.stock}
              rowKey={(r) => String(r.id)}
              total
              cols={[
                { label: 'Item', w: 'minmax(0, 1fr)', keep: true, cell: (r) => r.name, total: <strong>{d.stock.length} items</strong> },
                { label: 'Qty', w: '70px', right: true, keep: true, cell: (r) => quantity(r.quantity) },
                { label: 'Each', w: '90px', right: true, cell: (r) => money(r.unit_value) },
                { label: 'Value', w: '110px', right: true, keep: true, cell: (r) => <strong>{money(r.value)}</strong>, total: <strong>{money(d.stock.reduce((t, r) => t + r.value, 0))}</strong> },
              ]}
            />
          ) : (
            <p className="pos-empty">No stock at that time.</p>
          )}
        </section>
        <section aria-label="Customers who owe">
          <div className="pos-section-head">
            <h2>Customers who owe</h2>
          </div>
          {d.customers.length ? (
            <RepTable<CustomerRow>
              label="Customers on credit"
              rows={d.customers}
              rowKey={(c) => c.name}
              cols={[
                { label: 'Customer', w: 'minmax(0, 1fr)', keep: true, cell: (c) => c.name },
                { label: 'Bills', w: '60px', right: true, cell: (c) => c.bills },
                { label: 'Since', w: '110px', cell: (c) => dayLong(c.oldest) },
                { label: 'Owes', w: '110px', right: true, keep: true, cell: (c) => <strong>{money(c.amount)}</strong> },
              ]}
            />
          ) : (
            <p className="pos-empty">No customer owes anything.</p>
          )}
          {d.factory && (
            <>
              <div className="pos-section-head" style={{ marginTop: 16 }}>
                <h2>Account with the factory</h2>
                <span className="pos-label">{d.factory.terms === 'credit' ? `${d.factory.credit_days} days' credit` : 'pays on delivery'}</span>
              </div>
              {d.factory.terms === 'credit' ? (
                <div className="pos-table" role="table">
                  {[
                    ['Deliveries invoiced', d.factory.invoiced],
                    ['Less: credit for returns counted in', -d.factory.credited],
                    ['Owed (before any payments)', d.factory.owed],
                    ['Of which past the due date', d.factory.overdue],
                  ].map(([k, v]) => (
                    <div className="pos-tr pos-tr-rep-grid" role="row" key={String(k)} style={{ ['--cols' as string]: 'minmax(0,1fr) 130px', ['--cols-sm' as string]: 'minmax(0,1fr) 130px' }}>
                      <span>{k}</span>
                      <span className="pos-r pos-num">{money(Number(v))}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="pos-empty">Deliveries are paid for when they arrive, so nothing is carried.</p>
              )}
            </>
          )}
        </section>
      </div>
      <p className="pos-label pos-rep-foot">
        Cash in the drawer is the last closing count less what was handed to head office; an open drawer shows what should be in it. Stock is what was received, less sold and sent back,
        by the end of the day. Customer credit is every bill left unpaid (collecting a credit bill isn&apos;t recorded in the POS yet).
        {franchise ? " Payments to the factory aren't recorded in the system yet, so what is owed is before any payments." : ''}
      </p>
    </div>
  );
}

function downloadBalanceCsv(d: BalanceData) {
  const c = d.compare;
  const rows: (string | number)[][] = [['Section', 'Item', ...(c ? [c] : []), d.as_at]];
  const push = (section: string, l: { label: string; amount: number; compare: number | null }) => rows.push([section, l.label, ...(c ? [l.compare ?? 0] : []), l.amount]);
  d.assets.lines.forEach((l) => push('Holds', l));
  rows.push(['Holds', 'Total', ...(c ? [d.assets.compare ?? 0] : []), d.assets.total]);
  d.liabilities.lines.forEach((l) => push('Owes', l));
  rows.push(['Owes', 'Total', ...(c ? [d.liabilities.compare ?? 0] : []), d.liabilities.total]);
  rows.push(['', d.net.label, ...(c ? [d.net.compare ?? 0] : []), d.net.amount]);
  rows.push([]);
  d.memo.forEach((m) => push('For information', m));
  rows.push([]);
  rows.push(['Stock', 'Item', 'Quantity', 'Each', 'Value']);
  d.stock.forEach((s) => rows.push(['Stock', s.name, s.quantity, s.unit_value, s.value]));
  if (d.customers.length) {
    rows.push([]);
    rows.push(['Customers', 'Name', 'Bills', 'Since', 'Owes']);
    d.customers.forEach((x) => rows.push(['Customers', x.name, x.bills, x.oldest, x.amount]));
  }
  saveCsv([`${d.outlet.name} - Balance sheet`, `As at ${d.as_at}${c ? ` compared with ${c}` : ''}`], rows, `balance-sheet-${d.as_at}.csv`);
}
