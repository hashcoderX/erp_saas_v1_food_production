'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import axios from '@/lib/http';

type Line = {
  id: number;
  inventory_item_id: number;
  name: string;
  unit: string | null;
  quantity: number;
  received_quantity: number | null;
  restocked_quantity: number | null;
  wasted_quantity: number | null;
  waste_reason: string | null;
  cost_price: number | null;
  sell_price: number;
  unit_price: number;
  current_stock: number;
  current_cost: number;
};

type Return = {
  id: number;
  reference: string;
  outlet: { id: number; name: string; code: string | null } | null;
  reason: 'leftover' | 'expired' | 'damaged' | 'other';
  note: string | null;
  status: 'pending' | 'received' | 'cancelled';
  business_model: string | null;
  discount_percent: number;
  sent_by: string | null;
  sent_at: string | null;
  received_by: string | null;
  received_at: string | null;
  receive_note: string | null;
  cancelled_by: string | null;
  cancelled_at: string | null;
  total_quantity: number;
  received_total: number | null;
  restocked_total: number | null;
  wasted_total: number | null;
  waste_cost: number | null;
  value_at_sell_price: number;
  credit_value: number;
  lines: Line[];
};

type Tab = 'pending' | 'received' | 'cancelled' | 'all';
const TABS: { key: Tab; label: string }[] = [
  { key: 'pending', label: 'On the way' },
  { key: 'received', label: 'Received' },
  { key: 'cancelled', label: 'Cancelled' },
  { key: 'all', label: 'All' },
];
const REASONS: Record<string, { label: string; cls: string }> = {
  leftover: { label: 'Leftover', cls: 'bg-sky-50 text-sky-800' },
  expired: { label: 'Expired', cls: 'bg-amber-50 text-amber-800' },
  damaged: { label: 'Damaged', cls: 'bg-rose-50 text-rose-700' },
  other: { label: 'Other', cls: 'bg-stone-100 text-stone-700' },
};

