'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { posApi, posErrorMessage } from '@/lib/posApi';
import { formatDayTime, formatTime, money } from './format';
import { BarChart, dayLong, dayShort, iso, Kpi, RANGES, rangeDays, ReportGroups, RepTable, saveCsv, ShareBar, type Range, type ReportGroup } from './reportKit';

/* ------------------------------------------------------------------ types */

type DayRow = {
  date: string;
  weekday: string;
  bills: number;
  sales: number;
  cash: number;
  card: number;
  credit: number;
  expenses: number;
  drawer_expenses: number;
  other_expenses: number;
  net_cash: number;
  handed_over: number;
  drawer: string;
  opening: number | null;
  expected: number | null;
  counted: number | null;
  difference: number | null;
};
type Totals = {
  bills: number;
  sales: number;
  cash: number;
  card: number;
  credit: number;
  expenses: number;
  drawer_expenses: number;
  other_expenses: number;
  net_cash: number;
  handed_over: number;
  counted_days: number;
  over: number;
  short: number;
  difference: number;
  days_off: number;
  open_days: number;
  trading_days: number;
};
type CashupRow = {
  date: string;
  weekday: string;
  status: string;
  opened_at: string | null;
  opened_by: string | null;
  closed_at: string | null;
  closed_by: string | null;
  opening: number;
  cash: number;
  drawer_expenses: number;
  expected: number | null;
  counted: number | null;
  difference: number | null;
  handed_over: number;
  note: string | null;
};
type ExpenseRow = {
  id: number;
  reference: string;
  date: string;
  category: string;
  category_label: string;
  period: string | null;
  payee: string | null;
  description: string | null;
  amount: number;
  paid_from: string;
  payment_reference: string | null;
  status: string;
  recorded_by: string | null;
  void_reason: string | null;
};
type Share = { key: string; label: string; count: number; amount: number; share?: number };
type MonthCell = { count: number; amount: number; references: string[]; state: 'paid' | 'twice' | 'missing' | 'due' };
type MonthRow = { month: string; label: string; cells: Record<string, MonthCell>; total: number };
type HandoverRow = { id: number; date: string; requested_at: string; amount: number; status: string; by: string | null; note: string | null };

type CashData = {
  report: CashReport;
  from: string;
  to: string;
  days: number;
  outlet: { name: string; code: string | null; business_model: string };
  generated_at: string;
  options: { categories: { key: string; label: string }[]; paid_from: { key: string; label: string }[] };
  rows?: unknown[];
  series?: DayRow[];
  summary: Record<string, number>;
  previous?: Totals & { from: string; to: string };
  by_category?: Share[];
  by_paid_from?: Share[];
  categories?: { key: string; label: string; total: number; paid_months: number }[];
};

type CashReport = 'overview' | 'daily' | 'cashups' | 'expenses' | 'monthly' | 'handovers';
const CASH_REPORTS: { key: CashReport; label: string; hint: string }[] = [
  { key: 'overview', label: 'Overview', hint: 'Money in, money out, against the period before' },
  { key: 'daily', label: 'Daily cash', hint: 'One line per day: takings, expenses, drawer count' },
  { key: 'cashups', label: 'Drawer cash-ups', hint: 'Every drawer day: float, expected, counted, over or short' },
  { key: 'expenses', label: 'Expenses', hint: 'Every expense, by category and how it was paid' },
  { key: 'monthly', label: 'Rent & bills', hint: 'Rent and monthly bills month by month' },
  { key: 'handovers', label: 'Cash handed over', hint: 'Cash sent from the drawer to the main account' },
];
const PAID_SHORT: Record<string, string> = { drawer: 'Drawer cash', bank: 'Bank / cheque', head_office: 'Head office' };
const DRAWER_LABEL: Record<string, string> = { open: 'Open', closed: 'Closed', not_opened: 'Not opened' };
const HANDOVER_LABEL: Record<string, string> = { pending: 'Waiting', accepted: 'Accepted', rejected: 'Rejected' };
const MONTHLY_KEYS = ['rent', 'electricity', 'water', 'phone_internet'];

