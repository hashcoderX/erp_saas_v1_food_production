'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { posApi, posErrorMessage } from '@/lib/posApi';
import { formatDayTime, money, rupees } from './format';

type PaidFrom = 'drawer' | 'bank' | 'head_office';
type Expense = {
  id: number;
  reference: string;
  category: string;
  category_label: string;
  payee: string | null;
  description: string | null;
  amount: number;
  expense_date: string;
  period: string | null;
  paid_from: PaidFrom;
  paid_from_label: string;
  payment_reference: string | null;
  status: 'recorded' | 'void';
  recorded_by: string | null;
  recorded_at: string;
  voided_by: string | null;
  voided_at: string | null;
  void_reason: string | null;
  can_void: boolean;
};
type Category = { key: string; label: string; monthly: boolean };
type ExpenseList = {
  data: Expense[];
  meta: { page: number; per_page: number; total: number; pages: number };
  summary: {
    from: string;
    to: string;
    total: number;
    count: number;
    by_category: { category: string; label: string; count: number; amount: number }[];
    by_paid_from: Record<PaidFrom, number>;
    voided: number;
  };
  today: { drawer_open: boolean; cash_in_drawer: number | null; paid_from_drawer: number };
  rent: { month: string; recorded: boolean; amount: number; last: { amount: number; period: string; payee: string | null } | null };
  options: { categories: Category[]; paid_from: { key: PaidFrom; label: string }[] };
  outlet: { business_model: string | null };
};

type Range = 'month' | 'last_month' | 'quarter' | 'year' | 'custom';
const RANGES: { key: Range; label: string }[] = [
  { key: 'month', label: 'This month' },
  { key: 'last_month', label: 'Last month' },
  { key: 'quarter', label: 'Last 3 months' },
  { key: 'year', label: 'This year' },
  { key: 'custom', label: 'Pick dates' },
];
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function rangeDays(range: Range): { from: string; to: string } {
  const now = new Date();
  const today = iso(now);
  if (range === 'last_month') return { from: iso(new Date(now.getFullYear(), now.getMonth() - 1, 1)), to: iso(new Date(now.getFullYear(), now.getMonth(), 0)) };
  if (range === 'quarter') return { from: iso(new Date(now.getFullYear(), now.getMonth() - 2, 1)), to: today };
  if (range === 'year') return { from: iso(new Date(now.getFullYear(), 0, 1)), to: today };
  return { from: iso(new Date(now.getFullYear(), now.getMonth(), 1)), to: today };
}
const monthName = (ym: string | null | undefined) => {
  if (!ym) return '';
  const d = new Date(`${ym}-01T00:00:00`);
  return Number.isNaN(d.getTime()) ? ym : d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
};
const dayShort = (d: string) => {
  const x = new Date(`${d}T00:00:00`);
  return Number.isNaN(x.getTime()) ? d : x.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};
const PAID_SHORT: Record<PaidFrom, string> = { drawer: 'Drawer cash', bank: 'Bank', head_office: 'Head office' };

type Filters = { range: Range; from: string; to: string; q: string; category: string; paidFrom: PaidFrom | ''; status: 'recorded' | 'void' };
const START: Filters = { range: 'month', ...rangeDays('month'), q: '', category: '', paidFrom: '', status: 'recorded' };

export type ExpenseDraft = Partial<{ category: string; amount: string; period: string; payee: string; paid_from: PaidFrom }>;

/**
 * Expenses: the outlet's running costs (rent, electricity, water, repairs…). Each one says what it was for,
 * who was paid and how: cash out of the drawer (today only, lowers the cash expected at closing), by bank,
 * or by head office. Rent is asked for every month, and this month's rent is flagged until it is recorded.
 */
