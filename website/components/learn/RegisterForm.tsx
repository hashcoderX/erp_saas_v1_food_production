'use client';

import { useId, useRef, useState } from 'react';
import { Check, Choice, Field, inputCls, Legend } from '@/components/forms/FormParts';
import { academy } from '@/lib/content';
import { openChat } from '@/lib/chat';
import { AcademyError, registerForAcademy, type AcademyForm, type AcademyResult, type AcademyType } from '@/lib/academy';

const r = academy.register;

const blank = (type: AcademyType = 'learner'): AcademyForm => ({
  type,
  name: '',
  email: '',
  phone: '',
  country: '',
  city: '',
  current_status: '',
  education: '',
  experience: '',
  interests: [],
  study_mode: '',
  job_roles: '',
  cv_link: '',
  share_with_employers: false,
  message: '',
  consent: false,
  fax: '',
});

/**
 * Registration for learners and job seekers (/learn#register). The questions follow the choice at the top: training
 * questions for learners, job questions for job seekers, both for "Both". Saved through the platform API.
 */
export default function RegisterForm() {
  const [form, setForm] = useState<AcademyForm>(() => blank());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [done, setDone] = useState<AcademyResult | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const id = useId();

  const set = <K extends keyof AcademyForm>(key: K, value: AcademyForm[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    if (fields[key])
      setFields((all) => {
        const rest = { ...all };
        delete rest[key];
        return rest;
      });
  };
  const learns = form.type !== 'job_seeker';
  const jobs = form.type !== 'learner';

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setFields({});
    try {
      const result = await registerForAcademy({
        ...form,
        // Only the answers for the chosen path.
        interests: learns ? form.interests : [],
        study_mode: learns ? form.study_mode : '',
        job_roles: jobs ? form.job_roles : '',
        cv_link: jobs ? form.cv_link : '',
        share_with_employers: jobs && form.share_with_employers,
      });
      setDone(result);
      top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) {
      const e2 = err as AcademyError;
      setError(e2.message);
      setFields(e2.fields ?? {});
      const first = Object.keys(e2.fields ?? {})[0];
      if (first) document.getElementById(`${id}-${first}`)?.focus();
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div ref={top} className="scroll-mt-28 rounded-[2rem] border border-line bg-white p-8 text-center shadow-[0_30px_60px_-40px_rgba(32,35,34,0.45)] sm:p-12" role="status">
        <span aria-hidden="true" className="mx-auto grid size-16 place-items-center rounded-full bg-green-soft text-3xl">
          🎉
        </span>
        <h3 className="mt-5 text-3xl font-bold tracking-[-0.04em] text-ink">{r.done.title}</h3>
        <p className="mx-auto mt-3 max-w-[460px] text-muted">{r.done.text}</p>
        <p className="mx-auto mt-6 inline-grid rounded-2xl border border-dashed border-gold bg-gold-soft px-6 py-3">
          <span className="text-xs font-bold tracking-[0.16em] text-gold-ink">YOUR REFERENCE</span>
          <span className="font-mono text-2xl font-bold tracking-wider text-ink">{done.reference}</span>
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <button type="button" onClick={() => openChat(r.done.askMessage)} className="rounded-full bg-gold px-6 py-3 font-bold text-ink transition hover:-translate-y-0.5 hover:bg-gold-hover">
            {r.done.ask}
          </button>
          <button
            type="button"
            onClick={() => {
              setForm(blank(done.type));
              setDone(null);
            }}
            className="rounded-full border border-line bg-white px-6 py-3 font-bold text-ink transition hover:-translate-y-0.5 hover:border-faint"
          >
            {r.done.again}
          </button>
        </div>
      </div>
    );
  }

  const err = (key: string) => fields[key];
  const describe = (key: string) => (fields[key] ? `${id}-${key}-error` : undefined);

  return (
    <div ref={top} className="scroll-mt-28">
      <form onSubmit={submit} noValidate className="grid gap-8 rounded-[2rem] border border-line bg-white p-6 shadow-[0_30px_60px_-40px_rgba(32,35,34,0.45)] sm:p-9">
        {/* 1. What are you looking for? */}
        <fieldset>
          <Legend step={1}>What are you looking for?</Legend>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            {r.types.map((t) => {
              const on = form.type === t.value;
              return (
                <label
                  key={t.value}
                  className={`relative flex cursor-pointer flex-col gap-1 rounded-2xl border-2 p-4 transition has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-green-soft ${
                    on ? 'border-green bg-green-soft/50' : 'border-line hover:border-faint'
                  }`}
                >
                  <input type="radio" name="type" value={t.value} checked={on} onChange={() => set('type', t.value as AcademyType)} className="sr-only" />
                  <span aria-hidden="true" className="text-2xl">
                    {t.icon}
                  </span>
                  <strong className="text-ink">{t.title}</strong>
                  <span className="text-sm leading-snug text-muted">{t.text}</span>
                  <span
                    aria-hidden="true"
                    className={`absolute top-3 right-3 grid size-5 place-items-center rounded-full border-2 text-[10px] font-bold transition ${on ? 'border-green bg-green text-white' : 'border-line'}`}
                  >
                    {on && '✓'}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        {/* 2. About you */}
        <fieldset className="grid gap-4">
          <Legend step={2}>About you</Legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id={`${id}-name`} label="Full name" required error={err('name')}>
              <input id={`${id}-name`} value={form.name} onChange={(e) => set('name', e.target.value)} maxLength={100} autoComplete="name" required aria-invalid={!!err('name')} aria-describedby={describe('name')} className={inputCls} />
            </Field>
            <Field id={`${id}-email`} label="Email" required error={err('email')}>
              <input id={`${id}-email`} type="email" value={form.email} onChange={(e) => set('email', e.target.value)} maxLength={150} autoComplete="email" required aria-invalid={!!err('email')} aria-describedby={describe('email')} className={inputCls} />
            </Field>
            <Field id={`${id}-phone`} label="Phone or WhatsApp" required error={err('phone')}>
              <input id={`${id}-phone`} type="tel" value={form.phone} onChange={(e) => set('phone', e.target.value)} maxLength={30} autoComplete="tel" placeholder="+94 77 123 4567" required aria-invalid={!!err('phone')} aria-describedby={describe('phone')} className={inputCls} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field id={`${id}-country`} label="Country" required error={err('country')}>
                <input id={`${id}-country`} value={form.country} onChange={(e) => set('country', e.target.value)} maxLength={80} autoComplete="country-name" placeholder="Sri Lanka" required aria-invalid={!!err('country')} aria-describedby={describe('country')} className={inputCls} />
              </Field>
              <Field id={`${id}-city`} label="City" error={err('city')}>
                <input id={`${id}-city`} value={form.city} onChange={(e) => set('city', e.target.value)} maxLength={80} autoComplete="address-level2" aria-invalid={!!err('city')} aria-describedby={describe('city')} className={inputCls} />
              </Field>
            </div>
          </div>
        </fieldset>

        {/* 3. Background */}
        <fieldset className="grid gap-4">
          <Legend step={3}>Your background</Legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id={`${id}-current_status`} label="What do you do now?" required error={err('current_status')}>
              <select id={`${id}-current_status`} value={form.current_status} onChange={(e) => set('current_status', e.target.value)} required aria-invalid={!!err('current_status')} aria-describedby={describe('current_status')} className={inputCls}>
                <option value="">Choose one…</option>
                {r.current.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field id={`${id}-education`} label="Highest education" error={err('education')}>
              <input id={`${id}-education`} value={form.education} onChange={(e) => set('education', e.target.value)} maxLength={150} placeholder="e.g. A/L, diploma in accounting" aria-invalid={!!err('education')} aria-describedby={describe('education')} className={inputCls} />
            </Field>
          </div>
          <Choice
            id={`${id}-experience`}
            label="Have you used an ERP or accounts software before?"
            required
            options={r.experience}
            value={form.experience}
            onChange={(v) => set('experience', v)}
            error={err('experience')}
          />
        </fieldset>

        {/* 4. Training (learners) */}
        {learns && (
          <fieldset className="register-reveal grid gap-4">
            <Legend step={4}>Your training</Legend>
            <div className="grid gap-2">
              <span className="text-sm font-semibold text-ink">
                What would you like to learn? <span className="font-normal text-muted">Pick any.</span>
              </span>
              <div className="flex flex-wrap gap-2">
                {academy.modules.items.map((m) => {
                  const on = form.interests.includes(m.title);
                  return (
                    <label
                      key={m.title}
                      className={`cursor-pointer rounded-full border px-4 py-2 text-sm font-semibold transition has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-green-soft ${
                        on ? 'border-green bg-green text-white' : 'border-line bg-white text-ink hover:border-faint'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() => set('interests', on ? form.interests.filter((x) => x !== m.title) : [...form.interests, m.title])}
                        className="sr-only"
                      />
                      {on && <span aria-hidden="true">✓ </span>}
                      {m.title}
                    </label>
                  );
                })}
              </div>
            </div>
            <Choice id={`${id}-study_mode`} label="How would you like to study?" options={r.modes} value={form.study_mode} onChange={(v) => set('study_mode', v)} error={err('study_mode')} />
          </fieldset>
        )}

        {/* 4/5. The job (job seekers) */}
        {jobs && (
          <fieldset className="register-reveal grid gap-4">
            <Legend step={learns ? 5 : 4}>The job you want</Legend>
            <Field id={`${id}-job_roles`} label="What kind of work are you looking for?" required error={err('job_roles')}>
              <input
                id={`${id}-job_roles`}
                value={form.job_roles}
                onChange={(e) => set('job_roles', e.target.value)}
                maxLength={200}
                placeholder="e.g. Accounts assistant, store keeper, data entry"
                required
                aria-invalid={!!err('job_roles')}
                aria-describedby={describe('job_roles')}
                className={inputCls}
              />
            </Field>
            <Field id={`${id}-cv_link`} label="Link to your CV or LinkedIn" hint="Optional" error={err('cv_link')}>
              <input id={`${id}-cv_link`} type="url" value={form.cv_link} onChange={(e) => set('cv_link', e.target.value)} maxLength={255} placeholder="https://" aria-invalid={!!err('cv_link')} aria-describedby={describe('cv_link')} className={inputCls} />
            </Field>
            <Check checked={form.share_with_employers} onChange={(v) => set('share_with_employers', v)}>
              {r.share}
            </Check>
          </fieldset>
        )}

        {/* Last: message and consent */}
        <div className="grid gap-4 border-t border-line pt-6">
          <Field id={`${id}-message`} label="Anything else we should know?" hint="Optional" error={err('message')}>
            <textarea id={`${id}-message`} value={form.message} onChange={(e) => set('message', e.target.value)} maxLength={1500} rows={3} placeholder="Questions, the best time to call, …" aria-invalid={!!err('message')} aria-describedby={describe('message')} className={`${inputCls} resize-y`} />
          </Field>

          {/* Bots fill in every field; people never see this one. */}
          <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
            <label>
              Fax
              <input tabIndex={-1} autoComplete="off" value={form.fax} onChange={(e) => set('fax', e.target.value)} />
            </label>
          </div>

          <Check id={`${id}-consent`} checked={form.consent} onChange={(v) => set('consent', v)} error={err('consent')} required>
            {r.consent}
          </Check>
          <p className="text-xs text-muted">🔒 {r.privacy}</p>
        </div>

        {error && (
          <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          className="group inline-flex items-center justify-center gap-2 rounded-full bg-gold px-8 py-4 text-lg font-bold text-ink shadow-[0_14px_30px_-14px_rgba(245,181,37,0.9)] transition hover:-translate-y-0.5 hover:bg-gold-hover disabled:cursor-wait disabled:opacity-70 sm:justify-self-start"
        >
          {busy ? 'Sending…' : 'Register now'}
          {!busy && (
            <span aria-hidden="true" className="transition-transform group-hover:translate-x-1">
              →
            </span>
          )}
        </button>
      </form>
    </div>
  );
}
