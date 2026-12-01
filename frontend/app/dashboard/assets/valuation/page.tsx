'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import PageSkeleton from '@/app/components/PageSkeleton';
import { api, errorMessage, formatDate, today, ui, useAuthGuard } from '../_lib/assets';
import {
  ASSET_SLICES,
  GROUP_LABELS,
  LIABILITY_SLICES,
  SERIES,
  STATUS_INFO,
  financialYears,
  lkr,
  ratioText,
  sliceTotals,
  type Group,
  type Permissions,
  type Ratios,
  type Scope,
  type Totals,
  type Valuation,
} from '../_lib/valuation';
import { ChartCard, DataTable, Donut, MonthlyBars, PairedBars, TrendLine } from '../_components/charts';
import { Modal, Notice } from '../_components/ui';

type ChartData = {
  months: { month: string; assets_added: number; assets_disposed: number; liabilities_added: number; liabilities_repaid: number; depreciation: number }[];
  asset_categories: { category: string; count: number; cost: number; book_value: number; depreciation: number; impairment: number }[];
  nav_history: { id: number; reference: string; valuation_date: string; net_asset_value: string; adjusted_net_asset_value: string; is_complete: boolean }[];
};

const fyList = financialYears(6);

export default function CompanyValuationPage() {
  const ready = useAuthGuard();
  const [fy, setFy] = useState(fyList[0].key);
  const [asOf, setAsOf] = useState(today());
  const [companyId, setCompanyId] = useState('');
  const [method, setMethod] = useState<'book_value' | 'adjusted_nav'>('book_value');

  const [valuation, setValuation] = useState<Valuation | null>(null);
  const [charts, setCharts] = useState<ChartData | null>(null);
  const [permissions, setPermissions] = useState<Permissions | null>(null);
  const [scope, setScope] = useState<Scope | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [forbidden, setForbidden] = useState(false);
  const [success, setSuccess] = useState('');
  const [saving, setSaving] = useState(false);
  const [snapshotOpen, setSnapshotOpen] = useState(false);
  const [snapshotNotes, setSnapshotNotes] = useState('');

  const fyRange = fyList.find((f) => f.key === fy) || fyList[0];

  useEffect(() => {
    if (!ready) return;
    let active = true;
    setLoading(true);
    setError('');
    Promise.all([
      api.get('/api/valuation', { as_of: asOf, company_id: companyId || undefined }),
      api.get('/api/valuation/charts', { from: fyRange.from, to: fyRange.to, company_id: companyId || undefined }),
    ])
      .then(([v, c]) => {
        if (!active) return;
        setValuation(v.data);
        setPermissions(v.permissions);
        setScope(v.scope);
        setCharts(c.data);
        if (v.scope?.branch_locked && v.scope.branch_id) setCompanyId(String(v.scope.branch_id));
      })
      .catch((err) => {
        if (!active) return;
        if (err?.response?.status === 403) setForbidden(true);
        else setError(errorMessage(err, 'Could not calculate the valuation.'));
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [ready, asOf, companyId, fyRange.from, fyRange.to]);

  const chooseFy = (key: string) => {
    setFy(key);
    const range = fyList.find((f) => f.key === key);
    if (range) setAsOf(range.to < today() ? range.to : today());
  };

  const saveSnapshot = async () => {
    setSaving(true);
    try {
      const res = await api.post('/api/valuation/snapshots', { as_of: asOf, company_id: companyId || null, method, notes: snapshotNotes || null });
      setSnapshotOpen(false);
      setSnapshotNotes('');
      setSuccess(`Snapshot ${res.data.reference} saved.`);
    } catch (err) {
      setError(errorMessage(err, 'Could not save the snapshot.'));
      setSnapshotOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const shown: Totals | null = valuation ? (method === 'adjusted_nav' ? valuation.adjusted : valuation.totals) : null;
  const ratios: Ratios | null = valuation ? (method === 'adjusted_nav' ? valuation.adjusted.ratios : valuation.ratios) : null;

  const assetSlices = useMemo(() => (valuation ? sliceTotals(valuation.lines, ASSET_SLICES) : []), [valuation]);
  const liabilitySlices = useMemo(() => (valuation ? sliceTotals(valuation.lines, LIABILITY_SLICES) : []), [valuation]);

  if (!ready) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <PageSkeleton />
      </div>
    );
  }

  if (forbidden) {
    return (
      <div className="mx-auto max-w-lg rounded-lg border border-stone-200 bg-white p-6 text-center">
        <h2 className="text-base font-semibold text-stone-900">You don&apos;t have access to the company valuation</h2>
        <p className="mt-2 text-sm text-stone-500">Ask an administrator to give your role the &ldquo;View company valuation&rdquo; permission.</p>
      </div>
    );
  }

  const unavailable = valuation?.lines.filter((l) => l.status === 'unavailable') || [];
  const partial = valuation?.lines.filter((l) => l.status === 'partial') || [];
  const navTone = (n: number) => (n < 0 ? 'text-rose-700' : n > 0 ? 'text-emerald-700' : 'text-stone-900');

  const card = (label: string, value: number | undefined, opts: { tone?: string; hint?: string } = {}) => (
    <div className="rounded-lg border border-stone-200 bg-white px-4 py-3">
      <p className="text-xs text-stone-500">{label}</p>
      <p className={`mt-1 text-lg font-semibold tabular-nums ${opts.tone || 'text-stone-900'}`}>{loading || value === undefined ? '…' : lkr(value)}</p>
      {opts.hint && <p className="text-xs text-stone-400">{opts.hint}</p>}
    </div>
  );

  const ratioCard = (label: string, value: string, explain: string, bad?: boolean) => (
    <div className="flex items-start justify-between gap-3 py-2.5">
      <div>
        <p className="text-sm text-stone-700">{label}</p>
        <p className="text-xs text-stone-400">{explain}</p>
      </div>
      <p className={`shrink-0 text-sm font-semibold tabular-nums ${bad ? 'text-rose-700' : 'text-stone-900'}`}>{value}</p>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Filters */}
      <div className="flex flex-col gap-3 border-b border-stone-200 pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex flex-wrap items-end gap-2">
          <label>
            <span className="mb-1 block text-xs text-stone-500">Company / branch</span>
            <select value={companyId} onChange={(e) => setCompanyId(e.target.value)} disabled={scope?.branch_locked} className={`${ui.input} w-52 py-1.5`}>
              {!scope?.branch_locked && <option value="">All branches (consolidated)</option>}
              {scope?.companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="mb-1 block text-xs text-stone-500">Financial year</span>
            <select value={fy} onChange={(e) => chooseFy(e.target.value)} className={`${ui.input} w-36 py-1.5`}>
              {fyList.map((f) => (
                <option key={f.key} value={f.key}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="mb-1 block text-xs text-stone-500">Valuation as of</span>
            <input type="date" value={asOf} max={today()} onChange={(e) => setAsOf(e.target.value || today())} className={`${ui.input} w-40 py-1.5`} />
          </label>
          <label>
            <span className="mb-1 block text-xs text-stone-500">Method</span>
            <select value={method} onChange={(e) => setMethod(e.target.value as typeof method)} className={`${ui.input} w-48 py-1.5`}>
              <option value="book_value">Book value</option>
              <option value="adjusted_nav">Adjusted net asset value</option>
            </select>
          </label>
        </div>
        {permissions?.snapshot && (
          <button type="button" onClick={() => setSnapshotOpen(true)} disabled={loading || !valuation} className={ui.primaryButton}>
            Save snapshot
          </button>
        )}
      </div>

      <Notice message={error} onClose={() => setError('')} />
      <Notice message={success} tone="success" onClose={() => setSuccess('')} />

      {valuation && !valuation.is_complete && !valuation.details_hidden && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p className="font-medium">This valuation is incomplete, so totals are understated where data is missing.</p>
          <p className="mt-0.5">
            {unavailable.length > 0 && <>Not available: {unavailable.map((l) => l.label).join(', ')}. </>}
            {partial.length > 0 && <>Partly estimated: {partial.map((l) => l.label).join(', ')}. </>}
            See the breakdown below for why.
          </p>
        </div>
      )}

      {loading && !valuation ? (
        <div className="flex min-h-[40vh] items-center justify-center">
          <PageSkeleton />
        </div>
      ) : (
        valuation &&
        shown &&
        ratios && (
          <>
            {/* NAV headline: book and adjusted shown separately */}
            <section className="grid gap-4 lg:grid-cols-3">
              <div className={`rounded-lg border bg-white p-5 ${method === 'book_value' ? 'border-stone-900' : 'border-stone-200'}`}>
                <p className="text-xs text-stone-500">Net asset value · book value method</p>
                <p className={`mt-1 text-2xl font-semibold tabular-nums ${navTone(valuation.totals.net_asset_value)}`}>{lkr(valuation.totals.net_asset_value)}</p>
                <p className="mt-1 text-xs text-stone-500">Total assets − total liabilities, from the books.</p>
              </div>
              <div className={`rounded-lg border bg-white p-5 ${method === 'adjusted_nav' ? 'border-stone-900' : 'border-stone-200'}`}>
                <p className="text-xs text-stone-500">Adjusted net asset value</p>
                <p className={`mt-1 text-2xl font-semibold tabular-nums ${navTone(valuation.adjusted.net_asset_value)}`}>{lkr(valuation.adjusted.net_asset_value)}</p>
                <p className="mt-1 text-xs text-stone-500">
                  {valuation.adjusted.adjustments_total === 0
                    ? 'No approved market-value adjustments apply on this date.'
                    : `${valuation.adjusted.adjustments_total > 0 ? '+' : ''}${lkr(valuation.adjusted.adjustments_total)} from ${valuation.adjustments?.length ?? 'approved'} approved adjustment(s).`}
                </p>
              </div>
              <div className="rounded-lg border border-stone-200 bg-stone-50 p-5 text-xs leading-relaxed text-stone-600">
                <p className="font-medium text-stone-800">How to read this</p>
                Net asset value is what the books say the business owns minus what it owes, as of {formatDate(valuation.as_of)}. It is not the price the
                business would sell for. Market-value adjustments never change the official accounting balances.
              </div>
            </section>

            {/* Summary cards */}
            <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {card('Total assets', shown.total_assets)}
              {card('Total liabilities', shown.total_liabilities)}
              {card('Net asset value', shown.net_asset_value, { tone: navTone(shown.net_asset_value), hint: shown.net_asset_value < 0 ? 'Negative: liabilities exceed assets' : undefined })}
              {card('Accumulated depreciation', valuation.totals.accumulated_depreciation, {
                hint: valuation.totals.accumulated_impairment ? `Plus ${lkr(valuation.totals.accumulated_impairment)} impairment` : 'On assets still held',
              })}
              {card('Current assets', shown.current_assets)}
              {card('Non-current assets', shown.non_current_assets)}
              {card('Current liabilities', shown.current_liabilities)}
              {card('Non-current liabilities', shown.non_current_liabilities)}
            </section>

            {/* Ratios + assets vs liabilities */}
            <div className="grid gap-4 lg:grid-cols-3">
              <section className="rounded-lg border border-stone-200 bg-white px-4 py-3">
                <h3 className="text-sm font-semibold text-stone-900">Financial health</h3>
                <div className="mt-1 divide-y divide-stone-100">
                  {ratioCard('Current ratio', ratioText(ratios.current_ratio, '×'), 'Current assets ÷ current liabilities', ratios.current_ratio !== null && ratios.current_ratio < 1)}
                  {ratioCard('Working capital', lkr(ratios.working_capital), 'Current assets − current liabilities', ratios.working_capital < 0)}
                  {ratioCard('Debt to assets', ratioText(ratios.debt_to_assets, '%'), 'Total liabilities ÷ total assets', ratios.debt_to_assets !== null && ratios.debt_to_assets > 100)}
                  {ratioCard(
                    'Debt to equity',
                    ratios.negative_equity ? 'N/A' : ratioText(ratios.debt_to_equity, '×'),
                    ratios.negative_equity ? 'Not meaningful: equity is negative' : 'Total liabilities ÷ equity',
                    ratios.negative_equity
                  )}
                  {ratioCard('Equity ratio', ratioText(ratios.equity_ratio, '%'), 'Equity ÷ total assets', ratios.equity_ratio !== null && ratios.equity_ratio < 0)}
                </div>
                <p className="mt-2 text-[11px] text-stone-400">N/A means the ratio can&apos;t be calculated (for example, nothing to divide by).</p>
              </section>

              <ChartCard
                className="lg:col-span-2"
                title="Assets vs liabilities"
                subtitle={`As of ${formatDate(valuation.as_of)}`}
                empty={shown.total_assets === 0 && shown.total_liabilities === 0 ? 'No balances recorded yet.' : null}
                table={
                  <DataTable
                    headers={['', 'Assets', 'Liabilities']}
                    rows={[
                      ['Current', lkr(shown.current_assets), lkr(shown.current_liabilities)],
                      ['Non-current', lkr(shown.non_current_assets), lkr(shown.non_current_liabilities)],
                      ['Total', lkr(shown.total_assets), lkr(shown.total_liabilities)],
                    ]}
                  />
                }
              >
                <PairedBars
                  series={[
                    { key: 'a', label: 'Assets', color: SERIES[0] },
                    { key: 'l', label: 'Liabilities', color: SERIES[1] },
                  ]}
                  rows={[
                    { label: 'Current', values: [shown.current_assets, shown.current_liabilities] },
                    { label: 'Non-current', values: [shown.non_current_assets, shown.non_current_liabilities] },
                    { label: 'Total', values: [shown.total_assets, shown.total_liabilities] },
                  ]}
                />
              </ChartCard>
            </div>

            {/* Breakdown donuts */}
            {!valuation.details_hidden && (
              <div className="grid gap-4 lg:grid-cols-2">
                <ChartCard
                  title="Asset breakdown"
                  subtitle="Book value by category"
                  empty={valuation.totals.total_assets <= 0 ? 'No assets recorded yet.' : null}
                  table={<DataTable headers={['Category', 'Book value']} rows={assetSlices.map((s) => [s.label, lkr(s.value)])} />}
                >
                  <Donut data={assetSlices} centerLabel="Assets" />
                </ChartCard>
                <ChartCard
                  title="Liability breakdown"
                  subtitle="Outstanding by category"
                  empty={valuation.totals.total_liabilities <= 0 ? 'No liabilities recorded yet.' : null}
                  table={<DataTable headers={['Category', 'Outstanding']} rows={liabilitySlices.map((s) => [s.label, lkr(s.value)])} />}
                >
                  <Donut data={liabilitySlices} centerLabel="Liabilities" />
                </ChartCard>
              </div>
            )}

            {/* History & movements */}
            {charts && (
              <div className="grid gap-4 lg:grid-cols-2">
                <ChartCard
                  title="Net asset value over time"
                  subtitle="From saved valuation snapshots"
                  empty={charts.nav_history.length === 0 ? 'Save a snapshot to start tracking net asset value over time.' : null}
                  table={
                    <DataTable
                      headers={['Date', 'Book NAV', 'Adjusted NAV']}
                      rows={charts.nav_history.map((h) => [formatDate(h.valuation_date), lkr(h.net_asset_value), lkr(h.adjusted_net_asset_value)])}
                    />
                  }
                >
                  <TrendLine
                    series={[
                      { key: 'book', label: 'Book NAV', color: SERIES[0] },
                      { key: 'adj', label: 'Adjusted NAV', color: SERIES[1] },
                    ]}
                    points={charts.nav_history.map((h) => ({
                      label: new Date(`${h.valuation_date}T00:00:00`).toLocaleDateString(undefined, { month: 'short', year: '2-digit' }),
                      values: [Number(h.net_asset_value), Number(h.adjusted_net_asset_value)],
                    }))}
                  />
                </ChartCard>

                <ChartCard
                  title="Monthly asset and liability growth"
                  subtitle={`${fyRange.label} · assets bought vs new borrowing and payables registered`}
                  empty={charts.months.every((m) => !m.assets_added && !m.liabilities_added) ? `No assets bought or liabilities taken on in ${fyRange.label}.` : null}
                  table={
                    <DataTable
                      headers={['Month', 'Assets added', 'Assets disposed', 'Liabilities added', 'Principal repaid']}
                      rows={charts.months.map((m) => [m.month, lkr(m.assets_added), lkr(m.assets_disposed), lkr(m.liabilities_added), lkr(m.liabilities_repaid)])}
                    />
                  }
                >
                  <MonthlyBars
                    series={[
                      { key: 'a', label: 'Assets added', color: SERIES[0] },
                      { key: 'l', label: 'Liabilities added', color: SERIES[1] },
                    ]}
                    months={charts.months.map((m) => ({ month: m.month, values: [m.assets_added, m.liabilities_added] }))}
                  />
                </ChartCard>

                <ChartCard
                  title="Purchase value vs current book value"
                  subtitle="Fixed assets still held, by category"
                  empty={charts.asset_categories.length === 0 ? 'No fixed assets registered yet.' : null}
                  table={
                    <DataTable
                      headers={['Category', 'Purchase value', 'Book value', 'Depreciation']}
                      rows={charts.asset_categories.map((c) => [c.category, lkr(c.cost), lkr(c.book_value), lkr(c.depreciation)])}
                    />
                  }
                >
                  <PairedBars
                    series={[
                      { key: 'cost', label: 'Purchase value', color: SERIES[0] },
                      { key: 'book', label: 'Book value', color: SERIES[1] },
                    ]}
                    rows={charts.asset_categories.map((c) => ({ label: c.category, values: [c.cost, c.book_value] }))}
                  />
                </ChartCard>

                <ChartCard
                  title="Depreciation summary"
                  subtitle={`Depreciation posted each month, ${fyRange.label}`}
                  empty={charts.months.every((m) => !m.depreciation) ? `No depreciation posted in ${fyRange.label}.` : null}
                  table={<DataTable headers={['Month', 'Depreciation']} rows={charts.months.map((m) => [m.month, lkr(m.depreciation)])} />}
                >
                  <MonthlyBars series={[{ key: 'd', label: 'Depreciation', color: SERIES[0] }]} months={charts.months.map((m) => ({ month: m.month, values: [m.depreciation] }))} />
                  <p className="mt-2 text-xs text-stone-500">
                    Total in year: <span className="font-medium tabular-nums text-stone-800">{lkr(charts.months.reduce((s, m) => s + m.depreciation, 0))}</span>
                    {' · '}accumulated to date: <span className="font-medium tabular-nums text-stone-800">{lkr(valuation.totals.accumulated_depreciation)}</span>
                  </p>
                </ChartCard>
              </div>
            )}

            {/* Source breakdown */}
            {valuation.details_hidden ? (
              <p className="rounded-md border border-stone-200 bg-white px-4 py-3 text-sm text-stone-500">
                Line-by-line source balances are hidden. Ask an administrator for the &ldquo;View financial details&rdquo; permission to see them.
              </p>
            ) : (
              <section className="rounded-lg border border-stone-200 bg-white">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 px-4 py-3">
                  <h3 className="text-sm font-semibold text-stone-900">Where every figure comes from</h3>
                  <p className="text-xs text-stone-500">Book values as of {formatDate(valuation.as_of)}</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="min-w-full text-sm">
                    <tbody>
                      {(Object.keys(GROUP_LABELS) as Group[]).map((group) => {
                        const rows = valuation.lines.filter((l) => l.group === group);
                        const total = rows.reduce((s, l) => s + Number(l.amount || 0), 0);
                        return (
                          <GroupRows key={group} label={GROUP_LABELS[group]} total={total} rows={rows} />
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {!valuation.details_hidden && (
              <div className="grid gap-4 lg:grid-cols-2">
                <section className="rounded-lg border border-stone-200 bg-white px-4 py-3">
                  <h3 className="text-sm font-semibold text-stone-900">Duplicate checks</h3>
                  {valuation.exclusions && valuation.exclusions.length > 0 ? (
                    <ul className="mt-2 divide-y divide-stone-100 text-sm">
                      {valuation.exclusions.map((x) => (
                        <li key={x.label} className="flex justify-between gap-3 py-2">
                          <span>
                            <span className="text-stone-800">{x.label}</span>
                            <span className="block text-xs text-stone-500">Not counted again. {x.reason}</span>
                          </span>
                          <span className="shrink-0 tabular-nums text-stone-500 line-through">{lkr(x.amount)}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 text-sm text-stone-500">No liability-register entries duplicate GRNs, payroll or advance payments.</p>
                  )}
                  {valuation.reconciliation && valuation.reconciliation.length > 0 && (
                    <ul className="mt-3 divide-y divide-stone-100 border-t border-stone-100 text-sm">
                      {valuation.reconciliation.map((r) => (
                        <li key={r.label} className="py-2">
                          <span className="flex justify-between gap-3">
                            <span className="text-stone-800">{r.label}</span>
                            <span className={r.reconciled ? 'text-emerald-700' : 'font-medium text-amber-700'}>{r.reconciled ? '✓ Reconciled' : `Differs by ${lkr(r.difference)}`}</span>
                          </span>
                          <span className="block text-xs text-stone-500">
                            Used: {r.used.label} {lkr(r.used.amount)} · Check: {r.check.label} {lkr(r.check.amount)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
                <section className="rounded-lg border border-stone-200 bg-white px-4 py-3">
                  <h3 className="text-sm font-semibold text-stone-900">Data notes</h3>
                  <ul className="mt-2 space-y-2 text-sm">
                    {(valuation.warnings || []).map((w, i) => (
                      <li key={i} className={`flex gap-2 ${w.level === 'warning' ? 'text-amber-800' : 'text-stone-600'}`}>
                        <span aria-hidden="true">{w.level === 'warning' ? '⚠' : 'ℹ'}</span>
                        <span>{w.message}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-3 text-xs text-stone-400">
                    Need to record a market value? Use{' '}
                    <Link href="/dashboard/assets/valuation/adjustments" className="underline">
                      market adjustments
                    </Link>
                    .
                  </p>
                </section>
              </div>
            )}
          </>
        )
      )}

      {snapshotOpen && valuation && (
        <Modal
          title="Save valuation snapshot"
          subtitle="A snapshot freezes these figures. Later changes to assets or liabilities do not alter it."
          onClose={() => setSnapshotOpen(false)}
          busy={saving}
          footer={
            <>
              <button type="button" onClick={() => setSnapshotOpen(false)} disabled={saving} className={ui.secondaryButton}>
                Cancel
              </button>
              <button type="button" onClick={saveSnapshot} disabled={saving} className={ui.primaryButton}>
                {saving ? 'Saving…' : 'Save snapshot'}
              </button>
            </>
          }
        >
          <dl className="grid grid-cols-2 gap-3 rounded-md bg-stone-50 px-4 py-3 text-sm">
            <div>
              <dt className="text-xs text-stone-500">Valuation date</dt>
              <dd className="text-stone-900">{formatDate(asOf)}</dd>
            </div>
            <div>
              <dt className="text-xs text-stone-500">Scope</dt>
              <dd className="text-stone-900">{companyId ? scope?.companies.find((c) => String(c.id) === companyId)?.name : 'All branches (consolidated)'}</dd>
            </div>
            <div>
              <dt className="text-xs text-stone-500">Book NAV</dt>
              <dd className="tabular-nums text-stone-900">{lkr(valuation.totals.net_asset_value)}</dd>
            </div>
            <div>
              <dt className="text-xs text-stone-500">Adjusted NAV</dt>
              <dd className="tabular-nums text-stone-900">{lkr(valuation.adjusted.net_asset_value)}</dd>
            </div>
          </dl>
          {!valuation.is_complete && <p className="mt-3 text-sm text-amber-800">Some data is unavailable; the snapshot will be marked incomplete.</p>}
          <label className="mt-4 block">
            <span className={ui.label}>Notes</span>
            <textarea value={snapshotNotes} onChange={(e) => setSnapshotNotes(e.target.value)} rows={3} className={`${ui.input} resize-none`} placeholder="e.g. Year-end valuation for the bank" />
          </label>
        </Modal>
      )}
    </div>
  );
}

function GroupRows({ label, total, rows }: { label: string; total: number; rows: Valuation['lines'] }) {
  return (
    <>
      <tr className="bg-stone-50">
        <th colSpan={2} className="px-4 py-2 text-left text-xs font-semibold text-stone-700">
          {label}
        </th>
        <th className="px-4 py-2 text-right text-xs font-semibold tabular-nums text-stone-900">{lkr(total)}</th>
      </tr>
      {rows.map((l) => (
        <tr key={l.key} className="border-t border-stone-100 align-top">
          <td className="px-4 py-2">
            <span className="text-stone-800">{l.label}</span>
            <span className="block text-xs text-stone-400">{l.sources.join(' · ')}</span>
            {l.notes.map((n) => (
              <span key={n} className="block text-xs text-amber-800">
                {n}
              </span>
            ))}
          </td>
          <td className={`whitespace-nowrap px-4 py-2 text-xs ${STATUS_INFO[l.status].className}`}>{STATUS_INFO[l.status].label}</td>
          <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums text-stone-900">
            {l.amount === null ? <span className="text-stone-400">N/A</span> : lkr(l.amount)}
          </td>
        </tr>
      ))}
    </>
  );
}

