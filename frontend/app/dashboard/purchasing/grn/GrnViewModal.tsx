'use client';

import { useEffect } from 'react';

type ViewItem = {
  id: number;
  received_quantity: number;
  accepted_quantity: number;
  rejected_quantity: number;
  purchase_price: number;
  sell_price: number;
  expiry_date: string | null;
  remarks: string;
  quality_status: string;
  purchase_order_item: { quantity: number; inventory_item?: { name?: string; code?: string; unit?: string } | null } | null;
};

type PaymentLine = { payment_type: string; amount: number; reference?: string | null };

export type GrnView = {
  id: number;
  grn_number: string;
  received_date: string;
  notes: string | null;
  status: string;
  purchase_order: {
    order_number: string;
    order_date?: string;
    supplier?: { name?: string; contact_person?: string; phone?: string; email?: string; outstanding_balance?: number } | null;
  };
  grn_items: ViewItem[];
  total_amount?: number;
  discount_amount?: number;
  net_amount?: number;
  paid_amount?: number;
  payment_status?: string;
  payment_timing?: string;
  payment_type?: string | null;
  payment_breakdown?: PaymentLine[] | null;
  payment_reference?: string | null;
  paid_at?: string | null;
  payment_note?: string | null;
  payments?: {
    id: number;
    payment_number: string;
    source: string;
    payment_type: string;
    amount: number | string;
    status: string;
    payment_date?: string | null;
    decision_note?: string | null;
    requester?: { name?: string } | null;
    decider?: { name?: string } | null;
  }[];
  pending_payment_amount?: number | string | null;
  store_status?: string;
  store_note?: string | null;
  store_action_at?: string | null;
  created_at: string;
  updated_at: string;
};

