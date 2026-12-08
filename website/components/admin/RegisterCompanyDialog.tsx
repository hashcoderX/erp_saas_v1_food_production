'use client';

import Link from 'next/link';
import { useState, type FormEvent, type ReactNode } from 'react';
import { AdminError, adminApi, fmtDate, fmtMoney, type NewCompany, type TenantDetail } from '@/lib/admin';
import { industries } from '@/lib/content';
import { btnOutline, btnPrimary, inputCls, Notice } from '@/components/admin/ui';
import { Field, Modal, type PlanOption } from '@/components/admin/CompanyDialogs';

type Done = { tenant: TenantDetail; password: string | null; message: string };

/**
 * Register a company by hand (Companies → "Register company"): for customers who pay by bank transfer or cash,
 * demos and partners. No card is saved and nothing is charged; the company works on a licence. Its system is set up
 * straight away and the owner gets the welcome email. The result shows the sign-in details to pass on.
 */
export default function RegisterCompanyDialog({ plans, onClose, onDone }: { plans: PlanOption[]; onClose: () => void; onDone: (tenant: TenantDetail, message: string) => void }) {
  const [done, setDone] = useState<Done | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <Modal title={done ? `Registered · ${done.tenant.company_name}` : 'Register a company by hand'} onClose={busy ? () => undefined : onClose}>
      {done ? (
        <Registered done={done} onClose={onClose} />
      ) : (
        <RegisterForm
          plans={plans}
          busy={busy}
          setBusy={setBusy}
          onClose={onClose}
          onRegistered={(d) => {
            setDone(d);
            onDone(d.tenant, d.message);
          }}
        />
      )}
    </Modal>
  );
}

function RegisterForm({
  plans,
  busy,
  setBusy,
  onClose,
  onRegistered,
}: {
  plans: PlanOption[];
  busy: boolean;
  setBusy: (b: boolean) => void;
  onClose: () => void;
  onRegistered: (d: Done) => void;
}) {
  const offered = plans.filter((p) => p.is_active !== false);
  const today = ymd(new Date());
  const [f, setF] = useState({ company_name: '', industry: '', owner_name: '', email: '', phone: '', password: '', plan: '', notes: '' });
  const [withFree, setWithFree] = useState(false);
  const [freeFrom, setFreeFrom] = useState(today);
  const [freeUntil, setFreeUntil] = useState(plusDays(14));
  const [expires, setExpires] = useState(plusMonths(12));
  const [error, setError] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});

  const set = (k: keyof typeof f, v: string) => setF((s) => ({ ...s, [k]: v }));

  const problem =
    !expires || expires <= today
      ? 'The licence must expire after today.'
      : withFree && (!freeFrom || !freeUntil)
        ? 'Choose both days of the free period.'
        : withFree && freeUntil < freeFrom
          ? 'The free period must end on or after its first day.'
          : withFree && freeUntil < today
            ? 'The free period cannot end in the past.'
            : withFree && expires < freeUntil
              ? 'The licence must not expire before the free period ends.'
              : '';

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (problem) return;
    const body: NewCompany = {
      company_name: f.company_name.trim(),
      owner_name: f.owner_name.trim(),
      email: f.email.trim(),
      license_expires_at: expires,
      ...(f.industry.trim() ? { industry: f.industry.trim() } : {}),
      ...(f.phone.trim() ? { phone: f.phone.trim() } : {}),
      ...(f.password ? { password: f.password } : {}),
      ...(f.plan ? { plan: f.plan } : {}),
      ...(f.notes.trim() ? { notes: f.notes.trim() } : {}),
      ...(withFree ? { free_from: freeFrom, free_until: freeUntil } : {}),
    };
    const summary = `${withFree ? `free from ${freeFrom} to ${freeUntil}, ` : ''}licence until ${expires}`;
    if (!window.confirm(`Register ${body.company_name} by hand (${summary})? Its system will be set up now. No card is saved and nothing is charged.`)) return;

    setBusy(true);
    setError('');
    setFields({});
    try {
      onRegistered(await adminApi.createTenant(body));
    } catch (err) {
      setError((err as Error).message);
      if (err instanceof AdminError) setFields(err.fields);
    } finally {
      setBusy(false);
    }
  }

  const fieldError = (k: string) => fields[k] && <span className="text-xs font-normal text-red-700">{fields[k]}</span>;

  return (
    <form onSubmit={submit} className="grid gap-4">
      <p className="rounded-xl bg-surface px-3 py-2 text-xs text-muted">
        For customers who pay by bank transfer or cash, demos and partners. No card and no payment: the company works on a licence, and you record payments on
        its page when they come in.
      </p>
      {error && <Notice tone="error">{error}</Notice>}

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Company name *">
          <input required minLength={2} maxLength={120} value={f.company_name} onChange={(e) => set('company_name', e.target.value)} className={inputCls} />
          {fieldError('company_name')}
        </Field>
        <Field label="Industry">
          <input list="register-industries" maxLength={100} value={f.industry} onChange={(e) => set('industry', e.target.value)} className={inputCls} placeholder="Choose or type" />
          <datalist id="register-industries">
            {industries.items.map((i) => (
              <option key={i.name} value={i.name} />
            ))}
          </datalist>
        </Field>
        <Field label="Owner name *">
          <input required minLength={2} maxLength={100} value={f.owner_name} onChange={(e) => set('owner_name', e.target.value)} className={inputCls} />
          {fieldError('owner_name')}
        </Field>
        <Field label="Owner email * (sign-in)">
          <input required type="email" maxLength={150} value={f.email} onChange={(e) => set('email', e.target.value)} className={inputCls} />
          {fieldError('email')}
        </Field>
        <Field label="Phone">
          <input type="tel" value={f.phone} onChange={(e) => set('phone', e.target.value)} className={inputCls} placeholder="077 123 4567" />
          {fieldError('phone')}
        </Field>
        <Field label="Password (blank: we make one)">
          <input
            type="text"
            autoComplete="new-password"
            minLength={10}
            maxLength={100}
            value={f.password}
            onChange={(e) => set('password', e.target.value)}
            className={inputCls}
            placeholder="10+ characters, letters and numbers"
          />
          {fieldError('password')}
        </Field>
        <Field label="Plan (features)">
          <select value={f.plan} onChange={(e) => set('plan', e.target.value)} className={inputCls}>
            <option value="">Default plan</option>
            {offered.map((p) => (
              <option key={p.code} value={p.code}>
                {p.name} · {fmtMoney(p.price, p.currency)} / {p.interval_days} days
              </option>
            ))}
          </select>
          {fieldError('plan')}
        </Field>
      </div>

      <fieldset className="grid gap-3 rounded-xl border border-line p-3">
        <legend className="px-1 text-xs font-bold tracking-wide text-muted uppercase">Licence</legend>
        <label className="flex items-center gap-2 text-sm font-medium text-ink">
          <input type="checkbox" checked={withFree} onChange={(e) => setWithFree(e.target.checked)} />
          Give a free period
        </label>
        {withFree && (
          <Row label="Free period (from – to)">
            <input type="date" value={freeFrom} onChange={(e) => setFreeFrom(e.target.value)} className={`${inputCls} w-auto`} aria-label="Free period starts" />
            <span className="text-sm text-muted">to</span>
            <input type="date" value={freeUntil} min={today} onChange={(e) => setFreeUntil(e.target.value)} className={`${inputCls} w-auto`} aria-label="Free period ends" />
          </Row>
        )}
        <Row label="Licence expires on">
          <input type="date" value={expires} min={plusDays(1)} onChange={(e) => setExpires(e.target.value)} className={`${inputCls} w-auto`} aria-label="Licence expires on" />
          {[1, 3, 6, 12].map((m) => (
            <button key={m} type="button" className="rounded-lg border border-line px-2 py-1 text-xs font-semibold text-muted hover:text-ink" onClick={() => setExpires(plusMonths(m))}>
              {m === 12 ? '1 year' : `${m} mo`}
            </button>
          ))}
        </Row>
        {fieldError('license_expires_at')}
        {fieldError('free_until')}
      </fieldset>

      <Field label="Notes (only the platform team sees these)">
        <textarea rows={2} maxLength={2000} value={f.notes} onChange={(e) => set('notes', e.target.value)} className={inputCls} placeholder="e.g. Paid by bank transfer, ref 12345" />
      </Field>

      {problem && <p className="text-sm text-red-700">{problem}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className={btnOutline} onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button type="submit" className={btnPrimary} disabled={busy || !!problem}>
          {busy ? 'Registering…' : 'Register and set up'}
        </button>
      </div>
    </form>
  );
}

