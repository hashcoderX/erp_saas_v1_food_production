'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState, type FormEvent } from 'react';
import {
  adminApi,
  downloadCsv,
  fmtDate,
  LEARNER_ANSWER,
  LEARNER_STATUS,
  LEARNER_TYPE_LABEL,
  type LearnerDetail,
  type LearnerRow,
  type LearnerStatus,
  type LearnerType,
  type Pagination,
} from '@/lib/admin';
import { Badge, btnOutline, btnPrimary, inputCls, Notice, Panel } from '@/components/admin/ui';
import Skeleton from '@/components/ui/Skeleton';

export default function LearnersPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
      <Learners />
    </Suspense>
  );
}

type Meta = Pagination & { counts?: Partial<Record<LearnerStatus, number>>; types?: Partial<Record<LearnerType, number>> };

const STATUS_TONE: Record<LearnerStatus, 'gold' | 'blue' | 'green' | 'grey' | 'red'> = {
  new: 'gold',
  contacted: 'blue',
  enrolled: 'blue',
  certified: 'green',
  placed: 'green',
  closed: 'grey',
};
const statusLabel = (s: LearnerStatus) => LEARNER_STATUS.find((x) => x.value === s)?.label ?? s;

/** Admin › Learners: academy registrations from the website (/learn). Follow each person up and track them to a job. */
function Learners() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const filters = {
    q: params.get('q') ?? '',
    status: params.get('status') ?? '',
    type: params.get('type') ?? '',
    share: params.get('share') ?? '',
    page: params.get('page') ?? '1',
  };
  const selected = Number(params.get('id') ?? 0) || null;
  const key = new URLSearchParams(Object.entries(filters).filter(([, v]) => v !== '')).toString();

  const [result, setResult] = useState<{ key: string; rows: LearnerRow[]; meta: Meta } | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState(filters.q);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    let active = true;
    adminApi.learners({ ...Object.fromEntries(new URLSearchParams(key)), per_page: '25' }).then(
      (r) => {
        if (!active) return;
        setResult({ key, ...r });
        setError('');
      },
      (e: Error) => active && setError(e.message)
    );
    return () => {
      active = false;
    };
  }, [key]);

  function go(next: Partial<typeof filters> & { id?: string }) {
    const merged = { ...filters, id: selected ? String(selected) : '', page: '1', ...next };
    const qs = new URLSearchParams(Object.entries(merged).filter(([k, v]) => v !== '' && !(k === 'page' && v === '1'))).toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    go({ q: search.trim() });
  }

  async function exportCsv() {
    setExporting(true);
    try {
      await downloadCsv('learners/export', { q: filters.q, status: filters.status, type: filters.type, share: filters.share }, 'academy-registrations');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setExporting(false);
    }
  }

  const loading = !result || result.key !== key;
  const counts = result?.meta.counts ?? {};
  const types = result?.meta.types ?? {};
  const all = Object.values(counts).reduce((a, b) => a + Number(b), 0);

  /** A saved change: show it in the list straight away. */
  function onSaved(l: LearnerDetail, before: LearnerStatus) {
    setResult((r) => {
      if (!r) return r;
      const c = { ...r.meta.counts };
      if (before !== l.status) {
        c[before] = Math.max(0, (c[before] ?? 1) - 1);
        c[l.status] = (c[l.status] ?? 0) + 1;
      }
      return { ...r, rows: r.rows.map((x) => (x.id === l.id ? { ...x, status: l.status } : x)), meta: { ...r.meta, counts: c } };
    });
  }

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink">Learners</h1>
          <p className="mt-1 max-w-3xl text-sm text-muted">
            People who registered for the Ceylon ERP Academy on the website (
            <a href="/learn#register" target="_blank" rel="noreferrer" className="font-semibold text-green hover:underline">
              /learn
            </a>
            ): learners, job seekers, or both. Contact each one, then move them along as they enrol, get certified and find work.
          </p>
        </div>
        <button type="button" className={btnOutline} onClick={() => void exportCsv()} disabled={exporting || !result || result.meta.total === 0}>
          {exporting ? 'Preparing…' : 'Download CSV'}
        </button>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by status">
        {(['', ...LEARNER_STATUS.map((s) => s.value)] as const).map((s) => {
          const on = filters.status === s;
          return (
            <button
              key={s || 'all'}
              type="button"
              aria-pressed={on}
              onClick={() => go({ status: s })}
              className={`rounded-full border px-3 py-1.5 text-sm font-semibold transition ${on ? 'border-green bg-green-soft text-green' : 'border-line bg-white text-ink hover:border-faint'}`}
            >
              {s ? statusLabel(s) : 'All'} <span className="text-muted">{s ? (counts[s] ?? 0) : all}</span>
            </button>
          );
        })}
      </div>

      <div className="grid gap-2 lg:grid-cols-[1fr_auto_auto]">
        <form onSubmit={submit} className="grid gap-2 sm:grid-cols-[1fr_auto]" role="search">
          <label className="sr-only" htmlFor="q">
            Search
          </label>
          <input id="q" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, email, phone, reference, place or job" className={inputCls} />
          <button type="submit" className={btnOutline}>
            Search
          </button>
        </form>
        <label className="flex items-center gap-2 text-sm font-semibold text-muted">
          <span className="sr-only sm:not-sr-only">Looking for</span>
          <select value={filters.type} onChange={(e) => go({ type: e.target.value })} className={`${inputCls} w-auto`}>
            <option value="">Everyone</option>
            <option value="learner">Wants to learn ({types.learner ?? 0})</option>
            <option value="jobs">Wants a job ({(types.job_seeker ?? 0) + (types.both ?? 0)})</option>
            <option value="job_seeker">Only a job ({types.job_seeker ?? 0})</option>
            <option value="both">Learn + job ({types.both ?? 0})</option>
          </select>
        </label>
        <label className="flex items-center gap-2 rounded-xl border border-line bg-white px-3 text-sm font-semibold text-ink">
          <input type="checkbox" checked={filters.share === '1'} onChange={(e) => go({ share: e.target.checked ? '1' : '' })} className="h-4 w-4 accent-green" />
          May be shared with employers
        </label>
      </div>

      {error && <Notice tone="error">{error}</Notice>}

      <div className={`grid gap-5 ${selected ? 'xl:grid-cols-[1fr_440px]' : ''}`}>
        <Panel>
          {!result ? (
            <div className="grid gap-2" aria-busy="true">
              {[0, 1, 2, 3, 4].map((i) => (
                <Skeleton key={i} className="h-12" />
              ))}
            </div>
          ) : result.rows.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted">{all === 0 ? 'No registrations yet. They appear here when people register on /learn.' : 'No registrations match.'}</p>
          ) : (
            <div className={`overflow-x-auto ${loading ? 'opacity-60 transition-opacity' : ''}`} aria-busy={loading}>
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead className="text-xs tracking-wide text-muted uppercase">
                  <tr className="border-b border-line">
                    <th className="py-2 pr-3 font-semibold">Person</th>
                    <th className="py-2 pr-3 font-semibold">Looking for</th>
                    <th className="py-2 pr-3 font-semibold">Place</th>
                    <th className="py-2 pr-3 font-semibold">Status</th>
                    <th className="py-2 font-semibold">Registered</th>
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map((l) => (
                    <tr
                      key={l.id}
                      onClick={() => go({ id: String(l.id), page: filters.page })}
                      className={`cursor-pointer border-b border-line last:border-0 hover:bg-surface ${selected === l.id ? 'bg-green-soft/40' : ''}`}
                    >
                      <td className="py-3 pr-3">
                        <button
                          type="button"
                          className="text-left font-semibold text-ink hover:text-green"
                          onClick={(e) => {
                            e.stopPropagation();
                            go({ id: String(l.id), page: filters.page });
                          }}
                        >
                          {l.name}
                        </button>
                        <span className="block text-xs text-muted">
                          {l.email} · {l.phone}
                        </span>
                      </td>
                      <td className="py-3 pr-3">
                        {LEARNER_TYPE_LABEL[l.type]}
                        {l.job_roles && <span className="block max-w-[220px] truncate text-xs text-muted">{l.job_roles}</span>}
                      </td>
                      <td className="py-3 pr-3 text-muted">{l.place || '—'}</td>
                      <td className="py-3 pr-3">
                        <Badge tone={STATUS_TONE[l.status]}>{statusLabel(l.status)}</Badge>
                      </td>
                      <td className="py-3 whitespace-nowrap text-muted">{fmtDate(l.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {result.meta.last_page > 1 && (
                <div className="mt-4 flex items-center justify-between text-sm">
                  <button type="button" className={btnOutline} disabled={result.meta.page <= 1} onClick={() => go({ page: String(result.meta.page - 1), id: '' })}>
                    ← Newer
                  </button>
                  <span className="text-muted">
                    Page {result.meta.page} of {result.meta.last_page}
                  </span>
                  <button type="button" className={btnOutline} disabled={result.meta.page >= result.meta.last_page} onClick={() => go({ page: String(result.meta.page + 1), id: '' })}>
                    Older →
                  </button>
                </div>
              )}
            </div>
          )}
        </Panel>

        {selected && <LearnerPanel key={selected} id={selected} onClose={() => go({ id: '', page: filters.page })} onOpen={(id) => go({ id: String(id), page: filters.page })} onSaved={onSaved} />}
      </div>
    </div>
  );
}

/** One registration: every answer, the person's other registrations, and the follow-up (status and notes). */
function LearnerPanel({ id, onClose, onOpen, onSaved }: { id: number; onClose: () => void; onOpen: (id: number) => void; onSaved: (l: LearnerDetail, before: LearnerStatus) => void }) {
  const [l, setL] = useState<LearnerDetail | null>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState<LearnerStatus>('new');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState('');

  useEffect(() => {
    let active = true;
    adminApi.learner(id).then(
      (d) => {
        if (!active) return;
        setL(d);
        setStatus(d.status);
        setNotes(d.admin_notes ?? '');
      },
      (e: Error) => active && setError(e.message)
    );
    return () => {
      active = false;
    };
  }, [id]);

  async function save() {
    if (!l) return;
    setBusy(true);
    setError('');
    setSaved('');
    try {
      const r = await adminApi.saveLearner(l.id, { status, admin_notes: notes.trim() || null });
      onSaved(r.learner, l.status);
      setL({ ...l, ...r.learner });
      setSaved(r.message);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const changed = !!l && (status !== l.status || notes.trim() !== (l.admin_notes ?? ''));
  const answer = (v: string | null | undefined) => (v ? (LEARNER_ANSWER[v] ?? v) : '—');
  const wantsJob = l && l.type !== 'learner';
  const wantsTraining = l && l.type !== 'job_seeker';
  const whatsapp = l ? l.phone.replace(/[^\d]/g, '') : '';

  return (
    <aside aria-label="Registration" className="xl:sticky xl:top-20 xl:self-start">
      <Panel
        title={l ? l.name : 'Loading…'}
        action={
          <button type="button" onClick={onClose} className="rounded-full px-2 py-1 text-sm font-semibold text-muted hover:bg-surface hover:text-ink" aria-label="Close">
            ✕
          </button>
        }
      >
        {error && <Notice tone="error">{error}</Notice>}
        {!l && !error && <Skeleton className="h-80" />}
        {l && (
          <div className="grid gap-5 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={STATUS_TONE[l.status]}>{statusLabel(l.status)}</Badge>
              <Badge tone="blue">{LEARNER_TYPE_LABEL[l.type]}</Badge>
              <span className="font-mono text-xs text-muted">{l.reference}</span>
            </div>

            <div className="flex flex-wrap gap-2">
              <a href={`tel:${l.phone.replace(/[^\d+]/g, '')}`} className={btnOutline}>
                Call
              </a>
              {whatsapp.length >= 9 && (
                <a href={`https://wa.me/${whatsapp}`} target="_blank" rel="noreferrer" className={btnOutline}>
                  WhatsApp
                </a>
              )}
              <a href={`mailto:${l.email}?subject=${encodeURIComponent(`Ceylon ERP Academy (${l.reference})`)}`} className={btnOutline}>
                Email
              </a>
            </div>

            <dl className="grid grid-cols-[130px_1fr] gap-x-3 gap-y-2">
              <Row label="Email">{l.email}</Row>
              <Row label="Phone">{l.phone}</Row>
              <Row label="Place">{l.place || '—'}</Row>
              <Row label="Does now">{answer(l.current_status)}</Row>
              <Row label="Education">{l.education || '—'}</Row>
              <Row label="ERP experience">{answer(l.experience)}</Row>
              {wantsTraining && (
                <>
                  <Row label="Wants to learn">{l.interests.length ? l.interests.join(', ') : 'Not chosen'}</Row>
                  <Row label="Study">{answer(l.study_mode)}</Row>
                </>
              )}
              {wantsJob && (
                <>
                  <Row label="Job wanted">{l.job_roles || '—'}</Row>
                  <Row label="CV / LinkedIn">
                    {l.cv_link ? (
                      <a href={l.cv_link} target="_blank" rel="noreferrer noopener nofollow" className="font-semibold break-all text-green hover:underline">
                        {l.cv_link}
                      </a>
                    ) : (
                      '—'
                    )}
                  </Row>
                  <Row label="Share with employers">{l.share_with_employers ? <Badge tone="green">Yes, agreed</Badge> : <Badge>No</Badge>}</Row>
                </>
              )}
              <Row label="Registered">{fmtDate(l.created_at, true)}</Row>
            </dl>

            {l.message && (
              <div>
                <p className="text-xs font-semibold tracking-wide text-muted uppercase">Their message</p>
                <p className="mt-1 rounded-xl bg-surface p-3 whitespace-pre-wrap text-ink">{l.message}</p>
              </div>
            )}

            {l.others && l.others.length > 0 && (
              <div className="rounded-xl border border-gold-ring bg-gold-soft p-3">
                <p className="text-xs font-semibold text-gold-ink">Also registered with this email</p>
                <ul className="mt-1 grid gap-1">
                  {l.others.map((o) => (
                    <li key={o.id}>
                      <button type="button" onClick={() => onOpen(o.id)} className="text-left text-ink hover:text-green">
                        <span className="font-mono text-xs">{o.reference}</span> · {LEARNER_TYPE_LABEL[o.type]} · {statusLabel(o.status)} · {fmtDate(o.created_at)}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Follow-up */}
            <div className="grid gap-3 border-t border-line pt-4">
              <p className="text-xs font-semibold tracking-wide text-muted uppercase">Follow-up</p>
              <div className="grid grid-cols-2 gap-2">
                {LEARNER_STATUS.map((s) => (
                  <label
                    key={s.value}
                    className={`flex cursor-pointer flex-col rounded-xl border px-3 py-2 transition ${status === s.value ? 'border-green bg-green-soft/50' : 'border-line hover:border-faint'}`}
                  >
                    <input type="radio" name="learner-status" value={s.value} checked={status === s.value} onChange={() => setStatus(s.value)} className="sr-only" />
                    <span className="font-semibold text-ink">{s.label}</span>
                    <span className="text-xs text-muted">{s.hint}</span>
                  </label>
                ))}
              </div>
              <label className="grid gap-1 text-xs font-semibold text-muted">
                Notes for the team
                <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={4} maxLength={5000} placeholder="Calls, class dates, interviews…" className={`${inputCls} resize-y`} />
              </label>
              {saved && !changed && <Notice tone="ok">{saved}</Notice>}
              <button type="button" className={`${btnPrimary} justify-self-start`} onClick={() => void save()} disabled={!changed || busy}>
                {busy ? 'Saving…' : 'Save'}
              </button>
            </div>
          </div>
        )}
      </Panel>
    </aside>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-muted">{label}</dt>
      <dd className="min-w-0 text-ink">{children}</dd>
    </>
  );
}
