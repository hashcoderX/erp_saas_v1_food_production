'use client';

import { useCallback, useEffect, useState } from 'react';
import { posApi, posErrorMessage } from '@/lib/posApi';
import { formatTime, money, rupees } from './format';
import type { DrawerMovement, DrawerReport } from './types';

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const dayLabel = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}Rs ${money(Math.abs(n))}`;

const MOVE_TONE: Record<DrawerMovement['type'], string> = { opening: 'is-open', sale: 'is-sale', expense: 'is-exp', count: 'is-count', handover: 'is-hand' };

/**
 * Cash drawer: what's in the drawer now, and the day's history: opening float, each cash sale, the count
 * at closing and cash sent to the main account, with what should be in the drawer after each step.
 * The drawer is opened and the day closed from here too.
 */
export default function DrawerView({ active }: { active: boolean }) {
  const [date, setDate] = useState(todayIso);
  const [data, setData] = useState<DrawerReport | null>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  const load = useCallback(async (which: string) => {
    try {
      const res = await posApi().get('/outlet-pos/drawer', { params: { date: which } });
      setData(res.data.data);
      setError('');
    } catch (err) {
      setError(posErrorMessage(err, "Couldn't load the cash drawer."));
    }
  }, []);

  // Today's history keeps itself up to date while it's on screen.
  useEffect(() => {
    if (!active) return;
    load(date);
    if (date !== todayIso()) return;
    const timer = window.setInterval(() => !document.hidden && load(date), 30_000);
    return () => window.clearInterval(timer);
  }, [active, date, load]);

  const day = data?.day;
  const drawer = data?.drawer;
  const changed = (message: string) => {
    setDone(message);
    load(date);
  };

  return (
    <>
      <header className="pos-head">
        <div>
          <div className="pos-label">This outlet</div>
          <h1>Cash drawer</h1>
        </div>
        <div className="pos-tools">
          <input
            type="date"
            className="pos-field"
            value={date}
            max={todayIso()}
            onChange={(e) => {
              setDone('');
              setDate(e.target.value || todayIso());
            }}
            aria-label="Day"
          />
          {date !== todayIso() && (
            <button type="button" className="pos-btn" onClick={() => setDate(todayIso())}>
              Today
            </button>
          )}
          <button type="button" className="pos-btn" onClick={() => load(date)}>
            Refresh
          </button>
        </div>
      </header>

      {error && (
        <div className="pos-banner" role="alert">
          <span>{error}</span>
          <button type="button" className="pos-link" onClick={() => load(date)}>
            Try again
          </button>
        </div>
      )}
      {done && (
        <div className="pos-ok" role="status">
          {done}
        </div>
      )}

      <section className="pos-drw-now" aria-label="Cash in the drawer now">
        <div>
          <span className="pos-label">In the drawer now</span>
          <div className="pos-drw-balance">
            <small>Rs</small>
            {drawer ? rupees(drawer.balance) : '—'}
          </div>
          <span className="pos-label">
            {!drawer
              ? 'Loading'
              : drawer.today.open
                ? `Open today · float Rs ${money(drawer.today.opening_balance)}`
                : drawer.today.status === 'closed'
                  ? 'Closed for today'
                  : 'Not opened today'}
            {drawer?.updated_at ? ` · last change ${formatTime(drawer.updated_at)}` : ''}
          </span>
        </div>
        {drawer && <DrawerAction report={data} onChanged={changed} />}
      </section>

      {day && (
        <section className="pos-kpis" aria-label={`Summary for ${dayLabel(day.date)}`}>
          <div className="pos-kpi">
            <span className="pos-label">Opening float</span>
            <span className="pos-kpi-value">
              <small>Rs</small>
              {rupees(day.opening)}
            </span>
            <span className="pos-label">{day.opened_at ? `${formatTime(day.opened_at)}${day.opened_by ? ` · ${day.opened_by}` : ''}` : 'Not opened'}</span>
          </div>
          <div className="pos-kpi">
            <span className="pos-label">Cash sales</span>
            <span className="pos-kpi-value">
              <small>Rs</small>
              {rupees(day.cash_sales)}
            </span>
            <span className="pos-label">
              {day.cash_bills} of {day.bills} {day.bills === 1 ? 'bill' : 'bills'} · card Rs {money(day.card_sales)}
              {day.credit_sales > 0 ? ` · credit Rs ${money(day.credit_sales)}` : ''}
            </span>
          </div>
          <div className="pos-kpi">
            <span className="pos-label">Should be in the drawer</span>
            <span className="pos-kpi-value">
              <small>Rs</small>
              {rupees(day.expected)}
            </span>
            <span className="pos-label">{day.cash_expenses ? `Float + cash sales − Rs ${money(day.cash_expenses)} paid out` : 'Float + cash sales'}</span>
          </div>
          <div className="pos-kpi">
            <span className="pos-label">Counted at closing</span>
            <span className="pos-kpi-value">
              {day.counted === null ? (
                '—'
              ) : (
                <>
                  <small>Rs</small>
                  {rupees(day.counted)}
                </>
              )}
            </span>
            <span className={`pos-label ${day.difference === null ? '' : Math.abs(day.difference) < 0.005 ? 'pos-up' : day.difference < 0 ? 'pos-down' : 'pos-accent'}`}>
              {day.difference === null
                ? day.status === 'open'
                  ? 'Count it when you close the day'
                  : 'Not counted'
                : Math.abs(day.difference) < 0.005
                  ? 'Matches'
                  : `${day.difference < 0 ? 'Short' : 'Over'} by Rs ${money(Math.abs(day.difference))}`}
            </span>
          </div>
        </section>
      )}

      <section aria-label="Transaction history">
        <div className="pos-section-head">
          <h2>History · {day ? dayLabel(day.date) : '…'}</h2>
          <span className="pos-label">{data ? `${data.movements.length} ${data.movements.length === 1 ? 'entry' : 'entries'}` : 'Loading'}</span>
        </div>
        {!data ? (
          <div className="pos-skel" style={{ height: 200 }} />
        ) : data.movements.length === 0 ? (
          <p className="pos-empty">{day?.status === 'not_opened' ? 'The drawer was not opened on this day.' : 'Nothing went in or out of the drawer on this day.'}</p>
        ) : (
          <div className="pos-table" role="table" aria-label="Drawer history">
            <div className="pos-tr pos-tr-drw is-head" role="row">
              <span className="pos-label">Time</span>
              <span className="pos-label">What</span>
              <span className="pos-label pos-hide-sm">By</span>
              <span className="pos-label pos-r">In</span>
              <span className="pos-label pos-r">Out</span>
              <span className="pos-label pos-r pos-hide-sm">Balance</span>
            </div>
            {data.movements.map((m, i) => (
              <div className={`pos-tr pos-tr-drw ${MOVE_TONE[m.type]}`} role="row" key={`${m.type}-${m.at}-${i}`}>
                <span className="pos-mono-cell">{formatTime(m.at)}</span>
                <span className="pos-drw-what">
                  <strong>
                    {m.label}
                    {m.reference ? <span className="pos-mono-cell"> · {m.reference}</span> : null}
                  </strong>
                  {m.note && <span className="pos-label">{m.note}</span>}
                </span>
                <span className="pos-hide-sm">{m.by ?? '—'}</span>
                <span className="pos-r pos-num pos-up">{m.in > 0 ? `+${money(m.in)}` : ''}</span>
                <span className="pos-r pos-num pos-down">{m.out > 0 ? `−${money(m.out)}` : ''}</span>
                <span className="pos-r pos-num pos-hide-sm">
                  <strong>{m.balance === null ? '—' : money(m.balance)}</strong>
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {!!data?.days.length && (
        <section aria-label="Day by day">
          <div className="pos-section-head">
            <h2>Day by day</h2>
            <span className="pos-label">Last {data.days.length} days the drawer was used</span>
          </div>
          <div className="pos-table" role="table">
            <div className="pos-tr pos-tr-days is-head" role="row">
              <span className="pos-label">Day</span>
              <span className="pos-label pos-r pos-hide-sm">Float</span>
              <span className="pos-label pos-r pos-hide-sm">Cash sales</span>
              <span className="pos-label pos-r">Should be</span>
              <span className="pos-label pos-r pos-hide-sm">Counted</span>
              <span className="pos-label pos-r">Over / short</span>
            </div>
            {data.days.map((d) => (
              <button type="button" className={`pos-tr pos-tr-days pos-tr-btn${d.date === date ? ' is-sel' : ''}`} role="row" key={d.date} onClick={() => setDate(d.date)}>
                <span>
                  {dayLabel(d.date)}
                  {d.status === 'open' && <span className="pos-label"> · open</span>}
                </span>
                <span className="pos-r pos-num pos-hide-sm">{money(d.opening)}</span>
                <span className="pos-r pos-num pos-hide-sm">{money(d.cash_sales)}</span>
                <span className="pos-r pos-num">{money(d.expected)}</span>
                <span className="pos-r pos-num pos-hide-sm">{d.counted === null ? '—' : money(d.counted)}</span>
                <span className={`pos-r pos-num ${d.difference === null ? '' : Math.abs(d.difference) < 0.005 ? 'pos-up' : d.difference < 0 ? 'pos-down' : 'pos-accent'}`}>
                  {d.difference === null ? '—' : Math.abs(d.difference) < 0.005 ? 'Matches' : signed(d.difference)}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

/** Open the drawer for today (count the float), or close the day (count the cash). */
function DrawerAction({ report, onChanged }: { report: DrawerReport | null; onChanged: (message: string) => void }) {
  const [mode, setMode] = useState<null | 'open' | 'close'>(null);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [handOver, setHandOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!report) return null;

  const { drawer, day } = report;
  const isOpen = drawer.today.open;
  const closedToday = drawer.today.status === 'closed';
  // The expected figure for today's close, whichever day is on screen.
  const expected = day.is_today ? day.expected : null;
  const counted = Number(amount);
  const diff = amount !== '' && expected !== null ? Math.round((counted - expected) * 100) / 100 : null;

  const start = (m: 'open' | 'close') => {
    setMode(m);
    setAmount('');
    setNote('');
    setHandOver(false);
    setError('');
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (amount === '' || !Number.isFinite(counted) || counted < 0) {
      setError(mode === 'open' ? 'Count the float and enter it.' : 'Count the cash in the drawer and enter it.');
      return;
    }
    if (mode === 'close' && diff !== null && Math.abs(diff) >= 0.005 && !note.trim()) {
      setError(`The drawer is ${diff < 0 ? 'short' : 'over'} by Rs ${money(Math.abs(diff))}. Add a note saying why.`);
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (mode === 'open') {
        await posApi().post('/outlet-pos/cash-drawer-open', { opening_balance: counted, opening_note: note.trim() || undefined });
        onChanged(`Drawer opened with a float of Rs ${money(counted)}.`);
      } else {
        await posApi().post('/outlet-pos/cash-drawer-close', {
          closing_balance: counted,
          closing_note: note.trim() || undefined,
          transfer_to_main_account: handOver && counted > 0,
        });
        onChanged(handOver && counted > 0 ? `Day closed. Rs ${money(counted)} is waiting to be accepted into the main account.` : 'Day closed.');
      }
      setMode(null);
    } catch (err) {
      setError(posErrorMessage(err, mode === 'open' ? "The drawer wasn't opened. Try again." : "The day wasn't closed. Try again."));
    } finally {
      setBusy(false);
    }
  };

  if (!mode) {
    return (
      <div className="pos-drw-actions">
        {isOpen ? (
          <button type="button" className="pos-btn" onClick={() => start('close')}>
            Close the day…
          </button>
        ) : (
          <button type="button" className="pos-btn pos-btn-accent" onClick={() => start('open')}>
            {closedToday ? 'Open again' : 'Open the drawer'}
          </button>
        )}
      </div>
    );
  }

  return (
    <form className="pos-drw-form" onSubmit={submit}>
      <strong>{mode === 'open' ? 'Open the drawer' : 'Close the day'}</strong>
      <p className="pos-label">
        {mode === 'open'
          ? 'Count the cash you are starting with (the float).'
          : `Count the cash in the drawer.${expected !== null ? ` It should be Rs ${money(expected)}.` : ''}`}
      </p>
      <label className="pos-drw-field">
        <span className="pos-label">{mode === 'open' ? 'Float' : 'Counted'} (Rs)</span>
        <input className="pos-field" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))} autoFocus />
      </label>
      {mode === 'close' && diff !== null && (
        <span className={Math.abs(diff) < 0.005 ? 'pos-up' : diff < 0 ? 'pos-down' : 'pos-accent'}>
          {Math.abs(diff) < 0.005 ? 'Matches what should be there.' : `${diff < 0 ? 'Short' : 'Over'} by Rs ${money(Math.abs(diff))}`}
        </span>
      )}
      <label className="pos-drw-field">
        <span className="pos-label">Note{mode === 'close' && diff !== null && Math.abs(diff) >= 0.005 ? ' (needed)' : ' (optional)'}</span>
        <input className="pos-field" value={note} maxLength={255} onChange={(e) => setNote(e.target.value)} />
      </label>
      {mode === 'close' && (
        <label className="pos-drw-check">
          <input type="checkbox" checked={handOver} onChange={(e) => setHandOver(e.target.checked)} />
          <span>Send this cash to the main account (the office accepts it in the ERP)</span>
        </label>
      )}
      {error && (
        <div className="pos-error" role="alert">
          {error}
        </div>
      )}
      <div className="pos-drw-actions">
        <button type="button" className="pos-btn" onClick={() => setMode(null)} disabled={busy}>
          Cancel
        </button>
        <button type="submit" className="pos-btn pos-btn-accent" disabled={busy}>
          {busy ? 'Saving…' : mode === 'open' ? 'Open drawer' : 'Close the day'}
        </button>
      </div>
    </form>
  );
}
