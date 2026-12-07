'use client';

import { useEffect, useMemo, useState } from 'react';
import { money, quantity } from '../format';
import { Dialog } from './SaleDialogs';
import type { TabLine, TableDetails, TableTab } from './useSale';

/** The time now, updated every half minute (for "open 1h 05m"). */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);
  return now;
}

export function openFor(openedAt: string | null, now: number): string {
  if (!openedAt) return '';
  const mins = Math.max(0, Math.floor((now - new Date(openedAt).getTime()) / 60_000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min`;
  return `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}m`;
}

const hhmm = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** Open tables, and opening a new one. */
export function TablesDialog({
  tables,
  error,
  currentId,
  onPick,
  onOpen,
  onCloseTable,
  onRefresh,
  onClose,
}: {
  tables: TableTab[] | null;
  error: string;
  currentId: number | null;
  onPick: (tab: TableTab) => void;
  onOpen: (details: TableDetails) => Promise<string | null>;
  onCloseTable: (tab: TableTab) => Promise<string | null>;
  onRefresh: () => void;
  onClose: () => void;
}) {
  const now = useNow();
  const [table, setTable] = useState('');
  const [guests, setGuests] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    onRefresh();
  }, [onRefresh]);

  const open = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!table.trim()) {
      setFormError('Enter the table number or name.');
      return;
    }
    setBusy(true);
    setFormError('');
    const err = await onOpen({ table: table.trim(), guests: guests ? Number(guests) : null, customer_name: name.trim() || null });
    setBusy(false);
    if (err) setFormError(err);
    else onClose();
  };

  return (
    <Dialog title={`Tables${tables ? ` · ${tables.length} open` : ''}`} onClose={onClose} wide>
      <form className="ps-tbl-open" onSubmit={open}>
        <label>
          <span>Table</span>
          <input className="ps-input" value={table} maxLength={20} onChange={(e) => setTable(e.target.value)} placeholder="e.g. 5 or Garden 2" autoFocus />
        </label>
        <label>
          <span>Guests</span>
          <input className="ps-input" inputMode="numeric" value={guests} onChange={(e) => setGuests(e.target.value.replace(/\D/g, '').slice(0, 3))} placeholder="—" />
        </label>
        <label className="is-grow">
          <span>Name (optional)</span>
          <input className="ps-input" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="Guest or booking name" />
        </label>
        <button type="submit" className="ps-btn is-accent" disabled={busy}>
          {busy ? 'Opening…' : 'Open table'}
        </button>
      </form>
      {formError && <p className="ps-error">{formError}</p>}
      {error && <p className="ps-error">{error}</p>}

      {tables === null ? (
        <div className="ps-tbl-grid">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="ps-tbl-card pos-skel" style={{ height: 118 }} />
          ))}
        </div>
      ) : tables.length === 0 ? (
        <p className="ps-muted ps-pad">No tables open. Open one when guests sit down; add to it each time they order, and take the payment when they finish.</p>
      ) : (
        <div className="ps-tbl-grid">
          {tables.map((t) => (
            <div key={t.id} className={`ps-tbl-card${t.id === currentId ? ' is-current' : ''}`}>
              <button type="button" className="ps-tbl-pick" onClick={() => onPick(t)}>
                <span className="ps-tbl-name">Table {t.table}</span>
                <span className="ps-muted">
                  {[t.guests ? `${t.guests} ${t.guests === 1 ? 'guest' : 'guests'}` : null, `open ${openFor(t.opened_at, now)}`].filter(Boolean).join(' · ')}
                </span>
                {t.customer_name && <span className="ps-muted">{t.customer_name}</span>}
                <span className="ps-tbl-total">
                  <span className="ps-muted">
                    {quantity(t.items)} {t.items === 1 ? 'item' : 'items'}
                    {t.rounds > 1 ? ` · ${t.rounds} rounds` : ''}
                  </span>
                  <strong className="ps-num">Rs {money(t.total)}</strong>
                </span>
              </button>
              {t.items === 0 && (
                <button
                  type="button"
                  className="ps-link ps-tbl-close"
                  onClick={async () => {
                    const err = await onCloseTable(t);
                    if (err) setFormError(err);
                  }}
                >
                  Close empty table
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </Dialog>
  );
}

/** Move the bill to another table, or change the number of guests. */
export function TableEditDialog({ tab, onSave, onClose }: { tab: TableTab; onSave: (d: Partial<TableDetails>) => Promise<string | null>; onClose: () => void }) {
  const [table, setTable] = useState(tab.table);
  const [guests, setGuests] = useState(tab.guests ? String(tab.guests) : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!table.trim()) {
      setError('Enter the table number or name.');
      return;
    }
    setBusy(true);
    const err = await onSave({ table: table.trim(), guests: guests ? Number(guests) : null });
    setBusy(false);
    if (err) setError(err);
    else onClose();
  };

  return (
    <Dialog title={`Table ${tab.table}`} onClose={onClose}>
      <form onSubmit={save}>
        <div className="ps-tbl-open">
          <label className="is-grow">
            <span>Move to table</span>
            <input className="ps-input" value={table} maxLength={20} onChange={(e) => setTable(e.target.value)} autoFocus />
          </label>
          <label>
            <span>Guests</span>
            <input className="ps-input" inputMode="numeric" value={guests} onChange={(e) => setGuests(e.target.value.replace(/\D/g, '').slice(0, 3))} />
          </label>
        </div>
        {error && <p className="ps-error">{error}</p>}
        <div className="ps-dialog-foot">
          <button type="button" className="ps-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="ps-btn is-accent" disabled={busy}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

const VOID_REASONS = ['Guest changed their mind', 'Rung up by mistake', "Kitchen couldn't make it", 'Sent back by the guest'];

/** Removing a served item needs a reason; it stays on the table's record as removed. */
export function VoidDialog({ line, onVoid, onClose }: { line: TabLine; onVoid: (reason: string) => Promise<string | null>; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reason.trim().length < 3) {
      setError('Say why the item is being removed.');
      return;
    }
    setBusy(true);
    const err = await onVoid(reason.trim());
    setBusy(false);
    if (err) setError(err);
    else onClose();
  };

  return (
    <Dialog title={`Remove ${quantity(line.quantity)} × ${line.name}?`} onClose={onClose}>
      <form onSubmit={go}>
        <p className="ps-muted">
          Added in round {line.round}
          {line.added_by ? ` by ${line.added_by}` : ''}
          {line.added_at ? ` at ${hhmm(line.added_at)}` : ''}. It stays on the table&apos;s record as removed, with the reason.
        </p>
        <div className="ps-chips ps-tbl-reasons">
          {VOID_REASONS.map((r) => (
            <button type="button" key={r} className="ps-chip" aria-selected={reason === r} onClick={() => setReason(r)}>
              {r}
            </button>
          ))}
        </div>
        <label className="ps-field-block">
          <span>Reason</span>
          <input className="ps-input" value={reason} maxLength={255} onChange={(e) => setReason(e.target.value)} autoFocus />
        </label>
        {error && <p className="ps-error">{error}</p>}
        <div className="ps-dialog-foot">
          <button type="button" className="ps-btn" onClick={onClose}>
            Keep it
          </button>
          <button type="submit" className="ps-btn is-danger" disabled={busy}>
            {busy ? 'Removing…' : 'Remove item'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/** The strip above a table's bill: which table, guests, how long they've been here. */
export function TableBar({ tab, onEdit, onLeave }: { tab: TableTab; onEdit: () => void; onLeave: () => void }) {
  const now = useNow();
  return (
    <div className="ps-tbl-bar">
      <div>
        <strong>Table {tab.table}</strong>
        <span className="ps-muted">
          {[tab.guests ? `${tab.guests} ${tab.guests === 1 ? 'guest' : 'guests'}` : null, `open ${openFor(tab.opened_at, now)}`, tab.opened_by ? `by ${tab.opened_by}` : null].filter(Boolean).join(' · ')}
        </span>
      </div>
      <button type="button" className="ps-link" onClick={onEdit}>
        Move / guests
      </button>
      <button type="button" className="ps-link" onClick={onLeave} title="The table stays open; find it again under Tables">
        Leave table
      </button>
    </div>
  );
}

/** What the table has had so far, round by round. Removed items are struck through with the reason. */
export function ServedList({ tab, onVoid }: { tab: TableTab; onVoid: (line: TabLine) => void }) {
  const rounds = useMemo(() => {
    const map = new Map<number, TabLine[]>();
    tab.lines.forEach((l) => map.set(l.round, [...(map.get(l.round) ?? []), l]));
    return [...map.entries()];
  }, [tab.lines]);

  if (!rounds.length) return <p className="ps-muted ps-served-empty">Nothing sent to this table yet.</p>;

  return (
    <div className="ps-served" aria-label={`Already served to table ${tab.table}`}>
      {rounds.map(([round, lines]) => (
        <div key={round} className="ps-served-round">
          <div className="ps-served-head">
            <span>Round {round}</span>
            <span>
              {hhmm(lines[0].added_at)}
              {lines[0].added_by ? ` · ${lines[0].added_by}` : ''}
            </span>
          </div>
          {lines.map((l) => (
            <div key={l.id} className={`ps-served-line${l.voided ? ' is-void' : ''}`} title={l.voided ? `Removed${l.voided_by ? ` by ${l.voided_by}` : ''}: ${l.void_reason ?? ''}` : undefined}>
              <span className="ps-num">{quantity(l.quantity)} ×</span>
              <span>
                {l.name}
                {l.voided && <span className="ps-served-why">Removed · {l.void_reason}</span>}
              </span>
              <span className="ps-num">{l.voided ? '—' : money(l.price * l.quantity)}</span>
              {l.voided ? (
                <span />
              ) : (
                <button type="button" className="ps-served-x" onClick={() => onVoid(l)} aria-label={`Remove ${l.name}`} title="Remove (needs a reason)">
                  ×
                </button>
              )}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
