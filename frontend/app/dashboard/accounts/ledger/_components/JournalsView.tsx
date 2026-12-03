'use client';

import { useCallback, useEffect, useState } from 'react';
import type { AxiosInstance } from 'axios';
import { KIND_LABEL, Modal, btn, btnDark, errorText, input, iso, label, money, nice, type Account, type JournalRow } from '../_lib';

type Line = { key: number; account_id: string; debit: string; credit: string; memo: string };
let seq = 0;
const blank = (): Line => ({ key: ++seq, account_id: '', debit: '', credit: '', memo: '' });

export default function JournalsView({ api, accounts, onJournal, reloadKey, onPosted }: {
  api: AxiosInstance;
  accounts: Account[];
  onJournal: (id: number) => void;
  reloadKey: number;
  onPosted: () => void;
}) {
  const [rows, setRows] = useState<JournalRow[]>([]);
  const [total, setTotal] = useState(0);
  const [sources, setSources] = useState<{ key: string; label: string }[]>([]);
  const [filter, setFilter] = useState({ search: '', kind: '', source: '', from: '', to: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const r = await api.get('/ledger/journals', { params: Object.fromEntries(Object.entries(filter).filter(([, v]) => v)) });
      setRows(r.data.data.journals);
      setTotal(r.data.data.total);
      setSources(r.data.data.sources);
      setError('');
    } catch (e) {
      setError(errorText(e, 'Journals could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, [api, filter]);

  useEffect(() => {
    const t = setTimeout(load, filter.search ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, filter.search, reloadKey]);

  const set = (k: keyof typeof filter) => (e: { target: { value: string } }) => setFilter((f) => ({ ...f, [k]: e.target.value }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-lg border border-stone-200 bg-white p-4">
        <div className="flex flex-wrap items-end gap-2">
          <label>
            <span className={label}>Search</span>
            <input value={filter.search} onChange={set('search')} placeholder="JV number, invoice, description" className={`mt-1 w-60 ${input}`} />
          </label>
          <label>
            <span className={label}>Type</span>
            <select value={filter.kind} onChange={set('kind')} className={`mt-1 ${input}`}>
              <option value="">All</option>
              {Object.entries(KIND_LABEL).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </label>
          <label>
            <span className={label}>From document</span>
            <select value={filter.source} onChange={set('source')} className={`mt-1 ${input}`}>
              <option value="">All</option>
              {sources.map((s) => (
                <option key={s.key} value={s.key}>{s.label}</option>
              ))}
            </select>
          </label>
          <label>
            <span className={label}>From</span>
            <input type="date" value={filter.from} onChange={set('from')} className={`mt-1 ${input}`} />
          </label>
          <label>
            <span className={label}>To</span>
            <input type="date" value={filter.to} onChange={set('to')} className={`mt-1 ${input}`} />
          </label>
        </div>
        <button type="button" className={btnDark} onClick={() => setCreating(true)}>
          New journal
        </button>
      </div>

      {error && <p className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}

      <section className="rounded-lg border border-stone-200 bg-white">
        <p className="border-b border-stone-200 px-5 py-3 text-sm text-stone-600">
          {loading ? 'Loading…' : `${rows.length} of ${total} journal${total === 1 ? '' : 's'}`}
        </p>
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="border-b border-stone-200 text-xs text-stone-500">
              <tr>
                <th className="px-5 py-2 text-left font-medium">Journal</th>
                <th className="px-3 py-2 text-left font-medium">Date</th>
                <th className="px-3 py-2 text-left font-medium">Description</th>
                <th className="px-3 py-2 text-left font-medium">From</th>
                <th className="px-5 py-2 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {rows.map((j) => (
                <tr key={j.id} onClick={() => onJournal(j.id)} className={`cursor-pointer hover:bg-stone-50 ${j.reversed || j.is_reversal ? 'text-stone-400' : ''}`}>
                  <td className="whitespace-nowrap px-5 py-2.5 font-medium">{j.journal_no}</td>
                  <td className="whitespace-nowrap px-3 py-2.5">{nice(j.date)}</td>
                  <td className="px-3 py-2.5">
                    {j.description}
                    {j.reversed && <span className="ml-2 text-xs">(reversed)</span>}
                  </td>
                  <td className="px-3 py-2.5 text-stone-600">{j.source ? `${j.source}${j.source_ref ? ` · ${j.source_ref}` : ''}` : KIND_LABEL[j.kind]}</td>
                  <td className="whitespace-nowrap px-5 py-2.5 text-right tabular-nums">{money(j.total)}</td>
                </tr>
              ))}
              {!loading && rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-stone-500">No journals match.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {creating && (
        <NewJournal
          api={api}
          accounts={accounts.filter((a) => a.is_active)}
          onClose={() => setCreating(false)}
          onPosted={(id) => {
            setCreating(false);
            onPosted();
            load();
            onJournal(id);
          }}
        />
      )}
    </div>
  );
}

function NewJournal({ api, accounts, onClose, onPosted }: { api: AxiosInstance; accounts: Account[]; onClose: () => void; onPosted: (id: number) => void }) {
  const [date, setDate] = useState(iso(new Date()));
  const [kind, setKind] = useState<'manual' | 'opening'>('manual');
  const [description, setDescription] = useState('');
  const [reference, setReference] = useState('');
  const [lines, setLines] = useState<Line[]>([blank(), blank()]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const dr = lines.reduce((s, l) => s + (Number(l.debit) || 0), 0);
  const cr = lines.reduce((s, l) => s + (Number(l.credit) || 0), 0);
  const diff = Math.round((dr - cr) * 100) / 100;
  const ready = description.trim().length >= 5 && dr > 0 && Math.abs(diff) < 0.005 && lines.every((l) => !(Number(l.debit) || Number(l.credit)) || l.account_id);

  const update = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const save = async () => {
    try {
      setSaving(true);
      setError('');
      const r = await api.post('/ledger/journals', {
        date,
        kind,
        description,
        reference: reference || null,
        lines: lines.filter((l) => l.account_id && (Number(l.debit) || Number(l.credit))).map((l) => ({ account_id: Number(l.account_id), debit: Number(l.debit) || 0, credit: Number(l.credit) || 0, memo: l.memo || null })),
      });
      onPosted(r.data.data.id);
    } catch (e) {
      setError(errorText(e, 'The journal could not be posted.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title="New journal"
      subtitle="For opening balances, corrections, accruals and moving entries out of Suspense. Debits must equal credits."
      onClose={onClose}
      wide
      footer={
        <>
          <button type="button" className={btn} onClick={onClose}>Cancel</button>
          <button type="button" className={btnDark} disabled={!ready || saving} onClick={save}>{saving ? 'Posting…' : 'Post journal'}</button>
        </>
      }
    >
      {error && <p className="mb-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p>}
      <div className="grid gap-3 sm:grid-cols-4">
        <label>
          <span className={label}>Date</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`mt-1 ${input}`} />
        </label>
        <label>
          <span className={label}>Type</span>
          <select value={kind} onChange={(e) => setKind(e.target.value as 'manual' | 'opening')} className={`mt-1 ${input}`}>
            <option value="manual">Manual journal</option>
            <option value="opening">Opening balance</option>
          </select>
        </label>
        <label className="sm:col-span-2">
          <span className={label}>Reference (optional)</span>
          <input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Voucher or document number" className={`mt-1 ${input}`} />
        </label>
        <label className="sm:col-span-4">
          <span className={label}>Description</span>
          <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What this journal records and why" className={`mt-1 ${input}`} />
        </label>
      </div>

      <table className="mt-4 w-full text-sm">
        <thead className="border-b border-stone-300 text-xs text-stone-500">
          <tr>
            <th className="py-2 pr-2 text-left font-medium">Account</th>
            <th className="w-32 py-2 px-2 text-right font-medium">Debit</th>
            <th className="w-32 py-2 px-2 text-right font-medium">Credit</th>
            <th className="py-2 px-2 text-left font-medium">Line note</th>
            <th className="w-8" />
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.key}>
              <td className="py-1.5 pr-2">
                <select value={l.account_id} onChange={(e) => update(l.key, { account_id: e.target.value })} className={input}>
                  <option value="">Choose an account</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>{a.code} {a.name}</option>
                  ))}
                </select>
              </td>
              <td className="py-1.5 px-2">
                <input inputMode="decimal" value={l.debit} onChange={(e) => update(l.key, { debit: e.target.value, credit: e.target.value ? '' : l.credit })} className={`${input} text-right tabular-nums`} />
              </td>
              <td className="py-1.5 px-2">
                <input inputMode="decimal" value={l.credit} onChange={(e) => update(l.key, { credit: e.target.value, debit: e.target.value ? '' : l.debit })} className={`${input} text-right tabular-nums`} />
              </td>
              <td className="py-1.5 px-2">
                <input value={l.memo} onChange={(e) => update(l.key, { memo: e.target.value })} className={input} />
              </td>
              <td className="py-1.5 text-right">
                {lines.length > 2 && (
                  <button type="button" aria-label="Remove line" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} className="rounded px-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700">
                    ×
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t-2 border-stone-900 font-semibold">
          <tr>
            <td className="py-2 pr-2">
              <button type="button" onClick={() => setLines((ls) => [...ls, blank()])} className="text-xs font-medium text-stone-600 underline hover:text-stone-900">
                Add a line
              </button>
            </td>
            <td className="py-2 px-2 text-right tabular-nums">{money(dr)}</td>
            <td className="py-2 px-2 text-right tabular-nums">{money(cr)}</td>
            <td colSpan={2} className={`py-2 px-2 text-xs ${Math.abs(diff) < 0.005 ? 'text-emerald-700' : 'text-rose-700'}`}>
              {dr === 0 && cr === 0 ? '' : Math.abs(diff) < 0.005 ? 'Balanced' : `Out by ${money(Math.abs(diff))} (${diff > 0 ? 'more debits' : 'more credits'})`}
            </td>
          </tr>
        </tfoot>
      </table>
    </Modal>
  );
}
