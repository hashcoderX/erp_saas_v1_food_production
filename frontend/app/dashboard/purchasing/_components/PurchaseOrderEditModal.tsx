'use client';

import { useEffect, useMemo, useState } from 'react';
import axios, { isAxiosError } from '@/lib/http';
import SearchSelect from '../../hrm/employees/_components/SearchSelect';

type Supplier = { id: number; name: string; status?: string };
type StockItem = { id: number; name: string; code?: string; unit?: string; unit_price?: number | string; purchase_price?: number | string };

export type EditableOrder = {
  id: number;
  order_number: string;
  /** What the order buys; its lines can only be items of this type. */
  purchase_type?: 'raw_material' | 'finished_good' | null;
  supplier?: { id: number; name?: string } | null;
  order_date: string;
  expected_delivery_date?: string | null;
  status: string;
  notes?: string | null;
  items?: {
    id: number;
    inventory_item?: { id: number; name?: string; code?: string; unit?: string } | null;
    quantity: number | string;
    unit_price: number | string;
    received_quantity?: number | string | null;
  }[];
};

type Line = {
  key: string;
  id?: number;
  itemId: string;
  newName: string;
  newUnit: string;
  isNew: boolean;
  quantity: string;
  price: string;
  received: number;
  lockedName?: string;
  unit?: string;
};

const toDate = (v?: string | null) => (v ? String(v).slice(0, 10) : '');
const money = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qty = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 3 });
let seq = 0;
const nextKey = () => `l${++seq}`;

const input =
  'w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-stone-500 focus:outline-none focus:ring-1 focus:ring-stone-500 disabled:bg-stone-50 disabled:text-stone-500';
const label = 'mb-1 block text-xs font-medium text-stone-600';

