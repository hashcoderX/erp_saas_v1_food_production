'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import PageSkeleton from '@/app/components/PageSkeleton';
import { api, errorMessage, formatDate, money, ui, useAuthGuard, type Asset, type AssetEvent } from '../_lib/assets';
import { EmptyRow, Modal, Notice, PageHeader } from '../_components/ui';

type PreviewRow = {
  asset: Asset;
  months: number;
  amount: number;
  book_value_before: number;
  book_value_after: number;
  period_from: string | null;
  period_to: string | null;
};

const endOfLastMonth = () => {
  const d = new Date();
  d.setDate(0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export default function DepreciationPage() {
  const ready = useAuthGuard();
  const [asOf, setAsOf] = useState(endOfLastMonth());
  const [rows, setRows] = useState<PreviewRow[] | null>(null);
  const [excluded, setExcluded] = useState<number[]>([]);
  const [loading, setLoading] = useState(false);
  const [posting, setPosting] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [history, setHistory] = useState<AssetEvent[]>([]);

  const loadHistory = async () => {
    try {
      const res = await api.get('/api/assets/events', { event_type: 'depreciation' });
      setHistory(res.data || []);
    } catch {
      // History is informational; ignore failures.
    }
  };

  const preview = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/api/assets/depreciation/preview', { as_of: asOf });
      setRows(res.data || []);
      setExcluded([]);
    } catch (err) {
      setError(errorMessage(err, 'Could not calculate depreciation.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (ready) {
      void preview();
      void loadHistory();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  const due = useMemo(() => (rows || []).filter((r) => r.amount > 0), [rows]);
  const upToDate = useMemo(() => (rows || []).filter((r) => r.amount <= 0), [rows]);
  const included = due.filter((r) => !excluded.includes(r.asset.id));
  const total = included.reduce((s, r) => s + r.amount, 0);

  const runs = useMemo(() => {
    const map = new Map<string, { date: string; count: number; total: number }>();
    history.forEach((e) => {
      const key = e.created_at.slice(0, 16);
      const row = map.get(key) || { date: e.created_at, count: 0, total: 0 };
      row.count += 1;
      row.total += Number(e.amount || 0);
      map.set(key, row);
    });
    return Array.from(map.values()).slice(0, 12);
  }, [history]);

  const post = async () => {
    setPosting(true);
    setError('');
    try {
      const res = await api.post('/api/assets/depreciation/run', { as_of: asOf, asset_ids: included.map((r) => r.asset.id) });
      setConfirm(false);
      setSuccess(`${res.message} Total ${money(res.data?.total_amount)}.`);
      await Promise.all([preview(), loadHistory()]);
    } catch (err) {
      setConfirm(false);
      setError(errorMessage(err, 'Posting failed.'));
    } finally {
      setPosting(false);
    }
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
        title="Depreciation"
        description="Depreciation is calculated in whole months from where each asset was last depreciated. Check the figures, then post them."
      />

      <Notice message={error} onClose={() => setError('')} />
      <Notice message={success} tone="success" onClose={() => setSuccess('')} />

      <div className="flex flex-wrap items-end gap-3">
        <label>
          <span className={ui.label}>Depreciate up to</span>
          <input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} className={`${ui.input} w-48`} />
        </label>
        <button type="button" onClick={preview} disabled={loading} className={ui.secondaryButton}>
          {loading ? 'Calculating…' : 'Calculate'}
        </button>
      </div>

      <section className={ui.card}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 px-4 py-3">
          <div>
            <h3 className="text-sm font-semibold text-stone-900">Due for {formatDate(asOf)}</h3>
            <p className="text-xs text-stone-500">
              {due.length} asset{due.length === 1 ? '' : 's'} due{upToDate.length ? ` · ${upToDate.length} already up to date or fully depreciated` : ''}
            </p>
          </div>
          <div className="flex items-center gap-4">
            <p className="text-sm text-stone-600">
              Total <span className="font-semibold tabular-nums text-stone-900">{money(total)}</span>
            </p>
            <button type="button" onClick={() => setConfirm(true)} disabled={!included.length || posting} className={ui.primaryButton}>
              Post depreciation
            </button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-stone-200">
            <thead className="bg-stone-50">
              <tr>
                <th className="w-10 px-4 py-2.5" />
                <th className={ui.th}>Asset</th>
                <th className={ui.th}>Method</th>
                <th className={ui.th}>Period</th>
                <th className={`${ui.th} text-right`}>Book value now</th>
                <th className={`${ui.th} text-right`}>Depreciation</th>
                <th className={`${ui.th} text-right`}>Book value after</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {due.map((r) => {
                const on = !excluded.includes(r.asset.id);
                return (
                  <tr key={r.asset.id} className={on ? '' : 'opacity-50'}>
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() => setExcluded((prev) => (on ? [...prev, r.asset.id] : prev.filter((id) => id !== r.asset.id)))}
                        aria-label={`Include ${r.asset.asset_code}`}
                        className="rounded border-stone-300"
                      />
                    </td>
                    <td className={ui.td}>
                      <Link href={`/dashboard/assets/${r.asset.id}`} className="font-medium text-stone-900 hover:underline">
                        {r.asset.name}
                      </Link>
                      <span className="block text-xs text-stone-500">{r.asset.asset_code}</span>
                    </td>
                    <td className={`${ui.td} whitespace-nowrap`}>{r.asset.depreciation_method === 'straight_line' ? 'Straight line' : 'Declining'}</td>
                    <td className={`${ui.td} whitespace-nowrap`}>
                      {r.months} mo
                      <span className="block text-xs text-stone-500">
                        {formatDate(r.period_from)} – {formatDate(r.period_to)}
                      </span>
                    </td>
                    <td className={`${ui.td} text-right tabular-nums`}>{money(r.book_value_before)}</td>
                    <td className={`${ui.td} text-right font-medium tabular-nums text-stone-900`}>{money(r.amount)}</td>
                    <td className={`${ui.td} text-right tabular-nums`}>{money(r.book_value_after)}</td>
                  </tr>
                );
              })}
              {rows && due.length === 0 && <EmptyRow colSpan={7}>All assets are already depreciated up to this date.</EmptyRow>}
              {!rows && <EmptyRow colSpan={7}>{loading ? 'Calculating…' : 'Choose a date and press Calculate.'}</EmptyRow>}
            </tbody>
          </table>
        </div>
      </section>

      <section className={ui.card}>
        <div className="border-b border-stone-200 px-4 py-3">
          <h3 className="text-sm font-semibold text-stone-900">Recent postings</h3>
        </div>
        <table className="min-w-full divide-y divide-stone-200">
          <thead className="bg-stone-50">
            <tr>
              <th className={ui.th}>Posted</th>
              <th className={ui.th}>Assets</th>
              <th className={`${ui.th} text-right`}>Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {runs.map((run) => (
              <tr key={run.date}>
                <td className={ui.td}>{new Date(run.date).toLocaleString()}</td>
                <td className={ui.td}>{run.count}</td>
                <td className={`${ui.td} text-right tabular-nums`}>{money(run.total)}</td>
              </tr>
            ))}
            {runs.length === 0 && <EmptyRow colSpan={3}>No depreciation posted yet.</EmptyRow>}
          </tbody>
        </table>
      </section>

      {confirm && (
        <Modal
          title="Post depreciation?"
          onClose={() => setConfirm(false)}
          busy={posting}
          footer={
            <>
              <button type="button" onClick={() => setConfirm(false)} disabled={posting} className={ui.secondaryButton}>
                Cancel
              </button>
              <button type="button" onClick={post} disabled={posting} className={ui.primaryButton}>
                {posting ? 'Posting…' : `Post ${money(total)}`}
              </button>
            </>
          }
        >
          <p className="text-sm text-stone-600">
            This records depreciation of <strong>{money(total)}</strong> across {included.length} asset{included.length === 1 ? '' : 's'} up to{' '}
            {formatDate(asOf)} and reduces their book values. Posted depreciation cannot be undone, so check the figures first.
          </p>
        </Modal>
      )}
    </div>
  );
}
