'use client';

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import Card from '@/components/ui/Card';
import { register } from '@/lib/content';
import { legalPages, site } from '@/lib/site';
import { fetchSignupStatus, goToCheckout, INDUSTRIES, money, PlatformError, registerCompany, requestCheckout, type FieldErrors, type SignupForm, type SignupPlan, type SignupStatus } from '@/lib/platform';

const TOKEN_KEY = 'ceylon-signup-token';
const EMPTY: SignupForm = { company_name: '', industry: '', owner_name: '', email: '', phone: '', password: '', password_confirmation: '', accept_terms: false, website: '' };

const noSubscribe = () => () => {};

type Phase =
  | { name: 'form' }
  | { name: 'sending' }
  | { name: 'to_card' }
  | { name: 'card_cancelled'; token: string }
  | { name: 'working'; token: string }
  | { name: 'ready'; result: SignupStatus }
  | { name: 'failed'; company: string }
  | { name: 'missing' };

/**
 * Company registration: the form → the card page (PayHere) → back here while the system is built → the new address.
 * mode "complete" is the page PayHere returns to (/register/complete); cardCancelled is set when PayHere's Cancel was used.
 */
export default function RegisterFlow({ plan, mode = 'register', cardCancelled = false }: { plan: SignupPlan; mode?: 'register' | 'complete'; cardCancelled?: boolean }) {
  // The registration is followed with a token kept for this browser tab only, so it survives the trip to PayHere.
  const savedToken = useSyncExternalStore(noSubscribe, () => sessionStorage.getItem(TOKEN_KEY), () => null);
  const [chosen, setPhase] = useState<Phase | null>(null);
  const phase: Phase =
    chosen ??
    (savedToken
      ? cardCancelled
        ? { name: 'card_cancelled', token: savedToken }
        : { name: 'working', token: savedToken }
      : mode === 'complete'
        ? { name: 'missing' }
        : { name: 'form' });

  // Form state lives here so it survives the switch to other views and back after an error.
  const [form, setForm] = useState<SignupForm>(EMPTY);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState('');

  const submit = async () => {
    setMessage('');
    setPhase({ name: 'sending' });
    try {
      const { token, checkout } = await registerCompany(form);
      sessionStorage.setItem(TOKEN_KEY, token);
      setPhase({ name: 'to_card' });
      goToCheckout(checkout);
    } catch (e) {
      const err = e instanceof PlatformError ? e : new PlatformError('Registration failed. Please try again.');
      setForm((f) => ({ ...f, password: '', password_confirmation: '' }));
      setErrors(err.fields);
      setMessage(err.message);
      setPhase({ name: 'form' });
    }
  };

  const addCard = useCallback(async (token: string) => {
    setPhase({ name: 'to_card' });
    try {
      goToCheckout(await requestCheckout(token));
    } catch (e) {
      if (e instanceof PlatformError && e.status === 409) {
        setPhase({ name: 'working', token }); // the card was saved after all
      } else {
        sessionStorage.removeItem(TOKEN_KEY);
        setMessage(e instanceof Error ? e.message : 'Please register again.');
        setPhase({ name: 'form' });
      }
    }
  }, []);

  const startOver = useCallback(() => {
    sessionStorage.removeItem(TOKEN_KEY);
    setPhase({ name: 'form' });
  }, []);

  const finish = useCallback((result: SignupStatus) => {
    sessionStorage.removeItem(TOKEN_KEY);
    setPhase(result.status === 'ready' ? { name: 'ready', result } : { name: 'failed', company: result.company_name });
  }, []);

  return (
    <Card className="p-6 sm:p-9">
      <div aria-live="polite">
        {phase.name === 'form' && <RegisterForm plan={plan} form={form} setForm={setForm} errors={errors} setErrors={setErrors} message={message} onSubmit={submit} />}
        {phase.name === 'sending' && <Busy title="Saving your details…" text="One moment." />}
        {phase.name === 'to_card' && <Busy title="Opening the secure card page…" text={register.cardNote} />}
        {phase.name === 'card_cancelled' && <CardCancelled trialDays={plan.trialDays} onAddCard={() => addCard(phase.token)} onStartOver={startOver} />}
        {phase.name === 'working' && <SettingUp token={phase.token} onDone={finish} onLost={startOver} onAddCard={() => addCard(phase.token)} />}
        {phase.name === 'ready' && <Ready result={phase.result} />}
        {phase.name === 'failed' && <Failed company={phase.company} />}
        {phase.name === 'missing' && <Missing />}
      </div>
    </Card>
  );
}

