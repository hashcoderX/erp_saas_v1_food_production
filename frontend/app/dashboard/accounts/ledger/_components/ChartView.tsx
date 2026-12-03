'use client';

import { useState } from 'react';
import type { AxiosInstance } from 'axios';
import { Modal, TYPE_LABEL, btn, btnDark, drcr, errorText, input, label, type Account, type AccountType } from '../_lib';

const ORDER: AccountType[] = ['asset', 'liability', 'equity', 'income', 'expense'];

/** The chart of accounts: system accounts are used by automatic postings; more can be added. */
export default function ChartView({ api, accounts, onAccount, onChanged }: { api: AxiosInstance; accounts: Account[]; onAccount: (id: number) => void; onChanged: () => void }) {
  const [editing, setEditing] = useState<Account | 'new' | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const shown = accounts.filter((a) => showInactive || a.is_active);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-stone-200 bg-white p-4">
        <p className="text-sm text-stone-600">
          {accounts.length} accounts. Accounts marked <span className="rounded bg-stone-100 px-1 text-xs">auto</span> receive automatic postings and cannot be switched off.
        </p>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-xs text-stone-600">
            <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Show switched-off accounts
          </label>
          <button type="button" className={btnDark} onClick={() => setEditing('new')}>Add account</button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {ORDER.map((type) => {
          const group = shown.filter((a) => a.type === type);
          return (
            <section key={type} className="rounded-lg border border-stone-200 bg-white">
              <h2 className="border-b border-stone-200 px-5 py-2.5 text-sm font-semibold text-stone-900">{TYPE_LABEL[type]}</h2>
              <ul className="divide-y divide-stone-100 text-sm">
                {group.map((a) => (
                  <li key={a.id} className={`flex items-center justify-between gap-3 px-5 py-2 ${a.is_active ? '' : 'text-stone-400'}`}>
                    <button type="button" onClick={() => onAccount(a.id)} className={`min-w-0 text-left hover:underline ${a.parent_id ? 'pl-4' : ''}`}>
                      <span className="mr-2 text-xs text-stone-400">{a.code}</span>
                      {a.name}
                      {a.system && <span className="ml-2 rounded bg-stone-100 px-1 text-[10px] text-stone-500">auto</span>}
                      {!a.is_active && <span className="ml-2 text-xs">(off)</span>}
                    </button>
                    <span className="flex shrink-0 items-center gap-3">
                      <span className="tabular-nums text-stone-700">{a.lines ? drcr(a.balance) : ''}</span>
                      <button type="button" onClick={() => setEditing(a)} className="text-xs text-stone-500 hover:text-stone-900">Edit</button>
                    </span>
                  </li>
                ))}
                {group.length === 0 && <li className="px-5 py-3 text-stone-400">None</li>}
              </ul>
            </section>
          );
        })}
      </div>

      {editing && <AccountForm api={api} account={editing === 'new' ? null : editing} accounts={accounts} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); onChanged(); }} />}
    </div>
  );
}

function AccountForm({ api, account, accounts, onClose, onSaved }: { api: AxiosInstance; account: Account | null; accounts: Account[]; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({
    code: account?.code ?? '',
    name: account?.name ?? '',
    type: (account?.type ?? 'expense') as AccountType,
    parent_id: account?.parent_id ? String(account.parent_id) : '',
    description: account?.description ?? '',
    is_active: account?.is_active ?? true,
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const save = async () => {
    try {
      setSaving(true);
      if (account) {
        await api.put(`/ledger/accounts/${account.id}`, { name: form.name, description: form.description || null, is_active: form.is_active });
      } else {
        await api.post('/ledger/accounts', { code: form.code, name: form.name, type: form.type, parent_id: form.parent_id || null, description: form.description || null });
      }
      onSaved();
    } catch (e) {
      setError(errorText(e, 'The account could not be saved.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={account ? `Edit ${account.code} ${account.name}` : 'Add account'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className={btn} onClick={onClose}>Cancel</button>
          <button type="button" className={btnDark} disabled={saving || !form.name.trim() || (!account && !form.code.trim())} onClick={save}>{saving ? 'Saving…' : 'Save'}</button>
        </>
      }
    >
      {error && <p className="mb-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          <span className={label}>Code</span>
          <input value={form.code} disabled={!!account} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="e.g. 6150" className={`mt-1 ${input} disabled:bg-stone-100`} />
        </label>
        <label>
          <span className={label}>Type</span>
          <select value={form.type} disabled={!!account} onChange={(e) => setForm({ ...form, type: e.target.value as AccountType })} className={`mt-1 ${input} disabled:bg-stone-100`}>
            {ORDER.map((t) => (
              <option key={t} value={t}>{TYPE_LABEL[t]}</option>
            ))}
          </select>
        </label>
        <label className="sm:col-span-2">
          <span className={label}>Name</span>
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Electricity" className={`mt-1 ${input}`} />
        </label>
        {!account && (
          <label className="sm:col-span-2">
            <span className={label}>Under (optional)</span>
            <select value={form.parent_id} onChange={(e) => setForm({ ...form, parent_id: e.target.value })} className={`mt-1 ${input}`}>
              <option value="">No parent</option>
              {accounts.filter((a) => a.type === form.type).map((a) => (
                <option key={a.id} value={a.id}>{a.code} {a.name}</option>
              ))}
            </select>
          </label>
        )}
        <label className="sm:col-span-2">
          <span className={label}>Description (optional)</span>
          <input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className={`mt-1 ${input}`} />
        </label>
        {account && !account.system && (
          <label className="flex items-center gap-2 text-sm text-stone-700 sm:col-span-2">
            <input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} /> Account in use (switched-off accounts keep their history but cannot be posted to)
          </label>
        )}
      </div>
    </Modal>
  );
}
