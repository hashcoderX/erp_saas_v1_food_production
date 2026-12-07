'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { posApi, posErrorMessage } from '@/lib/posApi';
import { COUNTER_STATE_LABELS, deviceLabel, formatDayTime, formatTime, money, quantity, rupees } from './format';

type Period = {
  bills: number;
  sales: number;
  cash: number;
  card: number;
  credit: number;
  discount: number;
  items: number;
  average: number;
  first_sale_at: string | null;
  last_sale_at: string | null;
};
type Cashier = {
  id: number;
  name: string;
  phone: string | null;
  email: string | null;
  counter_name: string;
  status: 'active' | 'inactive';
  pos_device: string;
  pos_screen_size: string | null;
  printer_paper: string;
  printer_connection: string | null;
  has_barcode_scanner: boolean;
  has_cash_drawer: boolean;
  has_weighing_scale: boolean;
  pos_notes: string | null;
  is_outlet_login: boolean;
  is_me: boolean;
  state: 'selling' | 'online' | 'offline' | 'off';
  last_seen_at: string | null;
  signed_in: boolean;
  last_sale_at: string | null;
  added_at: string | null;
  period: Period;
};
type Data = {
  from: string;
  to: string;
  can_manage: boolean;
  cashiers: Cashier[];
  extra: { name: string; period: Period }[];
  totals: Period;
  counts: { counters: number; active: number; in_use: number };
  options: { pos_devices: string[]; printer_papers: string[]; printer_connections: string[] };
};

type Range = 'today' | 'yesterday' | 'week' | 'month' | 'custom';
const RANGES: { key: Range; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'week', label: 'Last 7 days' },
  { key: 'month', label: 'This month' },
  { key: 'custom', label: 'Pick dates' },
];
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function rangeDays(range: Range): { from: string; to: string } {
  const now = new Date();
  const day = (offset: number) => iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset));
  if (range === 'yesterday') return { from: day(-1), to: day(-1) };
  if (range === 'week') return { from: day(-6), to: day(0) };
  if (range === 'month') return { from: iso(new Date(now.getFullYear(), now.getMonth(), 1)), to: day(0) };
  return { from: day(0), to: day(0) };
}
const PAPER: Record<string, string> = { '58mm': '58 mm roll', '80mm': '80 mm roll', a4: 'A4 sheets', a5: 'A5 sheets', none: 'No printer' };
const CONNECTION: Record<string, string> = { usb: 'USB', bluetooth: 'Bluetooth', network: 'Network' };
const ago = (iso?: string | null) => {
  if (!iso) return 'never';
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  if (mins < 24 * 60) return `${Math.round(mins / 60)} h ago`;
  return formatDayTime(iso);
};

/**
 * Counters & cashiers: each counter, who works it, its machine and printer, whether it is in use now, and how
 * each cashier has sold. Everyone can look; the outlet's own login (the manager) adds cashiers, changes
 * counters, resets passwords, switches cashiers off and signs them out of lost devices.
 */