export default function ExpensesView({ active }: { active: boolean }) {
  const [filters, setFilters] = useState<Filters>(START);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ExpenseList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [form, setForm] = useState<ExpenseDraft | null>(null);
  const [open, setOpen] = useState<Expense | null>(null);

  // Search waits for a pause in typing.
  useEffect(() => {
    const t = window.setTimeout(() => {
      setFilters((f) => (f.q === search.trim() ? f : { ...f, q: search.trim() }));
      setPage(1);
    }, 300);
    return () => window.clearTimeout(t);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await posApi().get('/outlet-pos/expenses', {
        params: {
          from: filters.from,
          to: filters.to,
          q: filters.q || undefined,
          category: filters.category || undefined,
          paid_from: filters.paidFrom || undefined,
          status: filters.status,
          page,
        },
      });
      setData(res.data);
      setError('');
    } catch (err) {
      setError(posErrorMessage(err, "Couldn't load the expenses."));
    } finally {
      setLoading(false);
    }
  }, [filters, page]);

  useEffect(() => {
    if (active) load();
  }, [active, load]);

  const set = (patch: Partial<Filters>) => {
    setFilters((f) => ({ ...f, ...patch }));
    setPage(1);
  };
  const filtered = !!(filters.q || filters.category || filters.paidFrom || filters.status === 'void');
  const s = data?.summary;
  const biggest = Math.max(...(s?.by_category ?? []).map((c) => c.amount), 1);
  const franchise = data?.outlet.business_model === 'franchise';

  const recordRent = () =>
    setForm({
      category: 'rent',
      period: data?.rent.month,
      amount: data?.rent.last ? String(data.rent.last.amount) : '',
      payee: data?.rent.last?.payee ?? '',
      paid_from: 'bank',
    });

  return (
    <>
      <header className="pos-head">
        <div>
          <div className="pos-label">Outlet running costs</div>
          <h1>Expenses</h1>
        </div>
        <div className="pos-tools">
          <button type="button" className="pos-btn" onClick={() => load()}>
            Refresh
          </button>
          <button
            type="button"
            className="pos-btn pos-btn-accent"
            onClick={() => {
              setDone('');
              setForm({});
            }}
          >
            + Add expense
          </button>
        </div>
      </header>

      {error && (
        <div className="pos-banner" role="alert">
          <span>{error}</span>
          <button type="button" className="pos-link" onClick={() => load()}>
            Try again
          </button>
        </div>
      )}
      {done && (
        <div className="pos-ok" role="status">
          {done}
        </div>
      )}

      {data && !data.rent.recorded && (
        <div className="pos-incoming">
          <span>
            <strong>Rent for {monthName(data.rent.month)} isn&apos;t recorded yet.</strong>{' '}
            {data.rent.last ? `Last recorded: Rs ${money(data.rent.last.amount)} for ${monthName(data.rent.last.period)}${data.rent.last.payee ? ` to ${data.rent.last.payee}` : ''}.` : ''}
          </span>
          <button type="button" className="pos-btn pos-btn-accent" onClick={recordRent}>
            Record rent →
          </button>
        </div>
      )}

      <section className="pos-kpis" aria-label="Totals">
        <div className="pos-kpi">
          <span className="pos-label">Spent{filtered ? ' (filtered)' : ''}</span>
          <span className="pos-kpi-value">
            <small>Rs</small>
            {s ? rupees(s.total) : '—'}
          </span>
          <span className="pos-label">{s ? `${s.count} ${s.count === 1 ? 'expense' : 'expenses'} · ${dayShort(s.from)} – ${dayShort(s.to)}` : 'Loading'}</span>
        </div>
        <div className="pos-kpi">
          <span className="pos-label">Rent · {data ? monthName(data.rent.month) : ''}</span>
          <span className={`pos-kpi-value${data && !data.rent.recorded ? ' pos-accent' : ''}`}>
            {data ? (
              data.rent.recorded ? (
                <>
                  <small>Rs</small>
                  {rupees(data.rent.amount)}
                </>
              ) : (
                'Not yet'
              )
            ) : (
              '—'
            )}
          </span>
          <span className="pos-label">{data?.rent.recorded ? 'Recorded' : 'Not recorded'}</span>
        </div>
        <div className="pos-kpi">
          <span className="pos-label">Cash paid from the drawer today</span>
          <span className="pos-kpi-value">
            <small>Rs</small>
            {data ? rupees(data.today.paid_from_drawer) : '—'}
          </span>
          <span className="pos-label">
            {data ? (data.today.drawer_open ? `Rs ${money(data.today.cash_in_drawer ?? 0)} should be in the drawer` : 'Drawer not open') : ''}
          </span>
        </div>
        <div className="pos-kpi">
          <span className="pos-label">Paid by bank · head office</span>
          <span className="pos-kpi-value">
            <small>Rs</small>
            {s ? rupees(s.by_paid_from.bank + s.by_paid_from.head_office) : '—'}
          </span>
          <span className="pos-label">{s ? `Bank Rs ${money(s.by_paid_from.bank)} · head office Rs ${money(s.by_paid_from.head_office)}` : ''}</span>
        </div>
      </section>

      {s && s.by_category.length > 0 && (
        <section aria-label="By category">
          <div className="pos-section-head">
            <h2>Where it went</h2>
            <span className="pos-label">Click one to filter</span>
          </div>
          <div className="pos-exp-cats">
            {s.by_category.map((c) => (
              <button
                type="button"
                key={c.category}
                className={`pos-exp-cat${filters.category === c.category ? ' is-on' : ''}`}
                onClick={() => set({ category: filters.category === c.category ? '' : c.category })}
              >
                <span className="pos-exp-cat-name">{c.label}</span>
                <span className="pos-exp-bar" aria-hidden="true">
                  <span style={{ width: `${Math.max((c.amount / biggest) * 100, 2)}%` }} />
                </span>
                <span className="pos-num">Rs {money(c.amount)}</span>
                <span className="pos-label">
                  {c.count} · {s.total ? Math.round((c.amount / s.total) * 100) : 0}%
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="pos-bill-filters" aria-label="Filters">
        <div className="pos-bill-row">
          <div className="pos-stock-chips" role="tablist" aria-label="Days">
            {RANGES.map((r) => (
              <button
                type="button"
                key={r.key}
                role="tab"
                aria-selected={filters.range === r.key}
                className="pos-stock-chip"
                onClick={() => (r.key === 'custom' ? set({ range: r.key }) : set({ range: r.key, ...rangeDays(r.key) }))}
              >
                {r.label}
              </button>
            ))}
          </div>
          {filters.range === 'custom' && (
            <div className="pos-tools">
              <input type="date" className="pos-field" value={filters.from} max={filters.to} onChange={(e) => e.target.value && set({ from: e.target.value })} aria-label="From" />
              <span className="pos-label">to</span>
              <input type="date" className="pos-field" value={filters.to} min={filters.from} max={iso(new Date())} onChange={(e) => e.target.value && set({ to: e.target.value })} aria-label="To" />
            </div>
          )}
        </div>
        <div className="pos-bill-row">
          <div className="pos-search">
            <input className="pos-field" type="search" placeholder="Reference, paid to, bill no or note" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search expenses" />
          </div>
          <select className="pos-field pos-select" value={filters.category} onChange={(e) => set({ category: e.target.value })} aria-label="Category">
            <option value="">All categories</option>
            {(data?.options.categories ?? []).map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
          <div className="pos-stock-chips" role="tablist" aria-label="Paid from">
            {([['', 'Any payment'], ['drawer', 'Drawer cash'], ['bank', 'Bank'], ['head_office', 'Head office']] as [PaidFrom | '', string][]).map(([k, label]) => (
              <button type="button" key={k || 'all'} role="tab" aria-selected={filters.paidFrom === k} className="pos-stock-chip" onClick={() => set({ paidFrom: k })}>
                {label}
              </button>
            ))}
          </div>
          <label className="pos-exp-void-toggle">
            <input type="checkbox" checked={filters.status === 'void'} onChange={(e) => set({ status: e.target.checked ? 'void' : 'recorded' })} />
            <span>Voided only{s?.voided ? ` (${s.voided})` : ''}</span>
          </label>
          {filtered && (
            <button
              type="button"
              className="pos-link"
              onClick={() => {
                setSearch('');
                set({ q: '', category: '', paidFrom: '', status: 'recorded' });
              }}
            >
              Clear filters
            </button>
          )}
        </div>
      </section>

      <section aria-label="Expenses">
        <div className="pos-section-head">
          <h2>{filters.status === 'void' ? 'Voided expenses' : 'Expenses'}</h2>
          <span className="pos-label">{data ? (data.meta.total ? `${data.meta.total} found` : 'None') : 'Loading'}</span>
        </div>
        {!data ? (
          <div className="pos-skel" style={{ height: 220 }} />
        ) : data.data.length === 0 ? (
          <p className="pos-empty">{filtered ? 'No expenses match these filters.' : 'No expenses recorded on these days. Use “Add expense” for rent, bills and other costs.'}</p>
        ) : (
          <div className={`pos-table${loading ? ' is-loading' : ''}`} role="table" aria-label="Expenses">
            <div className="pos-tr pos-tr-exp is-head" role="row">
              <span className="pos-label">Date</span>
              <span className="pos-label">What for</span>
              <span className="pos-label pos-hide-sm">Paid to</span>
              <span className="pos-label pos-hide-sm">Paid from</span>
              <span className="pos-label pos-hide-sm">Reference</span>
              <span className="pos-label pos-r">Amount</span>
            </div>
            {data.data.map((x) => (
              <div
                className={`pos-tr pos-tr-exp pos-tr-click${x.status === 'void' ? ' is-void' : ''}`}
                role="row"
                key={x.id}
                tabIndex={0}
                title="Show the details"
                onClick={() => setOpen(x)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setOpen(x);
                  }
                }}
              >
                <span className="pos-mono-cell">{dayShort(x.expense_date)}</span>
                <span>
                  <strong>{x.category_label}</strong>
                  {x.period && <span className="pos-label"> · {monthName(x.period)}</span>}
                  {x.description && (
                    <span className="pos-label" style={{ display: 'block' }}>
                      {x.description}
                    </span>
                  )}
                </span>
                <span className="pos-hide-sm">{x.payee ?? '—'}</span>
                <span className="pos-hide-sm">
                  <span className={`pos-pay-tag is-exp-${x.paid_from}`}>{PAID_SHORT[x.paid_from]}</span>
                </span>
                <span className="pos-mono-cell pos-hide-sm">{x.payment_reference || x.reference}</span>
                <span className="pos-r pos-num">
                  <strong className={x.status === 'void' ? 'pos-exp-struck' : ''}>{money(x.amount)}</strong>
                  {x.status === 'void' && (
                    <span className="pos-label pos-down" style={{ display: 'block' }}>
                      Void
                    </span>
                  )}
                </span>
              </div>
            ))}
          </div>
        )}
        {data && data.meta.pages > 1 && (
          <div className="pos-pager">
            <button type="button" className="pos-btn" disabled={page <= 1 || loading} onClick={() => setPage((p) => p - 1)}>
              ← Newer
            </button>
            <span className="pos-label">
              Page {data.meta.page} of {data.meta.pages}
            </span>
            <button type="button" className="pos-btn" disabled={page >= data.meta.pages || loading} onClick={() => setPage((p) => p + 1)}>
              Older →
            </button>
          </div>
        )}
        {franchise && <p className="pos-label" style={{ marginTop: 12 }}>Franchise outlet: these costs are kept for your own records and are not added to the company&apos;s books.</p>}
      </section>

      {form && data && (
        <ExpenseForm
          draft={form}
          options={data.options}
          today={data.today}
          onClose={() => setForm(null)}
          onSaved={(message) => {
            setForm(null);
            setDone(message);
            load();
          }}
        />
      )}
      {open && (
        <ExpenseDetail
          expense={open}
          onClose={() => setOpen(null)}
          onVoided={(message) => {
            setOpen(null);
            setDone(message);
            load();
          }}
        />
      )}
    </>
  );
}

/** Add an expense: what for, how much, which day (and month for bills), and how it was paid. */
function ExpenseForm({
  draft,
  options,
  today,
  onClose,
  onSaved,
}: {
  draft: ExpenseDraft;
  options: ExpenseList['options'];
  today: ExpenseList['today'];
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const todayIso = iso(new Date());
  const thisMonth = todayIso.slice(0, 7);
  const [category, setCategory] = useState(draft.category ?? '');
  const [amount, setAmount] = useState(draft.amount ?? '');
  const [date, setDate] = useState(todayIso);
  const [period, setPeriod] = useState(draft.period ?? thisMonth);
  const [paidFrom, setPaidFrom] = useState<PaidFrom>(draft.paid_from ?? (today.drawer_open ? 'drawer' : 'bank'));
  const [payee, setPayee] = useState(draft.payee ?? '');
  const [billNo, setBillNo] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [duplicate, setDuplicate] = useState('');
  // One id per form, so pressing Save twice (or a retry after a dropped connection) saves it once.
  const [clientRef] = useState(() => `exp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`);
  const amountRef = useRef<HTMLInputElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    (draft.category ? amountRef.current : closeRef.current)?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy, draft.category]);

  const cat = options.categories.find((c) => c.key === category);
  const value = Number(amount);
  const drawerCash = today.cash_in_drawer ?? 0;
  const drawerProblem =
    paidFrom !== 'drawer'
      ? ''
      : !today.drawer_open
        ? 'The drawer is not open.'
        : date !== todayIso
          ? "Cash from the drawer can only be today's."
          : value > drawerCash + 0.004
            ? `Only Rs ${money(drawerCash)} should be in the drawer.`
            : '';
  const ready = !!category && value > 0 && !drawerProblem && (!cat?.monthly || category !== 'rent' || !!period) && (category !== 'other' || !!description.trim());

  const save = async (allowSecond = false) => {
    setBusy(true);
    setError('');
    try {
      const res = await posApi().post('/outlet-pos/expenses', {
        category,
        amount: value,
        expense_date: date,
        period: cat?.monthly ? period : undefined,
        paid_from: paidFrom,
        payee: payee.trim() || undefined,
        payment_reference: billNo.trim() || undefined,
        description: description.trim() || undefined,
        client_ref: allowSecond ? `${clientRef}-2` : clientRef,
        allow_second: allowSecond || undefined,
      });
      onSaved(res.data?.message ?? 'Saved.');
    } catch (err) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      const message = posErrorMessage(err, "The expense wasn't saved. Try again.");
      if (status === 409) setDuplicate(message);
      else setError(message);
      setBusy(false);
    }
  };

  return (
    <div className="pos-modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="pos-modal pos-exp-modal" role="dialog" aria-modal="true" aria-label="Add expense">
        <header className="pos-modal-head">
          <div>
            <span className="pos-label">Outlet expense</span>
            <h2>{cat ? cat.label : 'What was it for?'}</h2>
          </div>
          <button ref={closeRef} type="button" className="pos-modal-x" onClick={onClose} aria-label="Close" disabled={busy}>
            ×
          </button>
        </header>

        <div className="pos-exp-tiles" role="radiogroup" aria-label="Category">
          {options.categories.map((c) => (
            <button
              type="button"
              key={c.key}
              role="radio"
              aria-checked={category === c.key}
              className="pos-exp-tile"
              onClick={() => {
                setCategory(c.key);
                setDuplicate('');
                window.setTimeout(() => amountRef.current?.focus(), 0);
              }}
            >
              {c.label}
            </button>
          ))}
        </div>

        <div className="pos-exp-grid">
          <label className="pos-rcv-field">
            <span className="pos-label">Amount (Rs)</span>
            <input
              ref={amountRef}
              className="pos-field pos-exp-amount"
              inputMode="decimal"
              placeholder="0.00"
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value.replace(/[^0-9.]/g, ''));
                setDuplicate('');
              }}
            />
          </label>
          <label className="pos-rcv-field">
            <span className="pos-label">Paid on</span>
            <input type="date" className="pos-field" value={date} max={todayIso} onChange={(e) => e.target.value && setDate(e.target.value)} />
          </label>
          {cat?.monthly && (
            <label className="pos-rcv-field">
              <span className="pos-label">For the month of{category === 'rent' ? ' (needed)' : ''}</span>
              <input
                type="month"
                className="pos-field"
                value={period}
                onChange={(e) => {
                  setPeriod(e.target.value);
                  setDuplicate('');
                }}
              />
            </label>
          )}
          <label className="pos-rcv-field">
            <span className="pos-label">Paid to</span>
            <input className="pos-field" value={payee} maxLength={120} onChange={(e) => setPayee(e.target.value)} placeholder={category === 'rent' ? 'Landlord' : category === 'electricity' ? 'CEB / LECO' : 'Shop or person'} />
          </label>
          <label className="pos-rcv-field">
            <span className="pos-label">Bill, receipt or cheque no</span>
            <input className="pos-field" value={billNo} maxLength={60} onChange={(e) => setBillNo(e.target.value)} />
          </label>
          <label className="pos-rcv-field pos-exp-wide">
            <span className="pos-label">{category === 'other' ? 'What was it for? (needed)' : 'Note (optional)'}</span>
            <input className="pos-field" value={description} maxLength={255} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. fixed the chiller door" />
          </label>
        </div>

        <div className="pos-exp-paid" role="radiogroup" aria-label="Paid from">
          {options.paid_from.map((p) => (
            <button type="button" key={p.key} role="radio" aria-checked={paidFrom === p.key} className="pos-exp-pay" onClick={() => setPaidFrom(p.key)}>
              <strong>{p.label}</strong>
              <span className="pos-label">
                {p.key === 'drawer'
                  ? today.drawer_open
                    ? `Rs ${money(drawerCash)} in the drawer now`
                    : 'Drawer not open'
                  : p.key === 'bank'
                    ? 'Transfer, deposit or cheque'
                    : 'Head office paid it'}
              </span>
            </button>
          ))}
        </div>
        {drawerProblem && value > 0 && <div className="pos-error">{drawerProblem}</div>}
        {paidFrom === 'drawer' && !drawerProblem && value > 0 && (
          <p className="pos-label">Take Rs {money(value)} out of the drawer. It comes off the cash expected at closing.</p>
        )}

        {error && (
          <div className="pos-error" role="alert">
            {error}
          </div>
        )}
        {duplicate && (
          <div className="pos-banner" role="alert">
            <span>{duplicate}</span>
            <button type="button" className="pos-btn" onClick={() => save(true)} disabled={busy}>
              Save as a second payment
            </button>
          </div>
        )}

        <footer className="pos-modal-foot">
          <button type="button" className="pos-btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="pos-btn pos-btn-accent" onClick={() => save()} disabled={busy || !ready || !!duplicate}>
            {busy ? 'Saving…' : value > 0 ? `Save · Rs ${money(value)}` : 'Save'}
          </button>
        </footer>
      </div>
    </div>
  );
}