function Busy({ title, text }: { title: string; text: string }) {
  return (
    <div className="grid gap-3 py-6">
      <span className="block size-12 animate-spin rounded-full border-4 border-gold-ring border-t-gold" aria-hidden="true" />
      <h2 className="text-2xl font-bold tracking-[-0.03em] text-ink">{title}</h2>
      <p className="text-muted">{text}</p>
    </div>
  );
}

function CardCancelled({ trialDays, onAddCard, onStartOver }: { trialDays: number; onAddCard: () => void; onStartOver: () => void }) {
  return (
    <div className="grid gap-4 py-2">
      <h2 className="text-2xl font-bold tracking-[-0.03em] text-ink">Your card was not saved.</h2>
      <p className="text-muted">
        The card page was closed or cancelled, so nothing was saved and nothing was charged. Your system is set up as soon as a card is saved. Nothing is charged
        until your {trialDays}-day free trial ends.
      </p>
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={onAddCard} className="rounded-full border border-gold bg-gold px-6 py-3 font-bold text-ink hover:bg-gold-hover">
          Add my card ↗
        </button>
        <button type="button" onClick={onStartOver} className="rounded-full border border-line bg-white px-6 py-3 font-bold text-ink hover:border-faint">
          Start again
        </button>
      </div>
    </div>
  );
}

function Missing() {
  return (
    <div className="grid gap-4 py-2">
      <h2 className="text-2xl font-bold tracking-[-0.03em] text-ink">We can&apos;t find your registration in this browser.</h2>
      <p className="text-muted">If your card was saved, your system is being set up and its address will arrive by email in a few minutes. Otherwise, please register again.</p>
      <a href="/register" className="w-fit rounded-full border border-gold bg-gold px-6 py-3 font-bold text-ink hover:bg-gold-hover">
        Register
      </a>
    </div>
  );
}

