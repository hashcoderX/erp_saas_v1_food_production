'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import PageSkeleton from '@/app/components/PageSkeleton';
import { api, formatDate, money, today, ui, useAuthGuard } from '../_lib/assets';
import { lkr, type Valuation } from '../_lib/valuation';
import { PageHeader } from '../_components/ui';

type AssetSummary = { totals: { asset_count: number; book_value: number; in_maintenance: number; not_verified_90_days: number } };
type LiabilitySummary = { totals: { count: number; outstanding: number; overdue_amount: number } };
type Alerts = { overdue_count: number; overdue_amount: number; upcoming: unknown[]; upcoming_amount: number };

export default function AssetsLiabilitiesOverviewPage() {
  const ready = useAuthGuard();
  const [assets, setAssets] = useState<AssetSummary | null>(null);
  const [liabilities, setLiabilities] = useState<LiabilitySummary | null>(null);
  const [alerts, setAlerts] = useState<Alerts | null>(null);
  const [valuation, setValuation] = useState<Valuation | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!ready) return;
    // Each part loads on its own, so a missing permission for one never blanks the page.
    Promise.allSettled([
      api.get('/api/assets/summary'),
      api.get('/api/liabilities/summary'),
      api.get('/api/liabilities/alerts', { days: 30 }),
      api.get('/api/valuation', { as_of: today() }),
    ]).then(([a, l, al, v]) => {
      if (a.status === 'fulfilled') setAssets(a.value.data);
      if (l.status === 'fulfilled') setLiabilities(l.value.data);
      if (al.status === 'fulfilled') setAlerts(al.value.data);
      if (v.status === 'fulfilled') setValuation(v.value.data);
      setLoading(false);
    });
  }, [ready]);

  if (!ready || loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <PageSkeleton />
      </div>
    );
  }

  const tile = (label: string, value: string, href: string, hint?: string, tone = 'text-stone-900') => (
    <Link href={href} className="rounded-lg border border-stone-200 bg-white px-4 py-3 transition hover:border-stone-300 hover:shadow-sm">
      <p className="text-xs text-stone-500">{label}</p>
      <p className={`mt-1 text-xl font-semibold tabular-nums ${tone}`}>{value}</p>
      {hint && <p className="text-xs text-stone-400">{hint}</p>}
    </Link>
  );

  const nav = valuation?.totals.net_asset_value ?? null;

  return (
    <div className="space-y-6">
      <PageHeader title="Overview" description={`Where the business stands on ${formatDate(today())}.`} />

      {valuation && nav !== null && (
        <Link href="/dashboard/assets/valuation" className="block rounded-lg border border-stone-200 bg-white p-5 transition hover:border-stone-300 hover:shadow-sm">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs text-stone-500">Net asset value (book)</p>
              <p className={`mt-1 text-3xl font-semibold tabular-nums ${nav < 0 ? 'text-rose-700' : nav > 0 ? 'text-emerald-700' : 'text-stone-900'}`}>{lkr(nav)}</p>
            </div>
            <dl className="flex gap-8 text-sm">
              <div>
                <dt className="text-xs text-stone-500">Total assets</dt>
                <dd className="tabular-nums text-stone-900">{lkr(valuation.totals.total_assets)}</dd>
              </div>
              <div>
                <dt className="text-xs text-stone-500">Total liabilities</dt>
                <dd className="tabular-nums text-stone-900">{lkr(valuation.totals.total_liabilities)}</dd>
              </div>
            </dl>
          </div>
          {!valuation.is_complete && <p className="mt-3 text-xs text-amber-800">Some balances are unavailable, so these totals are incomplete. Open the valuation for details →</p>}
        </Link>
      )}

      {alerts && alerts.overdue_count > 0 && (
        <Link href="/dashboard/assets/liabilities/overdue" className="flex items-center justify-between gap-3 rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 hover:bg-rose-100">
          <span>
            <strong>{money(alerts.overdue_amount)}</strong> in liability payments is overdue.
          </span>
          <span className="font-medium">Review →</span>
        </Link>
      )}

      <section>
        <h3 className="mb-2 text-sm font-semibold text-stone-900">Assets</h3>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {tile('Assets in use', String(assets?.totals.asset_count ?? '—'), '/dashboard/assets')}
          {tile('Fixed asset book value', assets ? money(assets.totals.book_value) : '—', '/dashboard/assets/categories')}
          {tile('In maintenance', String(assets?.totals.in_maintenance ?? '—'), '/dashboard/assets/maintenance')}
          {tile(
            'Not verified in 90 days',
            String(assets?.totals.not_verified_90_days ?? '—'),
            '/dashboard/assets/verification',
            undefined,
            assets?.totals.not_verified_90_days ? 'text-amber-700' : 'text-stone-900'
          )}
        </div>
      </section>

      <section>
        <h3 className="mb-2 text-sm font-semibold text-stone-900">Liabilities</h3>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {tile('Active liabilities', String(liabilities?.totals.count ?? '—'), '/dashboard/assets/liabilities')}
          {tile('Outstanding (register)', liabilities ? money(liabilities.totals.outstanding) : '—', '/dashboard/assets/liabilities/reports')}
          {tile('Due in next 30 days', alerts ? money(alerts.upcoming_amount) : '—', '/dashboard/assets/liabilities/overdue')}
          {tile('Overdue', alerts ? money(alerts.overdue_amount) : '—', '/dashboard/assets/liabilities/overdue', undefined, alerts?.overdue_amount ? 'text-rose-700' : 'text-stone-900')}
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-3">
        {[
          ['Company valuation', 'Book and adjusted net asset value, ratios and charts.', '/dashboard/assets/valuation'],
          ['Snapshots', 'Saved valuations and comparisons over time.', '/dashboard/assets/valuation/snapshots'],
          ['Reports & exports', 'Valuation, asset, liability and depreciation reports.', '/dashboard/assets/valuation/reports'],
        ].map(([title, text, href]) => (
          <Link key={href} href={href} className={`${ui.card} block px-4 py-3 hover:border-stone-300`}>
            <p className="text-sm font-medium text-stone-900">{title} →</p>
            <p className="text-sm text-stone-500">{text}</p>
          </Link>
        ))}
      </section>
    </div>
  );
}
