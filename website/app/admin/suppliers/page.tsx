'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { adminApi, fmtDate, SUPPLIER_STATUS_LABEL, type Pagination, type SupplierRow, type SupplierStatus } from '@/lib/admin';
import { btnOutline, inputCls, Notice, Panel } from '@/components/admin/ui';
import SupplierStatusBadge from '@/components/admin/SupplierStatusBadge';
import Skeleton from '@/components/ui/Skeleton';

const STATUSES: SupplierStatus[] = ['pending', 'approved', 'rejected', 'hidden'];

export default function SuppliersPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
      <Suppliers />
    </Suspense>
  );
}

type Meta = Pagination & { counts?: Record<string, number> };

/** Suppliers who registered on the website. New ones wait here until approved; only approved ones are shown to ERP users. */
function Suppliers() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const filters = { q: params.get('q') ?? '', status: params.get('status') ?? '', page: params.get('page') ?? '1' };
  const key = new URLSearchParams(Object.entries(filters).filter(([, v]) => v !== '')).toString();

  const [result, setResult] = useState<{ key: string; rows: SupplierRow[]; meta: Meta } | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState(filters.q);

  useEffect(() => {
    let active = true;
    const query = Object.fromEntries(new URLSearchParams(key));
    adminApi.suppliers({ ...query, per_page: 25 }).then(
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
  const counts = result?.meta.counts ?? {};

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink">Suppliers</h1>
          <p className="mt-1 text-sm text-muted">
            Businesses that registered on <Link href="/suppliers" className="font-semibold text-green hover:underline">/suppliers</Link>. Approve them to show them in the ERP supplier
            directory.
          </p>
        </div>
        {result && <p className="text-sm text-muted">{result.meta.total} found</p>}
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by status">
        {(['', ...STATUSES] as const).map((s) => {
          const on = filters.status === s;
          const n = s ? counts[s] ?? 0 : Object.values(counts).reduce((a, b) => a + Number(b), 0);
          return (
            <button
              key={s || 'all'}
              type="button"
              aria-pressed={on}
              onClick={() => update({ status: s })}
              className={`rounded-full border px-3 py-1.5 text-sm font-semibold transition ${on ? 'border-green bg-green-soft text-green' : 'border-line bg-white text-ink hover:border-faint'}`}
            >
              {s ? SUPPLIER_STATUS_LABEL[s] : 'All'} <span className="text-muted">{n}</span>
            </button>
          );
        })}
      </div>

      <form onSubmit={submit} className="grid gap-2 sm:grid-cols-[1fr_auto]" role="search">
        <label className="sr-only" htmlFor="q">
          Search
        </label>
        <input id="q" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Business, contact person, email or phone" className={inputCls} />
        <button type="submit" className={btnOutline}>
          Search
        </button>
      </form>

      {error && <Notice tone="error">{error}</Notice>}

      <Panel>
        {!result ? (
          <div className="grid gap-2" aria-busy="true">
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        ) : result.rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted">{filters.status === 'pending' ? 'No suppliers are waiting for approval.' : 'No suppliers match.'}</p>
        ) : (
          <div className={`overflow-x-auto ${loading ? 'opacity-60 transition-opacity' : ''}`} aria-busy={loading}>
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-muted">
                <tr className="border-b border-line">
                  <th className="py-2 pr-3 font-semibold">Business</th>
                  <th className="py-2 pr-3 font-semibold">Contact</th>
                  <th className="py-2 pr-3 font-semibold">Supplies</th>
                  <th className="py-2 pr-3 font-semibold">Status</th>
                  <th className="py-2 pr-3 text-right font-semibold">Companies</th>
                  <th className="py-2 pr-3 font-semibold">Registered</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {result.rows.map((s) => (
                  <tr key={s.id} className="align-top">
                    <td className="py-2.5 pr-3">
                      <Link href={`/admin/suppliers/${s.id}`} className="font-semibold text-ink hover:underline">
                        {s.company_name}
                      </Link>
                      <div className="text-xs text-muted">{s.district}</div>
                    </td>
                    <td className="py-2.5 pr-3">
                      <div>{s.contact_person}</div>
                      <div className="text-xs text-muted">
                        {s.email} · {s.phone}
                      </div>
                    </td>
                    <td className="max-w-[220px] py-2.5 pr-3 text-xs text-muted">{s.category_labels.join(', ')}</td>
                    <td className="py-2.5 pr-3">
                      <SupplierStatusBadge status={s.status} />
                    </td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">{s.companies}</td>
                    <td className="py-2.5 pr-3 whitespace-nowrap text-muted">{fmtDate(s.created_at)}</td>
                    <td className="py-2.5 text-right">
                      <Link
                        href={`/admin/suppliers/${s.id}`}
                        className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-bold text-ink transition ${s.status === 'pending' ? 'bg-gold hover:bg-gold-hover' : 'border border-line bg-white hover:border-faint'}`}
                      >
                        {s.status === 'pending' ? 'Review' : 'Open'}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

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
