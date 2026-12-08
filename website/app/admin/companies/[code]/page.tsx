'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { adminApi, fmtDate, fmtMoney, type TenantAction, type TenantDetail } from '@/lib/admin';
import { Badge, BillingBadge, btnDanger, btnOutline, btnPrimary, inputCls, Notice, Panel, StatusBadge } from '@/components/admin/ui';
import Skeleton from '@/components/ui/Skeleton';
import CompanyDialog, { type DialogKind, type PlanOption } from '@/components/admin/CompanyDialogs';

type Run = (body: TenantAction, confirmText?: string) => Promise<boolean>;

const ACTION_LABEL: Record<string, string> = {
  'tenant.create': 'Registered by hand',
  'tenant.activate': 'Activated by hand',
  'tenant.license': 'Licence set',
  'tenant.suspend': 'Suspended',
  'tenant.reactivate': 'Reactivated',
  'tenant.extend_trial': 'Trial extended',
  'tenant.grant_days': 'Free days added',
  'tenant.change_plan': 'Plan changed',
  'tenant.set_features': 'Features changed',
  'tenant.retry_charge': 'Charge retried',
  'tenant.cancel_subscription': 'Subscription cancelled',
  'tenant.resume_subscription': 'Subscription resumed',
  'tenant.retry_setup': 'Setup retried',
  'tenant.notes': 'Notes edited',
  'tenant.record_payment': 'Payment recorded',
  'tenant.upgrade': 'Upgraded',
};

