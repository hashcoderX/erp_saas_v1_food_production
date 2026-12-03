'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { Fragment, useState } from 'react';
import PeriodBar from '../../_components/PeriodBar';
import { downloadCsv, money, usePeriodReport } from '../../_lib/usePeriodReport';

type Variant = { name: string; code: string; quantity: number; revenue: number; cost: number; unit_cost: number; avg_price: number | null; margin_pct: number | null; cost_source: string };
type Row = {
  key: string;
  name: string;
  code: string;
  kind: string;
  quantity: number;
  revenue: number;
  returns: number;
  net_revenue: number;
  cost: number;
  gross_profit: number;
  margin_pct: number | null;
  free_issue_cost: number;
  cost_basis: string;
  cost_incomplete: boolean;
  share_pct: number | null;
  variants: Variant[];
};
type Report = { products: Row[]; totals: { net_revenue: number; cost: number; gross_profit: number; margin_pct: number | null; free_issue_cost: number }; notes: string[] };

const qty = (v: number) => Number(v || 0).toLocaleString(undefined, { maximumFractionDigits: 2 });
const sourceLabel: Record<string, string> = { production: 'production cost', purchases: 'GRN average', 'item price': 'item price', missing: 'cost missing' };
const marginTone = (m: number | null) => (m === null ? 'text-stone-400' : m < 0 ? 'text-rose-700' : m < 15 ? 'text-amber-700' : 'text-emerald-700');

