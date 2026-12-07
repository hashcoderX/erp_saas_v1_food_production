'use client';

import { useEffect, useState } from 'react';
import { adminApi, fmtMoney, type CatalogueItem, type Plan } from '@/lib/admin';
import { Badge, btnOutline, btnPrimary, inputCls, Notice, Panel } from '@/components/admin/ui';
import Skeleton from '@/components/ui/Skeleton';

export default function PlansPage() {
  const [data, setData] = useState<{ plans: Plan[]; catalogue: CatalogueItem[] } | null>(null);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState('');
  const [editing, setEditing] = useState<string | null>(null);

  // Bring the editor into view when a plan's Edit button is pressed.
  useEffect(() => {
    if (editing) document.getElementById(`edit-${editing}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [editing]);

  useEffect(() => {
    let active = true;
    adminApi.plans().then(
      (d) => active && setData(d),
      (e: Error) => active && setError(e.message)
    );
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink">Plans &amp; features</h1>
          <p className="mt-1 max-w-3xl text-sm text-muted">
            A plan sets the price, how often it is charged and which features its companies get. Feature changes apply to every company on the plan straight
            away (unless a company has its own setting). A new price applies from each company&apos;s next charge.
          </p>
        </div>
        {data && !creating && (
          <button type="button" className={btnPrimary} onClick={() => setCreating(true)}>
            New plan
          </button>
        )}
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {created && <Notice tone="ok">{created}</Notice>}
      {!data && !error && <Skeleton className="h-96 rounded-2xl" />}
      {data && creating && (
        <NewPlanForm
          catalogue={data.catalogue}
          template={data.plans.find((p) => p.is_default) ?? data.plans[0]}
          existing={data.plans}
          onEditPlan={(planCode) => {
            setCreated('');
            setEditing(planCode);
          }}
          onCancel={() => setCreating(false)}
          onCreated={(plan, message) => {
            setData((d) => d && { ...d, plans: [...d.plans, plan] });
            setCreated(message);
            setCreating(false);
          }}
        />
      )}
      {data && (
        <section aria-label="Saved plans" className="grid gap-3">
          <h2 className="text-sm font-bold uppercase tracking-wide text-muted">
            Saved plans ({data.plans.length})
          </h2>
          {data.plans.length === 0 ? (
            <p className="text-sm text-muted">No plans yet. Create one with New plan.</p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {[...data.plans]
                .sort((a, b) => Number(a.price) - Number(b.price))
                .map((p) => (
                  <PlanCard
                    key={p.code}
                    plan={p}
                    catalogue={data.catalogue}
                    editing={editing === p.code}
                    onEdit={() => {
                      setEditing(editing === p.code ? null : p.code);
                      setCreated('');
                    }}
                  />
                ))}
            </div>
          )}
        </section>
      )}
      {data &&
        data.plans
          .filter((p) => p.code === editing)
          .map((p) => (
            <div key={p.code} id={`edit-${p.code}`}>
              <PlanEditor
                plan={p}
                catalogue={data.catalogue}
                onClose={() => setEditing(null)}
                onSaved={(saved, message) => {
                  // The code may have changed: replace the plan that was being edited.
                  setData((d) => d && { ...d, plans: d.plans.map((x) => (x.code === p.code ? saved : x)) });
                  setEditing(saved.code);
                  if (saved.code !== p.code) setCreated(`${message} Code is now "${saved.code}".`);
                }}
              />
            </div>
          ))}
    </div>
  );
}

/** A saved plan at a glance: price, interval, companies on it and the features it includes. */
function PlanCard({ plan, catalogue, editing, onEdit }: { plan: Plan; catalogue: CatalogueItem[]; editing: boolean; onEdit: () => void }) {
  const included = catalogue.filter((c) => plan.features.includes(c.key));
  const missing = catalogue.filter((c) => !plan.features.includes(c.key));
  const perMonth = plan.interval_days !== 30 && plan.interval_days > 0 ? (Number(plan.price) / plan.interval_days) * 30 : null;

  return (
    <article
      className={`flex flex-col rounded-2xl border bg-white p-5 transition ${editing ? 'border-green ring-2 ring-green-soft' : plan.is_active ? 'border-line' : 'border-dashed border-line opacity-80'}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-lg font-extrabold tracking-tight text-ink">{plan.name}</h3>
        <span className="font-mono text-xs text-muted">{plan.code}</span>
      </div>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {plan.is_default && <Badge tone="gold">New sign-ups</Badge>}
        {plan.is_active ? <Badge tone="green">Offered</Badge> : <Badge>Hidden</Badge>}
        <Badge tone="blue">
          {plan.companies} {plan.companies === 1 ? 'company' : 'companies'}
        </Badge>
      </div>

      <p className="mt-4">
        <span className="text-3xl font-extrabold tracking-tight text-ink">{fmtMoney(plan.price, plan.currency)}</span>
        <span className="text-sm text-muted"> / {plan.interval_days === 1 ? 'day' : `${plan.interval_days} days`}</span>
      </p>
      {perMonth !== null && <p className="text-xs text-muted">≈ {fmtMoney(Math.round(perMonth * 100) / 100, plan.currency)} per 30 days</p>}

      <p className="mt-4 text-xs font-semibold text-muted">
        {included.length} of {catalogue.length} features
      </p>
      <ul className="mt-2 grid gap-1 text-sm">
        {included.map((c) => (
          <li key={c.key} className="flex gap-2 text-ink">
            <span aria-hidden className="font-bold text-green">✓</span>
            {c.label}
          </li>
        ))}
        {missing.map((c) => (
          <li key={c.key} className="flex gap-2 text-muted line-through decoration-faint">
            <span aria-hidden className="no-underline">–</span>
            <span className="sr-only">Not included: </span>
            {c.label}
          </li>
        ))}
      </ul>

      <div className="mt-auto pt-4">
        <button type="button" className={`${editing ? btnPrimary : btnOutline} w-full`} onClick={onEdit} aria-expanded={editing}>
          {editing ? 'Close editor' : 'Edit plan'}
        </button>
      </div>
    </article>
  );
}

/** A new plan such as Pro. Starts from the sign-up plan's currency, interval and features. */
function NewPlanForm({
  catalogue,
  template,
  existing,
  onEditPlan,
  onCancel,
  onCreated,
}: {
  catalogue: CatalogueItem[];
  template: Plan | undefined;
  existing: Plan[];
  onEditPlan: (code: string) => void;
  onCancel: () => void;
  onCreated: (plan: Plan, message: string) => void;
}) {
  const [name, setName] = useState('Pro');
  const [code, setCode] = useState('pro');
  const [codeTouched, setCodeTouched] = useState(false);
  const [price, setPrice] = useState('');
  const [currency, setCurrency] = useState(template?.currency ?? 'USD');
  const [days, setDays] = useState(String(template?.interval_days ?? 30));
  const [features, setFeatures] = useState<string[]>(catalogue.map((c) => c.key));
  const [active, setActive] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const slug = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 30);
  const takenBy = existing.find((p) => p.code === code);
  // The first free code like "basic-2", "basic-3"…
  const freeCode = (base: string) => {
    for (let i = 2; ; i++) {
      const candidate = `${base.slice(0, 27)}-${i}`;
      if (!existing.some((p) => p.code === candidate)) return candidate;
    }
  };
  const valid =
    !takenBy &&
    name.trim() !== '' &&
    /^[a-z0-9][a-z0-9_-]{1,29}$/.test(code) &&
    price !== '' &&
    Number(price) >= 0 &&
    /^[A-Za-z]{3}$/.test(currency) &&
    Number.isInteger(Number(days)) &&
    Number(days) >= 1 &&
    Number(days) <= 366;

  async function create() {
    setBusy(true);
    setError('');
    try {
      const r = await adminApi.createPlan({ code, name: name.trim(), price: Number(price), currency: currency.toUpperCase(), interval_days: Number(days), features, is_active: active });
      onCreated(r.plan, r.message);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Panel title="New plan">
      {error && (
        <div className="mb-3">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr_1fr_1fr] sm:items-end">
        <label className="grid gap-1 text-xs font-semibold text-muted">
          Name
          <input
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (!codeTouched) setCode(slug(e.target.value));
            }}
            maxLength={60}
            className={inputCls}
          />
        </label>
        <label className="grid gap-1 text-xs font-semibold text-muted">
          Code
          <input
            value={code}
            onChange={(e) => {
              setCodeTouched(true);
              setCode(slug(e.target.value));
            }}
            maxLength={30}
            className={`${inputCls} font-mono ${takenBy ? 'border-red-300' : ''}`}
            aria-invalid={!!takenBy}
          />
        </label>
        <label className="grid gap-1 text-xs font-semibold text-muted">
          Price
          <input type="number" min={0} step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} className={inputCls} placeholder="e.g. 200" />
        </label>
        <label className="grid gap-1 text-xs font-semibold text-muted">
          Currency
          <input value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase().slice(0, 3))} maxLength={3} className={inputCls} />
        </label>
        <label className="grid gap-1 text-xs font-semibold text-muted">
          Every (days)
          <input type="number" min={1} max={366} value={days} onChange={(e) => setDays(e.target.value)} className={inputCls} />
        </label>
      </div>

      {takenBy && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">
          <span>
            The code <span className="font-mono font-semibold">{code}</span> is already used by your <strong>{takenBy.name}</strong> plan. Codes must be unique.
          </span>
          <button
            type="button"
            className="rounded-full border border-red-200 bg-white px-3 py-1 text-xs font-bold text-red-800 hover:bg-red-100"
            onClick={() => {
              setCodeTouched(true);
              setCode(freeCode(code));
            }}
          >
            Use {freeCode(code)}
          </button>
          <button
            type="button"
            className="rounded-full border border-red-200 bg-white px-3 py-1 text-xs font-bold text-red-800 hover:bg-red-100"
            onClick={() => onEditPlan(takenBy.code)}
          >
            Change {takenBy.name}&apos;s code instead
          </button>
        </div>
      )}

      <fieldset className="mt-4">
        <legend className="mb-2 flex w-full items-center justify-between gap-2 text-xs font-semibold text-muted">
          <span>
            Included features ({features.length} of {catalogue.length})
          </span>
          <span className="flex gap-3">
            <button type="button" className="font-semibold text-green hover:underline" onClick={() => setFeatures(catalogue.map((c) => c.key))}>
              All
            </button>
            <button type="button" className="font-semibold text-green hover:underline" onClick={() => setFeatures([])}>
              None
            </button>
          </span>
        </legend>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {catalogue.map((c) => (
            <label key={c.key} className={`flex cursor-pointer gap-3 rounded-xl border p-3 ${features.includes(c.key) ? 'border-green/30 bg-green-soft/40' : 'border-line'}`}>
              <input
                type="checkbox"
                checked={features.includes(c.key)}
                onChange={() => setFeatures((f) => (f.includes(c.key) ? f.filter((k) => k !== c.key) : [...f, c.key]))}
                className="mt-0.5 h-4 w-4 shrink-0 accent-green"
              />
              <span>
                <span className="block text-sm font-semibold text-ink">{c.label}</span>
                <span className="block text-xs text-muted">{c.description}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-sm font-semibold text-ink">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-4 w-4 accent-green" />
          Offered (companies can be moved to it)
        </label>
        <div className="flex gap-2">
          <button type="button" className={btnOutline} onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button type="button" className={btnPrimary} disabled={!valid || busy} onClick={() => void create()}>
            {busy ? 'Creating…' : 'Create plan'}
          </button>
        </div>
      </div>
    </Panel>
  );
}

function PlanEditor({ plan, catalogue, onSaved, onClose }: { plan: Plan; catalogue: CatalogueItem[]; onSaved: (p: Plan, message: string) => void; onClose?: () => void }) {
  const [name, setName] = useState(plan.name);
  const [code, setCode] = useState(plan.code);
  const [price, setPrice] = useState(String(plan.price));
  const [days, setDays] = useState(String(plan.interval_days));
  const [active, setActive] = useState(plan.is_active);
  const [features, setFeatures] = useState<string[]>(plan.features);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const codeOk = /^[a-z0-9][a-z0-9_-]{1,29}$/.test(code);
  const dirty =
    name !== plan.name ||
    code !== plan.code ||
    Number(price) !== plan.price ||
    Number(days) !== plan.interval_days ||
    active !== plan.is_active ||
    features.length !== plan.features.length ||
    features.some((f) => !plan.features.includes(f));
  const valid = codeOk && name.trim() !== '' && price !== '' && Number(price) >= 0 && Number.isInteger(Number(days)) && Number(days) >= 1;

  function toggle(key: string) {
    setFeatures((f) => (f.includes(key) ? f.filter((k) => k !== key) : [...f, key]));
  }

  async function save() {
    const removed = plan.features.filter((f) => !features.includes(f));
    if (removed.length && plan.companies > 0) {
      const labels = removed.map((k) => catalogue.find((c) => c.key === k)?.label ?? k).join(', ');
      if (!window.confirm(`Turn off ${labels} for ${plan.companies} ${plan.companies === 1 ? 'company' : 'companies'} on ${plan.name}? Their data is kept, but they can no longer make changes there.`)) return;
    }
    if (code !== plan.code && !window.confirm(`Change ${plan.name}'s code from "${plan.code}" to "${code}"? Its ${plan.companies} ${plan.companies === 1 ? 'company moves' : 'companies move'} with it.`)) return;
    setBusy(true);
    setFlash(null);
    try {
      const r = await adminApi.savePlan(plan.code, { ...(code !== plan.code ? { code } : {}), name: name.trim(), price: Number(price), interval_days: Number(days), features, is_active: active });
      setFlash({ tone: 'ok', text: r.message });
      onSaved(r.plan, r.message);
      setBusy(false);
    } catch (e) {
      setFlash({ tone: 'error', text: (e as Error).message });
      setBusy(false);
    }
  }

  return (
    <Panel
      title={
        <span className="flex flex-wrap items-center gap-2">
          Edit {plan.name}
          <span className="font-mono text-xs font-normal text-muted">{plan.code}</span>
          {plan.is_default && <Badge tone="gold">New sign-ups</Badge>}
          {!plan.is_active && <Badge>Hidden</Badge>}
          <Badge tone="blue">
            {plan.companies} {plan.companies === 1 ? 'company' : 'companies'}
          </Badge>
        </span>
      }
      action={
        onClose && (
          <button type="button" className={btnOutline} onClick={onClose} disabled={busy}>
            Close
          </button>
        )
      }
    >
      {flash && (
        <div className="mb-3">
          <Notice tone={flash.tone}>{flash.text}</Notice>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr_1fr_auto] sm:items-end">
        <label className="grid gap-1 text-xs font-semibold text-muted">
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} className={inputCls} />
        </label>
        <label className="grid gap-1 text-xs font-semibold text-muted">
          Code
          <input
            value={code}
            onChange={(e) =>
              setCode(
                e.target.value
                  .toLowerCase()
                  .replace(/[^a-z0-9_-]+/g, '-')
                  .slice(0, 30)
              )
            }
            maxLength={30}
            className={`${inputCls} font-mono ${codeOk ? '' : 'border-red-300'}`}
            aria-invalid={!codeOk}
            title="Lowercase letters, numbers, - and _"
          />
        </label>
        <label className="grid gap-1 text-xs font-semibold text-muted">
          Price ({plan.currency})
          <input type="number" min={0} step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} className={inputCls} />
        </label>
        <label className="grid gap-1 text-xs font-semibold text-muted">
          Charged every (days)
          <input type="number" min={1} max={366} value={days} onChange={(e) => setDays(e.target.value)} className={inputCls} />
        </label>
        <label className="flex items-center gap-2 pb-2 text-sm font-semibold text-ink">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-4 w-4 accent-green" disabled={plan.is_default} />
          Offered
        </label>
      </div>

      <fieldset className="mt-4">
        <legend className="mb-2 flex w-full items-center justify-between gap-2 text-xs font-semibold text-muted">
          <span>
            Included features ({features.length} of {catalogue.length})
          </span>
          <span className="flex gap-3">
            <button type="button" className="font-semibold text-green hover:underline" onClick={() => setFeatures(catalogue.map((c) => c.key))}>
              All
            </button>
            <button type="button" className="font-semibold text-green hover:underline" onClick={() => setFeatures([])}>
              None
            </button>
          </span>
        </legend>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {catalogue.map((c) => (
            <label key={c.key} className={`flex cursor-pointer gap-3 rounded-xl border p-3 ${features.includes(c.key) ? 'border-green/30 bg-green-soft/40' : 'border-line'}`}>
              <input type="checkbox" checked={features.includes(c.key)} onChange={() => toggle(c.key)} className="mt-0.5 h-4 w-4 shrink-0 accent-green" />
              <span>
                <span className="block text-sm font-semibold text-ink">{c.label}</span>
                <span className="block text-xs text-muted">{c.description}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="mt-4 flex justify-end gap-2">
        {dirty && (
          <button
            type="button"
            className={btnOutline}
            disabled={busy}
            onClick={() => {
              setName(plan.name);
              setCode(plan.code);
              setPrice(String(plan.price));
              setDays(String(plan.interval_days));
              setActive(plan.is_active);
              setFeatures(plan.features);
            }}
          >
            Undo
          </button>
        )}
        <button type="button" className={btnPrimary} disabled={!dirty || !valid || busy} onClick={() => void save()}>
          {busy ? 'Saving…' : 'Save plan'}
        </button>
      </div>
    </Panel>
  );
}
