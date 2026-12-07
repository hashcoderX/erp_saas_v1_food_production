'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import axios, { isAxiosError } from '@/lib/http';

type DirectorySupplier = {
  id: number;
  company_name: string;
  contact_person: string;
  email: string;
  phone: string;
  address: string | null;
  district: string;
  serves: string[];
  categories: string[];
  category_labels: string[];
  description: string | null;
  website: string | null;
  business_reg_no: string | null;
  added: boolean;
  local_supplier_id: number | null;
};

type Meta = { total: number; page: number; last_page: number; categories: { key: string; label: string }[]; districts: string[] };
type Filters = { q: string; category: string; district: string; page: number };

const errorText = (e: unknown, fallback: string) => (isAxiosError(e) && typeof e.response?.data?.message === 'string' ? e.response.data.message : fallback);

const inputCls =
  'w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20';

/**
 * Supplier directory: suppliers who registered on the Ceylon ERP website and were approved by the Ceylon ERP team.
 * "Add to my suppliers" copies one into this company's supplier list, linked to the directory listing.
 */
export default function SupplierDirectoryPage() {
  const router = useRouter();
  const [token, setToken] = useState('');
  const [filters, setFilters] = useState<Filters>({ q: '', category: '', district: '', page: 1 });
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<DirectorySupplier[] | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [loadedKey, setLoadedKey] = useState('');
  const [error, setError] = useState('');
  const [flash, setFlash] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [adding, setAdding] = useState<number | null>(null);

  useEffect(() => {
    const stored = localStorage.getItem('token');
    if (!stored) router.push('/');
    else setToken(stored);
  }, [router]);

  // The list is "loading" while the results on screen are for other filters than the ones chosen.
  const key = JSON.stringify(filters);
  const loading = loadedKey !== key;

  useEffect(() => {
    if (!token) return;
    let active = true;
    const requested = JSON.stringify(filters);
    axios
      .get('/api/stock/supplier-directory', {
        headers: { Authorization: `Bearer ${token}` },
        params: { q: filters.q || undefined, category: filters.category || undefined, district: filters.district || undefined, page: filters.page },
      })
      .then((res) => {
        if (!active) return;
        setRows(res.data.data ?? []);
        setMeta(res.data.meta ?? null);
        setError('');
        setLoadedKey(requested);
      })
      .catch((e) => {
        if (!active) return;
        setError(errorText(e, 'Could not load the supplier directory. Please try again.'));
        setLoadedKey(requested);
      });
    return () => {
      active = false;
    };
  }, [token, filters]);

  function submit(e: FormEvent) {
    e.preventDefault();
    setFilters((f) => ({ ...f, q: search.trim(), page: 1 }));
  }

  async function add(s: DirectorySupplier) {
    setAdding(s.id);
    setFlash(null);
    try {
      const res = await axios.post(`/api/stock/supplier-directory/${s.id}/add`, {}, { headers: { Authorization: `Bearer ${token}` } });
      const localId = res.data?.data?.supplier?.id ?? null;
      setRows((list) => list?.map((r) => (r.id === s.id ? { ...r, added: true, local_supplier_id: localId } : r)) ?? null);
      setFlash({ tone: 'ok', text: res.data?.message ?? `${s.company_name} was added to your suppliers.` });
    } catch (e) {
      setFlash({ tone: 'error', text: errorText(e, `Could not add ${s.company_name}. Please try again.`) });
    } finally {
      setAdding(null);
    }
  }

  const filtered = filters.q || filters.category || filters.district;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-stone-900">Supplier directory</h2>
          <p className="mt-0.5 max-w-2xl text-sm text-stone-500">
            Suppliers registered on the Ceylon ERP website and checked by our team. Add one to your own supplier list to use it in purchase orders and goods received
            notes. We let the supplier know you added them.
          </p>
        </div>
        <Link href="/dashboard/stock/suppliers" className="text-sm font-medium text-emerald-700 hover:underline">
          My suppliers →
        </Link>
      </div>

      <form onSubmit={submit} role="search" className="grid gap-2 rounded-lg border border-stone-200 bg-white p-3 sm:grid-cols-[1fr_220px_200px_auto]">
        <label htmlFor="dir-q" className="sr-only">
          Search
        </label>
        <input id="dir-q" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name, product or contact" className={inputCls} />
        <select aria-label="What they supply" value={filters.category} onChange={(e) => setFilters((f) => ({ ...f, category: e.target.value, page: 1 }))} className={inputCls}>
          <option value="">Everything</option>
          {meta?.categories.map((c) => (
            <option key={c.key} value={c.key}>
              {c.label}
            </option>
          ))}
        </select>
        <select aria-label="Delivers to" value={filters.district} onChange={(e) => setFilters((f) => ({ ...f, district: e.target.value, page: 1 }))} className={inputCls}>
          <option value="">Any district</option>
          {meta?.districts.map((d) => (
            <option key={d} value={d}>
              Delivers to {d}
            </option>
          ))}
        </select>
        <button type="submit" className="rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-stone-700">
          Search
        </button>
      </form>

      {flash && (
        <div
          role={flash.tone === 'error' ? 'alert' : 'status'}
          className={`flex items-start justify-between gap-3 rounded-md border px-4 py-3 text-sm ${flash.tone === 'error' ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}
        >
          <span>{flash.text}</span>
          {flash.tone === 'ok' && (
            <Link href="/dashboard/stock/suppliers" className="whitespace-nowrap font-medium underline">
              View my suppliers
            </Link>
          )}
        </div>
      )}

      {error ? (
        <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      ) : !rows ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-56 animate-pulse rounded-lg border border-stone-200 bg-white" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-lg border border-dashed border-stone-300 bg-white px-6 py-12 text-center">
          <p className="font-medium text-stone-900">{filtered ? 'No suppliers match your search.' : 'No suppliers are listed yet.'}</p>
          <p className="mt-1 text-sm text-stone-500">
            {filtered ? 'Try another product type or district.' : 'Suppliers join from the Ceylon ERP website. Ask yours to register at /suppliers.'}
          </p>
          {filtered && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setFilters({ q: '', category: '', district: '', page: 1 });
              }}
              className="mt-4 rounded-md border border-stone-300 bg-white px-3.5 py-2 text-sm font-medium text-stone-800 hover:bg-stone-100"
            >
              Clear filters
            </button>
          )}
        </div>
      ) : (
        <>
          <p className="text-sm text-stone-500">
            {meta?.total ?? rows.length} supplier{(meta?.total ?? rows.length) === 1 ? '' : 's'}
          </p>
          <ul className={`grid gap-4 sm:grid-cols-2 xl:grid-cols-3 ${loading ? 'opacity-60 transition-opacity' : ''}`} aria-busy={loading}>
            {rows.map((s) => (
              <li key={s.id} className="flex flex-col rounded-lg border border-stone-200 bg-white p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="truncate font-semibold text-stone-900" title={s.company_name}>
                      {s.company_name}
                    </h3>
                    <p className="text-xs text-stone-500">
                      {s.district} · delivers to {s.serves.length > 3 ? `${s.serves.slice(0, 3).join(', ')} +${s.serves.length - 3}` : s.serves.join(', ')}
                    </p>
                  </div>
                  {s.added && <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">In my list</span>}
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {s.category_labels.map((c) => (
                    <span key={c} className="rounded-full bg-stone-100 px-2 py-0.5 text-xs text-stone-700">
                      {c}
                    </span>
                  ))}
                </div>

                {s.description && <p className="mt-3 line-clamp-3 text-sm text-stone-600">{s.description}</p>}

                <dl className="mt-3 space-y-1 text-sm">
                  <div className="flex gap-2">
                    <dt className="w-16 shrink-0 text-stone-500">Contact</dt>
                    <dd className="min-w-0 truncate text-stone-900">{s.contact_person}</dd>
                  </div>
                  <div className="flex gap-2">
                    <dt className="w-16 shrink-0 text-stone-500">Phone</dt>
                    <dd>
                      <a href={`tel:${s.phone.replace(/\s+/g, '')}`} className="text-emerald-700 hover:underline">
                        {s.phone}
                      </a>
                    </dd>
                  </div>
                  <div className="flex gap-2">
                    <dt className="w-16 shrink-0 text-stone-500">Email</dt>
                    <dd className="min-w-0 truncate">
                      <a href={`mailto:${s.email}`} className="text-emerald-700 hover:underline">
                        {s.email}
                      </a>
                    </dd>
                  </div>
                  {s.website && (
                    <div className="flex gap-2">
                      <dt className="w-16 shrink-0 text-stone-500">Website</dt>
                      <dd className="min-w-0 truncate">
                        <a href={s.website} target="_blank" rel="noreferrer nofollow" className="text-emerald-700 hover:underline">
                          {s.website.replace(/^https?:\/\//, '')}
                        </a>
                      </dd>
                    </div>
                  )}
                </dl>

                <div className="mt-auto pt-4">
                  {s.added ? (
                    <Link
                      href="/dashboard/stock/suppliers"
                      className="inline-flex w-full items-center justify-center rounded-md border border-stone-300 bg-white px-3.5 py-2 text-sm font-medium text-stone-800 hover:bg-stone-100"
                    >
                      Added · open my suppliers
                    </Link>
                  ) : (
                    <button
                      type="button"
                      onClick={() => add(s)}
                      disabled={adding !== null}
                      className="inline-flex w-full items-center justify-center rounded-md bg-emerald-700 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-emerald-800 disabled:cursor-wait disabled:opacity-60"
                    >
                      {adding === s.id ? 'Adding…' : 'Add to my suppliers'}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>

          {meta && meta.last_page > 1 && (
            <nav aria-label="Pages" className="flex items-center justify-center gap-3 text-sm">
              <button
                type="button"
                disabled={meta.page <= 1 || loading}
                onClick={() => setFilters((f) => ({ ...f, page: f.page - 1 }))}
                className="rounded-md border border-stone-300 bg-white px-3.5 py-2 font-medium text-stone-800 hover:bg-stone-100 disabled:opacity-50"
              >
                Previous
              </button>
              <span className="text-stone-500">
                Page {meta.page} of {meta.last_page}
              </span>
              <button
                type="button"
                disabled={meta.page >= meta.last_page || loading}
                onClick={() => setFilters((f) => ({ ...f, page: f.page + 1 }))}
                className="rounded-md border border-stone-300 bg-white px-3.5 py-2 font-medium text-stone-800 hover:bg-stone-100 disabled:opacity-50"
              >
                Next
              </button>
            </nav>
          )}
        </>
      )}
    </div>
  );
}
