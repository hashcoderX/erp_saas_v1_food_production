'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import axios from '@/lib/http';

export type SupplierRecord = {
  id: number;
  name: string;
  contact_person: string;
  email: string;
  phone: string;
  address: string;
  company: string;
  status: 'active' | 'inactive';
  outstanding_balance: number;
  created_at: string;
  updated_at: string;
};

type Summary = {
  orders: number;
  ordered_value: number;
  open_orders: number;
  open_value: number;
  first_order: string | null;
  last_order: string | null;
  grns: number;
  received_value: number;
  paid: number;
  unpaid_on_grns: number;
  last_received: string | null;
  recent_orders: { id: number; order_number: string; order_date: string; expected_delivery_date: string | null; status: string; total_amount: number }[];
  top_items: { name: string; code: string | null; unit: string | null; orders: number; qty: number; value: number }[];
};

const money = (v: unknown) => `LKR ${Number(v || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const date = (v?: string | null) =>
  v ? new Date(String(v).length <= 10 ? `${v}T00:00:00` : v).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const statusTone: Record<string, string> = {
  pending: 'bg-amber-50 text-amber-800',
  approved: 'bg-sky-50 text-sky-800',
  received: 'bg-emerald-50 text-emerald-700',
  completed: 'bg-emerald-50 text-emerald-700',
  cancelled: 'bg-rose-50 text-rose-700',
};

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-stone-500">{label}</dt>
      <dd className="mt-0.5 break-words text-sm text-stone-900">{children || <span className="text-stone-400">Not set</span>}</dd>
    </div>
  );
}

export default function SupplierProfileModal({
  supplier,
  token,
  onClose,
  onEdit,
}: {
  supplier: SupplierRecord;
  token: string;
  onClose: () => void;
  onEdit?: (s: SupplierRecord) => void;
}) {
  const [summary, setSummary] = useState<{ id: number; data: Summary | null; error: string } | null>(null);

  useEffect(() => {
    let active = true;
    axios
      .get(`/api/stock/suppliers/${supplier.id}/summary`, { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => active && setSummary({ id: supplier.id, data: res.data?.data || null, error: '' }))
      .catch(() => active && setSummary({ id: supplier.id, data: null, error: 'Could not load purchase history.' }));
    return () => {
      active = false;
    };
  }, [supplier.id, token]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const loading = !summary || summary.id !== supplier.id;
  const s = loading ? null : summary.data;
  const initials =
    supplier.name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase())
      .join('') || '?';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/50 p-4" role="dialog" aria-modal="true" aria-labelledby="supplier-profile-title">
      <div className="absolute inset-0" onClick={onClose} />
      <div className="relative flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-stone-200 bg-white text-stone-900 shadow-xl">
        {/* Header */}
        <div className="flex items-start gap-4 border-b border-stone-200 px-6 py-5">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-stone-200 bg-stone-100 text-lg font-semibold text-stone-600">
            {initials}
          </div>
          <div className="min-w-0 flex-1">
            <h3 id="supplier-profile-title" className="text-xl font-semibold">
              {supplier.name}
            </h3>
            {supplier.company && supplier.company !== supplier.name && <p className="text-sm text-stone-600">{supplier.company}</p>}
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
              <span className={`rounded px-1.5 py-0.5 font-medium ${supplier.status === 'active' ? 'bg-emerald-50 text-emerald-700' : 'bg-stone-100 text-stone-600'}`}>
                {supplier.status === 'active' ? 'Active' : 'Inactive'}
              </span>
              <span className="text-stone-500">Supplier since {date(supplier.created_at)}</span>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Close">
            <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {/* Figures */}
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-stone-200 bg-stone-200 md:grid-cols-4">
            <div className="bg-white px-4 py-3">
              <dt className="text-xs text-stone-500">Amount owed</dt>
              <dd className={`mt-1 text-lg font-semibold tabular-nums ${Number(supplier.outstanding_balance) > 0 ? 'text-rose-700' : ''}`}>
                {money(supplier.outstanding_balance)}
              </dd>
            </div>
            <div className="bg-white px-4 py-3">
              <dt className="text-xs text-stone-500">Purchase orders</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums">{loading ? '…' : s?.orders ?? 0}</dd>
              {s && s.orders > 0 && <dd className="text-xs text-stone-500">{money(s.ordered_value)}</dd>}
            </div>
            <div className="bg-white px-4 py-3">
              <dt className="text-xs text-stone-500">Goods received</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums">{loading ? '…' : money(s?.received_value)}</dd>
              {s && s.grns > 0 && (
                <dd className="text-xs text-stone-500">
                  {s.grns} GRN{s.grns === 1 ? '' : 's'}, last {date(s.last_received)}
                </dd>
              )}
            </div>
            <div className="bg-white px-4 py-3">
              <dt className="text-xs text-stone-500">Open orders</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums">{loading ? '…' : s?.open_orders ?? 0}</dd>
              {s && s.open_orders > 0 && <dd className="text-xs text-stone-500">{money(s.open_value)} not yet received</dd>}
            </div>
          </dl>

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
            {/* Contact */}
            <section className="rounded-lg border border-stone-200">
              <h4 className="border-b border-stone-200 bg-stone-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-stone-500">Contact</h4>
              <dl className="grid gap-3 px-4 py-4">
                <Field label="Contact person">{supplier.contact_person}</Field>
                <Field label="Phone">
                  {supplier.phone && (
                    <a href={`tel:${supplier.phone}`} className="hover:underline">
                      {supplier.phone}
                    </a>
                  )}
                </Field>
                <Field label="Email">
                  {supplier.email && (
                    <a href={`mailto:${supplier.email}`} className="hover:underline">
                      {supplier.email}
                    </a>
                  )}
                </Field>
                <Field label="Address">{supplier.address}</Field>
              </dl>
            </section>

            {/* Payments */}
            <section className="rounded-lg border border-stone-200">
              <h4 className="border-b border-stone-200 bg-stone-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-stone-500">Payments on goods received</h4>
              {loading ? (
                <div className="m-4 h-20 animate-pulse rounded bg-stone-100" />
              ) : !s ? (
                <p className="px-4 py-6 text-sm text-rose-700">{summary?.error}</p>
              ) : s.received_value === 0 ? (
                <p className="px-4 py-6 text-sm text-stone-500">No goods received from this supplier yet.</p>
              ) : (
                <div className="px-4 py-4">
                  <div className="mb-2 flex h-2 overflow-hidden rounded-full bg-stone-100" aria-hidden="true">
                    <div className="bg-emerald-600" style={{ width: `${Math.min(100, (s.paid / s.received_value) * 100)}%` }} />
                  </div>
                  <dl className="grid grid-cols-3 gap-3 text-sm">
                    <div>
                      <dt className="text-xs text-stone-500">Received</dt>
                      <dd className="font-medium tabular-nums">{money(s.received_value)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-stone-500">Paid</dt>
                      <dd className="font-medium tabular-nums text-emerald-700">{money(s.paid)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-stone-500">Unpaid</dt>
                      <dd className={`font-medium tabular-nums ${s.unpaid_on_grns > 0 ? 'text-rose-700' : ''}`}>{money(s.unpaid_on_grns)}</dd>
                    </div>
                  </dl>
                  <p className="mt-3 text-xs text-stone-500">
                    First order {date(s.first_order)} · last order {date(s.last_order)}
                  </p>
                </div>
              )}
            </section>
          </div>

          {/* Recent orders */}
          <section className="rounded-lg border border-stone-200">
            <div className="flex items-center justify-between border-b border-stone-200 bg-stone-50 px-4 py-2">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-stone-500">Recent purchase orders</h4>
              <Link href="/dashboard/purchasing/purchase-orders" className="text-xs font-medium text-stone-600 hover:text-stone-900">
                All orders →
              </Link>
            </div>
            {loading ? (
              <div className="m-4 h-16 animate-pulse rounded bg-stone-100" />
            ) : !s || s.recent_orders.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-stone-500">No purchase orders yet.</p>
            ) : (
              <table className="min-w-full text-sm">
                <thead className="text-left text-xs text-stone-500">
                  <tr className="border-b border-stone-100">
                    <th className="px-4 py-2 font-medium">Order</th>
                    <th className="px-4 py-2 font-medium">Date</th>
                    <th className="px-4 py-2 font-medium">Expected</th>
                    <th className="px-4 py-2 font-medium">Status</th>
                    <th className="px-4 py-2 text-right font-medium">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {s.recent_orders.map((o) => (
                    <tr key={o.id}>
                      <td className="px-4 py-2 font-medium text-stone-900">{o.order_number}</td>
                      <td className="px-4 py-2 text-stone-600">{date(o.order_date)}</td>
                      <td className="px-4 py-2 text-stone-600">{date(o.expected_delivery_date)}</td>
                      <td className="px-4 py-2">
                        <span className={`rounded px-1.5 py-0.5 text-xs font-medium capitalize ${statusTone[o.status] || 'bg-stone-100 text-stone-700'}`}>{o.status}</span>
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums">{money(o.total_amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          {/* Items bought */}
          {s && s.top_items.length > 0 && (
            <section className="rounded-lg border border-stone-200">
              <h4 className="border-b border-stone-200 bg-stone-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-stone-500">Items bought most</h4>
              <ul className="divide-y divide-stone-100">
                {s.top_items.map((it) => {
                  const max = Math.max(...s.top_items.map((x) => Number(x.value) || 0), 1);
                  return (
                    <li key={`${it.code}-${it.name}`} className="grid grid-cols-[minmax(0,1fr)_140px_120px] items-center gap-3 px-4 py-2 text-sm">
                      <span className="min-w-0 truncate">
                        {it.name}
                        <span className="ml-1 text-xs text-stone-500">
                          {it.code ? `${it.code} · ` : ''}
                          {Number(it.qty).toLocaleString()} {it.unit || ''} in {it.orders} order{it.orders === 1 ? '' : 's'}
                        </span>
                      </span>
                      <span className="h-1.5 overflow-hidden rounded-full bg-stone-100" aria-hidden="true">
                        <span className="block h-full bg-stone-700" style={{ width: `${(Number(it.value) / max) * 100}%` }} />
                      </span>
                      <span className="text-right tabular-nums">{money(it.value)}</span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>

        <div className="flex flex-wrap justify-between gap-2 border-t border-stone-200 bg-stone-50 px-6 py-3">
          <p className="self-center text-xs text-stone-500">Last updated {date(supplier.updated_at)}</p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center justify-center rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
            >
              Close
            </button>
            {onEdit && (
              <button
                type="button"
                onClick={() => onEdit(supplier)}
                className="inline-flex items-center justify-center rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-700"
              >
                Edit supplier
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
