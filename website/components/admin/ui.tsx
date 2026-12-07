import type { ReactNode } from 'react';
import { BILLING_LABEL, STATUS_LABEL, type BillingStatus, type TenantStatus } from '@/lib/admin';

/** Small building blocks for the super admin dashboard. */

const tones = {
  green: 'bg-green-soft text-green',
  gold: 'bg-gold-soft text-gold-ink',
  red: 'bg-red-50 text-red-700',
  grey: 'bg-surface text-muted',
  blue: 'bg-sky-50 text-sky-800',
} as const;

export function Badge({ tone = 'grey', children }: { tone?: keyof typeof tones; children: ReactNode }) {
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${tones[tone]}`}>{children}</span>;
}

export function StatusBadge({ status }: { status: TenantStatus }) {
  const tone = status === 'active' ? 'green' : status === 'suspended' || status === 'failed' ? 'red' : status === 'awaiting_card' ? 'grey' : 'blue';
  return <Badge tone={tone}>{STATUS_LABEL[status] ?? status}</Badge>;
}

export function BillingBadge({ status }: { status: BillingStatus | null }) {
  if (!status) return <Badge>—</Badge>;
  const tone = status === 'active' ? 'green' : status === 'licensed' ? 'blue' : status === 'trialing' ? 'gold' : status === 'past_due' ? 'red' : 'grey';
  return <Badge tone={tone}>{BILLING_LABEL[status] ?? status}</Badge>;
}

export function Panel({ title, action, children, className = '' }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-line bg-white p-4 sm:p-5 ${className}`}>
      {(title || action) && (
        <div className="mb-3 flex items-center justify-between gap-3">
          {title && <h2 className="text-base font-bold text-ink">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'red' | 'green' }) {
  return (
    <div className="rounded-2xl border border-line bg-white p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</p>
      <p className={`mt-1 text-2xl font-extrabold tracking-tight ${tone === 'red' ? 'text-red-700' : tone === 'green' ? 'text-green' : 'text-ink'}`}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
    </div>
  );
}

export function Notice({ tone, children }: { tone: 'ok' | 'error'; children: ReactNode }) {
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`rounded-xl px-4 py-3 text-sm ${tone === 'error' ? 'bg-red-50 text-red-800' : 'bg-green-soft text-green'}`}>
      {children}
    </div>
  );
}

export const inputCls = 'w-full rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink outline-none focus:border-green focus:ring-2 focus:ring-green-soft';
export const btnCls = 'inline-flex items-center justify-center rounded-full px-4 py-2 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-50';
export const btnPrimary = `${btnCls} bg-gold text-ink hover:bg-gold-hover`;
export const btnOutline = `${btnCls} border border-line bg-white text-ink hover:border-faint`;
export const btnDanger = `${btnCls} border border-red-200 bg-white text-red-700 hover:bg-red-50`;
