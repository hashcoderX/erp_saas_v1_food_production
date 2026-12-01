'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';

/*
 * Shared look for the production pages: plain stone surfaces, one accent colour,
 * no gradients, blur or heavy shadows. Same visual language as the Production overview.
 */

export const ui = {
  page: 'min-h-screen bg-stone-50 text-stone-900',
  main: 'w-full space-y-6 px-4 py-6 sm:px-6 lg:px-8',
  panel: 'rounded-lg border border-stone-200 bg-white',
  panelHead: 'flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 px-5 py-3',
  panelTitle: 'text-sm font-semibold text-stone-900',
  panelHint: 'text-xs text-stone-500',
  panelBody: 'p-5',
  label: 'mb-1 block text-xs font-medium text-stone-600',
  input:
    'w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder-stone-400 outline-none transition focus:border-stone-500 focus:ring-2 focus:ring-emerald-600/20 disabled:cursor-not-allowed disabled:bg-stone-100',
  primary:
    'inline-flex items-center justify-center gap-1.5 rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-stone-700 disabled:cursor-not-allowed disabled:opacity-50',
  secondary:
    'inline-flex items-center justify-center gap-1.5 rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 transition-colors hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50',
  small:
    'inline-flex items-center justify-center gap-1 rounded-md border border-stone-300 bg-white px-2.5 py-1 text-xs font-medium text-stone-700 transition-colors hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50',
  smallDark:
    'inline-flex items-center justify-center gap-1 rounded-md bg-stone-900 px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-stone-700 disabled:cursor-not-allowed disabled:opacity-50',
  danger:
    'inline-flex items-center justify-center gap-1 rounded-md border border-rose-200 bg-white px-2.5 py-1 text-xs font-medium text-rose-700 transition-colors hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50',
  th: 'px-4 py-2.5 text-left text-xs font-medium text-stone-500',
  thRight: 'px-4 py-2.5 text-right text-xs font-medium text-stone-500',
  td: 'px-4 py-2.5 text-sm text-stone-700',
  tdRight: 'px-4 py-2.5 text-right text-sm tabular-nums text-stone-700',
  tableHead: 'border-b border-stone-200 bg-stone-50',
  tableBody: 'divide-y divide-stone-100',
  row: 'hover:bg-stone-50',
  overlay: 'fixed inset-0 z-50 flex items-center justify-center bg-stone-900/50 p-4',
  modal: 'w-full rounded-lg border border-stone-200 bg-white shadow-xl',
  modalHead: 'flex items-center justify-between gap-3 border-b border-stone-200 px-5 py-4',
  modalFoot: 'flex flex-wrap items-center justify-end gap-2 border-t border-stone-200 bg-stone-50 px-5 py-3',
};

type Tone = 'neutral' | 'green' | 'amber' | 'red' | 'blue';

const toneClass: Record<Tone, string> = {
  neutral: 'bg-stone-100 text-stone-700',
  green: 'bg-emerald-50 text-emerald-700',
  amber: 'bg-amber-50 text-amber-800',
  red: 'bg-rose-50 text-rose-700',
  blue: 'bg-sky-50 text-sky-800',
};

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`inline-flex items-center rounded px-1.5 py-0.5 text-xs font-medium capitalize ${toneClass[tone]}`}>{children}</span>;
}

/** Status words used across production, mapped to a small set of tones. */
export function statusTone(status?: string | null): Tone {
  const s = String(status || '').toLowerCase();
  if (['completed', 'approved', 'passed', 'pass', 'packed', 'dispatched', 'active', 'synced'].includes(s)) return 'green';
  if (['in_progress', 'started', 'hold', 'on_hold', 'pending', 'draft', 'scheduled'].includes(s)) return 'amber';
  if (['cancelled', 'rejected', 'failed', 'fail', 'inactive'].includes(s)) return 'red';
  if (['order_created', 'planned', 'ready'].includes(s)) return 'blue';
  return 'neutral';
}

export const readable = (value?: string | null) => String(value || '').replace(/_/g, ' ');

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4 border-b border-stone-200 pb-5">
      <div>
        <Link href="/dashboard/production" className="text-xs font-medium text-stone-500 hover:text-stone-800">
          ← Production
        </Link>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-stone-900">{title}</h1>
        <p className="mt-1 max-w-2xl text-sm text-stone-500">{description}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {actions}
      </div>
    </header>
  );
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="bg-white px-4 py-3">
      <dt className="text-xs text-stone-500">{label}</dt>
      <dd className="mt-1 text-xl font-semibold tabular-nums text-stone-900">{value}</dd>
      {hint && <dd className="mt-0.5 text-xs text-stone-500">{hint}</dd>}
    </div>
  );
}

/** A row of figures separated by hairlines. */
export function StatRow({ children, onHide }: { children: ReactNode; onHide?: () => void }) {
  return (
    <div className="relative">
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-stone-200 bg-stone-200 lg:grid-cols-4">{children}</dl>
      {onHide && <HideButton onClick={onHide} label="Hide these figures" className="absolute -top-2 -right-2" />}
    </div>
  );
}

