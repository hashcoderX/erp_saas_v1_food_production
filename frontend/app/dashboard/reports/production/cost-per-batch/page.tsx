'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { Fragment, useState } from 'react';
import PeriodBar from '../../_components/PeriodBar';
import { downloadCsv, money, nice, usePeriodReport } from '../../_lib/usePeriodReport';

type Material = { name: string; code: string; unit: string; quantity: number; unit_cost: number; cost_source: string; cost: number };
type Batch = {
  id: number;
  batch_no: string;
  status: string;
  date: string;
  product: string;
  product_code: string;
  unit: string | null;
  materials: Material[];
  material_cost: number;
  planned_quantity: number;
  produced_quantity: number;
  wastage_quantity: number;
  approved_quantity: number;
  rejected_quantity: number;
  good_quantity: number;
  yield_pct: number | null;
  cost_per_unit: number | null;
  standard_cost_per_unit: number | null;
  variance_pct: number | null;
  materials_without_cost: number;
};
type ProductRow = {
  product: string;
  code: string;
  unit: string | null;
  batches: number;
  material_cost: number;
  good_quantity: number;
  planned_quantity: number;
  cost_per_unit: number | null;
  standard_cost_per_unit: number | null;
  variance_pct: number | null;
  yield_pct: number | null;
};
type Report = { batches: Batch[]; products: ProductRow[]; totals: { batches: number; material_cost: number; good_quantity: number }; notes: string[] };

const qty = (v: number) => Number(v || 0).toLocaleString(undefined, { maximumFractionDigits: 2 });
/** Over the recipe cost is bad (red); under is good (green). Within ±2% is neutral. */
const varianceTone = (v: number | null) => (v === null ? 'text-stone-400' : v > 2 ? 'text-rose-700' : v < -2 ? 'text-emerald-700' : 'text-stone-700');
const sourceLabel: Record<string, string> = { purchases: 'GRN average', 'item price': 'item price', missing: 'no cost' };

