'use client';

import { useEffect, useRef, useState } from 'react';
import { adminApi, fmtDate, type AdminStory, type StoryForm, type StoryResult } from '@/lib/admin';
import { INDUSTRIES } from '@/lib/platform';
import { Badge, btnDanger, btnOutline, btnPrimary, inputCls, Notice, Panel } from '@/components/admin/ui';
import Skeleton from '@/components/ui/Skeleton';

const MAX_RESULTS = 4;
const MAX_LOGO_BYTES = 1024 * 1024;

const emptyForm = (): StoryForm => ({ company: '', industry: '', place: '', person: '', role: '', quote: '', results: [], is_featured: false, is_published: true });

const formOf = (s: AdminStory): StoryForm => ({
  company: s.company,
  industry: s.industry,
  place: s.place ?? '',
  person: s.person,
  role: s.role ?? '',
  quote: s.quote,
  results: s.results,
  is_featured: s.is_featured,
  is_published: s.is_published,
});

/** Same order as the website: the featured story first, then by position. */
const websiteOrder = (rows: AdminStory[]) => [...rows].sort((a, b) => Number(b.is_featured) - Number(a.is_featured) || a.sort_order - b.sort_order || b.id - a.id);

/**
 * Admin › Customers: the customer stories on the website's home page. Published stories show on the website on the
 * next visit (saving tells the website to refresh); drafts stay here. One story can be featured: it is shown large,
 * with its results.
 */