const money = (v: unknown) => Number(v || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qty = (v: unknown) => Number(v || 0).toLocaleString(undefined, { maximumFractionDigits: 3 });
const day = (v?: string | null) =>
  v ? new Date(String(v).length <= 10 ? `${v}T00:00:00` : v).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const payType: Record<string, string> = {
  cash: 'Cash',
  bank_transfer: 'Bank transfer',
  bank_deposit: 'Bank deposit',
  cheque: 'Company cheque',
  party_cheque: 'Customer cheque',
  card: 'Card',
};
const payState: Record<string, { label: string; cls: string }> = {
  pending: { label: 'Awaiting approval', cls: 'bg-amber-50 text-amber-800' },
  approved: { label: 'Paid', cls: 'bg-emerald-50 text-emerald-700' },
  rejected: { label: 'Rejected', cls: 'bg-rose-50 text-rose-700' },
};
const quality: Record<string, { label: string; cls: string }> = {
  accepted: { label: 'Passed', cls: 'text-emerald-700' },
  partial: { label: 'Partly passed', cls: 'text-amber-700' },
  rejected: { label: 'Failed', cls: 'text-rose-700' },
  pending: { label: 'Not checked', cls: 'text-stone-500' },
};

export default function GrnViewModal({
  grn,
  onClose,
  onEdit,
  onDelete,
}: {
  grn: GrnView;
  onClose: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const items = grn.grn_items || [];
  const sum = (k: 'received_quantity' | 'accepted_quantity' | 'rejected_quantity') => items.reduce((s, it) => s + Number(it[k] || 0), 0);
  const ordered = items.reduce((s, it) => s + Number(it.purchase_order_item?.quantity || 0), 0);
  const goodsValue = Number(grn.total_amount ?? items.reduce((s, it) => s + Number(it.accepted_quantity || 0) * Number(it.purchase_price || 0), 0));
  const discount = Number(grn.discount_amount || 0);
  const net = Number(grn.net_amount ?? goodsValue - discount);
  const paid = Math.min(Number(grn.paid_amount || 0), net);
  const due = Math.max(net - paid, 0);
  const status = grn.payment_status || (due <= 0 && net > 0 ? 'paid' : paid > 0 ? 'partial' : 'unpaid');
  const statusTone = status === 'paid' ? 'bg-emerald-50 text-emerald-700' : status === 'partial' ? 'bg-amber-50 text-amber-800' : 'bg-rose-50 text-rose-700';
  const lines = Array.isArray(grn.payment_breakdown) ? grn.payment_breakdown.filter((l) => Number(l.amount || 0) > 0) : [];
  const payments = Array.isArray(grn.payments) ? grn.payments : [];
  const waiting = payments.filter((p) => p.status === 'pending').reduce((s, p) => s + Number(p.amount || 0), 0);
  const supplier = grn.purchase_order?.supplier;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/50 p-4" role="dialog" aria-modal="true" aria-labelledby="grn-view-title">
      <div className="absolute inset-0" onClick={onClose} />
      <div className="relative flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-stone-200 bg-white text-stone-900 shadow-xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-stone-200 px-6 py-4">
          <div>
            <p className="text-xs font-medium text-stone-500">Goods received note</p>
            <h3 id="grn-view-title" className="text-xl font-semibold tabular-nums">
              {grn.grn_number}
            </h3>
            <p className="mt-0.5 text-sm text-stone-600">
              Received {day(grn.received_date)} from <span className="font-medium text-stone-900">{supplier?.name || 'supplier'}</span> against{' '}
              <span className="font-medium text-stone-900">{grn.purchase_order?.order_number}</span>
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Close">
            <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {/* Store */}
          {grn.store_status === 'accepted' ? (
            <p className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
              In stock: the store accepted this delivery{grn.store_action_at ? ` on ${day(grn.store_action_at)}` : ''}.{grn.store_note ? ` Note: ${grn.store_note}` : ''}
            </p>
          ) : grn.store_status === 'rejected' ? (
            <p className="rounded-md border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800">
              Sent back by the store{grn.store_note ? `: ${grn.store_note}` : '.'} Correct the GRN with Edit GRN and it goes back to the store.
            </p>
          ) : (
            <p className="rounded-md border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
              Waiting for the store keeper to check the goods. Stock is added when they accept it in Stock › Goods in.
            </p>
          )}

          {/* Figures */}
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-stone-200 bg-stone-200 md:grid-cols-4">
            <div className="bg-white px-4 py-3">
              <dt className="text-xs text-stone-500">Accepted from supplier</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums">{qty(sum('accepted_quantity'))}</dd>
              <dd className="text-xs text-stone-500">
                of {qty(ordered)} ordered{sum('rejected_quantity') > 0 ? ` · ${qty(sum('rejected_quantity'))} rejected` : ''}
              </dd>
            </div>
            <div className="bg-white px-4 py-3">
              <dt className="text-xs text-stone-500">Amount payable</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums">LKR {money(net)}</dd>
              {discount > 0 && <dd className="text-xs text-stone-500">after LKR {money(discount)} discount</dd>}
            </div>
            <div className="bg-white px-4 py-3">
              <dt className="text-xs text-stone-500">Paid</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums text-emerald-700">LKR {money(paid)}</dd>
              {grn.paid_at && <dd className="text-xs text-stone-500">on {day(grn.paid_at)}</dd>}
            </div>
            <div className="bg-white px-4 py-3">
              <dt className="text-xs text-stone-500">Still owed</dt>
              <dd className={`mt-1 text-lg font-semibold tabular-nums ${due > 0 ? 'text-rose-700' : ''}`}>LKR {money(due)}</dd>
              <dd className="mt-0.5">
                <span className={`rounded px-1.5 py-0.5 text-xs font-medium capitalize ${statusTone}`}>{status}</span>
              </dd>
            </div>
          </dl>

          {/* Items */}
          <div className="overflow-x-auto rounded-lg border border-stone-200">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="border-b border-stone-200 bg-stone-50 text-left text-xs font-medium text-stone-500">
                <tr>
                  <th className="px-4 py-2.5">Item</th>
                  <th className="px-3 py-2.5 text-right">Ordered</th>
                  <th className="px-3 py-2.5 text-right">Received</th>
                  <th className="px-3 py-2.5 text-right">Rejected</th>
                  <th className="px-3 py-2.5 text-right">Accepted</th>
                  <th className="px-3 py-2.5 text-right">Cost each</th>
                  <th className="px-3 py-2.5">Expiry</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-stone-500">
                      No items on this GRN.
                    </td>
                  </tr>
                ) : (
                  items.map((it) => {
                    const inv = it.purchase_order_item?.inventory_item;
                    const q = quality[it.quality_status] || quality.pending;
                    const price = Number(it.purchase_price || 0);
                    return (
                      <tr key={it.id} className="align-top">
                        <td className="px-4 py-2.5">
                          <p className="font-medium text-stone-900">{inv?.name || 'Removed item'}</p>
                          <p className="text-xs">
                            <span className={q.cls}>{q.label}</span>
                            {Number(it.sell_price || 0) > 0 && <span className="text-stone-500"> · sells at {money(it.sell_price)}</span>}
                          </p>
                          {it.remarks && <p className="text-xs text-stone-500">{it.remarks}</p>}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-stone-500">{qty(it.purchase_order_item?.quantity)}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{qty(it.received_quantity)}</td>
                        <td className={`px-3 py-2.5 text-right tabular-nums ${Number(it.rejected_quantity || 0) > 0 ? 'text-rose-700' : 'text-stone-400'}`}>
                          {Number(it.rejected_quantity || 0) > 0 ? qty(it.rejected_quantity) : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-medium tabular-nums text-emerald-700">{qty(it.accepted_quantity)}</td>
                        <td className={`px-3 py-2.5 text-right tabular-nums ${price > 0 ? '' : 'text-stone-400'}`}>{price > 0 ? money(price) : '—'}</td>
                        <td className="px-3 py-2.5 whitespace-nowrap text-stone-600">{day(it.expiry_date)}</td>
                        <td className="px-4 py-2.5 text-right font-medium tabular-nums">{money(Number(it.accepted_quantity || 0) * price)}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              <tfoot className="border-t border-stone-200 bg-stone-50 text-sm">
                <tr>
                  <td colSpan={7} className="px-4 py-2 text-right text-stone-600">
                    Value of accepted goods
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">{money(goodsValue)}</td>
                </tr>
                {discount > 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-1 text-right text-stone-600">
                      Discount
                    </td>
                    <td className="px-4 py-1 text-right tabular-nums">− {money(discount)}</td>
                  </tr>
                )}
                <tr>
                  <td colSpan={7} className="px-4 py-2.5 text-right font-medium">
                    Amount payable
                  </td>
                  <td className="px-4 py-2.5 text-right text-base font-semibold tabular-nums">LKR {money(net)}</td>
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="grid gap-5 md:grid-cols-2">
            {/* Payment */}
            <section className="rounded-lg border border-stone-200">
              <h4 className="border-b border-stone-200 bg-stone-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-stone-500">Payment</h4>
              <div className="space-y-2 px-4 py-3 text-sm">
                <p>
                  {grn.payment_timing === 'on_time' ? (
                    <>
                      <span className="font-medium">Paid on delivery</span>
                      {lines.length === 0 && grn.payment_type ? ` by ${payType[grn.payment_type] || grn.payment_type}` : ''}
                      {grn.payment_reference ? <span className="text-stone-500"> · ref {grn.payment_reference}</span> : ''}
                    </>
                  ) : (
                    <>
                      <span className="font-medium">Pay later</span>
                      <span className="text-stone-500"> · paid from Accounts › GRN payments</span>
                    </>
                  )}
                </p>
                <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-md border border-stone-200 bg-stone-200 text-xs">
                  <div className="bg-white px-3 py-2">
                    <dt className="text-stone-500">Paid</dt>
                    <dd className="mt-0.5 text-sm font-semibold tabular-nums text-emerald-700">{money(paid)}</dd>
                  </div>
                  <div className="bg-white px-3 py-2">
                    <dt className="text-stone-500">Awaiting approval</dt>
                    <dd className="mt-0.5 text-sm font-semibold tabular-nums text-amber-700">{money(waiting)}</dd>
                  </div>
                  <div className="bg-white px-3 py-2">
                    <dt className="text-stone-500">Still owed</dt>
                    <dd className="mt-0.5 text-sm font-semibold tabular-nums text-rose-700">{money(due)}</dd>
                  </div>
                </dl>
                {payments.length > 0 ? (
                  <ul className="divide-y divide-stone-100 rounded-md border border-stone-200">
                    {payments.map((p) => {
                      const st = payState[p.status] || { label: p.status, cls: 'bg-stone-100 text-stone-700' };
                      return (
                        <li key={p.id} className="px-3 py-1.5">
                          <div className="flex items-center justify-between gap-3">
                            <span>
                              {payType[p.payment_type] || p.payment_type}
                              <span className="text-xs text-stone-500"> · {p.payment_number}</span>
                            </span>
                            <span className="tabular-nums">LKR {money(p.amount)}</span>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-stone-500">
                            <span className={`rounded px-1.5 py-0.5 font-medium ${st.cls}`}>{st.label}</span>
                            {p.requester?.name && <span>raised by {p.requester.name}</span>}
                            {p.decider?.name && <span>· {p.status === 'approved' ? 'approved' : 'rejected'} by {p.decider.name}</span>}
                            {p.status === 'rejected' && p.decision_note && <span>· {p.decision_note}</span>}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
                {payments.length === 0 && lines.length > 0 && (
                  <ul className="divide-y divide-stone-100 rounded-md border border-stone-200">
                    {lines.map((l, i) => (
                      <li key={i} className="flex justify-between gap-3 px-3 py-1.5">
                        <span>
                          {payType[l.payment_type] || l.payment_type}
                          {l.reference && <span className="text-xs text-stone-500"> · {l.reference}</span>}
                        </span>
                        <span className="tabular-nums">LKR {money(l.amount)}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {waiting > 0 && (
                  <p className="text-xs text-amber-800">Money leaves the company account when Accounts › Main accounts approves the payment.</p>
                )}
                {payments.length === 0 && grn.payment_note && <p className="text-xs text-stone-500">{grn.payment_note}</p>}
              </div>
            </section>

            {/* Notes and record */}
            <section className="rounded-lg border border-stone-200">
              <h4 className="border-b border-stone-200 bg-stone-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-stone-500">Notes</h4>
              <div className="space-y-2 px-4 py-3 text-sm">
                <p className={grn.notes ? 'whitespace-pre-line text-stone-800' : 'text-stone-400'}>{grn.notes || 'No notes.'}</p>
                <p className="text-xs text-stone-500">
                  Supplier: {supplier?.name || '—'}
                  {supplier?.phone ? ` · ${supplier.phone}` : ''}
                  {grn.purchase_order?.order_date ? ` · ordered ${day(grn.purchase_order.order_date)}` : ''}
                </p>
                <p className="text-xs text-stone-500">
                  Recorded {day(grn.created_at)}
                  {grn.updated_at && grn.updated_at !== grn.created_at ? `, last changed ${day(grn.updated_at)}` : ''}
                </p>
              </div>
            </section>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 bg-stone-50 px-6 py-3">
          {onDelete ? (
            <button
              type="button"
              onClick={onDelete}
              className="inline-flex items-center justify-center rounded-md border border-rose-200 bg-white px-3 py-2 text-sm font-medium text-rose-700 hover:bg-rose-50"
            >
              Delete GRN
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center justify-center rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
            >
              Close
            </button>
            {onEdit && (
              <button type="button" onClick={onEdit} className="inline-flex items-center justify-center rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-700">
                Edit GRN
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