export default function ProductMarginPage() {
  const r = usePeriodReport<Report>('/accounts/reports/product-margin');
  const [open, setOpen] = useState<string | null>(null);

  if (!r.token) return <PageSkeleton />;
  const data = r.data;
  const maxProfit = Math.max(1, ...(data?.products || []).map((p) => Math.abs(p.gross_profit)));

  const exportCsv = () => {
    if (!data) return;
    downloadCsv(`gross-margin-by-product-${r.from}-to-${r.to}.csv`, [
      ['Product', 'Code', 'Type', 'Quantity', 'Sales', 'Returns', 'Net sales', 'Cost of sales', 'Gross profit', 'Margin %', 'Share of sales %', 'Free issues at cost', 'Cost based on'],
      ...data.products.map((p) => [p.name, p.code, p.kind, p.quantity, p.revenue, p.returns, p.net_revenue, p.cost, p.gross_profit, p.margin_pct ?? '', p.share_pct ?? '', p.free_issue_cost, p.cost_basis]),
    ]);
  };

  return (
    <div className="space-y-5">
      <style>{`@media print { .no-print { display: none !important; } body { background: #fff; } }`}</style>
      <PeriodBar
        title="Gross margin by product"
        subtitle="Which products make money. Sales after discounts and returns, less what the goods cost to make or buy."
        presets={r.presets}
        preset={r.preset}
        from={r.from}
        to={r.to}
        onPreset={r.choose}
        onFrom={r.setFrom}
        onTo={r.setTo}
        actions={
          <>
            <button type="button" onClick={exportCsv} disabled={!data} className="rounded-md border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50">
              Export CSV
            </button>
            <button type="button" onClick={() => window.print()} disabled={!data} className="rounded-md border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50">
              Print
            </button>
          </>
        }
      />

      {r.error && <p className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{r.error}</p>}

      {r.loading && !data ? (
        <div className="rounded-lg border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">Working out margins…</div>
      ) : data ? (
        <>
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-stone-200 bg-stone-200 md:grid-cols-4">
            <div className="bg-white px-4 py-3">
              <dt className="text-xs text-stone-500">Net sales</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums">{money(data.totals.net_revenue)}</dd>
            </div>
            <div className="bg-white px-4 py-3">
              <dt className="text-xs text-stone-500">Cost of sales</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums">{money(data.totals.cost)}</dd>
            </div>
            <div className="bg-white px-4 py-3">
              <dt className="text-xs text-stone-500">Gross profit</dt>
              <dd className={`mt-1 text-lg font-semibold tabular-nums ${data.totals.gross_profit < 0 ? 'text-rose-700' : ''}`}>{money(data.totals.gross_profit)}</dd>
              <dd className={`text-xs ${marginTone(data.totals.margin_pct)}`}>{data.totals.margin_pct !== null ? `${data.totals.margin_pct}% margin` : '—'}</dd>
            </div>
            <div className="bg-white px-4 py-3">
              <dt className="text-xs text-stone-500">Free issues and samples</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums">{money(data.totals.free_issue_cost)}</dd>
              <dd className="text-xs text-stone-500">at cost, not in gross profit</dd>
            </div>
          </dl>

          <div className="no-print space-y-2">
            {data.notes.map((n, i) => (
              <p key={i} className={`rounded-md border px-4 py-2.5 text-sm ${n.includes('no cost') ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-stone-200 bg-stone-50 text-stone-700'}`}>
                {n}
              </p>
            ))}
          </div>

          <div className="overflow-hidden rounded-lg border border-stone-200 bg-white">
            <div className="flex items-center justify-between border-b border-stone-200 px-4 py-3">
              <h2 className="text-sm font-semibold text-stone-900">Products, most profitable first</h2>
              <span className="no-print text-xs text-stone-500">Click a product to see each pack size</span>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="border-b border-stone-200 bg-stone-50 text-xs text-stone-500">
                  <tr>
                    <th className="px-4 py-2 text-left font-medium">Product</th>
                    <th className="px-3 py-2 text-right font-medium">Sold</th>
                    <th className="px-3 py-2 text-right font-medium">Net sales</th>
                    <th className="px-3 py-2 text-right font-medium">Cost of sales</th>
                    <th className="px-3 py-2 text-right font-medium">Gross profit</th>
                    <th className="px-3 py-2 text-right font-medium">Margin</th>
                    <th className="w-40 px-4 py-2 text-left font-medium">Share of profit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {data.products.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-stone-500">
                        No sales in this period.
                      </td>
                    </tr>
                  ) : (
                    data.products.map((p) => (
                      <Fragment key={p.key}>
                        <tr onClick={() => setOpen(open === p.key ? null : p.key)} className="cursor-pointer hover:bg-stone-50">
                          <td className="px-4 py-2">
                            <span className="font-medium text-stone-900">{p.name}</span>
                            <span className="block text-xs text-stone-500">
                              {[p.code, p.kind].filter(Boolean).join(' · ')}
                              {p.cost_incomplete && <span className="ml-1 rounded bg-amber-50 px-1 text-amber-800">cost missing</span>}
                              {p.returns > 0 && <span className="ml-1">· returns {money(p.returns)}</span>}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">{qty(p.quantity)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{money(p.net_revenue)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{money(p.cost)}</td>
                          <td className={`px-3 py-2 text-right font-semibold tabular-nums ${p.gross_profit < 0 ? 'text-rose-700' : 'text-stone-900'}`}>{money(p.gross_profit)}</td>
                          <td className={`px-3 py-2 text-right font-medium tabular-nums ${marginTone(p.margin_pct)}`}>{p.margin_pct !== null ? `${p.margin_pct}%` : '—'}</td>
                          <td className="px-4 py-2">
                            <span className="block h-2 overflow-hidden rounded-full bg-stone-100" aria-hidden="true">
                              <span className={`block h-full ${p.gross_profit < 0 ? 'bg-rose-500' : 'bg-emerald-600'}`} style={{ width: `${(Math.abs(p.gross_profit) / maxProfit) * 100}%` }} />
                            </span>
                          </td>
                        </tr>
                        {open === p.key && (
                          <tr className="bg-stone-50">
                            <td colSpan={7} className="px-4 py-3">
                              <table className="w-full text-xs">
                                <thead className="text-stone-500">
                                  <tr>
                                    <th className="py-1 text-left font-medium">Pack / item</th>
                                    <th className="py-1 text-right font-medium">Sold</th>
                                    <th className="py-1 text-right font-medium">Average price</th>
                                    <th className="py-1 text-right font-medium">Cost each</th>
                                    <th className="py-1 pl-3 text-left font-medium">Cost from</th>
                                    <th className="py-1 text-right font-medium">Sales</th>
                                    <th className="py-1 text-right font-medium">Margin</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-stone-200">
                                  {p.variants.map((v) => (
                                    <tr key={v.code + v.name}>
                                      <td className="py-1.5">
                                        {v.name} <span className="text-stone-400">{v.code}</span>
                                      </td>
                                      <td className="py-1.5 text-right tabular-nums">{qty(v.quantity)}</td>
                                      <td className="py-1.5 text-right tabular-nums">{v.avg_price !== null ? money(v.avg_price) : '—'}</td>
                                      <td className="py-1.5 text-right tabular-nums">{money(v.unit_cost)}</td>
                                      <td className={`py-1.5 pl-3 ${v.cost_source === 'missing' ? 'font-medium text-amber-800' : 'text-stone-500'}`}>{sourceLabel[v.cost_source] || v.cost_source}</td>
                                      <td className="py-1.5 text-right tabular-nums">{money(v.revenue)}</td>
                                      <td className={`py-1.5 text-right font-medium tabular-nums ${marginTone(v.margin_pct)}`}>{v.margin_pct !== null ? `${v.margin_pct}%` : '—'}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                              {p.free_issue_cost > 0 && <p className="mt-2 text-xs text-stone-500">Also given free or as samples: {money(p.free_issue_cost)} at cost.</p>}
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    ))
                  )}
                </tbody>
                {data.products.length > 0 && (
                  <tfoot className="border-t border-stone-300 bg-stone-50 font-semibold">
                    <tr>
                      <td className="px-4 py-2">Total</td>
                      <td />
                      <td className="px-3 py-2 text-right tabular-nums">{money(data.totals.net_revenue)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{money(data.totals.cost)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{money(data.totals.gross_profit)}</td>
                      <td className={`px-3 py-2 text-right tabular-nums ${marginTone(data.totals.margin_pct)}`}>{data.totals.margin_pct !== null ? `${data.totals.margin_pct}%` : '—'}</td>
                      <td />
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
