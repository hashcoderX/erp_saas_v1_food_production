'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createApiClient } from '@/lib/apiClient';

type Line = { key: string; label: string; amount: number; count?: number; detail?: string | null; review?: boolean };

type Statement = {
  period: { from: string; to: string };
  basis: string;
  sales: { lines: Line[]; gross_sales: number; discounts: number; returns: number; returns_count: number; net_sales: number };
  cost_of_sales: { lines: Line[]; total: number };
  gross_profit: number;
  gross_margin_pct: number | null;
  expenses: { lines: Line[]; total: number };
  operating_profit: number;
  other_income?: number;
  finance_costs: number;
  net_profit: number;
  net_margin_pct: number | null;
  excluded: { label: string; amount: number }[];
  notes: { tone: 'warning' | 'info'; text: string }[];
};

const money = (v: number) => Number(v || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const nice = (s: string) => new Date(`${s}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** Period shortcuts accountants use most. */
function presets() {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const q = Math.floor(m / 3);
  return [
    { key: 'this-month', label: 'This month', from: iso(new Date(y, m, 1)), to: iso(now) },
    { key: 'last-month', label: 'Last month', from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 0)) },
    { key: 'this-quarter', label: 'This quarter', from: iso(new Date(y, q * 3, 1)), to: iso(now) },
    // Sri Lankan tax year runs 1 April – 31 March.
    { key: 'tax-year', label: 'Tax year (Apr–Mar)', from: iso(new Date(m >= 3 ? y : y - 1, 3, 1)), to: iso(now) },
    { key: 'this-year', label: 'This calendar year', from: iso(new Date(y, 0, 1)), to: iso(now) },
  ];
}

const pctOf = (v: number, net: number) => (net ? `${((v / net) * 100).toFixed(1)}%` : '—');

function Row({ label, amount, net, detail, indent = false, minus = false, review = false }: { label: string; amount: number; net: number; detail?: string | null; indent?: boolean; minus?: boolean; review?: boolean }) {
  return (
    <tr>
      <td className={`py-1.5 pr-4 ${indent ? 'pl-5' : ''}`}>
        <span className="text-stone-700">{label}</span>
        {review && <span className="ml-2 rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">check</span>}
        {detail && <span className="block text-xs font-normal text-stone-500">{detail}</span>}
      </td>
      <td className="py-1.5 text-right tabular-nums text-stone-700">{minus && amount ? `(${money(amount)})` : money(amount)}</td>
      <td className="w-20 py-1.5 pl-3 text-right text-xs tabular-nums text-stone-500">{pctOf(minus ? -amount : amount, net)}</td>
    </tr>
  );
}

function Total({ label, amount, net, big = false }: { label: string; amount: number; net: number; big?: boolean }) {
  return (
    <tr className={`border-t ${big ? 'border-stone-900' : 'border-stone-300'}`}>
      <td className={`py-2 pr-4 font-semibold ${big ? 'text-base' : ''}`}>{label}</td>
      <td className={`py-2 text-right font-semibold tabular-nums ${big ? 'text-base' : ''} ${amount < 0 ? 'text-rose-700' : 'text-stone-900'}`}>{amount < 0 ? `(${money(-amount)})` : money(amount)}</td>
      <td className="w-20 py-2 pl-3 text-right text-xs font-medium tabular-nums text-stone-600">{pctOf(amount, net)}</td>
    </tr>
  );
}

function Heading({ children }: { children: React.ReactNode }) {
  return (
    <tr>
      <td colSpan={3} className="pb-1 pt-5 text-xs font-semibold uppercase tracking-wide text-stone-500">
        {children}
      </td>
    </tr>
  );
}

export default function ProfitLossPage() {
  const router = useRouter();
  const [token, setToken] = useState('');
  const periods = useMemo(() => presets(), []);
  const [preset, setPreset] = useState('this-month');
  const [from, setFrom] = useState(periods[0].from);
  const [to, setTo] = useState(periods[0].to);
  const [data, setData] = useState<Statement | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const stored = localStorage.getItem('token');
    if (!stored) {
      router.push('/');
      return;
    }
    setToken(stored);
  }, [router]);

  const load = useCallback(async () => {
    if (!token || !from || !to) return;
    try {
      setLoading(true);
      setError('');
      const res = await createApiClient(token).get('/accounts/reports/profit-loss', { params: { from, to } });
      setData(res.data?.data || null);
    } catch (e) {
      const msg = (e as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(msg || 'The profit and loss statement could not be loaded.');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [token, from, to]);

  useEffect(() => {
    load();
  }, [load]);

  const choosePreset = (key: string) => {
    const p = periods.find((x) => x.key === key);
    setPreset(key);
    if (p) {
      setFrom(p.from);
      setTo(p.to);
    }
  };

  if (!token) return <PageSkeleton />;

  const net = data?.sales.net_sales ?? 0;
  const pct = (v: number) => pctOf(v, net);

  return (
    <div className="space-y-5">
      <style>{`@media print { .no-print { display: none !important; } body { background: #fff; } .print-card { border: none !important; box-shadow: none !important; } }`}</style>

      <div className="no-print flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/dashboard/reports" className="text-xs text-stone-500 hover:text-stone-800">
            ← Reports
          </Link>
          <h1 className="mt-1 text-xl font-semibold text-stone-900">Profit &amp; Loss</h1>
          <p className="mt-0.5 text-sm text-stone-500">Accrual basis: income when sold, costs when goods are sold or expenses are incurred.</p>
        </div>
        <button type="button" onClick={() => window.print()} disabled={!data} className="rounded-md border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50">
          Print
        </button>
      </div>

      {/* Period */}
      <div className="no-print flex flex-wrap items-end gap-3 rounded-lg border border-stone-200 bg-white p-4">
        <div className="flex flex-wrap gap-1.5">
          {periods.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => choosePreset(p.key)}
              className={`rounded-md px-3 py-1.5 text-sm ${preset === p.key ? 'bg-stone-900 text-white' : 'border border-stone-300 bg-white text-stone-700 hover:bg-stone-50'}`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-end gap-2">
          <label className="text-xs text-stone-600">
            From
            <input type="date" value={from} max={to} onChange={(e) => { setFrom(e.target.value); setPreset('custom'); }} className="mt-1 block rounded-md border border-stone-300 px-2 py-1.5 text-sm text-stone-900" />
          </label>
          <label className="text-xs text-stone-600">
            To
            <input type="date" value={to} min={from} onChange={(e) => { setTo(e.target.value); setPreset('custom'); }} className="mt-1 block rounded-md border border-stone-300 px-2 py-1.5 text-sm text-stone-900" />
          </label>
        </div>
      </div>

      {error && <p className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}

      {loading && !data ? (
        <div className="rounded-lg border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">Working out the statement…</div>
      ) : data ? (
        <>
          {/* Headline figures */}
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-stone-200 bg-stone-200 md:grid-cols-4">
            {[
              { label: 'Net sales', value: data.sales.net_sales, sub: `${data.sales.lines.reduce((s, l) => s + (l.count || 0), 0)} sales` },
              { label: 'Gross profit', value: data.gross_profit, sub: data.gross_margin_pct !== null ? `${data.gross_margin_pct}% margin` : '—' },
              { label: 'Operating expenses', value: data.expenses.total, sub: pct(data.expenses.total) + ' of sales' },
              { label: data.net_profit < 0 ? 'Net loss' : 'Net profit', value: data.net_profit, sub: data.net_margin_pct !== null ? `${data.net_margin_pct}% margin` : '—' },
            ].map((s) => (
              <div key={s.label} className="bg-white px-4 py-3">
                <dt className="text-xs text-stone-500">{s.label}</dt>
                <dd className={`mt-1 text-lg font-semibold tabular-nums ${s.value < 0 ? 'text-rose-700' : 'text-stone-900'}`}>{s.value < 0 ? `(${money(-s.value)})` : money(s.value)}</dd>
                <dd className="text-xs text-stone-500">{s.sub}</dd>
              </div>
            ))}
          </dl>

          {data.notes.length > 0 && (
            <div className="no-print space-y-2">
              {data.notes.map((n, i) => (
                <p key={i} className={`rounded-md border px-4 py-2.5 text-sm ${n.tone === 'warning' ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-stone-200 bg-stone-50 text-stone-700'}`}>
                  {n.text}
                </p>
              ))}
            </div>
          )}

          {/* Statement */}
          <div className="print-card rounded-lg border border-stone-200 bg-white px-6 py-5">
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2 border-b border-stone-200 pb-3">
              <div>
                <h2 className="text-base font-semibold text-stone-900">Statement of profit or loss</h2>
                <p className="text-xs text-stone-500">
                  {nice(data.period.from)} – {nice(data.period.to)} · LKR · accrual basis
                </p>
              </div>
              <span className="text-xs text-stone-500">% of net sales</span>
            </div>

            <table className="w-full text-sm">
              <tbody>
                <Heading>Revenue</Heading>
                {data.sales.lines.map((l) => (
                  <Row net={net} key={l.key} label={l.label} amount={l.amount} detail={l.count ? `${l.count} ${l.count === 1 ? 'sale' : 'sales'}` : null} indent />
                ))}
                <Row net={net} label="Less: discounts" amount={data.sales.discounts} indent minus />
                <Row net={net} label="Less: sales returns" amount={data.sales.returns} detail={data.sales.returns_count ? `${data.sales.returns_count} return(s) incl. exchanges` : null} indent minus />
                <Total net={net} label="Net sales" amount={data.sales.net_sales} />

                <Heading>Cost of sales</Heading>
                {data.cost_of_sales.lines.length === 0 ? (
                  <Row net={net} label="No goods sold in this period" amount={0} indent />
                ) : (
                  data.cost_of_sales.lines.map((l) => <Row net={net} key={l.key} label={l.label} amount={l.amount} indent minus />)
                )}
                <Total net={net} label="Gross profit" amount={data.gross_profit} />

                <Heading>Operating expenses</Heading>
                {data.expenses.lines.length === 0 ? (
                  <Row net={net} label="No expenses recorded in this period" amount={0} indent />
                ) : (
                  data.expenses.lines.map((l) => <Row net={net} key={l.key} label={l.label} amount={l.amount} detail={l.detail} review={l.review} indent minus />)
                )}
                <Total net={net} label="Operating profit" amount={data.operating_profit} />

                {(data.other_income ?? 0) > 0 && (
                  <>
                    <Heading>Other income</Heading>
                    <Row net={net} label="Bank interest received" amount={data.other_income ?? 0} indent />
                  </>
                )}

                <Heading>Finance costs</Heading>
                <Row net={net} label="Loan interest and penalties" amount={data.finance_costs} indent minus />
                <Total net={net} label={data.net_profit < 0 ? 'Net loss for the period' : 'Net profit for the period'} amount={data.net_profit} big />
              </tbody>
            </table>
            <p className="mt-4 text-xs text-stone-400">Before income tax. Prepared from the system&apos;s operating records; the system does not yet have a general ledger.</p>
          </div>

          {data.excluded.length > 0 && (
            <div className="rounded-lg border border-stone-200 bg-white px-6 py-4">
              <h3 className="text-sm font-semibold text-stone-900">Paid in this period but not expenses</h3>
              <p className="mt-0.5 text-xs text-stone-500">Shown so you can see they were considered. They change what the business owns or owes, not its profit.</p>
              <table className="mt-2 w-full text-sm">
                <tbody className="divide-y divide-stone-100">
                  {data.excluded.map((x) => (
                    <tr key={x.label}>
                      <td className="py-1.5 pr-4 text-stone-700">{x.label}</td>
                      <td className="py-1.5 text-right tabular-nums text-stone-700">{money(x.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
