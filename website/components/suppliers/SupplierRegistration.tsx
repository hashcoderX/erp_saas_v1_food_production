'use client';

import { useRef, useState, type FormEvent } from 'react';
import Card from '@/components/ui/Card';
import { Field } from '@/components/register/RegisterFlow';
import { suppliers } from '@/lib/content';
import { site } from '@/lib/site';
import { registerSupplier, SupplierError, type SupplierFieldErrors, type SupplierForm, type SupplierOptions } from '@/lib/suppliers';

const EMPTY: SupplierForm = {
  company_name: '',
  contact_person: '',
  email: '',
  phone: '',
  address: '',
  district: '',
  serves: [],
  categories: [],
  description: '',
  website: '',
  business_reg_no: '',
  accept_terms: false,
  fax: '',
};

const chip = (on: boolean) =>
  `cursor-pointer select-none rounded-full border px-3 py-1.5 text-sm transition ${on ? 'border-green bg-green-soft font-semibold text-green' : 'border-line bg-white text-ink hover:border-faint'}`;

/** The supplier registration form, then a thank-you once it is sent (the listing waits for approval). */
export default function SupplierRegistration({ options }: { options: SupplierOptions }) {
  const [form, setForm] = useState<SupplierForm>(EMPTY);
  const [errors, setErrors] = useState<SupplierFieldErrors>({});
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState<{ company: string; email: string; message: string } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const set = <K extends keyof SupplierForm>(key: K, value: SupplierForm[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const toggle = (key: 'serves' | 'categories', value: string) => {
    const list = form[key];
    // Island-wide covers every district, so it replaces any districts chosen (and is replaced by them).
    if (key === 'serves' && value === options.island_wide) {
      set('serves', list.includes(value) ? [] : [value]);
      return;
    }
    const rest = list.filter((v) => v !== options.island_wide || key !== 'serves');
    set(key, rest.includes(value) ? rest.filter((v) => v !== value) : [...rest, value]);
  };

  // After a refused attempt, take the person to the first field that needs attention.
  const focusFirstError = () => setTimeout(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"] input, input[aria-invalid="true"], select[aria-invalid="true"], textarea[aria-invalid="true"]')?.focus(), 0);

  function check(): SupplierFieldErrors {
    const e: SupplierFieldErrors = {};
    if (form.company_name.trim().length < 2) e.company_name = 'Enter your business name.';
    if (form.contact_person.trim().length < 2) e.contact_person = 'Enter the name of the person companies should contact.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) e.email = 'Enter a valid email address.';
    if (!/^\+?[0-9 ]{9,16}$/.test(form.phone.trim())) e.phone = 'Enter a phone number, for example 077 123 4567.';
    if (!form.district) e.district = 'Choose the district you are based in.';
    if (form.serves.length === 0) e.serves = 'Choose at least one area you deliver to.';
    if (form.categories.length === 0) e.categories = 'Choose at least one thing you supply.';
    if (form.website.trim() && !/^https?:\/\/\S+\.\S+/.test(form.website.trim())) e.website = 'Enter the full address, for example https://example.lk';
    if (!form.accept_terms) e.accept_terms = 'Please accept the terms to continue.';
    return e;
  }

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    setMessage('');
    const found = check();
    if (Object.keys(found).length) {
      setErrors(found);
      setMessage('Please check the highlighted fields.');
      focusFirstError();
      return;
    }
    setSending(true);
    try {
      const r = await registerSupplier({ ...form, website: form.website.trim() });
      setDone({ company: form.company_name.trim(), email: form.email.trim(), message: r.message });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      const err = e instanceof SupplierError ? e : new SupplierError('Registration failed. Please try again.');
      setErrors(err.fields);
      setMessage(err.message);
      focusFirstError();
    } finally {
      setSending(false);
    }
  }

  if (done) {
    return (
      <Card className="p-6 sm:p-9">
        <div className="grid gap-4 py-4" role="status">
          <span aria-hidden="true" className="grid size-12 place-items-center rounded-full bg-green-soft text-2xl text-green">
            ✓
          </span>
          <h2 className="text-2xl font-bold tracking-[-0.03em] text-ink">Thank you, {done.company} is registered.</h2>
          <p className="text-muted">{done.message}</p>
          <ul className="grid gap-2 rounded-2xl bg-surface p-5 text-sm text-muted">
            <li>
              <strong className="text-ink">1.</strong> We check your details, usually within one working day.
            </li>
            <li>
              <strong className="text-ink">2.</strong> We email <strong className="text-ink">{done.email}</strong> when your listing is live.
            </li>
            <li>
              <strong className="text-ink">3.</strong> Food makers using Ceylon ERP find you and add you to their suppliers; we email you each time.
            </li>
          </ul>
          <p className="text-sm text-muted">
            Need to change something? Call{' '}
            <a href={site.phoneHref} className="font-semibold text-ink underline decoration-gold decoration-2 underline-offset-4">
              {site.phone}
            </a>
            .
          </p>
        </div>
      </Card>
    );
  }

  return (
    <Card className="p-6 sm:p-9">
      <form ref={formRef} onSubmit={submit} noValidate className="grid gap-5">
        <div>
          <h2 className="text-2xl font-bold tracking-[-0.03em] text-ink">Your business</h2>
          <p className="mt-1 text-sm text-muted">All fields are required unless marked optional.</p>
        </div>

        {message && (
          <p role="alert" className="rounded-xl border border-[#f3c9c0] bg-[#fdf1ee] px-4 py-3 text-sm text-[#9a3412]">
            {message}
          </p>
        )}

        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Business name" error={errors.company_name} className="sm:col-span-2">
            {(p) => <input {...p} value={form.company_name} onChange={(e) => set('company_name', e.target.value)} autoComplete="organization" maxLength={120} placeholder="e.g. Ruhunu Packaging (Pvt) Ltd" />}
          </Field>
          <Field label="Contact person" error={errors.contact_person}>
            {(p) => <input {...p} value={form.contact_person} onChange={(e) => set('contact_person', e.target.value)} autoComplete="name" maxLength={100} />}
          </Field>
          <Field label="Phone" error={errors.phone}>
            {(p) => <input {...p} type="tel" value={form.phone} onChange={(e) => set('phone', e.target.value)} autoComplete="tel" inputMode="tel" placeholder="077 123 4567" />}
          </Field>
          <Field label="Email" hint="Companies use this to reach you; we send approval news here." error={errors.email} className="sm:col-span-2">
            {(p) => <input {...p} type="email" value={form.email} onChange={(e) => set('email', e.target.value)} autoComplete="email" maxLength={150} />}
          </Field>
          <Field label="Address" optional error={errors.address} className="sm:col-span-2">
            {(p) => <input {...p} value={form.address} onChange={(e) => set('address', e.target.value)} autoComplete="street-address" maxLength={255} />}
          </Field>
          <Field label="District you are based in" error={errors.district}>
            {(p) => (
              <select {...p} value={form.district} onChange={(e) => set('district', e.target.value)}>
                <option value="">Choose…</option>
                {options.districts.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Business registration no." optional error={errors.business_reg_no}>
            {(p) => <input {...p} value={form.business_reg_no} onChange={(e) => set('business_reg_no', e.target.value)} maxLength={40} placeholder="e.g. PV 12345" />}
          </Field>
        </div>

        <fieldset className="grid gap-2 border-t border-line pt-5" aria-invalid={errors.categories ? true : undefined}>
          <legend className="text-lg font-bold tracking-[-0.02em] text-ink">What do you supply?</legend>
          <p className="text-sm text-muted">Choose everything that applies. Companies search the directory by these.</p>
          <div className="mt-1 flex flex-wrap gap-2">
            {options.categories.map((c) => (
              <label key={c.key} className={chip(form.categories.includes(c.key))}>
                <input type="checkbox" className="sr-only" checked={form.categories.includes(c.key)} onChange={() => toggle('categories', c.key)} />
                {c.label}
              </label>
            ))}
          </div>
          {errors.categories && <p className="text-sm text-[#b42318]">{errors.categories}</p>}
        </fieldset>

        <fieldset className="grid gap-2" aria-invalid={errors.serves ? true : undefined}>
          <legend className="text-lg font-bold tracking-[-0.02em] text-ink">Where do you deliver?</legend>
          <div className="mt-1 flex flex-wrap gap-2">
            <label className={chip(form.serves.includes(options.island_wide))}>
              <input type="checkbox" className="sr-only" checked={form.serves.includes(options.island_wide)} onChange={() => toggle('serves', options.island_wide)} />
              {options.island_wide}
            </label>
            {!form.serves.includes(options.island_wide) &&
              options.districts.map((d) => (
                <label key={d} className={chip(form.serves.includes(d))}>
                  <input type="checkbox" className="sr-only" checked={form.serves.includes(d)} onChange={() => toggle('serves', d)} />
                  {d}
                </label>
              ))}
          </div>
          {errors.serves && <p className="text-sm text-[#b42318]">{errors.serves}</p>}
        </fieldset>

        <div className="grid gap-5 border-t border-line pt-5">
          <Field label="About your products" optional hint="Brands, product range, minimum orders, delivery days… (up to 1,000 characters)" error={errors.description}>
            {(p) => <textarea {...p} rows={4} value={form.description} onChange={(e) => set('description', e.target.value)} maxLength={1000} />}
          </Field>
          <Field label="Website" optional error={errors.website}>
            {(p) => <input {...p} type="url" value={form.website} onChange={(e) => set('website', e.target.value)} maxLength={200} placeholder="https://" />}
          </Field>
        </div>

        {/* Hidden from people and screen readers; only bots fill it in. */}
        <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
          <label>
            Fax
            <input tabIndex={-1} autoComplete="off" value={form.fax} onChange={(e) => set('fax', e.target.value)} />
          </label>
        </div>

        <div>
          <label className="flex cursor-pointer items-start gap-3 text-sm text-ink">
            <input
              type="checkbox"
              checked={form.accept_terms}
              onChange={(e) => set('accept_terms', e.target.checked)}
              aria-invalid={errors.accept_terms ? true : undefined}
              aria-describedby={errors.accept_terms ? 'supplier-terms-error' : undefined}
              className="mt-0.5 size-4 shrink-0 accent-green"
            />
            <span>
              I agree that these business details are shown to companies using Ceylon ERP, accept the terms of service and privacy policy, and confirm I may register
              this business.
            </span>
          </label>
          {errors.accept_terms && (
            <p id="supplier-terms-error" className="mt-1.5 text-sm text-[#b42318]">
              {errors.accept_terms}
            </p>
          )}
        </div>

        <p className="rounded-2xl bg-surface p-4 text-sm text-muted">{suppliers.review}</p>

        <button
          type="submit"
          disabled={sending}
          className="inline-flex items-center justify-center gap-2 rounded-full border border-gold bg-gold px-6 py-3.5 font-bold text-ink transition hover:-translate-y-0.5 hover:bg-gold-hover disabled:cursor-wait disabled:opacity-70"
        >
          {sending ? 'Sending…' : 'Register as a supplier'}
        </button>
      </form>
    </Card>
  );
}
