'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { adminApi, BILLING_LABEL, STATUS_LABEL, type Pagination, type TenantRow } from '@/lib/admin';
import { btnOutline, btnPrimary, inputCls, Notice, Panel } from '@/components/admin/ui';
import TenantTable from '@/components/admin/TenantTable';
import CompanyDialog, { type DialogKind, type PlanOption } from '@/components/admin/CompanyDialogs';
import RegisterCompanyDialog from '@/components/admin/RegisterCompanyDialog';
import Skeleton from '@/components/ui/Skeleton';

const btnSmall = 'inline-flex items-center rounded-full border border-line bg-white px-3 py-1 text-xs font-bold text-ink transition hover:border-faint disabled:opacity-50';
const btnSmallGold = 'inline-flex items-center rounded-full bg-gold px-3 py-1 text-xs font-bold text-ink transition hover:bg-gold-hover';

/** Buttons on each company row: change plan, upgrade (free trial → Pro), add payment; or open it to activate. */
function RowActions({ t, open }: { t: TenantRow; open: (kind: DialogKind, t: TenantRow) => void }) {
  const live = t.status === 'active' || t.status === 'suspended';
  if (!live) {
    return (
      <div className="flex justify-end">
        <Link href={`/admin/companies/${t.code}`} className={t.status === 'awaiting_card' ? btnSmallGold : btnSmall}>
          {t.status === 'awaiting_card' ? 'Activate' : 'Open'}
        </Link>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap justify-end gap-1.5">
      {t.billing_status === 'trialing' && (
        <button type="button" className={btnSmallGold} onClick={() => open('upgrade', t)}>
          Upgrade to Pro
        </button>
      )}
      <button type="button" className={btnSmall} onClick={() => open('plan', t)}>
        Change plan
      </button>
      {t.billing_status !== 'trialing' && (
        <button type="button" className={btnSmall} onClick={() => open('upgrade', t)}>
          Upgrade
        </button>
      )}
      <button type="button" className={btnSmall} onClick={() => open('payment', t)}>
        Add payment
      </button>
    </div>
  );
}

const STATUSES = ['active', 'suspended', 'awaiting_card', 'provisioning', 'failed'] as const;
const BILLINGS = ['trialing', 'active', 'licensed', 'past_due', 'canceled'] as const;

export default function CompaniesPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
      <Companies />
    </Suspense>
  );
}

function Companies() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const filters = {
    q: params.get('q') ?? '',
    status: params.get('status') ?? '',
    billing: params.get('billing') ?? '',
    page: params.get('page') ?? '1',
  };
  const key = new URLSearchParams(Object.entries(filters).filter(([, v]) => v !== '')).toString();

  const [result, setResult] = useState<{ key: string; rows: TenantRow[]; meta: Pagination } | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState(filters.q);
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [dialog, setDialog] = useState<{ kind: DialogKind; t: TenantRow } | null>(null);
  const [flash, setFlash] = useState('');
  const [registering, setRegistering] = useState(false);

  useEffect(() => {
    let active = true;
    adminApi.plans().then(
      (d) => active && setPlans(d.plans),
      () => undefined // the dialogs explain when there is no plan to choose
    );
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const query = Object.fromEntries(new URLSearchParams(key));
    adminApi.tenants({ ...query, per_page: 25 }).then(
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

  function update(next: Partial<typeof filters>) {
    const merged = { ...filters, page: '1', ...next };
    const qs = new URLSearchParams(Object.entries(merged).filter(([k, v]) => v !== '' && !(k === 'page' && v === '1'))).toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    update({ q: search.trim() });
  }

  const loading = !result || result.key !== key;

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-extrabold tracking-tight text-ink">Companies</h1>
        <div className="flex items-center gap-3">
          {result && <p className="text-sm text-muted">{result.meta.total} found</p>}
          <button type="button" className={btnPrimary} onClick={() => setRegistering(true)}>
            + Register company
          </button>
        </div>
      </div>

      <form onSubmit={submit} className="grid gap-2 sm:grid-cols-[1fr_auto_auto_auto]" role="search">
        <label className="sr-only" htmlFor="q">
          Search
        </label>
        <input id="q" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Company, code, owner or email" className={inputCls} />
        <select aria-label="Status" value={filters.status} onChange={(e) => update({ status: e.target.value })} className={inputCls}>
          <option value="">Any status</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
            </option>
          ))}
        </select>
        <select aria-label="Billing" value={filters.billing} onChange={(e) => update({ billing: e.target.value })} className={inputCls}>
          <option value="">Any billing</option>
          {BILLINGS.map((s) => (
            <option key={s} value={s}>
              {BILLING_LABEL[s]}
            </option>
          ))}
        </select>
        <button type="submit" className={btnOutline}>
          Search
        </button>
      </form>

      {error && <Notice tone="error">{error}</Notice>}
      {flash && <Notice tone="ok">{flash}</Notice>}

      <Panel>
        {!result ? (
          <div className="grid gap-2" aria-busy="true">
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        ) : result.rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted">No companies match.</p>
        ) : (
          <div className={loading ? 'opacity-60 transition-opacity' : ''} aria-busy={loading}>
            <TenantTable rows={result.rows} actions={(t) => <RowActions t={t} open={(kind, row) => setDialog({ kind, t: row })} />} />
          </div>
        )}
      </Panel>

      {registering && (
        <RegisterCompanyDialog
          plans={plans}
          onClose={() => setRegistering(false)}
          onDone={(tenant, message) => {
            setFlash(`${tenant.company_name}: ${message}`);
            setResult((r) => r && { ...r, rows: [tenant, ...r.rows.filter((row) => row.code !== tenant.code)], meta: { ...r.meta, total: r.meta.total + 1 } });
          }}
        />
      )}

      {dialog && (
        <CompanyDialog
          kind={dialog.kind}
          company={dialog.t}
          plans={plans}
          onClose={() => setDialog(null)}
          onDone={(tenant, message) => {
            setFlash(`${tenant.company_name}: ${message}`);
            setResult((r) => r && { ...r, rows: r.rows.map((row) => (row.code === tenant.code ? { ...row, ...tenant } : row)) });
          }}
        />
      )}

      {result && result.meta.last_page > 1 && (
        <nav aria-label="Pages" className="flex items-center justify-center gap-3 text-sm">
          <button type="button" className={btnOutline} disabled={result.meta.page <= 1} onClick={() => update({ page: String(result.meta.page - 1) })}>
            Previous
          </button>
          <span className="text-muted">
            Page {result.meta.page} of {result.meta.last_page}
          </span>
          <button
            type="button"
            className={btnOutline}
            disabled={result.meta.page >= result.meta.last_page}
            onClick={() => update({ page: String(result.meta.page + 1) })}
          >
            Next
          </button>
        </nav>
      )}
    </div>
  );
}
