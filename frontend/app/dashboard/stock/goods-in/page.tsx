'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import axios from '@/lib/http';

type Item = {
  id: number;
  name: string;
  code: string | null;
  unit: string | null;
  current_stock: number;
  received_quantity: number;
  rejected_quantity: number;
  accepted_quantity: number;
  expiry_date: string | null;
  quality_status: string;
  remarks: string | null;
};

type Receipt = {
  id: number;
  grn_number: string;
  received_date: string;
  notes: string | null;
  store_status: 'pending' | 'accepted' | 'rejected';
  store_note: string | null;
  store_action_at: string | null;
  store_action_by: string | null;
  created_at: string;
  purchase_order: { order_number: string | null; supplier: string | null };
  items: Item[];
};

type Tab = 'pending' | 'accepted' | 'rejected';
const TABS: { key: Tab; label: string }[] = [
  { key: 'pending', label: 'Waiting' },
  { key: 'accepted', label: 'In stock' },
  { key: 'rejected', label: 'Sent back' },
];

const qty = (v: unknown) => Number(v || 0).toLocaleString(undefined, { maximumFractionDigits: 3 });
const day = (v?: string | null) =>
  v ? new Date(String(v).length <= 10 ? `${v}T00:00:00` : v).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const when = (v?: string | null) =>
  v ? new Date(v).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
const quality: Record<string, { label: string; cls: string }> = {
  accepted: { label: 'Passed QC', cls: 'text-emerald-700' },
  partial: { label: 'Partly passed', cls: 'text-amber-700' },
  rejected: { label: 'Failed QC', cls: 'text-rose-700' },
  pending: { label: 'Not checked', cls: 'text-stone-500' },
};

