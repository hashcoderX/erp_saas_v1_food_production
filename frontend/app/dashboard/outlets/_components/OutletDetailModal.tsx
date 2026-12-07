'use client';

import { type ReactNode, useCallback, useEffect, useState } from 'react';
import axios from '@/lib/http';

/* ------------------------------------------------------------------ types */

type Row = Record<string, unknown>;
type Share = { key: string; label: string; count?: number; quantity?: number; amount?: number; value?: number; share?: number };
type Cashier = { id: number; name: string; counter: string; status: string; email: string | null; device: string | null; printer: string | null; cash_drawer: boolean; scanner: boolean };
type Profile = {
  id: number;
  name: string;
  code: string;
  status: string;
  business_model: string | null;
  discount_percent: number;
  payment_terms: string | null;
  credit_days: number | null;
  manager_name: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  created_at: string | null;
  login: { name: string; email: string } | null;
  cashiers: Cashier[];
};
type Summary = {
  outlet: Profile;
  from: string;
  to: string;
  generated_at: string;
  today: Row | null;
  sales: {
    totals: Record<string, number>;
    previous: Record<string, number> & { from: string; to: string };
    series: { date: string; weekday: string; bills: number; sales: number }[];
    top_items: { id: number | null; name: string; quantity: number; net: number; share: number }[];
    mix: { payment_types: { key: string; label: string; bills: number; sales: number; share: number }[] };
  };
  stock: { summary: Record<string, number>; low: Row[] };
  reorder: Record<string, number>;
  cash: { summary: Record<string, number>; previous?: Record<string, number>; by_category: Share[]; by_paid_from: Share[] };
  rent: { rows: { month: string; label: string; cells: Record<string, { amount: number; state: string }>; total: number }[]; summary: Record<string, number> };
  returns: { summary: Record<string, number>; by_reason: Share[]; by_waste_reason: Share[]; top_items: { id: number; name: string; quantity: number; value: number }[] };
  pending: { deliveries: number; returns: number; handovers: number; handover_amount: number };
};

type Tab = 'overview' | 'sales' | 'stock' | 'cash' | 'returns' | 'pnl' | 'balance' | 'details';
const TABS: { key: Tab; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'sales', label: 'Sales' },
  { key: 'stock', label: 'Stock' },
  { key: 'cash', label: 'Expenses & cash' },
  { key: 'returns', label: 'Returns & waste' },
  { key: 'pnl', label: 'Profit & loss' },
  { key: 'balance', label: 'Balance sheet' },
  { key: 'details', label: 'Details & team' },
];

type Range = 'today' | 'last7' | 'month' | 'last_month' | 'custom';
const RANGES: { key: Range; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'last7', label: 'Last 7 days' },
  { key: 'month', label: 'This month' },
  { key: 'last_month', label: 'Last month' },
  { key: 'custom', label: 'Pick dates' },
];
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function rangeDays(r: Range): { from: string; to: string } {
  const n = new Date();
  const day = (o: number) => iso(new Date(n.getFullYear(), n.getMonth(), n.getDate() + o));
  if (r === 'today') return { from: day(0), to: day(0) };
  if (r === 'last7') return { from: day(-6), to: day(0) };
  if (r === 'last_month') return { from: iso(new Date(n.getFullYear(), n.getMonth() - 1, 1)), to: iso(new Date(n.getFullYear(), n.getMonth(), 0)) };
  return { from: iso(new Date(n.getFullYear(), n.getMonth(), 1)), to: day(0) };
}

/* ------------------------------------------------------------------ format */

const money = (v: unknown) => Number(v ?? 0).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qty = (v: unknown) => {
  const n = Number(v ?? 0);
  return Number.isInteger(n) ? n.toLocaleString('en-LK') : n.toLocaleString('en-LK', { maximumFractionDigits: 3 });
};
const dayLong = (d: string) => {
  const x = new Date(`${d.slice(0, 10)}T00:00:00`);
  return Number.isNaN(x.getTime()) ? d : x.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};
const dayShort = (d: string) => {
  const x = new Date(`${d}T00:00:00`);
  return Number.isNaN(x.getTime()) ? d : x.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};
const dateTime = (v: unknown) => {
  if (!v) return '—';
  const x = new Date(String(v));
  return Number.isNaN(x.getTime()) ? String(v) : x.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};
const label = (s: unknown) => (s ? String(s).replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) : '—');
function change(now: number, before: number): { text: string; up: boolean | null } {
  if (!before) return now ? { text: 'new', up: true } : { text: '—', up: null };
  const p = ((now - before) / before) * 100;
  if (Math.abs(p) < 0.5) return { text: 'same', up: null };
  return { text: `${p > 0 ? '▲' : '▼'} ${Math.abs(p).toFixed(Math.abs(p) < 10 ? 1 : 0)}%`, up: p > 0 };
}

/* ------------------------------------------------------------------ report specs */

type Kind = 'text' | 'money' | 'qty' | 'pct' | 'date' | 'datetime' | 'signed';
type Col = { key: string; label: string; kind?: Kind; get?: (r: Row) => ReactNode; strong?: boolean };
type ReportSpec = { key: string; label: string; period: boolean; rows?: (d: Row) => Row[]; cols: Col[]; note?: string };

