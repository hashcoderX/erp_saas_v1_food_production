'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import PageSkeleton from '@/app/components/PageSkeleton';
import { api, errorMessage, formatDate, money, ui, useAuthGuard } from '../../_lib/assets';
import type { Instalment, Liability } from '../../_lib/liabilities';
import LiabilityPaymentModal from '../../_components/LiabilityPaymentModal';
import { EmptyRow, Notice, PageHeader } from '../../_components/ui';

type AlertRow = {
  instalment: Instalment & { id: number; liability_id: number };
  liability: Pick<Liability, 'id' | 'liability_code' | 'name' | 'creditor' | 'category'>;
  days_overdue: number;
  days_until_due: number;
};

type Alerts = {
  overdue: AlertRow[];
  upcoming: AlertRow[];
  overdue_count: number;
  overdue_amount: number;
  upcoming_amount: number;
  days: number;
};

export default function DueAndOverduePage() {
  const ready = useAuthGuard();
  const [days, setDays] = useState(30);
  const [alerts, setAlerts] = useState<Alerts | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [paying, setPaying] = useState<Liability | null>(null);

  const load = async () => {
    try {
      const res = await api.get('/api/liabilities/alerts', { days });
      setAlerts(res.data);
    } catch (err) {
      setError(errorMessage(err, 'Could not load due payments.'));
    }
  };

  useEffect(() => {
    if (ready) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, days]);

  const openPayment = async (liabilityId: number) => {
    try {
      const res = await api.get(`/api/liabilities/${liabilityId}`);
      setPaying(res.data);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  if (!ready || !alerts) {
    return (
      <div className="space-y-4">
        <Notice message={error} />
        <div className="flex min-h-[50vh] items-center justify-center">
          <PageSkeleton />
        </div>
      </div>
    );
  }

  const table = (rows: AlertRow[], overdue: boolean) => (
    <div className="overflow-x-auto">
      <table className="min-w-full divide-y divide-stone-200">
        <thead className="bg-stone-50">
          <tr>
            <th className={ui.th}>Due date</th>
            <th className={ui.th}>Liability</th>
            <th className={ui.th}>Creditor</th>
            <th className={ui.th}>Instalment</th>
            <th className={`${ui.th} text-right`}>Amount due</th>
            <th className="px-4 py-2.5" />
          </tr>
        </thead>
        <tbody className="divide-y divide-stone-100">
          {rows.map((r) => (
            <tr key={r.instalment.id}>
              <td className={`${ui.td} whitespace-nowrap`}>
                {formatDate(r.instalment.due_date)}
                <span className={`block text-xs ${overdue ? 'font-medium text-rose-700' : 'text-stone-500'}`}>
                  {overdue ? `${r.days_overdue} day${r.days_overdue === 1 ? '' : 's'} late` : r.days_until_due === 0 ? 'Due today' : `In ${r.days_until_due} day${r.days_until_due === 1 ? '' : 's'}`}
                </span>
              </td>
              <td className={ui.td}>
                <Link href={`/dashboard/assets/liabilities/${r.liability.id}`} className="font-medium text-stone-900 hover:underline">
                  {r.liability.name}
                </Link>
                <span className="block text-xs text-stone-500">
                  {r.liability.liability_code} · {r.liability.category}
                </span>
              </td>
              <td className={ui.td}>{r.liability.creditor}</td>
              <td className={`${ui.td} text-stone-500`}>No. {r.instalment.instalment_no}</td>
              <td className={`${ui.td} text-right font-medium tabular-nums ${overdue ? 'text-rose-700' : 'text-stone-900'}`}>
                {money(r.instalment.balance_due)}
                {Number(r.instalment.amount_paid) > 0 && <span className="block text-xs font-normal text-stone-400">of {money(r.instalment.amount_due)}</span>}
              </td>
              <td className="px-4 py-3 text-right">
                <button type="button" onClick={() => openPayment(r.liability.id)} className="text-sm text-stone-700 hover:underline">
                  Pay
                </button>
              </td>
            </tr>
          ))}
          {rows.length === 0 && <EmptyRow colSpan={6}>{overdue ? 'Nothing is overdue.' : `Nothing due in the next ${alerts.days} days.`}</EmptyRow>}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="space-y-6">
      <PageHeader title="Due & overdue" description="Instalments and bills that are late, and what is coming up, so nothing gets missed." />

      <Notice message={error} onClose={() => setError('')} />
      <Notice message={success} tone="success" onClose={() => setSuccess('')} />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className={`rounded-lg border px-4 py-3 ${alerts.overdue_count ? 'border-rose-200 bg-rose-50' : 'border-stone-200 bg-white'}`}>
          <p className={`text-xs ${alerts.overdue_count ? 'text-rose-700' : 'text-stone-500'}`}>Overdue</p>
          <p className={`mt-1 text-xl font-semibold tabular-nums ${alerts.overdue_count ? 'text-rose-800' : 'text-stone-900'}`}>{money(alerts.overdue_amount)}</p>
          <p className="text-xs text-stone-500">
            {alerts.overdue_count} instalment{alerts.overdue_count === 1 ? '' : 's'}
          </p>
        </div>
        <div className="rounded-lg border border-stone-200 bg-white px-4 py-3">
          <p className="text-xs text-stone-500">Due in the next {alerts.days} days</p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-stone-900">{money(alerts.upcoming_amount)}</p>
          <p className="text-xs text-stone-500">
            {alerts.upcoming.length} instalment{alerts.upcoming.length === 1 ? '' : 's'}
          </p>
        </div>
      </div>

      <section className={ui.card}>
        <div className="border-b border-stone-200 px-4 py-3">
          <h3 className="text-sm font-semibold text-rose-800">Overdue</h3>
        </div>
        {table(alerts.overdue, true)}
      </section>

      <section className={ui.card}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 px-4 py-3">
          <h3 className="text-sm font-semibold text-stone-900">Coming up</h3>
          <select value={days} onChange={(e) => setDays(Number(e.target.value))} className={`${ui.input} w-auto py-1.5`}>
            <option value={7}>Next 7 days</option>
            <option value={14}>Next 14 days</option>
            <option value={30}>Next 30 days</option>
            <option value={60}>Next 60 days</option>
            <option value={90}>Next 90 days</option>
          </select>
        </div>
        {table(alerts.upcoming, false)}
      </section>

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
