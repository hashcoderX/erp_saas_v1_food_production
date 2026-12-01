'use client';

import { useEffect, useState } from 'react';
import axios from '@/lib/http';

type DoListItem = {
  id: number;
  quantity?: number | string | null;
};

type DoListRow = {
  id: number;
  do_number: string;
  do_date?: string | null;
  delivery_date?: string | null;
  due_date?: string | null;
  load_id?: number | null;
  call_confirmed?: boolean | number | null;
  total?: number | string | null;
  paid_amount?: number | string | null;
  status?: string | null;
  customer?: { shop_name?: string | null; customer_code?: string | null } | null;
  items?: DoListItem[];
};

type PageMeta = { current_page: number; last_page: number; total: number; from: number | null; to: number | null };

type Props = {
  token: string;
  apiUrl: string;
  /** Increment to reload the list (e.g. after a DO is created). */
  refreshKey: number;
  onView: (doId: number) => void;
};

const PAGE_SIZE = 10;

const num = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};
const money = (value: unknown) => num(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const formatDate = (value?: string | null) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''));
  if (!match) return '-';
  const [, y, m, d] = match;
  const month = new Date(Date.UTC(Number(y), Number(m) - 1, 1)).toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' });
  return `${d} ${month} ${y}`;
};

const STATUS_TONE: Record<string, string> = {
  paid: 'bg-emerald-500',
  partial: 'bg-amber-500',
  pending: 'bg-stone-400',
};

export default function DeliveryOrdersTable({ token, apiUrl, refreshKey, onView }: Props) {
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<{ key: string; rows: DoListRow[]; meta: PageMeta | null; error: string } | null>(null);

  // Debounce typing so the server isn't queried on every key press.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const requestKey = `${search}|${page}|${refreshKey}`;
  const loading = result?.key !== requestKey;

  useEffect(() => {
    if (!token) return;
    let active = true;
    axios
      .get(`${apiUrl}/api/distribution/dos`, {
        headers: { Authorization: `Bearer ${token}` },
        params: { per_page: PAGE_SIZE, page, ...(search ? { q: search } : {}) },
      })
      .then((res) => {
        if (!active) return;
        const payload = res.data?.data || {};
        setResult({
          key: requestKey,
          rows: Array.isArray(payload.data) ? payload.data : [],
          meta: {
            current_page: num(payload.current_page) || 1,
            last_page: num(payload.last_page) || 1,
            total: num(payload.total),
            from: payload.from ?? null,
            to: payload.to ?? null,
          },
          error: '',
        });
      })
      .catch(() => {
        if (active) setResult({ key: requestKey, rows: [], meta: null, error: 'Could not load delivery orders.' });
      });
    return () => { active = false; };
  }, [apiUrl, page, requestKey, search, token]);

  const rows = result?.rows || [];
  const meta = result?.meta;
  const lastPage = meta?.last_page || 1;

  return (
    <section className="overflow-hidden rounded-lg border border-stone-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 px-5 py-3.5">
        <div>
          <h2 className="text-base font-semibold text-stone-900">Delivery orders</h2>
          <p className="mt-0.5 text-sm text-stone-500">Created from orders. Open one to view or print (54mm, 80mm or A4).</p>
        </div>
        <div className="relative w-full sm:w-72">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search DO number, shop or code"
            aria-label="Search delivery orders"
            className="w-full rounded-md border border-stone-300 bg-white py-2 pl-9 pr-3 text-sm text-stone-900 placeholder:text-stone-400 focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
          />
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="min-w-full">
          <thead className="border-b border-stone-100 bg-stone-50/60">
            <tr className="text-left text-xs font-medium text-stone-500">
              <th className="px-4 py-2.5">DO</th>
              <th className="px-4 py-2.5">DO date</th>
              <th className="px-4 py-2.5">Delivery</th>
              <th className="px-4 py-2.5">Customer</th>
              <th className="px-4 py-2.5">Stock from</th>
              <th className="px-4 py-2.5 text-right">Items</th>
              <th className="px-4 py-2.5 text-right">Total</th>
              <th className="px-4 py-2.5">Payment</th>
              <th className="px-4 py-2.5 text-right"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {loading ? (
              Array.from({ length: 4 }, (_, index) => (
                <tr key={`do-skeleton-${index}`}>
                  {Array.from({ length: 9 }, (__, cell) => (
                    <td key={cell} className="px-4 py-3"><div className="h-4 animate-pulse rounded bg-stone-100" /></td>
                  ))}
                </tr>
              ))
            ) : result?.error ? (
              <tr><td colSpan={9} className="px-4 py-8 text-center text-sm text-rose-600">{result.error}</td></tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-sm text-stone-500">
                  {search ? `No delivery orders match “${search}”.` : 'No delivery orders yet. Create one from an order above.'}
                </td>
              </tr>
            ) : (
              rows.map((row) => {
                const items = row.items || [];
                const qty = items.reduce((sum, item) => sum + num(item.quantity), 0);
                const status = String(row.status || 'pending').toLowerCase();
                return (
                  <tr key={row.id} className="transition-colors hover:bg-stone-50">
                    <td className="whitespace-nowrap px-4 py-2.5 text-sm font-medium text-stone-900">{row.do_number}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-sm text-stone-600">{formatDate(row.do_date)}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-sm text-stone-600">{formatDate(row.delivery_date || row.due_date)}</td>
                    <td className="px-4 py-2.5 text-sm text-stone-700">
                      <div className="font-medium text-stone-900">{row.customer?.shop_name || '-'}</div>
                      {row.customer?.customer_code ? <div className="text-xs text-stone-400">{row.customer.customer_code}</div> : null}
                    </td>
                    <td className="px-4 py-2.5 text-sm">
                      <span className="whitespace-nowrap text-stone-600">
                        {row.load_id ? 'Vehicle load' : 'Factory store'}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right text-sm tabular-nums text-stone-700">
                      {items.length} <span className="text-xs text-stone-400">({qty.toFixed(2)} qty)</span>
                    </td>
                    <td className="px-4 py-2.5 text-right text-sm font-medium tabular-nums text-stone-900">{money(row.total)}</td>
                    <td className="px-4 py-2.5 text-sm">
                      <span className="inline-flex items-center gap-1.5 capitalize text-stone-700"><span className={`h-1.5 w-1.5 rounded-full ${STATUS_TONE[status] || 'bg-stone-400'}`} />{status}</span>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => onView(row.id)}
                        className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-sm font-medium text-emerald-700 transition-colors hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5" aria-hidden="true"><path d="M6 9V3h12v6" /><rect x="3" y="9" width="18" height="8" rx="2" /><path d="M6 14h12v7H6z" /></svg>
                        View & print
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {meta && meta.total > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 px-5 py-3 text-sm">
          <p className="tabular-nums text-stone-500">{meta.from ?? 0}–{meta.to ?? 0} of {meta.total}</p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPage((prev) => Math.max(1, prev - 1))}
              disabled={page <= 1 || loading}
              className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium text-stone-700 transition-colors hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Previous
            </button>
            <span className="tabular-nums text-stone-500">{page} / {lastPage}</span>
            <button
              type="button"
              onClick={() => setPage((prev) => Math.min(lastPage, prev + 1))}
              disabled={page >= lastPage || loading}
              className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium text-stone-700 transition-colors hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Next
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
