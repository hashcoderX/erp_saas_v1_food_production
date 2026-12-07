'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { adminApi, fmtDate, type SupplierAction, type SupplierDetail } from '@/lib/admin';
import { btnDanger, btnOutline, btnPrimary, inputCls, Notice, Panel } from '@/components/admin/ui';
import SupplierStatusBadge from '@/components/admin/SupplierStatusBadge';
import Skeleton from '@/components/ui/Skeleton';

const ACTION_LABEL: Record<string, string> = {
  'supplier.approve': 'Approved',
  'supplier.reject': 'Rejected',
  'supplier.hide': 'Hidden',
};

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 py-2 text-sm sm:grid-cols-[180px_1fr] sm:gap-4">
      <dt className="text-muted">{label}</dt>
      <dd className="font-medium break-words text-ink">{children}</dd>
    </div>
  );
}

/** One supplier's registration: check the details, then approve (shown in the ERP), reject (with a reason) or hide. */
export default function SupplierPage() {
  const { id } = useParams<{ id: string }>();
  const [s, setS] = useState<SupplierDetail | null>(null);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState('');
  const [asking, setAsking] = useState<'reject' | 'hide' | null>(null);
  const [reason, setReason] = useState('');

  useEffect(() => {
    let active = true;
    adminApi.supplier(id).then(
      (d) => active && setS(d),
      (e: Error) => active && setError(e.message)
    );
    return () => {
      active = false;
    };
  }, [id]);

  async function run(body: SupplierAction) {
    setBusy(body.action);
    setFlash(null);
    try {
      const r = await adminApi.supplierAct(id, body);
      setS(r.supplier);
      setFlash({ tone: 'ok', text: r.message });
      setAsking(null);
      setReason('');
    } catch (e) {
      setFlash({ tone: 'error', text: (e as Error).message });
    } finally {
      setBusy('');
    }
  }

  if (error) {
    return (
      <div className="grid gap-4">
        <Notice tone="error">{error}</Notice>
        <Link href="/admin/suppliers" className="text-sm font-semibold text-green hover:underline">
          Back to suppliers
        </Link>
      </div>
    );
  }
  if (!s) {
    return (
      <div className="grid gap-4" aria-busy="true">
        <Skeleton className="h-10 w-72" />
        <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
          <Skeleton className="h-96 rounded-2xl" />
          <Skeleton className="h-72 rounded-2xl" />
        </div>
      </div>
    );
  }

  const website = s.website?.replace(/^https?:\/\//, '');

  return (
    <div className="grid gap-5">
      <div>
        <Link href="/admin/suppliers" className="text-sm font-semibold text-muted hover:text-ink">
          ← Suppliers
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-extrabold tracking-tight text-ink">{s.company_name}</h1>
          <SupplierStatusBadge status={s.status} />
        </div>
        <p className="mt-1 text-sm text-muted">Registered {fmtDate(s.created_at, true)}</p>
      </div>

      {flash && <Notice tone={flash.tone}>{flash.text}</Notice>}

      <div className="grid items-start gap-5 lg:grid-cols-[1.4fr_1fr]">
        <Panel title="Registration">
          <dl className="divide-y divide-line">
            <Row label="Contact person">{s.contact_person}</Row>
            <Row label="Email">
              <a href={`mailto:${s.email}`} className="text-green hover:underline">
                {s.email}
              </a>
            </Row>
            <Row label="Phone">
              <a href={`tel:${s.phone.replace(/\s+/g, '')}`} className="text-green hover:underline">
                {s.phone}
              </a>
            </Row>
            <Row label="Address">{[s.address, s.district].filter(Boolean).join(', ')}</Row>
            <Row label="Delivers to">{s.serves.join(', ')}</Row>
            <Row label="Supplies">
              <span className="flex flex-wrap gap-1.5">
                {s.category_labels.map((c) => (
                  <span key={c} className="rounded-full bg-surface px-2.5 py-0.5 text-xs font-semibold text-ink">
                    {c}
                  </span>
                ))}
              </span>
            </Row>
            {s.description && (
              <Row label="About">
                <span className="font-normal whitespace-pre-line">{s.description}</span>
              </Row>
            )}
            {website && (
              <Row label="Website">
                <a href={s.website ?? '#'} target="_blank" rel="noreferrer nofollow" className="text-green hover:underline">
                  {website}
                </a>
              </Row>
            )}
            <Row label="Business reg. no.">{s.business_reg_no || <span className="text-muted">Not given</span>}</Row>
            <Row label="Signed up from">
              <span className="font-mono text-xs">{s.signup_ip ?? '—'}</span>
            </Row>
          </dl>
        </Panel>

        <div className="grid content-start gap-5">
          <Panel title="Decision">
            {s.review_note && (
              <p className="mb-3 rounded-xl bg-surface px-3 py-2 text-sm text-muted">
                <strong className="text-ink">Note:</strong> {s.review_note}
                {s.reviewed_by && ` — ${s.reviewed_by}, ${fmtDate(s.reviewed_at)}`}
              </p>
            )}
            {!s.review_note && s.reviewed_by && (
              <p className="mb-3 text-sm text-muted">
                Last decision by {s.reviewed_by}, {fmtDate(s.reviewed_at)}.
              </p>
            )}

            <p className="mb-3 text-sm text-muted">
              {s.status === 'pending' && 'Check the details, then approve to show this supplier to ERP users. We email the supplier either way.'}
              {s.status === 'approved' && 'Listed in the ERP supplier directory. Hiding it takes it out of the directory; companies that already added it keep it in their own list.'}
              {s.status === 'rejected' && 'Rejected. The supplier can register again with the same email.'}
              {s.status === 'hidden' && 'Hidden from the directory. Show it again to list it.'}
            </p>

            {asking ? (
              <form
                className="grid gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (reason.trim()) void run({ action: asking, reason: reason.trim() });
                }}
              >
                <label htmlFor="reason" className="text-sm font-semibold text-ink">
                  {asking === 'reject' ? 'Why is it rejected? (emailed to the supplier)' : 'Why is it hidden? (kept for the team)'}
                </label>
                <textarea id="reason" rows={3} maxLength={255} value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} autoFocus required />
                <div className="flex flex-wrap gap-2">
                  <button type="submit" className={btnDanger} disabled={!!busy || !reason.trim()}>
                    {busy ? 'Saving…' : asking === 'reject' ? 'Reject supplier' : 'Hide supplier'}
                  </button>
                  <button
                    type="button"
                    className={btnOutline}
                    disabled={!!busy}
                    onClick={() => {
                      setAsking(null);
                      setReason('');
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <div className="flex flex-wrap gap-2">
                {(s.status === 'pending' || s.status === 'hidden') && (
                  <button type="button" className={btnPrimary} disabled={!!busy} onClick={() => run({ action: 'approve' })}>
                    {busy === 'approve' ? 'Saving…' : s.status === 'pending' ? 'Approve' : 'Show again'}
                  </button>
                )}
                {s.status === 'pending' && (
                  <button type="button" className={btnDanger} disabled={!!busy} onClick={() => setAsking('reject')}>
                    Reject…
                  </button>
                )}
                {s.status === 'approved' && (
                  <button type="button" className={btnDanger} disabled={!!busy} onClick={() => setAsking('hide')}>
                    Hide from directory…
                  </button>
                )}
              </div>
            )}
          </Panel>

          <Panel title={`Added by companies (${s.links.length})`}>
            {s.links.length === 0 ? (
              <p className="text-sm text-muted">No company has added this supplier yet.</p>
            ) : (
              <ul className="divide-y divide-line text-sm">
                {s.links.map((l, i) => (
                  <li key={i} className="flex items-center justify-between gap-3 py-2">
                    <div className="min-w-0">
                      {l.code ? (
                        <Link href={`/admin/companies/${l.code}`} className="font-semibold text-ink hover:underline">
                          {l.company_name}
                        </Link>
                      ) : (
                        <span className="font-semibold text-ink">{l.company_name}</span>
                      )}
                      {l.added_by && <div className="text-xs text-muted">by {l.added_by}</div>}
                    </div>
                    <span className="whitespace-nowrap text-xs text-muted">{fmtDate(l.at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="History">
            {s.history.length === 0 ? (
              <p className="text-sm text-muted">No decisions yet.</p>
            ) : (
              <ul className="divide-y divide-line text-sm">
                {s.history.map((h, i) => (
                  <li key={i} className="py-2">
                    <div className="flex justify-between gap-3">
                      <span className="font-semibold text-ink">{ACTION_LABEL[h.action] ?? h.action}</span>
                      <span className="whitespace-nowrap text-xs text-muted">{fmtDate(h.at, true)}</span>
                    </div>
                    <div className="text-xs text-muted">
                      {h.by ?? 'System'}
                      {typeof h.details?.reason === 'string' && ` — ${h.details.reason}`}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
