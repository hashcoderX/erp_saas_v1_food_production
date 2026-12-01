'use client';

import { useEffect, useState, type ReactNode } from 'react';
import axios from '@/lib/http';

export type PoPaperSize = 'a4' | 'a5' | 'letter' | 'dotmatrix';
export const PO_PAPER_SIZES: { value: PoPaperSize; label: string }[] = [
  { value: 'a4', label: 'A4' },
  { value: 'a5', label: 'A5 (half sheet)' },
  { value: 'letter', label: 'Letter' },
  { value: 'dotmatrix', label: 'Dot matrix (9.5 × 11 in)' },
];
export const PO_PAPER_KEY = 'po-paper-size';

export const readPoPaperSize = (): PoPaperSize => {
  try {
    const saved = localStorage.getItem(PO_PAPER_KEY);
    if (saved && PO_PAPER_SIZES.some((p) => p.value === saved)) return saved as PoPaperSize;
  } catch {
    /* storage unavailable */
  }
  return 'a4';
};

export type PurchaseOrderView = {
  id: number;
  order_number: string;
  supplier?: {
    name?: string;
    email?: string | null;
    phone?: string | null;
    address?: string | null;
    contact_person?: string | null;
  } | null;
  order_date: string;
  created_at?: string;
  expected_delivery_date?: string | null;
  status: string;
  total_amount: number | string;
  notes?: string | null;
  items?: {
    id?: number;
    inventory_item?: { name?: string; code?: string; unit?: string } | null;
    quantity: number | string;
    unit_price: number | string;
    total_price: number | string;
    received_quantity?: number | string | null;
  }[];
};

const statusTone: Record<string, string> = {
  pending: 'bg-amber-50 text-amber-800',
  approved: 'bg-sky-50 text-sky-800',
  received: 'bg-emerald-50 text-emerald-700',
  cancelled: 'bg-rose-50 text-rose-700',
};
const statusLabel: Record<string, string> = {
  pending: 'Waiting for approval',
  approved: 'Approved, not yet received',
  received: 'Received',
  cancelled: 'Cancelled',
};

