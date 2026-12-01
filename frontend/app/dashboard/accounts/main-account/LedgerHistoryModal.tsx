'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';

/** The fields the history view needs from a journal row. */
export type LedgerHistoryRow = {
  id: string;
  date: string;
  posted_at?: string;
  status?: string;
  reference: string;
  note: string;
  txMark: string;
  displayDebitAccount: string;
  displayCreditAccount: string;
  displayDebitAmount: number;
  displayCreditAmount: number;
  runningBalance: number;
};

const PAGE_SIZE = 15;

const parseDate = (value?: string) => {
  const raw = String(value || '').trim();
  if (!raw) return null;
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T00:00:00` : raw.replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? null : d;
};
const money = (v: unknown) => Number(v || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const statusTone: Record<string, string> = {
  completed: 'bg-emerald-50 text-emerald-700',
  accepted: 'bg-emerald-50 text-emerald-700',
  pending: 'bg-amber-50 text-amber-800',
  declined: 'bg-rose-50 text-rose-700',
  rejected: 'bg-rose-50 text-rose-700',
};

/**
 * Transaction history for one account type (cash, bank or cheques) of a company:
 * filters, a compact ledger table and totals.
 */
export default function LedgerHistoryModal<T extends LedgerHistoryRow>({
  title,
  companyName,
  currency = 'LKR',
  currentBalance,
  rows,
  onClose,
  renderActions,
}: {
  title: string;
  companyName: string;
  currency?: string;
  currentBalance?: number;
  rows: T[];
  onClose: () => void;
  /** Extra buttons for a row (e.g. accept / decline a pending transfer); return null for none. */
  renderActions?: (row: T) => ReactNode;
}) {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const statuses = useMemo(() => Array.from(new Set(rows.map((r) => String(r.status || 'completed').toLowerCase()))), [rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const fromAt = from ? new Date(`${from}T00:00:00`).getTime() : null;
    const toAt = to ? new Date(`${to}T23:59:59`).getTime() : null;
    return rows.filter((r) => {
      if (status !== 'all' && String(r.status || 'completed').toLowerCase() !== status) return false;
      if (fromAt !== null || toAt !== null) {
        const d = parseDate(r.posted_at || r.date);
        if (!d) return false;
        if (fromAt !== null && d.getTime() < fromAt) return false;
        if (toAt !== null && d.getTime() > toAt) return false;
      }
      if (!q) return true;
      return [r.txMark, r.displayDebitAccount, r.displayCreditAccount, r.reference, r.note, r.status].join(' ').toLowerCase().includes(q);
    });
  }, [rows, search, status, from, to]);

  const totals = useMemo(
    () => ({
      debit: filtered.reduce((s, r) => s + Number(r.displayDebitAmount || 0), 0),
      credit: filtered.reduce((s, r) => s + Number(r.displayCreditAmount || 0), 0),
    }),
    [filtered]
  );

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const start = (current - 1) * PAGE_SIZE;
  const visible = filtered.slice(start, start + PAGE_SIZE);
  const hasActions = !!renderActions && filtered.some((r) => renderActions(r) !== null);
  const filtering = search || status !== 'all' || from || to;

  const fieldCls =
    'w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder-stone-400 outline-none transition focus:border-stone-500 focus:ring-2 focus:ring-emerald-600/20';

  return (
    <div className="fixed inset-0 z-[94] flex items-center justify-center bg-stone-900/50 p-4" role="dialog" aria-modal="true" aria-labelledby="ledger-history-title">
      <div className="absolute inset-0" onClick={onClose} />
      <div className="relative flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-lg border border-stone-200 bg-white text-stone-900 shadow-xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-stone-200 px-6 py-4">
          <div>
            <h3 id="ledger-history-title" className="text-lg font-semibold">
              {title}
            </h3>
            <p className="text-sm text-stone-500">{companyName}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Close">
            <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Figures */}
        <dl className="grid grid-cols-2 gap-px border-b border-stone-200 bg-stone-200 md:grid-cols-4">
          <div className="bg-white px-5 py-3">
            <dt className="text-xs text-stone-500">Current balance</dt>
            <dd className="mt-0.5 text-lg font-semibold tabular-nums">
              {currentBalance === undefined ? '—' : `${currency} ${money(currentBalance)}`}
            </dd>
          </div>
          <div className="bg-white px-5 py-3">
            <dt className="text-xs text-stone-500">Transactions{filtering ? ' (filtered)' : ''}</dt>
            <dd className="mt-0.5 text-lg font-semibold tabular-nums">{filtered.length}</dd>
          </div>
          <div className="bg-white px-5 py-3">
            <dt className="text-xs text-stone-500">Total debits</dt>
            <dd className="mt-0.5 text-lg font-semibold tabular-nums">
              {currency} {money(totals.debit)}
            </dd>
          </div>
          <div className="bg-white px-5 py-3">
            <dt className="text-xs text-stone-500">Total credits</dt>
            <dd className="mt-0.5 text-lg font-semibold tabular-nums">
              {currency} {money(totals.credit)}
            </dd>
          </div>
        </dl>

        {/* Filters */}
        <div className="grid gap-3 border-b border-stone-200 bg-stone-50 px-6 py-3 sm:grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))_auto] sm:items-end">
          <div>
            <label htmlFor="lh-search" className="mb-1 block text-xs font-medium text-stone-600">
              Search
            </label>
            <input
              id="lh-search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Reference, narration or account"
              className={fieldCls}
            />
          </div>
          <div>
            <label htmlFor="lh-from" className="mb-1 block text-xs font-medium text-stone-600">
              From
            </label>
            <input
              id="lh-from"
              type="date"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                setPage(1);
              }}
              className={fieldCls}
            />
          </div>
          <div>
            <label htmlFor="lh-to" className="mb-1 block text-xs font-medium text-stone-600">
              To
            </label>
            <input
              id="lh-to"
              type="date"
              value={to}
              onChange={(e) => {
                setTo(e.target.value);
                setPage(1);
              }}
              className={fieldCls}
            />
          </div>
          <div>
            <label htmlFor="lh-status" className="mb-1 block text-xs font-medium text-stone-600">
              Status
            </label>
            <select
              id="lh-status"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
              className={`${fieldCls} capitalize`}
            >
              <option value="all">Any status</option>
              {statuses.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            disabled={!filtering}
            onClick={() => {
              setSearch('');
              setStatus('all');
              setFrom('');
              setTo('');
              setPage(1);
            }}
            className="inline-flex items-center justify-center rounded-md border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-40"
          >
            Clear
          </button>
        </div>

        {/* Table */}
        <div className="flex-1 overflow-auto">
          <table className="min-w-full text-sm">
            <thead className="sticky top-0 border-b border-stone-200 bg-stone-50 text-left text-xs font-medium text-stone-500">
              <tr>
                <th className="w-32 px-4 py-2.5">Date</th>
                <th className="px-4 py-2.5">Details</th>
                <th className="w-44 px-4 py-2.5 text-right">Debit</th>
                <th className="w-44 px-4 py-2.5 text-right">Credit</th>
                <th className="w-32 px-4 py-2.5 text-right">Balance</th>
                <th className="w-24 px-4 py-2.5">Status</th>
                {hasActions && <th className="w-40 px-4 py-2.5 text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={hasActions ? 7 : 6} className="px-4 py-12 text-center text-stone-500">
                    {rows.length === 0 ? 'No transactions yet.' : 'No transactions match the filter.'}
                  </td>
                </tr>
              ) : (
                visible.map((r, i) => {
                  const d = parseDate(r.posted_at || r.date);
                  const st = String(r.status || 'completed').toLowerCase();
                  return (
                    <tr key={`${r.id}-${start + i}`} className="align-top hover:bg-stone-50">
                      <td className="px-4 py-3 whitespace-nowrap">
                        {d ? (
                          <>
                            <span className="block text-stone-900">{d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                            <span className="block text-xs text-stone-500">{d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span>
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className="block font-medium text-stone-900">{r.txMark}</span>
                        {r.note && <span className="block text-stone-600">{r.note}</span>}
                        {r.reference && <span className="block font-mono text-[11px] text-stone-400">{r.reference}</span>}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {Number(r.displayDebitAmount || 0) > 0 ? (
                          <>
                            <span className="block font-medium tabular-nums text-stone-900">{money(r.displayDebitAmount)}</span>
                            <span className="block text-xs text-stone-500">{r.displayDebitAccount}</span>
                          </>
                        ) : (
                          <span className="text-stone-300">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {Number(r.displayCreditAmount || 0) > 0 ? (
                          <>
                            <span className="block font-medium tabular-nums text-stone-900">{money(r.displayCreditAmount)}</span>
                            <span className="block text-xs text-stone-500">{r.displayCreditAccount}</span>
                          </>
                        ) : (
                          <span className="text-stone-300">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums text-stone-900">{money(r.runningBalance)}</td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex rounded px-1.5 py-0.5 text-xs font-medium capitalize ${statusTone[st] || 'bg-stone-100 text-stone-700'}`}>{st}</span>
                      </td>
                      {hasActions && <td className="px-4 py-3 text-right">{renderActions?.(r)}</td>}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 bg-stone-50 px-6 py-3 text-sm">
          <p className="text-stone-500">
            {filtered.length === 0 ? '0' : `${start + 1}–${Math.min(start + PAGE_SIZE, filtered.length)}`} of {filtered.length}
          </p>
          <div className="flex items-center gap-2">
            {pages > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => setPage(Math.max(1, current - 1))}
                  disabled={current <= 1}
                  className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm text-stone-700 hover:bg-stone-50 disabled:opacity-40"
                >
                  Previous
                </button>
                <span className="text-stone-500">
                  Page {current} of {pages}
                </span>
                <button
                  type="button"
                  onClick={() => setPage(Math.min(pages, current + 1))}
                  disabled={current >= pages}
                  className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm text-stone-700 hover:bg-stone-50 disabled:opacity-40"
                >
                  Next
                </button>
              </>
            )}
            <button type="button" onClick={onClose} className="ml-2 rounded-md bg-stone-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-stone-700">
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
