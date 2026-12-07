'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { posApi, posErrorMessage } from '@/lib/posApi';
import { formatDayTime, money, quantity, rupees } from './format';
import type { Transfer } from './types';

/**
 * Receive stock: transfers the factory has sent to this outlet. The outlet counts what arrived and accepts
 * it (only then is it in the outlet's stock), noting anything short, or sends the whole transfer back.
 */
export default function ReceiveView({ active, onCount }: { active: boolean; onCount: (n: number) => void }) {
  const [pending, setPending] = useState<Transfer[] | null>(null);
  const [recent, setRecent] = useState<Transfer[]>([]);
  const [error, setError] = useState('');
  const [openRef, setOpenRef] = useState<string | null>(null);
  const [done, setDone] = useState('');
  const [detail, setDetail] = useState<Transfer | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await posApi().get('/outlet-pos/transfers');
      const p: Transfer[] = res.data?.data?.pending ?? [];
      setPending(p);
      setRecent(res.data?.data?.recent ?? []);
      setError('');
      onCount(p.length);
      setOpenRef((ref) => (ref && p.some((t) => t.reference === ref) ? ref : p[0]?.reference ?? null));
    } catch (err) {
      setError(posErrorMessage(err, "Couldn't load the transfers."));
    }
  }, [onCount]);

  // Load when opened, and check for new transfers every minute while open.
  useEffect(() => {
    if (!active) return;
    load();
    const timer = window.setInterval(() => !document.hidden && load(), 60_000);
    return () => window.clearInterval(timer);
  }, [active, load]);

  const open = pending?.find((t) => t.reference === openRef) ?? null;

  return (
    <>
      <header className="pos-head">
        <div>
          <div className="pos-label">From the factory</div>
          <h1>Receive stock</h1>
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

      <section aria-label="Waiting to be received">
        <div className="pos-section-head">
          <h2>Waiting to be received</h2>
          <span className="pos-label">{pending ? `${pending.length} ${pending.length === 1 ? 'transfer' : 'transfers'}` : 'Loading'}</span>
        </div>
        {pending === null ? (
          <div className="pos-skel" style={{ height: 120 }} />
        ) : pending.length === 0 ? (
          <p className="pos-empty">Nothing is on the way. Stock the factory sends to this outlet shows up here to be checked in.</p>
        ) : (
          <div className="pos-rcv">
            <div className="pos-rcv-list" role="listbox" aria-label="Transfers">
              {pending.map((t) => (
                <button
                  type="button"
                  key={t.reference}
                  role="option"
                  aria-selected={t.reference === openRef}
                  className="pos-rcv-item"
                  onClick={() => {
                    setOpenRef(t.reference);
                    setDone('');
                  }}
                >
                  <span className="pos-mono-cell">{t.reference}</span>
                  <strong>
                    {t.lines.length} {t.lines.length === 1 ? 'item' : 'items'} · {quantity(t.total_quantity)} units
                  </strong>
                  <span className="pos-label">
                    Sent {formatDayTime(t.sent_at)}
                    {t.sent_by ? ` · ${t.sent_by}` : ''}
                  </span>
                  <span className="pos-rcv-item-amt">
                    {t.business_model === 'franchise' ? `Invoice Rs ${rupees(t.invoice_total ?? 0)}` : `Value Rs ${rupees(t.value_at_sell_price)}`}
                  </span>
                </button>
              ))}
            </div>
            {open && (
              <CheckIn
                key={open.reference}
                transfer={open}
                onDone={(message) => {
                  setDone(message);
                  load();
                }}
              />
            )}
          </div>
        )}
      </section>

      <section aria-label="Received recently">
        <div className="pos-section-head">
          <h2>Received recently</h2>
          <span className="pos-label">Last {recent.length || 0}</span>
        </div>
        {recent.length === 0 ? (
          <p className="pos-empty">Nothing received yet.</p>
        ) : (
          <div className="pos-table" role="table">
            <div className="pos-tr pos-tr-rcv is-head" role="row">
              <span className="pos-label">Transfer</span>
              <span className="pos-label">Items</span>
              <span className="pos-label">Result</span>
              <span className="pos-label">Checked in by</span>
              <span className="pos-label" style={{ textAlign: 'right' }}>
                When
              </span>
            </div>
            {recent.map((t) => {
              const short = t.status === 'accepted' && t.total_received + 0.004 < t.total_quantity;
              return (
                <div
                  className="pos-tr pos-tr-rcv pos-tr-click"
                  role="row"
                  key={t.reference}
                  tabIndex={0}
                  title="Show the details"
                  onClick={() => setDetail(t)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setDetail(t);
                    }
                  }}
                >
                  <span className="pos-mono-cell">{t.reference}</span>
                  <span className="pos-hide-sm">{t.lines.map((l) => `${quantity(l.received_quantity ?? l.quantity)} ${l.item}`).join(', ')}</span>
                  <span className={t.status === 'returned' ? 'pos-down' : short ? 'pos-accent' : 'pos-up'}>
                    {t.status === 'returned' ? 'Sent back' : short ? `Short by ${quantity(t.total_quantity - t.total_received)}` : 'Received in full'}
                    {t.business_model === 'franchise' && t.status !== 'returned' && (
                      <span className="pos-label" style={{ display: 'block' }}>
                        Invoice Rs {money(t.invoice_for_received ?? 0)}
                      </span>
                    )}
                    {t.receive_note ? <span className="pos-label" style={{ display: 'block' }}>{t.receive_note}</span> : null}
                  </span>
                  <span className="pos-hide-sm">{t.received_by ?? '—'}</span>
                  <span className="pos-mono-cell pos-hide-sm" style={{ textAlign: 'right' }}>
                    {formatDayTime(t.received_at)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>
      {detail && <TransferDetail transfer={detail} onClose={() => setDetail(null)} />}
    </>
  );
}

/** One transfer: count each line, then accept or send it back. */
function CheckIn({ transfer, onDone }: { transfer: Transfer; onDone: (message: string) => void }) {
  const [counts, setCounts] = useState<Record<number, string>>(() => Object.fromEntries(transfer.lines.map((l) => [l.id, String(l.quantity)])));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sendingBack, setSendingBack] = useState(false);

  const rows = useMemo(
    () =>
      transfer.lines.map((l) => {
        const raw = counts[l.id] ?? '';
        const got = raw === '' ? NaN : Number(raw);
        return { line: l, got, short: Number.isFinite(got) ? Math.max(l.quantity - got, 0) : 0, over: Number.isFinite(got) && got > l.quantity + 0.004 };
      }),
    [transfer.lines, counts],
  );
  const invalid = rows.some((r) => !Number.isFinite(r.got) || r.got < 0 || r.over);
  const anyShort = rows.some((r) => r.short > 0.004);
  const franchise = transfer.business_model === 'franchise';
  // What the outlet is invoiced (franchise) or the stock is worth (company-owned) for what arrived, as counted.
  const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
  const lineAmount = (r: (typeof rows)[number]) => r2(r.line.unit_price * (Number.isFinite(r.got) ? Math.max(r.got, 0) : 0));
  const arrivedTotal = r2(rows.reduce((s, r) => s + lineAmount(r), 0));
  const sentTotal = franchise ? transfer.invoice_total ?? 0 : transfer.value_at_sell_price;
  const shortValue = r2(Math.max(sentTotal - arrivedTotal, 0));

  const accept = async () => {
    if (anyShort && !note.trim()) {
      setError('Some items arrived short. Add a note saying what happened.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await posApi().post(`/outlet-pos/transfers/${encodeURIComponent(transfer.reference)}/accept`, {
        lines: rows.map((r) => ({ id: r.line.id, received_quantity: r.got })),
        note: note.trim() || undefined,
      });
      onDone(res.data?.message ?? 'Received.');
    } catch (err) {
      setError(posErrorMessage(err, "The transfer wasn't received. Try again."));
      setBusy(false);
    }
  };

  const sendBack = async () => {
    if (!note.trim()) {
      setError('Say why the stock is being sent back.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await posApi().post(`/outlet-pos/transfers/${encodeURIComponent(transfer.reference)}/send-back`, { note: note.trim() });
      onDone(res.data?.message ?? 'Sent back.');
    } catch (err) {
      setError(posErrorMessage(err, "The transfer wasn't sent back. Try again."));
      setBusy(false);
    }
  };

  return (
    <div className="pos-rcv-detail">
      <div className="pos-rcv-meta">
        <div>
          <span className="pos-label">Transfer</span>
          <strong className="pos-mono-cell">{transfer.reference}</strong>
        </div>
        <div>
          <span className="pos-label">Sent</span>
          <strong>{formatDayTime(transfer.sent_at)}</strong>
        </div>
        <div>
          <span className="pos-label">By</span>
          <strong>{transfer.sent_by ?? '—'}</strong>
        </div>
        <div>
          <span className="pos-label">{franchise ? 'Invoice' : 'Stock value'}</span>
          <strong>Rs {money(sentTotal)}</strong>
        </div>
      </div>
      <div className={`pos-rcv-model ${franchise ? 'is-franchise' : 'is-own'}`}>
        <strong>{franchise ? 'Franchise outlet' : 'Company-owned outlet'}</strong>
        <span>
          {franchise
            ? `Invoiced at the selling price less ${transfer.discount_percent}%. ${
                transfer.payment_terms === 'credit'
                  ? `On ${transfer.credit_days} days' credit${transfer.due_date ? `, due ${formatDue(transfer.due_date)}` : ''}.`
                  : transfer.payment_terms === 'on_delivery'
                    ? 'Pay on delivery.'
                    : ''
              } You pay for what arrives.`
            : 'No invoice: the stock stays the company’s. Valued at the selling price.'}
        </span>
      </div>
      {transfer.notes && <p className="pos-rcv-note">“{transfer.notes}”</p>}

      <div className="pos-table" role="table" aria-label="Items in this transfer">
        <div className="pos-tr pos-tr-count is-head" role="row">
          <span className="pos-label">Item</span>
          <span className="pos-label" style={{ textAlign: 'right' }}>
            Sent
          </span>
          <span className="pos-label" style={{ textAlign: 'right' }}>
            Arrived
          </span>
          <span className="pos-label" style={{ textAlign: 'right' }}>
            Short
          </span>
          <span className="pos-label" style={{ textAlign: 'right' }}>
            {franchise ? 'Your price' : 'Sell price'}
          </span>
          <span className="pos-label" style={{ textAlign: 'right' }}>
            Amount
          </span>
        </div>
        {rows.map((r) => {
          const { line, short, over } = r;
          return (
          <div className="pos-tr pos-tr-count" role="row" key={line.id}>
            <span>
              {line.item}
              <span className="pos-label" style={{ display: 'block' }}>
                {[line.code, line.unit].filter(Boolean).join(' · ')}
              </span>
            </span>
            <span className="pos-amount">{quantity(line.quantity)}</span>
            <span style={{ textAlign: 'right' }}>
              <input
                className={`pos-field pos-count${over ? ' is-bad' : ''}`}
                inputMode="decimal"
                value={counts[line.id] ?? ''}
                onChange={(e) => setCounts((c) => ({ ...c, [line.id]: e.target.value.replace(/[^0-9.]/g, '') }))}
                onFocus={(e) => e.currentTarget.select()}
                aria-label={`${line.item} arrived`}
              />
            </span>
            <span className={`pos-amount ${short > 0.004 ? 'pos-accent' : ''}`}>{over ? 'Too many' : short > 0.004 ? quantity(short) : '—'}</span>
            <span className="pos-amount pos-rcv-price">
              {money(line.unit_price)}
              {franchise && line.sell_price > line.unit_price && <small>{money(line.sell_price)}</small>}
            </span>
            <span className="pos-amount">
              <strong>{money(lineAmount(r))}</strong>
            </span>
          </div>
          );
        })}
      </div>

      <div className="pos-rcv-sum" aria-label={franchise ? 'Invoice' : 'Stock value'}>
        {franchise ? (
          <>
            <div>
              <span>Value at selling price</span>
              <span className="pos-num">Rs {money(transfer.value_at_sell_price)}</span>
            </div>
            <div>
              <span>Franchise discount ({transfer.discount_percent}%)</span>
              <span className="pos-num">− Rs {money(transfer.discount_amount)}</span>
            </div>
            <div>
              <span>Invoice for what was sent</span>
              <span className="pos-num">Rs {money(sentTotal)}</span>
            </div>
            {shortValue > 0.004 && (
              <div className="pos-accent">
                <span>Less: items short</span>
                <span className="pos-num">− Rs {money(shortValue)}</span>
              </div>
            )}
            <div className="is-total">
              <span>You pay</span>
              <span className="pos-num">Rs {money(arrivedTotal)}</span>
            </div>
            <p className="pos-label">
              {transfer.payment_terms === 'credit'
                ? `${transfer.credit_days} days' credit${transfer.due_date ? ` · due ${formatDue(transfer.due_date)}` : ''}`
                : transfer.payment_terms === 'on_delivery'
                  ? 'Pay on delivery'
                  : 'Payment terms not set'}
            </p>
          </>
        ) : (
          <>
            <div>
              <span>Stock value sent (at selling price)</span>
              <span className="pos-num">Rs {money(sentTotal)}</span>
            </div>
            {shortValue > 0.004 && (
              <div className="pos-accent">
                <span>Less: items short</span>
                <span className="pos-num">− Rs {money(shortValue)}</span>
              </div>
            )}
            <div className="is-total">
              <span>Stock value received</span>
              <span className="pos-num">Rs {money(arrivedTotal)}</span>
            </div>
            <p className="pos-label">Company-owned outlet · no invoice</p>
          </>
        )}
      </div>

      <label className="pos-rcv-field">
        <span className="pos-label">{anyShort ? 'What happened? (needed when short)' : 'Note (optional)'}</span>
        <input className="pos-field" value={note} maxLength={255} onChange={(e) => setNote(e.target.value)} placeholder={anyShort ? 'e.g. one box crushed in the van' : ''} />
      </label>

      {error && (
        <div className="pos-error" role="alert">
          {error}
        </div>
      )}

      {sendingBack ? (
        <div className="pos-rcv-actions">
          <span>Send the whole transfer back to the factory? Nothing will be added to this outlet.</span>
          <button type="button" className="pos-btn" onClick={() => setSendingBack(false)} disabled={busy}>
            Keep it
          </button>
          <button type="button" className="pos-btn pos-btn-danger" onClick={sendBack} disabled={busy}>
            {busy ? 'Sending back…' : 'Send back'}
          </button>
        </div>
      ) : (
        <div className="pos-rcv-actions">
          <button type="button" className="pos-link" onClick={() => setSendingBack(true)} disabled={busy}>
            Send it all back…
          </button>
          <button type="button" className="pos-btn pos-btn-accent" onClick={accept} disabled={busy || invalid}>
            {busy ? 'Receiving…' : anyShort ? 'Receive what arrived →' : 'Receive all →'}
          </button>
        </div>
      )}
    </div>
  );
}