const signed = (v: unknown) => {
  if (v === null || v === undefined) return '—';
  const n = Number(v);
  if (Math.abs(n) < 0.005) return 'matches';
  return <span className={n > 0 ? 'text-emerald-700' : 'text-red-600'}>{`${n > 0 ? '+' : '−'}${money(Math.abs(n))}`}</span>;
};
const levelTag = (l: unknown) => {
  const s = String(l);
  const cls = s === 'out' ? 'bg-red-50 text-red-700 ring-red-200' : s === 'low' ? 'bg-amber-50 text-amber-800 ring-amber-200' : 'bg-emerald-50 text-emerald-700 ring-emerald-200';
  return <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ring-1 ring-inset ${cls}`}>{s === 'out' ? 'Sold out' : s === 'low' ? 'Running low' : 'In stock'}</span>;
};

const REPORTS: Record<'sales' | 'stock' | 'cash' | 'returns', ReportSpec[]> = {
  sales: [
    {
      key: 'daily', label: 'Daily sales', period: true,
      cols: [
        { key: 'date', label: 'Day', get: (r) => `${r.weekday} ${dayLong(String(r.date))}` },
        { key: 'bills', label: 'Bills', kind: 'qty' }, { key: 'items', label: 'Items', kind: 'qty' }, { key: 'discount', label: 'Discount', kind: 'money' },
        { key: 'sales', label: 'Net sales', kind: 'money', strong: true }, { key: 'cash', label: 'Cash', kind: 'money' }, { key: 'card', label: 'Card', kind: 'money' },
        { key: 'credit', label: 'Credit', kind: 'money' }, { key: 'average', label: 'Avg bill', kind: 'money' },
      ],
    },
    {
      key: 'items', label: 'By item', period: true,
      cols: [
        { key: 'name', label: 'Item', strong: true }, { key: 'category', label: 'Category' }, { key: 'quantity', label: 'Qty', kind: 'qty' }, { key: 'bills', label: 'Bills', kind: 'qty' },
        { key: 'average_price', label: 'Avg price', kind: 'money' }, { key: 'net', label: 'Net sales', kind: 'money', strong: true }, { key: 'margin', label: 'Est. margin', kind: 'money' },
        { key: 'share', label: 'Share', kind: 'pct' },
      ],
    },
    {
      key: 'categories', label: 'By category', period: true,
      cols: [
        { key: 'category', label: 'Category', strong: true }, { key: 'items', label: 'Items', kind: 'qty' }, { key: 'quantity', label: 'Qty', kind: 'qty' },
        { key: 'net', label: 'Net sales', kind: 'money', strong: true }, { key: 'margin', label: 'Est. margin', kind: 'money' }, { key: 'share', label: 'Share', kind: 'pct' },
      ],
    },
    {
      key: 'cashiers', label: 'By cashier', period: true,
      cols: [
        { key: 'name', label: 'Cashier', strong: true }, { key: 'counter', label: 'Counter' }, { key: 'bills', label: 'Bills', kind: 'qty' },
        { key: 'sales', label: 'Net sales', kind: 'money', strong: true }, { key: 'cash', label: 'Cash', kind: 'money' }, { key: 'card', label: 'Card', kind: 'money' },
        { key: 'discount', label: 'Discounts', kind: 'money' }, { key: 'average', label: 'Avg bill', kind: 'money' },
      ],
    },
    {
      key: 'hours', label: 'Busy hours', period: true, rows: (d) => ((d.hours as Row[]) ?? []).filter((h) => Number(h.bills) > 0),
      cols: [{ key: 'label', label: 'Hour' }, { key: 'bills', label: 'Bills', kind: 'qty' }, { key: 'sales', label: 'Net sales', kind: 'money', strong: true }, { key: 'average', label: 'Avg bill', kind: 'money' }],
    },
  ],
  stock: [
    {
      key: 'on_hand', label: 'Stock on hand', period: false,
      cols: [
        { key: 'name', label: 'Item', strong: true }, { key: 'category', label: 'Category' }, { key: 'received', label: 'Received', kind: 'qty' }, { key: 'sold', label: 'Sold', kind: 'qty' },
        { key: 'returned', label: 'Returned', kind: 'qty' }, { key: 'on_tables', label: 'On tables', kind: 'qty' }, { key: 'available', label: 'Available', kind: 'qty', strong: true },
        { key: 'minimum', label: 'Min', kind: 'qty' }, { key: 'days_cover', label: 'Lasts (days)', get: (r) => (r.days_cover === null ? '—' : qty(r.days_cover)) },
        { key: 'value', label: 'Value', kind: 'money' }, { key: 'level', label: 'Status', get: (r) => levelTag(r.level) },
      ],
      note: 'Available = received − sold − sent back to the factory − served on open tables. "Lasts" uses the last 14 days of sales.',
    },
    {
      key: 'movement', label: 'Movement', period: true,
      cols: [
        { key: 'name', label: 'Item', strong: true }, { key: 'opening', label: 'Opening', kind: 'qty' }, { key: 'received', label: '+ Received', kind: 'qty' },
        { key: 'sold', label: '− Sold', kind: 'qty' }, { key: 'returned', label: '− Sent back', kind: 'qty' }, { key: 'closing', label: 'Closing', kind: 'qty', strong: true },
        { key: 'closing_value', label: 'Closing value', kind: 'money' },
      ],
    },
    {
      key: 'received', label: 'Received', period: true,
      cols: [
        { key: 'at', label: 'Received', kind: 'datetime' }, { key: 'reference', label: 'Delivery', strong: true },
        { key: 'lines', label: 'Items', get: (r) => ((r.lines as Row[]) ?? []).map((l) => `${l.name} ${qty(l.received || l.sent)}`).join(' · ') },
        { key: 'status', label: 'Status', get: (r) => label(r.status) }, { key: 'sent', label: 'Sent', kind: 'qty' }, { key: 'received', label: 'Received', kind: 'qty', strong: true },
        { key: 'short', label: 'Short', kind: 'qty' }, { key: 'value', label: 'Value', kind: 'money' }, { key: 'invoice', label: 'Invoice', kind: 'money' },
      ],
    },
    {
      key: 'reorder', label: 'Reorder list', period: false,
      cols: [
        { key: 'name', label: 'Item', strong: true }, { key: 'reason', label: 'Why' }, { key: 'available', label: 'Available', kind: 'qty' }, { key: 'minimum', label: 'Min', kind: 'qty' },
        { key: 'per_day', label: 'Sells / day', kind: 'qty' }, { key: 'incoming', label: 'On the way', kind: 'qty' }, { key: 'suggested', label: 'Ask for', kind: 'qty', strong: true },
      ],
    },
    {
      key: 'slow', label: 'Slow movers', period: true,
      cols: [
        { key: 'name', label: 'Item', strong: true }, { key: 'available', label: 'Available', kind: 'qty' }, { key: 'value', label: 'Value', kind: 'money' },
        { key: 'sold_in_period', label: 'Sold in period', kind: 'qty', strong: true }, { key: 'last_sale_at', label: 'Last sold', kind: 'datetime' },
        { key: 'stock_days', label: 'Stock lasts (days)', get: (r) => (r.stock_days === null ? '—' : qty(r.stock_days)) },
      ],
    },
  ],
  cash: [
    {
      key: 'daily', label: 'Daily cash', period: true,
      cols: [
        { key: 'date', label: 'Day', get: (r) => `${r.weekday} ${dayLong(String(r.date))}` }, { key: 'sales', label: 'Sales', kind: 'money' }, { key: 'cash', label: 'Cash', kind: 'money', strong: true },
        { key: 'card', label: 'Card', kind: 'money' }, { key: 'credit', label: 'Credit', kind: 'money' }, { key: 'drawer_expenses', label: 'Drawer exp.', kind: 'money' },
        { key: 'other_expenses', label: 'Other exp.', kind: 'money' }, { key: 'handed_over', label: 'Handed over', kind: 'money' }, { key: 'expected', label: 'Expected', kind: 'money' },
        { key: 'counted', label: 'Counted', get: (r) => (r.counted === null ? (r.drawer === 'open' ? 'open' : '—') : money(r.counted)) }, { key: 'difference', label: 'Over / short', kind: 'signed' },
      ],
    },
    {
      key: 'cashups', label: 'Drawer cash-ups', period: true,
      cols: [
        { key: 'date', label: 'Day', get: (r) => `${r.weekday} ${dayLong(String(r.date))}` }, { key: 'opened_by', label: 'Opened by' }, { key: 'closed_by', label: 'Closed by' },
        { key: 'opening', label: 'Float', kind: 'money' }, { key: 'cash', label: '+ Cash', kind: 'money' }, { key: 'drawer_expenses', label: '− Expenses', kind: 'money' },
        { key: 'expected', label: 'Expected', kind: 'money' }, { key: 'counted', label: 'Counted', get: (r) => (r.counted === null ? 'open' : money(r.counted)) },
        { key: 'difference', label: 'Over / short', kind: 'signed' }, { key: 'handed_over', label: 'Handed over', kind: 'money' },
      ],
    },
    {
      key: 'expenses', label: 'Expenses', period: true,
      cols: [
        { key: 'date', label: 'Date', kind: 'date' }, { key: 'category_label', label: 'Category', strong: true }, { key: 'period', label: 'For month' },
        { key: 'payee', label: 'Payee / note', get: (r) => [r.payee, r.description].filter(Boolean).join(' · ') || '—' }, { key: 'paid_from', label: 'Paid from', get: (r) => label(r.paid_from) },
        { key: 'reference', label: 'Reference' }, { key: 'recorded_by', label: 'By' }, { key: 'amount', label: 'Amount', kind: 'money', strong: true },
      ],
    },
    {
      key: 'monthly', label: 'Rent & bills', period: true,
      cols: [
        { key: 'label', label: 'Month', strong: true },
        ...['rent', 'electricity', 'water', 'phone_internet'].map((k) => ({
          key: k, label: label(k).replace('Phone internet', 'Phone & internet'),
          get: (r: Row) => {
            const c = (r.cells as Record<string, { amount: number; state: string }>)[k];
            if (!c) return '—';
            if (c.state === 'missing') return <span className="font-medium text-red-600">Not paid</span>;
            if (c.state === 'due') return <span className="text-stone-400">due</span>;
            return <span className={c.state === 'twice' ? 'text-amber-700' : ''}>{money(c.amount)}{c.state === 'twice' ? ' (twice)' : ''}</span>;
          },
        })),
        { key: 'total', label: 'Total', kind: 'money', strong: true },
      ],
    },
    {
      key: 'handovers', label: 'Cash handed over', period: true,
      cols: [
        { key: 'date', label: 'Drawer day', kind: 'date' }, { key: 'requested_at', label: 'Sent', kind: 'datetime' }, { key: 'by', label: 'By' }, { key: 'note', label: 'Note' },
        { key: 'status', label: 'Status', get: (r) => label(r.status) }, { key: 'amount', label: 'Amount', kind: 'money', strong: true },
      ],
    },
  ],
  returns: [
    {
      key: 'returns', label: 'Returns', period: true,
      cols: [
        { key: 'sent_at', label: 'Sent', kind: 'datetime' }, { key: 'reference', label: 'Return', strong: true }, { key: 'reason', label: 'Reason', get: (r) => label(r.reason) },
        { key: 'status', label: 'Status', get: (r) => label(r.status) },
        { key: 'lines', label: 'Items', get: (r) => ((r.lines as Row[]) ?? []).map((l) => `${l.name} ${qty(l.quantity)}`).join(' · ') },
        { key: 'total_quantity', label: 'Sent back', kind: 'qty' }, { key: 'restocked_total', label: 'To stock', kind: 'qty' }, { key: 'wasted_total', label: 'Waste', kind: 'qty' },
        { key: 'value_at_sell_price', label: 'Sell value', kind: 'money', strong: true },
      ],
    },
    {
      key: 'waste', label: 'Waste', period: true, rows: (d) => (d.by_item as Row[]) ?? [],
      cols: [
        { key: 'name', label: 'Item', strong: true }, { key: 'times', label: 'Times', kind: 'qty' }, { key: 'quantity', label: 'Wasted', kind: 'qty', strong: true },
        { key: 'damaged', label: 'Damaged', kind: 'qty' }, { key: 'expired', label: 'Expired', kind: 'qty' }, { key: 'unusable', label: 'Unusable', kind: 'qty' },
        { key: 'cost', label: 'Cost', kind: 'money', strong: true }, { key: 'value', label: 'Sell value', kind: 'money' },
      ],
    },
    {
      key: 'items', label: 'Return rate by item', period: true,
      cols: [
        { key: 'name', label: 'Item', strong: true }, { key: 'received', label: 'Received', kind: 'qty' }, { key: 'sold', label: 'Sold', kind: 'qty' }, { key: 'returned', label: 'Sent back', kind: 'qty' },
        { key: 'wasted', label: 'Wasted', kind: 'qty' }, { key: 'sell_rate', label: 'Sold %', kind: 'pct' },
        { key: 'return_rate', label: 'Return %', get: (r) => (r.return_rate === null ? '—' : <span className={Number(r.return_rate) >= 20 ? 'font-semibold text-amber-700' : ''}>{Number(r.return_rate).toFixed(1)}%</span>) },
        { key: 'waste_rate', label: 'Waste %', kind: 'pct' }, { key: 'waste_cost', label: 'Waste cost', kind: 'money' },
      ],
      note: 'An item that keeps coming back at 20% or more is being over-sent: send this outlet less of it.',
    },
    {
      key: 'deliveries', label: 'Delivery issues', period: true,
      cols: [
        { key: 'at', label: 'Checked in', kind: 'datetime' }, { key: 'reference', label: 'Delivery', strong: true }, { key: 'status', label: 'Problem', get: (r) => label(r.status) },
        { key: 'lines', label: 'Items', get: (r) => ((r.lines as Row[]) ?? []).map((l) => `${l.name}: ${qty(l.received)} of ${qty(l.sent)}`).join(' · ') },
        { key: 'note', label: 'Note' }, { key: 'short', label: 'Not received', kind: 'qty', strong: true }, { key: 'value', label: 'Value', kind: 'money' },
      ],
    },
    {
      key: 'voids', label: 'Table voids', period: true,
      cols: [
        { key: 'at', label: 'When', kind: 'datetime' }, { key: 'table', label: 'Table' }, { key: 'name', label: 'Item', strong: true }, { key: 'quantity', label: 'Qty', kind: 'qty' },
        { key: 'value', label: 'Value', kind: 'money' }, { key: 'reason', label: 'Reason' }, { key: 'by', label: 'By' },
      ],
    },
  ],
};

/* ------------------------------------------------------------------ modal */

/**
 * One outlet, everything about it: how the business is going, its stock, expenses and cash, returns and
 * waste, and its details and team. Figures are the same ones the outlet sees in its own POS reports.
 */
export default function OutletDetailModal({ outletId, outletName, token, onClose }: { outletId: number; outletName: string; token: string; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>('overview');
  const [range, setRange] = useState<Range>('month');
  const [period, setPeriod] = useState(rangeDays('month'));
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const get = useCallback(
    (params: Record<string, string>) => axios.get(`/api/outlets/${outletId}/overview`, { headers: { Authorization: `Bearer ${token}` }, params }),
    [outletId, token],
  );

  const loadSummary = useCallback(async () => {
    setLoading(true);
    try {
      const res = await get({ section: 'summary', from: period.from, to: period.to });
      setSummary(res.data?.data ?? null);
      setError('');
    } catch (err) {
      const e = err as { response?: { data?: { message?: string } } };
      setError(e.response?.data?.message ?? "Couldn't load this outlet.");
    } finally {
      setLoading(false);
    }
  }, [get, period]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const o = summary?.outlet;
  const franchise = o?.business_model === 'franchise';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/50 p-2 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="outlet-detail-title" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="flex h-[94vh] w-full max-w-[1400px] flex-col overflow-hidden rounded-xl bg-stone-50 shadow-2xl">
        {/* Header */}
        <div className="border-b border-stone-200 bg-white px-6 pt-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 id="outlet-detail-title" className="text-xl font-semibold text-stone-900">{o?.name ?? outletName}</h3>
                {o && (
                  <>
                    <span className="rounded bg-stone-100 px-1.5 py-0.5 font-mono text-xs text-stone-600">{o.code}</span>
                    <span className={`inline-flex items-center gap-1.5 text-xs ${o.status === 'active' ? 'text-emerald-700' : 'text-stone-500'}`}>
                      <span className={`h-1.5 w-1.5 rounded-full ${o.status === 'active' ? 'bg-emerald-500' : 'bg-stone-400'}`} />
                      {o.status === 'active' ? 'Active' : 'Inactive'}
                    </span>
                    <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${franchise ? 'bg-violet-50 text-violet-700' : 'bg-sky-50 text-sky-700'}`}>
                      {franchise ? `Franchise · ${o.discount_percent}% off` : 'Company owned'}
                    </span>
                  </>
                )}
              </div>
              <p className="mt-1 text-sm text-stone-500">
                {[o?.manager_name && `Manager ${o.manager_name}`, o?.phone, o?.address].filter(Boolean).join(' · ') || 'Business, stock, expenses and returns for this outlet'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex flex-wrap gap-1" role="tablist" aria-label="Period">
                {RANGES.map((r) => (
                  <button
                    key={r.key}
                    type="button"
                    role="tab"
                    aria-selected={range === r.key}
                    onClick={() => {
                      setRange(r.key);
                      if (r.key !== 'custom') setPeriod(rangeDays(r.key));
                    }}
                    className={`rounded-full px-3 py-1 text-xs font-medium ${range === r.key ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-600 hover:bg-stone-200'}`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
              {range === 'custom' && (
                <div className="flex items-center gap-1 text-xs">
                  <input type="date" value={period.from} max={period.to} onChange={(e) => e.target.value && setPeriod((p) => ({ ...p, from: e.target.value }))} className="rounded border border-stone-300 px-2 py-1" aria-label="From" />
                  <span className="text-stone-400">to</span>
                  <input type="date" value={period.to} min={period.from} max={iso(new Date())} onChange={(e) => e.target.value && setPeriod((p) => ({ ...p, to: e.target.value }))} className="rounded border border-stone-300 px-2 py-1" aria-label="To" />
                </div>
              )}
              <button type="button" onClick={onClose} className="ml-2 rounded-md p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Close">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5" aria-hidden="true">
                  <path strokeLinecap="round" d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
          </div>
          <nav className="mt-4 flex gap-5 overflow-x-auto" role="tablist" aria-label="Outlet sections">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key)}
                className={`whitespace-nowrap border-b-2 pb-2.5 text-sm ${tab === t.key ? 'border-stone-900 font-medium text-stone-900' : 'border-transparent text-stone-500 hover:text-stone-800'}`}
              >
                {t.label}
              </button>
            ))}
          </nav>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {error && (
            <div className="mb-4 flex items-center justify-between rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
              <span>{error}</span>
              <button type="button" onClick={loadSummary} className="font-medium underline">Try again</button>
            </div>
          )}
          {tab === 'overview' && (summary ? <Overview s={summary} loading={loading} onTab={setTab} /> : <Skeleton />)}
          {tab === 'details' && (summary ? <Details o={summary.outlet} /> : <Skeleton />)}
          {tab === 'pnl' && <PnlTab period={period} get={get} />}
          {tab === 'balance' && <BalanceTab asAt={period.to} get={get} />}
          {(tab === 'sales' || tab === 'stock' || tab === 'cash' || tab === 'returns') && <ReportTab key={tab} section={tab} period={period} get={get} franchise={franchise} />}
        </div>
      </div>
    </div>
  );
}

