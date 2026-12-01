'use client';

import { useCallback, useEffect, useState } from 'react';
import type { AxiosInstance } from 'axios';

export type GrnPaymentRow = {
  id: number;
  payment_number: string;
  status: 'pending' | 'approved' | 'rejected';
  source: 'on_time' | 'settlement';
  source_label: string;
  payment_type: string;
  payment_type_label: string;
  amount: number;
  payment_date: string | null;
  reference: string | null;
  bank_name: string | null;
  cheque_number: string | null;
  cheque_date: string | null;
  note: string | null;
  paid_from: string;
  credit_ledger: string;
  available_balance: number | null;
  grn: {
    id: number;
    grn_number: string;
    po_number: string | null;
    received_date: string | null;
    net_amount: number;
    paid_amount: number;
    due_amount: number;
    payment_status: string;
    store_status: string | null;
  } | null;
  supplier: { id: number; name: string; outstanding_balance: number } | null;
  requested_by: string | null;
  requested_at: string | null;
  decided_by: string | null;
  decided_at: string | null;
  decision_note: string | null;
};

const money = (v: number | null | undefined) =>
  Number(v || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (v?: string | null) =>
  v ? new Date(v.length <= 10 ? `${v}T00:00:00` : v).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const dayTime = (v?: string | null) =>
  v ? new Date(v).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
const errorText = (error: unknown, fallback: string) => {
  const data = (error as { response?: { data?: { message?: string; errors?: Record<string, string[]> } } })?.response?.data;
  const first = data?.errors ? Object.values(data.errors)[0]?.[0] : undefined;
  return first || data?.message || fallback;
};

const typeTone: Record<string, string> = {
  cash: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  bank_transfer: 'bg-sky-50 text-sky-700 ring-sky-200',
  bank_deposit: 'bg-sky-50 text-sky-700 ring-sky-200',
  card: 'bg-sky-50 text-sky-700 ring-sky-200',
  cheque: 'bg-violet-50 text-violet-700 ring-violet-200',
  party_cheque: 'bg-violet-50 text-violet-700 ring-violet-200',
};

function TypeBadge({ row }: { row: GrnPaymentRow }) {
  return (
    <span className={`inline-flex items-center rounded px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset ${typeTone[row.payment_type] || 'bg-stone-50 text-stone-700 ring-stone-200'}`}>
      {row.payment_type_label}
    </span>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-stone-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-stone-900">{children}</dd>
    </div>
  );
}

export default function PendingGrnPayments({
  api,
  onApproved,
  notify,
}: {
  api: AxiosInstance;
  onApproved: () => void;
  notify: (title: string, message: string, tone: 'success' | 'error' | 'info') => void;
}) {
  const [rows, setRows] = useState<GrnPaymentRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<GrnPaymentRow | null>(null);
  const [mode, setMode] = useState<'view' | 'reject'>('view');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.get('/accounts/grn-payment-approvals', { params: { status: 'pending' } });
      setRows(Array.isArray(res.data?.data) ? res.data.data : []);
    } catch (error) {
      console.error('Failed to load GRN payments waiting for approval:', error);
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) setOpen(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy]);

  const openRow = (row: GrnPaymentRow, startMode: 'view' | 'reject' = 'view') => {
    setOpen(row);
    setMode(startMode);
    setReason('');
  };

  const approve = async () => {
    if (!open) return;
    try {
      setBusy(true);
      const res = await api.post(`/accounts/grn-payment-approvals/${open.id}/approve`);
      setOpen(null);
      notify('Payment approved', res.data?.message || 'The payment was approved.', 'success');
      await load();
      onApproved();
    } catch (error) {
      notify('Could not approve the payment', errorText(error, 'Please try again.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const reject = async () => {
    if (!open || reason.trim().length < 3) return;
    try {
      setBusy(true);
      const res = await api.post(`/accounts/grn-payment-approvals/${open.id}/reject`, { reason: reason.trim() });
      setOpen(null);
      notify('Payment rejected', res.data?.message || 'The payment was rejected.', 'info');
      await load();
    } catch (error) {
      notify('Could not reject the payment', errorText(error, 'Please try again.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const total = rows.reduce((sum, r) => sum + Number(r.amount || 0), 0);
  const short = open ? open.available_balance !== null && open.available_balance + 0.004 < open.amount : false;
  const storeRejected = open?.grn?.store_status === 'rejected';

  return (
    <section className="overflow-hidden rounded-lg border border-stone-200 bg-white">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-stone-100 bg-stone-50 px-5 py-4">
        <div>
          <h2 className="text-base font-semibold text-stone-900">Acceptance Pending Transaction · GRN payments</h2>
          <p className="mt-1 text-xs text-stone-600">
            Supplier payments raised from GRNs. Money leaves the company account only when you approve.
          </p>
        </div>
        {rows.length > 0 && (
          <p className="text-sm text-stone-600">
            {rows.length} waiting · <span className="font-semibold tabular-nums text-stone-900">LKR {money(total)}</span> money out
          </p>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-stone-200">
          <thead className="bg-stone-50/80">
            <tr>
              <th className="px-4 py-3 text-left text-xs font-semibold text-stone-500">Date</th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-stone-500">Transaction type</th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-stone-500">Payment type</th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-stone-500">Supplier · GRN</th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-stone-500">Paid from</th>
              <th className="px-4 py-3 text-right text-xs font-semibold text-stone-500">Amount</th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-stone-500">Requested by</th>
              <th className="px-4 py-3 text-right text-xs font-semibold text-stone-500">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100 bg-white">
            {loading && rows.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-sm text-stone-500">
                  Loading GRN payments…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-sm text-stone-500">
                  No GRN payments waiting for approval.
                </td>
              </tr>
            ) : (
              rows.map((row) => {
                const low = row.available_balance !== null && row.available_balance + 0.004 < row.amount;
                return (
                  <tr
                    key={row.id}
                    onClick={() => openRow(row)}
                    onKeyDown={(e) => e.key === 'Enter' && openRow(row)}
                    tabIndex={0}
                    className="cursor-pointer transition hover:bg-stone-50 focus:bg-stone-50 focus:outline-none"
                  >
                    <td className="whitespace-nowrap px-4 py-3 text-sm text-stone-700">
                      {day(row.payment_date)}
                      <span className="block text-xs text-stone-400">{row.payment_number}</span>
                    </td>
                    <td className="px-4 py-3 text-sm text-stone-700">
                      GRN payment
                      <span className="block text-xs text-stone-500">{row.source_label} · money out</span>
                    </td>
                    <td className="px-4 py-3 text-sm">
                      <TypeBadge row={row} />
                    </td>
                    <td className="px-4 py-3 text-sm text-stone-700">
                      {row.supplier?.name || '—'}
                      <span className="block text-xs text-stone-500">{row.grn?.grn_number || '—'}</span>
                    </td>
                    <td className="px-4 py-3 text-sm text-stone-700">
                      {row.paid_from}
                      {row.available_balance !== null && (
                        <span className={`block text-xs ${low ? 'font-medium text-rose-700' : 'text-stone-500'}`}>
                          {low ? 'Not enough: ' : 'Available '}LKR {money(row.available_balance)}
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right text-sm font-semibold tabular-nums text-rose-700">− {money(row.amount)}</td>
                    <td className="px-4 py-3 text-sm text-stone-700">
                      {row.requested_by || '—'}
                      <span className="block text-xs text-stone-400">{dayTime(row.requested_at)}</span>
                    </td>
                    <td className="px-4 py-3 text-right text-sm" onClick={(e) => e.stopPropagation()}>
                      <div className="inline-flex gap-2">
                        <button
                          type="button"
                          onClick={() => openRow(row)}
                          className="rounded-md bg-stone-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-stone-700"
                        >
                          Review
                        </button>
                        <button
                          type="button"
                          onClick={() => openRow(row, 'reject')}
                          className="rounded-md border border-rose-200 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 transition hover:bg-rose-50"
                        >
                          Reject
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {open && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-stone-950/50 p-4" role="dialog" aria-modal="true" aria-labelledby="grn-payment-title">
          <div className="absolute inset-0" onClick={() => !busy && setOpen(null)} />
          <div className="relative flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg bg-white shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-stone-200 px-5 py-4">
              <div>
                <p className="text-xs font-medium text-stone-500">
                  GRN payment · {open.source_label} · {open.payment_number}
                </p>
                <h3 id="grn-payment-title" className="mt-0.5 text-lg font-semibold text-stone-900">
                  Pay {open.supplier?.name || 'supplier'} LKR {money(open.amount)}
                </h3>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-stone-500">
                  <TypeBadge row={open} />
                  <span>from {open.paid_from}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(null)}
                disabled={busy}
                className="rounded-md p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                aria-label="Close"
              >
                <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18 18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
              {storeRejected && (
                <p className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
                  The store sent {open.grn?.grn_number} back to purchasing. Wait until the GRN is corrected and accepted before paying.
                </p>
              )}
              {!storeRejected && open.grn?.store_status === 'pending' && (
                <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  The store hasn&apos;t accepted these goods yet. You can still approve, but check the goods were received first.
                </p>
              )}

              {/* Effect on the account */}
              <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-lg border border-stone-200 bg-stone-200">
                <div className="bg-white px-4 py-3">
                  <dt className="text-xs text-stone-500">Available now</dt>
                  <dd className="mt-1 text-base font-semibold tabular-nums text-stone-900">
                    {open.available_balance === null ? '—' : money(open.available_balance)}
                  </dd>
                </div>
                <div className="bg-white px-4 py-3">
                  <dt className="text-xs text-stone-500">This payment</dt>
                  <dd className="mt-1 text-base font-semibold tabular-nums text-rose-700">− {money(open.amount)}</dd>
                </div>
                <div className="bg-white px-4 py-3">
                  <dt className="text-xs text-stone-500">After approval</dt>
                  <dd className={`mt-1 text-base font-semibold tabular-nums ${short ? 'text-rose-700' : 'text-stone-900'}`}>
                    {open.available_balance === null ? '—' : money(open.available_balance - open.amount)}
                  </dd>
                </div>
              </dl>
              {short && (
                <p className="-mt-3 text-sm text-rose-700">There isn&apos;t enough in {open.paid_from} to approve this payment.</p>
              )}

              {/* Accounting entry */}
              <div>
                <p className="text-xs font-medium text-stone-500">Accounting entry on approval</p>
                <table className="mt-1.5 w-full overflow-hidden rounded-md border border-stone-200 text-sm">
                  <thead className="bg-stone-50 text-xs text-stone-500">
                    <tr>
                      <th className="px-3 py-1.5 text-left font-medium">Account</th>
                      <th className="px-3 py-1.5 text-right font-medium">Debit</th>
                      <th className="px-3 py-1.5 text-right font-medium">Credit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    <tr>
                      <td className="px-3 py-1.5">
                        Accounts payable · {open.supplier?.name || 'supplier'}
                        <span className="block text-xs text-stone-500">Reduces what the company owes the supplier</span>
                      </td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{money(open.amount)}</td>
                      <td className="px-3 py-1.5 text-right text-stone-400">—</td>
                    </tr>
                    <tr>
                      <td className="px-3 py-1.5">
                        {open.credit_ledger} · {open.paid_from}
                        <span className="block text-xs text-stone-500">Money leaves the company account</span>
                      </td>
                      <td className="px-3 py-1.5 text-right text-stone-400">—</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{money(open.amount)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* GRN and supplier */}
              <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">
                <Detail label="GRN">{open.grn?.grn_number || '—'}</Detail>
                <Detail label="Purchase order">{open.grn?.po_number || '—'}</Detail>
                <Detail label="Received">{day(open.grn?.received_date)}</Detail>
                <Detail label="GRN total">LKR {money(open.grn?.net_amount)}</Detail>
                <Detail label="Already paid">LKR {money(open.grn?.paid_amount)}</Detail>
                <Detail label="Still owed on GRN">LKR {money(open.grn?.due_amount)}</Detail>
                <Detail label="Supplier owed in total">LKR {money(open.supplier?.outstanding_balance)}</Detail>
                <Detail label="Payment date">{day(open.payment_date)}</Detail>
                <Detail label="Reference">{open.reference || '—'}</Detail>
                {(open.cheque_number || open.bank_name) && (
                  <Detail label="Cheque">
                    {[open.bank_name, open.cheque_number && `No. ${open.cheque_number}`, open.cheque_date && day(open.cheque_date)].filter(Boolean).join(' · ')}
                  </Detail>
                )}
                <Detail label="Requested by">
                  {open.requested_by || '—'} <span className="text-xs text-stone-500">{dayTime(open.requested_at)}</span>
                </Detail>
              </dl>
              {open.note && (
                <div>
                  <p className="text-xs text-stone-500">Note</p>
                  <p className="mt-0.5 whitespace-pre-line text-sm text-stone-800">{open.note}</p>
                </div>
              )}

              {mode === 'reject' && (
                <label className="block">
                  <span className="mb-1 block text-sm font-medium text-stone-700">
                    Why is this payment rejected? <span className="text-rose-600">*</span>
                  </span>
                  <textarea
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    rows={2}
                    autoFocus
                    placeholder="e.g. Wrong account, pay by cheque instead"
                    className="w-full rounded-md border border-stone-300 px-3 py-2 text-sm focus:border-stone-500 focus:outline-none focus:ring-1 focus:ring-stone-500"
                  />
                  <span className="mt-1 block text-xs text-stone-500">No money moves. The GRN stays owed so purchasing can raise a new payment.</span>
                </label>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 bg-stone-50 px-5 py-3">
              {mode === 'view' ? (
                <button
                  type="button"
                  onClick={() => setMode('reject')}
                  disabled={busy}
                  className="rounded-md border border-rose-200 bg-white px-4 py-2 text-sm font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                >
                  Reject
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setMode('view')}
                  disabled={busy}
                  className="rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-60"
                >
                  Back
                </button>
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setOpen(null)}
                  disabled={busy}
                  className="rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-60"
                >
                  Close
                </button>
                {mode === 'view' ? (
                  <button
                    type="button"
                    onClick={approve}
                    disabled={busy || short || storeRejected}
                    className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {busy ? 'Approving…' : `Approve & pay LKR ${money(open.amount)}`}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={reject}
                    disabled={busy || reason.trim().length < 3}
                    className="rounded-md bg-rose-600 px-4 py-2 text-sm font-medium text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {busy ? 'Rejecting…' : 'Reject payment'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
