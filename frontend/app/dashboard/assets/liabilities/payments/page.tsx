'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import PageSkeleton from '@/app/components/PageSkeleton';
import { api, errorMessage, formatDate, money, ui, useAuthGuard } from '../../_lib/assets';
import { PAYMENT_METHOD_LABELS, type LiabilityPayment } from '../../_lib/liabilities';
import { EmptyRow, Notice, PageHeader } from '../../_components/ui';

export default function LiabilityPaymentsPage() {
  const ready = useAuthGuard();
  const [from, setFrom] = useState(`${new Date().getFullYear()}-01-01`);
  const [to, setTo] = useState('');
  const [search, setSearch] = useState('');
  const [payments, setPayments] = useState<LiabilityPayment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!ready) return;
    let active = true;
    api
      .get('/api/liabilities/payments', { from: from || undefined, to: to || undefined })
      .then((res) => {
        if (active) setPayments(res.data || []);
      })
      .catch((err) => active && setError(errorMessage(err, 'Could not load payments.')))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [ready, from, to]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return payments;
    return payments.filter((p) =>
      [p.liability?.liability_code, p.liability?.name, p.liability?.creditor, p.reference, p.notes].some((v) => String(v || '').toLowerCase().includes(q))
    );
  }, [payments, search]);

  const totals = useMemo(
    () => ({
      amount: visible.reduce((s, p) => s + Number(p.amount), 0),
      principal: visible.reduce((s, p) => s + Number(p.principal_portion), 0),
      interest: visible.reduce((s, p) => s + Number(p.interest_portion), 0),
      penalty: visible.reduce((s, p) => s + Number(p.penalty), 0),
    }),
    [visible]
  );

  const exportCsv = () => {
    const header = ['Date', 'Code', 'Liability', 'Creditor', 'Amount', 'Principal', 'Interest', 'Late fee', 'Method', 'Reference', 'Notes'];
    const rows = visible.map((p) => [
      p.payment_date,
      p.liability?.liability_code || '',
      p.liability?.name || '',
      p.liability?.creditor || '',
      p.amount,
      p.principal_portion,
      p.interest_portion,
      p.penalty,
      PAYMENT_METHOD_LABELS[p.payment_method] || p.payment_method,
      p.reference || '',
      p.notes || '',
    ]);
    const csv = [header, ...rows].map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `liability-payments-${from || 'all'}.csv`;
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

  return (
    <div className="space-y-6">
      <PageHeader
        title="Payment history"
        description="Every repayment made on loans, finance and bills, split into principal and interest."
        actions={
          <button type="button" onClick={exportCsv} disabled={!visible.length} className={ui.secondaryButton}>
            Export CSV
          </button>
        }
      />

      <Notice message={error} onClose={() => setError('')} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ['Total paid', totals.amount],
          ['Principal', totals.principal],
          ['Interest', totals.interest],
          ['Late fees', totals.penalty],
        ].map(([label, value]) => (
          <div key={label as string} className="rounded-lg border border-stone-200 bg-white px-4 py-3">
            <p className="text-xs text-stone-500">{label}</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-stone-900">{money(value as number)}</p>
          </div>
        ))}
      </div>

      <section className={ui.card}>
        <div className="flex flex-col gap-2 border-b border-stone-200 p-4 sm:flex-row sm:flex-wrap sm:items-end">
          <label>
            <span className="mb-1 block text-xs text-stone-500">From</span>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={`${ui.input} sm:w-44`} />
          </label>
          <label>
            <span className="mb-1 block text-xs text-stone-500">To</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={`${ui.input} sm:w-44`} />
          </label>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search liability, creditor, reference…" className={`${ui.input} sm:ml-auto sm:w-72`} />
        </div>
        {loading ? (
          <p className="px-4 py-12 text-center text-sm text-stone-500">Loading…</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-stone-200">
              <thead className="bg-stone-50">
                <tr>
                  <th className={ui.th}>Date</th>
                  <th className={ui.th}>Liability</th>
                  <th className={`${ui.th} text-right`}>Amount</th>
                  <th className={`${ui.th} text-right`}>Principal</th>
                  <th className={`${ui.th} text-right`}>Interest</th>
                  <th className={`${ui.th} text-right`}>Late fee</th>
                  <th className={ui.th}>Method</th>
                  <th className={ui.th}>Reference</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {visible.map((p) => (
                  <tr key={p.id} className="align-top">
                    <td className={`${ui.td} whitespace-nowrap`}>{formatDate(p.payment_date)}</td>
                    <td className={ui.td}>
                      {p.liability ? (
                        <Link href={`/dashboard/assets/liabilities/${p.liability.id}`} className="font-medium text-stone-900 hover:underline">
                          {p.liability.name}
                          <span className="block text-xs font-normal text-stone-500">
                            {p.liability.liability_code} · {p.liability.creditor}
                          </span>
                        </Link>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className={`${ui.td} text-right font-medium tabular-nums text-stone-900`}>{money(p.amount)}</td>
                    <td className={`${ui.td} text-right tabular-nums`}>{money(p.principal_portion)}</td>
                    <td className={`${ui.td} text-right tabular-nums`}>{money(p.interest_portion)}</td>
                    <td className={`${ui.td} text-right tabular-nums`}>{Number(p.penalty) > 0 ? money(p.penalty) : '—'}</td>
                    <td className={`${ui.td} whitespace-nowrap`}>{PAYMENT_METHOD_LABELS[p.payment_method] || p.payment_method}</td>
                    <td className={ui.td}>
                      {p.reference || '—'}
                      {p.notes && <span className="block text-xs text-stone-500">{p.notes}</span>}
                    </td>
                  </tr>
                ))}
                {visible.length === 0 && <EmptyRow colSpan={8}>No payments in this period.</EmptyRow>}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