/** One expense, with a way to void it on the day it was recorded. */
function ExpenseDetail({ expense: x, onClose, onVoided }: { expense: Expense; onClose: () => void; onVoided: (message: string) => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const [voiding, setVoiding] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const doVoid = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await posApi().post(`/outlet-pos/expenses/${x.id}/void`, { reason: reason.trim() });
      onVoided(res.data?.message ?? 'Voided.');
    } catch (err) {
      setError(posErrorMessage(err, "It wasn't voided. Try again."));
      setBusy(false);
    }
  };

  return (
    <div className="pos-modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="pos-modal" role="dialog" aria-modal="true" aria-label={`Expense ${x.reference}`}>
        <header className="pos-modal-head">
          <div>
            <span className="pos-label">
              {x.category_label}
              {x.period ? ` · ${monthName(x.period)}` : ''}
            </span>
            <h2 className="pos-mono-cell">{x.reference}</h2>
          </div>
          <span className={`pos-modal-status ${x.status === 'void' ? 'is-back' : 'is-ok'}`}>{x.status === 'void' ? 'Void' : 'Recorded'}</span>
          <button ref={closeRef} type="button" className="pos-modal-x" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>

        <div className="pos-rcv-meta">
          <div>
            <span className="pos-label">Amount</span>
            <strong className={x.status === 'void' ? 'pos-exp-struck' : ''}>Rs {money(x.amount)}</strong>
          </div>
          <div>
            <span className="pos-label">Paid on</span>
            <strong>{dayShort(x.expense_date)}</strong>
          </div>
          <div>
            <span className="pos-label">Paid from</span>
            <strong>{x.paid_from_label}</strong>
          </div>
          <div>
            <span className="pos-label">Paid to</span>
            <strong>{x.payee ?? '—'}</strong>
          </div>
        </div>

        <div className="pos-modal-notes">
          {x.payment_reference && (
            <p>
              <span className="pos-label">Bill / receipt / cheque</span> {x.payment_reference}
            </p>
          )}
          {x.description && (
            <p>
              <span className="pos-label">Note</span> “{x.description}”
            </p>
          )}
          <p>
            <span className="pos-label">Recorded</span> {formatDayTime(x.recorded_at)}
            {x.recorded_by ? ` by ${x.recorded_by}` : ''}
          </p>
          {x.status === 'void' && (
            <p className="pos-down">
              <span className="pos-label">Voided</span> {formatDayTime(x.voided_at)}
              {x.voided_by ? ` by ${x.voided_by}` : ''} — “{x.void_reason}”
            </p>
          )}
        </div>

        {voiding && (
          <label className="pos-rcv-field">
            <span className="pos-label">Why is it being voided?</span>
            <input className="pos-field" value={reason} maxLength={255} onChange={(e) => setReason(e.target.value)} placeholder="e.g. entered twice, wrong amount" autoFocus />
          </label>
        )}
        {error && (
          <div className="pos-error" role="alert">
            {error}
          </div>
        )}

        <footer className="pos-modal-foot">
          {x.can_void &&
            (voiding ? (
              <button type="button" className="pos-btn pos-btn-danger" onClick={doVoid} disabled={busy || !reason.trim()}>
                {busy ? 'Voiding…' : x.paid_from === 'drawer' ? 'Void · cash back in drawer' : 'Void it'}
              </button>
            ) : (
              <button type="button" className="pos-link pos-down" onClick={() => setVoiding(true)}>
                Void this expense…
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
