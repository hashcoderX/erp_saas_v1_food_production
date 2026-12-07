'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { posApi, posErrorMessage } from '@/lib/posApi';
import { formatDayTime, money, quantity } from './format';
import type { ReturnableItem, ReturnReason, StockReturn } from './types';

const REASONS: { key: ReturnReason; label: string; hint: string }[] = [
  { key: 'leftover', label: 'Leftover at closing', hint: 'Unsold today; the factory can put it back on the shelf.' },
  { key: 'expired', label: 'Expired', hint: 'Past its date; the factory will write it off.' },
  { key: 'damaged', label: 'Damaged', hint: 'Broken, crushed or spoiled; the factory will write it off.' },
  { key: 'other', label: 'Other', hint: 'Say why in the note.' },
];

export const reasonLabel = (r: string) => REASONS.find((x) => x.key === r)?.label ?? r;

type Data = {
  outlet: { name: string; business_model: string | null; discount_percent: number };
  items: ReturnableItem[];
  returns: StockReturn[];
  pending_count: number;
};

/**
 * Return to factory: at closing time the outlet sends back what it didn't sell (and anything expired or
 * damaged). Sending takes the items out of this outlet's stock straight away; the factory counts them in.
 * A return can be cancelled until the factory has received it.
 */
export default function ReturnsView({ active }: { active: boolean }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [reason, setReason] = useState<ReturnReason>('leftover');
  const [qty, setQty] = useState<Record<number, string>>({});
  const [note, setNote] = useState('');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [sendError, setSendError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [detail, setDetail] = useState<StockReturn | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await posApi().get('/outlet-pos/returns');
      setData(res.data?.data ?? null);
      setError('');
    } catch (err) {
      setError(posErrorMessage(err, "Couldn't load the stock to return."));
    }
  }, []);

  useEffect(() => {
    if (active) load();
  }, [active, load]);

  const franchise = data?.outlet.business_model === 'franchise';
  const items = useMemo(() => data?.items ?? [], [data]);
  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    return term ? items.filter((i) => i.name.toLowerCase().includes(term) || i.code.toLowerCase().includes(term)) : items;
  }, [items, q]);

  const picked = useMemo(
    () =>
      items
        .map((i) => {
          const raw = qty[i.id] ?? '';
          const n = raw === '' ? 0 : Number(raw);
          return { item: i, n, bad: !Number.isFinite(n) || n < 0 || n > i.available + 0.0005 };
        })
        .filter((r) => r.n > 0 || r.bad),
    [items, qty],
  );
  const invalid = picked.some((r) => r.bad);
  const units = picked.reduce((s, r) => s + (r.bad ? 0 : r.n), 0);
  const priceOf = (i: ReturnableItem) => (franchise ? i.your_price : i.price);
  const value = Math.round(picked.reduce((s, r) => s + (r.bad ? 0 : r.n * priceOf(r.item)), 0) * 100) / 100;

  const fillAll = () => setQty(Object.fromEntries(items.map((i) => [i.id, String(i.available)])));
  const clear = () => {
    setQty({});
    setConfirming(false);
  };

  const send = async () => {
    if (reason === 'other' && !note.trim()) {
      setSendError('Say why the items are being sent back.');
      return;
    }
    setBusy(true);
    setSendError('');
    try {
      const res = await posApi().post('/outlet-pos/returns', {
        reason,
        note: note.trim() || undefined,
        items: picked.map((r) => ({ inventory_item_id: r.item.id, quantity: r.n })),
      });
      setDone(res.data?.message ?? 'Sent.');
      setQty({});
      setNote('');
      setConfirming(false);
      await load();
    } catch (err) {
      setSendError(posErrorMessage(err, "The return wasn't sent. Try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <header className="pos-head">
        <div>
          <div className="pos-label">To the factory</div>
          <h1>Return to factory</h1>
        </div>
        <button type="button" className="pos-btn" onClick={load}>
          Refresh
        </button>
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
      {data && data.pending_count > 0 && (
        <div className="pos-incoming">
          <span>
            <strong>
              {data.pending_count} {data.pending_count === 1 ? 'return is' : 'returns are'} on the way to the factory.
            </strong>{' '}
            You can cancel one until the factory counts it in.
          </span>
        </div>
      )}

      <section aria-label="Send back">
        <div className="pos-section-head pos-stock-tools">
          <div className="pos-stock-chips" role="radiogroup" aria-label="Why">
            {REASONS.map((r) => (
              <button type="button" key={r.key} role="radio" aria-checked={reason === r.key} className="pos-stock-chip" onClick={() => setReason(r.key)}>
                {r.label}
              </button>
            ))}
          </div>
          <div className="pos-tools">
            <div className="pos-search">
              <input className="pos-field" type="search" placeholder="Item name or code" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find item" />
            </div>
            <button type="button" className="pos-btn" onClick={fillAll} disabled={!items.length}>
              Return everything left
            </button>
          </div>
        </div>
        <p className="pos-ret-hint">{REASONS.find((r) => r.key === reason)?.hint}</p>

        {data === null ? (
          <div className="pos-skel" style={{ height: 160 }} />
        ) : items.length === 0 ? (
          <p className="pos-empty">Nothing in stock to send back. Everything received has been sold or is already on its way back.</p>
        ) : (
          <div className="pos-table" role="table" aria-label="Items to send back">
            <div className="pos-tr pos-tr-ret is-head" role="row">
              <span className="pos-label">Item</span>
              <span className="pos-label pos-r">In stock</span>
              <span className="pos-label pos-r">Send back</span>
              <span className="pos-label pos-r">{franchise ? 'Your price' : 'Sell price'}</span>
              <span className="pos-label pos-r">{franchise ? 'Credit' : 'Value'}</span>
            </div>
            {shown.map((i) => {
              const raw = qty[i.id] ?? '';
              const n = raw === '' ? 0 : Number(raw);
              const bad = !Number.isFinite(n) || n > i.available + 0.0005;
              return (
                <div className={`pos-tr pos-tr-ret${n > 0 ? ' is-picked' : ''}`} role="row" key={i.id}>
                  <span>
                    {i.name}
                    <span className="pos-label" style={{ display: 'block' }}>
                      {[i.code, i.unit, i.category].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  <span className="pos-amount">
                    <button type="button" className="pos-ret-all" onClick={() => setQty((c) => ({ ...c, [i.id]: String(i.available) }))} title="Send all of it back">
                      {quantity(i.available)}
                    </button>
                  </span>
                  <span style={{ textAlign: 'right' }}>
                    <input
                      className={`pos-field pos-count${bad ? ' is-bad' : ''}`}
                      inputMode="decimal"
                      placeholder="0"
                      value={raw}
                      onChange={(e) => setQty((c) => ({ ...c, [i.id]: e.target.value.replace(/[^0-9.]/g, '') }))}
                      onFocus={(e) => e.currentTarget.select()}
                      aria-label={`${i.name} to send back`}
                    />
                  </span>
                  <span className="pos-amount">{money(priceOf(i))}</span>
                  <span className="pos-amount">{bad ? <span className="pos-down">Too many</span> : n > 0 ? <strong>{money(n * priceOf(i))}</strong> : '—'}</span>
                </div>
              );
            })}
            {shown.length === 0 && <p className="pos-empty">No item matches “{q}”.</p>}
          </div>
        )}

        {items.length > 0 && (
          <div className="pos-ret-send">
            <div className="pos-rcv-sum" aria-label="This return">
              <div>
                <span>Items</span>
                <span className="pos-num">{picked.filter((r) => !r.bad).length}</span>
              </div>
              <div>
                <span>Units</span>
                <span className="pos-num">{quantity(units)}</span>
              </div>
              <div className="is-total">
                <span>{franchise ? `Credit due (your price, ${data?.outlet.discount_percent}% off)` : 'Value at selling price'}</span>
                <span className="pos-num">Rs {money(value)}</span>
              </div>
              {franchise && <p className="pos-label">Credited for what the factory counts in.</p>}
            </div>
            <div className="pos-ret-form">
              <label className="pos-rcv-field">
                <span className="pos-label">{reason === 'other' ? 'Why? (needed)' : 'Note (optional)'}</span>
                <input className="pos-field" value={note} maxLength={255} onChange={(e) => setNote(e.target.value)} placeholder="e.g. van number, who is taking it" />
              </label>
              {sendError && (
                <div className="pos-error" role="alert">
                  {sendError}
                </div>
              )}
              {confirming ? (
                <div className="pos-rcv-actions">
                  <span className="pos-ret-confirm">
                    Send {quantity(units)} units back as “{reasonLabel(reason)}”? They leave this outlet&apos;s stock now.
                  </span>
                  <button type="button" className="pos-btn" onClick={() => setConfirming(false)} disabled={busy}>
                    Not yet
                  </button>
                  <button type="button" className="pos-btn pos-btn-accent" onClick={send} disabled={busy}>
                    {busy ? 'Sending…' : 'Send to factory'}
                  </button>
                </div>
              ) : (
                <div className="pos-rcv-actions">
                  <button type="button" className="pos-btn" onClick={clear} disabled={busy || picked.length === 0}>
                    Clear
                  </button>
                  <button
                    type="button"
                    className="pos-btn pos-btn-accent"
                    onClick={() => {
                      setDone('');
                      setSendError('');
                      setConfirming(true);
                    }}
                    disabled={busy || invalid || units <= 0}
                  >
                    Send back →
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      <section aria-label="Sent recently">
        <div className="pos-section-head">
          <h2>Sent recently</h2>
          <span className="pos-label">Last {data?.returns.length ?? 0}</span>
        </div>
        {!data || data.returns.length === 0 ? (
          <p className="pos-empty">No returns yet.</p>
        ) : (
          <div className="pos-table" role="table">
            <div className="pos-tr pos-tr-rcv is-head" role="row">
              <span className="pos-label">Return</span>
              <span className="pos-label">Items</span>
              <span className="pos-label">Status</span>
              <span className="pos-label">Sent by</span>
              <span className="pos-label pos-r">When</span>
            </div>
            {data.returns.map((r) => (
              <div
                className="pos-tr pos-tr-rcv pos-tr-click"
                role="row"
                key={r.id}
                tabIndex={0}
                title="Show the details"
                onClick={() => setDetail(r)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setDetail(r);
                  }
                }}
              >
                <span className="pos-mono-cell">{r.reference}</span>
                <span className="pos-hide-sm">{r.lines.map((l) => `${quantity(l.quantity)} ${l.name}`).join(', ')}</span>
                <span className={statusClass(r)}>
                  {statusText(r)}
                  <span className="pos-label" style={{ display: 'block' }}>
                    {reasonLabel(r.reason)}
                  </span>
                </span>
                <span className="pos-hide-sm">{r.sent_by ?? '—'}</span>
                <span className="pos-mono-cell pos-hide-sm pos-r">{formatDayTime(r.sent_at)}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {detail && (
        <ReturnDetail
          ret={detail}
          onClose={() => setDetail(null)}
          onCancelled={(message) => {
            setDetail(null);
            setDone(message);
            load();
          }}
        />
      )}
    </>
  );
}

function statusText(r: StockReturn): string {
  if (r.status === 'cancelled') return 'Cancelled';
  if (r.status === 'pending') return 'On the way';
  const short = (r.received_total ?? 0) + 0.0005 < r.total_quantity;
  return short ? `Received · ${quantity(r.total_quantity - (r.received_total ?? 0))} short` : 'Received';
}

function statusClass(r: StockReturn): string {
  if (r.status === 'cancelled') return 'pos-muted';
  if (r.status === 'pending') return 'pos-accent';
  return (r.received_total ?? 0) + 0.0005 < r.total_quantity ? 'pos-down' : 'pos-up';
}

/** One return: what was sent, what the factory counted and put back, and (pending) a way to cancel it. */
function ReturnDetail({ ret: r, onClose, onCancelled }: { ret: StockReturn; onClose: () => void; onCancelled: (message: string) => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const franchise = r.business_model === 'franchise';
  const received = r.status === 'received';
  const cancel = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await posApi().post(`/outlet-pos/returns/${r.id}/cancel`);
      onCancelled(res.data?.message ?? 'Cancelled.');
    } catch (err) {
      setError(posErrorMessage(err, "The return wasn't cancelled. Try again."));
      setBusy(false);
    }
  };

  return (
    <div className="pos-modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="pos-modal" role="dialog" aria-modal="true" aria-label={`Return ${r.reference}`}>
        <header className="pos-modal-head">
          <div>
            <span className="pos-label">Return to factory · {reasonLabel(r.reason)}</span>
            <h2 className="pos-mono-cell">{r.reference}</h2>
          </div>
          <span className={`pos-modal-status ${r.status === 'cancelled' ? 'is-back' : r.status === 'pending' ? 'is-short' : 'is-ok'}`}>{statusText(r)}</span>
          <button ref={closeRef} type="button" className="pos-modal-x" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>

        <div className="pos-rcv-meta">
          <div>
            <span className="pos-label">Sent</span>
            <strong>{formatDayTime(r.sent_at)}</strong>
            <span className="pos-label">{r.sent_by ?? '—'}</span>
          </div>
          <div>
            <span className="pos-label">{r.status === 'cancelled' ? 'Cancelled' : 'Counted in'}</span>
            <strong>{r.status === 'cancelled' ? formatDayTime(r.cancelled_at) : received ? formatDayTime(r.received_at) : 'Not yet'}</strong>
            <span className="pos-label">{(r.status === 'cancelled' ? r.cancelled_by : r.received_by) ?? '—'}</span>
          </div>
          <div>
            <span className="pos-label">Units</span>
            <strong>{received ? `${quantity(r.received_total ?? 0)} of ${quantity(r.total_quantity)}` : quantity(r.total_quantity)}</strong>
          </div>
          <div>
            <span className="pos-label">{franchise ? 'Credit' : 'Value'}</span>
            <strong>Rs {money(franchise ? r.credit_value : r.value_at_sell_price)}</strong>
          </div>
        </div>

        {(r.note || r.receive_note) && (
          <div className="pos-modal-notes">
            {r.note && (
              <p>
                <span className="pos-label">Outlet note</span> “{r.note}”
              </p>
            )}
            {r.receive_note && (
              <p>
                <span className="pos-label">Factory note</span> “{r.receive_note}”
              </p>
            )}
          </div>
        )}

        <div className="pos-table" role="table" aria-label="Items">
          <div className="pos-tr pos-tr-retd is-head" role="row">
            <span className="pos-label">Item</span>
            <span className="pos-label pos-r">Sent</span>
            <span className="pos-label pos-r">Arrived</span>
            <span className="pos-label pos-r">To stock</span>
            <span className="pos-label pos-r">Waste</span>
            <span className="pos-label pos-r">{franchise ? 'Your price' : 'Sell price'}</span>
          </div>
          {r.lines.map((l) => {
            const short = received && (l.received_quantity ?? 0) + 0.0005 < l.quantity;
            return (
              <div className="pos-tr pos-tr-retd" role="row" key={l.id}>
                <span>
                  {l.name}
                  {l.unit && (
                    <span className="pos-label" style={{ display: 'block' }}>
                      {l.unit}
                    </span>
                  )}
                </span>
                <span className="pos-amount">{quantity(l.quantity)}</span>
                <span className={`pos-amount ${short ? 'pos-down' : ''}`}>{received ? quantity(l.received_quantity ?? 0) : '—'}</span>
                <span className="pos-amount">{received ? quantity(l.restocked_quantity ?? 0) : '—'}</span>
                <span className={`pos-amount ${received && (l.wasted_quantity ?? 0) > 0 ? 'pos-accent' : ''}`} title={l.waste_reason ?? undefined}>
                  {received ? ((l.wasted_quantity ?? 0) > 0 ? `${quantity(l.wasted_quantity ?? 0)} ${l.waste_reason ?? ''}`.trim() : '—') : '—'}
                </span>
                <span className="pos-amount">{money(franchise ? l.unit_price : l.sell_price)}</span>
              </div>
            );
          })}
        </div>

        {error && (
          <div className="pos-error" role="alert">
            {error}
          </div>
        )}

        <footer className="pos-modal-foot">
          {r.status === 'pending' &&
            (confirm ? (
              <>
                <span className="pos-ret-confirm">Cancel it? The items come back into this outlet&apos;s stock.</span>
                <button type="button" className="pos-btn pos-btn-danger" onClick={cancel} disabled={busy}>
                  {busy ? 'Cancelling…' : 'Yes, cancel'}
                </button>
              </>
            ) : (
              <button type="button" className="pos-link pos-down" onClick={() => setConfirm(true)}>
                Cancel this return…
              </button>
            ))}
          <button type="button" className="pos-btn" onClick={onClose}>
            Close
          </button>
        </footer>
      </div>
    </div>
  );
}