export default function CostPerBatchPage() {
  const r = usePeriodReport<Report>('/accounts/reports/production-cost');
  const [open, setOpen] = useState<number | null>(null);

  if (!r.token) return <PageSkeleton />;
  const data = r.data;

  const exportCsv = () => {
    if (!data) return;
    downloadCsv(`production-cost-${r.from}-to-${r.to}.csv`, [
      ['Batch', 'Date', 'Product', 'Planned', 'Produced', 'QC approved', 'Wastage', 'Yield %', 'Material cost', 'Cost per unit', 'Recipe cost per unit', 'Variance %'],
      ...data.batches.map((b) => [b.batch_no, b.date, b.product, b.planned_quantity, b.produced_quantity, b.approved_quantity, b.wastage_quantity, b.yield_pct ?? '', b.material_cost, b.cost_per_unit ?? '', b.standard_cost_per_unit ?? '', b.variance_pct ?? '']),
    ]);
  };

  return (
    <div className="space-y-5">
      <style>{`@media print { .no-print { display: none !important; } body { background: #fff; } }`}</style>
      <PeriodBar
        title="Production cost per batch"
        subtitle="What each batch cost in materials, how much good output it gave, and how that compares with the recipe."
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
        <div className="rounded-lg border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">Working out costs…</div>
      ) : data ? (
        <>
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-stone-200 bg-stone-200 md:grid-cols-3">
            <div className="bg-white px-4 py-3">
              <dt className="text-xs text-stone-500">Batches</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums">{data.totals.batches}</dd>
            </div>
            <div className="bg-white px-4 py-3">
              <dt className="text-xs text-stone-500">Material cost</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums">{money(data.totals.material_cost)}</dd>
            </div>
            <div className="bg-white px-4 py-3">
              <dt className="text-xs text-stone-500">Good output</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums">{qty(data.totals.good_quantity)}</dd>
              <dd className="text-xs text-stone-500">QC approved (or produced, before QC)</dd>
            </div>
          </dl>

          <div className="no-print space-y-2">
            {data.notes.map((n, i) => (
              <p key={i} className={`rounded-md border px-4 py-2.5 text-sm ${n.includes('no purchase price') ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-stone-200 bg-stone-50 text-stone-700'}`}>
                {n}
              </p>
            ))}
          </div>

          {/* By product */}
          {data.products.length > 0 && (
            <div className="overflow-hidden rounded-lg border border-stone-200 bg-white">
              <h2 className="border-b border-stone-200 px-4 py-3 text-sm font-semibold text-stone-900">By product</h2>
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead className="border-b border-stone-200 bg-stone-50 text-xs text-stone-500">
                    <tr>
                      <th className="px-4 py-2 text-left font-medium">Product</th>
                      <th className="px-3 py-2 text-right font-medium">Batches</th>
                      <th className="px-3 py-2 text-right font-medium">Good output</th>
                      <th className="px-3 py-2 text-right font-medium">Yield</th>
                      <th className="px-3 py-2 text-right font-medium">Material cost</th>
                      <th className="px-3 py-2 text-right font-medium">Cost per unit</th>
                      <th className="px-3 py-2 text-right font-medium">Recipe cost per unit</th>
                      <th className="px-4 py-2 text-right font-medium">Variance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {data.products.map((p) => (
                      <tr key={p.code + p.product}>
                        <td className="px-4 py-2">
                          <span className="font-medium text-stone-900">{p.product}</span>
                          <span className="ml-2 text-xs text-stone-400">{p.code}</span>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{p.batches}</td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {qty(p.good_quantity)} <span className="text-xs text-stone-500">{p.unit}</span>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{p.yield_pct !== null ? `${p.yield_pct}%` : '—'}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{money(p.material_cost)}</td>
                        <td className="px-3 py-2 text-right font-semibold tabular-nums">{p.cost_per_unit !== null ? money(p.cost_per_unit) : '—'}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-stone-600">{p.standard_cost_per_unit !== null ? money(p.standard_cost_per_unit) : '—'}</td>
                        <td className={`px-4 py-2 text-right font-medium tabular-nums ${varianceTone(p.variance_pct)}`}>{p.variance_pct !== null ? `${p.variance_pct > 0 ? '+' : ''}${p.variance_pct}%` : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Batches */}
          <div className="overflow-hidden rounded-lg border border-stone-200 bg-white">
            <div className="flex items-center justify-between border-b border-stone-200 px-4 py-3">
              <h2 className="text-sm font-semibold text-stone-900">Batches</h2>
              <span className="no-print text-xs text-stone-500">Click a batch to see its materials</span>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="border-b border-stone-200 bg-stone-50 text-xs text-stone-500">
                  <tr>
                    <th className="px-4 py-2 text-left font-medium">Batch</th>
                    <th className="px-3 py-2 text-left font-medium">Product</th>
                    <th className="px-3 py-2 text-right font-medium">Planned</th>
                    <th className="px-3 py-2 text-right font-medium">Good</th>
                    <th className="px-3 py-2 text-right font-medium">Wastage / rejects</th>
                    <th className="px-3 py-2 text-right font-medium">Yield</th>
                    <th className="px-3 py-2 text-right font-medium">Material cost</th>
                    <th className="px-3 py-2 text-right font-medium">Cost per unit</th>
                    <th className="px-4 py-2 text-right font-medium">vs recipe</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {data.batches.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="px-4 py-10 text-center text-stone-500">
                        No production batches in this period.
                      </td>
                    </tr>
                  ) : (
                    data.batches.map((b) => (
                      <Fragment key={b.id}>
                        <tr onClick={() => setOpen(open === b.id ? null : b.id)} className="cursor-pointer hover:bg-stone-50">
                          <td className="px-4 py-2">
                            <span className="font-medium text-stone-900">{b.batch_no}</span>
                            <span className="block text-xs text-stone-500">
                              {nice(b.date)} · {b.status}
                              {b.materials_without_cost > 0 && <span className="ml-1 rounded bg-amber-50 px-1 text-amber-800">cost missing</span>}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-stone-700">{b.product}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{qty(b.planned_quantity)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{qty(b.good_quantity)}</td>
                          <td className="px-3 py-2 text-right tabular-nums text-stone-600">
                            {qty(b.wastage_quantity)} / {qty(b.rejected_quantity)}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">{b.yield_pct !== null ? `${b.yield_pct}%` : '—'}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{money(b.material_cost)}</td>
                          <td className="px-3 py-2 text-right font-semibold tabular-nums">{b.cost_per_unit !== null ? money(b.cost_per_unit) : '—'}</td>
                          <td className={`px-4 py-2 text-right font-medium tabular-nums ${varianceTone(b.variance_pct)}`}>{b.variance_pct !== null ? `${b.variance_pct > 0 ? '+' : ''}${b.variance_pct}%` : '—'}</td>
                        </tr>
                        {open === b.id && (
                          <tr className="bg-stone-50">
                            <td colSpan={9} className="px-4 py-3">
                              <table className="w-full text-xs">
                                <thead className="text-stone-500">
                                  <tr>
                                    <th className="py-1 text-left font-medium">Material</th>
                                    <th className="py-1 text-right font-medium">Used</th>
                                    <th className="py-1 text-right font-medium">Unit cost</th>
                                    <th className="py-1 text-left font-medium pl-3">Cost from</th>
                                    <th className="py-1 text-right font-medium">Cost</th>
                                    <th className="py-1 text-right font-medium">Share</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-stone-200">
                                  {b.materials.map((m) => (
                                    <tr key={m.code + m.name}>
                                      <td className="py-1.5">
                                        {m.name} <span className="text-stone-400">{m.code}</span>
                                      </td>
                                      <td className="py-1.5 text-right tabular-nums">
                                        {qty(m.quantity)} {m.unit}
                                      </td>
                                      <td className="py-1.5 text-right tabular-nums">{money(m.unit_cost)}</td>
                                      <td className={`py-1.5 pl-3 ${m.cost_source === 'missing' ? 'font-medium text-amber-800' : 'text-stone-500'}`}>{sourceLabel[m.cost_source] || m.cost_source}</td>
                                      <td className="py-1.5 text-right font-medium tabular-nums">{money(m.cost)}</td>
                                      <td className="py-1.5 text-right tabular-nums text-stone-500">{b.material_cost > 0 ? `${((m.cost / b.material_cost) * 100).toFixed(1)}%` : '—'}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
