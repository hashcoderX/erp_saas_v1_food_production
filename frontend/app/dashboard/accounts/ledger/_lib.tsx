'use client';

import type { ReactNode } from 'react';

export type AccountType = 'asset' | 'liability' | 'equity' | 'income' | 'expense';
export type Account = {
  id: number;
  code: string;
  name: string;
  type: AccountType;
  subtype: string | null;
  system: boolean;
  parent_id: number | null;
  is_active: boolean;
  description: string | null;
  balance: number;
  lines: number;
};
export type TbRow = {
  id: number;
  code: string;
  name: string;
  type: AccountType;
  subtype: string | null;
  opening_debit: number;
  opening_credit: number;
  debit: number;
  credit: number;
  closing_debit: number;
  closing_credit: number;
};
export type Check = { label: string; ledger: number; app: number | null; difference: number | null; ok: boolean; hint: string };
export type TrialBalance = {
  from: string;
  to: string;
  accounts: TbRow[];
  totals: Omit<TbRow, 'id' | 'code' | 'name' | 'type' | 'subtype'>;
  balanced: boolean;
  profit: { income: number; expenses: number; net: number };
  checks: Check[];
  sync: string | null;
  sync_errors: { source: string; id: number; message: string }[];
};
export type JournalLine = { account_id: number; code: string; account: string; debit: number; credit: number; memo: string | null; party: string | null };
export type Journal = {
  id: number;
  journal_no: string;
  date: string;
  kind: 'auto' | 'manual' | 'reversal' | 'opening';
  description: string;
  source_type: string | null;
  source: string | null;
  source_id: number | null;
  source_ref: string | null;
  total: number;
  created_by: string | null;
  created_at: string;
  reverses: { id: number; journal_no: string } | null;
  reversed_by: { id: number; journal_no: string } | null;
  lines: JournalLine[];
};
export type JournalRow = {
  id: number;
  journal_no: string;
  date: string;
  kind: Journal['kind'];
  description: string;
  source: string | null;
  source_ref: string | null;
  total: number;
  reversed: boolean;
  is_reversal: boolean;
};
export type LedgerLine = {
  id: number;
  journal_id: number;
  journal_no: string;
  date: string;
  kind: Journal['kind'];
  description: string;
  source: string | null;
  source_ref: string | null;
  memo: string | null;
  party: string | null;
  debit: number;
  credit: number;
  balance: number;
  reversed: boolean;
  is_reversal: boolean;
};
export type AccountLedger = {
  account: { id: number; code: string; name: string; type: AccountType };
  from: string;
  to: string;
  opening: number;
  debit: number;
  credit: number;
  closing: number;
  lines: LedgerLine[];
};

export const TYPE_LABEL: Record<AccountType, string> = {
  asset: 'Assets',
  liability: 'Liabilities',
  equity: 'Equity',
  income: 'Income',
  expense: 'Expenses',
};
export const KIND_LABEL: Record<Journal['kind'], string> = { auto: 'Automatic', manual: 'Manual', reversal: 'Reversal', opening: 'Opening balance' };

export const money = (v: number | null | undefined) => Number(v || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const amount = (v: number) => (Math.abs(v) < 0.005 ? '' : money(v));
/** Balance as "1,000.00 Dr" / "250.00 Cr". */
export const drcr = (v: number) => (Math.abs(v) < 0.005 ? '0.00' : `${money(Math.abs(v))} ${v > 0 ? 'Dr' : 'Cr'}`);
export const nice = (s?: string | null) => (s ? new Date(`${s.slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
export const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const errorText = (e: unknown, fallback: string) => {
  const d = (e as { response?: { data?: { message?: string; errors?: Record<string, string[]> } } })?.response?.data;
  return (d?.errors && Object.values(d.errors)[0]?.[0]) || d?.message || fallback;
};

export const btn = 'rounded-md border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50';
export const btnDark = 'rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-50';
export const input = 'block w-full rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-sm text-stone-900 focus:border-stone-500 focus:outline-none';
export const label = 'text-xs font-medium text-stone-600';

export function Modal({ title, subtitle, onClose, children, wide, footer }: { title: string; subtitle?: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean; footer?: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/40 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" className={`flex max-h-[88vh] w-full flex-col rounded-lg bg-white shadow-xl ${wide ? 'max-w-5xl' : 'max-w-2xl'}`} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-4 border-b border-stone-200 px-6 py-4">
          <div>
            <h2 className="text-base font-semibold text-stone-900">{title}</h2>
            {subtitle && <div className="mt-0.5 text-xs text-stone-500">{subtitle}</div>}
          </div>
          <button type="button" onClick={onClose} className="rounded-md px-2 py-1 text-sm text-stone-500 hover:bg-stone-100 hover:text-stone-800">
            Close
          </button>
        </div>
        <div className="overflow-y-auto px-6 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-stone-200 px-6 py-3">{footer}</div>}
      </div>
    </div>
  );
}