function Skeleton() {
  return (
    <div className="space-y-4" aria-busy="true">
      <div className="h-24 animate-pulse rounded-lg bg-stone-200/70" />
      <div className="h-64 animate-pulse rounded-lg bg-stone-200/70" />
    </div>
  );
}

/* ------------------------------------------------------------------ overview */

function Stat({ title, value, isMoney = true, note, delta, tone }: { title: string; value: number; isMoney?: boolean; note?: ReactNode; delta?: { text: string; up: boolean | null }; tone?: 'bad' | 'warn' }) {
  return (
    <div className="px-5 py-4">
      <dt className="text-xs text-stone-500">{title}</dt>
      <dd className={`mt-1 text-2xl font-semibold tabular-nums tracking-tight ${tone === 'bad' ? 'text-red-600' : tone === 'warn' ? 'text-amber-700' : 'text-stone-900'}`}>
        {isMoney && <span className="mr-1 text-sm font-normal text-stone-400">Rs</span>}
        {isMoney ? money(value) : qty(value)}
      </dd>
      <dd className="mt-0.5 text-xs text-stone-500">
        {delta && <span className={`mr-1 font-medium ${delta.up === null ? 'text-stone-500' : delta.up ? 'text-emerald-700' : 'text-red-600'}`}>{delta.text}</span>}
        {note}
      </dd>
    </div>
  );
}

