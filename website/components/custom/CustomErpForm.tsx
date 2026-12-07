'use client';

import { useId, useRef, useState } from 'react';
import { Check, Choice, Field, inputCls, Legend } from '@/components/forms/FormParts';
import { customErp } from '@/lib/content';
import { openChat } from '@/lib/chat';
import { CustomErpError, requestCustomErp, type CustomErpForm as Form, type CustomErpResult } from '@/lib/customErp';

const f = customErp.form;

const blank = (): Form => ({
  industry: '',
  company: '',
  contact_name: '',
  role: '',
  email: '',
  phone: '',
  country: '',
  city: '',
  company_size: '',
  locations: '',
  modules: [],
  current_system: '',
  timeline: '',
  contact_by: '',
  requirements: '',
  consent: false,
  fax: '',
});

/** /custom-erp: a business in another industry tells us how it works, so we can fit Ceylon ERP to it. */
export default function CustomErpForm({ initialIndustry = '' }: { initialIndustry?: string }) {
  const known = (customErp.examples as string[]).includes(initialIndustry);
  const [form, setForm] = useState<Form>(() => ({ ...blank(), industry: initialIndustry }));
  const [other, setOther] = useState(initialIndustry !== '' && !known);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [done, setDone] = useState<CustomErpResult | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const id = useId();

  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm((x) => ({ ...x, [key]: value }));
    if (fields[key])
      setFields((all) => {
        const rest = { ...all };
        delete rest[key];
        return rest;
      });
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setFields({});
    try {
      setDone(await requestCustomErp(form));
      top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) {
      const e2 = err as CustomErpError;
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
          🤝
        </span>
        <h3 className="mt-5 text-3xl font-bold tracking-[-0.04em] text-ink">{f.done.title}</h3>
        <p className="mx-auto mt-3 max-w-[480px] text-muted">{f.done.text}</p>
        <p className="mx-auto mt-6 inline-grid rounded-2xl border border-dashed border-gold bg-gold-soft px-6 py-3">
          <span className="text-xs font-bold tracking-[0.16em] text-gold-ink">YOUR REFERENCE</span>
          <span className="font-mono text-2xl font-bold tracking-wider text-ink">{done.reference}</span>
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <button type="button" onClick={() => openChat(f.done.askMessage)} className="rounded-full bg-gold px-6 py-3 font-bold text-ink transition hover:-translate-y-0.5 hover:bg-gold-hover">
            {f.done.ask}
          </button>
          <button
            type="button"
            onClick={() => {
              setForm(blank());
              setOther(false);
              setDone(null);
            }}
            className="rounded-full border border-line bg-white px-6 py-3 font-bold text-ink transition hover:-translate-y-0.5 hover:border-faint"
          >
            {f.done.again}
          </button>
        </div>
      </div>
    );
  }

  const err = (key: string) => fields[key];
  const describe = (key: string) => (fields[key] ? `${id}-${key}-error` : undefined);
  const chip = (on: boolean) =>
    `cursor-pointer rounded-full border px-4 py-2 text-sm font-semibold transition has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-green-soft ${
      on ? 'border-green bg-green text-white' : 'border-line bg-white text-ink hover:border-faint'
    }`;

  return (
    <div ref={top} className="scroll-mt-28">
      <form onSubmit={submit} noValidate className="grid gap-8 rounded-[2rem] border border-line bg-white p-6 shadow-[0_30px_60px_-40px_rgba(32,35,34,0.45)] sm:p-9">
        {/* 1. Industry */}
        <fieldset className="grid gap-3" aria-describedby={describe('industry')}>
          <Legend step={1}>Your industry</Legend>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Industry">
            {customErp.examples.map((name) => {
              const on = !other && form.industry === name;
              return (
                <label key={name} className={chip(on)}>
                  <input
                    type="radio"
                    name={`${id}-industry`}
                    id={name === customErp.examples[0] ? `${id}-industry` : undefined}
                    checked={on}
                    onChange={() => {
                      setOther(false);
                      set('industry', name);
                    }}
                    className="sr-only"
                  />
                  {name}
                </label>
              );
            })}
            <label className={chip(other)}>
              <input
                type="radio"
                name={`${id}-industry`}
                checked={other}
                onChange={() => {
                  setOther(true);
                  set('industry', '');
                }}
                className="sr-only"
              />
              {f.other}…
            </label>
          </div>
          {other && (
            <div className="register-reveal">
              <label htmlFor={`${id}-industry-other`} className="sr-only">
                Your industry
              </label>
              <input
                id={`${id}-industry-other`}
                value={form.industry}
                onChange={(e) => set('industry', e.target.value)}
                maxLength={80}
                placeholder="Type your industry, e.g. Tea estate, Ice factory, Hotel laundry"
                autoFocus
                aria-invalid={!!err('industry')}
                className={inputCls}
              />
            </div>
          )}
          {err('industry') && (
            <span id={`${id}-industry-error`} className="text-sm text-red-700">
              {err('industry')}
            </span>
          )}
        </fieldset>

        {/* 2. Company and contact */}
        <fieldset className="grid gap-4">
          <Legend step={2}>Your company</Legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id={`${id}-company`} label="Company name" required error={err('company')}>
              <input id={`${id}-company`} value={form.company} onChange={(e) => set('company', e.target.value)} maxLength={150} autoComplete="organization" aria-invalid={!!err('company')} aria-describedby={describe('company')} className={inputCls} />
            </Field>
            <Field id={`${id}-contact_name`} label="Your name" required error={err('contact_name')}>
              <input id={`${id}-contact_name`} value={form.contact_name} onChange={(e) => set('contact_name', e.target.value)} maxLength={100} autoComplete="name" aria-invalid={!!err('contact_name')} aria-describedby={describe('contact_name')} className={inputCls} />
            </Field>
            <Field id={`${id}-role`} label="Your role" hint="Optional" error={err('role')}>
              <input id={`${id}-role`} value={form.role} onChange={(e) => set('role', e.target.value)} maxLength={100} autoComplete="organization-title" placeholder="e.g. Owner, Operations Manager" aria-invalid={!!err('role')} aria-describedby={describe('role')} className={inputCls} />
            </Field>
            <Field id={`${id}-email`} label="Work email" required error={err('email')}>
              <input id={`${id}-email`} type="email" value={form.email} onChange={(e) => set('email', e.target.value)} maxLength={150} autoComplete="email" aria-invalid={!!err('email')} aria-describedby={describe('email')} className={inputCls} />
            </Field>
            <Field id={`${id}-phone`} label="Phone or WhatsApp" required error={err('phone')}>
              <input id={`${id}-phone`} type="tel" value={form.phone} onChange={(e) => set('phone', e.target.value)} maxLength={30} autoComplete="tel" placeholder="+94 77 123 4567" aria-invalid={!!err('phone')} aria-describedby={describe('phone')} className={inputCls} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field id={`${id}-country`} label="Country" required error={err('country')}>
                <input id={`${id}-country`} value={form.country} onChange={(e) => set('country', e.target.value)} maxLength={80} autoComplete="country-name" placeholder="Sri Lanka" aria-invalid={!!err('country')} aria-describedby={describe('country')} className={inputCls} />
              </Field>
              <Field id={`${id}-city`} label="City" error={err('city')}>
                <input id={`${id}-city`} value={form.city} onChange={(e) => set('city', e.target.value)} maxLength={80} autoComplete="address-level2" aria-invalid={!!err('city')} aria-describedby={describe('city')} className={inputCls} />
              </Field>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-[1fr_200px] sm:items-start">
            <Choice id={`${id}-company_size`} label="How many people work with you?" required options={f.sizes} value={form.company_size} onChange={(v) => set('company_size', v)} error={err('company_size')} />
            <Field id={`${id}-locations`} label="Locations" hint="Factories, shops…" error={err('locations')}>
              <input
                id={`${id}-locations`}
                type="number"
                inputMode="numeric"
                min={1}
                max={5000}
                value={form.locations}
                onChange={(e) => set('locations', e.target.value)}
                placeholder="e.g. 3"
                aria-invalid={!!err('locations')}
                aria-describedby={describe('locations')}
                className={inputCls}
              />
            </Field>
          </div>
        </fieldset>

        {/* 3. Needs */}
        <fieldset className="grid gap-4">
          <Legend step={3}>What you need</Legend>
          <div className="grid gap-2">
            <span className="text-sm font-semibold text-ink">
              What do you want to manage? <span className="font-normal text-muted">Pick any.</span>
            </span>
            <div className="flex flex-wrap gap-2">
              {f.modules.map((m) => {
                const on = form.modules.includes(m);
                return (
                  <label key={m} className={chip(on)}>
                    <input type="checkbox" checked={on} onChange={() => set('modules', on ? form.modules.filter((x) => x !== m) : [...form.modules, m])} className="sr-only" />
                    {on && <span aria-hidden="true">✓ </span>}
                    {m}
                  </label>
                );
              })}
            </div>
          </div>
          <Field id={`${id}-requirements`} label="Tell us how your business works" required error={err('requirements')}>
            <textarea
              id={`${id}-requirements`}
              value={form.requirements}
              onChange={(e) => set('requirements', e.target.value)}
              maxLength={4000}
              rows={5}
              placeholder={f.requirementsHint}
              aria-invalid={!!err('requirements')}
              aria-describedby={describe('requirements')}
              className={`${inputCls} resize-y leading-relaxed`}
            />
            <span className={`justify-self-end text-xs ${form.requirements.trim().length < 20 ? 'text-faint' : 'text-green'}`}>{form.requirements.length} / 4000</span>
          </Field>
          <Field id={`${id}-current_system`} label="What do you use today?" hint="Optional" error={err('current_system')}>
            <input id={`${id}-current_system`} value={form.current_system} onChange={(e) => set('current_system', e.target.value)} maxLength={150} placeholder="e.g. Excel, books, another software" aria-invalid={!!err('current_system')} aria-describedby={describe('current_system')} className={inputCls} />
          </Field>
        </fieldset>

        {/* 4. Timing and contact */}
        <fieldset className="grid gap-4">
          <Legend step={4}>Timing</Legend>
          <Choice id={`${id}-timeline`} label="When would you like to start?" required options={f.timelines} value={form.timeline} onChange={(v) => set('timeline', v)} error={err('timeline')} />
          <Choice id={`${id}-contact_by`} label="How should we contact you?" options={f.contactBy} value={form.contact_by} onChange={(v) => set('contact_by', v)} error={err('contact_by')} />
        </fieldset>

        <div className="grid gap-3 border-t border-line pt-6">
          {/* Bots fill in every field; people never see this one. */}
          <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
            <label>
              Fax
              <input tabIndex={-1} autoComplete="off" value={form.fax} onChange={(e) => set('fax', e.target.value)} />
            </label>
          </div>
          <Check id={`${id}-consent`} checked={form.consent} onChange={(v) => set('consent', v)} error={err('consent')} required>
            {f.consent}
          </Check>
          <p className="text-xs text-muted">🔒 {f.privacy}</p>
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
          {busy ? 'Sending…' : 'Send my request'}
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