/** "5 Jan 2027" for a YYYY-MM-DD due date. */
function formatDue(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** A transfer that has been dealt with: what was sent, what arrived, the prices and (franchise) the invoice. */
function TransferDetail({ transfer: t, onClose }: { transfer: Transfer; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const franchise = t.business_model === 'franchise';
  const returned = t.status === 'returned';
  const arrivedOf = (l: Transfer['lines'][number]) => (returned ? 0 : l.received_quantity ?? l.quantity);
  const sentTotal = franchise ? t.invoice_total ?? 0 : t.value_at_sell_price;
  const arrivedTotal = Math.round(t.lines.reduce((s, l) => s + l.unit_price * arrivedOf(l), 0) * 100) / 100;
  const shortValue = Math.max(Math.round((sentTotal - arrivedTotal) * 100) / 100, 0);
  const short = !returned && t.total_received + 0.004 < t.total_quantity;

  return (
    <div className="pos-modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="pos-modal" role="dialog" aria-modal="true" aria-label={`Transfer ${t.reference}`}>
        <header className="pos-modal-head">
          <div>
            <span className="pos-label">Transfer</span>
            <h2 className="pos-mono-cell">{t.reference}</h2>
          </div>
          <span className={`pos-modal-status ${returned ? 'is-back' : short ? 'is-short' : 'is-ok'}`}>
            {returned ? 'Sent back' : short ? `Short by ${quantity(t.total_quantity - t.total_received)}` : 'Received in full'}
          </span>
          <button ref={closeRef} type="button" className="pos-modal-x" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>

        <div className="pos-rcv-meta">
          <div>
            <span className="pos-label">Sent</span>
            <strong>{formatDayTime(t.sent_at)}</strong>
            <span className="pos-label">{t.sent_by ?? '—'}</span>
          </div>
          <div>
            <span className="pos-label">{returned ? 'Sent back' : 'Checked in'}</span>
            <strong>{formatDayTime(t.received_at)}</strong>
            <span className="pos-label">{t.received_by ?? '—'}</span>
          </div>
          <div>
            <span className="pos-label">Items</span>
            <strong>
              {t.lines.length} · {quantity(returned ? 0 : t.total_received)} of {quantity(t.total_quantity)} units
            </strong>
          </div>
          <div>
            <span className="pos-label">{franchise ? 'Invoice' : 'Stock value'}</span>
            <strong>Rs {money(arrivedTotal)}</strong>
          </div>
        </div>

        <div className={`pos-rcv-model ${franchise ? 'is-franchise' : 'is-own'}`}>
          <strong>{franchise ? `Franchise · ${t.discount_percent}% off` : 'Company-owned'}</strong>
          <span>
            {franchise
              ? t.payment_terms === 'credit'
                ? `${t.credit_days} days' credit${t.due_date ? `, due ${formatDue(t.due_date)}` : ''}`
                : t.payment_terms === 'on_delivery'
                  ? 'Pay on delivery'
                  : 'Payment terms not set'
              : 'No invoice; valued at the selling price'}
          </span>
        </div>

        {(t.notes || t.receive_note) && (
          <div className="pos-modal-notes">
            {t.notes && (
              <p>
                <span className="pos-label">Factory note</span> “{t.notes}”
              </p>
            )}
            {t.receive_note && (
              <p>
                <span className="pos-label">{returned ? 'Why it was sent back' : 'Note at check-in'}</span> “{t.receive_note}”
              </p>
            )}
          </div>
        )}

        <div className="pos-table" role="table" aria-label="Items">
          <div className="pos-tr pos-tr-count is-head" role="row">
            <span className="pos-label">Item</span>
            <span className="pos-label pos-r">Sent</span>
            <span className="pos-label pos-r">Arrived</span>
            <span className="pos-label pos-r">Short</span>
            <span className="pos-label pos-r">{franchise ? 'Your price' : 'Sell price'}</span>
            <span className="pos-label pos-r">Amount</span>
          </div>
          {t.lines.map((l) => {
            const got = arrivedOf(l);
            const miss = Math.max(l.quantity - got, 0);
            return (
              <div className="pos-tr pos-tr-count" role="row" key={l.id}>
                <span>
                  {l.item}
                  <span className="pos-label" style={{ display: 'block' }}>
                    {[l.code, l.unit].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <span className="pos-amount">{quantity(l.quantity)}</span>
                <span className="pos-amount">
                  <strong>{quantity(got)}</strong>
                </span>
                <span className={`pos-amount ${miss > 0.004 ? 'pos-accent' : ''}`}>{miss > 0.004 ? quantity(miss) : '—'}</span>
                <span className="pos-amount pos-rcv-price">
                  {money(l.unit_price)}
                  {franchise && l.sell_price > l.unit_price && <small>{money(l.sell_price)}</small>}
                </span>
                <span className="pos-amount">
                  <strong>{money(l.unit_price * got)}</strong>
                </span>
              </div>
            );
          })}
        </div>

        <div className="pos-rcv-sum">
          {franchise && (
            <>
              <div>
                <span>Value at selling price</span>
                <span className="pos-num">Rs {money(t.value_at_sell_price)}</span>
              </div>
              <div>
                <span>Franchise discount ({t.discount_percent}%)</span>
                <span className="pos-num">− Rs {money(t.discount_amount)}</span>
              </div>
            </>
          )}
          <div>
            <span>{franchise ? 'Invoice for what was sent' : 'Stock value sent'}</span>
            <span className="pos-num">Rs {money(sentTotal)}</span>
          </div>
          {shortValue > 0.004 && (
            <div className="pos-accent">
              <span>{returned ? 'Less: sent back' : 'Less: items short'}</span>
              <span className="pos-num">− Rs {money(shortValue)}</span>
            </div>
          )}
          <div className="is-total">
            <span>{franchise ? 'Outlet pays' : 'Stock value received'}</span>
            <span className="pos-num">Rs {money(arrivedTotal)}</span>
          </div>
        </div>

        <footer className="pos-modal-foot">
          <button type="button" className="pos-btn" onClick={onClose}>
            Close
          </button>
        </footer>
      </div>
    </div>
  );
}