type Filters = { range: Range; from: string; to: string; category: string; paidFrom: string; status: string; q: string };
const START: Filters = { range: 'month', ...rangeDays('month'), category: '', paidFrom: '', status: 'recorded', q: '' };

/** A signed difference: + over, − short, "matches" at zero. */
const signed = (v: number | null) => (v === null ? '—' : Math.abs(v) < 0.005 ? 'matches' : `${v > 0 ? '+' : '−'}${money(Math.abs(v))}`);
const diffClass = (v: number | null) => (v === null || Math.abs(v) < 0.005 ? '' : v > 0 ? 'pos-up' : 'pos-down');

/* ------------------------------------------------------------------ view */

/**
 * Cash & expenses reports: what came in (cash, card, credit), what went out (expenses, cash handed to head
 * office), how every drawer count came out, and whether rent and the monthly bills were paid each month.
 */
export default function CashReports({ active, onGroup }: { active: boolean; onGroup: (g: ReportGroup) => void }) {
  const [report, setReport] = useState<CashReport>('overview');
  const [filters, setFilters] = useState<Filters>(START);
  const [search, setSearch] = useState('');
  const [data, setData] = useState<CashData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const t = window.setTimeout(() => setFilters((f) => (f.q === search.trim() ? f : { ...f, q: search.trim() })), 300);
    return () => window.clearTimeout(t);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const exp = report === 'expenses';
      const res = await posApi().get('/outlet-pos/reports/cash', {
        params: {
          report,
          from: filters.from,
          to: filters.to,
          category: exp && filters.category ? filters.category : undefined,
          paid_from: exp && filters.paidFrom ? filters.paidFrom : undefined,
          status: exp ? filters.status : undefined,
          q: exp && filters.q ? filters.q : undefined,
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
  const info = CASH_REPORTS.find((r) => r.key === report)!;
  const shown = data && data.report === report ? data : null;
  const isExpenses = report === 'expenses';
  const filtered = isExpenses && !!(filters.category || filters.paidFrom || filters.q || filters.status !== 'recorded');

  const filterText = useMemo(() => {
    if (!isExpenses) return '';
    const parts: string[] = [];
    const cat = data?.options.categories.find((c) => c.key === filters.category);
    if (cat) parts.push(cat.label);
    if (filters.paidFrom) parts.push(PAID_SHORT[filters.paidFrom]);
    if (filters.status === 'void') parts.push('Voided only');
    if (filters.status === 'all') parts.push('Including voided');
    if (filters.q) parts.push(`“${filters.q}”`);
    return parts.join(' · ');
  }, [data, filters, isExpenses]);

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

      <ReportGroups value="cash" onChange={onGroup} />

      <div className="pos-rep-tabs pos-no-print" role="tablist" aria-label="Cash and expense reports">
        {CASH_REPORTS.map((r) => (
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
        {isExpenses && (
          <div className="pos-bill-row">
            <div className="pos-tools">
              <select className="pos-field pos-select" value={filters.category} onChange={(e) => set({ category: e.target.value })} aria-label="Category">
                <option value="">All categories</option>
                {(data?.options.categories ?? []).map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
              </select>
              <select className="pos-field pos-select" value={filters.paidFrom} onChange={(e) => set({ paidFrom: e.target.value })} aria-label="Paid from">
                <option value="">Paid any way</option>
                {(data?.options.paid_from ?? []).map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
              </select>
              <select className="pos-field pos-select" value={filters.status} onChange={(e) => set({ status: e.target.value })} aria-label="Status">
                <option value="recorded">Recorded</option>
                <option value="void">Voided only</option>
                <option value="all">Recorded and voided</option>
              </select>
              <div className="pos-search">
                <input className="pos-field" type="search" placeholder="Payee, note or reference" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Find expense" />
              </div>
              {filtered && (
                <button
                  type="button"
                  className="pos-link"
                  onClick={() => {
                    setSearch('');
                    set({ category: '', paidFrom: '', status: 'recorded', q: '' });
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
          <span className="pos-label">Cash &amp; expenses · {info.label}</span>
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
          {report === 'cashups' && <Cashups d={shown} />}
          {report === 'expenses' && <Expenses d={shown} />}
          {report === 'monthly' && <Monthly d={shown} />}
          {report === 'handovers' && <Handovers d={shown} />}
        </div>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ reports */

function Overview({ d }: { d: CashData }) {
  const t = d.summary as unknown as Totals;
  const p = d.previous;
  const series = d.series ?? [];
  return (
    <>
      <p className="pos-label pos-rep-compare">Compared with {p ? (p.from === p.to ? dayLong(p.from) : `${dayLong(p.from)} – ${dayLong(p.to)}`) : 'the period before'}</p>
      <section className="pos-kpis" aria-label="Money in and out">
        <Kpi label="Sales" value={t.sales} before={p?.sales} note={`${t.bills} bills`} />
        <Kpi label="Cash taken" value={t.cash} before={p?.cash} />
        <Kpi label="Expenses" value={t.expenses} before={p?.expenses} note={`Rs ${money(t.drawer_expenses)} from the drawer`} />
        <Kpi label="Cash left after expenses" value={t.net_cash} before={p?.net_cash} note="cash taken − drawer expenses" />
      </section>
      <section className="pos-kpis pos-rep-kpis-sm" aria-label="More">
        <Kpi label="Card taken" value={t.card} />
        <Kpi label="Left on credit" value={t.credit} />
        <Kpi label="Handed to head office" value={t.handed_over} />
        <Kpi
          label="Drawer over / short"
          value={t.difference}
          note={t.counted_days ? `${t.counted_days} counts · ${t.days_off} off · +${money(t.over)} / −${money(t.short)}` : 'no closing counts yet'}
        />
      </section>

      {series.length > 1 && (
        <section aria-label="Cash taken per day">
          <div className="pos-section-head">
            <h2>Cash taken per day</h2>
            <span className="pos-label">Rs · hover a bar for the figures</span>
          </div>
          <BarChart
            bars={series.map((r) => ({
              key: r.date,
              label: series.length > 14 ? dayShort(r.date) : `${r.weekday} ${dayShort(r.date)}`,
              value: r.cash,
              detail: `expenses from drawer Rs ${money(r.drawer_expenses)}${r.difference !== null ? ` · count ${signed(r.difference)}` : ''}`,
            }))}
          />
        </section>
      )}

      <div className="pos-rep-two">
        <section aria-label="Expenses by category">
          <div className="pos-section-head">
            <h2>Expenses by category</h2>
            <span className="pos-label">Rs {money(t.expenses)}</span>
          </div>
          {d.by_category?.length ? <ShareTable rows={d.by_category} /> : <p className="pos-empty">No expenses in this period.</p>}
        </section>
        <section aria-label="How expenses were paid">
          <div className="pos-section-head">
            <h2>How expenses were paid</h2>
          </div>
          <ShareTable rows={(d.by_paid_from ?? []).map((r) => ({ ...r, share: t.expenses ? (r.amount / t.expenses) * 100 : 0 }))} />
        </section>
      </div>
    </>
  );
}

function ShareTable({ rows }: { rows: Share[] }) {
  return (
    <RepTable<Share>
      label="Breakdown"
      rows={rows}
      rowKey={(r) => r.key}
      rowClass={(r) => (r.count ? '' : 'is-quiet')}
      cols={[
        { label: 'Type', w: 'minmax(120px, 1.2fr)', keep: true, cell: (r) => r.label },
        { label: 'Count', w: '60px', right: true, cell: (r) => r.count },
        { label: 'Amount', w: '110px', right: true, keep: true, cell: (r) => <strong>{money(r.amount)}</strong> },
        {
          label: 'Share',
          w: 'minmax(110px, 1fr)',
          cell: (r) => (
            <span className="pos-rep-sharecell">
              <ShareBar pct={r.share ?? 0} />
              <span className="pos-num">{(r.share ?? 0).toFixed(0)}%</span>
            </span>
          ),
        },
      ]}
    />
  );
}

function Daily({ d }: { d: CashData }) {
  const rows = (d.rows ?? []) as DayRow[];
  const t = d.summary as unknown as Totals;
  return (
    <>
      <RepTable<DayRow>
        label="Daily cash"
        rows={rows}
        rowKey={(r) => r.date}
        rowClass={(r) => (r.bills || r.expenses ? '' : 'is-quiet')}
        total
        cols={[
          { label: 'Day', w: 'minmax(140px, 1.3fr)', keep: true, cell: (r) => <span className="pos-mono-cell">{`${r.weekday} ${dayLong(r.date)}`}</span>, total: <strong>{`Total · ${rows.length} days`}</strong> },
          { label: 'Sales', w: '100px', right: true, cell: (r) => money(r.sales), total: money(t.sales) },
          { label: 'Cash', w: '100px', right: true, keep: true, cell: (r) => <strong>{money(r.cash)}</strong>, total: <strong>{money(t.cash)}</strong> },
          { label: 'Card', w: '90px', right: true, cell: (r) => money(r.card), total: money(t.card) },
          { label: 'Credit', w: '90px', right: true, cell: (r) => money(r.credit), total: money(t.credit) },
          { label: 'Drawer exp.', w: '100px', right: true, cell: (r) => money(r.drawer_expenses), total: money(t.drawer_expenses) },
          { label: 'Other exp.', w: '100px', right: true, cell: (r) => money(r.other_expenses), total: money(t.other_expenses) },
          { label: 'Handed over', w: '100px', right: true, cell: (r) => money(r.handed_over), total: money(t.handed_over) },
          { label: 'Expected', w: '100px', right: true, cell: (r) => (r.expected === null ? '—' : money(r.expected)) },
          { label: 'Counted', w: '100px', right: true, cell: (r) => (r.counted === null ? (r.drawer === 'open' ? 'open' : '—') : money(r.counted)) },
          {
            label: 'Over / short',
            w: '100px',
            right: true,
            keep: true,
            cell: (r) => <span className={diffClass(r.difference)}>{signed(r.difference)}</span>,
            total: <span className={diffClass(t.difference)}>{signed(t.counted_days ? t.difference : null)}</span>,
          },
        ]}
      />
      <p className="pos-label pos-rep-foot">Expected = opening float + cash taken − expenses paid from the drawer. Over / short compares that with the count at closing.</p>
    </>
  );
}

function Cashups({ d }: { d: CashData }) {
  const rows = (d.rows ?? []) as CashupRow[];
  const s = d.summary;
  return (
    <>
      <section className="pos-kpis" aria-label="Headline figures">
        <Kpi label="Drawer days" value={s.days} money={false} note={s.open ? `${s.open} still open` : 'all closed'} />
        <Kpi label="Counts that matched" value={s.matched} money={false} note={`of ${s.closed} closed`} />
        <Kpi label="Over" value={s.over} note={`${s.days_over} ${s.days_over === 1 ? 'day' : 'days'}`} />
        <Kpi label="Short" value={s.short} note={`${s.days_short} ${s.days_short === 1 ? 'day' : 'days'}`} />
      </section>
      {rows.length ? (
        <RepTable<CashupRow>
          label="Drawer cash-ups"
          rows={rows}
          rowKey={(r) => r.date}
          total
          cols={[
            { label: 'Day', w: 'minmax(130px, 1.2fr)', keep: true, cell: (r) => <span className="pos-mono-cell">{`${r.weekday} ${dayLong(r.date)}`}</span>, total: <strong>{`${rows.length} days`}</strong> },
            {
              label: 'Opened · closed',
              w: 'minmax(170px, 1.6fr)',
              cell: (r) => (
                <>
                  {r.opened_at ? `${formatTime(r.opened_at)} ${r.opened_by ?? ''}` : '—'}
                  <span className="pos-label" style={{ display: 'block' }}>
                    {r.status === 'closed' ? `closed ${formatTime(r.closed_at)} ${r.closed_by ?? ''}` : DRAWER_LABEL[r.status] ?? r.status}
                  </span>
                  {r.note && <span className="pos-label" style={{ display: 'block' }}>{r.note}</span>}
                </>
              ),
            },
            { label: 'Float', w: '90px', right: true, cell: (r) => money(r.opening) },
            { label: '+ Cash', w: '100px', right: true, cell: (r) => money(r.cash), total: money(s.cash) },
            { label: '− Expenses', w: '100px', right: true, cell: (r) => money(r.drawer_expenses), total: money(s.drawer_expenses) },
            { label: 'Expected', w: '100px', right: true, cell: (r) => (r.expected === null ? '—' : money(r.expected)) },
            { label: 'Counted', w: '100px', right: true, keep: true, cell: (r) => (r.counted === null ? 'open' : <strong>{money(r.counted)}</strong>) },
            {
              label: 'Over / short',
              w: '100px',
              right: true,
              keep: true,
              cell: (r) => <span className={diffClass(r.difference)}>{signed(r.difference)}</span>,
              total: <span className={diffClass(s.difference)}>{signed(s.closed ? s.difference : null)}</span>,
            },
            { label: 'Handed over', w: '100px', right: true, cell: (r) => (r.handed_over ? money(r.handed_over) : '—'), total: money(s.handed_over) },
          ]}
        />
      ) : (
        <p className="pos-empty">The drawer wasn&apos;t opened in this period.</p>
      )}
    </>
  );
}

function Expenses({ d }: { d: CashData }) {
  const rows = (d.rows ?? []) as ExpenseRow[];
  const s = d.summary;
  return (
    <>
      <section className="pos-kpis" aria-label="Headline figures">
        <Kpi label="Expenses" value={s.amount} note={`${s.count} recorded`} />
        <Kpi label="Per day" value={s.per_day} note={`over ${d.days} ${d.days === 1 ? 'day' : 'days'}`} />
        <Kpi label="From the drawer" value={(d.by_paid_from ?? []).find((p) => p.key === 'drawer')?.amount ?? 0} />
        <Kpi label="Voided" value={s.voided_amount} note={`${s.voided} voided`} />
      </section>
      {rows.length ? (
        <RepTable<ExpenseRow>
          label="Expenses"
          rows={rows}
          rowKey={(r) => String(r.id)}
          rowClass={(r) => (r.status === 'void' ? 'is-quiet' : '')}
          cols={[
            { label: 'Date', w: '110px', keep: true, cell: (r) => <span className="pos-mono-cell">{dayLong(r.date)}</span> },
            {
              label: 'Expense',
              w: 'minmax(200px, 2fr)',
              keep: true,
              cell: (r) => (
                <>
                  <strong>{r.category_label}</strong>
                  {r.period && <span className="pos-label"> · for {r.period}</span>}
                  {r.status === 'void' && <span className="pos-label"> · voided{r.void_reason ? `: ${r.void_reason}` : ''}</span>}
                  <span className="pos-label" style={{ display: 'block' }}>
                    {[r.payee, r.description].filter(Boolean).join(' · ') || '—'}
                  </span>
                </>
              ),
            },
            { label: 'Reference', w: 'minmax(120px, 1fr)', cell: (r) => <span className="pos-mono-cell">{[r.reference, r.payment_reference].filter(Boolean).join(' · ')}</span> },
            { label: 'Paid from', w: '110px', cell: (r) => PAID_SHORT[r.paid_from] ?? r.paid_from },
            { label: 'By', w: 'minmax(90px, 1fr)', cell: (r) => r.recorded_by ?? '—' },
            { label: 'Amount', w: '110px', right: true, keep: true, cell: (r) => (r.status === 'void' ? <s>{money(r.amount)}</s> : <strong>{money(r.amount)}</strong>) },
          ]}
        />
      ) : (
        <p className="pos-empty">No expenses match.</p>
      )}
      {(d.by_category?.length ?? 0) > 1 && (
        <section aria-label="By category" style={{ marginTop: 20 }}>
          <div className="pos-section-head">
            <h2>By category</h2>
          </div>
          <ShareTable rows={d.by_category ?? []} />
        </section>
      )}
    </>
  );
}

function Monthly({ d }: { d: CashData }) {
  const rows = (d.rows ?? []) as MonthRow[];
  const cats = d.categories ?? MONTHLY_KEYS.map((k) => ({ key: k, label: k, total: 0, paid_months: 0 }));
  const s = d.summary;
  const cell = (c: MonthCell) =>
    c.state === 'paid' ? (
      money(c.amount)
    ) : c.state === 'twice' ? (
      <span title={c.references.join(', ')}>
        {money(c.amount)} <span className="pos-stock-tag is-low">{c.count}×</span>
      </span>
    ) : c.state === 'missing' ? (
      <span className="pos-stock-tag is-out">Not paid</span>
    ) : (
      <span className="pos-label">due</span>
    );
  return (
    <>
      <section className="pos-kpis" aria-label="Headline figures">
        <Kpi label="Rent & monthly bills" value={s.total} note={`${s.months} ${s.months === 1 ? 'month' : 'months'}`} />
        <Kpi label="Rent" value={s.rent} />
        <Kpi label="Months without rent" value={s.rent_missing} money={false} note="past months only" />
        <Kpi label="Paid twice" value={s.twice} money={false} note="same bill, same month" />
      </section>
      <RepTable<MonthRow>
        label="Rent and bills by month"
        rows={rows}
        rowKey={(r) => r.month}
        total
        cols={[
          { label: 'Month', w: 'minmax(100px, 1fr)', keep: true, cell: (r) => <strong>{r.label}</strong>, total: <strong>Total</strong> },
          ...cats.map((c) => ({
            label: c.label,
            w: 'minmax(110px, 1fr)',
            right: true,
            keep: c.key === 'rent',
            cell: (r: MonthRow) => (r.cells[c.key] ? cell(r.cells[c.key]) : '—'),
            total: money(c.total),
          })),
          { label: 'Total', w: '120px', right: true, keep: true, cell: (r) => <strong>{money(r.total)}</strong>, total: <strong>{money(s.total)}</strong> },
        ]}
      />
      <p className="pos-label pos-rep-foot">
        Bills count for the month they are for (as entered with the expense), not the day they were paid. &ldquo;Not paid&rdquo; is a past month with nothing recorded; the current month shows
        &ldquo;due&rdquo;.
      </p>
    </>
  );
}

function Handovers({ d }: { d: CashData }) {
  const rows = (d.rows ?? []) as HandoverRow[];
  const s = d.summary;
  return (
    <>
      <section className="pos-kpis" aria-label="Headline figures">
        <Kpi label="Cash handed over" value={s.amount} note={`${s.count} ${s.count === 1 ? 'handover' : 'handovers'}`} />
        <Kpi label="Accepted" value={s.accepted} />
        <Kpi label="Waiting to be accepted" value={s.pending} note={`${s.pending_count} waiting`} />
        <Kpi label="Rejected" value={s.rejected} note={`${s.rejected_count} rejected`} />
      </section>
      {rows.length ? (
        <RepTable<HandoverRow>
          label="Cash handed over"
          rows={rows}
          rowKey={(r) => String(r.id)}
          rowClass={(r) => (r.status === 'rejected' ? 'is-quiet' : '')}
          cols={[
            { label: 'Drawer day', w: '130px', keep: true, cell: (r) => <span className="pos-mono-cell">{dayLong(r.date)}</span> },
            { label: 'Sent', w: '140px', cell: (r) => <span className="pos-mono-cell">{formatDayTime(r.requested_at)}</span> },
            { label: 'By', w: 'minmax(100px, 1fr)', cell: (r) => r.by ?? '—' },
            { label: 'Note', w: 'minmax(140px, 1.5fr)', cell: (r) => r.note ?? '—' },
            { label: 'Status', w: '100px', keep: true, cell: (r) => <span className={`pos-stock-tag is-${r.status === 'accepted' ? 'ok' : r.status === 'pending' ? 'low' : 'out'}`}>{HANDOVER_LABEL[r.status] ?? r.status}</span> },
            { label: 'Amount', w: '110px', right: true, keep: true, cell: (r) => <strong>{money(r.amount)}</strong> },
          ]}
        />
      ) : (
        <p className="pos-empty">No cash was handed over in this period.</p>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ export */

function downloadCsv(d: CashData, title: string) {
  const rows: (string | number)[][] = [];
  const rep = d.report;
  const n = (v: number | null) => (v === null ? '' : v);
  if (rep === 'overview' || rep === 'daily') {
    const list = (rep === 'daily' ? d.rows : d.series) as DayRow[];
    rows.push(['Date', 'Day', 'Bills', 'Sales', 'Cash', 'Card', 'Credit', 'Expenses from drawer', 'Other expenses', 'Cash after expenses', 'Handed over', 'Drawer', 'Float', 'Expected', 'Counted', 'Over/short']);
    list.forEach((r) =>
      rows.push([r.date, r.weekday, r.bills, r.sales, r.cash, r.card, r.credit, r.drawer_expenses, r.other_expenses, r.net_cash, r.handed_over, DRAWER_LABEL[r.drawer] ?? r.drawer, n(r.opening), n(r.expected), n(r.counted), n(r.difference)]),
    );
  } else if (rep === 'cashups') {
    rows.push(['Date', 'Status', 'Opened at', 'Opened by', 'Closed at', 'Closed by', 'Float', 'Cash', 'Drawer expenses', 'Expected', 'Counted', 'Over/short', 'Handed over', 'Note']);
    (d.rows as CashupRow[]).forEach((r) =>
      rows.push([r.date, r.status, r.opened_at ?? '', r.opened_by ?? '', r.closed_at ?? '', r.closed_by ?? '', r.opening, r.cash, r.drawer_expenses, n(r.expected), n(r.counted), n(r.difference), r.handed_over, r.note ?? '']),
    );
  } else if (rep === 'expenses') {
    rows.push(['Date', 'Reference', 'Category', 'For month', 'Payee', 'Description', 'Paid from', 'Payment reference', 'Amount', 'Status', 'Recorded by', 'Void reason']);
    (d.rows as ExpenseRow[]).forEach((r) =>
      rows.push([r.date, r.reference, r.category_label, r.period ?? '', r.payee ?? '', r.description ?? '', PAID_SHORT[r.paid_from] ?? r.paid_from, r.payment_reference ?? '', r.amount, r.status, r.recorded_by ?? '', r.void_reason ?? '']),
    );
  } else if (rep === 'monthly') {
    const cats = d.categories ?? [];
    rows.push(['Month', ...cats.map((c) => c.label), 'Total']);
    (d.rows as MonthRow[]).forEach((r) => rows.push([r.month, ...cats.map((c) => (r.cells[c.key]?.state === 'missing' ? 'NOT PAID' : r.cells[c.key]?.amount ?? 0)), r.total]));
  } else {
    rows.push(['Drawer day', 'Sent at', 'By', 'Amount', 'Status', 'Note']);
    (d.rows as HandoverRow[]).forEach((r) => rows.push([r.date, r.requested_at, r.by ?? '', r.amount, HANDOVER_LABEL[r.status] ?? r.status, r.note ?? '']));
  }
  saveCsv([`${d.outlet.name} - Cash & expenses - ${title}`, `${d.from} to ${d.to}`], rows, `cash-${rep}-${d.from}${d.to !== d.from ? `-to-${d.to}` : ''}.csv`);
}
