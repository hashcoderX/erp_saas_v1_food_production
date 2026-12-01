'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import axios from '@/lib/http';
import { Badge, readable, statusTone, ui } from '../_components/ui';

type Product = { id: number; name: string; code: string; unit: string };
type Bom = { id: number; product_id: number; version: string; batch_size: number };

export type PlanForDetails = {
  id: number;
  product_id: number;
  bom_id?: number | null;
  plan_date: string;
  shift?: string | null;
  target_quantity: number;
  batch_count: number;
  priority: 'low' | 'medium' | 'high';
  status: string;
  order_number?: string | null;
  notes?: string | null;
  product?: Product;
  bom?: Bom | null;
};

type Requirement = { material_id: number; material_name: string; material_code: string; unit: string; required_quantity: number; available_stock: number; shortage: number };

const qty = (v: unknown, d = 3) => Number(v || 0).toLocaleString(undefined, { maximumFractionDigits: d });
const longDay = (v: string) =>
  new Date(String(v).slice(0, 10) + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

const SHIFT_TIMES: Record<string, string> = { Morning: '6 AM – 2 PM', Evening: '2 PM – 10 PM', Night: '10 PM – 6 AM' };

const STEPS = ['scheduled', 'order_created', 'in_progress', 'completed'];
const STEP_LABEL: Record<string, string> = { scheduled: 'Planned', order_created: 'Order created', in_progress: 'In production', completed: 'Completed' };

export default function PlanDetailsModal({
  plan,
  boms,
  token,
  creating,
  onClose,
  onCreateOrder,
  onDelete,
}: {
  plan: PlanForDetails;
  boms: Bom[];
  token: string;
  creating: boolean;
  onClose: () => void;
  onCreateOrder: () => void;
  onDelete?: () => void;
}) {
  // The plan's own recipe, or the newest recipe for the product when none was chosen.
  const recipe =
    plan.bom ||
    boms.find((b) => Number(b.id) === Number(plan.bom_id)) ||
    [...boms].filter((b) => Number(b.product_id) === Number(plan.product_id)).sort((a, b) => b.id - a.id)[0] ||
    null;
  const [check, setCheck] = useState<{ key: string; rows: Requirement[] | null; error: string } | null>(null);
  const key = `${recipe?.id}|${plan.target_quantity}`;

  useEffect(() => {
    if (!recipe) return;
    let active = true;
    axios
      .post(
        '/api/production/boms/calculate-materials',
        { bom_id: recipe.id, production_quantity: Number(plan.target_quantity || 0) },
        { headers: { Authorization: `Bearer ${token}` } }
      )
      .then((res) => active && setCheck({ key, rows: res.data?.data?.requirements || [], error: '' }))
      .catch((err) => active && setCheck({ key, rows: null, error: err?.response?.data?.message || 'Could not check materials.' }));
    return () => {
      active = false;
    };
  }, [recipe, plan.target_quantity, token, key]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const loading = recipe && (!check || check.key !== key);
  const rows = check?.key === key ? check.rows : null;
  const short = (rows || []).filter((r) => Number(r.shortage) > 0);
  const stepIndex = STEPS.indexOf(plan.status);
  const unit = plan.product?.unit || '';
  const perBatch = Number(plan.batch_count) > 0 ? Number(plan.target_quantity) / Number(plan.batch_count) : 0;
  const cancelled = plan.status === 'cancelled';

  return (
    <div className={ui.overlay} role="dialog" aria-modal="true" aria-labelledby="plan-details-title">
      <div className="absolute inset-0" onClick={onClose} />
      <div className={`${ui.modal} relative flex max-h-[92vh] max-w-3xl flex-col overflow-hidden`}>
        {/* Header */}
        <div className={ui.modalHead}>
          <div>
            <p className="text-xs font-medium text-stone-500">Production plan</p>
            <h3 id="plan-details-title" className="text-lg font-semibold">
              {plan.product?.name || 'Product'}
            </h3>
            <p className="mt-0.5 text-sm text-stone-600">
              {longDay(plan.plan_date)}
              {plan.shift ? ` · ${plan.shift} shift${SHIFT_TIMES[plan.shift] ? ` (${SHIFT_TIMES[plan.shift]})` : ''}` : ''}
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Close">
            <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
          {/* Progress */}
          {cancelled ? (
            <div className="rounded-md border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800">This plan was cancelled.</div>
          ) : (
            <ol className="grid grid-cols-4 gap-2" aria-label="Progress">
              {STEPS.map((s, i) => {
                const done = stepIndex >= i;
                return (
                  <li key={s} className="text-xs">
                    <span className={`block h-1.5 rounded-full ${done ? 'bg-stone-900' : 'bg-stone-200'}`} />
                    <span className={`mt-1.5 block ${done ? 'font-medium text-stone-900' : 'text-stone-400'}`}>{STEP_LABEL[s]}</span>
                  </li>
                );
              })}
            </ol>
          )}

          {/* Figures */}
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-stone-200 bg-stone-200 md:grid-cols-4">
            <div className="bg-white px-4 py-3">
              <dt className="text-xs text-stone-500">Target</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums">
                {qty(plan.target_quantity)} <span className="text-sm font-normal text-stone-500">{unit}</span>
              </dd>
            </div>
            <div className="bg-white px-4 py-3">
              <dt className="text-xs text-stone-500">Batches</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums">{qty(plan.batch_count, 2)}</dd>
              {perBatch > 0 && (
                <dd className="text-xs text-stone-500">
                  about {qty(perBatch)} {unit} each
                </dd>
              )}
            </div>
            <div className="bg-white px-4 py-3">
              <dt className="text-xs text-stone-500">Priority</dt>
              <dd className="mt-1.5">
                <Badge tone={plan.priority === 'high' ? 'red' : plan.priority === 'medium' ? 'amber' : 'neutral'}>{plan.priority}</Badge>
              </dd>
            </div>
            <div className="bg-white px-4 py-3">
              <dt className="text-xs text-stone-500">Status</dt>
              <dd className="mt-1.5">
                <Badge tone={statusTone(plan.status)}>{readable(plan.status)}</Badge>
              </dd>
              {plan.order_number && <dd className="mt-1 text-xs text-stone-600">Order {plan.order_number}</dd>}
            </div>
          </dl>

          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-stone-500">Product</dt>
              <dd className="text-stone-900">
                {plan.product?.name || '—'} <span className="text-xs text-stone-500">{plan.product?.code}</span>
              </dd>
            </div>
            <div>
              <dt className="text-xs text-stone-500">Recipe</dt>
              <dd className="text-stone-900">
                {recipe ? (
                  <>
                    Version {recipe.version} <span className="text-xs text-stone-500">· {qty(recipe.batch_size)} {unit} per batch</span>
                    {!plan.bom_id && !plan.bom && <span className="block text-xs text-stone-500">Not chosen on the plan, so the newest recipe is shown.</span>}
                  </>
                ) : (
                  <span className="text-amber-700">No recipe for this product yet</span>
                )}
              </dd>
            </div>
            {plan.notes && (
              <div className="sm:col-span-2">
                <dt className="text-xs text-stone-500">Notes</dt>
                <dd className="whitespace-pre-line text-stone-800">{plan.notes}</dd>
              </div>
            )}
          </dl>

          {/* Materials */}
          <section className="overflow-hidden rounded-lg border border-stone-200">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 bg-stone-50 px-4 py-2">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-stone-500">Materials for the target</h4>
              {rows && (
                <span className={`text-xs font-medium ${short.length ? 'text-rose-700' : 'text-emerald-700'}`}>
                  {short.length ? `${short.length} material${short.length === 1 ? ' is' : 's are'} short` : 'Enough in stock today'}
                </span>
              )}
            </div>
            {!recipe ? (
              <p className="px-4 py-5 text-sm text-stone-500">Add a recipe for this product in Recipes (BOM) to see the materials it needs.</p>
            ) : loading ? (
              <div className="m-4 h-16 animate-pulse rounded bg-stone-100" />
            ) : !rows ? (
              <p className="px-4 py-5 text-sm text-rose-700">{check?.error}</p>
            ) : rows.length === 0 ? (
              <p className="px-4 py-5 text-sm text-stone-500">The recipe has no ingredients.</p>
            ) : (
              <table className="min-w-full text-sm">
                <thead className="text-left text-xs text-stone-500">
                  <tr className="border-b border-stone-100">
                    <th className="px-4 py-1.5 font-medium">Material</th>
                    <th className="px-4 py-1.5 text-right font-medium">Needed</th>
                    <th className="px-4 py-1.5 text-right font-medium">In stock</th>
                    <th className="px-4 py-1.5 text-right font-medium">Short by</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {rows.map((r) => {
                    const isShort = Number(r.shortage) > 0;
                    return (
                      <tr key={r.material_id} className={isShort ? 'bg-rose-50/50' : ''}>
                        <td className="px-4 py-1.5">
                          {r.material_name || `Material #${r.material_id}`} <span className="text-xs text-stone-400">{r.material_code}</span>
                        </td>
                        <td className="px-4 py-1.5 text-right tabular-nums">
                          {qty(r.required_quantity, 4)} {r.unit}
                        </td>
                        <td className="px-4 py-1.5 text-right tabular-nums text-stone-600">
                          {qty(r.available_stock, 2)} {r.unit}
                        </td>
                        <td className={`px-4 py-1.5 text-right tabular-nums ${isShort ? 'font-medium text-rose-700' : 'text-stone-300'}`}>
                          {isShort ? `${qty(r.shortage, 4)} ${r.unit}` : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 bg-stone-50 px-5 py-3">
          {plan.order_number ? (
            <Link href="/dashboard/production/execution" className="text-sm font-medium text-stone-700 hover:text-stone-900">
              Open the production floor →
            </Link>
          ) : (
            <p className="text-xs text-stone-500">{short.length ? 'Some materials are short; buy them before starting.' : 'Create the order when the plan is ready to start.'}</p>
          )}
          <div className="flex gap-2">
            {onDelete && (
              <button type="button" onClick={onDelete} className="inline-flex items-center justify-center rounded-md border border-rose-200 bg-white px-3 py-2 text-sm font-medium text-rose-700 hover:bg-rose-50">
                Delete plan
              </button>
            )}
            <button type="button" onClick={onClose} className={ui.secondary}>
              Close
            </button>
            {!plan.order_number && !cancelled && plan.status !== 'completed' && (
              <button type="button" onClick={onCreateOrder} disabled={creating} className={ui.primary}>
                {creating ? 'Creating…' : 'Create order'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