/** What to pass on to the owner. The made password is shown only here, once. */
function Registered({ done, onClose }: { done: Done; onClose: () => void }) {
  const t = done.tenant;
  return (
    <div className="grid gap-4">
      <Notice tone="ok">The company system is being set up now (under a minute). A welcome email goes to the owner when it is ready.</Notice>
      <dl className="grid gap-2 text-sm">
        <Detail label="Sign-in address">
          <Copyable value={t.url} />
        </Detail>
        <Detail label="Email">{t.owner_email}</Detail>
        <Detail label="Password">{done.password ? <Copyable value={done.password} /> : <span className="text-muted">The one you chose</span>}</Detail>
        {t.license && (
          <Detail label="Licence key">
            <Copyable value={t.license.key} />
          </Detail>
        )}
        <Detail label="Licence until">{fmtDate(t.license?.expires_at)}</Detail>
        {t.trial_ends_at && <Detail label="Free until">{fmtDate(t.trial_ends_at)}</Detail>}
      </dl>
      {done.password && (
        <p className="rounded-xl bg-gold-soft px-3 py-2 text-xs text-gold-ink">
          Copy the password now and give it to the owner. It is not shown again and is not in the welcome email. The owner can change it after signing in.
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" className={btnOutline} onClick={onClose}>
          Close
        </button>
        <Link href={`/admin/companies/${t.code}`} className={btnPrimary}>
          Open company
        </Link>
      </div>
    </div>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[120px_1fr] items-center gap-3">
      <dt className="text-muted">{label}</dt>
      <dd className="font-semibold text-ink">{children}</dd>
    </div>
  );
}

function Copyable({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <code className="rounded-lg bg-surface px-2 py-1 font-mono text-sm break-all">{value}</code>
      <button
        type="button"
        className="rounded-lg border border-line px-2 py-0.5 text-xs font-semibold text-muted hover:text-ink"
        onClick={() =>
          void navigator.clipboard?.writeText(value).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          })
        }
      >
        {copied ? 'Copied' : 'Copy'}
      </button>
    </span>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1">
      <span className="text-xs font-semibold text-muted">{label}</span>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function plusDays(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return ymd(d);
}

function plusMonths(months: number): string {
  const d = new Date();
  d.setMonth(d.getMonth() + months);
  return ymd(d);
}
