'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import axios from '@/lib/http';

type Pair<T> = { current: T; previous: T };

type Snapshot = {
  branch: { id: number; name: string; email?: string; phone?: string; address?: string; country?: string; currency?: string };
  period: { from: string; to: string; previous_from: string; previous_to: string };
  branch_count: number;
  business_wide_is_this_branch: boolean;
  people: Pair<{
    headcount: number;
    joined: number;
    left: number;
    attendance_rate: number | null;
    late: number;
    leave_days: number;
    payroll_cost: number;
    net_pay: number;
  }>;
  balance_sheet: {
    assets: number;
    assets_in_maintenance: number;
    asset_book_value: number;
    liabilities: number;
    liabilities_outstanding: number;
    overdue_instalments: number;
    overdue_amount: number;
  };
  production: Pair<{
    batches: number;
    produced: number;
    target: number;
    achievement: number | null;
    wastage: number;
    wastage_rate: number | null;
    qc_pass_rate: number | null;
  }>;
  top_products: { name: string; unit: string | null; batches: number; produced: number; wastage: number }[];
  purchasing: Pair<{ orders: number; ordered_value: number; grns: number; received_value: number; unpaid: number; rejection_rate: number | null }>;
  top_suppliers: { name: string; grns: number; value: number }[];
  sales: Pair<{ invoices: number; sales: number }>;
  returns: Pair<{
    count: number;
    quantity: number;
    value: number;
    credited: number;
    exchanged: number;
    pending: number;
    return_rate: number | null;
  }>;
  return_reasons: { reason: string; count: number; value: number }[];
  generated_at: string;
};

type PeriodKey = 'this_month' | 'last_month' | 'last_3_months' | 'this_year' | 'custom';

const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: 'this_month', label: 'This month' },
  { key: 'last_month', label: 'Last month' },
  { key: 'last_3_months', label: 'Last 3 months' },
  { key: 'this_year', label: 'This year' },
  { key: 'custom', label: 'Date range' },
];

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function rangeFor(key: Exclude<PeriodKey, 'custom'>): { from: string; to: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  switch (key) {
    case 'last_month':
      return { from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 0)) };
    case 'last_3_months':
      return { from: iso(new Date(y, m - 3, 1)), to: iso(new Date(y, m, 0)) };
    case 'this_year':
      return { from: iso(new Date(y, 0, 1)), to: iso(now) };
    default:
      return { from: iso(new Date(y, m, 1)), to: iso(now) };
  }
}