function RegisterForm({ plan, form, setForm, errors, setErrors, message, onSubmit }: {
  plan: SignupPlan;
  form: SignupForm;
  setForm: React.Dispatch<React.SetStateAction<SignupForm>>;
  errors: FieldErrors;
  setErrors: React.Dispatch<React.SetStateAction<FieldErrors>>;
  message: string;
  onSubmit: () => void;
}) {
  const [showPassword, setShowPassword] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  const set = <K extends keyof SignupForm>(key: K, value: SignupForm[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    if (errors[key]) setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const check = (): FieldErrors => {
    const e: FieldErrors = {};
    if (form.company_name.trim().length < 2) e.company_name = 'Enter your company name.';
    if (form.owner_name.trim().length < 2) e.owner_name = 'Enter your name.';
    if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) e.email = 'Enter a valid email address.';
    if (!/^\+?[0-9 ]{9,16}$/.test(form.phone.trim())) e.phone = 'Enter a phone number, for example 077 123 4567.';
    if (form.password.length < 10 || !/[A-Za-z]/.test(form.password) || !/[0-9]/.test(form.password)) e.password = 'Use at least 10 characters, with letters and numbers.';
    else if (form.password !== form.password_confirmation) e.password_confirmation = 'The passwords do not match.';
    if (!form.accept_terms) e.accept_terms = 'Please accept the terms to continue.';
    return e;
  };

  const submit = (ev: React.FormEvent) => {
    ev.preventDefault();
    const found = check();
    setErrors(found);
    if (Object.keys(found).length) {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      return;
    }
    onSubmit();
  };

  // After a refused attempt, take the person to the first field the server flagged.
  useEffect(() => {
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, []);

  return (
    <form ref={formRef} onSubmit={submit} noValidate className="grid gap-5">
      <div>
        <h2 className="text-2xl font-bold tracking-[-0.03em] text-ink">Company details</h2>
        <p className="mt-1 text-sm text-muted">All fields are required unless marked optional.</p>
      </div>

      {message && (
        <p role="alert" className="rounded-xl border border-[#f3c9c0] bg-[#fdf1ee] px-4 py-3 text-sm text-[#9a3412]">
          {message}
        </p>
      )}

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Company name" error={errors.company_name} className="sm:col-span-2">
          {(p) => <input {...p} value={form.company_name} onChange={(e) => set('company_name', e.target.value)} autoComplete="organization" maxLength={120} placeholder="e.g. Lanka Sweets (Pvt) Ltd" />}
        </Field>
        <Field label="Industry" optional error={errors.industry}>
          {(p) => (
            <select {...p} value={form.industry} onChange={(e) => set('industry', e.target.value)}>
              <option value="">Choose…</option>
              {INDUSTRIES.map((i) => (
                <option key={i} value={i}>
                  {i}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Business phone" error={errors.phone}>
          {(p) => <input {...p} type="tel" value={form.phone} onChange={(e) => set('phone', e.target.value)} autoComplete="tel" inputMode="tel" placeholder="077 123 4567" />}
        </Field>
      </div>

      <div className="border-t border-line pt-5">
        <h2 className="text-lg font-bold tracking-[-0.02em] text-ink">Your admin login</h2>
        <p className="mt-1 text-sm text-muted">You will sign in with this email and password, then add your staff.</p>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Your name" error={errors.owner_name}>
          {(p) => <input {...p} value={form.owner_name} onChange={(e) => set('owner_name', e.target.value)} autoComplete="name" maxLength={100} />}
        </Field>
        <Field label="Email" error={errors.email}>
          {(p) => <input {...p} type="email" value={form.email} onChange={(e) => set('email', e.target.value)} autoComplete="email" maxLength={150} />}
        </Field>
        <Field label="Password" hint="At least 10 characters, with letters and numbers." error={errors.password}>
          {(p) => <input {...p} type={showPassword ? 'text' : 'password'} value={form.password} onChange={(e) => set('password', e.target.value)} autoComplete="new-password" maxLength={100} />}
        </Field>
        <Field label="Confirm password" error={errors.password_confirmation}>
          {(p) => <input {...p} type={showPassword ? 'text' : 'password'} value={form.password_confirmation} onChange={(e) => set('password_confirmation', e.target.value)} autoComplete="new-password" maxLength={100} />}
        </Field>
      </div>

      <label className="flex w-fit cursor-pointer items-center gap-2 text-sm text-muted">
        <input type="checkbox" checked={showPassword} onChange={(e) => setShowPassword(e.target.checked)} className="size-4 accent-green" />
        Show passwords
      </label>

      {/* Hidden from people and screen readers; only bots fill it in. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label>
          Website
          <input tabIndex={-1} autoComplete="off" value={form.website} onChange={(e) => set('website', e.target.value)} />
        </label>
      </div>

      <div>
        <label className="flex cursor-pointer items-start gap-3 text-sm text-ink">
          <input
            type="checkbox"
            checked={form.accept_terms}
            onChange={(e) => set('accept_terms', e.target.checked)}
            aria-invalid={errors.accept_terms ? true : undefined}
            aria-describedby={errors.accept_terms ? 'terms-error' : undefined}
            className="mt-0.5 size-4 shrink-0 accent-green"
          />
          <span>
            I agree to the Ceylon ERP{' '}
            <a href={legalPages.terms.href} target="_blank" rel="noopener" className="font-semibold text-ink underline decoration-gold decoration-2 underline-offset-4">
              Terms &amp; Conditions
            </a>
            ,{' '}
            <a href={legalPages.refund.href} target="_blank" rel="noopener" className="font-semibold text-ink underline decoration-gold decoration-2 underline-offset-4">
              Refund Policy
            </a>{' '}
            and{' '}
            <a href={legalPages.privacy.href} target="_blank" rel="noopener" className="font-semibold text-ink underline decoration-gold decoration-2 underline-offset-4">
              Privacy Policy
            </a>
            , and confirm I may register this business.
          </span>
        </label>
        {errors.accept_terms && (
          <p id="terms-error" className="mt-1.5 text-sm text-[#b42318]">
            {errors.accept_terms}
          </p>
        )}
      </div>

      <PlanSummary plan={plan} />

      <button type="submit" className="inline-flex items-center justify-center gap-2 rounded-full border border-gold bg-gold px-6 py-3.5 font-bold text-ink transition hover:-translate-y-0.5 hover:bg-gold-hover">
        Continue to add card ↗
      </button>
      <p className="flex items-start justify-center gap-2 text-center text-xs text-muted">
        <span aria-hidden="true">🔒</span>
        {register.cardNote}
      </p>
    </form>
  );
}

/** What is charged and when, shown before the card step. */
function PlanSummary({ plan }: { plan: SignupPlan }) {
  // Shown after hydration only, so the date is the visitor's own "today".
  const firstCharge = useSyncExternalStore(
    noSubscribe,
    () => new Date(Date.now() + plan.trialDays * 86400000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }),
    () => null,
  );
  const price = money(plan.amount, plan.currency);

  return (
    <dl className="grid gap-2 rounded-2xl bg-surface p-5 text-sm">
      <div className="flex justify-between gap-4">
        <dt className="text-muted">Due today</dt>
        <dd className="font-bold text-ink">{money(0, plan.currency)}</dd>
      </div>
      <div className="flex justify-between gap-4">
        <dt className="text-muted">Free trial</dt>
        <dd className="font-semibold text-ink">{plan.trialDays} days</dd>
      </div>
      <div className="flex justify-between gap-4 border-t border-line pt-2">
        <dt className="text-muted">Then{firstCharge ? `, from ${firstCharge}` : ''}</dt>
        <dd className="text-right font-bold text-ink">
          {price} every {plan.everyDays} days
        </dd>
      </div>
      <div className="border-t border-line pt-2 text-xs text-muted">
        Cancel any time. Full refund of any charge if you ask within 7 days:{' '}
        <a href={legalPages.refund.href} target="_blank" rel="noopener" className="font-semibold text-ink underline underline-offset-2">
          Refund Policy
        </a>
        .
      </div>
    </dl>
  );
}

export type FieldProps = { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string; className: string };

export function Field({ label, hint, error, optional, className = '', children }: { label: string; hint?: string; error?: string; optional?: boolean; className?: string; children: (props: FieldProps) => React.ReactNode }) {
  const id = useId();
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
  return (
    <div className={`grid gap-1.5 ${className}`}>
      <label htmlFor={id} className="text-sm font-semibold text-ink">
        {label} {optional && <span className="font-normal text-faint">(optional)</span>}
      </label>
      {children({
        id,
        'aria-invalid': error ? true : undefined,
        'aria-describedby': describedBy,
        className: `w-full rounded-xl border bg-white px-3.5 py-2.5 text-ink outline-none transition placeholder:text-faint focus:border-green focus:ring-3 focus:ring-green-soft ${error ? 'border-[#e5a59a]' : 'border-line'}`,
      })}
      {hint && !error && (
        <p id={`${id}-hint`} className="text-xs text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-sm text-[#b42318]">
          {error}
        </p>
      )}
    </div>
  );
}

/** Progress while the company's database is built. Steps advance with time; the last one finishes when the backend says ready. */
function SettingUp({ token, onDone, onLost, onAddCard }: { token: string; onDone: (s: SignupStatus) => void; onLost: () => void; onAddCard: () => void }) {
  const [step, setStep] = useState(0);
  const [slow, setSlow] = useState(false);
  // "awaiting_card" until PayHere's confirmation reaches the server (usually seconds after returning here).
  const [awaitingCard, setAwaitingCard] = useState(true);
  const [cardWaitLong, setCardWaitLong] = useState(false);

  useEffect(() => {
    if (awaitingCard) {
      const t = setTimeout(() => setCardWaitLong(true), 45000);
      return () => clearTimeout(t);
    }
    const started = Date.now();
    const t = setInterval(() => {
      const s = (Date.now() - started) / 1000;
      setStep(s < 2 ? 0 : s < 6 ? 1 : s < 14 ? 2 : 3);
      if (s > 90) setSlow(true);
    }, 500);
    return () => clearInterval(t);
  }, [awaitingCard]);

  useEffect(() => {
    let stopped = false;
    let misses = 0;
    const poll = async () => {
      while (!stopped) {
        try {
          const s = await fetchSignupStatus(token);
          if (s.status === 'ready' || s.status === 'failed') {
            onDone(s);
            return;
          }
          setAwaitingCard(s.status === 'awaiting_card');
        } catch (e) {
          if (e instanceof PlatformError && e.status === 404) {
            sessionStorage.removeItem(TOKEN_KEY);
            onLost();
            return;
          }
          misses++; // brief network trouble: keep trying
          if (misses > 30) setSlow(true);
        }
        await new Promise((r) => setTimeout(r, 2000));
      }
    };
    poll();
    return () => {
      stopped = true;
    };
  }, [token, onDone, onLost]);

  if (awaitingCard) {
    return (
      <div className="grid gap-4 py-4">
        <span className="block size-12 animate-spin rounded-full border-4 border-gold-ring border-t-gold" aria-hidden="true" />
        <h2 className="text-2xl font-bold tracking-[-0.03em] text-ink">Confirming your card…</h2>
        <p className="text-muted">We are waiting for PayHere to confirm your card. This usually takes a few seconds.</p>
        {cardWaitLong && (
          <div className="grid gap-3 rounded-2xl bg-surface p-4 text-sm text-muted">
            <p>Still waiting. If you closed the card page before saving your card, add it again.</p>
            <button type="button" onClick={onAddCard} className="w-fit rounded-full border border-gold bg-gold px-5 py-2.5 font-bold text-ink hover:bg-gold-hover">
              Add my card ↗
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="grid gap-6 py-4">
      <div>
        <span className="mb-4 block size-12 animate-spin rounded-full border-4 border-gold-ring border-t-gold" aria-hidden="true" />
        <h2 className="text-2xl font-bold tracking-[-0.03em] text-ink">Setting up your system…</h2>
        <p className="mt-1 text-muted">This usually takes under a minute. Please keep this page open.</p>
      </div>
      <ol className="grid gap-3">
        {register.steps.map((label, i) => {
          const done = i < step;
          const current = i === step;
          return (
            <li key={label} className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-sm transition ${current ? 'border-gold bg-gold-soft font-semibold text-ink' : done ? 'border-line bg-white text-ink' : 'border-line bg-white text-faint'}`}>
              <span aria-hidden="true" className={`grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold ${done ? 'bg-green text-white' : current ? 'bg-gold text-ink' : 'bg-surface text-faint'}`}>
                {done ? '✓' : i + 1}
              </span>
              {label}
              <span className="sr-only">{done ? ' (done)' : current ? ' (in progress)' : ''}</span>
            </li>
          );
        })}
      </ol>
      {slow && (
        <p className="text-sm text-muted">
          This is taking longer than usual. You can keep waiting, or call us on{' '}
          <a href={site.phoneHref} className="font-semibold text-ink underline">
            {site.phone}
          </a>
          .
        </p>
      )}
    </div>
  );
}

function Ready({ result }: { result: SignupStatus }) {
  const [copied, setCopied] = useState(false);
  const address = (result.url ?? '').replace(/^https?:\/\//, '');
  const trialEnds = result.trial_ends_at ? new Date(`${result.trial_ends_at}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(result.url ?? '');
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard blocked: the address is on screen to copy by hand
    }
  };

  return (
    <div className="grid gap-6 py-2">
      <div>
        <span aria-hidden="true" className="mb-4 grid size-12 place-items-center rounded-full bg-green-soft text-2xl font-bold text-green">
          ✓
        </span>
        <h2 className="text-2xl font-bold tracking-[-0.03em] text-ink">{result.company_name} is ready.</h2>
        <p className="mt-1 text-muted">This is your company&apos;s own address. You and your staff sign in here.</p>
      </div>

      <div className="rounded-2xl border border-gold bg-gold-soft p-5">
        <p className="text-xs font-extrabold tracking-[0.16em] text-gold-ink">YOUR ADDRESS</p>
        <p className="mt-1 text-[clamp(20px,3vw,28px)] font-bold tracking-[-0.03em] break-all text-ink">{address}</p>
        <button type="button" onClick={copy} className="mt-3 rounded-full border border-line bg-white px-3.5 py-1.5 text-sm font-semibold text-ink hover:border-faint">
          {copied ? 'Copied ✓' : 'Copy address'}
        </button>
      </div>

      <ul className="grid gap-2 text-sm text-muted">
        <li>
          Sign in with <strong className="text-ink">{result.email}</strong> and the password you chose.
        </li>
        <li>We have also emailed this address to you. Keep it for your staff.</li>
        {trialEnds && (
          <li>
            Your free trial runs until {trialEnds}. Then {money(result.price.amount, result.price.currency)} is charged
            {result.card ? ` to your card ending ${result.card.last4}` : ''} every {result.price.every_days} days.
          </li>
        )}
      </ul>

      <a href={result.url ?? '#'} className="inline-flex items-center justify-center gap-2 rounded-full border border-gold bg-gold px-6 py-3.5 font-bold text-ink transition hover:-translate-y-0.5 hover:bg-gold-hover">
        Open my system ↗
      </a>
    </div>
  );
}

function Failed({ company }: { company: string }) {
  return (
    <div className="grid gap-4 py-2">
      <h2 className="text-2xl font-bold tracking-[-0.03em] text-ink">We couldn&apos;t finish setting up {company}.</h2>
      <p className="text-muted">Nothing is lost: our team has been told and will finish it for you. You can also call us now.</p>
      <a href={site.phoneHref} className="inline-flex w-fit items-center justify-center gap-2 rounded-full border border-gold bg-gold px-6 py-3 font-bold text-ink hover:bg-gold-hover">
        Call {site.phone}
      </a>
    </div>
  );
}
