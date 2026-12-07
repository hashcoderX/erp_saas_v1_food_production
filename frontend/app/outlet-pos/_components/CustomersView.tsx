'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { posApi, posErrorMessage } from '@/lib/posApi';
import { formatDayTime, money, quantity, rupees } from './format';

type Show = '' | 'owes' | 'birthday' | 'lapsed' | 'new' | 'never';
type Sort = 'last_visit' | 'spent' | 'points' | 'owes' | 'name' | 'newest';

type Customer = {
  id: number;
  code: string;
  name: string;
  phone: string | null;
  email: string | null;
  birthday: string | null;
  birthday_this_month: boolean;
  notes: string | null;
  status: 'active' | 'inactive';
  joined_at: string | null;
  points: number;
  visits: number;
  spent: number;
  average: number;
  owes: number;
  last_visit: string | null;
};
type CustomerBill = { id: number; number: string; sold_at: string; amount: number; owes: number; points: number };
type Summary = { customers: number; active: number; points: number; owes: number; owing_customers: number; birthdays: number; new: number; lapsed: number; never: number };
type CustomerList = { data: Customer[]; meta: { page: number; per_page: number; total: number; last_page: number }; summary: Summary };

const SHOWS: { key: Show; label: string; count?: keyof Summary }[] = [
  { key: '', label: 'All', count: 'customers' },
  { key: 'owes', label: 'Owe money', count: 'owing_customers' },
  { key: 'birthday', label: 'Birthday this month', count: 'birthdays' },
  { key: 'lapsed', label: 'Not seen 30+ days', count: 'lapsed' },
  { key: 'new', label: 'Joined last 30 days', count: 'new' },
  { key: 'never', label: 'Never bought', count: 'never' },
];
const SORTS: { key: Sort; label: string }[] = [
  { key: 'last_visit', label: 'Last visit' },
  { key: 'spent', label: 'Spent the most' },
  { key: 'points', label: 'Most points' },
  { key: 'owes', label: 'Owes the most' },
  { key: 'name', label: 'Name' },
  { key: 'newest', label: 'Newest' },
];

function sinceLabel(iso: string | null): string {
  if (!iso) return 'Never';
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 30) return `${days} days ago`;
  const months = Math.floor(days / 30);
  return months < 12 ? `${months} ${months === 1 ? 'month' : 'months'} ago` : `${Math.floor(months / 12)}+ ${months < 24 ? 'year' : 'years'} ago`;
}
const birthdayLabel = (iso: string | null) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }) : '—');

