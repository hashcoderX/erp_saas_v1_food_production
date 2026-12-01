'use client';

import { useEffect } from 'react';
import { ui } from '../_components/ui';

type Material = {
  id: number;
  inventoryItem?: { code?: string; name?: string; unit?: string; current_stock?: number } | null;
  inventory_item?: { code?: string; name?: string; unit?: string; current_stock?: number } | null;
};

export type ProductDetails = {
  id: number;
  name: string;
  code: string;
  unit: string;
  standard_batch_size: number;
  status: string;
  description?: string | null;
  created_at?: string | null;
  can_delete?: boolean;
  delete_block_reason?: string | null;
  usage?: { recipes: number; plans: number; production_orders: number; produced_quantity: number; last_produced_at: string | null };
};

type Recipe = {
  id: number;
  product_id: number;
  version: string;
  batch_size: number;
  notes?: string | null;
  production_orders_count?: number;
  items: { id: number; material_id: number; quantity: number; unit: string; material?: Material }[];
};

const qty = (v: unknown, d = 3) => Number(v || 0).toLocaleString(undefined, { maximumFractionDigits: d });
const day = (v?: string | null) =>
  v ? new Date(String(v).length <= 10 ? `${v}T00:00:00` : v).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';

export default function ProductDetailsModal({
  product,
  recipes,
  materials,
  onClose,
  onNewRecipe,
  onCalculate,
  onRemove,
  onDeleteRecipe,
}: {
  product: ProductDetails;
  recipes: Recipe[];
  materials: Material[];
  onClose: () => void;
  onNewRecipe: () => void;
  onCalculate: (recipeId: number) => void;
  onRemove?: () => void;
  onDeleteRecipe?: (recipeId: number) => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const usage = product.usage;
  const own = recipes.filter((r) => Number(r.product_id) === Number(product.id));
  const inv = (item: Recipe['items'][number]) => {
    const m = item.material || materials.find((x) => x.id === Number(item.material_id));
    return m?.inventoryItem || m?.inventory_item || null;
  };

  return (
    <div className={ui.overlay} role="dialog" aria-modal="true" aria-labelledby="product-details-title">
      <div className="absolute inset-0" onClick={onClose} />
      <div className={`${ui.modal} relative flex max-h-[92vh] max-w-4xl flex-col overflow-hidden`}>
        {/* Header */}
        <div className={ui.modalHead}>
          <div>
            <p className="text-xs font-medium text-stone-500">Base product</p>
            <h3 id="product-details-title" className="text-lg font-semibold">
              {product.name}
            </h3>
            <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-stone-500">
              <span className="font-mono">{product.code}</span>
              <span className={`rounded px-1.5 py-0.5 font-medium capitalize ${product.status === 'inactive' ? 'bg-stone-100 text-stone-600' : 'bg-emerald-50 text-emerald-700'}`}>
                {product.status || 'active'}
              </span>
              {product.created_at && <span>Added {day(product.created_at)}</span>}
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Close">
            <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
          {/* Figures */}
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-stone-200 bg-stone-200 md:grid-cols-4">
            <div className="bg-white px-4 py-3">
              <dt className="text-xs text-stone-500">Usual batch size</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums">
                {qty(product.standard_batch_size)} <span className="text-sm font-normal text-stone-500">{product.unit}</span>
              </dd>
            </div>
            <div className="bg-white px-4 py-3">
              <dt className="text-xs text-stone-500">Recipes</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums">{usage?.recipes ?? own.length}</dd>
            </div>
            <div className="bg-white px-4 py-3">
              <dt className="text-xs text-stone-500">Production runs</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums">{usage?.production_orders ?? 0}</dd>
              {usage && usage.plans > 0 && <dd className="text-xs text-stone-500">{usage.plans} planned</dd>}
            </div>
            <div className="bg-white px-4 py-3">
              <dt className="text-xs text-stone-500">Made so far</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums">
                {qty(usage?.produced_quantity ?? 0)} <span className="text-sm font-normal text-stone-500">{product.unit}</span>
              </dd>
              {usage?.last_produced_at && <dd className="text-xs text-stone-500">last {day(usage.last_produced_at)}</dd>}
            </div>
          </dl>

          {product.description && (
            <div>
              <p className="text-xs font-medium text-stone-500">Description</p>
              <p className="mt-1 whitespace-pre-line text-sm text-stone-800">{product.description}</p>
            </div>
          )}

          {/* Recipes */}
          <section>
            <div className="mb-2 flex items-center justify-between">
              <h4 className={ui.panelTitle}>Recipes</h4>
              <button type="button" onClick={onNewRecipe} className={ui.small}>
                + New recipe
              </button>
            </div>
            {own.length === 0 ? (
              <div className="rounded-lg border border-dashed border-stone-300 px-4 py-6 text-center text-sm text-stone-500">
                No recipe yet. A recipe lists the ingredients for one batch, so production can work out what it needs.
              </div>
            ) : (
              <div className="space-y-3">
                {own.map((r) => (
                  <div key={r.id} className="overflow-hidden rounded-lg border border-stone-200">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 bg-stone-50 px-4 py-2">
                      <p className="text-sm">
                        <span className="font-medium text-stone-900">Version {r.version}</span>
                        <span className="text-stone-500">
                          {' '}
                          · makes {qty(r.batch_size)} {product.unit} per batch · {r.items.length} ingredient{r.items.length === 1 ? '' : 's'}
                        </span>
                      </p>
                      <div className="flex gap-1.5">
                        <button type="button" onClick={() => onCalculate(r.id)} className={ui.small}>
                          Work out materials
                        </button>
                        {onDeleteRecipe && (
                          <button type="button" onClick={() => onDeleteRecipe(r.id)} className={ui.danger}>
                            Delete
                          </button>
                        )}
                      </div>
                    </div>
                    <table className="min-w-full text-sm">
                      <thead className="text-left text-xs text-stone-500">
                        <tr className="border-b border-stone-100">
                          <th className="px-4 py-1.5 font-medium">Ingredient</th>
                          <th className="px-4 py-1.5 text-right font-medium">Per batch</th>
                          <th className="px-4 py-1.5 text-right font-medium">For one {product.unit || 'unit'}</th>
                          <th className="px-4 py-1.5 text-right font-medium">In stock</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {r.items.map((item) => {
                          const i = inv(item);
                          const unit = item.unit || i?.unit || '';
                          const perUnit = Number(r.batch_size) > 0 ? Number(item.quantity) / Number(r.batch_size) : 0;
                          return (
                            <tr key={item.id}>
                              <td className="px-4 py-1.5">
                                {i?.name || `Material #${item.material_id}`}
                                {i?.code && <span className="ml-2 text-xs text-stone-400">{i.code}</span>}
                              </td>
                              <td className="px-4 py-1.5 text-right tabular-nums">
                                {qty(item.quantity, 4)} {unit}
                              </td>
                              <td className="px-4 py-1.5 text-right tabular-nums text-stone-500">
                                {qty(perUnit, 6)} {unit}
                              </td>
                              <td className="px-4 py-1.5 text-right tabular-nums text-stone-500">{i?.current_stock != null ? `${qty(i.current_stock, 2)} ${i.unit || ''}` : '—'}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    {r.notes && <p className="border-t border-stone-100 px-4 py-2 text-xs text-stone-500">{r.notes}</p>}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 bg-stone-50 px-5 py-3">
          {product.can_delete === false ? (
            <p className="text-xs text-stone-500">Can&apos;t be removed: {product.delete_block_reason || 'it is used by a recipe, plan or production order.'}</p>
          ) : onRemove ? (
            <button type="button" onClick={onRemove} className={ui.danger}>
              Remove product
            </button>
          ) : (
            <span />
          )}
          <button type="button" onClick={onClose} className={ui.primary}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