/** Edit a purchase order: header details and its item lines. Lines already received are protected. */
export default function PurchaseOrderEditModal({
  order,
  token,
  onClose,
  onSaved,
}: {
  order: EditableOrder;
  token: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [stock, setStock] = useState<StockItem[]>([]);
  const [supplierId, setSupplierId] = useState(String(order.supplier?.id || ''));
  const [orderDate, setOrderDate] = useState(toDate(order.order_date));
  const [expected, setExpected] = useState(toDate(order.expected_delivery_date));
  const [status, setStatus] = useState(order.status);
  const [notes, setNotes] = useState(order.notes || '');
  const [lines, setLines] = useState<Line[]>(() =>
    (order.items || []).map((it) => ({
      key: nextKey(),
      id: it.id,
      itemId: String(it.inventory_item?.id || ''),
      newName: '',
      newUnit: '',
      isNew: false,
      quantity: String(Number(it.quantity || 0)),
      price: String(Number(it.unit_price || 0)),
      received: Number(it.received_quantity || 0),
      lockedName: it.inventory_item?.name,
      unit: it.inventory_item?.unit,
    }))
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const itemsLocked = order.status === 'received' || order.status === 'cancelled';
  const headers = useMemo(() => ({ Authorization: `Bearer ${token}` }), [token]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !saving && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, saving]);

  useEffect(() => {
    (async () => {
      try {
        const [s, i] = await Promise.all([
          axios.get('/api/stock/suppliers', { headers, params: { per_page: 500 } }),
          axios.get('/api/stock/inventory', { headers, params: { per_page: 1000, type: order.purchase_type || 'raw_material' } }),
        ]);
        setSuppliers(s.data?.data?.data || s.data?.data || []);
        setStock(i.data?.data?.data || i.data?.data || []);
      } catch (e) {
        console.error('Failed to load suppliers or stock items:', e);
      }
    })();
  }, [headers, order.purchase_type]);

  const supplierOptions = useMemo(() => {
    const list = suppliers.filter((s) => s.status !== 'inactive' || String(s.id) === supplierId);
    if (order.supplier?.id && !list.some((s) => s.id === order.supplier?.id)) list.unshift({ id: order.supplier.id, name: order.supplier.name || 'Current supplier' });
    return list.map((s) => ({ value: String(s.id), label: s.name, hint: s.status === 'inactive' ? 'Inactive' : null }));
  }, [suppliers, supplierId, order.supplier]);

  const stockOptions = useMemo(
    () => stock.map((s) => ({ value: String(s.id), label: s.name, hint: [s.code, s.unit].filter(Boolean).join(' · ') || null })),
    [stock]
  );
  const stockById = useMemo(() => new Map(stock.map((s) => [String(s.id), s])), [stock]);

  const update = (key: string, patch: Partial<Line>) => setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const pickItem = (key: string, itemId: string) => {
    const item = stockById.get(itemId);
    const line = lines.find((l) => l.key === key);
    const price = Number(item?.purchase_price || item?.unit_price || 0);
    update(key, { itemId, unit: item?.unit, price: line && Number(line.price) > 0 ? line.price : price > 0 ? String(price) : line?.price || '' });
  };

  const addLine = () =>
    setLines((prev) => [...prev, { key: nextKey(), itemId: '', newName: '', newUnit: '', isNew: false, quantity: '', price: '', received: 0 }]);

  const total = lines.reduce((s, l) => s + Number(l.quantity || 0) * Number(l.price || 0), 0);
  const removedReceived = (order.items || []).filter((it) => Number(it.received_quantity || 0) > 0 && !lines.some((l) => l.id === it.id));

  const save = async () => {
    setError('');
    if (!supplierId) return setError('Choose the supplier.');
    if (!orderDate) return setError('Enter the order date.');
    if (!itemsLocked) {
      if (lines.length === 0) return setError('Add at least one item.');
      for (const [i, l] of lines.entries()) {
        const name = l.isNew ? l.newName.trim() : l.itemId;
        if (!name) return setError(`Line ${i + 1}: pick an item${l.isNew ? '' : ' or add a new one'}.`);
        if (!(Number(l.quantity) > 0)) return setError(`Line ${i + 1}: enter a quantity.`);
        if (Number(l.quantity) + 0.00001 < l.received) return setError(`Line ${i + 1}: ${qty(l.received)} already received, so the order can't be less than that.`);
      }
      const ids = lines.filter((l) => !l.isNew && l.itemId).map((l) => l.itemId);
      if (new Set(ids).size !== ids.length) return setError('The same item is on two lines. Put the full quantity on one line.');
    }

    try {
      setSaving(true);
      await axios.put(
        `/api/purchasing/purchase-orders/${order.id}`,
        {
          supplier_id: Number(supplierId),
          order_date: orderDate,
          expected_delivery_date: expected || null,
          status,
          notes: notes.trim() || null,
          ...(itemsLocked
            ? {}
            : {
                items: lines.map((l) => ({
                  id: l.id ?? null,
                  inventory_item_id: l.isNew ? null : Number(l.itemId),
                  item_name: l.isNew ? l.newName.trim() : null,
                  item_unit: l.isNew ? l.newUnit.trim() || null : null,
                  quantity: Number(l.quantity),
                  unit_price: l.price === '' ? null : Number(l.price),
                })),
              }),
        },
        { headers }
      );
      onSaved(`${order.order_number} was updated. New total: LKR ${money(total)}.`);
    } catch (e) {
      const data = isAxiosError(e) ? (e.response?.data as { message?: string; errors?: Record<string, string[]> } | undefined) : undefined;
      setError((data?.errors && Object.values(data.errors)[0]?.[0]) || data?.message || 'The order could not be saved. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-stone-900/50 p-4" role="dialog" aria-modal="true" aria-labelledby="po-edit-title">
      <div className="absolute inset-0" onClick={() => !saving && onClose()} />
      <div className="relative flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-stone-200 bg-white text-stone-900 shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-stone-200 px-6 py-4">
          <div>
            <p className="text-xs font-medium text-stone-500">Edit purchase order</p>
            <h3 id="po-edit-title" className="text-xl font-semibold tabular-nums">
              {order.order_number}
            </h3>
            <p className="mt-0.5 text-xs text-stone-500">
              {order.purchase_type === 'finished_good' ? 'Finished products' : 'Raw materials'} · only items of this kind can be added
            </p>
          </div>
          <button type="button" onClick={onClose} disabled={saving} className="rounded-md p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Close">
            <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {/* Order details */}
          <section className="grid gap-4 md:grid-cols-[180px_minmax(0,1fr)]">
            <div>
              <h4 className="text-sm font-semibold">Order details</h4>
              <p className="mt-1 text-xs text-stone-500">Who it is from and when it is due.</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="sm:col-span-2">
                <label className={label} htmlFor="po-edit-supplier">
                  Supplier <span className="text-rose-600">*</span>
                </label>
                <SearchSelect id="po-edit-supplier" value={supplierId} onChange={setSupplierId} options={supplierOptions} placeholder="Type a supplier name" />
              </div>
              <div className="sm:col-span-2">
                <label className={label} htmlFor="po-edit-status">
                  Status
                </label>
                <select id="po-edit-status" value={status} onChange={(e) => setStatus(e.target.value)} className={input}>
                  <option value="pending">Waiting for approval</option>
                  <option value="approved">Approved</option>
                  <option value="received">Received</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className={label} htmlFor="po-edit-date">
                  Order date <span className="text-rose-600">*</span>
                </label>
                <input id="po-edit-date" type="date" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} className={input} />
              </div>
              <div className="sm:col-span-2">
                <label className={label} htmlFor="po-edit-expected">
                  Expected delivery
                </label>
                <input id="po-edit-expected" type="date" value={expected} min={orderDate || undefined} onChange={(e) => setExpected(e.target.value)} className={input} />
              </div>
            </div>
          </section>

          {/* Items */}
          <section className="grid gap-4 md:grid-cols-[180px_minmax(0,1fr)]">
            <div>
              <h4 className="text-sm font-semibold">Items</h4>
              <p className="mt-1 text-xs text-stone-500">
                {itemsLocked
                  ? `Items can't be changed on a ${order.status} order.`
                  : 'Change quantities and prices, add items or remove ones not received yet.'}
              </p>
            </div>
            <div className="overflow-hidden rounded-lg border border-stone-200">
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead className="border-b border-stone-200 bg-stone-50 text-left text-xs font-medium text-stone-500">
                    <tr>
                      <th className="w-8 px-3 py-2">#</th>
                      <th className="min-w-[240px] px-3 py-2">Item</th>
                      <th className="w-28 px-3 py-2 text-right">Quantity</th>
                      <th className="w-32 px-3 py-2 text-right">Unit price (LKR)</th>
                      <th className="w-32 px-3 py-2 text-right">Amount (LKR)</th>
                      <th className="w-10 px-3 py-2">
                        <span className="sr-only">Remove</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {lines.map((l, i) => {
                      const amount = Number(l.quantity || 0) * Number(l.price || 0);
                      const used = l.received > 0;
                      return (
                        <tr key={l.key} className="align-top">
                          <td className="px-3 py-2.5 text-stone-400">{i + 1}</td>
                          <td className="px-3 py-2">
                            {used || itemsLocked ? (
                              <div className="py-1.5">
                                <span className="font-medium">{l.lockedName || stockById.get(l.itemId)?.name || 'Item'}</span>
                                {used && <span className="mt-0.5 block text-xs text-amber-700">{qty(l.received)} already received · item can&apos;t change</span>}
                              </div>
                            ) : l.isNew ? (
                              <div className="space-y-1.5">
                                <div className="flex gap-2">
                                  <input
                                    aria-label={`New item name, line ${i + 1}`}
                                    value={l.newName}
                                    onChange={(e) => update(l.key, { newName: e.target.value })}
                                    placeholder="New item name"
                                    className={input}
                                  />
                                  <input
                                    aria-label={`Unit, line ${i + 1}`}
                                    value={l.newUnit}
                                    onChange={(e) => update(l.key, { newUnit: e.target.value })}
                                    placeholder="Unit"
                                    className={`${input} w-24`}
                                  />
                                </div>
                                <button type="button" onClick={() => update(l.key, { isNew: false, newName: '', newUnit: '' })} className="text-xs text-stone-600 underline-offset-2 hover:underline">
                                  Pick an existing item instead
                                </button>
                              </div>
                            ) : (
                              <div className="space-y-1.5">
                                <SearchSelect value={l.itemId} onChange={(v) => pickItem(l.key, v)} options={stockOptions} placeholder="Type to find an item" />
                                <button type="button" onClick={() => update(l.key, { isNew: true, itemId: '' })} className="text-xs text-stone-600 underline-offset-2 hover:underline">
                                  Not in the list? Add a new item
                                </button>
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            <div className="flex items-center gap-1">
                              <input
                                aria-label={`Quantity, line ${i + 1}`}
                                type="number"
                                min={l.received || 0}
                                step="any"
                                value={l.quantity}
                                onChange={(e) => update(l.key, { quantity: e.target.value })}
                                disabled={itemsLocked}
                                className={`${input} text-right tabular-nums`}
                              />
                            </div>
                            {(l.unit || l.newUnit) && <span className="mt-0.5 block text-right text-xs text-stone-500">{l.isNew ? l.newUnit : l.unit}</span>}
                          </td>
                          <td className="px-3 py-2">
                            <input
                              aria-label={`Unit price, line ${i + 1}`}
                              type="number"
                              min={0}
                              step="any"
                              value={l.price}
                              onChange={(e) => update(l.key, { price: e.target.value })}
                              disabled={itemsLocked}
                              placeholder="0.00"
                              className={`${input} text-right tabular-nums`}
                            />
                          </td>
                          <td className="px-3 py-2.5 text-right font-medium tabular-nums">{money(amount)}</td>
                          <td className="px-2 py-2">
                            {!itemsLocked && !used && (
                              <button
                                type="button"
                                onClick={() => setLines((prev) => prev.filter((x) => x.key !== l.key))}
                                className="rounded-md p-1.5 text-stone-400 hover:bg-rose-50 hover:text-rose-700"
                                aria-label={`Remove line ${i + 1}`}
                                title="Remove this item"
                              >
                                <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18 18 6M6 6l12 12" />
                                </svg>
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="border-t border-stone-200 bg-stone-50">
                    <tr>
                      <td colSpan={3} className="px-3 py-2.5">
                        {!itemsLocked && (
                          <button type="button" onClick={addLine} className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50">
                            + Add item
                          </button>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right text-sm text-stone-600">
                        Total · {lines.length} item{lines.length === 1 ? '' : 's'}
                      </td>
                      <td className="px-3 py-2.5 text-right text-base font-semibold tabular-nums">{money(total)}</td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </section>
          {removedReceived.length > 0 && (
            <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              {removedReceived.map((it) => it.inventory_item?.name).join(', ')} already received and can&apos;t be removed.
            </p>
          )}

          {/* Notes */}
          <section className="grid gap-4 md:grid-cols-[180px_minmax(0,1fr)]">
            <div>
              <h4 className="text-sm font-semibold">Notes</h4>
              <p className="mt-1 text-xs text-stone-500">Shown on the printed order.</p>
            </div>
            <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" className={input} />
          </section>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 bg-stone-50 px-6 py-3">
          <p className={`text-sm ${error ? 'text-rose-700' : 'text-stone-500'}`} role={error ? 'alert' : undefined}>
            {error || `New total LKR ${money(total)}`}
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} disabled={saving} className="rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-60">
              Cancel
            </button>
            <button type="button" onClick={save} disabled={saving} className="rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60">
              {saving ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
