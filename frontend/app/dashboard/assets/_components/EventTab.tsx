'use client';

import { useEffect, useState, type ReactNode } from 'react';
import PageSkeleton from '@/app/components/PageSkeleton';
import { api, errorMessage, ui, useAuthGuard, useLookups, type Asset, type AssetEvent, type AssetEventType } from '../_lib/assets';
import AssetActionModal, { type AssetAction } from './AssetActionModal';
import AssetPicker from './AssetPicker';
import EventsTable from './EventsTable';
import { Notice, PageHeader } from './ui';

const startOfYear = () => `${new Date().getFullYear()}-01-01`;

/**
 * A history list for one kind of asset event (maintenance, transfer, disposal),
 * plus a button that picks an asset and opens the matching form.
 */
export default function EventTab({
  eventType,
  action,
  title,
  description,
  buttonLabel,
  amountLabel,
  empty,
  renderSummary,
  secondary,
}: {
  eventType: AssetEventType;
  action: AssetAction;
  title: string;
  description: string;
  buttonLabel: string;
  amountLabel?: string;
  empty: string;
  renderSummary?: (events: AssetEvent[]) => ReactNode;
  /** Optional second action, e.g. impairment on the revaluation page. */
  secondary?: { action: AssetAction; label: string };
}) {
  const ready = useAuthGuard();
  const secondaryEvent: AssetEventType | null = secondary?.action === 'impair' ? 'impairment' : null;
  const { lookups } = useLookups(ready);
  const [events, setEvents] = useState<AssetEvent[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [from, setFrom] = useState(startOfYear());
  const [to, setTo] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [picking, setPicking] = useState<AssetAction | null>(null);
  const [target, setTarget] = useState<{ asset: Asset; action: AssetAction } | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [ev, list] = await Promise.all([
        api.get('/api/assets/events', { event_type: [eventType, ...(secondaryEvent ? [secondaryEvent] : [])].join(','), from: from || undefined, to: to || undefined }),
        api.get('/api/assets'),
      ]);
      setEvents(ev.data || []);
      setAssets(list.data || []);
    } catch (err) {
      setError(errorMessage(err, 'Could not load records.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (ready) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, from, to]);

  const q = search.trim().toLowerCase();
  const visible = q
    ? events.filter((e) => [e.asset?.asset_code, e.asset?.name, e.notes, JSON.stringify(e.details || {})].some((v) => String(v || '').toLowerCase().includes(q)))
    : events;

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
        title={title}
        description={description}
        actions={
          <>
            {secondary && (
              <button type="button" onClick={() => setPicking(secondary.action)} className={ui.secondaryButton}>
                {secondary.label}
              </button>
            )}
            <button type="button" onClick={() => setPicking(action)} className={ui.primaryButton}>
              {buttonLabel}
            </button>
          </>
        }
      />

      <Notice message={error} onClose={() => setError('')} />
      <Notice message={success} tone="success" onClose={() => setSuccess('')} />

      {renderSummary && !loading && renderSummary(events)}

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
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search asset, notes…" className={`${ui.input} sm:ml-auto sm:w-64`} />
        </div>
        {loading ? <p className="px-4 py-12 text-center text-sm text-stone-500">Loading…</p> : <EventsTable events={visible} amountLabel={amountLabel} empty={empty} />}
      </section>

      {picking && (
        <AssetPicker
          assets={assets}
          title={picking === action ? buttonLabel : secondary?.label || buttonLabel}
          onClose={() => setPicking(null)}
          onPick={(asset) => {
            setTarget({ asset, action: picking });
            setPicking(null);
          }}
        />
      )}

      {target && (
        <AssetActionModal
          action={target.action}
          asset={target.asset}
          lookups={lookups}
          onClose={() => setTarget(null)}
          onDone={(message) => {
            setTarget(null);
            setSuccess(message);
            void load();
          }}
        />
      )}
    </div>
  );
}