export default function CompanyPage() {
  const { code } = useParams<{ code: string }>();
  const [tenant, setTenant] = useState<TenantDetail | null>(null);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState('');
  const [dialog, setDialog] = useState<DialogKind | null>(null);

  useEffect(() => {
    let active = true;
    adminApi.tenant(code).then(
      (t) => active && setTenant(t),
      (e: Error) => active && setError(e.message)
    );
    return () => {
      active = false;
    };
  }, [code]);

  const run: Run = async (body, confirmText) => {
    if (confirmText && !window.confirm(confirmText)) return false;
    setBusy(body.action);
    setFlash(null);
    try {
      const r = await adminApi.act(code, body);
      setTenant(r.tenant);
      setFlash({ tone: 'ok', text: r.message });
      return true;
    } catch (e) {
      setFlash({ tone: 'error', text: (e as Error).message });
      return false;
    } finally {
      setBusy('');
    }
  };

  if (error) {
    return (
      <div className="grid gap-4">
        <Notice tone="error">{error}</Notice>
        <Link href="/admin/companies" className="text-sm font-semibold text-green hover:underline">
          Back to companies
        </Link>
      </div>
    );
  }
  if (!tenant) {
    return (
      <div className="grid gap-4" aria-busy="true">
        <Skeleton className="h-10 w-72" />
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-72 rounded-2xl" />
          <Skeleton className="h-72 rounded-2xl" />
        </div>
      </div>
    );
  }

  const t = tenant;
  const live = t.status === 'active' || t.status === 'suspended';
  // Offered plans, plus the company's own plan if it is hidden (so its price is known).
  const plans: PlanOption[] = t.plans.some((p) => p.code === t.plan)
    ? t.plans
    : [...t.plans, { code: t.plan, name: t.plan_name, price: t.pricing.amount, currency: t.pricing.currency, interval_days: t.pricing.interval_days, is_active: false }];

  return (
    <div className="grid gap-5">
      <div>
        <Link href="/admin/companies" className="text-sm font-semibold text-muted hover:text-ink">
          ← Companies
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-extrabold tracking-tight text-ink">{t.company_name}</h1>
          <StatusBadge status={t.status} />
          <BillingBadge status={t.billing_status} />
          {!t.can_work && t.status === 'active' && <Badge tone="red">View only</Badge>}
        </div>
        <p className="mt-1 text-sm text-muted">
          <span className="font-mono">{t.code}</span>
          {t.status === 'active' || t.status === 'suspended' ? (
            <>
              {' · '}
              <a href={t.url} target="_blank" rel="noreferrer" className="font-semibold text-green hover:underline">
                {t.url.replace(/^https?:\/\//, '')}
              </a>
            </>
          ) : null}
        </p>
      </div>

      {flash && <Notice tone={flash.tone}>{flash.text}</Notice>}

      {live && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btnPrimary} disabled={!!busy} onClick={() => setDialog('upgrade')}>
            {t.billing_status === 'trialing' ? 'Upgrade to Pro' : 'Upgrade plan'}
          </button>
          <button type="button" className={btnOutline} disabled={!!busy} onClick={() => setDialog('plan')}>
            Change plan
          </button>
          <button type="button" className={btnOutline} disabled={!!busy} onClick={() => setDialog('payment')}>
            Add payment
          </button>
        </div>
      )}

      {dialog && (
        <CompanyDialog
          kind={dialog}
          company={t}
          plans={plans}
          onClose={() => setDialog(null)}
          onDone={(next, message) => {
            setTenant(next);
            setFlash({ tone: 'ok', text: message });
          }}
        />
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Subscription t={t} run={run} busy={busy} />
        <div className="grid content-start gap-5">
          <Access t={t} run={run} busy={busy} />
          {(t.status === 'active' || t.status === 'suspended') && <License key={`${t.license?.key}${t.license?.expires_at}${t.trial_ends_at}`} t={t} run={run} busy={busy} />}
          <Owner t={t} />
        </div>
      </div>

      <Features key={JSON.stringify(t.feature_overrides) + t.plan} t={t} run={run} busy={busy} />

      <div className="grid gap-5 lg:grid-cols-2">
        <Payments t={t} onAdd={live ? () => setDialog('payment') : undefined} />
        <div className="grid content-start gap-5">
          <Notes key={t.admin_notes ?? ''} t={t} run={run} busy={busy} />
          <History t={t} />
        </div>
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-1.5 text-sm">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right font-medium text-ink">{children}</dd>
    </div>
  );
}

function Subscription({ t, run, busy }: { t: TenantDetail; run: Run; busy: string }) {
  const [trialDays, setTrialDays] = useState(7);
  const [freeDays, setFreeDays] = useState(7);
  const [reason, setReason] = useState('');
  const [plan, setPlan] = useState(t.plan);
  const live = t.status === 'active' || t.status === 'suspended';

  return (
    <Panel title="Subscription">
      <dl className="divide-y divide-line">
        <Row label="Plan">
          <span className="capitalize">{t.plans.find((p) => p.code === t.plan)?.name ?? t.plan}</span> · {fmtMoney(t.pricing.amount, t.pricing.currency)} every {t.pricing.interval_days} days
        </Row>
        {t.billing_status === 'trialing' && <Row label="Free trial ends">{fmtDate(t.trial_ends_at, true)}</Row>}
        {t.billing_status === 'licensed' && t.trial_ends_at && (
          <Row label="Free period">
            {t.trial_starts_at ? `${fmtDate(t.trial_starts_at)} – ` : 'until '}
            {fmtDate(t.trial_ends_at)}
          </Row>
        )}
        {t.license && (
          <Row label="Licence expires">
            {fmtDate(t.license.expires_at)}
          </Row>
        )}
        {t.paid_until && <Row label="Paid until">{fmtDate(t.paid_until, true)}</Row>}
        <Row label="Next charge">{t.next_charge_at ? fmtDate(t.next_charge_at, true) : 'None'}</Row>
        <Row label="Can work until">{fmtDate(t.access_until, true)}</Row>
        <Row label="Card">{t.card ? `${t.card.brand ?? 'Card'} ${t.card.masked}${t.card.expiry ? ` · exp ${t.card.expiry}` : ''}` : 'No card'}</Row>
        {t.charge_attempts > 0 && <Row label="Failed attempts">{t.charge_attempts}</Row>}
      </dl>
      {t.last_charge_error && (
        <p className="mt-2 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">
          Last charge: {t.last_charge_error}
        </p>
      )}

      {live && (
        <div className="mt-4 grid gap-4 border-t border-line pt-4">
          {t.billing_status === 'trialing' && (
            <ActionRow label="Extend the free trial (days)">
              <input type="number" min={1} max={90} value={trialDays} onChange={(e) => setTrialDays(Number(e.target.value))} className={`${inputCls} w-24`} aria-label="Trial days" />
              <button type="button" className={btnOutline} disabled={!!busy || trialDays < 1} onClick={() => void run({ action: 'extend_trial', days: trialDays })}>
                {busy === 'extend_trial' ? 'Saving…' : 'Extend trial'}
              </button>
            </ActionRow>
          )}

          <ActionRow label="Give free days (no charge until they are used)">
            <input type="number" min={1} max={365} value={freeDays} onChange={(e) => setFreeDays(Number(e.target.value))} className={`${inputCls} w-24`} aria-label="Free days" />
            <input type="text" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (optional)" className={`${inputCls} min-w-0 flex-1`} maxLength={255} />
            <button
              type="button"
              className={btnOutline}
              disabled={!!busy || freeDays < 1}
              onClick={() => void run({ action: 'grant_days', days: freeDays, reason: reason.trim() || undefined }, `Give ${t.company_name} ${freeDays} free days?`)}
            >
              {busy === 'grant_days' ? 'Saving…' : 'Add days'}
            </button>
          </ActionRow>

          {t.plans.length > 0 && (
            <ActionRow label="Plan">
              <select value={plan} onChange={(e) => setPlan(e.target.value)} className={`${inputCls} min-w-0 flex-1`} aria-label="Plan">
                {t.plans.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.name} · {fmtMoney(p.price, p.currency)} / {p.interval_days} days
                  </option>
                ))}
              </select>
              <button type="button" className={btnOutline} disabled={!!busy || plan === t.plan} onClick={() => void run({ action: 'change_plan', plan })}>
                {busy === 'change_plan' ? 'Saving…' : 'Change plan'}
              </button>
            </ActionRow>
          )}

          <div className="flex flex-wrap gap-2">
            {t.card && t.status === 'active' && (t.billing_status === 'past_due' || t.charge_attempts > 0) && (
              <button
                type="button"
                className={btnPrimary}
                disabled={!!busy}
                onClick={() => void run({ action: 'retry_charge' }, `Charge ${fmtMoney(t.pricing.amount, t.pricing.currency)} to the saved card now?`)}
              >
                {busy === 'retry_charge' ? 'Charging…' : 'Charge card now'}
              </button>
            )}
            {t.billing_status === 'canceled' ? (
              t.card && (
                <button type="button" className={btnOutline} disabled={!!busy} onClick={() => void run({ action: 'resume_subscription' })}>
                  {busy === 'resume_subscription' ? 'Saving…' : 'Resume subscription'}
                </button>
              )
            ) : (
              <button
                type="button"
                className={btnDanger}
                disabled={!!busy}
                onClick={() =>
                  void run(
                    { action: 'cancel_subscription' },
                    `Cancel ${t.company_name}'s subscription? There will be no more charges; the company becomes view-only when its paid time ends.`
                  )
                }
              >
                {busy === 'cancel_subscription' ? 'Saving…' : 'Cancel subscription'}
              </button>
            )}
          </div>
        </div>
      )}
    </Panel>
  );
}

function ActionRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <p className="text-xs font-semibold text-muted">{label}</p>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

function Access({ t, run, busy }: { t: TenantDetail; run: Run; busy: string }) {
  const [reason, setReason] = useState('');

  return (
    <Panel title="Access">
      {t.status === 'active' && (
        <div className="grid gap-2">
          <p className="text-sm text-muted">Suspending stops every user of this company from using the system at once. Their data is kept.</p>
          <div className="flex flex-wrap gap-2">
            <input type="text" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (required)" className={`${inputCls} min-w-0 flex-1`} maxLength={255} aria-label="Reason" />
            <button
              type="button"
              className={btnDanger}
              disabled={!!busy || !reason.trim()}
              onClick={() => void run({ action: 'suspend', reason: reason.trim() }, `Suspend ${t.company_name}? Its users will be locked out.`).then((ok) => ok && setReason(''))}
            >
              {busy === 'suspend' ? 'Suspending…' : 'Suspend'}
            </button>
          </div>
        </div>
      )}
      {t.status === 'suspended' && (
        <div className="grid gap-3">
          <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">Suspended: {t.suspended_reason || 'no reason given'}</p>
          <button type="button" className={`${btnPrimary} justify-self-start`} disabled={!!busy} onClick={() => void run({ action: 'reactivate' })}>
            {busy === 'reactivate' ? 'Saving…' : 'Reactivate'}
          </button>
        </div>
      )}
      {t.status === 'failed' && (
        <div className="grid gap-3">
          <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">Setup failed: {t.failure_reason || 'unknown error'}</p>
          <button type="button" className={`${btnPrimary} justify-self-start`} disabled={!!busy} onClick={() => void run({ action: 'retry_setup' })}>
            {busy === 'retry_setup' ? 'Starting…' : 'Retry setup'}
          </button>
        </div>
      )}
      {t.status === 'awaiting_card' && (
        <div className="grid gap-3">
          <p className="text-sm text-muted">
            The owner registered but has not saved a card yet. No database has been made. You can activate the company by hand: choose its free period and the
            date its licence expires. A licence key is generated, the system is set up, and the card is never charged.
          </p>
          <LicenseForm t={t} run={run} busy={busy} mode="activate" />
        </div>
      )}
      {(t.status === 'pending' || t.status === 'provisioning') && <p className="text-sm text-muted">The company database is being set up. This takes under a minute.</p>}
    </Panel>
  );
}