const fmt = (n: unknown) => Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qty = (n: unknown) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 3 });
const day = (v?: string | null) =>
  v ? new Date(String(v).slice(0, 10) + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';

/**
 * Read-only view of a purchase order: supplier, dates, delivery progress, lines and notes, with printing.
 * Pages add their own actions (remove, edit, create GRN) through `leftActions` and `primaryAction`.
 */
export default function PurchaseOrderViewModal({
  order: o,
  token,
  onClose,
  leftActions,
  primaryAction,
  paperSize,
  onPaperSizeChange,
  onPrintError,
}: {
  order: PurchaseOrderView;
  token: string;
  onClose: () => void;
  leftActions?: ReactNode;
  primaryAction?: ReactNode;
  paperSize?: PoPaperSize;
  onPaperSizeChange?: (size: PoPaperSize) => void;
  onPrintError?: (message: string) => void;
}) {
  const [ownPaper, setOwnPaper] = useState<PoPaperSize>(() => paperSize ?? readPoPaperSize());
  const [printing, setPrinting] = useState(false);
  const paper = paperSize ?? ownPaper;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const choosePaper = (size: PoPaperSize) => {
    setOwnPaper(size);
    try {
      localStorage.setItem(PO_PAPER_KEY, size);
    } catch {
      /* storage unavailable */
    }
    onPaperSizeChange?.(size);
  };

  const print = async () => {
    // Open the tab during the click so pop-up blockers allow it, then load the PDF into it.
    const tab = window.open('', '_blank');
    try {
      setPrinting(true);
      const response = await axios.get(`/api/purchasing/purchase-orders/${o.id}/print`, {
        headers: { Authorization: `Bearer ${token}` },
        params: { size: paper },
        responseType: 'blob',
        timeout: 60000,
      });
      const url = window.URL.createObjectURL(new Blob([response.data], { type: 'application/pdf' }));
      if (tab) {
        tab.location.href = url;
      } else {
        const link = document.createElement('a');
        link.href = url;
        link.download = `${o.order_number}_${paper}.pdf`;
        document.body.appendChild(link);
        link.click();
        link.remove();
      }
      setTimeout(() => window.URL.revokeObjectURL(url), 60000);
    } catch (error) {
      tab?.close();
      console.error('Error printing purchase order:', error);
      onPrintError?.('The purchase order could not be prepared for printing. Please try again.');
    } finally {
      setPrinting(false);
    }
  };

  const lines = o.items || [];
  const total = Number(o.total_amount || 0);
  const linesWithoutPrice = lines.filter((it) => Number(it.unit_price || 0) <= 0).length;
  const ordered = lines.reduce((s, it) => s + Number(it.quantity || 0), 0);
  const received = lines.reduce((s, it) => s + Math.min(Number(it.received_quantity || 0), Number(it.quantity || 0)), 0);
  const receivedPct = ordered > 0 ? Math.round((received / ordered) * 100) : 0;

  // How the expected date compares with today, for orders not yet received.
  let deliveryNote = '';
  if (o.expected_delivery_date && o.status !== 'received' && o.status !== 'cancelled') {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const due = new Date(String(o.expected_delivery_date).slice(0, 10) + 'T00:00:00');
    const diff = Math.round((due.getTime() - today.getTime()) / 86400000);
    deliveryNote = diff < 0 ? `${-diff} day${diff === -1 ? '' : 's'} late` : diff === 0 ? 'Due today' : `In ${diff} day${diff === 1 ? '' : 's'}`;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/50 p-4" role="dialog" aria-modal="true" aria-labelledby="po-view-title">
      <div className="absolute inset-0" onClick={onClose} />
      <div className="relative flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-stone-200 bg-white text-stone-900 shadow-xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-stone-200 px-6 py-4">
          <div>
            <p className="text-xs font-medium text-stone-500">Purchase order</p>
            <h3 id="po-view-title" className="text-xl font-semibold tabular-nums">
              {o.order_number}
            </h3>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
              <span className={`inline-flex rounded px-1.5 py-0.5 font-medium ${statusTone[o.status] || 'bg-stone-100 text-stone-700'}`}>
                {statusLabel[o.status] || o.status}
              </span>
              {o.created_at && <span className="text-stone-500">Created {day(o.created_at)}</span>}
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Close">
            <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {/* Supplier and dates */}
          <div className="grid gap-px overflow-hidden rounded-lg border border-stone-200 bg-stone-200 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <div className="bg-white px-5 py-4">
              <p className="text-xs font-medium text-stone-500">Supplier</p>
              <p className="mt-1 text-base font-semibold">{o.supplier?.name || '—'}</p>
              <dl className="mt-2 grid gap-x-6 gap-y-1 text-sm text-stone-700 sm:grid-cols-2">
                {o.supplier?.contact_person && (
                  <div>
                    <dt className="sr-only">Contact person</dt>
                    <dd>{o.supplier.contact_person}</dd>
                  </div>
                )}
                {o.supplier?.phone && (
                  <div>
                    <dt className="sr-only">Phone</dt>
                    <dd>
                      <a href={`tel:${o.supplier.phone}`} className="hover:underline">
                        {o.supplier.phone}
                      </a>
                    </dd>
                  </div>
                )}
                {o.supplier?.email && (
                  <div className="sm:col-span-2">
                    <dt className="sr-only">Email</dt>
                    <dd>
                      <a href={`mailto:${o.supplier.email}`} className="hover:underline">
                        {o.supplier.email}
                      </a>
                    </dd>
                  </div>
                )}
                {o.supplier?.address && (
                  <div className="text-stone-500 sm:col-span-2">
                    <dt className="sr-only">Address</dt>
                    <dd>{o.supplier.address}</dd>
                  </div>
                )}
              </dl>
            </div>
            <dl className="grid grid-cols-2 gap-4 bg-white px-5 py-4 text-sm">
              <div>
                <dt className="text-xs text-stone-500">Ordered on</dt>
                <dd className="mt-0.5 font-medium">{day(o.order_date)}</dd>
              </div>
              <div>
                <dt className="text-xs text-stone-500">Expected delivery</dt>
                <dd className="mt-0.5 font-medium">{o.expected_delivery_date ? day(o.expected_delivery_date) : 'Not set'}</dd>
                {deliveryNote && <dd className={`text-xs ${deliveryNote.endsWith('late') ? 'text-rose-700' : 'text-stone-500'}`}>{deliveryNote}</dd>}
              </div>
              <div className="col-span-2">
                <dt className="text-xs text-stone-500">Received so far</dt>
                <dd className="mt-1 flex items-center gap-2">
                  <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-stone-100" aria-hidden="true">
                    <span className="block h-full bg-emerald-600" style={{ width: `${receivedPct}%` }} />
                  </span>
                  <span className="text-xs tabular-nums text-stone-600">
                    {qty(received)} of {qty(ordered)} · {receivedPct}%
                  </span>
                </dd>
              </div>
            </dl>
          </div>

          {linesWithoutPrice > 0 && (
            <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
              {linesWithoutPrice === lines.length ? 'No prices were entered on this order' : `${linesWithoutPrice} of ${lines.length} items have no price`}, so the total is{' '}
              {total > 0 ? 'incomplete' : 'zero'}. Prices can be added when the goods are received (GRN).
            </div>
          )}

          {/* Items */}
          <div className="overflow-x-auto rounded-lg border border-stone-200">
            <table className="min-w-full text-sm">
              <thead className="border-b border-stone-200 bg-stone-50 text-left text-xs font-medium text-stone-500">
                <tr>
                  <th className="w-10 px-4 py-2.5">#</th>
                  <th className="px-4 py-2.5">Item</th>
                  <th className="px-4 py-2.5 text-right">Ordered</th>
                  <th className="px-4 py-2.5 text-right">Received</th>
                  <th className="px-4 py-2.5 text-right">Still to come</th>
                  <th className="px-4 py-2.5 text-right">Unit price (LKR)</th>
                  <th className="px-4 py-2.5 text-right">Amount (LKR)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {lines.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-stone-500">
                      No items on this order.
                    </td>
                  </tr>
                ) : (
                  lines.map((it, i) => {
                    const inv = it.inventory_item;
                    const got = Number(it.received_quantity || 0);
                    const want = Number(it.quantity || 0);
                    const left = Math.max(want - got, 0);
                    return (
                      <tr key={it.id ?? i}>
                        <td className="px-4 py-2.5 text-stone-400">{i + 1}</td>
                        <td className="px-4 py-2.5">
                          <span className="font-medium text-stone-900">{inv?.name || 'Removed item'}</span>
                          {inv?.code && <span className="ml-2 text-xs text-stone-500">{inv.code}</span>}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums">
                          {qty(want)} <span className="text-xs text-stone-500">{inv?.unit || ''}</span>
                        </td>
                        <td className={`px-4 py-2.5 text-right tabular-nums ${got >= want && want > 0 ? 'text-emerald-700' : got > 0 ? 'text-amber-700' : 'text-stone-400'}`}>
                          {got > 0 ? qty(got) : '—'}
                        </td>
                        <td className={`px-4 py-2.5 text-right tabular-nums ${left > 0 ? 'text-stone-900' : 'text-stone-400'}`}>{left > 0 ? qty(left) : '—'}</td>
                        <td className={`px-4 py-2.5 text-right tabular-nums ${Number(it.unit_price || 0) <= 0 ? 'text-stone-400' : ''}`}>{fmt(it.unit_price)}</td>
                        <td className="px-4 py-2.5 text-right font-medium tabular-nums">{fmt(it.total_price)}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              <tfoot className="border-t border-stone-200 bg-stone-50">
                <tr>
                  <td colSpan={6} className="px-4 py-3 text-right text-sm font-medium text-stone-600">
                    Total · {lines.length} item{lines.length === 1 ? '' : 's'}
                  </td>
                  <td className="px-4 py-3 text-right text-base font-semibold tabular-nums">LKR {fmt(total)}</td>
                </tr>
              </tfoot>
            </table>
          </div>

          {/* Notes */}
          <div>
            <p className="text-xs font-medium text-stone-500">Notes</p>
            <p className={`mt-1 whitespace-pre-line text-sm ${o.notes ? 'text-stone-800' : 'text-stone-400'}`}>{o.notes || 'No notes on this order.'}</p>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 bg-stone-50 px-6 py-3">
          <div className="flex flex-wrap gap-2">{leftActions}</div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center justify-center rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
            >
              Close
            </button>
            <div className="flex items-center overflow-hidden rounded-md border border-stone-300 bg-white">
              <select
                aria-label="Paper size"
                value={paper}
                onChange={(e) => choosePaper(e.target.value as PoPaperSize)}
                className="border-r border-stone-300 bg-white px-2 py-2 text-sm text-stone-700 outline-none"
              >
                {PO_PAPER_SIZES.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
              <button type="button" onClick={print} disabled={printing} className="px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-60">
                {printing ? 'Preparing…' : 'Print order'}
              </button>
            </div>
            {primaryAction}
          </div>
        </div>
      </div>
    </div>
  );
}