export default function GoodsInPage() {
  const router = useRouter();
  const [token, setToken] = useState('');
  const [tab, setTab] = useState<Tab>('pending');
  const [rows, setRows] = useState<Receipt[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [action, setAction] = useState<{ kind: 'accept' | 'reject'; grn: Receipt } | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async (t: string, status: Tab) => {
    setLoading(true);
    try {
      const res = await axios.get('/api/stock/goods-in', { headers: { Authorization: `Bearer ${t}` }, params: { status } });
      setRows(res.data?.data || []);
      setCounts(res.data?.counts || {});
    } catch (err) {
      setRows([]);
      setResult({ ok: false, text: (err as { response?: { data?: { message?: string } } })?.response?.data?.message || 'Could not load goods in.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const stored = localStorage.getItem('token');
    if (!stored) {
      router.push('/');
      return;
    }
    Promise.resolve().then(() => {
      setToken(stored);
      load(stored, 'pending');
    });
  }, [router, load]);

  const switchTab = (t: Tab) => {
    setTab(t);
    if (token) load(token, t);
  };

  const submit = async () => {
    if (!action || !token) return;
    if (action.kind === 'reject' && !note.trim()) return;
    setBusy(true);
    try {
      const res = await axios.post(
        `/api/stock/goods-in/${action.grn.id}/${action.kind}`,
        { note: note.trim() || null },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      setResult({ ok: true, text: res.data?.message || 'Done.' });
      setAction(null);
      setNote('');
      await load(token, tab);
    } catch (err) {
      const data = (err as { response?: { data?: { message?: string; errors?: Record<string, string[]> } } })?.response?.data;
      setResult({ ok: false, text: (data?.errors && Object.values(data.errors).flat()[0]) || data?.message || 'Could not save.' });
    } finally {
      setBusy(false);
    }
  };

  if (!token) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <PageSkeleton />
      </div>
    );
  }

  const btn = 'inline-flex items-center justify-center rounded-md px-4 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50';

  return (
    <div className="space-y-5 text-stone-900">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold">Goods in</h2>
          <p className="mt-0.5 max-w-2xl text-sm text-stone-500">
            Deliveries recorded by purchasing (GRNs). Check the goods, then accept them into stock or send the GRN back to purchasing. Stock only changes when you accept.
          </p>
        </div>
      </div>

      <div className="flex border-b border-stone-200" role="tablist" aria-label="Goods in">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => switchTab(t.key)}
            className={`-mb-px flex items-center gap-2 border-b-2 px-4 py-2 text-sm font-medium ${
              tab === t.key ? 'border-stone-900 text-stone-900' : 'border-transparent text-stone-500 hover:text-stone-800'
            }`}
          >
            {t.label}
            {Number(counts[t.key] || 0) > 0 && (
              <span className={`rounded-full px-1.5 text-xs tabular-nums ${t.key === 'pending' ? 'bg-amber-100 text-amber-800' : 'bg-stone-100 text-stone-600'}`}>
                {counts[t.key]}
              </span>
            )}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="space-y-3">
          {[0, 1].map((i) => (
            <div key={i} className="h-40 animate-pulse rounded-lg bg-stone-100" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-lg border border-dashed border-stone-300 px-6 py-12 text-center">
          <p className="text-sm font-medium text-stone-700">
            {tab === 'pending' ? 'Nothing waiting to be received' : tab === 'accepted' ? 'No deliveries accepted yet' : 'Nothing sent back'}
          </p>
          {tab === 'pending' && <p className="mt-1 text-sm text-stone-500">New GRNs from purchasing will appear here.</p>}
        </div>
      ) : (
        <div className="space-y-4">
          {rows.map((g) => {
            const total = g.items.reduce((s, i) => s + Number(i.accepted_quantity || 0), 0);
            return (
              <section key={g.id} className="overflow-hidden rounded-lg border border-stone-200 bg-white">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-200 px-5 py-3">
                  <div>
                    <p className="text-sm">
                      <span className="font-semibold">{g.grn_number}</span>
                      <span className="text-stone-500">
                        {' '}
                        · {g.purchase_order.supplier || 'Supplier'} · {g.purchase_order.order_number}
                      </span>
                    </p>
                    <p className="text-xs text-stone-500">
                      Delivered {day(g.received_date)} · recorded by purchasing {when(g.created_at)} · {g.items.length} item{g.items.length === 1 ? '' : 's'},{' '}
                      {qty(total)} units to put in stock
                    </p>
                  </div>
                  {g.store_status === 'pending' ? (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setNote('');
                          setAction({ kind: 'reject', grn: g });
                        }}
                        className={`${btn} border border-rose-200 bg-white text-rose-700 hover:bg-rose-50`}
                      >
                        Send back
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setNote('');
                          setAction({ kind: 'accept', grn: g });
                        }}
                        className={`${btn} bg-stone-900 text-white hover:bg-stone-700`}
                      >
                        Accept into stock
                      </button>
                    </div>
                  ) : (
                    <div className="text-right text-xs">
                      <span
                        className={`rounded px-1.5 py-0.5 font-medium ${g.store_status === 'accepted' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}
                      >
                        {g.store_status === 'accepted' ? 'In stock' : 'Sent back'}
                      </span>
                      <p className="mt-1 text-stone-500">
                        {g.store_action_by || '—'} · {when(g.store_action_at)}
                      </p>
                    </div>
                  )}
                </div>

                <table className="min-w-full text-sm">
                  <thead className="bg-stone-50 text-left text-xs text-stone-500">
                    <tr>
                      <th className="px-5 py-2 font-medium">Item</th>
                      <th className="px-3 py-2 text-right font-medium">Delivered</th>
                      <th className="px-3 py-2 text-right font-medium">Returned to supplier</th>
                      <th className="px-3 py-2 text-right font-medium">To put in stock</th>
                      <th className="px-3 py-2 text-right font-medium">{g.store_status === 'accepted' ? 'Stock now' : 'Stock after'}</th>
                      <th className="px-5 py-2 font-medium">Expiry</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {g.items.map((i) => {
                      const q = quality[i.quality_status] || quality.pending;
                      return (
                        <tr key={i.id} className="align-top">
                          <td className="px-5 py-2">
                            <p className="font-medium text-stone-900">
                              {i.name} {i.code && <span className="text-xs font-normal text-stone-400">{i.code}</span>}
                            </p>
                            <p className="text-xs">
                              <span className={q.cls}>{q.label}</span>
                              {i.remarks && <span className="text-stone-500"> · {i.remarks}</span>}
                            </p>
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-stone-600">{qty(i.received_quantity)}</td>
                          <td className={`px-3 py-2 text-right tabular-nums ${Number(i.rejected_quantity) > 0 ? 'text-rose-700' : 'text-stone-300'}`}>
                            {Number(i.rejected_quantity) > 0 ? qty(i.rejected_quantity) : '—'}
                          </td>
                          <td className="px-3 py-2 text-right font-semibold tabular-nums">
                            {qty(i.accepted_quantity)} <span className="text-xs font-normal text-stone-500">{i.unit}</span>
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-stone-600">
                            {g.store_status === 'pending' ? (
                              <>
                                {qty(i.current_stock)} → <span className="font-medium text-stone-900">{qty(Number(i.current_stock) + Number(i.accepted_quantity))}</span>
                              </>
                            ) : (
                              qty(i.current_stock)
                            )}
                          </td>
                          <td className="px-5 py-2 whitespace-nowrap text-stone-600">{day(i.expiry_date)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>

                {(g.notes || g.store_note) && (
                  <div className="space-y-1 border-t border-stone-100 px-5 py-2 text-xs">
                    {g.notes && (
                      <p className="text-stone-600">
                        <span className="font-medium text-stone-800">Purchasing note:</span> {g.notes}
                      </p>
                    )}
                    {g.store_note && (
                      <p className={g.store_status === 'rejected' ? 'text-rose-700' : 'text-stone-600'}>
                        <span className="font-medium">{g.store_status === 'rejected' ? 'Reason sent back:' : 'Store note:'}</span> {g.store_note}
                      </p>
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {/* Accept / send back */}
      {action && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/50 p-4" role="dialog" aria-modal="true" aria-labelledby="goods-in-action-title">
          <div className="w-full max-w-md overflow-hidden rounded-lg border border-stone-200 bg-white shadow-xl">
            <div className="px-5 py-5">
              <h3 id="goods-in-action-title" className="text-base font-semibold">
                {action.kind === 'accept' ? `Accept ${action.grn.grn_number} into stock?` : `Send ${action.grn.grn_number} back to purchasing?`}
              </h3>
              <p className="mt-2 text-sm text-stone-600">
                {action.kind === 'accept'
                  ? `${action.grn.items.length} item${action.grn.items.length === 1 ? '' : 's'} will be added to stock, with the expiry dates shown. This can't be undone from here.`
                  : 'No stock is added. Purchasing will see your reason, correct the GRN, and it will come back here.'}
              </p>
              <label htmlFor="goods-in-note" className="mt-4 mb-1 block text-xs font-medium text-stone-600">
                {action.kind === 'accept' ? 'Note (optional)' : 'Reason'}
                {action.kind === 'reject' && <span className="text-rose-600"> *</span>}
              </label>
              <textarea
                id="goods-in-note"
                rows={3}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                autoFocus
                placeholder={action.kind === 'accept' ? 'e.g. stored in rack B' : 'e.g. 5 bags missing, quantity does not match'}
                className="w-full rounded-md border border-stone-300 px-3 py-2 text-sm outline-none focus:border-stone-500 focus:ring-2 focus:ring-emerald-600/20"
              />
            </div>
            <div className="flex justify-end gap-2 border-t border-stone-200 bg-stone-50 px-5 py-3">
              <button type="button" onClick={() => setAction(null)} disabled={busy} className={`${btn} border border-stone-300 bg-white text-stone-700 hover:bg-stone-50`}>
                Cancel
              </button>
              <button
                type="button"
                onClick={submit}
                disabled={busy || (action.kind === 'reject' && !note.trim())}
                className={`${btn} text-white ${action.kind === 'accept' ? 'bg-stone-900 hover:bg-stone-700' : 'bg-rose-700 hover:bg-rose-800'}`}
              >
                {busy ? 'Saving…' : action.kind === 'accept' ? 'Accept into stock' : 'Send back'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Result */}
      {result && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-stone-900/50 p-4" role="alertdialog" aria-modal="true">
          <div className="w-full max-w-sm overflow-hidden rounded-lg border border-stone-200 bg-white shadow-xl">
            <div className="px-5 py-5">
              <h3 className={`text-base font-semibold ${result.ok ? 'text-emerald-700' : 'text-rose-700'}`}>{result.ok ? 'Done' : 'Something went wrong'}</h3>
              <p className="mt-1 text-sm text-stone-600">{result.text}</p>
            </div>
            <div className="flex justify-end border-t border-stone-200 bg-stone-50 px-5 py-3">
              <button type="button" onClick={() => setResult(null)} className={`${btn} bg-stone-900 text-white hover:bg-stone-700`} autoFocus>
                OK
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
