'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState, type FormEvent } from 'react';
import {
  adminApi,
  CUSTOM_ERP_ANSWER,
  CUSTOM_ERP_STATUS,
  downloadCsv,
  fmtDate,
  type CustomErpDetail,
  type CustomErpRow,
  type CustomErpStatus,
  type Pagination,
} from '@/lib/admin';
import { Badge, btnOutline, btnPrimary, inputCls, Notice, Panel } from '@/components/admin/ui';
import Skeleton from '@/components/ui/Skeleton';

export default function CustomErpPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
      <CustomErpRequests />
    </Suspense>
  );
}

type Meta = Pagination & { counts?: Partial<Record<CustomErpStatus, number>>; industries?: Record<string, number> };

const STATUS_TONE: Record<CustomErpStatus, 'gold' | 'blue' | 'green' | 'grey' | 'red'> = {
  new: 'gold',
  contacted: 'blue',
  meeting: 'blue',
  proposal: 'blue',
  won: 'green',
  lost: 'grey',
};
const statusLabel = (s: CustomErpStatus) => CUSTOM_ERP_STATUS.find((x) => x.value === s)?.label ?? s;
const answer = (v: string | null | undefined) => (v ? (CUSTOM_ERP_ANSWER[v] ?? v) : '—');

/** Admin › Custom ERP: businesses in other industries asking for a customised Ceylon ERP (website /custom-erp). */
function CustomErpRequests() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const filters = { q: params.get('q') ?? '', status: params.get('status') ?? '', industry: params.get('industry') ?? '', page: params.get('page') ?? '1' };
  const selected = Number(params.get('id') ?? 0) || null;
  const key = new URLSearchParams(Object.entries(filters).filter(([, v]) => v !== '')).toString();

  const [result, setResult] = useState<{ key: string; rows: CustomErpRow[]; meta: Meta } | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState(filters.q);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    let active = true;
    adminApi.customErps({ ...Object.fromEntries(new URLSearchParams(key)), per_page: '25' }).then(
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
      await downloadCsv('custom-erp/export', { q: filters.q, status: filters.status, industry: filters.industry }, 'custom-erp-requests');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setExporting(false);
    }
  }

  function onSaved(d: CustomErpDetail, before: CustomErpStatus) {
    setResult((r) => {
      if (!r) return r;
      const c = { ...r.meta.counts };
      if (before !== d.status) {
        c[before] = Math.max(0, (c[before] ?? 1) - 1);
        c[d.status] = (c[d.status] ?? 0) + 1;
      }
      return { ...r, rows: r.rows.map((x) => (x.id === d.id ? { ...x, status: d.status } : x)), meta: { ...r.meta, counts: c } };
    });
  }

  const loading = !result || result.key !== key;
  const counts = result?.meta.counts ?? {};
  const industries = Object.entries(result?.meta.industries ?? {});
  const all = Object.values(counts).reduce((a, b) => a + Number(b), 0);

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink">Custom ERP</h1>
          <p className="mt-1 max-w-3xl text-sm text-muted">
            Businesses outside food manufacturing asking for Ceylon ERP fitted to their work, from{' '}
            <a href="/custom-erp" target="_blank" rel="noreferrer" className="font-semibold text-green hover:underline">
              /custom-erp
            </a>
            . Contact them, arrange a meeting or visit, send a proposal, and record how it ends.
          </p>
        </div>
        <button type="button" className={btnOutline} onClick={() => void exportCsv()} disabled={exporting || !result || result.meta.total === 0}>
          {exporting ? 'Preparing…' : 'Download CSV'}
        </button>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by status">
        {(['', ...CUSTOM_ERP_STATUS.map((s) => s.value)] as const).map((s) => {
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

      <div className="grid gap-2 lg:grid-cols-[1fr_auto]">
        <form onSubmit={submit} className="grid gap-2 sm:grid-cols-[1fr_auto]" role="search">
          <label className="sr-only" htmlFor="q">
            Search
          </label>
          <input id="q" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Company, contact, email, phone, reference, place or requirement" className={inputCls} />
          <button type="submit" className={btnOutline}>
            Search
          </button>
        </form>
        <label className="flex items-center gap-2 text-sm font-semibold text-muted">
          <span className="sr-only sm:not-sr-only">Industry</span>
          <select value={filters.industry} onChange={(e) => go({ industry: e.target.value })} className={`${inputCls} w-auto max-w-[260px]`}>
            <option value="">All industries</option>
            {industries.map(([name, n]) => (
              <option key={name} value={name}>
                {name} ({n})
              </option>
            ))}
            {filters.industry && !industries.some(([name]) => name === filters.industry) && <option value={filters.industry}>{filters.industry}</option>}
          </select>
        </label>
      </div>

      {error && <Notice tone="error">{error}</Notice>}

      <div className={`grid gap-5 ${selected ? 'xl:grid-cols-[1fr_460px]' : ''}`}>
        <Panel>
          {!result ? (
            <div className="grid gap-2" aria-busy="true">
              {[0, 1, 2, 3, 4].map((i) => (
                <Skeleton key={i} className="h-12" />
              ))}
            </div>
          ) : result.rows.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted">{all === 0 ? 'No requests yet. They appear here when businesses send the form on /custom-erp.' : 'No requests match.'}</p>
          ) : (
            <div className={`overflow-x-auto ${loading ? 'opacity-60 transition-opacity' : ''}`} aria-busy={loading}>
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="text-xs tracking-wide text-muted uppercase">
                  <tr className="border-b border-line">
                    <th className="py-2 pr-3 font-semibold">Company</th>
                    <th className="py-2 pr-3 font-semibold">Industry</th>
                    <th className="py-2 pr-3 font-semibold">Size · start</th>
                    <th className="py-2 pr-3 font-semibold">Status</th>
                    <th className="py-2 font-semibold">Received</th>
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map((r) => (
                    <tr
                      key={r.id}
                      onClick={() => go({ id: String(r.id), page: filters.page })}
                      className={`cursor-pointer border-b border-line last:border-0 hover:bg-surface ${selected === r.id ? 'bg-green-soft/40' : ''}`}
                    >
                      <td className="py-3 pr-3">
                        <button
                          type="button"
                          className="text-left font-semibold text-ink hover:text-green"
                          onClick={(e) => {
                            e.stopPropagation();
                            go({ id: String(r.id), page: filters.page });
                          }}
                        >
                          {r.company}
                        </button>
                        <span className="block text-xs text-muted">
                          {r.contact_name} · {r.place || '—'}
                        </span>
                      </td>
                      <td className="py-3 pr-3">
                        <Badge tone="blue">{r.industry}</Badge>
                      </td>
                      <td className="py-3 pr-3 text-muted">
                        {r.company_size} people
                        <span className="block text-xs">{answer(r.timeline)}</span>
                      </td>
                      <td className="py-3 pr-3">
                        <Badge tone={STATUS_TONE[r.status]}>{statusLabel(r.status)}</Badge>
                      </td>
                      <td className="py-3 whitespace-nowrap text-muted">{fmtDate(r.created_at)}</td>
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

        {selected && <RequestPanel key={selected} id={selected} onClose={() => go({ id: '', page: filters.page })} onOpen={(id) => go({ id: String(id), page: filters.page })} onSaved={onSaved} />}
      </div>
    </div>
  );
}

/** One request: the business, what it needs, how it works today, and the follow-up (status and notes). */
function RequestPanel({ id, onClose, onOpen, onSaved }: { id: number; onClose: () => void; onOpen: (id: number) => void; onSaved: (d: CustomErpDetail, before: CustomErpStatus) => void }) {
  const [d, setD] = useState<CustomErpDetail | null>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState<CustomErpStatus>('new');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState('');

  useEffect(() => {
    let active = true;
    adminApi.customErp(id).then(
      (x) => {
        if (!active) return;
        setD(x);
        setStatus(x.status);
        setNotes(x.admin_notes ?? '');
      },
      (e: Error) => active && setError(e.message)
    );
    return () => {
      active = false;
    };
  }, [id]);

  async function save() {
    if (!d) return;
    setBusy(true);
    setError('');
    setSaved('');
    try {
      const r = await adminApi.saveCustomErp(d.id, { status, admin_notes: notes.trim() || null });
      onSaved(r.request, d.status);
      setD({ ...d, ...r.request });
      setSaved(r.message);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const changed = !!d && (status !== d.status || notes.trim() !== (d.admin_notes ?? ''));
  const whatsapp = d ? d.phone.replace(/[^\d]/g, '') : '';

  return (
    <aside aria-label="Request" className="xl:sticky xl:top-20 xl:self-start">
      <Panel
        title={d ? d.company : 'Loading…'}
        action={
          <button type="button" onClick={onClose} className="rounded-full px-2 py-1 text-sm font-semibold text-muted hover:bg-surface hover:text-ink" aria-label="Close">
            ✕
          </button>
        }
      >
        {error && <Notice tone="error">{error}</Notice>}
        {!d && !error && <Skeleton className="h-80" />}
        {d && (
          <div className="grid gap-5 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={STATUS_TONE[d.status]}>{statusLabel(d.status)}</Badge>
              <Badge tone="blue">{d.industry}</Badge>
              <span className="font-mono text-xs text-muted">{d.reference}</span>
            </div>

            <div className="flex flex-wrap gap-2">
              <a href={`tel:${d.phone.replace(/[^\d+]/g, '')}`} className={btnOutline}>
                Call
              </a>
              {whatsapp.length >= 9 && (
                <a href={`https://wa.me/${whatsapp}`} target="_blank" rel="noreferrer" className={btnOutline}>
                  WhatsApp
                </a>
              )}
              <a href={`mailto:${d.email}?subject=${encodeURIComponent(`Your custom ERP request (${d.reference})`)}`} className={btnOutline}>
                Email
              </a>
            </div>

            <dl className="grid grid-cols-[120px_1fr] gap-x-3 gap-y-2">
              <Row label="Contact">
                {d.contact_name}
                {d.role && <span className="text-muted"> · {d.role}</span>}
              </Row>
              <Row label="Email">{d.email}</Row>
              <Row label="Phone">{d.phone}</Row>
              <Row label="Place">{d.place || '—'}</Row>
              <Row label="People">{d.company_size}</Row>
              <Row label="Locations">{d.locations ?? '—'}</Row>
              <Row label="Uses today">{d.current_system || '—'}</Row>
              <Row label="Start">{answer(d.timeline)}</Row>
              <Row label="Contact by">{answer(d.contact_by)}</Row>
              <Row label="Received">{fmtDate(d.created_at, true)}</Row>
            </dl>

            <div>
              <p className="text-xs font-semibold tracking-wide text-muted uppercase">Wants to manage</p>
              {d.modules.length ? (
                <ul className="mt-1.5 flex flex-wrap gap-1.5">
                  {d.modules.map((m) => (
                    <li key={m}>
                      <Badge tone="green">{m}</Badge>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-muted">Not chosen</p>
              )}
            </div>

            <div>
              <p className="text-xs font-semibold tracking-wide text-muted uppercase">How their business works</p>
              <p className="mt-1 rounded-xl bg-surface p-3 whitespace-pre-wrap text-ink">{d.requirements}</p>
            </div>

            {d.others && d.others.length > 0 && (
              <div className="rounded-xl border border-gold-ring bg-gold-soft p-3">
                <p className="text-xs font-semibold text-gold-ink">Other requests from this email</p>
                <ul className="mt-1 grid gap-1">
                  {d.others.map((o) => (
                    <li key={o.id}>
                      <button type="button" onClick={() => onOpen(o.id)} className="text-left text-ink hover:text-green">
                        <span className="font-mono text-xs">{o.reference}</span> · {o.company} · {statusLabel(o.status)} · {fmtDate(o.created_at)}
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
                {CUSTOM_ERP_STATUS.map((s) => (
                  <label
                    key={s.value}
                    className={`flex cursor-pointer flex-col rounded-xl border px-3 py-2 transition ${status === s.value ? 'border-green bg-green-soft/50' : 'border-line hover:border-faint'}`}
                  >
                    <input type="radio" name="custom-erp-status" value={s.value} checked={status === s.value} onChange={() => setStatus(s.value)} className="sr-only" />
                    <span className="font-semibold text-ink">{s.label}</span>
                    <span className="text-xs text-muted">{s.hint}</span>
                  </label>
                ))}
              </div>
              <label className="grid gap-1 text-xs font-semibold text-muted">
                Notes for the team
                <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={4} maxLength={5000} placeholder="Calls, visit dates, proposal amount…" className={`${inputCls} resize-y`} />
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