/** Customers: the outlet's loyalty customers with filters; details, bills and editing in a window. */
export default function CustomersView({ active }: { active: boolean }) {
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [show, setShow] = useState<Show>('');
  const [status, setStatus] = useState<'' | 'active' | 'inactive'>('active');
  const [sort, setSort] = useState<Sort>('last_visit');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<CustomerList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [done, setDone] = useState('');

  useEffect(() => {
    const t = window.setTimeout(() => {
      setQ(search.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(t);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await posApi().get('/outlet-pos/customers', { params: { q: q || undefined, show: show || undefined, status: status || undefined, sort, page } });
      setData(res.data);
      setError('');
    } catch (err) {
      setError(posErrorMessage(err, "Couldn't load the customers."));
    } finally {
      setLoading(false);
    }
  }, [q, show, status, sort, page]);

  useEffect(() => {
    if (active) load();
  }, [active, load]);

  const pick = (patch: () => void) => {
    patch();
    setPage(1);
  };
  const s = data?.summary;
  const meta = data?.meta;
  const filtered = q || show || status !== 'active';

  return (
    <>
      <header className="pos-head">
        <div>
          <div className="pos-label">Loyalty customers</div>
          <h1>Customers</h1>
        </div>
        <div className="pos-tools">
          <button type="button" className="pos-btn" onClick={load}>
            Refresh
          </button>
          <button
            type="button"
            className="pos-btn pos-btn-accent"
            onClick={() => {
              setDone('');
              setAdding(true);
            }}
          >
            + Add customer
          </button>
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

      <section className="pos-kpis" aria-label="Customer summary">
        <div className="pos-kpi">
          <span className="pos-label">Customers</span>
          <span className="pos-kpi-value">{s ? s.active : '—'}</span>
          <span className="pos-label">{s ? `active · ${s.customers} registered` : 'Loading'}</span>
        </div>
        <button type="button" className="pos-kpi pos-kpi-btn" onClick={() => pick(() => setShow('owes'))} disabled={!s?.owing_customers}>
          <span className="pos-label">Owed on credit</span>
          <span className={`pos-kpi-value${s?.owes ? ' pos-accent' : ''}`}>
            <small>Rs</small>
            {s ? rupees(s.owes) : '—'}
          </span>
          <span className="pos-label">{s ? `${s.owing_customers} ${s.owing_customers === 1 ? 'customer' : 'customers'}` : ''}</span>
        </button>
        <button type="button" className="pos-kpi pos-kpi-btn" onClick={() => pick(() => setShow('birthday'))} disabled={!s?.birthdays}>
          <span className="pos-label">Birthdays this month</span>
          <span className="pos-kpi-value">{s ? s.birthdays : '—'}</span>
          <span className="pos-label">A good reason to say hello</span>
        </button>
        <div className="pos-kpi">
          <span className="pos-label">Points held</span>
          <span className="pos-kpi-value">{s ? quantity(s.points) : '—'}</span>
          <span className="pos-label">Across all customers</span>
        </div>
      </section>

      <section className="pos-bill-filters" aria-label="Filters">
        <div className="pos-bill-row">
          <div className="pos-search">
            <input className="pos-field" type="search" placeholder="Name, phone, code or email" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Find customer" />
          </div>
          <div className="pos-tools">
            <select className="pos-field pos-select" value={status} onChange={(e) => pick(() => setStatus(e.target.value as typeof status))} aria-label="Status">
              <option value="active">Active customers</option>
              <option value="inactive">Switched off</option>
              <option value="">Active and switched off</option>
            </select>
            <select className="pos-field pos-select" value={sort} onChange={(e) => pick(() => setSort(e.target.value as Sort))} aria-label="Sort">
              {SORTS.map((x) => (
                <option key={x.key} value={x.key}>
                  Sort: {x.label}
                </option>
              ))}
            </select>
            {filtered && (
              <button
                type="button"
                className="pos-link"
                onClick={() => {
                  setSearch('');
                  pick(() => {
                    setQ('');
                    setShow('');
                    setStatus('active');
                  });
                }}
              >
                Clear filters
              </button>
            )}
          </div>
        </div>
        <div className="pos-stock-chips" role="tablist" aria-label="Show">
          {SHOWS.map((x) => (
            <button type="button" key={x.key || 'all'} role="tab" aria-selected={show === x.key} className="pos-stock-chip" onClick={() => pick(() => setShow(x.key))}>
              {x.label}
              {s && x.count ? <span>{s[x.count]}</span> : null}
            </button>
          ))}
        </div>
      </section>

      <section aria-label="Customers">
        <div className="pos-section-head">
          <h2>{SHOWS.find((x) => x.key === show)?.label ?? 'All'}</h2>
          <span className="pos-label">
            {meta ? (meta.total ? `${(meta.page - 1) * meta.per_page + 1}–${Math.min(meta.page * meta.per_page, meta.total)} of ${meta.total}` : 'None') : 'Loading'}
          </span>
        </div>

        {!data ? (
          <div className="pos-skel" style={{ height: 240 }} />
        ) : data.data.length === 0 ? (
          <p className="pos-empty">{filtered ? 'No customers match these filters.' : 'No loyalty customers yet. Add one with “+ Add customer”, or from the sale screen.'}</p>
        ) : (
          <div className={`pos-table${loading ? ' is-loading' : ''}`} role="table" aria-label="Customers">
            <div className="pos-tr pos-tr-cust is-head" role="row">
              <span className="pos-label">Customer</span>
              <span className="pos-label pos-hide-sm">Phone</span>
              <span className="pos-label pos-r pos-hide-sm">Visits</span>
              <span className="pos-label pos-r">Spent</span>
              <span className="pos-label pos-r pos-hide-sm">Points</span>
              <span className="pos-label pos-r">Owes</span>
              <span className="pos-label pos-r pos-hide-sm">Last visit</span>
            </div>
            {data.data.map((c) => (
              <div
                className={`pos-tr pos-tr-cust pos-tr-click${c.status === 'inactive' ? ' is-off' : ''}`}
                role="row"
                key={c.id}
                tabIndex={0}
                title="Show the customer"
                onClick={() => setOpenId(c.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setOpenId(c.id);
                  }
                }}
              >
                <span className="pos-stock-name">
                  <strong>
                    {c.name}
                    {c.birthday_this_month && <span className="pos-cust-tag" title={`Birthday ${birthdayLabel(c.birthday)}`}>Birthday</span>}
                    {c.status === 'inactive' && <span className="pos-cust-tag is-off">Off</span>}
                  </strong>
                  <span className="pos-label">{c.code}</span>
                </span>
                <span className="pos-hide-sm pos-mono-cell">{c.phone ?? '—'}</span>
                <span className="pos-r pos-num pos-hide-sm">{c.visits}</span>
                <span className="pos-r pos-num">{money(c.spent)}</span>
                <span className="pos-r pos-num pos-hide-sm">{quantity(c.points)}</span>
                <span className={`pos-r pos-num${c.owes > 0 ? ' pos-accent' : ''}`}>{c.owes > 0 ? <strong>{money(c.owes)}</strong> : '—'}</span>
                <span className="pos-r pos-hide-sm">{sinceLabel(c.last_visit)}</span>
              </div>
            ))}
          </div>
        )}

        {meta && meta.last_page > 1 && (
          <div className="pos-pager">
            <button type="button" className="pos-btn" disabled={page <= 1 || loading} onClick={() => setPage((p) => p - 1)}>
              ← Previous
            </button>
            <span className="pos-label">
              Page {meta.page} of {meta.last_page}
            </span>
            <button type="button" className="pos-btn" disabled={page >= meta.last_page || loading} onClick={() => setPage((p) => p + 1)}>
              Next →
            </button>
          </div>
        )}
      </section>

      {openId !== null && (
        <CustomerModal
          id={openId}
          onClose={() => setOpenId(null)}
          onSaved={(message) => {
            setDone(message);
            load();
          }}
        />
      )}
      {adding && (
        <Modal title="Add a customer" onClose={() => setAdding(false)}>
          <CustomerForm
            onCancel={() => setAdding(false)}
            onSaved={(c, message) => {
              setAdding(false);
              setDone(message);
              load();
              setOpenId(c.id);
            }}
          />
        </Modal>
      )}
    </>
  );
}

function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="pos-modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`pos-modal${wide ? '' : ' pos-modal-narrow'}`} role="dialog" aria-modal="true" aria-label={title}>
        <header className="pos-modal-head">
          <div>
            <h2>{title}</h2>
          </div>
          <button ref={closeRef} type="button" className="pos-modal-x" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}