/** A date as YYYY-MM-DD in the browser's time zone (what <input type="date"> uses). */
function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function plusDays(days: number, from = new Date()): string {
  const d = new Date(from);
  d.setDate(d.getDate() + days);
  return ymd(d);
}

function plusMonths(months: number, from = new Date()): string {
  const d = new Date(from);
  d.setMonth(d.getMonth() + months);
  return ymd(d);
}

/** Free period and licence expiry: used to activate a company by hand, and to set or renew a live company's licence. */
function LicenseForm({ t, run, busy, mode }: { t: TenantDetail; run: Run; busy: string; mode: 'activate' | 'license' }) {
  const today = ymd(new Date());
  const existingFreeEnd = t.trial_ends_at && new Date(t.trial_ends_at) > new Date() ? ymd(new Date(t.trial_ends_at)) : '';
  const [withFree, setWithFree] = useState(mode === 'activate');
  const [freeFrom, setFreeFrom] = useState(today);
  const [freeUntil, setFreeUntil] = useState(existingFreeEnd || plusDays(14));
  const [expires, setExpires] = useState(t.license?.expires_at && new Date(t.license.expires_at) > new Date() ? ymd(new Date(t.license.expires_at)) : plusMonths(12));
  const [regenerate, setRegenerate] = useState(false);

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

  function submit() {
    const terms = { license_expires_at: expires, ...(withFree ? { free_from: freeFrom, free_until: freeUntil } : {}), ...(regenerate ? { regenerate_key: true } : {}) };
    const summary = `${withFree ? `free from ${freeFrom} to ${freeUntil}, ` : ''}licence until ${expires}`;
    if (mode === 'activate') {
      void run({ action: 'activate', ...terms }, `Activate ${t.company_name} by hand (${summary})? Its system will be set up now and its card will never be charged.`);
    } else {
      void run(
        { action: 'license', ...terms },
        `Save ${t.company_name}'s licence (${summary})?${t.billing_status !== 'licensed' ? ' Card charges stop: the company works on its licence from now on.' : ''}${regenerate ? ' The old licence key stops being valid.' : ''}`
      ).then((ok) => ok && setRegenerate(false));
    }
  }

  return (
    <div className="grid gap-3">
      <label className="flex items-center gap-2 text-sm font-medium text-ink">
        <input type="checkbox" checked={withFree} onChange={(e) => setWithFree(e.target.checked)} />
        {mode === 'license' && t.trial_ends_at ? 'Change the free period' : 'Give a free period'}
      </label>
      {withFree && (
        <ActionRow label="Free period (from – to)">
          <input type="date" value={freeFrom} onChange={(e) => setFreeFrom(e.target.value)} className={`${inputCls} w-auto`} aria-label="Free period starts" />
          <span className="text-sm text-muted">to</span>
          <input type="date" value={freeUntil} min={today} onChange={(e) => setFreeUntil(e.target.value)} className={`${inputCls} w-auto`} aria-label="Free period ends" />
        </ActionRow>
      )}
      <ActionRow label="Licence expires on">
        <input type="date" value={expires} min={plusDays(1)} onChange={(e) => setExpires(e.target.value)} className={`${inputCls} w-auto`} aria-label="Licence expires on" />
        {[1, 3, 6, 12].map((m) => (
          <button key={m} type="button" className="rounded-lg border border-line px-2 py-1 text-xs font-semibold text-muted hover:text-ink" onClick={() => setExpires(plusMonths(m))}>
            {m === 12 ? '1 year' : `${m} mo`}
          </button>
        ))}
      </ActionRow>
      {mode === 'license' && t.license && (
        <label className="flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" checked={regenerate} onChange={(e) => setRegenerate(e.target.checked)} />
          Generate a new licence key (the current one stops being valid)
        </label>
      )}
      {problem && <p className="text-sm text-red-700">{problem}</p>}
      <button type="button" className={`${btnPrimary} justify-self-start`} disabled={!!busy || !!problem} onClick={submit}>
        {mode === 'activate'
          ? busy === 'activate'
            ? 'Activating…'
            : 'Activate and generate licence'
          : busy === 'license'
            ? 'Saving…'
            : t.license
              ? 'Save licence'
              : 'Generate licence'}
      </button>
    </div>
  );
}

