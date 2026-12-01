'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import PageSkeleton from '@/app/components/PageSkeleton';
import { api, errorMessage, formatDate, money, ui, useAuthGuard, type Named } from '../_lib/assets';
import {
  CLASSIFICATION_LABELS,
  LIABILITY_STATUS_LABELS,
  LIABILITY_STATUS_STYLES,
  type Classification,
  type Liability,
} from '../_lib/liabilities';
import LiabilityForm from '../_components/LiabilityForm';
import LiabilityPaymentModal from '../_components/LiabilityPaymentModal';
import { EmptyRow, Notice, PageHeader } from '../_components/ui';

const PAGE_SIZE = 15;

export default function LiabilityRegisterPage() {
  const ready = useAuthGuard();
  const [liabilities, setLiabilities] = useState<Liability[]>([]);
  const [categories, setCategories] = useState<Record<string, Classification>>({});
  const [companies, setCompanies] = useState<Named[]>([]);
  const [nextCode, setNextCode] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('active');
  const [classification, setClassification] = useState('');
  const [category, setCategory] = useState('');
  const [page, setPage] = useState(1);

  const [showForm, setShowForm] = useState(false);
  const [paying, setPaying] = useState<Liability | null>(null);

  const load = async () => {
    try {
      const [list, meta, comps] = await Promise.all([api.get('/api/liabilities'), api.get('/api/liabilities/meta'), api.get('/api/companies').catch(() => [])]);
      setLiabilities(list.data || []);
      setCategories(meta.data?.categories || {});
      setNextCode(meta.data?.next_code || '');
      setCompanies(Array.isArray(comps) ? comps : comps?.data || []);
    } catch (err) {
      setError(errorMessage(err, 'Could not load liabilities.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (ready) void load();
  }, [ready]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return liabilities.filter((l) => {
      if (status && l.status !== status) return false;
      if (classification && l.classification !== classification) return false;
      if (category && l.category !== category) return false;
      if (!q) return true;
      return [l.liability_code, l.name, l.creditor, l.reference].some((v) => String(v || '').toLowerCase().includes(q));
    });
  }, [liabilities, search, status, classification, category]);

  useEffect(() => setPage(1), [search, status, classification, category]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageRows = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const totals = useMemo(() => {
    const active = liabilities.filter((l) => l.status === 'active');
    const sum = (rows: Liability[]) => rows.reduce((s, l) => s + Number(l.outstanding_balance), 0);
    return {
      outstanding: sum(active),
      current: sum(active.filter((l) => l.classification === 'current')),
      nonCurrent: sum(active.filter((l) => l.classification === 'non_current')),
      overdue: active.reduce((s, l) => s + Number(l.overdue_amount || 0), 0),
      overdueCount: active.filter((l) => l.overdue_count > 0).length,
    };
  }, [liabilities]);

  const exportCsv = () => {
    const header = ['Code', 'Name', 'Category', 'Classification', 'Creditor', 'Reference', 'Original amount', 'Interest %', 'Start', 'Maturity', 'Outstanding', 'Next due', 'Next amount', 'Overdue', 'Status'];
    const rows = filtered.map((l) => [
      l.liability_code,
      l.name,
      l.category,
      CLASSIFICATION_LABELS[l.classification],
      l.creditor,
      l.reference || '',
      Number(l.original_amount).toFixed(2),
      Number(l.interest_rate),
      l.start_date,
      l.maturity_date || '',
      Number(l.outstanding_balance).toFixed(2),
      l.next_due_date || '',
      l.next_due_amount ?? '',
      Number(l.overdue_amount || 0).toFixed(2),
      LIABILITY_STATUS_LABELS[l.status],
    ]);
    const csv = [header, ...rows].map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `liabilities-${new Date().toISOString().slice(0, 10)}.csv`;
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

  const stat = (label: string, value: string, tone = 'text-stone-900', hint?: string) => (
    <div className="rounded-lg border border-stone-200 bg-white px-4 py-3">
      <p className="text-xs text-stone-500">{label}</p>
      <p className={`mt-1 text-xl font-semibold tabular-nums ${tone}`}>{value}</p>
      {hint && <p className="text-xs text-stone-400">{hint}</p>}
    </div>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Liability register"
        description="Loans, finance and payables the business owes, with what is still outstanding."
        actions={
          <>
            <button type="button" onClick={exportCsv} disabled={!filtered.length} className={ui.secondaryButton}>
              Export CSV
            </button>
            <button type="button" onClick={() => setShowForm(true)} className={ui.primaryButton}>
              Register liability
            </button>
          </>
        }
      />

      <Notice message={error} onClose={() => setError('')} />
      <Notice message={success} tone="success" onClose={() => setSuccess('')} />

      {totals.overdue > 0 && (
        <Link
          href="/dashboard/assets/liabilities/overdue"
          className="flex items-center justify-between gap-3 rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 hover:bg-rose-100"
        >
          <span>
            <strong>{money(totals.overdue)}</strong> is overdue across {totals.overdueCount} liabilit{totals.overdueCount === 1 ? 'y' : 'ies'}.
          </span>
          <span className="font-medium">See what&apos;s due →</span>
        </Link>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stat('Total outstanding', money(totals.outstanding))}
        {stat('Current', money(totals.current), 'text-stone-900', 'Due within a year')}
        {stat('Non-current', money(totals.nonCurrent), 'text-stone-900', 'Long term')}
        {stat('Overdue', money(totals.overdue), totals.overdue > 0 ? 'text-rose-700' : 'text-stone-900')}
      </div>

      <section className={ui.card}>
        <div className="flex flex-col gap-2 border-b border-stone-200 p-4 sm:flex-row sm:flex-wrap">
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search code, name, creditor…" className={`${ui.input} sm:w-64`} />
          <select value={status} onChange={(e) => setStatus(e.target.value)} className={`${ui.input} sm:w-40`}>
            <option value="">All statuses</option>
            {Object.entries(LIABILITY_STATUS_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <select value={classification} onChange={(e) => setClassification(e.target.value)} className={`${ui.input} sm:w-40`}>
            <option value="">Current &amp; non-current</option>
            <option value="current">Current</option>
            <option value="non_current">Non-current</option>
          </select>
          <select value={category} onChange={(e) => setCategory(e.target.value)} className={`${ui.input} sm:w-56`}>
            <option value="">All categories</option>
            {Object.keys(categories).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        {loading ? (
          <p className="px-4 py-12 text-center text-sm text-stone-500">Loading liabilities…</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-stone-200">
              <thead className="bg-stone-50">
                <tr>
                  <th className={ui.th}>Liability</th>
                  <th className={ui.th}>Creditor</th>
                  <th className={`${ui.th} text-right`}>Original</th>
                  <th className={`${ui.th} text-right`}>Outstanding</th>
                  <th className={ui.th}>Next payment</th>
                  <th className={ui.th}>Status</th>
                  <th className="px-4 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {pageRows.map((l) => {
                  const progress = l.instalments_total ? Math.round((l.instalments_paid / l.instalments_total) * 100) : 0;
                  return (
                    <tr key={l.id} className="hover:bg-stone-50">
                      <td className={ui.td}>
                        <Link href={`/dashboard/assets/liabilities/${l.id}`} className="font-medium text-stone-900 hover:underline">
                          {l.name}
                        </Link>
                        <span className="block text-xs text-stone-500">
                          {l.liability_code} · {l.category} · {CLASSIFICATION_LABELS[l.classification]}
                        </span>
                      </td>
                      <td className={ui.td}>{l.creditor}</td>
                      <td className={`${ui.td} text-right tabular-nums`}>
                        {money(l.original_amount)}
                        {Number(l.interest_rate) > 0 && <span className="block text-xs text-stone-400">{Number(l.interest_rate)}% p.a.</span>}
                      </td>
                      <td className={`${ui.td} text-right`}>
                        <span className="font-medium tabular-nums text-stone-900">{money(l.outstanding_balance)}</span>
                        {l.instalments_total > 1 && (
                          <span className="block text-xs text-stone-400">
                            {l.instalments_paid}/{l.instalments_total} paid · {progress}%
                          </span>
                        )}
                      </td>
                      <td className={`${ui.td} whitespace-nowrap`}>
                        {l.status !== 'active' ? (
                          <span className="text-stone-400">—</span>
                        ) : l.overdue_count > 0 ? (
                          <span className="font-medium text-rose-700">
                            {money(l.overdue_amount)} overdue
                            <span className="block text-xs font-normal">
                              {l.overdue_count} instalment{l.overdue_count === 1 ? '' : 's'}
                            </span>
                          </span>
                        ) : (
                          <>
                            {money(l.next_due_amount)}
                            <span className="block text-xs text-stone-500">{formatDate(l.next_due_date)}</span>
                          </>
                        )}
                      </td>
                      <td className={ui.td}>
                        <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${LIABILITY_STATUS_STYLES[l.status]}`}>
                          {LIABILITY_STATUS_LABELS[l.status]}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        {l.status === 'active' && (
                          <button type="button" onClick={() => setPaying(l)} className="text-sm text-stone-700 hover:underline">
                            Pay
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {pageRows.length === 0 && (
                  <EmptyRow colSpan={7}>
                    {liabilities.length === 0 ? 'No liabilities registered yet. Use “Register liability” to add a loan, finance agreement or bill.' : 'No liabilities match these filters.'}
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
        <LiabilityForm
          categories={categories}
          companies={companies}
          nextCode={nextCode}
          onClose={() => setShowForm(false)}
          onSaved={(l) => {
            setShowForm(false);
            setSuccess(`${l.liability_code} · ${l.name} registered.`);
            void load();
          }}
        />
      )}

      {paying && (
        <LiabilityPaymentModal
          liability={paying}
          onClose={() => setPaying(null)}
          onDone={(message) => {
            setPaying(null);
            setSuccess(message);
            void load();
          }}
        />
      )}
    </div>
  );
}