/** Add a customer, or change one. */
function CustomerForm({ customer, onCancel, onSaved }: { customer?: Customer; onCancel: () => void; onSaved: (c: Customer, message: string) => void }) {
  const [name, setName] = useState(customer?.name ?? '');
  const [phone, setPhone] = useState(customer?.phone ?? '');
  const [email, setEmail] = useState(customer?.email ?? '');
  const [birthday, setBirthday] = useState(customer?.birthday ?? '');
  const [notes, setNotes] = useState(customer?.notes ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !phone.trim()) {
      setError('Enter the name and phone number.');
      return;
    }
    setBusy(true);
    setError('');
    const body = { name: name.trim(), phone: phone.trim(), email: email.trim() || null, birthday: birthday || null, notes: notes.trim() || null };
    try {
      const res = customer ? await posApi().patch(`/outlet-pos/customers/${customer.id}`, body) : await posApi().post('/outlet-pos/customers', body);
      onSaved(res.data.data, res.data.message ?? 'Saved.');
    } catch (err) {
      setError(posErrorMessage(err, "The customer wasn't saved. Try again."));
      setBusy(false);
    }
  };

  return (
    <form className="pos-cust-form" onSubmit={save}>
      <label>
        <span className="pos-label">Name</span>
        <input className="pos-field" value={name} maxLength={255} onChange={(e) => setName(e.target.value)} autoFocus />
      </label>
      <label>
        <span className="pos-label">Phone</span>
        <input className="pos-field" inputMode="tel" value={phone} maxLength={50} onChange={(e) => setPhone(e.target.value)} placeholder="07X XXX XXXX" />
      </label>
      <label>
        <span className="pos-label">Email (optional)</span>
        <input className="pos-field" type="email" value={email} maxLength={255} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <label>
        <span className="pos-label">Birthday (optional)</span>
        <input className="pos-field" type="date" value={birthday} onChange={(e) => setBirthday(e.target.value)} />
      </label>
      <label className="is-wide">
        <span className="pos-label">Notes (optional)</span>
        <input className="pos-field" value={notes} maxLength={255} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. prefers less sugar" />
      </label>
      {error && (
        <p className="pos-error is-wide" role="alert">
          {error}
        </p>
      )}
      <div className="pos-modal-foot is-wide">
        <button type="button" className="pos-btn" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
        <button type="submit" className="pos-btn pos-btn-accent" disabled={busy}>
          {busy ? 'Saving…' : customer ? 'Save changes' : 'Add customer'}
        </button>
      </div>
    </form>
  );
}