export function Notice({ tone, children, onClose }: { tone: 'success' | 'error' | 'info'; children: ReactNode; onClose?: () => void }) {
  const cls =
    tone === 'success'
      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
      : tone === 'error'
        ? 'border-rose-200 bg-rose-50 text-rose-800'
        : 'border-stone-200 bg-white text-stone-700';
  return (
    <div className={`flex items-start justify-between gap-3 rounded-md border px-4 py-2.5 text-sm ${cls}`} role={tone === 'error' ? 'alert' : 'status'}>
      <div>{children}</div>
      {onClose && (
        <button type="button" onClick={onClose} className="opacity-60 hover:opacity-100" aria-label="Dismiss">
          ✕
        </button>
      )}
    </div>
  );
}

/**
 * Result of a save or action, shown as a dialog so it is not missed.
 * Error wins when both are set. Closes with OK, Esc or a click outside.
 */
export function ResultModal({
  success,
  error,
  onClose,
}: {
  success?: string;
  error?: string;
  onClose: () => void;
}) {
  const text = error || success;
  if (!text) return null;
  const isError = Boolean(error);
  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-stone-900/50 p-4"
      role={isError ? 'alertdialog' : 'dialog'}
      aria-modal="true"
      aria-labelledby="result-modal-title"
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
    >
      <div className="absolute inset-0" onClick={onClose} />
      <div className={`${ui.modal} relative max-w-md`}>
        <div className="flex items-start gap-4 px-5 py-5">
          <span
            aria-hidden="true"
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${isError ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'}`}
          >
            {isError ? (
              <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v4m0 4h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
              </svg>
            ) : (
              <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="m5 13 4 4L19 7" />
              </svg>
            )}
          </span>
          <div className="min-w-0">
            <h3 id="result-modal-title" className={`text-base font-semibold ${isError ? 'text-rose-800' : 'text-stone-900'}`}>
              {isError ? 'Something went wrong' : 'Done'}
            </h3>
            <p className="mt-1 whitespace-pre-line text-sm text-stone-600">{text}</p>
          </div>
        </div>
        <div className={ui.modalFoot}>
          <button type="button" onClick={onClose} className={ui.primary} autoFocus>
            OK
          </button>
        </div>
      </div>
    </div>
  );
}

/** Small ✕ used to hide a section (widget visibility). */
export function HideButton({ onClick, label = 'Hide this section', className = '' }: { onClick: () => void; label?: string; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className={`inline-flex h-6 w-6 items-center justify-center rounded-md border border-stone-200 bg-white text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700 ${className}`}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3 w-3" aria-hidden="true">
        <path strokeLinecap="round" d="M6 6l12 12M18 6L6 18" />
      </svg>
    </button>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="px-5 py-8 text-center text-sm text-stone-500">{children}</p>;
}

/** Super-admin confirmation used by the widget-visibility controls on every production page. */
export function SuperAdminModal({
  mode,
  email,
  password,
  onEmail,
  onPassword,
  loading,
  hiddenItems,
  showList,
  restoringKey,
  onRestoreOne,
  onShowList,
  onCancel,
  onConfirm,
}: {
  mode: 'apply' | 'restore' | 'unlock';
  email: string;
  password: string;
  onEmail: (v: string) => void;
  onPassword: (v: string) => void;
  loading: boolean;
  hiddenItems: { id: string; name: string }[];
  showList: boolean;
  restoringKey: string | null;
  onRestoreOne: (id: string) => void;
  onShowList: () => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-stone-900/50 p-4" role="dialog" aria-modal="true">
      <div className={`${ui.modal} max-w-lg`}>
        <div className={ui.modalHead}>
          <h3 className="text-base font-semibold">
            {mode === 'unlock' ? 'Unlock section controls' : mode === 'restore' ? 'Restore hidden sections' : 'Confirm section changes'}
          </h3>
        </div>
        <div className="space-y-4 px-5 py-4">
          <p className="text-sm text-stone-600">A Super Admin must confirm this change.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <input type="email" value={email} onChange={(e) => onEmail(e.target.value)} placeholder="Super Admin email" className={ui.input} />
            <input type="password" value={password} onChange={(e) => onPassword(e.target.value)} placeholder="Super Admin password" className={ui.input} />
          </div>
          {mode === 'restore' && showList && (
            <ul className="max-h-48 divide-y divide-stone-100 overflow-y-auto rounded-md border border-stone-200">
              {hiddenItems.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                  <span className="text-stone-700">{item.name}</span>
                  <button type="button" onClick={() => onRestoreOne(item.id)} disabled={restoringKey === item.id} className={ui.smallDark}>
                    {restoringKey === item.id ? 'Restoring…' : 'Restore'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className={ui.modalFoot}>
          <button type="button" onClick={onCancel} className={ui.secondary} disabled={loading}>
            Cancel
          </button>
          {mode === 'restore' && (
            <button type="button" onClick={onShowList} className={ui.secondary} disabled={loading}>
              Show hidden sections
            </button>
          )}
          <button type="button" onClick={onConfirm} className={ui.primary} disabled={loading}>
            {loading ? 'Working…' : mode === 'unlock' ? 'Unlock' : mode === 'restore' ? 'Restore' : 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  );
}
