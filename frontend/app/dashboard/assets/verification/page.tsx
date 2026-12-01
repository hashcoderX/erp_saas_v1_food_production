'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import PageSkeleton from '@/app/components/PageSkeleton';
import {
  api,
  CONDITION_LABELS,
  errorMessage,
  formatDate,
  isClosed,
  ui,
  useAuthGuard,
  useLookups,
  type Asset,
  type AssetEvent,
} from '../_lib/assets';
import AssetActionModal from '../_components/AssetActionModal';
import EventsTable from '../_components/EventsTable';
import { EmptyRow, Notice, PageHeader, StatusBadge } from '../_components/ui';

const OVERDUE_DAYS = 90;

export default function VerificationPage() {
  const ready = useAuthGuard();
  const { lookups } = useLookups(ready);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [recent, setRecent] = useState<AssetEvent[]>([]);
  const [code, setCode] = useState('');
  const [found, setFound] = useState<Asset | null>(null);
  const [verifying, setVerifying] = useState<Asset | null>(null);
  const [branch, setBranch] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [looking, setLooking] = useState(false);
  const scanRef = useRef<HTMLInputElement>(null);

  const load = async () => {
    try {
      const [list, events] = await Promise.all([api.get('/api/assets'), api.get('/api/assets/events', { event_type: 'verification' })]);
      setAssets(list.data || []);
      setRecent((events.data || []).slice(0, 25));
    } catch (err) {
      setError(errorMessage(err, 'Could not load assets.'));
    }
  };

  useEffect(() => {
    if (ready) void load();
  }, [ready]);

  const lookup = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = code.trim();
    if (!value) return;
    setLooking(true);
    setError('');
    setFound(null);
    try {
      const res = await api.get('/api/assets/lookup', { code: value });
      setFound(res.data);
    } catch (err) {
      setError(errorMessage(err, `No asset found with code ${value}.`));
    } finally {
      setLooking(false);
      setCode('');
    }
  };

  const cutoff = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - OVERDUE_DAYS);
    return d.toISOString().slice(0, 10);
  }, []);

  const overdue = useMemo(
    () =>
      assets
        .filter((a) => !isClosed(a))
        .filter((a) => !branch || String(a.company_id || '') === branch)
        .filter((a) => !a.last_verified_at || a.last_verified_at < cutoff)
        .sort((a, b) => String(a.last_verified_at || '').localeCompare(String(b.last_verified_at || ''))),
    [assets, branch, cutoff]
  );

  const verifiedToday = recent.filter((e) => e.event_date === new Date().toISOString().slice(0, 10)).length;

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
        title="Asset verification"
        description="Walk around with a scanner or phone, scan each asset's label and confirm it is there and in good order."
      />

      <Notice message={error} onClose={() => setError('')} />
      <Notice message={success} tone="success" onClose={() => setSuccess('')} />

      <div className="grid gap-6 lg:grid-cols-2">
        <section className={`${ui.card} p-5`}>
          <h3 className="text-sm font-semibold text-stone-900">Scan or type an asset code</h3>
          <form onSubmit={lookup} className="mt-3 flex gap-2">
            <input
              ref={scanRef}
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="AST00001"
              className={`${ui.input} font-mono`}
              aria-label="Asset code"
            />
            <button type="submit" disabled={looking || !code.trim()} className={ui.primaryButton}>
              Find
            </button>
          </form>
          <p className="mt-2 text-xs text-stone-500">Barcode scanners type the code and press Enter for you. {verifiedToday} verified today.</p>

          {found && (
            <div className="mt-5 rounded-md border border-stone-200 p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <Link href={`/dashboard/assets/${found.id}`} className="font-medium text-stone-900 hover:underline">
                    {found.name}
                  </Link>
                  <p className="font-mono text-xs text-stone-500">{found.asset_code}</p>
                </div>
                <StatusBadge status={found.status} />
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
                <div>
                  <dt className="text-xs text-stone-500">Should be at</dt>
                  <dd>{[found.company?.name, found.department?.name].filter(Boolean).join(' · ') || 'Not assigned'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-stone-500">Last verified</dt>
                  <dd>{found.last_verified_at ? formatDate(found.last_verified_at) : 'Never'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-stone-500">Recorded condition</dt>
                  <dd>{CONDITION_LABELS[found.condition]}</dd>
                </div>
              </dl>
              {isClosed(found) ? (
                <p className="mt-3 text-sm text-amber-700">This asset is already disposed of. If it is still on site, check its records.</p>
              ) : (
                <button type="button" onClick={() => setVerifying(found)} className={`${ui.primaryButton} mt-4 w-full`}>
                  Verify this asset
                </button>
              )}
            </div>
          )}
        </section>

        <section className={ui.card}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 px-4 py-3">
            <div>
              <h3 className="text-sm font-semibold text-stone-900">Not verified in {OVERDUE_DAYS} days</h3>
              <p className="text-xs text-stone-500">{overdue.length} asset{overdue.length === 1 ? '' : 's'}</p>
            </div>
            <select value={branch} onChange={(e) => setBranch(e.target.value)} className={`${ui.input} w-auto py-1.5`}>
              <option value="">All branches</option>
              {lookups.companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="max-h-96 overflow-y-auto">
            <table className="min-w-full divide-y divide-stone-200">
              <tbody className="divide-y divide-stone-100">
                {overdue.map((a) => (
                  <tr key={a.id}>
                    <td className={ui.td}>
                      <Link href={`/dashboard/assets/${a.id}`} className="font-medium text-stone-900 hover:underline">
                        {a.name}
                      </Link>
                      <span className="block text-xs text-stone-500">
                        {a.asset_code} · {[a.company?.name, a.department?.name].filter(Boolean).join(' · ') || 'No location'}
                      </span>
                    </td>
                    <td className={`${ui.td} whitespace-nowrap text-right text-xs text-stone-500`}>
                      {a.last_verified_at ? formatDate(a.last_verified_at) : 'Never'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button type="button" onClick={() => setVerifying(a)} className="text-sm text-stone-700 hover:underline">
                        Verify
                      </button>
                    </td>
                  </tr>
                ))}
                {overdue.length === 0 && <EmptyRow colSpan={3}>Every asset has been verified recently.</EmptyRow>}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section className={ui.card}>
        <div className="border-b border-stone-200 px-4 py-3">
          <h3 className="text-sm font-semibold text-stone-900">Recent verifications</h3>
        </div>
        <EventsTable events={recent} amountLabel="" empty="No verifications recorded yet." />
      </section>

      {verifying && (
        <AssetActionModal
          action="verify"
          asset={verifying}
          lookups={lookups}
          onClose={() => setVerifying(null)}
          onDone={(message) => {
            setVerifying(null);
            setFound(null);
            setSuccess(message);
            void load();
            setTimeout(() => scanRef.current?.focus(), 50);
          }}
        />
      )}
    </div>
  );
}