function Card({ title, hint, action, children }: { title: string; hint?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-stone-200 bg-white shadow-sm">
      <div className="flex items-baseline justify-between gap-3 border-b border-stone-100 px-5 py-3">
        <h4 className="font-semibold text-stone-900">{title}</h4>
        <div className="flex items-baseline gap-3 text-xs text-stone-500">
          {hint}
          {action}
        </div>
      </div>
      <div className="px-5 py-4">{children}</div>
    </section>
  );
}

function Bars({ rows, value, labelOf, detail }: { rows: Row[]; value: (r: Row) => number; labelOf: (r: Row) => string; detail?: (r: Row) => string }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(...rows.map(value), 0);
  const top = max <= 0 ? 0 : (() => { const p = 10 ** Math.floor(Math.log10(max)); const n = max / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; })();
  const every = rows.length > 31 ? Math.ceil(rows.length / 12) : rows.length > 16 ? 2 : 1;
  const h = hover === null ? null : rows[hover];
  return (
    <figure className="relative" onMouseLeave={() => setHover(null)}>
      <div className="flex">
        <div className="flex h-44 w-12 flex-col justify-between pr-2 text-right font-mono text-[10px] text-stone-400" aria-hidden="true">
          <span>{top >= 1000 ? `${top / 1000}k` : top}</span>
          <span>{top / 2 >= 1000 ? `${top / 2000}k` : top / 2}</span>
          <span>0</span>
        </div>
        <div className="relative flex-1">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-44 border-b border-stone-300" aria-hidden="true">
            <div className="h-1/2 border-b border-dashed border-stone-200" />
          </div>
          <div className="relative grid h-44 items-end gap-[2px]" style={{ gridTemplateColumns: `repeat(${rows.length}, minmax(0, 1fr))` }}>
            {rows.map((r, i) => (
              <button
                key={i}
                type="button"
                className="flex h-full items-end focus:outline-none"
                onMouseEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                aria-label={`${labelOf(r)}: Rs ${money(value(r))}`}
              >
                <span className={`block w-full rounded-t ${hover === i ? 'bg-emerald-700' : 'bg-emerald-600'}`} style={{ height: top ? `${(value(r) / top) * 100}%` : 0 }} />
              </button>
            ))}
          </div>
          <div className="mt-1 grid text-center text-[10px] text-stone-400" style={{ gridTemplateColumns: `repeat(${rows.length}, minmax(0, 1fr))` }} aria-hidden="true">
            {rows.map((r, i) => (
              <span key={i} className="truncate">{i % every === 0 ? labelOf(r) : ''}</span>
            ))}
          </div>
          {h && hover !== null && (
            <div className="pointer-events-none absolute -top-2 z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded border border-stone-300 bg-white px-2.5 py-1.5 text-xs shadow" style={{ left: `${((hover + 0.5) / rows.length) * 100}%` }}>
              <div className="font-medium text-stone-900">{labelOf(h)}</div>
              <div className="tabular-nums">Rs {money(value(h))}</div>
              {detail && <div className="text-stone-500">{detail(h)}</div>}
            </div>
          )}
        </div>
      </div>
    </figure>
  );
}

