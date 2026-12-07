import type { ReactNode } from 'react';

/**
 * Pieces shared by the website's public forms (academy registration, custom ERP request): numbered step headings,
 * labelled fields with their error, pill choices and checkboxes. Field errors come from the API's `errors`.
 */

export const inputCls =
  'w-full rounded-xl border border-line bg-white px-4 py-3 text-[15px] text-ink outline-none transition placeholder:text-faint focus:border-green focus:ring-4 focus:ring-green-soft aria-[invalid=true]:border-red-300';

/** A numbered step heading for a <fieldset>. */
export function Legend({ step, children }: { step: number; children: ReactNode }) {
  return (
    <legend className="flex items-center gap-3 text-lg font-bold tracking-[-0.02em] text-ink">
      <span aria-hidden="true" className="grid size-8 place-items-center rounded-full bg-ink text-sm text-gold">
        {step}
      </span>
      {children}
    </legend>
  );
}

export function Field({ id, label, hint, required, error, children }: { id: string; label: string; hint?: string; required?: boolean; error?: string; children: ReactNode }) {
  return (
    <div className="grid content-start gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold text-ink">
        {label}
        {required && <span className="text-red-600"> *</span>}
        {hint && <span className="font-normal text-muted"> · {hint}</span>}
      </label>
      {children}
      {error && (
        <span id={`${id}-error`} className="text-sm text-red-700">
          {error}
        </span>
      )}
    </div>
  );
}

/** A short single choice shown as pills (radio buttons). */
export function Choice({
  id,
  label,
  options,
  value,
  onChange,
  required,
  error,
}: {
  id: string;
  label: string;
  options: { value: string; label: string }[];
  value: string;
  onChange: (v: string) => void;
  required?: boolean;
  error?: string;
}) {
  return (
    <div role="radiogroup" aria-labelledby={`${id}-label`} aria-describedby={error ? `${id}-error` : undefined} className="grid gap-2">
      <span id={`${id}-label`} className="text-sm font-semibold text-ink">
        {label}
        {required && <span className="text-red-600"> *</span>}
      </span>
      <div className="flex flex-wrap gap-2">
        {options.map((o, i) => {
          const on = value === o.value;
          return (
            <label
              key={o.value}
              className={`cursor-pointer rounded-full border px-4 py-2 text-sm font-semibold transition has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-green-soft ${
                on ? 'border-ink bg-ink text-white' : 'border-line bg-white text-ink hover:border-faint'
              }`}
            >
              <input id={i === 0 ? id : undefined} type="radio" name={id} value={o.value} checked={on} onChange={() => onChange(o.value)} className="sr-only" />
              {o.label}
            </label>
          );
        })}
      </div>
      {error && (
        <span id={`${id}-error`} className="text-sm text-red-700">
          {error}
        </span>
      )}
    </div>
  );
}

export function Check({ id, checked, onChange, required, error, children }: { id?: string; checked: boolean; onChange: (v: boolean) => void; required?: boolean; error?: string; children: ReactNode }) {
  return (
    <div className="grid gap-1">
      <label className="flex cursor-pointer items-start gap-3 text-[15px] text-ink">
        <input
          id={id}
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          aria-invalid={!!error}
          aria-describedby={error && id ? `${id}-error` : undefined}
          className="mt-1 size-[18px] shrink-0 accent-green"
        />
        <span>
          {children}
          {required && <span className="text-red-600"> *</span>}
        </span>
      </label>
      {error && (
        <span id={id ? `${id}-error` : undefined} className="pl-8 text-sm text-red-700">
          {error}
        </span>
      )}
    </div>
  );
}
