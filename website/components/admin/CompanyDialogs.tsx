'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { adminApi, fmtDate, fmtMoney, PAYMENT_METHODS, type PaymentInput, type PaymentMethod, type TenantAction, type TenantDetail, type TenantRow } from '@/lib/admin';
import { btnOutline, btnPrimary, inputCls, Notice } from '@/components/admin/ui';

/** What the dialogs need to know about a company (a list row or the full company). */
export type DialogCompany = Pick<TenantRow, 'code' | 'company_name' | 'status' | 'billing_status' | 'plan' | 'plan_name' | 'trial_ends_at' | 'has_card'>;

/** A plan. Hidden plans (is_active false) are used for a company's own price but not offered as a choice. */
export type PlanOption = { code: string; name: string; price: number | string; currency: string; interval_days: number; is_active?: boolean };

const offered = (plans: PlanOption[], current: string) => plans.filter((p) => p.is_active !== false || p.code === current);

export type DialogKind = 'plan' | 'upgrade' | 'payment';

type Props = {
  kind: DialogKind;
  company: DialogCompany;
  plans: PlanOption[];
  onClose: () => void;
  onDone: (tenant: TenantDetail, message: string) => void;
};

/** Change plan, upgrade (e.g. free trial → Pro) and record a payment, as small dialogs over the page. */
export default function CompanyDialog({ kind, company, plans, onClose, onDone }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function act(body: TenantAction, confirmText: string) {
    if (!window.confirm(confirmText)) return;
    setBusy(true);
    setError('');
    try {
      const r = await adminApi.act(company.code, body);
      onDone(r.tenant, r.message);
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  const title = kind === 'plan' ? 'Change plan' : kind === 'upgrade' ? (company.billing_status === 'trialing' ? 'Upgrade from free trial' : 'Upgrade plan') : 'Add payment';

  return (
    <Modal title={`${title} · ${company.company_name}`} onClose={busy ? () => undefined : onClose}>
      {error && (
        <div className="mb-3">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
      {kind === 'plan' && <ChangePlan company={company} plans={plans} busy={busy} act={act} onClose={onClose} />}
      {kind === 'upgrade' && <Upgrade company={company} plans={plans} busy={busy} act={act} onClose={onClose} />}
      {kind === 'payment' && <AddPayment company={company} plans={plans} busy={busy} act={act} onClose={onClose} />}
    </Modal>
  );
}

type Part = { company: DialogCompany; plans: PlanOption[]; busy: boolean; act: (body: TenantAction, confirmText: string) => Promise<void>; onClose: () => void };

const planLabel = (p: PlanOption) => `${p.name} · ${fmtMoney(p.price, p.currency)} / ${p.interval_days} days`;

function ChangePlan({ company, plans, busy, act, onClose }: Part) {
  const [plan, setPlan] = useState(company.plan);
  const chosen = plans.find((p) => p.code === plan);

  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted">
        Now on <strong className="text-ink">{company.plan_name}</strong>. The new plan&apos;s features apply straight away; its price applies from the next charge. Nothing
        is charged now.
      </p>
      <Field label="New plan">
        <select value={plan} onChange={(e) => setPlan(e.target.value)} className={inputCls}>
          {offered(plans, company.plan).map((p) => (
            <option key={p.code} value={p.code}>
              {planLabel(p)}
            </option>
          ))}
        </select>
      </Field>
      <Buttons onClose={onClose} busy={busy}>
        <button
          type="button"
          className={btnPrimary}
          disabled={busy || plan === company.plan}
          onClick={() => void act({ action: 'change_plan', plan }, `Move ${company.company_name} to ${chosen?.name ?? plan}?`)}
        >
          {busy ? 'Saving…' : 'Change plan'}
        </button>
      </Buttons>
    </div>
  );
}

function Upgrade({ company, plans, busy, act, onClose }: Part) {
  const others = offered(plans, company.plan).filter((p) => p.code !== company.plan);
  // Offer the most expensive other plan first (usually Pro).
  const [plan, setPlan] = useState(() => [...others].sort((a, b) => Number(b.price) - Number(a.price))[0]?.code ?? '');
  const trialing = company.billing_status === 'trialing' && !!company.trial_ends_at && new Date(company.trial_ends_at) > new Date();
  const canCard = company.has_card && company.status === 'active';
  const [start, setStart] = useState<'after_trial' | 'now_payment' | 'now_card'>(trialing ? 'after_trial' : canCard ? 'now_card' : 'now_payment');
  const chosen = plans.find((p) => p.code === plan);
  const payment = usePayment(chosen);

  if (others.length === 0) {
    return (
      <div className="grid gap-4">
        <p className="text-sm text-muted">
          There is no other plan to move to yet. Create one (for example <strong className="text-ink">Pro</strong>) under Plans &amp; features first.
        </p>
        <Buttons onClose={onClose} busy={busy}>
          <a href="/admin/plans" className={btnPrimary}>
            Go to Plans &amp; features
          </a>
        </Buttons>
      </div>
    );
  }

  function submit() {
    if (!chosen) return;
    if (start === 'after_trial') {
      void act({ action: 'upgrade', plan, start }, `Move ${company.company_name} to ${chosen.name}? The free trial continues; the first charge is at the ${chosen.name} price.`);
    } else if (start === 'now_card') {
      void act(
        { action: 'upgrade', plan, start },
        `End ${company.company_name}'s free trial and charge ${fmtMoney(chosen.price, chosen.currency)} to the saved card now? If the card is refused, nothing changes.`
      );
    } else if (payment.input) {
      void act(
        { action: 'upgrade', plan, start, ...payment.input },
        `Upgrade ${company.company_name} to ${chosen.name} now and record ${fmtMoney(payment.input.amount, payment.input.currency ?? chosen.currency)} (${PAYMENT_METHODS[payment.input.method]}) covering ${payment.input.days} days?`
      );
    }
  }

  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted">
        Now on <strong className="text-ink">{company.plan_name}</strong>
        {trialing && <> · free trial until {fmtDate(company.trial_ends_at)}</>}.
      </p>
      <Field label="Upgrade to">
        <select value={plan} onChange={(e) => setPlan(e.target.value)} className={inputCls}>
          {others.map((p) => (
            <option key={p.code} value={p.code}>
              {planLabel(p)}
            </option>
          ))}
        </select>
      </Field>

      <fieldset className="grid gap-2">
        <legend className="mb-1 text-xs font-semibold text-muted">When does it start?</legend>
        {trialing && (
          <Choice checked={start === 'after_trial'} onChange={() => setStart('after_trial')} title="After the free trial" hint="The trial continues. The first charge is at the new price." />
        )}
        <Choice
          checked={start === 'now_payment'}
          onChange={() => setStart('now_payment')}
          title={trialing ? 'Now: end the trial and record a payment' : 'Now: record a payment'}
          hint="Cash, bank transfer, cheque… The paid time starts today."
        />
        {canCard && (
          <Choice
            checked={start === 'now_card'}
            onChange={() => setStart('now_card')}
            title={trialing ? 'Now: end the trial and charge the saved card' : 'Now: charge the saved card'}
            hint="Charged straight away. If the card is refused, nothing changes."
          />
        )}
      </fieldset>

      {start === 'now_payment' && chosen && <PaymentFields state={payment} plan={chosen} />}

      <Buttons onClose={onClose} busy={busy}>
        <button type="button" className={btnPrimary} disabled={busy || !chosen || (start === 'now_payment' && !payment.input)} onClick={submit}>
          {busy ? 'Saving…' : start === 'now_card' ? 'Upgrade and charge card' : start === 'now_payment' ? 'Upgrade and record payment' : 'Upgrade'}
        </button>
      </Buttons>
    </div>
  );
}

function AddPayment({ company, plans, busy, act, onClose }: Part) {
  const plan = plans.find((p) => p.code === company.plan);
  const payment = usePayment(plan);
  const trialing = company.billing_status === 'trialing' && !!company.trial_ends_at && new Date(company.trial_ends_at) > new Date();
  const [endTrial, setEndTrial] = useState(false);
  const live = company.status === 'active' || company.status === 'suspended';

  if (!live) {
    return (
      <div className="grid gap-4">
        <p className="text-sm text-muted">Payments can be recorded once the company is set up. Activate it first from its page.</p>
        <Buttons onClose={onClose} busy={busy}>
          <a href={`/admin/companies/${company.code}`} className={btnPrimary}>
            Open company
          </a>
        </Buttons>
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted">
        Record money received outside the card system. The paid time is added after the time the company already has
        {company.billing_status === 'licensed' ? ', and its licence is extended' : ''}.
      </p>
      <PaymentFields state={payment} plan={plan} />
      {trialing && (
        <label className="flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" checked={endTrial} onChange={(e) => setEndTrial(e.target.checked)} />
          End the free trial today, so the paid time starts now
        </label>
      )}
      <Buttons onClose={onClose} busy={busy}>
        <button
          type="button"
          className={btnPrimary}
          disabled={busy || !payment.input}
          onClick={() =>
            payment.input &&
            void act(
              { action: 'record_payment', ...payment.input, ...(endTrial ? { end_trial: true } : {}) },
              `Record ${fmtMoney(payment.input.amount, payment.input.currency ?? plan?.currency ?? 'USD')} (${PAYMENT_METHODS[payment.input.method]}) from ${company.company_name}, covering ${payment.input.days} days?`
            )
          }
        >
          {busy ? 'Saving…' : 'Record payment'}
        </button>
      </Buttons>
    </div>
  );
}

// ---- payment form ----

type PaymentState = ReturnType<typeof usePayment>;

function usePayment(plan: PlanOption | undefined) {
  const [periods, setPeriods] = useState(1);
  const [amount, setAmount] = useState(plan ? String(Number(plan.price) * 1) : '');
  const [currency, setCurrency] = useState(plan?.currency ?? 'USD');
  const [days, setDays] = useState(String(plan?.interval_days ?? 30));
  const [method, setMethod] = useState<PaymentMethod>('bank_transfer');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');

  // A different plan: start again from its price and interval.
  const planKey = plan ? `${plan.code}:${plan.price}:${plan.interval_days}:${plan.currency}` : '';
  const [seenKey, setSeenKey] = useState(planKey);
  if (planKey !== seenKey) {
    setSeenKey(planKey);
    setPeriods(1);
    setAmount(plan ? String(Number(plan.price)) : '');
    setCurrency(plan?.currency ?? 'USD');
    setDays(String(plan?.interval_days ?? 30));
  }

  function choosePeriods(n: number) {
    setPeriods(n);
    if (plan) {
      setAmount(String(Math.round(Number(plan.price) * n * 100) / 100));
      setDays(String(plan.interval_days * n));
    }
  }

  const amountN = Number(amount);
  const daysN = Number(days);
  const problem =
    !(amountN > 0)
      ? 'Enter the amount received.'
      : !Number.isInteger(daysN) || daysN < 1 || daysN > 1095
        ? 'Days covered must be a whole number from 1 to 1095.'
        : !/^[A-Za-z]{3}$/.test(currency)
          ? 'Currency is a 3-letter code, for example USD or LKR.'
          : '';
  const input: PaymentInput | null = problem
    ? null
    : {
        amount: amountN,
        currency: currency.toUpperCase(),
        method,
        days: daysN,
        ...(reference.trim() ? { reference: reference.trim() } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      };

  return { periods, choosePeriods, amount, setAmount, currency, setCurrency, days, setDays, method, setMethod, reference, setReference, note, setNote, problem, input };
}

function PaymentFields({ state: s, plan }: { state: PaymentState; plan: PlanOption | undefined }) {
  return (
    <div className="grid gap-3 rounded-xl border border-line p-3">
      {plan && (
        <div className="grid gap-1.5">
          <p className="text-xs font-semibold text-muted">
            Covers ({plan.name}: {fmtMoney(plan.price, plan.currency)} every {plan.interval_days} days)
          </p>
          <div className="flex flex-wrap gap-2">
            {[1, 3, 6, 12].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => s.choosePeriods(n)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${s.periods === n ? 'border-green bg-green-soft text-green' : 'border-line text-muted hover:text-ink'}`}
              >
                {n} × {plan.interval_days} days
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Amount received">
          <input type="number" min={0} step="0.01" value={s.amount} onChange={(e) => s.setAmount(e.target.value)} className={inputCls} />
        </Field>
        <Field label="Currency">
          <input value={s.currency} onChange={(e) => s.setCurrency(e.target.value.toUpperCase().slice(0, 3))} className={inputCls} maxLength={3} />
        </Field>
        <Field label="Days covered">
          <input type="number" min={1} max={1095} value={s.days} onChange={(e) => s.setDays(e.target.value)} className={inputCls} />
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Paid by">
          <select value={s.method} onChange={(e) => s.setMethod(e.target.value as PaymentMethod)} className={inputCls}>
            {Object.entries(PAYMENT_METHODS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Receipt / slip / cheque no. (optional)">
          <input value={s.reference} onChange={(e) => s.setReference(e.target.value)} maxLength={60} className={inputCls} />
        </Field>
      </div>
      <Field label="Note (optional)">
        <input value={s.note} onChange={(e) => s.setNote(e.target.value)} maxLength={255} className={inputCls} placeholder="Only the platform team sees this" />
      </Field>
      {s.problem && <p className="text-sm text-red-700">{s.problem}</p>}
    </div>
  );
}

// ---- building blocks ----

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid gap-1 text-xs font-semibold text-muted">
      {label}
      {children}
    </label>
  );
}

function Choice({ checked, onChange, title, hint }: { checked: boolean; onChange: () => void; title: string; hint: string }) {
  return (
    <label className={`flex cursor-pointer gap-3 rounded-xl border p-3 ${checked ? 'border-green/40 bg-green-soft/40' : 'border-line'}`}>
      <input type="radio" checked={checked} onChange={onChange} className="mt-0.5 h-4 w-4 shrink-0 accent-green" />
      <span>
        <span className="block text-sm font-semibold text-ink">{title}</span>
        <span className="block text-xs text-muted">{hint}</span>
      </span>
    </label>
  );
}

function Buttons({ onClose, busy, children }: { onClose: () => void; busy: boolean; children: ReactNode }) {
  return (
    <div className="flex justify-end gap-2 pt-1">
      <button type="button" className={btnOutline} onClick={onClose} disabled={busy}>
        Cancel
      </button>
      {children}
    </div>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close.current();
    window.addEventListener('keydown', onKey);
    ref.current?.querySelector<HTMLElement>('select, input:not([type=checkbox]):not([type=radio])')?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink/40 p-4 sm:items-center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-xl rounded-2xl border border-line bg-white p-5 shadow-xl">
        <div className="mb-4 flex items-start justify-between gap-3">
          <h2 className="text-base font-bold text-ink">{title}</h2>
          <button type="button" onClick={onClose} className="rounded-full px-2 text-lg leading-none text-muted hover:text-ink" aria-label="Close">
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
