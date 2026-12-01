'use client';

import { useEffect, useState } from 'react';
import PageSkeleton from '@/app/components/PageSkeleton';
import { api, errorMessage, formatDate, ui, useAuthGuard } from '../../_lib/assets';
import { GROUP_LABELS, lkr, ratioText, type Group, type Ratios, type Snapshot } from '../../_lib/valuation';
import { EmptyRow, Modal, Notice, PageHeader } from '../../_components/ui';

type Comparison = {
  a: Snapshot;
  b: Snapshot;
  totals: { key: string; a: number; b: number; change: number }[];
  lines: { key: string; group: Group; label: string; a: number | null; b: number | null; change: number | null }[];
  ratios: { a: Ratios | null; b: Ratios | null };
};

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

const METHOD_LABELS = { book_value: 'Book value', adjusted_nav: 'Adjusted NAV' };

export default function SnapshotsPage() {
  const ready = useAuthGuard();
  const [rows, setRows] = useState<Snapshot[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [picked, setPicked] = useState<number[]>([]);
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [viewing, setViewing] = useState<Snapshot | null>(null);

  useEffect(() => {
    if (!ready) return;
    api
      .get('/api/valuation/snapshots')
      .then((res) => setRows(res.data || []))
      .catch((err) => setError(errorMessage(err, 'Could not load snapshots.')))
      .finally(() => setLoading(false));
  }, [ready]);

  const togglePick = (id: number) => setPicked((prev) => (prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id].slice(-2)));

  const compare = async () => {
    // Older snapshot first so "change" reads forward in time.
    const [first, second] = [...picked].sort((x, y) => {
      const a = rows.find((r) => r.id === x)!;
      const b = rows.find((r) => r.id === y)!;
      return a.valuation_date.localeCompare(b.valuation_date) || x - y;
    });
    try {
      const res = await api.get('/api/valuation/snapshots/compare', { a: first, b: second });
      setComparison(res.data);
    } catch (err) {
      setError(errorMessage(err, 'Could not compare snapshots.'));
    }
  };

  const view = async (id: number) => {
    try {
      const res = await api.get(`/api/valuation/snapshots/${id}`);
      setViewing(res.data);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  if (!ready || loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <PageSkeleton />
      </div>
    );
  }

  const change = (n: number | null) =>
    n === null ? <span className="text-stone-400">N/A</span> : <span className={n < 0 ? 'text-rose-700' : n > 0 ? 'text-emerald-700' : 'text-stone-500'}>{n > 0 ? '+' : ''}{lkr(n)}</span>;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Valuation snapshots"
        description="Saved valuations, frozen at the time they were taken. Pick two to compare."
        actions={
          <button type="button" onClick={compare} disabled={picked.length !== 2} className={ui.primaryButton}>
            Compare {picked.length === 2 ? '2 snapshots' : `(${picked.length}/2)`}
          </button>
        }
      />
      <Notice message={error} onClose={() => setError('')} />

      <section className={ui.card}>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-stone-200">
            <thead className="bg-stone-50">
              <tr>
                <th className="w-10 px-4 py-2.5" />
                <th className={ui.th}>Reference</th>
                <th className={ui.th}>Valuation date</th>
                <th className={ui.th}>Scope</th>
                <th className={`${ui.th} text-right`}>Total assets</th>
                <th className={`${ui.th} text-right`}>Total liabilities</th>
                <th className={`${ui.th} text-right`}>Book NAV</th>
                <th className={`${ui.th} text-right`}>Adjusted NAV</th>
                <th className={ui.th}>Saved by</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {rows.map((s) => (
                <tr key={s.id} className={picked.includes(s.id) ? 'bg-stone-50' : ''}>
                  <td className="px-4 py-3">
                    <input type="checkbox" checked={picked.includes(s.id)} onChange={() => togglePick(s.id)} aria-label={`Select ${s.reference}`} className="rounded border-stone-300" />
                  </td>
                  <td className={ui.td}>
                    <button type="button" onClick={() => view(s.id)} className="font-mono text-xs text-stone-900 hover:underline">
                      {s.reference}
                    </button>
                    <span className="block text-xs text-stone-500">
                      {METHOD_LABELS[s.method]}
                      {!s.is_complete && ' · incomplete data'}
                    </span>
                  </td>
                  <td className={`${ui.td} whitespace-nowrap`}>{formatDate(s.valuation_date)}</td>
                  <td className={ui.td}>{s.company?.name || 'Consolidated'}</td>
                  <td className={`${ui.td} whitespace-nowrap text-right tabular-nums`}>{lkr(s.total_assets)}</td>
                  <td className={`${ui.td} whitespace-nowrap text-right tabular-nums`}>{lkr(s.total_liabilities)}</td>
                  <td className={`${ui.td} whitespace-nowrap text-right font-medium tabular-nums ${Number(s.net_asset_value) < 0 ? 'text-rose-700' : 'text-stone-900'}`}>{lkr(s.net_asset_value)}</td>
                  <td className={`${ui.td} whitespace-nowrap text-right tabular-nums`}>{lkr(s.adjusted_net_asset_value)}</td>
                  <td className={`${ui.td} whitespace-nowrap text-stone-500`}>
                    {s.creator?.name || '—'}
                    <span className="block text-xs">{new Date(s.created_at).toLocaleDateString()}</span>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && <EmptyRow colSpan={9}>No snapshots yet. Save one from the valuation dashboard.</EmptyRow>}
            </tbody>
          </table>
        </div>
      </section>

      {comparison && (
        <Modal title="Snapshot comparison" subtitle={`${comparison.a.reference} → ${comparison.b.reference}`} onClose={() => setComparison(null)} wide>
          <table className="min-w-full text-sm">
            <thead>
              <tr className="border-b border-stone-200">
                <th className="py-2 text-left text-xs font-medium text-stone-500" />
                <th className="py-2 text-right text-xs font-medium text-stone-500">{formatDate(comparison.a.valuation_date)}</th>
                <th className="py-2 text-right text-xs font-medium text-stone-500">{formatDate(comparison.b.valuation_date)}</th>
                <th className="py-2 text-right text-xs font-medium text-stone-500">Change</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {comparison.totals.map((t) => (
                <tr key={t.key} className={t.key.includes('net_asset') || t.key.startsWith('total') ? 'font-medium' : ''}>
                  <td className="py-1.5 text-stone-800">{TOTAL_LABELS[t.key]}</td>
                  <td className="py-1.5 text-right tabular-nums">{lkr(t.a)}</td>
                  <td className="py-1.5 text-right tabular-nums">{lkr(t.b)}</td>
                  <td className="py-1.5 text-right tabular-nums">{change(t.change)}</td>
                </tr>
              ))}
              {comparison.ratios.a && comparison.ratios.b && (
                <>
                  <tr>
                    <td className="py-1.5 text-stone-800">Current ratio</td>
                    <td className="py-1.5 text-right tabular-nums">{ratioText(comparison.ratios.a.current_ratio, '×')}</td>
                    <td className="py-1.5 text-right tabular-nums">{ratioText(comparison.ratios.b.current_ratio, '×')}</td>
                    <td />
                  </tr>
                  <tr>
                    <td className="py-1.5 text-stone-800">Debt to assets</td>
                    <td className="py-1.5 text-right tabular-nums">{ratioText(comparison.ratios.a.debt_to_assets, '%')}</td>
                    <td className="py-1.5 text-right tabular-nums">{ratioText(comparison.ratios.b.debt_to_assets, '%')}</td>
                    <td />
                  </tr>
                </>
              )}
            </tbody>
          </table>

          {comparison.lines.length > 0 && (
            <>
              <h4 className="mt-6 text-sm font-semibold text-stone-900">By line</h4>
              <table className="mt-2 min-w-full text-sm">
                <tbody className="divide-y divide-stone-100">
                  {(Object.keys(GROUP_LABELS) as Group[]).map((g) => (
                    <GroupBlock key={g} label={GROUP_LABELS[g]} rows={comparison.lines.filter((l) => l.group === g && (l.a || l.b))} change={change} />
                  ))}
                </tbody>
              </table>
            </>
          )}
        </Modal>
      )}

      {viewing && (
        <Modal title={viewing.reference} subtitle={`${formatDate(viewing.valuation_date)} · ${viewing.company?.name || 'Consolidated'} · ${METHOD_LABELS[viewing.method]}`} onClose={() => setViewing(null)} wide>
          {viewing.notes && <p className="mb-4 rounded-md bg-stone-50 px-3 py-2 text-sm text-stone-700">{viewing.notes}</p>}
          <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            {[
              ['Total assets', viewing.total_assets],
              ['Total liabilities', viewing.total_liabilities],
              ['Book NAV', viewing.net_asset_value],
              ['Adjusted NAV', viewing.adjusted_net_asset_value],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-stone-500">{label}</dt>
                <dd className="font-medium tabular-nums text-stone-900">{lkr(value)}</dd>
              </div>
            ))}
          </dl>
          {viewing.breakdown?.lines && viewing.breakdown.lines.length > 0 && (
            <table className="mt-5 min-w-full text-sm">
              <tbody className="divide-y divide-stone-100">
                {viewing.breakdown.lines
                  .filter((l) => l.amount !== 0)
                  .map((l) => (
                    <tr key={l.key}>
                      <td className="py-1.5 text-stone-800">
                        {l.label}
                        <span className="ml-2 text-xs text-stone-400">{GROUP_LABELS[l.group]}</span>
                      </td>
                      <td className="py-1.5 text-right tabular-nums">{l.amount === null ? <span className="text-stone-400">N/A ({l.status.replace('_', ' ')})</span> : lkr(l.amount)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          )}
          <p className="mt-4 text-xs text-stone-400">
            Saved by {viewing.creator?.name || '—'} on {new Date(viewing.created_at).toLocaleString()}. Snapshots cannot be edited or deleted.
          </p>
        </Modal>
      )}
    </div>
  );
}

function GroupBlock({ label, rows, change }: { label: string; rows: Comparison['lines']; change: (n: number | null) => React.ReactNode }) {
  if (rows.length === 0) return null;
  return (
    <>
      <tr>
        <td colSpan={4} className="pt-3 text-xs font-semibold text-stone-500">
          {label}
        </td>
      </tr>
      {rows.map((l) => (
        <tr key={l.key}>
          <td className="py-1.5 text-stone-800">{l.label}</td>
          <td className="py-1.5 text-right tabular-nums">{l.a === null ? 'N/A' : lkr(l.a)}</td>
          <td className="py-1.5 text-right tabular-nums">{l.b === null ? 'N/A' : lkr(l.b)}</td>
          <td className="py-1.5 text-right tabular-nums">{change(l.change)}</td>
        </tr>
      ))}
    </>
  );
}
