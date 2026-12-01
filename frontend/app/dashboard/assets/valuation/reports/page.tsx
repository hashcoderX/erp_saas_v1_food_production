'use client';

import { useEffect, useState } from 'react';
import PageSkeleton from '@/app/components/PageSkeleton';
import { api, errorMessage, formatDate, today, ui, useAuthGuard } from '../../_lib/assets';
import type { Permissions, Scope, Snapshot } from '../../_lib/valuation';
import { REPORT_TYPES, buildComparisonReport, buildReport, exportExcel, exportPdf, printReport, type Report, type ReportType } from '../../_lib/valuationReports';
import { Notice, PageHeader } from '../../_components/ui';

const TOTAL_LABELS: Record<string, string> = {
  current_assets: 'Current assets',
  non_current_assets: 'Non-current assets',
  total_assets: 'Total assets',
  current_liabilities: 'Current liabilities',
  non_current_liabilities: 'Non-current liabilities',
  total_liabilities: 'Total liabilities',
  net_asset_value: 'Net asset value (book)',
  adjustments_total: 'Market adjustments',
  adjusted_net_asset_value: 'Adjusted net asset value',
};

export default function ValuationReportsPage() {
  const ready = useAuthGuard();
  const [type, setType] = useState<ReportType>('company_valuation');
  const [asOf, setAsOf] = useState(today());
  const [companyId, setCompanyId] = useState('');
  const [scope, setScope] = useState<Scope | null>(null);
  const [permissions, setPermissions] = useState<Permissions | null>(null);
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const [snapA, setSnapA] = useState('');
  const [snapB, setSnapB] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!ready) return;
    Promise.all([api.get('/api/valuation', { as_of: today() }), api.get('/api/valuation/snapshots')])
      .then(([v, s]) => {
        setScope(v.scope);
        setPermissions(v.permissions);
        setSnapshots(s.data || []);
        if (v.scope?.branch_locked && v.scope.branch_id) setCompanyId(String(v.scope.branch_id));
      })
      .catch((err) => setError(errorMessage(err, 'Could not load report options.')))
      .finally(() => setLoading(false));
  }, [ready]);

  const build = async (format: 'pdf' | 'excel' | 'print'): Promise<Report> => {
    if (type === 'comparison') {
      const res = await api.get('/api/valuation/snapshots/compare', { a: snapA, b: snapB });
      return buildComparisonReport(res.data.a, res.data.b, res.data.totals, TOTAL_LABELS);
    }
    const res = await api.get('/api/valuation/report', { type, as_of: asOf, company_id: companyId || undefined, format });
    return buildReport(res.data);
  };

  const run = async (format: 'pdf' | 'excel' | 'print') => {
    setBusy(format);
    setError('');
    try {
      const report = await build(format);
      const name = `${type.replace(/_/g, '-')}-${type === 'comparison' ? `${snapA}-${snapB}` : asOf}`;
      if (format === 'pdf') await exportPdf(report, name);
      else if (format === 'excel') exportExcel(report, name);
      else printReport(report);
    } catch (err) {
      setError(errorMessage(err, 'Could not create the report.'));
    } finally {
      setBusy(null);
    }
  };

  if (!ready || loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <PageSkeleton />
      </div>
    );
  }

  if (permissions && !permissions.export) {
    return (
      <div className="space-y-4">
        <PageHeader title="Reports & exports" />
        <Notice message="You don't have permission to export valuation reports. Ask an administrator for the “Export valuation reports” permission." />
      </div>
    );
  }

  const comparisonReady = type !== 'comparison' || (snapA && snapB && snapA !== snapB);

  return (
    <div className="space-y-6">
      <PageHeader title="Reports & exports" description="Every report is calculated on the server for the date and scope you choose. Exports are recorded in the valuation audit log." />
      <Notice message={error} onClose={() => setError('')} />

      <div className="grid gap-6 lg:grid-cols-3">
        <section className={`${ui.card} lg:col-span-2`}>
          <ul className="divide-y divide-stone-100">
            {REPORT_TYPES.map((r) => (
              <li key={r.key}>
                <label className={`flex cursor-pointer items-start gap-3 px-4 py-3 ${type === r.key ? 'bg-stone-50' : 'hover:bg-stone-50'}`}>
                  <input type="radio" name="report" checked={type === r.key} onChange={() => setType(r.key)} className="mt-1 border-stone-300" />
                  <span>
                    <span className="block text-sm font-medium text-stone-900">{r.label}</span>
                    <span className="block text-sm text-stone-500">{r.description}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </section>

        <section className={`${ui.card} space-y-4 p-4`}>
          {type === 'comparison' ? (
            <>
              <label className="block">
                <span className={ui.label}>Earlier snapshot</span>
                <select value={snapA} onChange={(e) => setSnapA(e.target.value)} className={ui.input}>
                  <option value="">Choose…</option>
                  {snapshots.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.reference} · {formatDate(s.valuation_date)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className={ui.label}>Later snapshot</span>
                <select value={snapB} onChange={(e) => setSnapB(e.target.value)} className={ui.input}>
                  <option value="">Choose…</option>
                  {snapshots.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.reference} · {formatDate(s.valuation_date)}
                    </option>
                  ))}
                </select>
              </label>
              {snapshots.length < 2 && <p className="text-xs text-stone-500">Save at least two snapshots to compare them.</p>}
            </>
          ) : (
            <>
              <label className="block">
                <span className={ui.label}>As of</span>
                <input type="date" value={asOf} max={today()} onChange={(e) => setAsOf(e.target.value || today())} className={ui.input} />
              </label>
              <label className="block">
                <span className={ui.label}>Company / branch</span>
                <select value={companyId} onChange={(e) => setCompanyId(e.target.value)} disabled={scope?.branch_locked} className={ui.input}>
                  {!scope?.branch_locked && <option value="">All branches (consolidated)</option>}
                  {scope?.companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}

          <div className="grid gap-2 border-t border-stone-100 pt-4">
            <button type="button" onClick={() => run('pdf')} disabled={!!busy || !comparisonReady} className={ui.primaryButton}>
              {busy === 'pdf' ? 'Preparing…' : 'Download PDF'}
            </button>
            <button type="button" onClick={() => run('excel')} disabled={!!busy || !comparisonReady} className={ui.secondaryButton}>
              {busy === 'excel' ? 'Preparing…' : 'Download Excel'}
            </button>
            <button type="button" onClick={() => run('print')} disabled={!!busy || !comparisonReady} className={ui.secondaryButton}>
              {busy === 'print' ? 'Preparing…' : 'Print'}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
