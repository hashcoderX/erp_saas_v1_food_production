'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createApiClient } from '@/lib/apiClient';

type Account = {
  id: number;
  bank_name: string;
  branch: string | null;
  account_no: string | null;
  current_balance: number;
  company: string | null;
  last_reconciled_on: string | null;
  uncleared: number;
};
type Entry = { id: number; date: string; amount: number; description: string | null; source: string };
type History = {
  id: number;
  statement_date: string;
  statement_balance: number;
  book_balance: number;
  deposits_in_transit: number;
  outstanding_payments: number;
  cleared_count: number;
  notes: string | null;
  reconciled_by: string | null;
};
type Workspace = {
  account: Account;
  statement_date: string;
  book_balance: number;
  entries: Entry[];
  later_uncleared: number;
  last_reconciled_on: string | null;
  history: History[];
};
type Adjustment = { key: number; type: 'bank_charge' | 'bank_interest' | 'adjustment_in' | 'adjustment_out'; amount: string; description: string };

const money = (v: number) => Number(v || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const nice = (s?: string | null) => (s ? new Date(`${s.slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const errorText = (e: unknown, fallback: string) => {
  const d = (e as { response?: { data?: { message?: string; errors?: Record<string, string[]> } } })?.response?.data;
  return (d?.errors && Object.values(d.errors)[0]?.[0]) || d?.message || fallback;
};
const ADJ_TYPES: { value: Adjustment['type']; label: string; sign: 1 | -1 }[] = [
  { value: 'bank_charge', label: 'Bank charge', sign: -1 },
  { value: 'bank_interest', label: 'Interest received', sign: 1 },
  { value: 'adjustment_in', label: 'Other money in', sign: 1 },
  { value: 'adjustment_out', label: 'Other money out', sign: -1 },
];
let adjSeq = 0;

export default function BankReconciliationPage() {
  const router = useRouter();
  const [token, setToken] = useState('');
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [accountId, setAccountId] = useState<number | null>(null);
  const [statementDate, setStatementDate] = useState(todayIso());
  const [statementBalance, setStatementBalance] = useState('');
  const [ws, setWs] = useState<Workspace | null>(null);
  const [ticked, setTicked] = useState<Set<number>>(new Set());
  const [adjustments, setAdjustments] = useState<Adjustment[]>([]);
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const api = useMemo(() => createApiClient(token), [token]);

  useEffect(() => {
    const stored = localStorage.getItem('token');
    if (!stored) {
      router.push('/');
      return;
    }
    setToken(stored);
  }, [router]);

  const loadAccounts = useCallback(async () => {
    if (!token) return;
    try {
      const res = await api.get('/accounts/bank-reconciliation/accounts');
      const list: Account[] = res.data?.data || [];
      setAccounts(list);
      setAccountId((prev) => prev ?? list[0]?.id ?? null);
    } catch (e) {
      setMessage({ tone: 'error', text: errorText(e, 'Bank accounts could not be loaded.') });
    } finally {
      setLoading(false);
    }
  }, [api, token]);

  const loadWorkspace = useCallback(async () => {
    if (!token || !accountId) return;
    try {
      const res = await api.get(`/accounts/bank-reconciliation/${accountId}`, { params: { statement_date: statementDate } });
      setWs(res.data?.data || null);
      setTicked(new Set());
      setAdjustments([]);
    } catch (e) {
      setWs(null);
      setMessage({ tone: 'error', text: errorText(e, 'The reconciliation could not be loaded.') });
    }
  }, [api, token, accountId, statementDate]);

  useEffect(() => {
    loadAccounts();
  }, [loadAccounts]);
  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  // The standard reconciliation, worked out as the user ticks items.
  const calc = useMemo(() => {
    if (!ws) return null;
    const adjTotal = adjustments.reduce((s, a) => s + (ADJ_TYPES.find((t) => t.value === a.type)?.sign || 1) * Number(a.amount || 0), 0);
    const open = ws.entries.filter((e) => !ticked.has(e.id));
    const inTransit = open.filter((e) => e.amount > 0).reduce((s, e) => s + e.amount, 0);
    const outstanding = -open.filter((e) => e.amount < 0).reduce((s, e) => s + e.amount, 0);
    const statement = Number(statementBalance || 0);
    const adjusted = statement + inTransit - outstanding;
    const book = ws.book_balance + adjTotal;
    const difference = Math.round((adjusted - book) * 100) / 100;
    return { adjTotal, inTransit, outstanding, statement, adjusted, book, difference };
  }, [ws, ticked, adjustments, statementBalance]);

  const toggle = (id: number) =>
    setTicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const complete = async () => {
    if (!ws || !accountId || !calc) return;
    try {
      setSaving(true);
      setMessage(null);
      const res = await api.post(`/accounts/bank-reconciliation/${accountId}`, {
        statement_date: statementDate,
        statement_balance: Number(statementBalance),
        cleared_ids: Array.from(ticked),
        adjustments: adjustments.filter((a) => Number(a.amount) > 0).map((a) => ({ type: a.type, amount: Number(a.amount), description: a.description || null, date: statementDate })),
        notes: notes || null,
      });
      setMessage({ tone: 'ok', text: res.data?.message || 'Reconciled.' });
      setStatementBalance('');
      setNotes('');
      await Promise.all([loadAccounts(), loadWorkspace()]);
    } catch (e) {
      setMessage({ tone: 'error', text: errorText(e, 'The reconciliation could not be saved.') });
    } finally {
      setSaving(false);
    }
  };

  const undo = async () => {
    if (!accountId || !window.confirm('Undo the latest reconciliation of this account? Its items will be open again.')) return;
    try {
      const res = await api.post(`/accounts/bank-reconciliation/${accountId}/undo`);
      setMessage({ tone: 'ok', text: res.data?.message || 'Undone.' });
      await Promise.all([loadAccounts(), loadWorkspace()]);
    } catch (e) {
      setMessage({ tone: 'error', text: errorText(e, 'Could not undo.') });
    }
  };

  if (!token || loading) return <PageSkeleton />;

  const ready = calc && statementBalance !== '' && Math.abs(calc.difference) < 0.005;

  return (
    <div className="space-y-5">
      <style>{`@media print { .no-print { display: none !important; } body { background: #fff; } }`}</style>

      <div className="no-print">
        <h1 className="text-xl font-semibold text-stone-900">Bank reconciliation</h1>
        <p className="mt-0.5 max-w-3xl text-sm text-stone-500">
          Check that the bank balance in the system agrees with the bank statement. Tick each item that appears on the statement, add charges or interest
          the bank recorded, and finish when the difference is zero.
        </p>
      </div>

      {message && (
        <p className={`no-print rounded-md border px-4 py-3 text-sm ${message.tone === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-800'}`}>{message.text}</p>
      )}

      {accounts.length === 0 ? (
        <div className="rounded-lg border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
          No bank accounts yet. Add one under Main accounts → Add Bank Account, then reconcile it here.
        </div>
      ) : (
        <>
          {/* Account and statement */}
          <div className="no-print grid gap-4 rounded-lg border border-stone-200 bg-white p-5 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)]">
            <label className="text-sm">
              <span className="mb-1 block text-xs font-medium text-stone-600">Bank account</span>
              <select value={accountId ?? ''} onChange={(e) => setAccountId(Number(e.target.value))} className="w-full rounded-md border border-stone-300 px-3 py-2">
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.bank_name} {a.account_no ? `· ${a.account_no}` : ''} {a.company ? `(${a.company})` : ''}
                  </option>
                ))}
              </select>
              {ws && (
                <span className="mt-1 block text-xs text-stone-500">
                  Balance in the system now LKR {money(ws.account.current_balance)} · last reconciled {nice(ws.last_reconciled_on)}
                </span>
              )}
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-xs font-medium text-stone-600">Statement date</span>
              <input type="date" value={statementDate} max={todayIso()} min={ws?.last_reconciled_on || undefined} onChange={(e) => setStatementDate(e.target.value)} className="w-full rounded-md border border-stone-300 px-3 py-2" />
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-xs font-medium text-stone-600">Closing balance on the statement (LKR)</span>
              <input type="number" step="0.01" value={statementBalance} onChange={(e) => setStatementBalance(e.target.value)} placeholder="0.00" className="w-full rounded-md border border-stone-300 px-3 py-2 text-right tabular-nums" />
            </label>
          </div>

          {ws && calc && (
            <div className="grid gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
              <div className="space-y-5">
                {/* Items */}
                <div className="overflow-hidden rounded-lg border border-stone-200 bg-white">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 px-4 py-3">
                    <div>
                      <h2 className="text-sm font-semibold text-stone-900">Items in the system not yet matched to a statement</h2>
                      <p className="text-xs text-stone-500">Tick each one that appears on the bank statement up to {nice(ws.statement_date)}.</p>
                    </div>
                    {ws.entries.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setTicked(ticked.size === ws.entries.length ? new Set() : new Set(ws.entries.map((e) => e.id)))}
                        className="no-print rounded-md border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
                      >
                        {ticked.size === ws.entries.length ? 'Untick all' : 'Tick all'}
                      </button>
                    )}
                  </div>
                  <div className="overflow-x-auto">
                    <table className="min-w-full text-sm">
                      <thead className="border-b border-stone-200 bg-stone-50 text-xs text-stone-500">
                        <tr>
                          <th className="w-10 px-3 py-2" />
                          <th className="px-3 py-2 text-left font-medium">Date</th>
                          <th className="px-3 py-2 text-left font-medium">Description</th>
                          <th className="px-3 py-2 text-right font-medium">Money in</th>
                          <th className="px-3 py-2 text-right font-medium">Money out</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {ws.entries.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-4 py-8 text-center text-stone-500">
                              Everything up to this date is already matched.
                            </td>
                          </tr>
                        ) : (
                          ws.entries.map((e) => {
                            const on = ticked.has(e.id);
                            return (
                              <tr key={e.id} onClick={() => toggle(e.id)} className={`cursor-pointer ${on ? 'bg-emerald-50/60' : 'hover:bg-stone-50'}`}>
                                <td className="px-3 py-2 text-center">
                                  <input type="checkbox" checked={on} onChange={() => toggle(e.id)} onClick={(ev) => ev.stopPropagation()} aria-label={`On the statement: ${e.description}`} className="h-4 w-4 rounded border-stone-300" />
                                </td>
                                <td className="whitespace-nowrap px-3 py-2 text-stone-600">{nice(e.date)}</td>
                                <td className="px-3 py-2 text-stone-800">{e.description || '—'}</td>
                                <td className="px-3 py-2 text-right tabular-nums text-emerald-700">{e.amount > 0 ? money(e.amount) : ''}</td>
                                <td className="px-3 py-2 text-right tabular-nums text-stone-800">{e.amount < 0 ? money(-e.amount) : ''}</td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                  {ws.later_uncleared > 0 && (
                    <p className="border-t border-stone-100 px-4 py-2 text-xs text-stone-500">{ws.later_uncleared} more item(s) are dated after the statement date and will appear in a later reconciliation.</p>
                  )}
                </div>

                {/* Bank-only items */}
                <div className="no-print rounded-lg border border-stone-200 bg-white p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-semibold text-stone-900">On the statement but not in the system</h2>
                      <p className="text-xs text-stone-500">Bank charges, interest or direct credits. They are added to the system&apos;s bank balance when you finish.</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAdjustments((p) => [...p, { key: ++adjSeq, type: 'bank_charge', amount: '', description: '' }])}
                      className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
                    >
                      + Add item
                    </button>
                  </div>
                  {adjustments.length > 0 && (
                    <div className="mt-3 space-y-2">
                      {adjustments.map((a) => (
                        <div key={a.key} className="grid grid-cols-[150px_minmax(0,1fr)_120px_32px] items-center gap-2">
                          <select value={a.type} onChange={(e) => setAdjustments((p) => p.map((x) => (x.key === a.key ? { ...x, type: e.target.value as Adjustment['type'] } : x)))} className="rounded-md border border-stone-300 px-2 py-1.5 text-sm">
                            {ADJ_TYPES.map((t) => (
                              <option key={t.value} value={t.value}>
                                {t.label}
                              </option>
                            ))}
                          </select>
                          <input value={a.description} onChange={(e) => setAdjustments((p) => p.map((x) => (x.key === a.key ? { ...x, description: e.target.value } : x)))} placeholder="Description, e.g. SMS charges" className="rounded-md border border-stone-300 px-2 py-1.5 text-sm" />
                          <input type="number" min={0} step="0.01" value={a.amount} onChange={(e) => setAdjustments((p) => p.map((x) => (x.key === a.key ? { ...x, amount: e.target.value } : x)))} placeholder="0.00" className="rounded-md border border-stone-300 px-2 py-1.5 text-right text-sm tabular-nums" />
                          <button type="button" onClick={() => setAdjustments((p) => p.filter((x) => x.key !== a.key))} className="rounded-md p-1.5 text-stone-400 hover:bg-rose-50 hover:text-rose-700" aria-label="Remove item">
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Statement */}
              <div className="space-y-5">
                <div className="rounded-lg border border-stone-200 bg-white px-5 py-4">
                  <h2 className="text-sm font-semibold text-stone-900">Bank reconciliation statement</h2>
                  <p className="text-xs text-stone-500">
                    {ws.account.bank_name} {ws.account.account_no} · as at {nice(ws.statement_date)}
                  </p>
                  <table className="mt-3 w-full text-sm">
                    <tbody>
                      <tr>
                        <td className="py-1.5">Balance per bank statement</td>
                        <td className="py-1.5 text-right tabular-nums">{statementBalance === '' ? '—' : money(calc.statement)}</td>
                      </tr>
                      <tr>
                        <td className="py-1.5 pl-4 text-stone-600">Add: deposits not yet on the statement</td>
                        <td className="py-1.5 text-right tabular-nums">{money(calc.inTransit)}</td>
                      </tr>
                      <tr>
                        <td className="py-1.5 pl-4 text-stone-600">Less: payments not yet on the statement</td>
                        <td className="py-1.5 text-right tabular-nums">({money(calc.outstanding)})</td>
                      </tr>
                      <tr className="border-t border-stone-300 font-semibold">
                        <td className="py-2">Adjusted bank balance</td>
                        <td className="py-2 text-right tabular-nums">{money(calc.adjusted)}</td>
                      </tr>
                      <tr>
                        <td className="pt-3 pb-1.5">Balance in the system on this date</td>
                        <td className="pt-3 pb-1.5 text-right tabular-nums">{money(ws.book_balance)}</td>
                      </tr>
                      {calc.adjTotal !== 0 && (
                        <tr>
                          <td className="py-1.5 pl-4 text-stone-600">Add/less: bank-only items</td>
                          <td className="py-1.5 text-right tabular-nums">{calc.adjTotal < 0 ? `(${money(-calc.adjTotal)})` : money(calc.adjTotal)}</td>
                        </tr>
                      )}
                      <tr className="border-t border-stone-300 font-semibold">
                        <td className="py-2">Adjusted system balance</td>
                        <td className="py-2 text-right tabular-nums">{money(calc.book)}</td>
                      </tr>
                      <tr className="border-t-2 border-stone-900">
                        <td className="py-2 font-semibold">Difference</td>
                        <td className={`py-2 text-right text-base font-semibold tabular-nums ${statementBalance !== '' && Math.abs(calc.difference) < 0.005 ? 'text-emerald-700' : 'text-rose-700'}`}>
                          {statementBalance === '' ? '—' : money(calc.difference)}
                        </td>
                      </tr>
                    </tbody>
                  </table>

                  <p className="no-print mt-2 text-xs text-stone-500">
                    {statementBalance === ''
                      ? 'Enter the closing balance from the statement.'
                      : Math.abs(calc.difference) < 0.005
                        ? 'Balanced. You can finish the reconciliation.'
                        : calc.difference > 0
                          ? 'The bank shows more than the system: look for money in that is not recorded, or a payment ticked that is not on the statement.'
                          : 'The bank shows less than the system: look for bank charges, or a deposit ticked that is not on the statement.'}
                  </p>

                  <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} placeholder="Notes (optional)" className="no-print mt-3 w-full rounded-md border border-stone-300 px-3 py-2 text-sm" />
                  <div className="no-print mt-3 flex gap-2">
                    <button type="button" onClick={complete} disabled={!ready || saving} className="flex-1 rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:cursor-not-allowed disabled:opacity-50">
                      {saving ? 'Saving…' : 'Finish reconciliation'}
                    </button>
                    <button type="button" onClick={() => window.print()} className="rounded-md border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50">
                      Print
                    </button>
                  </div>
                </div>

                {/* History */}
                <div className="rounded-lg border border-stone-200 bg-white">
                  <div className="flex items-center justify-between border-b border-stone-200 px-4 py-3">
                    <h2 className="text-sm font-semibold text-stone-900">Past reconciliations</h2>
                    {ws.history.length > 0 && (
                      <button type="button" onClick={undo} className="no-print text-xs text-stone-500 hover:text-rose-700" title="Administrators only">
                        Undo latest
                      </button>
                    )}
                  </div>
                  {ws.history.length === 0 ? (
                    <p className="px-4 py-4 text-sm text-stone-500">Not reconciled yet.</p>
                  ) : (
                    <ul className="divide-y divide-stone-100 text-sm">
                      {ws.history.map((h) => (
                        <li key={h.id} className="px-4 py-2.5">
                          <div className="flex justify-between gap-3">
                            <span className="font-medium text-stone-900">{nice(h.statement_date)}</span>
                            <span className="tabular-nums">{money(h.statement_balance)}</span>
                          </div>
                          <p className="text-xs text-stone-500">
                            {h.cleared_count} item(s) cleared · outstanding {money(h.outstanding_payments)} · in transit {money(h.deposits_in_transit)}
                            {h.reconciled_by ? ` · by ${h.reconciled_by}` : ''}
                          </p>
                          {h.notes && <p className="text-xs text-stone-500">{h.notes}</p>}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