function LicenseKey({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <code className="rounded-lg bg-surface px-3 py-1.5 font-mono text-sm font-semibold tracking-wider text-ink">{value}</code>
      <button
        type="button"
        className={btnOutline}
        onClick={() =>
          void navigator.clipboard?.writeText(value).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          })
        }
      >
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}

function License({ t, run, busy }: { t: TenantDetail; run: Run; busy: string }) {
  const expired = t.license?.expires_at ? new Date(t.license.expires_at) < new Date() : false;
  return (
    <Panel title="Licence" action={t.license ? <Badge tone={expired ? 'red' : 'green'}>{expired ? 'Expired' : 'Valid'}</Badge> : undefined}>
      {t.license ? (
        <dl className="mb-4 divide-y divide-line">
          <div className="grid gap-1.5 py-1.5">
            <dt className="text-sm text-muted">Licence key</dt>
            <dd>
              <LicenseKey value={t.license.key} />
            </dd>
          </div>
          <Row label="Issued">{fmtDate(t.license.issued_at, true)}</Row>
          {t.trial_ends_at && t.billing_status === 'licensed' && (
            <Row label="Free period">
              {t.trial_starts_at ? `${fmtDate(t.trial_starts_at)} – ` : 'until '}
              {fmtDate(t.trial_ends_at)}
            </Row>
          )}
          <Row label="Expires">{fmtDate(t.license.expires_at)}</Row>
        </dl>
      ) : (
        <p className="mb-3 text-sm text-muted">
          No licence yet. Generating one switches this company from card charges to a licence: choose its free period and the date the licence expires.
        </p>
      )}
      <LicenseForm t={t} run={run} busy={busy} mode="license" />
    </Panel>
  );
}

function Owner({ t }: { t: TenantDetail }) {
  return (
    <Panel title="Owner and company">
      <dl className="divide-y divide-line">
        <Row label="Owner">{t.owner_name}</Row>
        <Row label="Email">
          <a href={`mailto:${t.owner_email}`} className="text-green hover:underline">
            {t.owner_email}
          </a>
        </Row>
        {t.owner_phone && (
          <Row label="Phone">
            <a href={`tel:${t.owner_phone}`} className="text-green hover:underline">
              {t.owner_phone}
            </a>
          </Row>
        )}
        {t.industry && <Row label="Industry">{t.industry}</Row>}
        <Row label="Registered">{fmtDate(t.created_at, true)}</Row>
        {t.provisioned_at && <Row label="Ready since">{fmtDate(t.provisioned_at, true)}</Row>}
        <Row label="Database">
          <span className="font-mono text-xs">{t.database}</span>
        </Row>
      </dl>
    </Panel>
  );
}

type Choice = '' | 'on' | 'off';