/** One customer: what they've spent and owe, their latest bills, and editing. */
function CustomerModal({ id, onClose, onSaved }: { id: number; onClose: () => void; onSaved: (message: string) => void }) {
  const [c, setC] = useState<(Customer & { bills: CustomerBill[] }) | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await posApi().get(`/outlet-pos/customers/${id}`);
      setC(res.data.data);
      setError('');
    } catch (err) {
      setError(posErrorMessage(err, "Couldn't load the customer."));
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const toggleStatus = async () => {
    if (!c) return;
    setBusy(true);
    try {
      const next = c.status === 'active' ? 'inactive' : 'active';
      await posApi().patch(`/outlet-pos/customers/${c.id}`, { status: next });
      onSaved(next === 'active' ? `${c.name} is active again.` : `${c.name} is switched off. They can't be picked on new bills.`);
      await load();
    } catch (err) {
      setError(posErrorMessage(err, "The customer wasn't changed. Try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={c ? c.name : 'Customer'} onClose={onClose} wide>
      {error && <p className="pos-error">{error}</p>}
      {!c ? (
        !error && <div className="pos-skel" style={{ height: 220 }} />
      ) : editing ? (
        <CustomerForm
          customer={c}
          onCancel={() => setEditing(false)}
          onSaved={(_, message) => {
            setEditing(false);
            onSaved(message);
            load();
          }}
        />
      ) : (
        <>
          <div className="pos-rcv-meta">
            <div>
              <span className="pos-label">Code</span>
              <strong className="pos-mono-cell">{c.code}</strong>
              <span className="pos-label">{c.status === 'active' ? 'Active' : 'Switched off'}</span>
            </div>
            <div>
              <span className="pos-label">Phone</span>
              <strong>{c.phone ?? '—'}</strong>
              {c.email && <span className="pos-label">{c.email}</span>}
            </div>
            <div>
              <span className="pos-label">Birthday</span>
              <strong>{birthdayLabel(c.birthday)}</strong>
              {c.birthday_this_month && <span className="pos-label pos-accent">This month</span>}
            </div>
            <div>
              <span className="pos-label">Customer since</span>
              <strong>{c.joined_at ? formatDayTime(c.joined_at).split(',')[0] : '—'}</strong>
            </div>
          </div>
          {c.notes && <p className="pos-rcv-note">“{c.notes}”</p>}

          <div className="pos-kpis">
            <div className="pos-kpi">
              <span className="pos-label">Spent</span>
              <span className="pos-kpi-value">
                <small>Rs</small>
                {rupees(c.spent)}
              </span>
              <span className="pos-label">
                {c.visits} {c.visits === 1 ? 'visit' : 'visits'} · average Rs {money(c.average)}
              </span>
            </div>
            <div className="pos-kpi">
              <span className="pos-label">Points</span>
              <span className="pos-kpi-value">{quantity(c.points)}</span>
              <span className="pos-label">Last visit: {sinceLabel(c.last_visit)}</span>
            </div>
            <div className="pos-kpi">
              <span className="pos-label">Owes on credit</span>
              <span className={`pos-kpi-value${c.owes > 0 ? ' pos-accent' : ''}`}>
                <small>Rs</small>
                {rupees(c.owes)}
              </span>
              <span className="pos-label">{c.owes > 0 ? 'Unpaid part of their bills' : 'Nothing owed'}</span>
            </div>
          </div>

          <div className="pos-section-head">
            <h2>Latest bills</h2>
            <span className="pos-label">{c.bills.length ? `Last ${c.bills.length}` : 'None'}</span>
          </div>
          {c.bills.length === 0 ? (
            <p className="pos-empty">No bills yet.</p>
          ) : (
            <div className="pos-table" role="table" aria-label="Bills">
              {c.bills.map((b) => (
                <div className="pos-tr pos-tr-cust-bill" role="row" key={b.id}>
                  <span className="pos-mono-cell">{formatDayTime(b.sold_at)}</span>
                  <span className="pos-mono-cell">{b.number}</span>
                  <span className="pos-r pos-num">
                    <strong>{money(b.amount)}</strong>
                  </span>
                  <span className={`pos-r pos-num${b.owes > 0 ? ' pos-accent' : ''}`}>{b.owes > 0 ? `owes ${money(b.owes)}` : 'paid'}</span>
                  <span className="pos-r pos-num pos-hide-sm">{b.points > 0 ? `+${quantity(b.points)} pts` : ''}</span>
                </div>
              ))}
            </div>
          )}

          <footer className="pos-modal-foot">
            <button type="button" className="pos-btn" onClick={toggleStatus} disabled={busy}>
              {c.status === 'active' ? 'Switch off' : 'Switch on'}
            </button>
            <button type="button" className="pos-btn pos-btn-accent" onClick={() => setEditing(true)}>
              Edit details
            </button>
          </footer>
        </>
      )}
    </Modal>
  );
}
