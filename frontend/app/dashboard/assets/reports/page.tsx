'use client';

import { useEffect, useState } from 'react';
import PageSkeleton from '@/app/components/PageSkeleton';
import { api, EVENT_LABELS, errorMessage, formatDate, money, ui, useAuthGuard, type AssetEvent } from '../_lib/assets';
import { describeEvent } from '../_components/EventsTable';
import { EmptyRow, Notice, PageHeader } from '../_components/ui';

type GroupRow = { name: string; count: number; cost: number; accumulated_depreciation: number; book_value: number };
type Summary = {
  period: { from: string; to: string };
  totals: {
    asset_count: number;
    closed_count: number;
    cost: number;
    accumulated_depreciation: number;
    book_value: number;
    in_maintenance: number;
    not_verified_90_days: number;
  };
  period_activity: {
    depreciation: number;
    revaluation_net: number;
    maintenance_cost: number;
    disposal_proceeds: number;
    disposal_gain_loss: number;
    transfers: number;
  };
  by_category: GroupRow[];
  by_branch: GroupRow[];
};

const downloadCsv = (fileName: string, header: string[], rows: (string | number)[][]) => {
  const csv = [header, ...rows].map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
};

export default function AssetReportsPage() {
  const ready = useAuthGuard();
  const [from, setFrom] = useState(`${new Date().getFullYear()}-01-01`);
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10));
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);

  const load = async () => {
    try {
      const res = await api.get('/api/assets/summary', { from, to });
      setSummary(res.data);
    } catch (err) {
      setError(errorMessage(err, 'Could not load the report.'));
    }
  };

  useEffect(() => {
    if (ready) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, from, to]);

  const exportHistory = async () => {
    setExporting(true);
    try {
      const res = await api.get('/api/assets/events', { from, to });
      const events: AssetEvent[] = res.data || [];
      downloadCsv(
        `asset-history-${from}-to-${to}.csv`,
        ['Date', 'Asset code', 'Asset', 'Event', 'Details', 'Amount', 'Book value before', 'Book value after', 'Notes', 'By'],
        events.map((e) => [
          e.event_date,
          e.asset?.asset_code || '',
          e.asset?.name || '',
          EVENT_LABELS[e.event_type],
          describeEvent(e),
          e.amount ?? '',
          e.book_value_before ?? '',
          e.book_value_after ?? '',
          e.notes || '',
          e.creator?.name || '',
        ])
      );
    } catch (err) {
      setError(errorMessage(err, 'Export failed.'));
    } finally {
      setExporting(false);
    }
  };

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

  const { totals, period_activity: activity } = summary;

  const groupTable = (title: string, rows: GroupRow[], firstCol: string) => (
    <section className={ui.card}>
      <div className="flex items-center justify-between border-b border-stone-200 px-4 py-3">
        <h3 className="text-sm font-semibold text-stone-900">{title}</h3>
        <button
          type="button"
          onClick={() =>
            downloadCsv(
              `${title.toLowerCase().replace(/\s+/g, '-')}.csv`,
              [firstCol, 'Assets', 'Cost', 'Accumulated depreciation', 'Book value'],
              rows.map((r) => [r.name, r.count, r.cost, r.accumulated_depreciation, r.book_value])
            )
          }
          disabled={!rows.length}
          className="text-xs text-stone-600 hover:underline disabled:opacity-40"
        >
          Export
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-stone-200">
          <thead className="bg-stone-50">
            <tr>
              <th className={ui.th}>{firstCol}</th>
              <th className={`${ui.th} text-right`}>Assets</th>
              <th className={`${ui.th} text-right`}>Cost</th>
              <th className={`${ui.th} text-right`}>Acc. depreciation</th>
              <th className={`${ui.th} text-right`}>Book value</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {rows.map((r) => (
              <tr key={r.name}>
                <td className={`${ui.td} font-medium text-stone-900`}>{r.name}</td>
                <td className={`${ui.td} text-right tabular-nums`}>{r.count}</td>
                <td className={`${ui.td} text-right tabular-nums`}>{money(r.cost)}</td>
                <td className={`${ui.td} text-right tabular-nums`}>{money(r.accumulated_depreciation)}</td>
                <td className={`${ui.td} text-right font-medium tabular-nums text-stone-900`}>{money(r.book_value)}</td>
              </tr>
            ))}
            {rows.length === 0 && <EmptyRow colSpan={5}>No assets yet.</EmptyRow>}
          </tbody>
          {rows.length > 0 && (
            <tfoot className="border-t border-stone-200 bg-stone-50">
              <tr>
                <td className={`${ui.td} font-semibold text-stone-900`}>Total</td>
                <td className={`${ui.td} text-right font-semibold tabular-nums`}>{totals.asset_count}</td>
                <td className={`${ui.td} text-right font-semibold tabular-nums`}>{money(totals.cost)}</td>
                <td className={`${ui.td} text-right font-semibold tabular-nums`}>{money(totals.accumulated_depreciation)}</td>
                <td className={`${ui.td} text-right font-semibold tabular-nums text-stone-900`}>{money(totals.book_value)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </section>
  );

  const line = (label: string, value: string, tone = '') => (
    <div className="flex items-center justify-between py-2 text-sm">
      <dt className="text-stone-600">{label}</dt>
      <dd className={`font-medium tabular-nums text-stone-900 ${tone}`}>{value}</dd>
    </div>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Asset reports"
        description="What the business owns today, and what happened to its assets during the period."
        actions={
          <button type="button" onClick={exportHistory} disabled={exporting} className={ui.secondaryButton}>
            {exporting ? 'Exporting…' : 'Export full history (CSV)'}
          </button>
        }
      />

      <Notice message={error} onClose={() => setError('')} />

      <div className="grid gap-6 lg:grid-cols-3">
        <section className={`${ui.card} p-5`}>
          <h3 className="text-sm font-semibold text-stone-900">Position today</h3>
          <dl className="mt-2 divide-y divide-stone-100">
            {line('Assets in use', String(totals.asset_count))}
            {line('Total cost', money(totals.cost))}
            {line('Accumulated depreciation', money(totals.accumulated_depreciation))}
            {line('Net book value', money(totals.book_value))}
            {line('In maintenance', String(totals.in_maintenance))}
            {line(`Not verified in 90 days`, String(totals.not_verified_90_days), totals.not_verified_90_days ? 'text-amber-700' : '')}
            {line('Disposed / sold / lost (all time)', String(totals.closed_count))}
          </dl>
        </section>

        <section className={`${ui.card} p-5 lg:col-span-2`}>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h3 className="text-sm font-semibold text-stone-900">Activity in period</h3>
            <div className="flex gap-2">
              <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={`${ui.input} w-40 py-1.5`} aria-label="From" />
              <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={`${ui.input} w-40 py-1.5`} aria-label="To" />
            </div>
          </div>
          <p className="mt-1 text-xs text-stone-500">
            {formatDate(summary.period.from)} – {formatDate(summary.period.to)}
          </p>
          <dl className="mt-2 grid gap-x-8 sm:grid-cols-2">
            <div className="divide-y divide-stone-100">
              {line('Depreciation charged', money(activity.depreciation))}
              {line(
                activity.revaluation_net >= 0 ? 'Revaluation surplus' : 'Revaluation deficit',
                money(Math.abs(activity.revaluation_net))
              )}
              {line('Maintenance cost', money(activity.maintenance_cost))}
            </div>
            <div className="divide-y divide-stone-100">
              {line('Disposal proceeds', money(activity.disposal_proceeds))}
              {line(
                activity.disposal_gain_loss >= 0 ? 'Gain on disposal' : 'Loss on disposal',
                money(Math.abs(activity.disposal_gain_loss)),
                activity.disposal_gain_loss >= 0 ? 'text-emerald-700' : 'text-rose-700'
              )}
              {line('Transfers', String(activity.transfers))}
            </div>
          </dl>
        </section>
      </div>

      {groupTable('By category', summary.by_category, 'Category')}
      {groupTable('By branch', summary.by_branch, 'Branch')}
    </div>
  );
}
