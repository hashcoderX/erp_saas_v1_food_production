'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import PageSkeleton from '@/app/components/PageSkeleton';
import {
  api,
  CONDITION_LABELS,
  errorMessage,
  formatDate,
  isClosed,
  money,
  STATUS_LABELS,
  ui,
  useAuthGuard,
  useLookups,
  type Asset,
  type AssetStatus,
} from './_lib/assets';
import AssetForm from './_components/AssetForm';
import AssetLabels from './_components/AssetLabels';
import { EmptyRow, Notice, PageHeader, StatusBadge } from './_components/ui';

const PAGE_SIZE = 15;

export default function AssetRegisterPage() {
  const ready = useAuthGuard();
  const { lookups, reloadLookups } = useLookups(ready);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'open' | 'all' | AssetStatus>('open');
  const [category, setCategory] = useState('');
  const [branch, setBranch] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<number[]>([]);

  const [showForm, setShowForm] = useState(false);
  const [labelAssets, setLabelAssets] = useState<Asset[] | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.get('/api/assets');
      setAssets(res.data || []);
    } catch (err) {
      setError(errorMessage(err, 'Could not load assets.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (ready) void load();
  }, [ready]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return assets.filter((a) => {
      if (status === 'open' && isClosed(a)) return false;
      if (status !== 'open' && status !== 'all' && a.status !== status) return false;
      if (category && a.category !== category) return false;
      if (branch && String(a.company_id || '') !== branch) return false;
      if (!q) return true;
      return [a.asset_code, a.name, a.serial_number, a.responsible_employee?.first_name, a.department?.name]
        .some((v) => String(v || '').toLowerCase().includes(q));
    });
  }, [assets, search, status, category, branch]);

  useEffect(() => setPage(1), [search, status, category, branch]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageRows = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const totals = useMemo(() => {
    const open = assets.filter((a) => !isClosed(a));
    return {
      count: open.length,
      cost: open.reduce((s, a) => s + Number(a.purchase_cost), 0),
      depreciation: open.reduce((s, a) => s + Number(a.accumulated_depreciation), 0),
      book: open.reduce((s, a) => s + Number(a.book_value), 0),
    };
  }, [assets]);

  const allOnPageSelected = pageRows.length > 0 && pageRows.every((a) => selected.includes(a.id));
  const toggleAllOnPage = () =>
    setSelected((prev) =>
      allOnPageSelected ? prev.filter((id) => !pageRows.some((a) => a.id === id)) : Array.from(new Set([...prev, ...pageRows.map((a) => a.id)]))
    );

  const exportCsv = () => {
    const header = ['Asset code', 'Name', 'Category', 'Branch', 'Department', 'Serial number', 'Purchase date', 'Cost', 'Accumulated depreciation', 'Book value', 'Condition', 'Status', 'Responsible'];
    const rows = filtered.map((a) => [
      a.asset_code,
      a.name,
      a.category,
      a.company?.name || '',
      a.department?.name || '',
      a.serial_number || '',
      a.purchase_date,
      Number(a.purchase_cost).toFixed(2),
      Number(a.accumulated_depreciation).toFixed(2),
      Number(a.book_value).toFixed(2),
      CONDITION_LABELS[a.condition],
      STATUS_LABELS[a.status],
      a.responsible_employee ? `${a.responsible_employee.first_name} ${a.responsible_employee.last_name || ''}`.trim() : '',
    ]);
    const csv = [header, ...rows].map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `asset-register-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  if (!ready) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <PageSkeleton />
      </div>
    );
  }

  const stat = (label: string, value: string, hint?: string) => (
    <div className="rounded-lg border border-stone-200 bg-white px-4 py-3">
      <p className="text-xs text-stone-500">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums text-stone-900">{value}</p>
      {hint && <p className="text-xs text-stone-400">{hint}</p>}
    </div>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Asset register"
        description="Every fixed asset the business owns, where it is, and what it is worth today."
        actions={
          <>
            <button type="button" onClick={exportCsv} disabled={!filtered.length} className={ui.secondaryButton}>
              Export CSV
            </button>
            <button
              type="button"
              onClick={async () => {
                await reloadLookups();
                setShowForm(true);
              }}
              className={ui.primaryButton}
            >
              Register asset
            </button>
          </>
        }
      />

      <Notice message={error} onClose={() => setError('')} />
      <Notice message={success} tone="success" onClose={() => setSuccess('')} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stat('Assets in use', String(totals.count))}
        {stat('Total cost', money(totals.cost))}
        {stat('Accumulated depreciation', money(totals.depreciation))}
        {stat('Net book value', money(totals.book))}
      </div>

      <section className={ui.card}>
        <div className="flex flex-col gap-3 border-b border-stone-200 p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:flex-wrap">
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search code, name, serial…" className={`${ui.input} sm:w-64`} />
            <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className={`${ui.input} sm:w-44`}>
              <option value="open">In use (not disposed)</option>
              <option value="all">All assets</option>
              {Object.entries(STATUS_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <select value={category} onChange={(e) => setCategory(e.target.value)} className={`${ui.input} sm:w-48`}>
              <option value="">All categories</option>
              {lookups.categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select value={branch} onChange={(e) => setBranch(e.target.value)} className={`${ui.input} sm:w-44`}>
              <option value="">All branches</option>
              {lookups.companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          {selected.length > 0 && (
            <div className="flex items-center gap-2 text-sm">
              <span className="text-stone-500">{selected.length} selected</span>
              <button type="button" onClick={() => setLabelAssets(assets.filter((a) => selected.includes(a.id)))} className={`${ui.secondaryButton} px-3 py-1.5`}>
                Print labels
              </button>
              <button type="button" onClick={() => setSelected([])} className="text-stone-500 hover:text-stone-800">
                Clear
              </button>
            </div>
          )}
        </div>

        {loading ? (
          <p className="px-4 py-12 text-center text-sm text-stone-500">Loading assets…</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-stone-200">
              <thead className="bg-stone-50">
                <tr>
                  <th className="w-10 px-4 py-2.5">
                    <input type="checkbox" checked={allOnPageSelected} onChange={toggleAllOnPage} aria-label="Select all on this page" className="rounded border-stone-300" />
                  </th>
                  <th className={ui.th}>Asset</th>
                  <th className={ui.th}>Category</th>
                  <th className={ui.th}>Location</th>
                  <th className={`${ui.th} text-right`}>Cost</th>
                  <th className={`${ui.th} text-right`}>Book value</th>
                  <th className={ui.th}>Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {pageRows.map((a) => (
                  <tr key={a.id} className="hover:bg-stone-50">
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        checked={selected.includes(a.id)}
                        onChange={() => setSelected((prev) => (prev.includes(a.id) ? prev.filter((id) => id !== a.id) : [...prev, a.id]))}
                        aria-label={`Select ${a.asset_code}`}
                        className="rounded border-stone-300"
                      />
                    </td>
                    <td className={ui.td}>
                      <Link href={`/dashboard/assets/${a.id}`} className="font-medium text-stone-900 hover:underline">
                        {a.name}
                      </Link>
                      <span className="block text-xs text-stone-500">
                        {a.asset_code}
                        {a.serial_number ? ` · S/N ${a.serial_number}` : ''}
                      </span>
                    </td>
                    <td className={ui.td}>{a.category}</td>
                    <td className={ui.td}>
                      {a.company?.name || <span className="text-stone-400">No branch</span>}
                      {a.department?.name && <span className="block text-xs text-stone-500">{a.department.name}</span>}
                    </td>
                    <td className={`${ui.td} text-right tabular-nums`}>
                      {money(a.purchase_cost)}
                      <span className="block text-xs text-stone-400">{formatDate(a.purchase_date)}</span>
                    </td>
                    <td className={`${ui.td} text-right font-medium tabular-nums text-stone-900`}>{money(a.book_value)}</td>
                    <td className={ui.td}>
                      <StatusBadge status={a.status} />
                    </td>
                  </tr>
                ))}
                {pageRows.length === 0 && (
                  <EmptyRow colSpan={7}>
                    {assets.length === 0 ? 'No assets registered yet. Use “Register asset” to add the first one.' : 'No assets match these filters.'}
                  </EmptyRow>
                )}
              </tbody>
            </table>
          </div>
        )}

        {filtered.length > PAGE_SIZE && (
          <div className="flex items-center justify-between border-t border-stone-200 px-4 py-3 text-sm text-stone-500">
            <span>
              {(currentPage - 1) * PAGE_SIZE + 1}–{Math.min(currentPage * PAGE_SIZE, filtered.length)} of {filtered.length}
            </span>
            <div className="flex gap-2">
              <button type="button" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)} className={`${ui.secondaryButton} px-3 py-1.5`}>
                Previous
              </button>
              <button type="button" disabled={currentPage === totalPages} onClick={() => setPage(currentPage + 1)} className={`${ui.secondaryButton} px-3 py-1.5`}>
                Next
              </button>
            </div>
          </div>
        )}
      </section>

      {showForm && (
        <AssetForm
          lookups={lookups}
          onClose={() => setShowForm(false)}
          onSaved={(asset) => {
            setShowForm(false);
            setSuccess(`${asset.asset_code} · ${asset.name} registered.`);
            void load();
          }}
        />
      )}

      {labelAssets && <AssetLabels assets={labelAssets} companyName={lookups.companies[0]?.name} onClose={() => setLabelAssets(null)} />}
    </div>
  );
}