const fmtDate = (s: string) => new Date(`${s}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const fmtNum = (n: number, digits = 0) => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });

type Unit = 'money' | 'count' | 'qty' | 'pct';
type Better = 'up' | 'down' | null;

function Change({ value, previous, unit, better }: { value: number | null; previous: number | null; unit: Unit; better: Better }) {
  if (value === null || previous === null) return <span className="text-stone-400">No comparison</span>;
  if (unit === 'pct') {
    const diff = Math.round((value - previous) * 10) / 10;
    if (diff === 0) return <span className="text-stone-500">Same as before</span>;
    const good = better === null ? null : (diff > 0) === (better === 'up');
    return (
      <span className={good === null ? 'text-stone-500' : good ? 'text-emerald-700' : 'text-rose-700'}>
        {diff > 0 ? '▲' : '▼'} {Math.abs(diff)} pts
      </span>
    );
  }
  if (previous === 0) return <span className="text-stone-400">{value === 0 ? 'Same as before' : 'New this period'}</span>;
  const pct = Math.round(((value - previous) / Math.abs(previous)) * 1000) / 10;
  if (pct === 0) return <span className="text-stone-500">Same as before</span>;
  const good = better === null ? null : (pct > 0) === (better === 'up');
  return (
    <span className={good === null ? 'text-stone-500' : good ? 'text-emerald-700' : 'text-rose-700'}>
      {pct > 0 ? '▲' : '▼'} {Math.abs(pct)}%
    </span>
  );
}

function Metric({
  label,
  value,
  previous,
  unit,
  better = null,
  currency,
  suffix,
}: {
  label: string;
  value: number | null;
  previous?: number | null;
  unit: Unit;
  better?: Better;
  currency?: string;
  suffix?: string;
}) {
  const show = (v: number | null) => {
    if (v === null) return '—';
    if (unit === 'money') return `${currency ? `${currency} ` : ''}${fmtNum(v, 2)}`;
    if (unit === 'pct') return `${fmtNum(v, 1)}%`;
    if (unit === 'qty') return `${fmtNum(v, Number.isInteger(v) ? 0 : 2)}${suffix ? ` ${suffix}` : ''}`;
    return fmtNum(v);
  };
  return (
    <div className="bg-white px-4 py-3">
      <dt className="text-xs text-stone-500">{label}</dt>
      <dd className="mt-1 text-base font-semibold tabular-nums text-stone-900">{show(value)}</dd>
      {previous !== undefined && (
        <dd className="mt-0.5 text-xs tabular-nums">
          <Change value={value} previous={previous} unit={unit} better={better} />
        </dd>
      )}
    </div>
  );
}

function Section({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="border-t border-stone-200 px-6 py-5">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="text-sm font-semibold text-stone-900">{title}</h3>
        {note && <p className="text-xs text-stone-500">{note}</p>}
      </div>
      {children}
    </section>
  );
}

const Grid = ({ children }: { children: ReactNode }) => (
  <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-stone-200 bg-stone-200 sm:grid-cols-4">
    {children}
  </dl>
);

function SmallTable({ head, rows, empty }: { head: string[]; rows: ReactNode[][]; empty: string }) {
  if (rows.length === 0) return <p className="mt-3 text-xs text-stone-400">{empty}</p>;
  return (
    <table className="mt-3 w-full text-sm">
      <thead>
        <tr className="border-b border-stone-200 text-left text-xs text-stone-500">
          {head.map((h, i) => (
            <th key={h} className={`py-1.5 font-medium ${i > 0 ? 'text-right' : ''}`}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-stone-100">
        {rows.map((r, i) => (
          <tr key={i}>
            {r.map((c, j) => (
              <td key={j} className={`py-1.5 ${j > 0 ? 'text-right tabular-nums text-stone-700' : 'text-stone-800'}`}>
                {c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function BranchSnapshot({ branchId, branchName, token, onClose }: { branchId: number; branchName: string; token: string; onClose: () => void }) {
  const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000';
  const [period, setPeriod] = useState<PeriodKey>('this_month');
  const [result, setResult] = useState<{ key: string; data: Snapshot | null; error: string } | null>(null);
  // Custom range: what is typed, and what was applied.
  const [draft, setDraft] = useState(() => rangeFor('this_month'));
  const [custom, setCustom] = useState(() => rangeFor('this_month'));
  const today = iso(new Date());
  const draftError = !draft.from || !draft.to ? 'Choose both dates.' : draft.from > draft.to ? 'The start date must be on or before the end date.' : '';
  const range = useMemo(() => (period === 'custom' ? custom : rangeFor(period)), [period, custom]);

  const choosePeriod = (key: PeriodKey) => {
    if (key === 'custom') setDraft(range);
    setPeriod(key);
  };
  const applyCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftError) setCustom({ ...draft });
  };
  const requestKey = `${branchId}|${range.from}|${range.to}`;

  useEffect(() => {
    let active = true;
    axios
      .get(`${API_URL}/api/companies/${branchId}/snapshot`, {
        params: range,
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      })
      .then((res) => active && setResult({ key: requestKey, data: res.data?.data || null, error: '' }))
      .catch((err) => {
        const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
        if (active) setResult({ key: requestKey, data: null, error: msg || 'Could not load the snapshot.' });
      });
    return () => {
      active = false;
    };
  }, [API_URL, branchId, range, requestKey, token]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const loading = !result || result.key !== requestKey;
  const s = loading ? null : result.data;
  const error = loading ? '' : result.error;
  const cur = s?.branch.currency || 'LKR';

  const wideNote = s ? (
    s.business_wide_is_this_branch ? (
      'All recorded activity. This is your only branch.'
    ) : (
      <span className="text-amber-700">Whole business. These records are not kept per branch.</span>
    )
  ) : null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-labelledby="snapshot-title">
      <div className="absolute inset-0 bg-stone-900/40" onClick={onClose} />
      <div className="relative flex h-full w-full max-w-3xl flex-col bg-stone-50 shadow-xl">
        {/* Header */}
        <div className="border-b border-stone-200 bg-white px-6 py-4">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs font-medium text-stone-500">Branch snapshot</p>
              <h2 id="snapshot-title" className="truncate text-lg font-semibold text-stone-900">
                {s?.branch.name || branchName}
              </h2>
              {s && (
                <p className="mt-0.5 text-xs text-stone-500">
                  {fmtDate(s.period.from)} to {fmtDate(s.period.to)}, compared with {fmtDate(s.period.previous_from)} to {fmtDate(s.period.previous_to)}
                </p>
              )}
            </div>
            <button type="button" onClick={onClose} className="rounded-md p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Close">
              ✕
            </button>
          </div>
          <div className="mt-3 inline-flex rounded-md border border-stone-300 bg-white p-0.5 text-sm" role="tablist" aria-label="Period">
            {PERIODS.map((p) => (
              <button
                key={p.key}
                type="button"
                role="tab"
                aria-selected={period === p.key}
                onClick={() => choosePeriod(p.key)}
                className={`rounded px-3 py-1 transition-colors ${period === p.key ? 'bg-stone-900 text-white' : 'text-stone-600 hover:bg-stone-100'}`}
              >
                {p.label}
              </button>
            ))}
          </div>
          {period === 'custom' && (
            <form onSubmit={applyCustom} className="mt-3 flex flex-wrap items-end gap-3">
              <label className="text-xs text-stone-500">
                From
                <input
                  type="date"
                  value={draft.from}
                  max={draft.to || today}
                  onChange={(e) => setDraft((d) => ({ ...d, from: e.target.value }))}
                  className="mt-1 block rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-sm text-stone-900 outline-none focus:border-stone-500 focus:ring-2 focus:ring-emerald-600/20"
                />
              </label>
              <label className="text-xs text-stone-500">
                To
                <input
                  type="date"
                  value={draft.to}
                  min={draft.from || undefined}
                  onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))}
                  className="mt-1 block rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-sm text-stone-900 outline-none focus:border-stone-500 focus:ring-2 focus:ring-emerald-600/20"
                />
              </label>
              <button
                type="submit"
                disabled={!!draftError || (draft.from === custom.from && draft.to === custom.to)}
                className="rounded-md bg-stone-900 px-4 py-1.5 text-sm font-medium text-white transition-colors hover:bg-stone-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Apply
              </button>
              {draftError && <p className="w-full text-xs text-rose-700">{draftError}</p>}
            </form>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto pb-6">
          {loading ? (
            <p className="px-6 py-10 text-sm text-stone-500">Loading snapshot…</p>
          ) : error || !s ? (
            <p className="px-6 py-10 text-sm text-rose-700">{error || 'No data.'}</p>
          ) : (
            <>
              <Section title="Production" note={wideNote}>
                <Grid>
                  <Metric label="Units produced" value={s.production.current.produced} previous={s.production.previous.produced} unit="qty" better="up" />
                  <Metric label="Target achieved" value={s.production.current.achievement} previous={s.production.previous.achievement} unit="pct" better="up" />
                  <Metric label="Wastage" value={s.production.current.wastage_rate} previous={s.production.previous.wastage_rate} unit="pct" better="down" />
                  <Metric label="QC pass rate" value={s.production.current.qc_pass_rate} previous={s.production.previous.qc_pass_rate} unit="pct" better="up" />
                </Grid>
                <p className="mt-2 text-xs text-stone-500">
                  {fmtNum(s.production.current.batches)} completed {s.production.current.batches === 1 ? 'batch' : 'batches'}, {fmtNum(s.production.current.wastage, 2)} units wasted.
                </p>
                <SmallTable
                  head={['Top products', 'Batches', 'Produced', 'Wastage']}
                  empty="No completed production in this period."
                  rows={s.top_products.map((p) => [p.name, fmtNum(p.batches), `${fmtNum(p.produced, 2)}${p.unit ? ` ${p.unit}` : ''}`, fmtNum(p.wastage, 2)])}
                />
              </Section>

              <Section title="Purchasing" note={wideNote}>
                <Grid>
                  <Metric label="Purchase orders" value={s.purchasing.current.ordered_value} previous={s.purchasing.previous.ordered_value} unit="money" currency={cur} />
                  <Metric label="Goods received" value={s.purchasing.current.received_value} previous={s.purchasing.previous.received_value} unit="money" currency={cur} />
                  <Metric label="Still unpaid" value={s.purchasing.current.unpaid} unit="money" currency={cur} />
                  <Metric label="Rejected on receipt" value={s.purchasing.current.rejection_rate} previous={s.purchasing.previous.rejection_rate} unit="pct" better="down" />
                </Grid>
                <p className="mt-2 text-xs text-stone-500">
                  {fmtNum(s.purchasing.current.orders)} purchase {s.purchasing.current.orders === 1 ? 'order' : 'orders'} and {fmtNum(s.purchasing.current.grns)} GRNs.
                  &ldquo;Still unpaid&rdquo; is what is owed today on goods received in this period.
                </p>
                <SmallTable
                  head={['Top suppliers', 'GRNs', 'Received']}
                  empty="No goods received in this period."
                  rows={s.top_suppliers.map((x) => [x.name, fmtNum(x.grns), `${cur} ${fmtNum(x.value, 2)}`])}
                />
              </Section>

              <Section title="Sales returns" note={wideNote}>
                <Grid>
                  <Metric label="Returns" value={s.returns.current.count} previous={s.returns.previous.count} unit="count" better="down" />
                  <Metric label="Value returned" value={s.returns.current.value} previous={s.returns.previous.value} unit="money" better="down" currency={cur} />
                  <Metric label="Share of sales" value={s.returns.current.return_rate} previous={s.returns.previous.return_rate} unit="pct" better="down" />
                  <Metric label="Waiting for approval" value={s.returns.current.pending} unit="count" />
                </Grid>
                <p className="mt-2 text-xs text-stone-500">
                  {cur} {fmtNum(s.returns.current.credited, 2)} credited or refunded, {cur} {fmtNum(s.returns.current.exchanged, 2)} exchanged for other goods. Sales in this period:{' '}
                  {cur} {fmtNum(s.sales.current.sales, 2)} across {fmtNum(s.sales.current.invoices)} invoices.
                </p>
                <SmallTable
                  head={['Main reasons', 'Returns', 'Value']}
                  empty="No returns in this period."
                  rows={s.return_reasons.map((r) => [r.reason, fmtNum(r.count), `${cur} ${fmtNum(r.value, 2)}`])}
                />
              </Section>

              <Section title="People" note="Recorded for this branch">
                <Grid>
                  <Metric label="Employees" value={s.people.current.headcount} previous={s.people.previous.headcount} unit="count" />
                  <Metric label="Attendance" value={s.people.current.attendance_rate} previous={s.people.previous.attendance_rate} unit="pct" better="up" />
                  <Metric label="Approved leave days" value={s.people.current.leave_days} previous={s.people.previous.leave_days} unit="qty" />
                  <Metric label="Payroll cost" value={s.people.current.payroll_cost} previous={s.people.previous.payroll_cost} unit="money" currency={cur} />
                </Grid>
                <p className="mt-2 text-xs text-stone-500">
                  {s.people.current.joined} joined, {s.people.current.left} left, {s.people.current.late} late arrivals. Payroll cost is gross pay plus employer EPF and ETF for payroll months in this period.
                </p>
              </Section>

              <Section title="Assets and liabilities" note="Recorded for this branch, as of today">
                <Grid>
                  <Metric label="Assets in use" value={s.balance_sheet.assets} unit="count" />
                  <Metric label="Asset book value" value={s.balance_sheet.asset_book_value} unit="money" currency={cur} />
                  <Metric label="Liabilities owed" value={s.balance_sheet.liabilities_outstanding} unit="money" currency={cur} />
                  <Metric label="Overdue instalments" value={s.balance_sheet.overdue_amount} unit="money" currency={cur} />
                </Grid>
                <p className="mt-2 text-xs text-stone-500">
                  {s.balance_sheet.assets_in_maintenance} {s.balance_sheet.assets_in_maintenance === 1 ? 'asset' : 'assets'} in maintenance, {s.balance_sheet.liabilities} active{' '}
                  {s.balance_sheet.liabilities === 1 ? 'liability' : 'liabilities'}, {s.balance_sheet.overdue_instalments} overdue{' '}
                  {s.balance_sheet.overdue_instalments === 1 ? 'instalment' : 'instalments'}.
                </p>
              </Section>

              <p className="px-6 pt-2 text-xs text-stone-400">
                Updated {new Date(s.generated_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}. Cancelled orders, cancelled invoices and rejected returns are left out.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
