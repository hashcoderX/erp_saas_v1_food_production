'use client';

import { useEffect, useMemo, useState } from 'react';
import PageSkeleton from '@/app/components/PageSkeleton';
import { api, errorMessage, isClosed, money, ui, useAuthGuard, type Asset } from '../_lib/assets';
import { EmptyRow, Notice, PageHeader } from '../_components/ui';

/** How each category is valued, shown so users pick the right category when registering. */
const CATEGORY_GUIDE: Record<string, { group: string; note: string }> = {
  Land: { group: 'Property', note: 'Not depreciated. Revalue with a valuer’s report when needed.' },
  Buildings: { group: 'Property', note: 'Long useful life, usually 20–50 years, straight line.' },
  'Plant & Machinery': { group: 'Production', note: 'Mixers, cookers, packing lines. Typically 8–15 years.' },
  'Motor Vehicles': { group: 'Distribution', note: 'Delivery vans and lorries. Often declining balance.' },
  'Furniture & Fixtures': { group: 'Office & outlets', note: 'Racks, counters, furniture. Typically 5–10 years.' },
  'IT & Electronic Equipment': { group: 'Office & outlets', note: 'Computers, POS terminals, printers. Typically 3–5 years.' },
  'Tools & Equipment': { group: 'Production', note: 'Moulds, trays, small tools and utensils.' },
  'Intangible Assets': { group: 'Intangible', note: 'Only recognised intangibles, such as purchased software licences or trademarks.' },
  Other: { group: 'Other', note: 'Anything that does not fit above.' },
};

export default function AssetCategoriesPage() {
  const ready = useAuthGuard();
  const [assets, setAssets] = useState<Asset[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!ready) return;
    Promise.all([api.get('/api/assets'), api.get('/api/assets/meta')])
      .then(([list, meta]) => {
        setAssets(list.data || []);
        setCategories(meta.data?.categories || []);
      })
      .catch((err) => setError(errorMessage(err, 'Could not load categories.')))
      .finally(() => setLoading(false));
  }, [ready]);

  const rows = useMemo(() => {
    const open = assets.filter((a) => !isClosed(a));
    const names = Array.from(new Set([...categories, ...open.map((a) => a.category)]));
    return names.map((name) => {
      const list = open.filter((a) => a.category === name);
      return {
        name,
        count: list.length,
        cost: list.reduce((s, a) => s + Number(a.purchase_cost), 0),
        depreciation: list.reduce((s, a) => s + Number(a.accumulated_depreciation), 0),
        impairment: list.reduce((s, a) => s + Number(a.accumulated_impairment || 0), 0),
        book: list.reduce((s, a) => s + Number(a.book_value), 0),
        legacy: !categories.includes(name),
      };
    });
  }, [assets, categories]);

  const total = rows.reduce(
    (t, r) => ({ count: t.count + r.count, cost: t.cost + r.cost, depreciation: t.depreciation + r.depreciation, impairment: t.impairment + r.impairment, book: t.book + r.book }),
    { count: 0, cost: 0, depreciation: 0, impairment: 0, book: 0 }
  );

  if (!ready || loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <PageSkeleton />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Asset categories" description="Fixed asset categories used for valuation, with what each one holds today. Disposed assets are excluded." />
      <Notice message={error} onClose={() => setError('')} />

      <section className={ui.card}>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-stone-200">
            <thead className="bg-stone-50">
              <tr>
                <th className={ui.th}>Category</th>
                <th className={`${ui.th} text-right`}>Assets</th>
                <th className={`${ui.th} text-right`}>Cost</th>
                <th className={`${ui.th} text-right`}>Acc. depreciation</th>
                <th className={`${ui.th} text-right`}>Impairment</th>
                <th className={`${ui.th} text-right`}>Net book value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {rows.map((r) => (
                <tr key={r.name} className="align-top">
                  <td className={ui.td}>
                    <span className="font-medium text-stone-900">{r.name}</span>
                    {r.legacy ? (
                      <span className="block text-xs text-amber-700">Older category name — still valued, but choose a current category when editing these assets.</span>
                    ) : (
                      <span className="block text-xs text-stone-500">
                        {CATEGORY_GUIDE[r.name]?.group} · {CATEGORY_GUIDE[r.name]?.note}
                      </span>
                    )}
                  </td>
                  <td className={`${ui.td} text-right tabular-nums`}>{r.count}</td>
                  <td className={`${ui.td} text-right tabular-nums`}>{r.count ? money(r.cost) : '—'}</td>
                  <td className={`${ui.td} text-right tabular-nums`}>{r.count ? money(r.depreciation) : '—'}</td>
                  <td className={`${ui.td} text-right tabular-nums`}>{r.count ? money(r.impairment) : '—'}</td>
                  <td className={`${ui.td} text-right font-medium tabular-nums text-stone-900`}>{r.count ? money(r.book) : '—'}</td>
                </tr>
              ))}
              {rows.length === 0 && <EmptyRow colSpan={6}>No categories defined.</EmptyRow>}
            </tbody>
            <tfoot className="border-t border-stone-200 bg-stone-50">
              <tr>
                <td className={`${ui.td} font-semibold text-stone-900`}>Total</td>
                <td className={`${ui.td} text-right font-semibold tabular-nums`}>{total.count}</td>
                <td className={`${ui.td} text-right font-semibold tabular-nums`}>{money(total.cost)}</td>
                <td className={`${ui.td} text-right font-semibold tabular-nums`}>{money(total.depreciation)}</td>
                <td className={`${ui.td} text-right font-semibold tabular-nums`}>{money(total.impairment)}</td>
                <td className={`${ui.td} text-right font-semibold tabular-nums text-stone-900`}>{money(total.book)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
      <p className="text-xs text-stone-500">Net book value = cost (or revalued amount) − accumulated depreciation − accumulated impairment.</p>
    </div>
  );
}