const qty = (v: unknown) => Number(v || 0).toLocaleString(undefined, { maximumFractionDigits: 3 });
const rs = (v: unknown) => `Rs ${Number(v || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const when = (v?: string | null) =>
  v ? new Date(v).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
const errText = (err: unknown, fallback: string) => {
  const data = (err as { response?: { data?: { message?: string; errors?: Record<string, string[]> } } })?.response?.data;
  return data?.message || (data?.errors && Object.values(data.errors).flat()[0]) || fallback;
};

type Filters = { outlet_id: string; reason: string; from: string; to: string; q: string };
const NO_FILTERS: Filters = { outlet_id: '', reason: '', from: '', to: '', q: '' };

export default function OutletReturnsPage() {
  const router = useRouter();
  const [token, setToken] = useState('');
  const [tab, setTab] = useState<Tab>('pending');
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [rows, setRows] = useState<Return[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [outlets, setOutlets] = useState<{ id: number; name: string }[]>([]);
  const [waste, setWaste] = useState<{ returns: number; quantity: number; cost: number; sell_value: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [counting, setCounting] = useState<number | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async (t: string, status: Tab, f: Filters) => {
    setLoading(true);
    try {
      const params = Object.fromEntries(Object.entries({ status, ...f }).filter(([, v]) => v !== ''));
      const res = await axios.get('/api/stock/outlet-returns', { headers: { Authorization: `Bearer ${t}` }, params });
      setRows(res.data?.data || []);
      setCounts(res.data?.counts || {});
      setOutlets(res.data?.outlets || []);
      setWaste(res.data?.waste || null);
    } catch (err) {
      setRows([]);
      setResult({ ok: false, text: errText(err, 'Could not load outlet returns.') });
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
    });
  }, [router]);

  // Filters apply as they change (search after a short pause).
  useEffect(() => {
    if (!token) return;
    const timer = window.setTimeout(() => load(token, tab, filters), filters.q ? 300 : 0);
    return () => window.clearTimeout(timer);
  }, [token, tab, filters, load]);

  if (!token) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <PageSkeleton />
      </div>
    );
  }

  const field = 'h-9 rounded-md border border-stone-300 bg-white px-2.5 text-sm outline-none focus:border-stone-500 focus:ring-2 focus:ring-emerald-600/20';
  const filtered = Object.values(filters).some((v) => v !== '');

  return (
    <div className="space-y-5 text-stone-900">
      <div>
        <h2 className="text-lg font-semibold">Outlet returns</h2>
        <p className="mt-0.5 max-w-2xl text-sm text-stone-500">
          Leftovers and spoiled goods the outlets send back at closing. When a return arrives, decide for each item: add it back to stock, or mark it as waste
          (damaged, expired or unusable). Only what you add to stock changes the stock.
        </p>
      </div>

      <div className="flex border-b border-stone-200" role="tablist" aria-label="Outlet returns">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => {
              setTab(t.key);
              setCounting(null);
            }}
            className={`-mb-px flex items-center gap-2 border-b-2 px-4 py-2 text-sm font-medium ${
              tab === t.key ? 'border-stone-900 text-stone-900' : 'border-transparent text-stone-500 hover:text-stone-800'
            }`}
          >
            {t.label}
            {t.key !== 'all' && Number(counts[t.key] || 0) > 0 && (
              <span className={`rounded-full px-1.5 text-xs tabular-nums ${t.key === 'pending' ? 'bg-amber-100 text-amber-800' : 'bg-stone-100 text-stone-600'}`}>
                {counts[t.key]}
              </span>
            )}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-end gap-3" aria-label="Filters">
        <label className="grid gap-1 text-xs font-medium text-stone-600">
          Outlet
          <select className={field} value={filters.outlet_id} onChange={(e) => setFilters((f) => ({ ...f, outlet_id: e.target.value }))}>
            <option value="">All outlets</option>
            {outlets.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-xs font-medium text-stone-600">
          Reason
          <select className={field} value={filters.reason} onChange={(e) => setFilters((f) => ({ ...f, reason: e.target.value }))}>
            <option value="">Any reason</option>
            {Object.entries(REASONS).map(([k, r]) => (
              <option key={k} value={k}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-xs font-medium text-stone-600">
          Sent from
          <input type="date" className={field} value={filters.from} onChange={(e) => setFilters((f) => ({ ...f, from: e.target.value }))} />
        </label>
        <label className="grid gap-1 text-xs font-medium text-stone-600">
          to
          <input type="date" className={field} value={filters.to} onChange={(e) => setFilters((f) => ({ ...f, to: e.target.value }))} />
        </label>
        <label className="grid gap-1 text-xs font-medium text-stone-600">
          Reference
          <input type="search" className={`${field} w-48`} placeholder="RET-…" value={filters.q} onChange={(e) => setFilters((f) => ({ ...f, q: e.target.value }))} />
        </label>
        {filtered && (
          <button type="button" className="h-9 px-2 text-sm text-stone-600 underline-offset-2 hover:underline" onClick={() => setFilters(NO_FILTERS)}>
            Clear filters
          </button>
        )}
      </div>

      {waste && waste.quantity > 0 && (tab === 'received' || tab === 'all') && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span className="font-medium">Waste from outlet returns{filtered ? ' (filtered)' : ''}</span>
          <span>
            <strong className="tabular-nums">{qty(waste.quantity)}</strong> units from {waste.returns} return{waste.returns === 1 ? '' : 's'}
          </span>
          <span>
            Cost <strong className="tabular-nums">{rs(waste.cost)}</strong>
          </span>
          <span className="text-amber-800">Worth {rs(waste.sell_value)} at selling price</span>
        </div>
      )}

      {loading && rows.length === 0 ? (
        <div className="space-y-3">
          {[0, 1].map((i) => (
            <div key={i} className="h-40 animate-pulse rounded-lg bg-stone-100" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-lg border border-dashed border-stone-300 px-6 py-12 text-center">
          <p className="text-sm font-medium text-stone-700">{tab === 'pending' ? 'No returns on the way' : 'No returns here'}</p>
          {tab === 'pending' && <p className="mt-1 text-sm text-stone-500">When an outlet sends leftovers back from its POS, the return shows up here to be counted in.</p>}
        </div>
      ) : (
        <div className={`space-y-4 ${loading ? 'opacity-60' : ''}`}>
          {rows.map((r) => (
            <ReturnCard
              key={r.id}
              ret={r}
              token={token}
              counting={counting === r.id}
              onCount={() => setCounting(r.id)}
              onStop={() => setCounting(null)}
              onDone={(text) => {
                setCounting(null);
                setResult({ ok: true, text });
                load(token, tab, filters);
              }}
            />
          ))}
        </div>
      )}

      {result && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-stone-900/50 p-4" role="alertdialog" aria-modal="true">
          <div className="w-full max-w-sm overflow-hidden rounded-lg border border-stone-200 bg-white shadow-xl">
            <div className="px-5 py-5">
              <h3 className={`text-base font-semibold ${result.ok ? 'text-emerald-700' : 'text-rose-700'}`}>{result.ok ? 'Done' : 'Something went wrong'}</h3>
              <p className="mt-1 text-sm text-stone-600">{result.text}</p>
            </div>
            <div className="flex justify-end border-t border-stone-200 bg-stone-50 px-5 py-3">
              <button type="button" onClick={() => setResult(null)} className="rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-700" autoFocus>
                OK
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

type WasteReason = 'damaged' | 'expired' | 'unusable';
const WASTE_REASONS: { key: WasteReason; label: string }[] = [
  { key: 'damaged', label: 'Damaged' },
  { key: 'expired', label: 'Expired' },
  { key: 'unusable', label: 'Unusable' },
];
const wasteLabel = (k: string | null | undefined) => WASTE_REASONS.find((w) => w.key === k)?.label ?? 'Waste';

type Decision = { stock: string; waste: string; reason: WasteReason };

/** The store keeper's first guess, from why the outlet sent it: leftovers back to stock, the rest to waste. */
function firstGuess(r: Return): Record<number, Decision> {
  const toWaste = r.reason === 'expired' || r.reason === 'damaged';
  const reason: WasteReason = r.reason === 'expired' ? 'expired' : r.reason === 'damaged' ? 'damaged' : 'unusable';
  return Object.fromEntries(r.lines.map((l) => [l.id, { stock: toWaste ? '0' : String(l.quantity), waste: toWaste ? String(l.quantity) : '0', reason }]));
}

function ReturnCard({
  ret: r,
  token,
  counting,
  onCount,
  onStop,
  onDone,
}: {
  ret: Return;
  token: string;
  counting: boolean;
  onCount: () => void;
  onStop: () => void;
  onDone: (text: string) => void;
}) {
  const [decisions, setDecisions] = useState<Record<number, Decision>>(() => firstGuess(r));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);

  const franchise = r.business_model === 'franchise';
  const received = r.status === 'received';
  const reason = REASONS[r.reason] || REASONS.other;
  const num = (v: string | undefined) => (v === undefined || v === '' ? 0 : Number(v));

  // While counting: what the store keeper has decided. Afterwards: what was saved.
  const rows = r.lines.map((l) => {
    const d = decisions[l.id];
    const stock = counting ? num(d?.stock) : l.restocked_quantity ?? 0;
    const waste = counting ? num(d?.waste) : l.wasted_quantity ?? 0;
    const bad = !Number.isFinite(stock) || !Number.isFinite(waste) || stock < 0 || waste < 0 || stock + waste > l.quantity + 0.0005;
    const missing = bad ? 0 : Math.max(l.quantity - stock - waste, 0);
    const cost = counting ? l.current_cost : l.cost_price ?? l.current_cost;
    return { l, d, stock, waste, bad, missing, cost, wasteReason: counting ? d?.reason : l.waste_reason };
  });
  const decided = counting || received;
  const invalid = rows.some((x) => x.bad);
  const totals = rows.reduce(
    (t, x) => ({
      stock: t.stock + (x.bad ? 0 : x.stock),
      waste: t.waste + (x.bad ? 0 : x.waste),
      missing: t.missing + x.missing,
      wasteCost: t.wasteCost + (x.bad ? 0 : x.waste * x.cost),
    }),
    { stock: 0, waste: 0, missing: 0, wasteCost: 0 },
  );
  // Amounts follow what came back once decided; before that, what was sent.
  const amountQty = (x: (typeof rows)[number]) => (decided ? (x.bad ? 0 : x.stock + x.waste) : x.l.quantity);
  const priceOf = (l: Line) => (franchise ? l.unit_price : l.sell_price);
  const sellTotal = rows.reduce((s, x) => s + amountQty(x) * x.l.sell_price, 0);
  const outletTotal = rows.reduce((s, x) => s + amountQty(x) * x.l.unit_price, 0);

  const set = (id: number, patch: Partial<Decision>) => setDecisions((all) => ({ ...all, [id]: { ...all[id], ...patch } }));
  const allTo = (id: number, where: 'stock' | 'waste', q: number) => set(id, where === 'stock' ? { stock: String(q), waste: '0' } : { stock: '0', waste: String(q) });
  const everything = (where: 'stock' | 'waste') => setDecisions((all) => Object.fromEntries(r.lines.map((l) => [l.id, { ...all[l.id], stock: where === 'stock' ? String(l.quantity) : '0', waste: where === 'waste' ? String(l.quantity) : '0' }])));

  const review = () => {
    if (totals.missing > 0.0005 && !note.trim()) {
      setError('Some items are missing (not added to stock or waste). Add a note saying what happened.');
      return;
    }
    setError('');
    setConfirming(true);
  };

  const receive = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await axios.post(
        `/api/stock/outlet-returns/${r.id}/receive`,
        {
          note: note.trim() || null,
          lines: rows.map((x) => ({
            id: x.l.id,
            restock_quantity: x.stock,
            waste_quantity: x.waste,
            waste_reason: x.waste > 0 ? x.d?.reason : null,
          })),
        },
        { headers: { Authorization: `Bearer ${token}` } },
      );
      onDone(res.data?.message || 'Received.');
    } catch (err) {
      setError(errText(err, 'Could not receive the return.'));
      setConfirming(false);
      setBusy(false);
    }
  };

  const cell = 'h-8 w-20 rounded-md border px-2 text-right text-sm tabular-nums outline-none focus:ring-2 focus:ring-emerald-600/20';
  const cols = franchise ? 10 : 9;

  return (
    <section className={`overflow-hidden rounded-lg border bg-white ${counting ? 'border-stone-400 shadow-sm' : 'border-stone-200'}`}>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-200 px-5 py-3">
        <div>
          <p className="text-sm">
            <span className="font-semibold">{r.reference}</span>
            <span className="text-stone-500"> · {r.outlet?.name || 'Outlet'}</span>
            <span className={`ml-2 rounded px-1.5 py-0.5 text-xs font-medium ${reason.cls}`}>{reason.label}</span>
            {franchise && <span className="ml-1 rounded bg-violet-50 px-1.5 py-0.5 text-xs font-medium text-violet-700">Franchise</span>}
          </p>
          <p className="text-xs text-stone-500">
            Sent {when(r.sent_at)}
            {r.sent_by ? ` by ${r.sent_by}` : ''} · {r.lines.length} item{r.lines.length === 1 ? '' : 's'}, {qty(r.total_quantity)} units · {rs(r.value_at_sell_price)} at selling price
            {franchise && (
              <span className="font-medium text-violet-700">
                {' '}
                · {rs(r.lines.reduce((s, l) => s + l.quantity * l.unit_price, 0))} at outlet price (−{qty(r.discount_percent)}%)
              </span>
            )}
          </p>
        </div>
        {r.status === 'pending' ? (
          !counting && (
            <button type="button" onClick={onCount} className="rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-700">
              Count in
            </button>
          )
        ) : (
          <div className="text-right text-xs">
            {received ? (
              <span className="flex flex-wrap justify-end gap-1">
                <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-medium text-emerald-700">{qty(r.restocked_total)} to stock</span>
                {Number(r.wasted_total) > 0 && <span className="rounded bg-amber-50 px-1.5 py-0.5 font-medium text-amber-800">{qty(r.wasted_total)} waste</span>}
                {Number(r.received_total) + 0.0005 < r.total_quantity && (
                  <span className="rounded bg-rose-50 px-1.5 py-0.5 font-medium text-rose-700">{qty(r.total_quantity - Number(r.received_total))} missing</span>
                )}
              </span>
            ) : (
              <span className="rounded bg-stone-100 px-1.5 py-0.5 font-medium text-stone-600">Cancelled by the outlet</span>
            )}
            <p className="mt-1 text-stone-500">
              {(received ? r.received_by : r.cancelled_by) || '—'} · {when(received ? r.received_at : r.cancelled_at)}
            </p>
            {received && Number(r.waste_cost) > 0 && <p className="mt-0.5 text-amber-800">Waste cost {rs(r.waste_cost)}</p>}
            {received && franchise && <p className="mt-0.5 font-medium text-violet-700">Credit to outlet {rs(r.credit_value)}</p>}
          </div>
        )}
      </div>

      {counting && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-stone-200 bg-amber-50/40 px-5 py-2 text-xs text-stone-600">
          <span>For each item: how much goes back into stock, and how much is waste (damaged, expired or unusable). Anything left over counts as missing.</span>
          <span className="ml-auto flex gap-3">
            <button type="button" className="font-medium text-emerald-700 underline-offset-2 hover:underline" onClick={() => everything('stock')}>
              All to stock
            </button>
            <button type="button" className="font-medium text-amber-800 underline-offset-2 hover:underline" onClick={() => everything('waste')}>
              All waste
            </button>
          </span>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead className="bg-stone-50 text-left text-xs text-stone-500">
            <tr>
              <th className="px-5 py-2 font-medium">Item</th>
              <th className="px-3 py-2 text-right font-medium">Sent</th>
              <th className="px-3 py-2 text-right font-medium text-emerald-700">Add to stock</th>
              <th className="px-3 py-2 text-right font-medium text-amber-800">Waste</th>
              <th className="px-3 py-2 font-medium">Waste reason</th>
              <th className="px-3 py-2 text-right font-medium">Missing</th>
              <th className="px-3 py-2 text-right font-medium">{counting ? 'Stock after' : 'Stock now'}</th>
              <th className="px-3 py-2 text-right font-medium">Sell price</th>
              {franchise && (
                <th className="px-3 py-2 text-right font-medium">
                  Outlet price <span className="font-normal text-violet-700">(−{qty(r.discount_percent)}%)</span>
                </th>
              )}
              <th className="px-5 py-2 text-right font-medium">{franchise ? 'Outlet amount' : 'Value'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {rows.map((x) => {
              const { l, d } = x;
              return (
                <tr key={l.id} className={`align-middle ${x.bad ? 'bg-rose-50/50' : ''}`}>
                  <td className="px-5 py-2">
                    <p className="font-medium text-stone-900">{l.name}</p>
                    {counting ? (
                      <p className="flex gap-2 text-xs">
                        <button type="button" className="text-emerald-700 hover:underline" onClick={() => allTo(l.id, 'stock', l.quantity)}>
                          all to stock
                        </button>
                        <span className="text-stone-300">·</span>
                        <button type="button" className="text-amber-800 hover:underline" onClick={() => allTo(l.id, 'waste', l.quantity)}>
                          all waste
                        </button>
                      </p>
                    ) : (
                      l.unit && <p className="text-xs text-stone-500">{l.unit}</p>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-stone-600">{qty(l.quantity)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {counting ? (
                      <input
                        className={`${cell} ${x.bad ? 'border-rose-400 text-rose-700' : 'border-emerald-300'}`}
                        inputMode="decimal"
                        value={d?.stock ?? ''}
                        onChange={(e) => set(l.id, { stock: e.target.value.replace(/[^0-9.]/g, '') })}
                        onFocus={(e) => e.currentTarget.select()}
                        aria-label={`${l.name} add to stock`}
                      />
                    ) : received ? (
                      <span className="font-semibold text-emerald-700">{qty(x.stock)}</span>
                    ) : (
                      <span className="text-stone-300">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {counting ? (
                      <input
                        className={`${cell} ${x.bad ? 'border-rose-400 text-rose-700' : 'border-amber-300'}`}
                        inputMode="decimal"
                        value={d?.waste ?? ''}
                        onChange={(e) => set(l.id, { waste: e.target.value.replace(/[^0-9.]/g, '') })}
                        onFocus={(e) => e.currentTarget.select()}
                        aria-label={`${l.name} waste`}
                      />
                    ) : received && x.waste > 0 ? (
                      <span className="font-semibold text-amber-800">{qty(x.waste)}</span>
                    ) : (
                      <span className="text-stone-300">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {counting ? (
                      <select
                        className={`h-8 rounded-md border px-2 text-sm outline-none focus:ring-2 focus:ring-emerald-600/20 ${x.waste > 0 ? 'border-amber-300' : 'border-stone-200 text-stone-400'}`}
                        value={d?.reason ?? 'unusable'}
                        onChange={(e) => set(l.id, { reason: e.target.value as WasteReason })}
                        disabled={!(x.waste > 0)}
                        aria-label={`${l.name} waste reason`}
                      >
                        {WASTE_REASONS.map((w) => (
                          <option key={w.key} value={w.key}>
                            {w.label}
                          </option>
                        ))}
                      </select>
                    ) : received && x.waste > 0 ? (
                      <span className="text-xs text-amber-800">
                        {wasteLabel(x.wasteReason)}
                        {x.cost > 0 && <span className="block text-stone-500">cost {rs(x.waste * x.cost)}</span>}
                      </span>
                    ) : (
                      <span className="text-stone-300">—</span>
                    )}
                  </td>
                  <td className={`px-3 py-2 text-right tabular-nums ${x.bad ? 'text-rose-700' : x.missing > 0.0005 ? 'font-medium text-rose-700' : 'text-stone-300'}`}>
                    {x.bad ? 'Too many' : decided && x.missing > 0.0005 ? qty(x.missing) : '—'}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-stone-600">
                    {counting ? (
                      <>
                        {qty(l.current_stock)} → <span className="font-medium text-stone-900">{qty(Number(l.current_stock) + (x.bad ? 0 : x.stock))}</span>
                      </>
                    ) : (
                      qty(l.current_stock)
                    )}
                  </td>
                  <td className={`px-3 py-2 text-right tabular-nums ${franchise ? 'text-stone-400' : 'text-stone-600'}`}>{rs(l.sell_price)}</td>
                  {franchise && <td className="px-3 py-2 text-right font-medium tabular-nums text-violet-700">{rs(l.unit_price)}</td>}
                  <td className="px-5 py-2 text-right font-semibold tabular-nums">{rs(amountQty(x) * priceOf(l))}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot className="border-t border-stone-200 bg-stone-50 text-sm">
            {decided && (
              <tr>
                <td className="px-5 py-2 text-xs font-medium text-stone-500">Totals</td>
                <td className="px-3 py-2 text-right tabular-nums text-stone-600">{qty(r.total_quantity)}</td>
                <td className="px-3 py-2 text-right font-semibold tabular-nums text-emerald-700">{qty(totals.stock)}</td>
                <td className="px-3 py-2 text-right font-semibold tabular-nums text-amber-800">{qty(totals.waste)}</td>
                <td className="px-3 py-2 text-xs text-amber-800">{totals.wasteCost > 0 ? `cost ${rs(totals.wasteCost)}` : ''}</td>
                <td className={`px-3 py-2 text-right tabular-nums ${totals.missing > 0.0005 ? 'font-semibold text-rose-700' : 'text-stone-300'}`}>
                  {totals.missing > 0.0005 ? qty(totals.missing) : '—'}
                </td>
                <td colSpan={cols - 6} />
              </tr>
            )}
            {franchise && (
              <>
                <tr>
                  <td colSpan={cols - 2} className="px-5 pt-2 text-right text-stone-500">
                    Value at selling price
                  </td>
                  <td colSpan={2} className="px-5 pt-2 text-right tabular-nums text-stone-600">
                    {rs(sellTotal)}
                  </td>
                </tr>
                <tr>
                  <td colSpan={cols - 2} className="px-5 text-right text-stone-500">
                    Franchise discount ({qty(r.discount_percent)}%)
                  </td>
                  <td colSpan={2} className="px-5 text-right tabular-nums text-stone-600">
                    − {rs(sellTotal - outletTotal)}
                  </td>
                </tr>
              </>
            )}
            <tr>
              <td colSpan={cols - 2} className="px-5 py-2 text-right font-medium">
                {franchise ? `Outlet price total${decided ? ' (for what came back)' : ''} · credit to outlet` : `Value at selling price${decided ? ' (for what came back)' : ''}`}
              </td>
              <td colSpan={2} className={`px-5 py-2 text-right font-semibold tabular-nums ${franchise ? 'text-violet-700' : ''}`}>
                {rs(franchise ? outletTotal : sellTotal)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      {(r.note || r.receive_note) && (
        <div className="space-y-1 border-t border-stone-100 px-5 py-2 text-xs">
          {r.note && (
            <p className="text-stone-600">
              <span className="font-medium text-stone-800">Outlet note:</span> {r.note}
            </p>
          )}
          {r.receive_note && (
            <p className="text-stone-600">
              <span className="font-medium text-stone-800">Store note:</span> {r.receive_note}
            </p>
          )}
        </div>
      )}

      {counting && (
        <div className="space-y-3 border-t border-stone-200 bg-stone-50 px-5 py-4">
          <label className="block text-xs font-medium text-stone-600">
            {totals.missing > 0.0005 ? 'What happened to the missing items? (needed)' : 'Note (optional)'}
            <input
              className="mt-1 h-9 w-full rounded-md border border-stone-300 bg-white px-3 text-sm outline-none focus:border-stone-500 focus:ring-2 focus:ring-emerald-600/20"
              value={note}
              maxLength={255}
              onChange={(e) => setNote(e.target.value)}
              placeholder={totals.missing > 0.0005 ? 'e.g. two packs missing from the crate' : 'e.g. waste sent to the bin area'}
            />
          </label>
          {error && <p className="text-sm text-rose-700">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onStop} disabled={busy} className="rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50">
              Cancel
            </button>
            <button
              type="button"
              onClick={review}
              disabled={busy || invalid}
              className="rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Receive…
            </button>
          </div>
        </div>
      )}

      {confirming && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/50 p-4" role="dialog" aria-modal="true" aria-labelledby={`confirm-${r.id}`}>
          <div className="w-full max-w-lg overflow-hidden rounded-lg border border-stone-200 bg-white shadow-xl">
            <div className="px-5 py-5">
              <h3 id={`confirm-${r.id}`} className="text-base font-semibold">
                Receive {r.reference}?
              </h3>
              <p className="mt-1 text-sm text-stone-600">Check what happens to each item. Stock is changed when you confirm, and this can&apos;t be undone from here.</p>
              <ul className="mt-3 divide-y divide-stone-100 rounded-md border border-stone-200 text-sm">
                {rows.map((x) => (
                  <li key={x.l.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                    <span className="font-medium">{x.l.name}</span>
                    <span className="flex flex-wrap gap-1 text-xs">
                      {x.stock > 0 && <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-medium text-emerald-700">{qty(x.stock)} to stock</span>}
                      {x.waste > 0 && (
                        <span className="rounded bg-amber-50 px-1.5 py-0.5 font-medium text-amber-800">
                          {qty(x.waste)} waste · {wasteLabel(x.d?.reason)}
                        </span>
                      )}
                      {x.missing > 0.0005 && <span className="rounded bg-rose-50 px-1.5 py-0.5 font-medium text-rose-700">{qty(x.missing)} missing</span>}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
                <div className="rounded-md bg-emerald-50 px-2 py-2 text-emerald-800">
                  <p className="text-lg font-semibold tabular-nums">{qty(totals.stock)}</p>
                  added to stock
                </div>
                <div className="rounded-md bg-amber-50 px-2 py-2 text-amber-900">
                  <p className="text-lg font-semibold tabular-nums">{qty(totals.waste)}</p>
                  marked as waste{totals.wasteCost > 0 ? ` · ${rs(totals.wasteCost)}` : ''}
                </div>
                <div className={`rounded-md px-2 py-2 ${totals.missing > 0.0005 ? 'bg-rose-50 text-rose-800' : 'bg-stone-50 text-stone-500'}`}>
                  <p className="text-lg font-semibold tabular-nums">{qty(totals.missing)}</p>
                  missing
                </div>
              </div>
              {franchise && <p className="mt-3 text-sm text-violet-700">Credit to {r.outlet?.name || 'the outlet'}: {rs(outletTotal)}</p>}
              {error && <p className="mt-3 text-sm text-rose-700">{error}</p>}
            </div>
            <div className="flex justify-end gap-2 border-t border-stone-200 bg-stone-50 px-5 py-3">
              <button type="button" onClick={() => setConfirming(false)} disabled={busy} className="rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50">
                Back
              </button>
              <button type="button" onClick={receive} disabled={busy} className="rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-50" autoFocus>
                {busy ? 'Saving…' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