function ShareList({ rows, amountKey = 'amount', empty }: { rows: Share[]; amountKey?: 'amount' | 'value' | 'quantity'; empty: string }) {
  const live = rows.filter((r) => Number(r[amountKey] ?? 0) > 0);
  if (!live.length) return <p className="py-4 text-center text-sm text-stone-400">{empty}</p>;
  const total = live.reduce((t, r) => t + Number(r[amountKey] ?? 0), 0);
  return (
    <ul className="space-y-2.5">
      {live.map((r) => {
        const v = Number(r[amountKey] ?? 0);
        const pct = r.share ?? (total ? (v / total) * 100 : 0);
        return (
          <li key={r.key}>
            <div className="flex justify-between text-sm">
              <span className="text-stone-700">{r.label}</span>
              <span className="tabular-nums text-stone-900">{amountKey === 'quantity' ? qty(v) : `Rs ${money(v)}`} <span className="text-xs text-stone-400">· {pct.toFixed(0)}%</span></span>
            </div>
            <div className="mt-1 h-1.5 rounded-full bg-stone-100">
              <div className="h-1.5 rounded-full bg-emerald-600" style={{ width: `${Math.min(pct, 100)}%` }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Overview({ s, loading, onTab }: { s: Summary; loading: boolean; onTab: (t: Tab) => void }) {
  const t = s.sales.totals;
  const p = s.sales.previous;
  const st = s.stock.summary;
  const c = s.cash.summary;
  const r = s.returns.summary;
  const today = s.today;
  const pend = s.pending;
  const franchise = s.outlet.business_model === 'franchise';
  const flags = [
    pend.deliveries ? `${pend.deliveries} ${pend.deliveries === 1 ? 'delivery' : 'deliveries'} not checked in yet` : '',
    pend.returns ? `${pend.returns} ${pend.returns === 1 ? 'return' : 'returns'} waiting to be counted in at the store` : '',
    pend.handovers ? `Rs ${money(pend.handover_amount)} cash handed over, waiting to be accepted` : '',
    s.rent.summary.rent_missing ? `Rent not recorded for ${s.rent.summary.rent_missing} past ${s.rent.summary.rent_missing === 1 ? 'month' : 'months'}` : '',
    st.out ? `${st.out} ${st.out === 1 ? 'item' : 'items'} sold out` : '',
  ].filter(Boolean);
  const view = (tab: Tab) => (
    <button type="button" onClick={() => onTab(tab)} className="text-emerald-700 hover:underline">
      Details
    </button>
  );

  return (
    <div className={`space-y-5 ${loading ? 'opacity-60 transition-opacity' : ''}`}>
      <p className="text-xs text-stone-500">
        {dayLong(s.from)}{s.from !== s.to ? ` – ${dayLong(s.to)}` : ''} · compared with {dayLong(p.from)}{p.from !== p.to ? ` – ${dayLong(p.to)}` : ''}
      </p>

      {flags.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {flags.map((f) => (
            <li key={f} className="rounded-full bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800 ring-1 ring-inset ring-amber-200">{f}</li>
          ))}
        </ul>
      )}

      <dl className="grid grid-cols-2 divide-stone-100 rounded-lg border border-stone-200 bg-white lg:grid-cols-6 lg:divide-x [&>div]:border-stone-100 max-lg:[&>div]:border-b">
        <Stat title="Sales" value={t.sales} delta={change(t.sales, p.sales)} note={`${t.bills} bills · avg Rs ${money(t.average)}`} />
        <Stat title="Est. margin" value={t.margin} note="at current cost" />
        <Stat title="Cash today" value={Number(today?.cash ?? 0)} note={today ? (today.drawer === 'open' ? 'drawer open' : today.drawer === 'closed' ? `closed · ${today.difference === null ? '' : Math.abs(Number(today.difference)) < 0.005 ? 'count matched' : `${Number(today.difference) > 0 ? 'over' : 'short'} Rs ${money(Math.abs(Number(today.difference)))}`}` : 'drawer not opened') : '—'} />
        <Stat title={franchise ? 'Stock (outlet price)' : 'Stock value'} value={franchise ? st.outlet_value : st.value} note={`${qty(st.units)} units · ${st.items - st.out} items`} />
        <Stat title="Expenses" value={c.expenses} delta={s.cash.previous ? change(c.expenses, s.cash.previous.expenses) : undefined} note={`Rs ${money(c.drawer_expenses)} from the drawer`} tone={c.expenses > t.sales && c.expenses > 0 ? 'warn' : undefined} />
        <Stat title="Sent back · wasted" value={r.units} isMoney={false} note={`${r.return_rate}% of received · ${qty(r.wasted)} wasted (Rs ${money(r.waste_cost)})`} tone={r.return_rate >= 20 ? 'warn' : undefined} />
      </dl>

      <div className="grid gap-5 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <Card title="Sales per day" hint={`Rs ${money(t.sales)} · cash ${money(t.cash)} · card ${money(t.card)}${t.credit ? ` · credit ${money(t.credit)}` : ''}`} action={view('sales')}>
            {s.sales.series.length > 1 ? (
              <Bars rows={s.sales.series as unknown as Row[]} value={(x) => Number(x.sales)} labelOf={(x) => dayShort(String(x.date))} detail={(x) => `${x.bills} bills`} />
            ) : (
              <p className="py-10 text-center text-sm text-stone-400">{s.sales.series.length ? `One day: Rs ${money(t.sales)} from ${t.bills} bills.` : 'No sales in this period.'}</p>
            )}
          </Card>
        </div>
        <Card title="Top items" hint="by sales" action={view('sales')}>
          {s.sales.top_items.length ? (
            <ol className="space-y-2">
              {s.sales.top_items.slice(0, 7).map((it, i) => (
                <li key={`${it.id}-${it.name}`} className="flex items-baseline gap-2 text-sm">
                  <span className="w-4 text-xs text-stone-400">{i + 1}</span>
                  <span className="flex-1 truncate text-stone-800">{it.name}</span>
                  <span className="text-xs tabular-nums text-stone-500">{qty(it.quantity)}</span>
                  <span className="w-24 text-right tabular-nums font-medium text-stone-900">{money(it.net)}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="py-6 text-center text-sm text-stone-400">No sales in this period.</p>
          )}
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-2 xl:grid-cols-4">
        <Card title="Stock needing attention" hint={`${st.low} low · ${st.out} out`} action={view('stock')}>
          {s.stock.low.length ? (
            <ul className="divide-y divide-stone-100 text-sm">
              {s.stock.low.slice(0, 8).map((it) => (
                <li key={String(it.id)} className="flex items-center justify-between gap-2 py-1.5">
                  <span className="truncate text-stone-800">{String(it.name)}</span>
                  <span className="flex items-center gap-2">
                    <span className="tabular-nums text-stone-600">{qty(it.available)}</span>
                    {levelTag(it.level)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-6 text-center text-sm text-stone-400">Every item is above its minimum.</p>
          )}
          {s.reorder.items > 0 && <p className="mt-3 text-xs text-stone-500">Reorder list: {s.reorder.items} items, about {qty(s.reorder.units)} units.</p>}
        </Card>
        <Card title="Expenses" hint={`Rs ${money(c.expenses)}`} action={view('cash')}>
          <ShareList rows={s.cash.by_category} empty="No expenses in this period." />
        </Card>
        <Card title="Rent & bills" hint="last 3 months" action={view('cash')}>
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-stone-400">
              <tr>
                <th className="pb-1.5 font-normal">Month</th>
                <th className="pb-1.5 text-right font-normal">Rent</th>
                <th className="pb-1.5 text-right font-normal">Bills</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {s.rent.rows.map((m) => {
                const rent = m.cells.rent;
                const bills = ['electricity', 'water', 'phone_internet'].reduce((t2, k) => t2 + Number(m.cells[k]?.amount ?? 0), 0);
                return (
                  <tr key={m.month}>
                    <td className="py-1.5 text-stone-700">{m.label}</td>
                    <td className="py-1.5 text-right tabular-nums">
                      {rent?.state === 'missing' ? <span className="font-medium text-red-600">Not paid</span> : rent?.state === 'due' ? <span className="text-stone-400">due</span> : money(rent?.amount)}
                    </td>
                    <td className="py-1.5 text-right tabular-nums text-stone-600">{bills ? money(bills) : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
        <Card title="Returns & waste" hint={`${r.returns} returns`} action={view('returns')}>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div><dt className="text-xs text-stone-500">Sent back</dt><dd className="font-semibold tabular-nums">{qty(r.units)} <span className="text-xs font-normal text-stone-500">· Rs {money(r.value)}</span></dd></div>
            <div><dt className="text-xs text-stone-500">Back in stock</dt><dd className="font-semibold tabular-nums">{qty(r.restocked)}</dd></div>
            <div><dt className="text-xs text-stone-500">Wasted</dt><dd className="font-semibold tabular-nums text-red-600">{qty(r.wasted)} <span className="text-xs font-normal text-stone-500">· Rs {money(r.waste_cost)}</span></dd></div>
            <div><dt className="text-xs text-stone-500">Return rate</dt><dd className={`font-semibold tabular-nums ${r.return_rate >= 20 ? 'text-amber-700' : ''}`}>{r.return_rate}%</dd></div>
          </dl>
          {franchise && r.credit > 0 && <p className="mt-3 text-xs text-stone-500">Credit due to the outlet: Rs {money(r.credit)}</p>}
          {s.returns.top_items.length > 0 && (
            <p className="mt-3 text-xs text-stone-500">Most returned: {s.returns.top_items.slice(0, 3).map((x) => `${x.name} (${qty(x.quantity)})`).join(', ')}</p>
          )}
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="How customers paid" hint={`${t.bills} bills`}>
          <ShareList rows={s.sales.mix.payment_types.map((m) => ({ key: m.key, label: m.label, amount: m.sales, share: m.share }))} empty="No sales in this period." />
        </Card>
        <Card title="Cash position" hint="this period">
          <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
            <div><dt className="text-xs text-stone-500">Cash taken</dt><dd className="font-semibold tabular-nums">{money(c.cash)}</dd></div>
            <div><dt className="text-xs text-stone-500">Paid from drawer</dt><dd className="font-semibold tabular-nums">{money(c.drawer_expenses)}</dd></div>
            <div><dt className="text-xs text-stone-500">Handed over</dt><dd className="font-semibold tabular-nums">{money(c.handed_over)}</dd></div>
            <div><dt className="text-xs text-stone-500">Over / short</dt><dd className="font-semibold tabular-nums">{c.counted_days ? signed(c.difference) : '—'}</dd></div>
          </dl>
          <p className="mt-3 text-xs text-stone-500">{c.counted_days ? `${c.counted_days} closing counts, ${c.days_off} not matching.` : 'No closing counts in this period.'}</p>
        </Card>
      </div>
      <p className="text-right text-xs text-stone-400">Updated {dateTime(s.generated_at)}</p>
    </div>
  );
}

/* ------------------------------------------------------------------ report tabs */

function ReportTab({ section, period, get, franchise }: { section: 'sales' | 'stock' | 'cash' | 'returns'; period: { from: string; to: string }; get: (p: Record<string, string>) => Promise<{ data: { data?: Row } }>; franchise: boolean }) {
  const specs = REPORTS[section];
  const [key, setKey] = useState(specs[0].key);
  const [data, setData] = useState<Row | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const spec = specs.find((x) => x.key === key)!;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params: Record<string, string> = { section, report: key };
      if (spec.period) Object.assign(params, period);
      const res = await get(params);
      setData(res.data?.data ?? null);
      setError('');
    } catch (err) {
      const e = err as { response?: { data?: { message?: string } } };
      setError(e.response?.data?.message ?? "Couldn't load the report.");
    } finally {
      setLoading(false);
    }
  }, [get, section, key, spec.period, period]);

  useEffect(() => {
    load();
  }, [load]);

  const shown = data && data.report === key ? data : null;
  const rows = shown ? (spec.rows ? spec.rows(shown) : ((shown.rows as Row[]) ?? [])) : [];
  const cols = spec.cols.filter((c) => !(c.key === 'invoice' && !franchise));
  const summary = (shown?.summary ?? null) as Record<string, number> | null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Report">
          {specs.map((x) => (
            <button
              key={x.key}
              type="button"
              role="tab"
              aria-selected={key === x.key}
              onClick={() => setKey(x.key)}
              className={`rounded-lg border px-3 py-1.5 text-sm ${key === x.key ? 'border-stone-900 bg-stone-900 text-white' : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-50'}`}
            >
              {x.label}
            </button>
          ))}
        </div>
        <span className="text-xs text-stone-500">{spec.period ? `${dayLong(period.from)}${period.from !== period.to ? ` – ${dayLong(period.to)}` : ''}` : 'As of now'}</span>
      </div>

      {error && (
        <div className="flex items-center justify-between rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
          <span>{error}</span>
          <button type="button" onClick={load} className="font-medium underline">Try again</button>
        </div>
      )}

      {summary && <SummaryStrip section={section} report={key} s={summary} totals={(shown?.totals ?? null) as Record<string, number> | null} />}

      <div className={`overflow-hidden rounded-lg border border-stone-200 bg-white shadow-sm ${loading ? 'opacity-60' : ''}`}>
        {!shown ? (
          <div className="h-64 animate-pulse bg-stone-100" />
        ) : rows.length === 0 ? (
          <p className="p-10 text-center text-sm text-stone-500">Nothing to show for this period.</p>
        ) : (
          <div className="max-h-[60vh] overflow-auto">
            <table className="min-w-full text-sm">
              <thead className="sticky top-0 z-10 bg-stone-50 text-left text-xs text-stone-500">
                <tr>
                  {cols.map((c) => (
                    <th key={c.key + c.label} className={`whitespace-nowrap px-4 py-2.5 font-medium ${isNum(c) ? 'text-right' : ''}`}>{c.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {rows.map((r, i) => (
                  <tr key={String(r.id ?? r.reference ?? r.date ?? r.month ?? i) + i} className="hover:bg-stone-50">
                    {cols.map((c) => (
                      <td key={c.key + c.label} className={`px-4 py-2 align-top ${isNum(c) ? 'whitespace-nowrap text-right tabular-nums' : ''} ${c.strong ? 'font-medium text-stone-900' : 'text-stone-700'} ${c.key === 'lines' ? 'max-w-md text-xs text-stone-500' : ''}`}>
                        {cell(c, r)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {spec.note && <p className="text-xs text-stone-500">{spec.note}</p>}
    </div>
  );
}

const isNum = (c: Col) => c.kind === 'money' || c.kind === 'qty' || c.kind === 'pct' || c.kind === 'signed' || ['days_cover', 'stock_days', 'counted', 'return_rate', 'total'].includes(c.key);
function cell(c: Col, r: Row): ReactNode {
  if (c.get) return c.get(r);
  const v = r[c.key];
  if (v === null || v === undefined || v === '') return '—';
  switch (c.kind) {
    case 'money': return money(v);
    case 'qty': return qty(v);
    case 'pct': return `${Number(v).toFixed(1)}%`;
    case 'date': return dayLong(String(v));
    case 'datetime': return dateTime(v);
    case 'signed': return signed(v);
    default: return String(v);
  }
}

/** A few headline figures above each report, from what the report already returns. */
function SummaryStrip({ section, report, s, totals }: { section: string; report: string; s: Record<string, number>; totals: Record<string, number> | null }) {
  let items: [string, string][] = [];
  if (section === 'sales' && totals) items = [['Net sales', `Rs ${money(totals.sales)}`], ['Bills', qty(totals.bills)], ['Items sold', qty(totals.items)], ['Est. margin', `Rs ${money(totals.margin)}`]];
  else if (section === 'stock' && report === 'on_hand') items = [['Items in stock', qty(s.items - s.out)], ['Units', qty(s.units)], ['Value', `Rs ${money(s.value)}`], ['Low · out', `${s.low} · ${s.out}`]];
  else if (section === 'stock' && report === 'movement') items = [['Opening', qty(s.opening)], ['Received', qty(s.received)], ['Sold', qty(s.sold)], ['Closing', qty(s.closing)]];
  else if (section === 'stock' && report === 'received') items = [['Deliveries', qty(s.transfers)], ['Units', qty(s.units)], ['Short', qty(s.short)], ['Value', `Rs ${money(s.value)}`]];
  else if (section === 'stock' && report === 'reorder') items = [['Items', qty(s.items)], ['Sold out', qty(s.out)], ['Suggested units', qty(s.units)], ['Value', `Rs ${money(s.value)}`]];
  else if (section === 'stock' && report === 'slow') items = [['Items in stock', qty(s.items)], ['Not sold', qty(s.not_sold)], ['Value not selling', `Rs ${money(s.value_not_sold)}`]];
  else if (section === 'cash' && report === 'daily') items = [['Sales', `Rs ${money(s.sales)}`], ['Cash', `Rs ${money(s.cash)}`], ['Expenses', `Rs ${money(s.expenses)}`], ['Over / short', `Rs ${money(s.difference)}`]];
  else if (section === 'cash' && report === 'cashups') items = [['Drawer days', qty(s.days)], ['Matched', qty(s.matched)], ['Over', `Rs ${money(s.over)}`], ['Short', `Rs ${money(s.short)}`]];
  else if (section === 'cash' && report === 'expenses') items = [['Expenses', `Rs ${money(s.amount)}`], ['Recorded', qty(s.count)], ['Per day', `Rs ${money(s.per_day)}`], ['Voided', qty(s.voided)]];
  else if (section === 'cash' && report === 'monthly') items = [['Rent & bills', `Rs ${money(s.total)}`], ['Rent', `Rs ${money(s.rent)}`], ['Months without rent', qty(s.rent_missing)], ['Paid twice', qty(s.twice)]];
  else if (section === 'cash' && report === 'handovers') items = [['Handed over', `Rs ${money(s.amount)}`], ['Accepted', `Rs ${money(s.accepted)}`], ['Waiting', `Rs ${money(s.pending)}`], ['Rejected', `Rs ${money(s.rejected)}`]];
  else if (section === 'returns' && report === 'returns') items = [['Returns', qty(s.returns)], ['Units', qty(s.units)], ['Back in stock', qty(s.restocked)], ['Wasted', qty(s.wasted)]];
  else if (section === 'returns' && report === 'waste') items = [['Units wasted', qty(s.units)], ['Cost', `Rs ${money(s.cost)}`], ['Sell value', `Rs ${money(s.value)}`], ['Write-offs', qty(s.lines)]];
  else if (section === 'returns' && report === 'items') items = [['Received', qty(s.received)], ['Sold', qty(s.sold)], ['Return rate', `${s.return_rate}%`], ['Waste rate', `${s.waste_rate}%`]];
  else if (section === 'returns' && report === 'deliveries') items = [['Deliveries', qty(s.deliveries)], ['Short', qty(s.short)], ['Refused', qty(s.refused)], ['Value', `Rs ${money(s.value)}`]];
  else if (section === 'returns' && report === 'voids') items = [['Voided lines', qty(s.voids)], ['Units', qty(s.void_units)], ['Value', `Rs ${money(s.void_value)}`], ['Free items', qty(s.free_units)]];
  if (!items.length) return null;
  return (
    <dl className="grid grid-cols-2 divide-stone-100 rounded-lg border border-stone-200 bg-white sm:grid-cols-4 sm:divide-x">
      {items.map(([k, v]) => (
        <div key={k} className="px-4 py-3">
          <dt className="text-xs text-stone-500">{k}</dt>
          <dd className="mt-0.5 text-lg font-semibold tabular-nums text-stone-900">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/* ------------------------------------------------------------------ profit & loss */

type PnlLine = { key: string; label: string; kind: string; note: string | null; amount: number; compare: number };
type Pnl = {
  from: string;
  to: string;
  previous: { from: string; to: string };
  statement: PnlLine[];
  summary: Record<string, number | null>;
  previous_summary: Record<string, number>;
  months: { month: string; label: string; net_sales: number; gross_profit: number; losses: number; expenses: number; net_profit: number }[];
  items: { id: number; name: string; quantity: number; sales: number; cost: number; profit: number; margin: number | null }[];
};

/** The outlet's profit & loss for the period chosen above, against the period before. */
function PnlTab({ period, get }: { period: { from: string; to: string }; get: (p: Record<string, string>) => Promise<{ data: { data?: Row } }> }) {
  const [data, setData] = useState<Pnl | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await get({ section: 'pnl', from: period.from, to: period.to });
      setData((res.data?.data ?? null) as unknown as Pnl | null);
      setError('');
    } catch (err) {
      const e = err as { response?: { data?: { message?: string } } };
      setError(e.response?.data?.message ?? "Couldn't load the profit & loss.");
    } finally {
      setLoading(false);
    }
  }, [get, period.from, period.to]);

  useEffect(() => {
    load();
  }, [load]);

  const sm = (v: number) => (Math.abs(v) < 0.005 ? '0.00' : v < 0 ? `(${money(-v)})` : money(v));
  const span = (a: string, b: string) => (a === b ? dayLong(a) : `${dayLong(a)} – ${dayLong(b)}`);
  if (error) {
    return (
      <div className="flex items-center justify-between rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
        <span>{error}</span>
        <button type="button" onClick={load} className="font-medium underline">Try again</button>
      </div>
    );
  }
  if (!data) return <Skeleton />;
  const s = data.summary as Record<string, number>;
  const p = data.previous_summary;
  const be = data.summary.break_even_per_day;
  return (
    <div className={`space-y-5 ${loading ? 'opacity-60' : ''}`}>
      <dl className="grid grid-cols-2 divide-stone-100 rounded-lg border border-stone-200 bg-white lg:grid-cols-4 lg:divide-x">
        <Stat title="Net sales" value={s.net_sales} delta={change(s.net_sales, p.net_sales)} note={`${s.bills} bills`} />
        <Stat title="Gross profit" value={s.gross_profit} delta={change(s.gross_profit, p.gross_profit)} note={`margin ${s.gross_margin}%`} />
        <Stat title="Expenses & losses" value={s.expenses + s.losses} note={`expenses Rs ${money(s.expenses)} · losses Rs ${money(s.losses)}`} />
        <Stat title={s.net_profit >= 0 ? 'Net profit' : 'Net loss'} value={s.net_profit} delta={change(s.net_profit, p.net_profit)} note={`net margin ${s.net_margin}%`} tone={s.net_profit < 0 ? 'bad' : undefined} />
      </dl>
      {be !== null && be > 0 && (
        <p className="text-sm text-stone-600">
          Break-even: about <span className="font-medium text-stone-900">Rs {money(be)}</span> of sales a day covers expenses and losses at this margin. It averaged Rs{' '}
          {money(s.net_sales / Math.max(1, Math.round((new Date(data.to).getTime() - new Date(data.from).getTime()) / 86400000) + 1))}.
        </p>
      )}
      <div className="grid gap-5 xl:grid-cols-5">
        <section className="overflow-hidden rounded-lg border border-stone-200 bg-white shadow-sm xl:col-span-3">
          <table className="min-w-full text-sm">
            <thead className="bg-stone-50 text-left text-xs text-stone-500">
              <tr>
                <th className="px-4 py-2.5 font-medium">Profit &amp; loss</th>
                <th className="px-4 py-2.5 text-right font-medium">{span(data.previous.from, data.previous.to)}</th>
                <th className="px-4 py-2.5 text-right font-medium">{span(data.from, data.to)}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {data.statement.map((l) => {
                const strong = l.kind === 'subtotal' || l.kind === 'total';
                const quiet = !strong && Math.abs(l.amount) < 0.005 && Math.abs(l.compare) < 0.005;
                return (
                  <tr key={l.key} className={`${l.kind === 'subtotal' ? 'border-t border-stone-400 bg-stone-50' : ''} ${l.kind === 'total' ? 'border-t-2 border-stone-900' : ''} ${quiet ? 'text-stone-400' : ''}`}>
                    <td className={`px-4 py-2 ${l.kind === 'expense' ? 'pl-8' : ''}`}>
                      <div className={strong ? 'font-semibold text-stone-900' : ''}>{l.label}</div>
                      {l.note && <div className="text-xs text-stone-500">{l.note}</div>}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums text-stone-500">{sm(l.compare)}</td>
                    <td className={`px-4 py-2 text-right tabular-nums ${strong ? 'font-semibold text-stone-900' : ''} ${l.kind === 'total' && l.amount < 0 ? 'text-red-600' : ''}`}>{sm(l.amount)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="border-t border-stone-100 px-4 py-2 text-xs text-stone-500">Figures in brackets are taken off. Rent and monthly bills count in the period holding the 1st of their month.</p>
        </section>
        <div className="space-y-5 xl:col-span-2">
          {data.months.length > 1 && (
            <Card title="By month">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-stone-400">
                  <tr><th className="pb-1.5 font-normal">Month</th><th className="pb-1.5 text-right font-normal">Sales</th><th className="pb-1.5 text-right font-normal">Gross</th><th className="pb-1.5 text-right font-normal">Net</th></tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {data.months.map((m) => (
                    <tr key={m.month}>
                      <td className="py-1.5">{m.label}</td>
                      <td className="py-1.5 text-right tabular-nums">{money(m.net_sales)}</td>
                      <td className="py-1.5 text-right tabular-nums">{money(m.gross_profit)}</td>
                      <td className={`py-1.5 text-right font-medium tabular-nums ${m.net_profit < 0 ? 'text-red-600' : ''}`}>{sm(m.net_profit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
          <Card title="Profit by item" hint="before expenses">
            {data.items.length ? (
              <ul className="divide-y divide-stone-100 text-sm">
                {data.items.slice(0, 12).map((it) => (
                  <li key={it.id} className="flex items-baseline justify-between gap-3 py-1.5">
                    <span className="truncate text-stone-800">{it.name} <span className="text-xs text-stone-400">· {qty(it.quantity)} sold</span></span>
                    <span className="whitespace-nowrap tabular-nums">
                      <span className={`font-medium ${it.profit < 0 ? 'text-red-600' : 'text-stone-900'}`}>{money(it.profit)}</span>
                      <span className="ml-2 text-xs text-stone-400">{it.margin === null ? '—' : `${it.margin.toFixed(1)}%`}</span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-4 text-center text-sm text-stone-400">No sales in this period.</p>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ balance sheet */

type BsLine = { key: string; label: string; note: string | null; amount: number; compare: number | null };
type BsSection = { lines: BsLine[]; total: number; compare: number | null };
type Bs = {
  report: string;
  as_at: string;
  compare: string | null;
  outlet: { business_model: string; discount_percent: number };
  assets: BsSection;
  liabilities: BsSection;
  net: { label: string; amount: number; compare: number | null };
  memo: { label: string; amount: number; compare: number | null }[];
  stock: { id: number; name: string; quantity: number; unit_value: number; value: number }[];
  customers: { name: string; bills: number; amount: number; oldest: string }[];
  factory: { invoiced: number; credited: number; owed: number; overdue: number; terms: string | null; credit_days: number | null } | null;
};

/** The outlet's balance sheet at the end of the period's last day, against the end of the month before. */
function BalanceTab({ asAt, get }: { asAt: string; get: (p: Record<string, string>) => Promise<{ data: { data?: Row } }> }) {
  const [compareMode, setCompareMode] = useState<'month' | 'day' | 'none'>('month');
  const [data, setData] = useState<Bs | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const compare = (() => {
    const d = new Date(`${asAt}T00:00:00`);
    if (compareMode === 'month') return iso(new Date(d.getFullYear(), d.getMonth(), 0));
    if (compareMode === 'day') return iso(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1));
    return '';
  })();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params: Record<string, string> = { section: 'balance', as_at: asAt };
      if (compare) params.compare = compare;
      const res = await get(params);
      setData((res.data?.data ?? null) as unknown as Bs | null);
      setError('');
    } catch (err) {
      const e = err as { response?: { data?: { message?: string } } };
      setError(e.response?.data?.message ?? "Couldn't load the balance sheet.");
    } finally {
      setLoading(false);
    }
  }, [get, asAt, compare]);

  useEffect(() => {
    load();
  }, [load]);

  const delta = (now: number, before: number | null) => {
    if (before === null) return null;
    const v = Math.round((now - before) * 100) / 100;
    if (Math.abs(v) < 0.005) return <span className="text-stone-400">—</span>;
    return <span className={v > 0 ? 'text-emerald-700' : 'text-red-600'}>{`${v > 0 ? '+' : '−'}${money(Math.abs(v))}`}</span>;
  };
  const statement = (title: string, sec: BsSection, empty: string) => (
    <section className="overflow-hidden rounded-lg border border-stone-200 bg-white shadow-sm">
      <table className="min-w-full text-sm">
        <thead className="bg-stone-50 text-left text-xs text-stone-500">
          <tr>
            <th className="px-4 py-2.5 font-medium">{title}</th>
            {data?.compare && <th className="px-4 py-2.5 text-right font-medium">{dayLong(data.compare)}</th>}
            <th className="px-4 py-2.5 text-right font-medium">{data ? dayLong(data.as_at) : ''}</th>
            {data?.compare && <th className="px-4 py-2.5 text-right font-medium">Change</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-stone-100">
          {sec.lines.length === 0 ? (
            <tr><td colSpan={4} className="px-4 py-4 text-stone-500">{empty}</td></tr>
          ) : (
            sec.lines.map((l) => (
              <tr key={l.key}>
                <td className="px-4 py-2.5">
                  <div className="text-stone-900">{l.label}</div>
                  {l.note && <div className="text-xs text-stone-500">{l.note}</div>}
                </td>
                {data?.compare && <td className="px-4 py-2.5 text-right tabular-nums text-stone-600">{money(l.compare)}</td>}
                <td className="px-4 py-2.5 text-right font-medium tabular-nums text-stone-900">{money(l.amount)}</td>
                {data?.compare && <td className="px-4 py-2.5 text-right tabular-nums">{delta(l.amount, l.compare)}</td>}
              </tr>
            ))
          )}
        </tbody>
        <tfoot className="border-t-2 border-stone-300 font-semibold">
          <tr>
            <td className="px-4 py-2.5">Total</td>
            {data?.compare && <td className="px-4 py-2.5 text-right tabular-nums">{money(sec.compare)}</td>}
            <td className="px-4 py-2.5 text-right tabular-nums">{money(sec.total)}</td>
            {data?.compare && <td className="px-4 py-2.5 text-right tabular-nums">{delta(sec.total, sec.compare)}</td>}
          </tr>
        </tfoot>
      </table>
    </section>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-stone-600">
          As at the end of <span className="font-medium text-stone-900">{dayLong(asAt)}</span>
          <span className="text-stone-400"> · the last day of the period chosen above</span>
        </p>
        <div className="flex gap-1.5" role="tablist" aria-label="Compare with">
          {([['month', 'vs end of last month'], ['day', 'vs the day before'], ['none', 'No comparison']] as const).map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={compareMode === k} onClick={() => setCompareMode(k)}
              className={`rounded-lg border px-3 py-1.5 text-sm ${compareMode === k ? 'border-stone-900 bg-stone-900 text-white' : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-50'}`}>
              {l}
            </button>
          ))}
        </div>
      </div>
      {error && (
        <div className="flex items-center justify-between rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
          <span>{error}</span>
          <button type="button" onClick={load} className="font-medium underline">Try again</button>
        </div>
      )}
      {!data ? (
        <Skeleton />
      ) : (
        <div className={`space-y-5 ${loading ? 'opacity-60' : ''}`}>
          <dl className="grid grid-cols-1 divide-y divide-stone-100 rounded-lg border border-stone-200 bg-white sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            <Stat title="Holds" value={data.assets.total} delta={data.assets.compare !== null ? change(data.assets.total, data.assets.compare) : undefined} />
            <Stat title="Owes" value={data.liabilities.total} delta={data.liabilities.compare !== null ? change(data.liabilities.total, data.liabilities.compare) : undefined} note={data.outlet.business_model === 'franchise' ? undefined : 'a company outlet owes no one'} />
            <Stat title={data.net.label} value={data.net.amount} delta={data.net.compare !== null ? change(data.net.amount, data.net.compare) : undefined} />
          </dl>
          <div className="grid gap-5 xl:grid-cols-2">
            {statement('What the outlet holds', data.assets, '')}
            <div className="space-y-5">
              {statement('What the outlet owes', data.liabilities, "Nothing: a company-owned outlet's stock and cash belong to head office.")}
              <section className="flex items-center justify-between rounded-lg border-2 border-stone-900 bg-white px-5 py-4">
                <span className="font-semibold text-stone-900">{data.net.label}</span>
                <span className="text-right">
                  <span className="block text-2xl font-semibold tabular-nums text-stone-900">Rs {money(data.net.amount)}</span>
                  {data.compare && <span className="text-xs text-stone-500">{dayLong(data.compare)}: Rs {money(data.net.compare)}</span>}
                </span>
              </section>
              <Card title="For information" hint="not in the totals">
                <ul className="divide-y divide-stone-100 text-sm">
                  {data.memo.map((m) => (
                    <li key={m.label} className="flex justify-between gap-3 py-1.5">
                      <span className="text-stone-600">{m.label}</span>
                      <span className="tabular-nums text-stone-900">{money(m.amount)}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            </div>
          </div>
          <div className="grid gap-5 lg:grid-cols-2">
            <Card title="Stock behind the figure" hint={data.outlet.business_model === 'franchise' ? `at outlet price (${data.outlet.discount_percent}% off)` : 'at cost'}>
              {data.stock.length ? (
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-stone-400">
                    <tr><th className="pb-1.5 font-normal">Item</th><th className="pb-1.5 text-right font-normal">Qty</th><th className="pb-1.5 text-right font-normal">Each</th><th className="pb-1.5 text-right font-normal">Value</th></tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {data.stock.slice(0, 15).map((r) => (
                      <tr key={r.id}><td className="py-1.5 text-stone-800">{r.name}</td><td className="py-1.5 text-right tabular-nums">{qty(r.quantity)}</td><td className="py-1.5 text-right tabular-nums text-stone-500">{money(r.unit_value)}</td><td className="py-1.5 text-right font-medium tabular-nums">{money(r.value)}</td></tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="py-4 text-center text-sm text-stone-400">No stock at that time.</p>
              )}
            </Card>
            <Card title={data.factory ? 'Customers & the factory' : 'Customers who owe'}>
              {data.customers.length ? (
                <ul className="divide-y divide-stone-100 text-sm">
                  {data.customers.map((c) => (
                    <li key={c.name} className="flex justify-between gap-3 py-1.5">
                      <span className="text-stone-800">{c.name} <span className="text-xs text-stone-400">· {c.bills} bills since {dayLong(c.oldest)}</span></span>
                      <span className="font-medium tabular-nums">{money(c.amount)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="py-2 text-sm text-stone-400">No customer owes anything.</p>
              )}
              {data.factory && (
                <dl className="mt-4 space-y-1.5 border-t border-stone-100 pt-3 text-sm">
                  {data.factory.terms === 'credit' ? (
                    <>
                      <div className="flex justify-between"><dt className="text-stone-600">Deliveries invoiced</dt><dd className="tabular-nums">{money(data.factory.invoiced)}</dd></div>
                      <div className="flex justify-between"><dt className="text-stone-600">Less: return credits</dt><dd className="tabular-nums">−{money(data.factory.credited)}</dd></div>
                      <div className="flex justify-between font-semibold"><dt>Owed (before payments)</dt><dd className="tabular-nums">{money(data.factory.owed)}</dd></div>
                      <div className="flex justify-between text-xs text-stone-500"><dt>Past the {data.factory.credit_days}-day due date</dt><dd className="tabular-nums">{money(data.factory.overdue)}</dd></div>
                    </>
                  ) : (
                    <div className="text-stone-500">Pays the factory on delivery, so nothing is carried.</div>
                  )}
                </dl>
              )}
            </Card>
          </div>
          <p className="text-xs text-stone-500">
            Cash in the drawer is the last closing count less what was handed to head office (an open drawer shows what should be in it). Stock is received less sold and sent back by that day.
            Customer credit is every unpaid bill. Payments from customers and franchise payments to the factory aren&apos;t recorded in the system yet.
          </p>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ details */

function Details({ o }: { o: Profile }) {
  const franchise = o.business_model === 'franchise';
  const field = (k: string, v: ReactNode) => (
    <div className="py-2.5 sm:grid sm:grid-cols-3 sm:gap-4">
      <dt className="text-sm text-stone-500">{k}</dt>
      <dd className="mt-0.5 text-sm text-stone-900 sm:col-span-2 sm:mt-0">{v || '—'}</dd>
    </div>
  );
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card title="Outlet">
        <dl className="divide-y divide-stone-100">
          {field('Name', o.name)}
          {field('Code', <span className="font-mono">{o.code}</span>)}
          {field('Status', o.status === 'active' ? 'Active' : 'Inactive')}
          {field('Business model', franchise ? 'Franchise' : 'Company owned')}
          {franchise && field('Supply discount', `${o.discount_percent}% off the sell price`)}
          {franchise && field('Payment terms', o.payment_terms === 'credit' ? `Credit · ${o.credit_days ?? 0} days` : 'Pay on delivery')}
          {field('Manager', o.manager_name)}
          {field('Phone', o.phone)}
          {field('Email', o.email)}
          {field('Address', o.address)}
          {field('Outlet login', o.login ? `${o.login.name} · ${o.login.email}` : 'No login yet')}
          {field('Added', o.created_at ? dayLong(o.created_at) : '—')}
        </dl>
      </Card>
      <Card title="Counters & cashiers" hint={`${o.cashiers.length} ${o.cashiers.length === 1 ? 'cashier' : 'cashiers'}`}>
        {o.cashiers.length ? (
          <ul className="divide-y divide-stone-100">
            {o.cashiers.map((c) => (
              <li key={c.id} className="flex items-start justify-between gap-3 py-2.5">
                <div>
                  <div className="text-sm font-medium text-stone-900">{c.name}</div>
                  <div className="text-xs text-stone-500">{[c.counter, c.email].filter(Boolean).join(' · ')}</div>
                  <div className="mt-0.5 text-xs text-stone-400">
                    {[label(c.device), c.printer && `${c.printer} printer`, c.cash_drawer && 'cash drawer', c.scanner && 'scanner'].filter(Boolean).join(' · ')}
                  </div>
                </div>
                <span className={`text-xs ${c.status === 'active' ? 'text-emerald-700' : 'text-stone-400'}`}>{label(c.status)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-6 text-center text-sm text-stone-400">No cashiers yet. Add them from Manage outlets.</p>
        )}
      </Card>
    </div>
  );
}