function Features({ t, run, busy }: { t: TenantDetail; run: Run; busy: string }) {
  const initial = Object.fromEntries(t.features.map((f) => [f.key, f.override === null ? '' : f.override ? 'on' : 'off'])) as Record<string, Choice>;
  const [choices, setChoices] = useState(initial);
  const dirty = t.features.some((f) => choices[f.key] !== initial[f.key]);

  function save() {
    const overrides: Record<string, boolean | null> = {};
    for (const [key, c] of Object.entries(choices)) if (c) overrides[key] = c === 'on';
    void run({ action: 'set_features', overrides });
  }

  return (
    <Panel
      title="Features"
      action={
        <div className="flex gap-2">
          {dirty && (
            <button type="button" className={btnOutline} onClick={() => setChoices(initial)} disabled={!!busy}>
              Undo
            </button>
          )}
          <button type="button" className={btnPrimary} onClick={save} disabled={!dirty || !!busy}>
            {busy === 'set_features' ? 'Saving…' : 'Save features'}
          </button>
        </div>
      }
    >
      <p className="mb-3 text-sm text-muted">
        Each feature follows the company&apos;s plan unless you turn it on or off for this company only. A feature that is off is hidden from the menu, and the
        server refuses changes in it. Existing data stays and can still be read.
      </p>
      <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {t.features.map((f) => {
          const choice = choices[f.key];
          const on = choice === '' ? f.in_plan : choice === 'on';
          return (
            <li key={f.key} className={`rounded-xl border p-3 ${on ? 'border-green/30 bg-green-soft/40' : 'border-line bg-surface'}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-ink">{f.label}</p>
                  <p className="text-xs text-muted">{f.description}</p>
                </div>
                <Badge tone={on ? 'green' : 'grey'}>{on ? 'On' : 'Off'}</Badge>
              </div>
              <select
                aria-label={`${f.label} for this company`}
                value={choice}
                onChange={(e) => setChoices((c) => ({ ...c, [f.key]: e.target.value as Choice }))}
                className={`${inputCls} mt-2 py-1.5`}
              >
                <option value="">As the plan ({f.in_plan ? 'on' : 'off'})</option>
                <option value="on">On for this company</option>
                <option value="off">Off for this company</option>
              </select>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function Notes({ t, run, busy }: { t: TenantDetail; run: Run; busy: string }) {
  const [notes, setNotes] = useState(t.admin_notes ?? '');
  const dirty = notes !== (t.admin_notes ?? '');

  return (
    <Panel
      title="Team notes"
      action={
        <button type="button" className={btnOutline} disabled={!dirty || !!busy} onClick={() => void run({ action: 'notes', notes })}>
          {busy === 'notes' ? 'Saving…' : 'Save'}
        </button>
      }
    >
      <textarea
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        rows={4}
        maxLength={5000}
        placeholder="Calls, promises, special prices… Only the platform team sees this."
        className={inputCls}
        aria-label="Team notes"
      />
    </Panel>
  );
}

function Payments({ t, onAdd }: { t: TenantDetail; onAdd?: () => void }) {
  return (
    <Panel
      title="Payments"
      action={
        onAdd && (
          <button type="button" className={btnOutline} onClick={onAdd}>
            Add payment
          </button>
        )
      }
    >
      {t.payments.length === 0 ? (
        <p className="text-sm text-muted">No charges yet.</p>
      ) : (
        <ul className="divide-y divide-line text-sm">
          {t.payments.map((p) => (
            <li key={p.order_id} className="flex items-center gap-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-ink">{fmtDate(p.at, true)}</p>
                <p className="truncate text-xs text-muted">
                  {p.status === 'paid' && p.period_start ? `${fmtDate(p.period_start)} – ${fmtDate(p.period_end)}` : p.message || p.order_id}
                </p>
                <p className="truncate text-xs text-muted">
                  {p.method ? (
                    <>
                      {p.method}
                      {p.reference && ` · ${p.reference}`}
                      {p.recorded_by && ` · by ${p.recorded_by}`}
                      {p.message && ` · ${p.message}`}
                    </>
                  ) : (
                    'Card charge'
                  )}
                </p>
              </div>
              <span className="tabular-nums">{fmtMoney(p.amount, p.currency)}</span>
              <Badge tone={p.status === 'paid' ? 'green' : 'red'}>{p.status}</Badge>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function describe(details: Record<string, unknown> | null): string {
  if (!details) return '';
  return Object.entries(details)
    .filter(([k]) => k !== 'from')
    .map(([k, v]) => {
      const value = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v) ? fmtDate(v) : typeof v === 'object' ? JSON.stringify(v) : String(v);
      return `${k.replace(/_/g, ' ')}: ${value}`;
    })
    .join(' · ');
}

function History({ t }: { t: TenantDetail }) {
  return (
    <Panel title="Admin history">
      {t.history.length === 0 ? (
        <p className="text-sm text-muted">No admin changes yet.</p>
      ) : (
        <ol className="grid gap-2 text-sm">
          {t.history.map((h, i) => (
            <li key={i} className="border-l-2 border-line pl-3">
              <p>
                <span className="font-semibold text-ink">{ACTION_LABEL[h.action] ?? h.action}</span>
                <span className="text-muted">
                  {' '}
                  · {h.by ?? 'system'} · {fmtDate(h.at, true)}
                </span>
              </p>
              {describe(h.details) && <p className="break-words text-xs text-muted">{describe(h.details)}</p>}
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}
