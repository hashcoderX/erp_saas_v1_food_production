'use client';

import { useEffect, useState } from 'react';
import PageSkeleton from '@/app/components/PageSkeleton';
import { api, errorMessage, formatDate, money, ui, useAuthGuard } from '../../_lib/assets';
import { CLASSIFICATION_LABELS, type Classification } from '../../_lib/liabilities';
import { EmptyRow, Notice, PageHeader } from '../../_components/ui';

type Summary = {
  period: { from: string; to: string };
  totals: {
    count: number;
    outstanding: number;
    current: number;
    non_current: number;
    current_portion_of_long_term: number;
    interest_remaining: number;
    overdue_amount: number;
  };
  maturity: { within_1_year: number; one_to_five_years: number; over_five_years: number };
  period_activity: {
    payments_count: number;
    paid_total: number;
    principal_paid: number;
    interest_paid: number;
    penalties_paid: number;
    new_liabilities: number;
  };
  by_category: { name: string; classification: Classification; count: number; original: number; outstanding: number }[];
};

export default function LiabilityReportsPage() {
  const ready = useAuthGuard();
  const [from, setFrom] = useState(`${new Date().getFullYear()}-01-01`);
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10));
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!ready) return;
    let active = true;
    api
      .get('/api/liabilities/summary', { from, to })
      .then((res) => active && setSummary(res.data))
      .catch((err) => active && setError(errorMessage(err, 'Could not load the report.')));
    return () => {
      active = false;
    };
  }, [ready, from, to]);

  if (!ready || !summary) {
    return (
      <div className="space-y-4">
        <Notice message={error} />
        <div className="flex min-h-[50vh] items-center justify-center">
          <PageSkeleton />
        </div>
      </div>
    );
  }

  const { totals, maturity, period_activity: activity } = summary;
  // Balance-sheet view: the next 12 months of long-term principal is reported under current liabilities.
  const balanceSheetCurrent = totals.current + totals.current_portion_of_long_term;
  const balanceSheetNonCurrent = totals.non_current - totals.current_portion_of_long_term;
  const maturityTotal = maturity.within_1_year + maturity.one_to_five_years + maturity.over_five_years;

  const line = (label: string, value: string, opts: { strong?: boolean; tone?: string; indent?: boolean } = {}) => (
    <div className={`flex items-center justify-between py-2 text-sm ${opts.strong ? 'font-semibold' : ''}`}>
      <dt className={`${opts.indent ? 'pl-4 text-stone-500' : 'text-stone-700'}`}>{label}</dt>
      <dd className={`tabular-nums text-stone-900 ${opts.tone || ''}`}>{value}</dd>
    </div>
  );

  const bar = (label: string, value: number) => {
    const pct = maturityTotal > 0 ? (value / maturityTotal) * 100 : 0;
    return (
      <div>
        <div className="flex justify-between text-sm">
          <span className="text-stone-700">{label}</span>
          <span className="tabular-nums text-stone-900">{money(value)}</span>
        </div>
        <div className="mt-1 h-2 overflow-hidden rounded-full bg-stone-100">
          <div className="h-full rounded-full bg-stone-700" style={{ width: `${pct}%` }} />
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Liability reports" description="What the business owes, when it falls due, and what was repaid in the period." />
      <Notice message={error} onClose={() => setError('')} />

      <div className="grid gap-6 lg:grid-cols-2">
        <section className={`${ui.card} p-5`}>
          <h3 className="text-sm font-semibold text-stone-900">Balance sheet position</h3>
          <p className="text-xs text-stone-500">Principal outstanding today, active liabilities only.</p>
          <dl className="mt-2 divide-y divide-stone-100">
            {line('Current liabilities', money(balanceSheetCurrent), { strong: true })}
            {line('Short-term payables & loans', money(totals.current), { indent: true })}
            {line('Long-term debt due within 12 months', money(totals.current_portion_of_long_term), { indent: true })}
            {line('Non-current liabilities', money(balanceSheetNonCurrent), { strong: true })}
            {line('Total liabilities', money(totals.outstanding), { strong: true })}
            {line('Interest still to pay (not yet a liability)', money(totals.interest_remaining))}
            {line('Overdue now', money(totals.overdue_amount), { tone: totals.overdue_amount > 0 ? 'text-rose-700' : '' })}
          </dl>
        </section>

        <section className={`${ui.card} p-5`}>
          <h3 className="text-sm font-semibold text-stone-900">When the principal falls due</h3>
          <div className="mt-4 space-y-4">
            {bar('Within 1 year', maturity.within_1_year)}
            {bar('1 to 5 years', maturity.one_to_five_years)}
            {bar('Over 5 years', maturity.over_five_years)}
          </div>
        </section>
      </div>

      <section className={`${ui.card} p-5`}>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-stone-900">Repayments in period</h3>
            <p className="text-xs text-stone-500">
              {formatDate(summary.period.from)} – {formatDate(summary.period.to)}
            </p>
          </div>
          <div className="flex gap-2">
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={`${ui.input} w-40 py-1.5`} aria-label="From" />
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={`${ui.input} w-40 py-1.5`} aria-label="To" />
          </div>
        </div>
        <dl className="mt-3 grid gap-x-8 sm:grid-cols-2">
          <div className="divide-y divide-stone-100">
            {line('Total paid', money(activity.paid_total), { strong: true })}
            {line('Principal repaid', money(activity.principal_paid))}
            {line('Interest expense', money(activity.interest_paid))}
          </div>
          <div className="divide-y divide-stone-100">
            {line('Late fees / penalties', money(activity.penalties_paid))}
            {line('Payments made', String(activity.payments_count))}
            {line('New liabilities taken on', String(activity.new_liabilities))}
          </div>
        </dl>
      </section>

      <section className={ui.card}>
        <div className="border-b border-stone-200 px-4 py-3">
          <h3 className="text-sm font-semibold text-stone-900">By category</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-stone-200">
            <thead className="bg-stone-50">
              <tr>
                <th className={ui.th}>Category</th>
                <th className={ui.th}>Type</th>
                <th className={`${ui.th} text-right`}>Count</th>
                <th className={`${ui.th} text-right`}>Original</th>
                <th className={`${ui.th} text-right`}>Outstanding</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {summary.by_category.map((r) => (
                <tr key={r.name}>
                  <td className={`${ui.td} font-medium text-stone-900`}>{r.name}</td>
                  <td className={ui.td}>{CLASSIFICATION_LABELS[r.classification]}</td>
                  <td className={`${ui.td} text-right tabular-nums`}>{r.count}</td>
                  <td className={`${ui.td} text-right tabular-nums`}>{money(r.original)}</td>
                  <td className={`${ui.td} text-right font-medium tabular-nums text-stone-900`}>{money(r.outstanding)}</td>
                </tr>
              ))}
              {summary.by_category.length === 0 && <EmptyRow colSpan={5}>No active liabilities.</EmptyRow>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
