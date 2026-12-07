'use client';

import { useEffect, useRef, useState } from 'react';
import { posApi, posErrorMessage } from '@/lib/posApi';
import { money } from '../format';
import type { Customer, Held } from './useSale';
import { lineAmount, ORDER_TYPES } from './useSale';

/** A centred dialog. Esc or a click outside closes it. */
export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  return (
    <div className="ps-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`ps-dialog${wide ? ' is-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="ps-dialog-head">
          <h2>{title}</h2>
          <button type="button" className="ps-x" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Pick a loyalty customer (needed for credit and points) or go back to walk-in. */
export function CustomerDialog({ current, onPick, onClose }: { current: Customer | null; onPick: (c: Customer | null) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<Customer[] | null>(null);
  const [error, setError] = useState('');
  const [active, setActive] = useState(0);
  const seq = useRef(0);

  useEffect(() => {
    const id = ++seq.current;
    const timer = window.setTimeout(async () => {
      try {
        const res = await posApi().get('/outlet-pos/loyalty-customers', { params: { search: q.trim() || undefined, status: 'active', per_page: 20 } });
        if (id !== seq.current) return;
        const list = (res.data?.data?.data ?? []) as { id: number; name: string; phone?: string | null; points_balance?: number }[];
        setRows(list.map((c) => ({ id: c.id, name: c.name, phone: c.phone, points: Number(c.points_balance || 0) })));
        setActive(0);
        setError('');
      } catch (err) {
        if (id === seq.current) setError(posErrorMessage(err, "Couldn't load customers."));
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [q]);

  return (
    <Dialog title="Customer" onClose={onClose}>
      <input
        className="ps-input"
        autoFocus
        placeholder="Name, phone or code"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (!rows?.length) return;
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, rows.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            onPick(rows[active]);
          }
        }}
      />
      {error && <p className="ps-error">{error}</p>}
      <div className="ps-list">
        <button type="button" className={`ps-list-row${!current ? ' is-current' : ''}`} onClick={() => onPick(null)}>
          <span>Walk-in</span>
          <span className="ps-muted">No customer</span>
        </button>
        {rows === null && !error && <p className="ps-muted ps-pad">Loading…</p>}
        {rows?.length === 0 && <p className="ps-muted ps-pad">No loyalty customers match. Register new customers under Customers.</p>}
        {rows?.map((c, i) => (
          <button
            type="button"
            key={c.id}
            className={`ps-list-row${i === active ? ' is-active' : ''}${current?.id === c.id ? ' is-current' : ''}`}
            onClick={() => onPick(c)}
            onMouseEnter={() => setActive(i)}
          >
            <span>
              {c.name}
              {c.phone && <span className="ps-muted"> · {c.phone}</span>}
            </span>
            <span className="ps-muted">{money(c.points ?? 0)} pts</span>
          </button>
        ))}
      </div>
    </Dialog>
  );
}

/** Held bills on this machine: bring one back or throw it away. */
export function RecallDialog({ held, onRecall, onDiscard, onClose }: { held: Held[]; onRecall: (id: string) => void; onDiscard: (id: string) => void; onClose: () => void }) {
  const [confirm, setConfirm] = useState<string | null>(null);
  return (
    <Dialog title={`Held bills (${held.length})`} onClose={onClose} wide>
      {held.length === 0 ? (
        <p className="ps-muted ps-pad">No held bills. Use Hold to put a bill aside while you serve someone else.</p>
      ) : (
        <div className="ps-list">
          {held.map((h, i) => {
            const total = h.lines.reduce((s, l) => s + lineAmount(l), 0) - h.billDiscount;
            const t = new Date(h.savedAt);
            return (
              <div className="ps-held" key={h.id}>
                <div>
                  <strong>
                    {i === 0 ? 'Latest · ' : ''}
                    {ORDER_TYPES.find((o) => o.key === h.orderType)?.label}
                    {h.orderType === 'dine_in' && h.table ? ` · Table ${h.table}` : ''}
                    {h.customer ? ` · ${h.customer.name}` : ''}
                  </strong>
                  <div className="ps-muted">
                    {h.lines.length} {h.lines.length === 1 ? 'item' : 'items'} · held {String(t.getHours()).padStart(2, '0')}:{String(t.getMinutes()).padStart(2, '0')} ·{' '}
                    {h.lines.slice(0, 3).map((l) => l.item.name).join(', ')}
                    {h.lines.length > 3 ? '…' : ''}
                  </div>
                </div>
                <strong className="ps-num">Rs {money(total)}</strong>
                <div className="ps-row-actions">
                  {confirm === h.id ? (
                    <>
                      <button type="button" className="ps-btn is-danger" onClick={() => onDiscard(h.id)}>
                        Discard
                      </button>
                      <button type="button" className="ps-btn" onClick={() => setConfirm(null)}>
                        Keep
                      </button>
                    </>
                  ) : (
                    <>
                      <button type="button" className="ps-btn is-accent" onClick={() => onRecall(h.id)}>
                        Recall
                      </button>
                      <button type="button" className="ps-btn" onClick={() => setConfirm(h.id)}>
                        Discard…
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Dialog>
  );
}

/** A discount: per cent of the base, or (for the bill) an amount in rupees. */
export function DiscountDialog({
  title,
  base,
  current,
  maxPercent,
  allowAmount,
  onApply,
  onClose,
}: {
  title: string;
  base: number;
  current: number; // per cent for a line, rupees for the bill
  maxPercent: number;
  allowAmount: boolean;
  onApply: (value: number, unit: 'percent' | 'amount') => string | null;
  onClose: () => void;
}) {
  const [unit, setUnit] = useState<'percent' | 'amount'>(allowAmount ? 'amount' : 'percent');
  const [value, setValue] = useState(current ? String(current) : '');
  const [error, setError] = useState('');
  const n = Number(value) || 0;
  const off = unit === 'percent' ? (base * n) / 100 : n;

  const apply = () => {
    const problem = onApply(n, unit);
    if (problem) setError(problem);
    else onClose();
  };

  return (
    <Dialog title={title} onClose={onClose}>
      {allowAmount && (
        <div className="ps-seg">
          <button type="button" aria-pressed={unit === 'amount'} onClick={() => setUnit('amount')}>
            Rs
          </button>
          <button type="button" aria-pressed={unit === 'percent'} onClick={() => setUnit('percent')}>
            %
          </button>
        </div>
      )}
      <input
        className="ps-input ps-input-big"
        autoFocus
        inputMode="decimal"
        value={value}
        onChange={(e) => {
          setValue(e.target.value.replace(/[^0-9.]/g, ''));
          setError('');
        }}
        onKeyDown={(e) => e.key === 'Enter' && apply()}
        aria-label={unit === 'percent' ? 'Discount per cent' : 'Discount in rupees'}
      />
      <p className="ps-muted">
        Takes Rs {money(Math.min(off, base))} off Rs {money(base)}. {maxPercent < 100 ? `Up to ${maxPercent}% without a manager.` : ''}
      </p>
      {error && <p className="ps-error">{error}</p>}
      <div className="ps-dialog-foot">
        <button type="button" className="ps-btn" onClick={() => onApply(0, unit) === null && onClose()}>
          No discount
        </button>
        <button type="button" className="ps-btn is-accent" onClick={apply}>
          Apply
        </button>
      </div>
    </Dialog>
  );
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', '⌫'];

/** Touch payment: cash and/or card on a keypad, with quick cash amounts and the change. */
export function PayDialog({
  total,
  customer,
  paying,
  error,
  onPay,
  onClose,
}: {
  total: number;
  customer: Customer | null;
  paying: boolean;
  error: string;
  onPay: (cash: number, card: number) => void;
  onClose: () => void;
}) {
  const [cash, setCash] = useState('');
  const [card, setCard] = useState('');
  const [field, setField] = useState<'cash' | 'card'>('cash');
  const cashN = Number(cash) || 0;
  const cardN = Number(card) || 0;
  const paid = cashN + cardN;
  const change = Math.max(paid - total, 0);
  const due = Math.max(total - paid, 0);
  const ok = !paying && (due < 0.005 || (customer !== null && cardN <= total));

  const set = field === 'cash' ? setCash : setCard;
  const press = (k: string) => {
    set((v) => (k === '⌫' ? v.slice(0, -1) : (v + k).replace(/^0+(?=\d)/, '').slice(0, 10)));
  };
  const quick = [total, Math.ceil(total / 500) * 500, Math.ceil(total / 1000) * 1000, Math.ceil(total / 5000) * 5000].filter((v, i, a) => v > 0 && a.indexOf(v) === i);

  return (
    <Dialog title={`Pay Rs ${money(total)}`} onClose={onClose} wide>
      <div className="ps-pay">
        <div className="ps-pay-fields">
          <button type="button" className={`ps-pay-field${field === 'cash' ? ' is-on' : ''}`} onClick={() => setField('cash')}>
            <span>Cash</span>
            <strong className="ps-num">{cash ? money(cashN) : '0.00'}</strong>
          </button>
          <button type="button" className={`ps-pay-field${field === 'card' ? ' is-on' : ''}`} onClick={() => setField('card')}>
            <span>Card</span>
            <strong className="ps-num">{card ? money(cardN) : '0.00'}</strong>
          </button>
          <div className="ps-quick">
            {quick.map((v, i) => (
              <button
                type="button"
                key={v}
                className="ps-btn"
                onClick={() => {
                  setField('cash');
                  setCash(String(Math.max(v - cardN, 0)));
                }}
              >
                {i === 0 ? 'Exact' : money(v).replace('.00', '')}
              </button>
            ))}
            <button
              type="button"
              className="ps-btn"
              onClick={() => {
                setField('card');
                setCard(String(Math.max(total - cashN, 0)));
              }}
            >
              Rest by card
            </button>
          </div>
          <div className={`ps-pay-result ${due > 0.004 ? 'is-due' : 'is-change'}`}>
            <span>{due > 0.004 ? (customer ? `On ${customer.name}'s credit` : 'Still to pay') : 'Change'}</span>
            <strong className="ps-num">Rs {money(due > 0.004 ? due : change)}</strong>
          </div>
        </div>
        <div className="ps-keypad">
          {KEYS.map((k) => (
            <button type="button" key={k} onClick={() => press(k)} aria-label={k === '⌫' ? 'Delete' : k}>
              {k}
            </button>
          ))}
        </div>
      </div>
      {error && <p className="ps-error">{error}</p>}
      <button type="button" className="ps-pay-btn" disabled={!ok} onClick={() => onPay(cashN, cardN)}>
        {paying ? 'Saving…' : due > 0.004 && !customer ? `Rs ${money(due)} still to pay` : 'Pay & print'}
      </button>
    </Dialog>
  );
}

/** Before the first sale of the day: count the float and open the drawer. */
export function DrawerGate({ status, onOpened }: { status: string; onOpened: () => void }) {
  const [float, setFloat] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const open = async () => {
    setBusy(true);
    setError('');
    try {
      await posApi().post('/outlet-pos/cash-drawer-open', { opening_balance: Number(float) || 0 });
      onOpened();
    } catch (err) {
      setError(posErrorMessage(err, "The drawer couldn't be opened."));
      setBusy(false);
    }
  };

  return (
    <div className="ps-scrim is-solid">
      <div className="ps-dialog" role="dialog" aria-modal="true" aria-label="Open the cash drawer">
        <div className="ps-dialog-head">
          <h2>{status === 'closed' ? 'The drawer is closed for today' : 'Open the cash drawer'}</h2>
        </div>
        <p className="ps-muted">
          {status === 'closed'
            ? 'Today’s drawer was closed. Count the cash in it and open it again to keep selling.'
            : 'Count the cash in the drawer (the float) and enter it. You can start selling straight after.'}
        </p>
        <label className="ps-label-text" htmlFor="ps-float">
          Cash in the drawer (Rs)
        </label>
        <input
          id="ps-float"
          className="ps-input ps-input-big"
          autoFocus
          inputMode="decimal"
          value={float}
          onChange={(e) => setFloat(e.target.value.replace(/[^0-9.]/g, ''))}
          onKeyDown={(e) => e.key === 'Enter' && !busy && open()}
        />
        {error && <p className="ps-error">{error}</p>}
        <button type="button" className="ps-pay-btn" disabled={busy} onClick={open}>
          {busy ? 'Opening…' : 'Open drawer'}
        </button>
      </div>
    </div>
  );
}