export default function CountersView({ active }: { active: boolean }) {
  const [range, setRange] = useState<Range>('today');
  const [days, setDays] = useState(rangeDays('today'));
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [editing, setEditing] = useState<Cashier | 'new' | null>(null);
  const [confirm, setConfirm] = useState<{ kind: 'remove' | 'signout' | 'toggle'; cashier: Cashier } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await posApi().get('/outlet-pos/counters', { params: days });
      setData(res.data?.data ?? null);
      setError('');
    } catch (err) {
      setError(posErrorMessage(err, "Couldn't load the counters."));
    }
  }, [days]);

  // Load when opened and refresh every minute, so "selling / online" stays current.
  useEffect(() => {
    if (!active) return;
    load();
    const timer = window.setInterval(() => !document.hidden && load(), 60_000);
    return () => window.clearInterval(timer);
  }, [active, load]);

  const manage = !!data?.can_manage;
  const t = data?.totals;
  const sellers = [...(data?.cashiers ?? []).map((c) => ({ key: `c${c.id}`, name: c.name, counter: c.counter_name, me: c.is_me, off: c.status !== 'active', period: c.period })), ...(data?.extra ?? []).map((x, i) => ({ key: `x${i}`, name: x.name, counter: null as string | null, me: false, off: false, period: x.period }))].sort(
    (a, b) => b.period.sales - a.period.sales,
  );
  const top = sellers.find((s) => s.period.sales > 0);
  const best = Math.max(...sellers.map((s) => s.period.sales), 1);
  const oneDay = days.from === days.to;

  return (
    <>
      <header className="pos-head">
        <div>
          <div className="pos-label">This outlet</div>
          <h1>Counters &amp; cashiers</h1>
        </div>
        <div className="pos-tools">
          <button type="button" className="pos-btn" onClick={load}>
            Refresh
          </button>
          {manage && (
            <button
              type="button"
              className="pos-btn pos-btn-accent"
              onClick={() => {
                setDone('');
                setEditing('new');
              }}
            >
              + Add cashier
            </button>
          )}
        </div>
      </header>

      {error && (
        <div className="pos-banner" role="alert">
          <span>{error}</span>
          <button type="button" className="pos-link" onClick={load}>
            Try again
          </button>
        </div>
      )}
      {done && (
        <div className="pos-ok" role="status">
          {done}
        </div>
      )}
      {data && !manage && <p className="pos-label">Only the outlet&apos;s own login (the manager) can add cashiers or change counters.</p>}

      <section className="pos-kpis" aria-label="Summary">
        <div className="pos-kpi">
          <span className="pos-label">Counters</span>
          <span className="pos-kpi-value">{data ? data.counts.counters : '—'}</span>
          <span className="pos-label">{data ? `${data.counts.active} active · ${data.counts.counters - data.counts.active} switched off` : 'Loading'}</span>
        </div>
        <div className="pos-kpi">
          <span className="pos-label">In use now</span>
          <span className={`pos-kpi-value${data?.counts.in_use ? ' pos-up' : ''}`}>{data ? data.counts.in_use : '—'}</span>
          <span className="pos-label">Selling or online in the last few minutes</span>
        </div>
        <div className="pos-kpi">
          <span className="pos-label">Sales · {RANGES.find((r) => r.key === range)?.label.toLowerCase()}</span>
          <span className="pos-kpi-value">
            <small>Rs</small>
            {t ? rupees(t.sales) : '—'}
          </span>
          <span className="pos-label">{t ? `${t.bills} ${t.bills === 1 ? 'bill' : 'bills'} · average Rs ${money(t.average)}` : ''}</span>
        </div>
        <div className="pos-kpi">
          <span className="pos-label">Top cashier</span>
          <span className="pos-kpi-value pos-kpi-text">{top ? top.name : '—'}</span>
          <span className="pos-label">{top ? `Rs ${money(top.period.sales)} · ${top.period.bills} bills` : 'No sales yet'}</span>
        </div>
      </section>

      <section aria-label="Counters">
        <div className="pos-section-head">
          <h2>Counters</h2>
          <span className="pos-label">Updates every minute</span>
        </div>
        {!data ? (
          <div className="pos-skel" style={{ height: 200 }} />
        ) : data.cashiers.length === 0 ? (
          <p className="pos-empty">No counters yet.{manage ? ' Use “Add cashier” to set up the first one.' : ''}</p>
        ) : (
          <div className="pos-ctr-grid">
            {data.cashiers.map((c) => (
              <article key={c.id} className={`pos-ctr${c.status !== 'active' ? ' is-off' : ''}${c.is_me ? ' is-me' : ''}`}>
                <header className="pos-ctr-head">
                  <span className={`pos-dot is-${c.state}`} aria-hidden />
                  <strong className="pos-ctr-name">{c.counter_name}</strong>
                  <span className={`pos-label pos-state-${c.state}`}>{COUNTER_STATE_LABELS[c.state] ?? c.state}</span>
                </header>
                <div className="pos-ctr-who">
                  <strong>{c.name}</strong>
                  {c.is_me && <span className="pos-ctr-tag is-me">You</span>}
                  {c.is_outlet_login && <span className="pos-ctr-tag">Manager login</span>}
                  <span className="pos-label" style={{ display: 'block' }}>
                    {[c.email, c.phone].filter(Boolean).join(' · ') || '—'}
                  </span>
                </div>
                <dl className="pos-ctr-hw">
                  <div>
                    <dt className="pos-label">Machine</dt>
                    <dd>
                      {deviceLabel(c.pos_device)}
                      {c.pos_screen_size ? ` · ${c.pos_screen_size}` : ''}
                    </dd>
                  </div>
                  <div>
                    <dt className="pos-label">Printer</dt>
                    <dd>
                      {PAPER[c.printer_paper] ?? c.printer_paper}
                      {c.printer_connection ? ` · ${CONNECTION[c.printer_connection] ?? c.printer_connection}` : ''}
                    </dd>
                  </div>
                  <div className="pos-ctr-addons">
                    <dt className="pos-label">Add-ons</dt>
                    <dd>
                      {[c.has_barcode_scanner && 'Barcode scanner', c.has_cash_drawer && 'Cash drawer', c.has_weighing_scale && 'Weighing scale'].filter(Boolean).join(' · ') || 'None'}
                    </dd>
                  </div>
                </dl>
                {c.pos_notes && <p className="pos-ctr-notes">“{c.pos_notes}”</p>}
                <div className="pos-ctr-stats">
                  <span>
                    <span className="pos-label">{oneDay ? 'Bills' : 'Bills (period)'}</span>
                    <strong className="pos-num">{c.period.bills}</strong>
                  </span>
                  <span>
                    <span className="pos-label">Sales</span>
                    <strong className="pos-num">{money(c.period.sales)}</strong>
                  </span>
                  <span>
                    <span className="pos-label">Last seen</span>
                    <strong>{c.status !== 'active' ? '—' : ago(c.last_seen_at)}</strong>
                  </span>
                  <span>
                    <span className="pos-label">Last bill today</span>
                    <strong>{c.last_sale_at ? formatTime(c.last_sale_at) : '—'}</strong>
                  </span>
                </div>
                {manage && (
                  <footer className="pos-ctr-actions">
                    <button type="button" className="pos-btn" onClick={() => setEditing(c)}>
                      Edit
                    </button>
                    {!c.is_me && c.signed_in && c.status === 'active' && (
                      <button type="button" className="pos-link" onClick={() => setConfirm({ kind: 'signout', cashier: c })}>
                        Sign out
                      </button>
                    )}
                    {!c.is_outlet_login && (
                      <button type="button" className="pos-link" onClick={() => setConfirm({ kind: 'toggle', cashier: c })}>
                        {c.status === 'active' ? 'Switch off' : 'Switch on'}
                      </button>
                    )}
                    {!c.is_outlet_login && (
                      <button type="button" className="pos-link pos-down" onClick={() => setConfirm({ kind: 'remove', cashier: c })}>
                        Remove
                      </button>
                    )}
                  </footer>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      <section aria-label="Sales by cashier">
        <div className="pos-section-head pos-stock-tools">
          <h2>Sales by cashier</h2>
          <div className="pos-tools">
            <div className="pos-stock-chips" role="tablist" aria-label="Days">
              {RANGES.map((r) => (
                <button
                  type="button"
                  key={r.key}
                  role="tab"
                  aria-selected={range === r.key}
                  className="pos-stock-chip"
                  onClick={() => {
                    setRange(r.key);
                    if (r.key !== 'custom') setDays(rangeDays(r.key));
                  }}
                >
                  {r.label}
                </button>
              ))}
            </div>
            {range === 'custom' && (
              <>
                <input type="date" className="pos-field" value={days.from} max={days.to} onChange={(e) => e.target.value && setDays((d) => ({ ...d, from: e.target.value }))} aria-label="From" />
                <span className="pos-label">to</span>
                <input type="date" className="pos-field" value={days.to} min={days.from} max={iso(new Date())} onChange={(e) => e.target.value && setDays((d) => ({ ...d, to: e.target.value }))} aria-label="To" />
              </>
            )}
          </div>
        </div>
        {!data ? (
          <div className="pos-skel" style={{ height: 160 }} />
        ) : (
          <div className="pos-table" role="table" aria-label="Sales by cashier">
            <div className="pos-tr pos-tr-ctr is-head" role="row">
              <span className="pos-label">Cashier</span>
              <span className="pos-label pos-r">Bills</span>
              <span className="pos-label pos-r">Sales</span>
              <span className="pos-label pos-r pos-hide-sm">Cash</span>
              <span className="pos-label pos-r pos-hide-sm">Card</span>
              <span className="pos-label pos-r pos-hide-sm">Credit</span>
              <span className="pos-label pos-r pos-hide-sm">Discounts</span>
              <span className="pos-label pos-r pos-hide-sm">Avg bill</span>
              <span className="pos-label pos-r pos-hide-sm">{oneDay ? 'First – last bill' : 'Items'}</span>
            </div>
            {sellers.map((s) => (
              <div className={`pos-tr pos-tr-ctr${s.off ? ' is-off' : ''}`} role="row" key={s.key}>
                <span>
                  <strong>{s.name}</strong>
                  {s.me && <span className="pos-ctr-tag is-me">You</span>}
                  {s.counter && <span className="pos-label"> · {s.counter}</span>}
                  <span className="pos-ctr-share" aria-hidden="true">
                    <span style={{ width: `${(s.period.sales / best) * 100}%` }} />
                  </span>
                </span>
                <span className="pos-r pos-num">{s.period.bills}</span>
                <span className="pos-r pos-num">
                  <strong>{money(s.period.sales)}</strong>
                </span>
                <span className="pos-r pos-num pos-hide-sm">{money(s.period.cash)}</span>
                <span className="pos-r pos-num pos-hide-sm">{money(s.period.card)}</span>
                <span className={`pos-r pos-num pos-hide-sm${s.period.credit > 0 ? ' pos-accent' : ''}`}>{money(s.period.credit)}</span>
                <span className="pos-r pos-num pos-hide-sm">{money(s.period.discount)}</span>
                <span className="pos-r pos-num pos-hide-sm">{money(s.period.average)}</span>
                <span className="pos-r pos-mono-cell pos-hide-sm">
                  {oneDay ? (s.period.first_sale_at ? `${formatTime(s.period.first_sale_at)} – ${formatTime(s.period.last_sale_at)}` : '—') : quantity(s.period.items)}
                </span>
              </div>
            ))}
            {t && (
              <div className="pos-tr pos-tr-ctr is-total" role="row">
                <span>
                  <strong>All cashiers</strong>
                </span>
                <span className="pos-r pos-num">{t.bills}</span>
                <span className="pos-r pos-num">
                  <strong>{money(t.sales)}</strong>
                </span>
                <span className="pos-r pos-num pos-hide-sm">{money(t.cash)}</span>
                <span className="pos-r pos-num pos-hide-sm">{money(t.card)}</span>
                <span className="pos-r pos-num pos-hide-sm">{money(t.credit)}</span>
                <span className="pos-r pos-num pos-hide-sm">{money(t.discount)}</span>
                <span className="pos-r pos-num pos-hide-sm">{money(t.average)}</span>
                <span className="pos-r pos-mono-cell pos-hide-sm">{oneDay ? (t.first_sale_at ? `${formatTime(t.first_sale_at)} – ${formatTime(t.last_sale_at)}` : '—') : quantity(t.items)}</span>
              </div>
            )}
          </div>
        )}
      </section>

      {editing && data && (
        <CashierForm
          cashier={editing === 'new' ? null : editing}
          options={data.options}
          onClose={() => setEditing(null)}
          onSaved={(message) => {
            setEditing(null);
            setDone(message);
            load();
          }}
        />
      )}
      {confirm && (
        <ConfirmAction
          kind={confirm.kind}
          cashier={confirm.cashier}
          onClose={() => setConfirm(null)}
          onDone={(message) => {
            setConfirm(null);
            setDone(message);
            load();
          }}
        />
      )}
    </>
  );
}

/** Everything the save endpoint needs for a cashier, from what is on screen. */
function payloadOf(c: Cashier, patch: Record<string, unknown> = {}) {
  return {
    name: c.name,
    phone: c.phone ?? '',
    email: c.email ?? '',
    status: c.status,
    counter_name: c.counter_name,
    pos_device: c.pos_device,
    pos_screen_size: c.pos_screen_size ?? '',
    printer_paper: c.printer_paper,
    printer_connection: c.printer_paper === 'none' ? null : c.printer_connection,
    has_barcode_scanner: c.has_barcode_scanner,
    has_cash_drawer: c.has_cash_drawer,
    has_weighing_scale: c.has_weighing_scale,
    pos_notes: c.pos_notes ?? '',
    ...patch,
  };
}

function useModalKeys(onClose: () => void, busy: boolean) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy]);
}

/** Add a cashier with their counter, or change one. On change, a password only when resetting it. */
function CashierForm({
  cashier,
  options,
  onClose,
  onSaved,
}: {
  cashier: Cashier | null;
  options: Data['options'];
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [f, setF] = useState(() => ({
    name: cashier?.name ?? '',
    phone: cashier?.phone ?? '',
    email: cashier?.email ?? '',
    password: '',
    status: cashier?.status ?? 'active',
    counter_name: cashier?.counter_name ?? '',
    pos_device: cashier?.pos_device ?? 'touch',
    pos_screen_size: cashier?.pos_screen_size ?? '',
    printer_paper: cashier?.printer_paper ?? '80mm',
    printer_connection: cashier?.printer_connection ?? 'usb',
    has_barcode_scanner: cashier?.has_barcode_scanner ?? false,
    has_cash_drawer: cashier?.has_cash_drawer ?? true,
    has_weighing_scale: cashier?.has_weighing_scale ?? false,
    pos_notes: cashier?.pos_notes ?? '',
  }));
  const [showPassword, setShowPassword] = useState(!cashier);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const firstRef = useRef<HTMLInputElement>(null);
  useModalKeys(onClose, busy);
  useEffect(() => firstRef.current?.focus(), []);

  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const noPrinter = f.printer_paper === 'none';
  const ready = f.name.trim() && f.email.trim() && f.counter_name.trim() && (cashier ? true : f.password.length > 0);

  const save = async () => {
    setBusy(true);
    setError('');
    const body = {
      ...f,
      phone: f.phone.trim() || null,
      pos_screen_size: f.pos_screen_size.trim() || null,
      pos_notes: f.pos_notes.trim() || null,
      printer_connection: noPrinter ? null : f.printer_connection,
      password: showPassword && f.password ? f.password : undefined,
    };
    try {
      if (cashier) await posApi().put(`/outlet-pos/counters/${cashier.id}`, body);
      else await posApi().post('/outlet-pos/counters', body);
      const message = cashier
        ? `${f.name} updated.${body.password ? ' The new password works now; the old one is signed out everywhere.' : ''}`
        : `${f.name} added at ${f.counter_name}. They can sign in to the POS with ${f.email}.`;
      onSaved(message);
    } catch (err) {
      setError(posErrorMessage(err, "It wasn't saved. Try again."));
      setBusy(false);
    }
  };

  return (
    <div className="pos-modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="pos-modal pos-exp-modal" role="dialog" aria-modal="true" aria-label={cashier ? `Edit ${cashier.name}` : 'Add cashier'}>
        <header className="pos-modal-head">
          <div>
            <span className="pos-label">{cashier ? 'Change cashier and counter' : 'New cashier'}</span>
            <h2>{cashier ? cashier.name : 'Add cashier'}</h2>
          </div>
          <button type="button" className="pos-modal-x" onClick={onClose} aria-label="Close" disabled={busy}>
            ×
          </button>
        </header>

        <fieldset className="pos-ctr-fs">
          <legend className="pos-label">Cashier</legend>
          <div className="pos-exp-grid">
            <label className="pos-rcv-field">
              <span className="pos-label">Name</span>
              <input ref={firstRef} className="pos-field" value={f.name} maxLength={255} onChange={(e) => set({ name: e.target.value })} />
            </label>
            <label className="pos-rcv-field">
              <span className="pos-label">Phone</span>
              <input className="pos-field" value={f.phone} maxLength={20} inputMode="tel" onChange={(e) => set({ phone: e.target.value })} />
            </label>
            <label className="pos-rcv-field">
              <span className="pos-label">Login email</span>
              <input className="pos-field" type="email" value={f.email} maxLength={255} onChange={(e) => set({ email: e.target.value })} autoComplete="off" />
            </label>
            {showPassword ? (
              <label className="pos-rcv-field">
                <span className="pos-label">{cashier ? 'New password' : 'Password'}</span>
                <input className="pos-field" type="password" value={f.password} onChange={(e) => set({ password: e.target.value })} autoComplete="new-password" />
                <span className="pos-label">At least 8 characters. Mix upper and lower case, a number and a symbol.</span>
              </label>
            ) : (
              <div className="pos-rcv-field">
                <span className="pos-label">Password</span>
                <button type="button" className="pos-btn" onClick={() => setShowPassword(true)}>
                  Reset password…
                </button>
              </div>
            )}
            {cashier && !cashier.is_outlet_login && (
              <label className="pos-rcv-field">
                <span className="pos-label">Status</span>
                <select className="pos-field pos-select" value={f.status} onChange={(e) => set({ status: e.target.value as 'active' | 'inactive' })}>
                  <option value="active">Active</option>
                  <option value="inactive">Switched off (can&apos;t sign in)</option>
                </select>
              </label>
            )}
          </div>
        </fieldset>

        <fieldset className="pos-ctr-fs">
          <legend className="pos-label">Counter</legend>
          <div className="pos-exp-grid">
            <label className="pos-rcv-field">
              <span className="pos-label">Counter name</span>
              <input className="pos-field" value={f.counter_name} maxLength={50} onChange={(e) => set({ counter_name: e.target.value })} placeholder="e.g. Counter 2" />
            </label>
            <label className="pos-rcv-field">
              <span className="pos-label">Machine</span>
              <select className="pos-field pos-select" value={f.pos_device} onChange={(e) => set({ pos_device: e.target.value })}>
                {options.pos_devices.map((d) => (
                  <option key={d} value={d}>
                    {deviceLabel(d)}
                  </option>
                ))}
              </select>
            </label>
            <label className="pos-rcv-field">
              <span className="pos-label">Screen size</span>
              <input className="pos-field" value={f.pos_screen_size} maxLength={20} onChange={(e) => set({ pos_screen_size: e.target.value })} placeholder='e.g. 15"' />
            </label>
            <label className="pos-rcv-field">
              <span className="pos-label">Receipt printer</span>
              <select className="pos-field pos-select" value={f.printer_paper} onChange={(e) => set({ printer_paper: e.target.value })}>
                {options.printer_papers.map((p) => (
                  <option key={p} value={p}>
                    {PAPER[p] ?? p}
                  </option>
                ))}
              </select>
            </label>
            <label className="pos-rcv-field">
              <span className="pos-label">Printer connection</span>
              <select className="pos-field pos-select" value={noPrinter ? '' : f.printer_connection} disabled={noPrinter} onChange={(e) => set({ printer_connection: e.target.value })}>
                {noPrinter && <option value="">—</option>}
                {options.printer_connections.map((p) => (
                  <option key={p} value={p}>
                    {CONNECTION[p] ?? p}
                  </option>
                ))}
              </select>
            </label>
            <div className="pos-rcv-field">
              <span className="pos-label">Add-ons</span>
              <div className="pos-ctr-checks">
                {(
                  [
                    ['has_barcode_scanner', 'Barcode scanner'],
                    ['has_cash_drawer', 'Cash drawer'],
                    ['has_weighing_scale', 'Weighing scale'],
                  ] as const
                ).map(([k, label]) => (
                  <label key={k}>
                    <input type="checkbox" checked={f[k]} onChange={(e) => set({ [k]: e.target.checked })} /> {label}
                  </label>
                ))}
              </div>
            </div>
            <label className="pos-rcv-field pos-exp-wide">
              <span className="pos-label">Notes</span>
              <input className="pos-field" value={f.pos_notes} maxLength={1000} onChange={(e) => set({ pos_notes: e.target.value })} placeholder="e.g. printer IP 192.168.1.50" />
            </label>
          </div>
        </fieldset>

        {error && (
          <div className="pos-error" role="alert">
            {error}
          </div>
        )}
        <footer className="pos-modal-foot">
          <button type="button" className="pos-btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="pos-btn pos-btn-accent" onClick={save} disabled={busy || !ready}>
            {busy ? 'Saving…' : cashier ? 'Save changes' : 'Add cashier'}
          </button>
        </footer>
      </div>
    </div>
  );
}

/** Switch off/on, sign out everywhere, or remove: each asked once before it happens. */
function ConfirmAction({
  kind,
  cashier: c,
  onClose,
  onDone,
}: {
  kind: 'remove' | 'signout' | 'toggle';
  cashier: Cashier;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useModalKeys(onClose, busy);
  const turningOff = kind === 'toggle' && c.status === 'active';

  const text = {
    remove: {
      title: `Remove ${c.name}?`,
      body: `${c.counter_name} and ${c.name}'s login are deleted. A cashier who has made sales can't be removed (their bills need their name); switch them off instead.`,
      button: 'Remove',
    },
    signout: {
      title: `Sign ${c.name} out?`,
      body: `${c.name} is signed out on every device (for example a lost tablet) and has to sign in again. Their password doesn't change.`,
      button: 'Sign out everywhere',
    },
    toggle: turningOff
      ? { title: `Switch ${c.name} off?`, body: `${c.name} is signed out and can't sign in until switched on again. Their bills stay as they are.`, button: 'Switch off' }
      : { title: `Switch ${c.name} on?`, body: `${c.name} can sign in at ${c.counter_name} again.`, button: 'Switch on' },
  }[kind];

  const go = async () => {
    setBusy(true);
    setError('');
    try {
      if (kind === 'remove') {
        await posApi().delete(`/outlet-pos/counters/${c.id}`);
        onDone(`${c.name} removed.`);
      } else if (kind === 'signout') {
        const res = await posApi().post(`/outlet-pos/counters/${c.id}/sign-out`);
        onDone(res.data?.message ?? 'Signed out.');
      } else {
        await posApi().put(`/outlet-pos/counters/${c.id}`, payloadOf(c, { status: turningOff ? 'inactive' : 'active' }));
        onDone(turningOff ? `${c.name} switched off and signed out.` : `${c.name} switched on.`);
      }
    } catch (err) {
      setError(posErrorMessage(err, "That didn't work. Try again."));
      setBusy(false);
    }
  };

  return (
    <div className="pos-modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="pos-modal pos-ctr-confirm" role="alertdialog" aria-modal="true" aria-label={text.title}>
        <header className="pos-modal-head">
          <div>
            <span className="pos-label">{c.counter_name}</span>
            <h2>{text.title}</h2>
          </div>
        </header>
        <p>{text.body}</p>
        {error && (
          <div className="pos-error" role="alert">
            {error}
          </div>
        )}
        <footer className="pos-modal-foot">
          <button type="button" className="pos-btn" onClick={onClose} disabled={busy} autoFocus>
            Cancel
          </button>
          <button type="button" className={`pos-btn ${kind === 'remove' || turningOff ? 'pos-btn-danger' : 'pos-btn-accent'}`} onClick={go} disabled={busy}>
            {busy ? 'Working…' : text.button}
          </button>
        </footer>
      </div>
    </div>
  );
}