export default function CustomersPage() {
  const [rows, setRows] = useState<AdminStory[] | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState<AdminStory | 'new' | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const editor = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    adminApi.stories().then(
      (r) => active && setRows(websiteOrder(r.rows)),
      (e: Error) => active && setError(e.message)
    );
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (editing) editor.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [editing]);

  const published = rows?.filter((r) => r.is_published).length ?? 0;

  /** Put a saved story in the list; featuring it un-features the others (as the server does). */
  function merge(story: AdminStory) {
    setRows((list) => {
      const others = (list ?? []).filter((r) => r.id !== story.id).map((r) => (story.is_featured ? { ...r, is_featured: false } : r));
      return websiteOrder([...others, story]);
    });
  }

  async function quickSave(story: AdminStory, change: Partial<StoryForm>, message: string) {
    setBusy(story.id);
    setError('');
    setNotice('');
    try {
      const r = await adminApi.saveStory(story.id, { ...formOf(story), ...change });
      merge(r.story);
      setNotice(message);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function remove(story: AdminStory) {
    setBusy(story.id);
    setError('');
    setNotice('');
    try {
      await adminApi.deleteStory(story.id);
      setRows((list) => (list ?? []).filter((r) => r.id !== story.id));
      if (editing !== 'new' && editing?.id === story.id) setEditing(null);
      setNotice(`${story.company}'s story was deleted.`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
      setConfirmDelete(null);
    }
  }

  async function move(story: AdminStory, step: -1 | 1) {
    if (!rows) return;
    const list = [...rows];
    const from = list.findIndex((r) => r.id === story.id);
    const to = from + step;
    if (to < 0 || to >= list.length || list[to].is_featured) return;
    [list[from], list[to]] = [list[to], list[from]];
    setRows(list);
    setBusy(story.id);
    setError('');
    try {
      setRows(websiteOrder(await adminApi.reorderStories(list.map((r) => r.id))));
    } catch (e) {
      setError((e as Error).message);
      setRows(rows);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink">Customers</h1>
          <p className="mt-1 max-w-3xl text-sm text-muted">
            Customer stories for the website&apos;s home page. Published stories show on the website straight away; drafts stay here until you publish
            them. The featured story is shown large, with its results. Only add a customer&apos;s words with their permission.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href="/#customers" target="_blank" rel="noreferrer" className={btnOutline}>
            View on website ↗
          </a>
          {rows && editing !== 'new' && (
            <button
              type="button"
              className={btnPrimary}
              onClick={() => {
                setNotice('');
                setEditing('new');
              }}
            >
              Add story
            </button>
          )}
        </div>
      </div>

      {error && <Notice tone="error">{error}</Notice>}
      {notice && <Notice tone="ok">{notice}</Notice>}
      {!rows && !error && <Skeleton className="h-72 rounded-2xl" />}

      {rows && (
        <div className="flex flex-wrap gap-2 text-sm">
          <Badge tone="green">{published} published</Badge>
          <Badge>{rows.length - published} drafts</Badge>
          {published === 0 && (
            <span className="text-muted">
              Nothing is published, so the Customer stories section and its menu link are hidden on the website.
            </span>
          )}
        </div>
      )}

      {editing && (
        <div ref={editor} className="scroll-mt-24">
          <StoryEditor
            key={editing === 'new' ? 'new' : editing.id}
            story={editing === 'new' ? null : editing}
            onCancel={() => setEditing(null)}
            onSaved={(story, message) => {
              merge(story);
              setEditing(null);
              setNotice(message);
            }}
          />
        </div>
      )}

      {rows && rows.length === 0 && !editing && (
        <Panel>
          <div className="grid justify-items-center gap-3 py-8 text-center">
            <p className="text-lg font-bold text-ink">No customer stories yet</p>
            <p className="max-w-md text-sm text-muted">Add your first story: the company, the person who said it, their words and (for the featured story) a few results.</p>
            <button type="button" className={btnPrimary} onClick={() => setEditing('new')}>
              Add story
            </button>
          </div>
        </Panel>
      )}

      {rows && rows.length > 0 && (
        <section aria-label="Stories" className="grid gap-3">
          <h2 className="text-sm font-bold tracking-wide text-muted uppercase">In website order</h2>
          <ol className="grid gap-3">
            {rows.map((s, i) => {
              const isBusy = busy === s.id;
              const canUp = i > 0 && !s.is_featured && !rows[i - 1].is_featured;
              const canDown = i < rows.length - 1 && !s.is_featured;
              return (
                <li
                  key={s.id}
                  className={`grid gap-4 rounded-2xl border bg-white p-4 sm:grid-cols-[auto_1fr_auto] sm:items-start sm:p-5 ${
                    s.is_featured ? 'border-gold ring-2 ring-gold-soft' : s.is_published ? 'border-line' : 'border-dashed border-line'
                  } ${isBusy ? 'opacity-60' : ''}`}
                >
                  <Mark story={s} />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-extrabold tracking-tight text-ink">{s.company}</h3>
                      {s.is_published ? <Badge tone="green">Published</Badge> : <Badge>Draft</Badge>}
                      {s.is_featured && <Badge tone="gold">★ Featured</Badge>}
                      <Badge tone="blue">{s.industry}</Badge>
                    </div>
                    <p className="mt-0.5 text-sm text-muted">
                      {[s.person, s.role, s.place].filter(Boolean).join(' · ')}
                    </p>
                    <p className="mt-2 line-clamp-2 text-sm text-ink">“{s.quote}”</p>
                    {s.results.length > 0 && (
                      <p className="mt-1.5 text-xs text-muted">
                        Results: {s.results.map((r) => `${r.value} ${r.label}`).join(' · ')}
                        {!s.is_featured && ' (shown only while featured)'}
                      </p>
                    )}
                    <p className="mt-1.5 text-xs text-faint">Changed {fmtDate(s.updated_at, true)}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 sm:max-w-[260px] sm:justify-end">
                    <span className="flex gap-1">
                      <button type="button" className={`${btnOutline} px-2.5`} disabled={!canUp || busy !== null} onClick={() => void move(s, -1)} aria-label={`Move ${s.company} up`}>
                        ↑
                      </button>
                      <button type="button" className={`${btnOutline} px-2.5`} disabled={!canDown || busy !== null} onClick={() => void move(s, 1)} aria-label={`Move ${s.company} down`}>
                        ↓
                      </button>
                    </span>
                    <button
                      type="button"
                      className={btnOutline}
                      disabled={busy !== null}
                      onClick={() => void quickSave(s, { is_published: !s.is_published }, s.is_published ? `${s.company} is hidden from the website.` : `${s.company} is on the website now.`)}
                    >
                      {s.is_published ? 'Unpublish' : 'Publish'}
                    </button>
                    {!s.is_featured && (
                      <button type="button" className={btnOutline} disabled={busy !== null} onClick={() => void quickSave(s, { is_featured: true }, `${s.company} is the featured story now.`)}>
                        Feature
                      </button>
                    )}
                    <button
                      type="button"
                      className={btnOutline}
                      disabled={busy !== null}
                      onClick={() => {
                        setNotice('');
                        setEditing(s);
                      }}
                    >
                      Edit
                    </button>
                    {confirmDelete === s.id ? (
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-red-800">
                        Delete?
                        <button type="button" className={btnDanger} disabled={busy !== null} onClick={() => void remove(s)}>
                          Yes, delete
                        </button>
                        <button type="button" className={btnOutline} onClick={() => setConfirmDelete(null)}>
                          No
                        </button>
                      </span>
                    ) : (
                      <button type="button" className={btnDanger} disabled={busy !== null} onClick={() => setConfirmDelete(s.id)}>
                        Delete
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      )}
    </div>
  );
}

/** The company logo, or its initials (as on the website). */
function Mark({ story, size = 56 }: { story: Pick<AdminStory, 'company' | 'logo'>; size?: number }) {
  if (story.logo) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={story.logo} alt="" className="shrink-0 rounded-full border border-line bg-white object-contain p-1" style={{ width: size, height: size }} />;
  }
  const initials =
    story.company
      .replace(/\(.*?\)/g, '')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0])
      .join('')
      .toUpperCase() || '?';
  return (
    <span aria-hidden="true" style={{ width: size, height: size }} className="grid shrink-0 place-items-center rounded-full bg-gold-soft text-sm font-extrabold text-gold-ink ring-1 ring-gold-ring">
      {initials}
    </span>
  );
}

/** Add or change a story, with a preview of how it looks on the website. */
function StoryEditor({ story, onCancel, onSaved }: { story: AdminStory | null; onCancel: () => void; onSaved: (story: AdminStory, message: string) => void }) {
  const [form, setForm] = useState<StoryForm>(() => (story ? formOf(story) : emptyForm()));
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(story?.logo ?? null);
  const [removeLogo, setRemoveLogo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  const fileInput = useRef<HTMLInputElement>(null);

  // Free a picked file's preview when it is replaced or the editor closes.
  useEffect(() => {
    if (!logoPreview?.startsWith('blob:')) return;
    return () => URL.revokeObjectURL(logoPreview);
  }, [logoPreview]);

  const set = <K extends keyof StoryForm>(key: K, value: StoryForm[K]) => setForm((f) => ({ ...f, [key]: value }));
  const setResult = (i: number, change: Partial<StoryResult>) => set('results', form.results.map((r, j) => (j === i ? { ...r, ...change } : r)));

  const valid = form.company.trim() && form.industry.trim() && form.person.trim() && form.quote.trim().length >= 10;

  function pickLogo(file: File | undefined) {
    setError('');
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setError('The logo must be a PNG, JPG or WebP picture.');
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      setError('The logo must be 1 MB or smaller.');
      return;
    }
    setLogoFile(file);
    setLogoPreview(URL.createObjectURL(file));
    setRemoveLogo(false);
  }

  async function save() {
    setBusy(true);
    setError('');
    setFields({});
    const payload: StoryForm = { ...form, logo: logoFile ?? (removeLogo ? 'remove' : undefined) };
    try {
      const r = story ? await adminApi.saveStory(story.id, payload) : await adminApi.createStory(payload);
      onSaved(r.story, r.story.is_published ? `${r.message} It is on the website now.` : `${r.message} It is a draft: publish it to show it on the website.`);
    } catch (e) {
      const err = e as Error & { fields?: Record<string, string> };
      setError(err.message);
      setFields(err.fields ?? {});
      setBusy(false);
    }
  }

  const field = (key: string) => (fields[key] ? <span className="text-xs font-normal text-red-700">{fields[key]}</span> : null);
  const preview = { company: form.company || 'Company name', logo: removeLogo ? null : logoPreview };

  return (
    <Panel title={story ? `Edit ${story.company}` : 'Add a customer story'}>
      {error && (
        <div className="mb-3">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
      <form
        className="grid gap-6 lg:grid-cols-[1.3fr_1fr]"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid && !busy) void save();
        }}
      >
        <div className="grid content-start gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-xs font-semibold text-muted">
              Company *
              <input value={form.company} onChange={(e) => set('company', e.target.value)} maxLength={120} required className={inputCls} placeholder="e.g. Golden Crust Bakery" />
              {field('company')}
            </label>
            <label className="grid gap-1 text-xs font-semibold text-muted">
              Industry *
              <input value={form.industry} onChange={(e) => set('industry', e.target.value)} maxLength={60} required list="story-industries" className={inputCls} placeholder="e.g. Bakery" />
              <datalist id="story-industries">
                {INDUSTRIES.map((i) => (
                  <option key={i} value={i} />
                ))}
              </datalist>
              {field('industry')}
            </label>
            <label className="grid gap-1 text-xs font-semibold text-muted">
              Person *
              <input value={form.person} onChange={(e) => set('person', e.target.value)} maxLength={100} required className={inputCls} placeholder="Who said it" />
              {field('person')}
            </label>
            <label className="grid gap-1 text-xs font-semibold text-muted">
              Role
              <input value={form.role} onChange={(e) => set('role', e.target.value)} maxLength={100} className={inputCls} placeholder="e.g. Managing Director" />
              {field('role')}
            </label>
            <label className="grid gap-1 text-xs font-semibold text-muted sm:col-span-2">
              Place
              <input value={form.place} onChange={(e) => set('place', e.target.value)} maxLength={80} className={inputCls} placeholder="City or country, e.g. Kandy, Sri Lanka" />
              {field('place')}
            </label>
          </div>

          <label className="grid gap-1 text-xs font-semibold text-muted">
            <span className="flex justify-between">
              <span>Their words *</span>
              <span className={form.quote.length > 1200 ? 'text-red-700' : 'text-faint'}>{form.quote.length} / 1200</span>
            </span>
            <textarea
              value={form.quote}
              onChange={(e) => set('quote', e.target.value)}
              maxLength={1200}
              rows={5}
              required
              className={`${inputCls} resize-y leading-relaxed`}
              placeholder="What changed for them, in their own words."
            />
            {field('quote')}
          </label>

          <fieldset className="grid gap-2">
            <legend className="mb-1 flex w-full items-center justify-between gap-2 text-xs font-semibold text-muted">
              <span>Results (shown with the featured story)</span>
              {form.results.length < MAX_RESULTS && (
                <button type="button" className="font-semibold text-green hover:underline" onClick={() => set('results', [...form.results, { value: '', label: '' }])}>
                  + Add result
                </button>
              )}
            </legend>
            {form.results.length === 0 && <p className="text-xs text-faint">Optional. For example “40%” — “less time on month-end closing”.</p>}
            {form.results.map((r, i) => (
              <div key={i} className="grid grid-cols-[110px_1fr_auto] gap-2">
                <input value={r.value} onChange={(e) => setResult(i, { value: e.target.value })} maxLength={20} className={inputCls} placeholder="40%" aria-label={`Result ${i + 1} value`} />
                <input value={r.label} onChange={(e) => setResult(i, { label: e.target.value })} maxLength={60} className={inputCls} placeholder="less time on paperwork" aria-label={`Result ${i + 1} meaning`} />
                <button type="button" className={`${btnOutline} px-3`} onClick={() => set('results', form.results.filter((_, j) => j !== i))} aria-label={`Remove result ${i + 1}`}>
                  ✕
                </button>
              </div>
            ))}
            {Object.keys(fields).some((k) => k.startsWith('results')) && <span className="text-xs text-red-700">Each result needs a value (up to 20 letters) and a meaning.</span>}
          </fieldset>

          <div className="grid gap-2">
            <span className="text-xs font-semibold text-muted">Logo</span>
            <div className="flex flex-wrap items-center gap-3">
              <Mark story={preview} />
              <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => pickLogo(e.target.files?.[0])} id="story-logo" />
              <label htmlFor="story-logo" className={`${btnOutline} cursor-pointer`}>
                {preview.logo ? 'Change logo' : 'Upload logo'}
              </label>
              {preview.logo && (
                <button
                  type="button"
                  className="text-sm font-semibold text-red-700 hover:underline"
                  onClick={() => {
                    setLogoFile(null);
                    setLogoPreview(null);
                    setRemoveLogo(!!story?.logo);
                    if (fileInput.current) fileInput.current.value = '';
                  }}
                >
                  Remove
                </button>
              )}
              <span className="text-xs text-faint">PNG, JPG or WebP, up to 1 MB. A square picture looks best. Without one, the initials show.</span>
            </div>
            {field('logo')}
          </div>

          <div className="grid gap-2 rounded-xl bg-surface p-3 sm:grid-cols-2">
            <label className="flex cursor-pointer items-start gap-3 text-sm">
              <input type="checkbox" checked={form.is_published} onChange={(e) => set('is_published', e.target.checked)} className="mt-0.5 h-4 w-4 accent-green" />
              <span>
                <strong className="text-ink">Published</strong>
                <span className="block text-xs text-muted">Show it on the website.</span>
              </span>
            </label>
            <label className="flex cursor-pointer items-start gap-3 text-sm">
              <input type="checkbox" checked={form.is_featured} onChange={(e) => set('is_featured', e.target.checked)} className="mt-0.5 h-4 w-4 accent-green" />
              <span>
                <strong className="text-ink">Featured</strong>
                <span className="block text-xs text-muted">Shown large, first, with results. Replaces the current featured story.</span>
              </span>
            </label>
          </div>

          <div className="flex flex-wrap gap-2">
            <button type="submit" className={btnPrimary} disabled={!valid || busy}>
              {busy ? 'Saving…' : story ? 'Save story' : form.is_published ? 'Add and publish' : 'Add as draft'}
            </button>
            <button type="button" className={btnOutline} onClick={onCancel} disabled={busy}>
              Cancel
            </button>
          </div>
        </div>

        {/* How it looks on the website */}
        <div className="grid content-start gap-2">
          <span className="text-xs font-semibold text-muted">Preview</span>
          <figure className="grid gap-5 rounded-2xl border border-line bg-white p-5 shadow-[0_20px_40px_-30px_rgba(32,35,34,0.4)]">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full bg-green-soft px-3 py-1 font-semibold text-green">{form.industry || 'Industry'}</span>
              {form.place && <span className="text-muted">{form.place}</span>}
            </div>
            <blockquote className={`leading-snug text-ink ${form.is_featured ? 'text-xl font-semibold tracking-[-0.02em]' : 'text-base'}`}>
              <p className="break-words">“{form.quote || 'Their words show here.'}”</p>
            </blockquote>
            <figcaption className="flex items-center gap-3">
              <Mark story={preview} size={44} />
              <span className="grid leading-tight">
                <strong className="text-ink">{form.person || 'Person'}</strong>
                <span className="text-sm text-muted">{[form.role, preview.company].filter(Boolean).join(', ')}</span>
              </span>
            </figcaption>
            {form.is_featured && form.results.some((r) => r.value || r.label) && (
              <dl className="grid gap-2 rounded-xl bg-surface p-4">
                {form.results
                  .filter((r) => r.value || r.label)
                  .map((r, i) => (
                    <div key={i}>
                      <dt className="text-lg font-bold text-green">{r.value}</dt>
                      <dd className="text-xs text-muted">{r.label}</dd>
                    </div>
                  ))}
              </dl>
            )}
          </figure>
          {!form.is_published && <p className="text-xs text-muted">Draft: it will not show on the website until you publish it.</p>}
        </div>
      </form>
    </Panel>
  );
}
