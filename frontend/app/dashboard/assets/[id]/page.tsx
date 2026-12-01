'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import PageSkeleton from '@/app/components/PageSkeleton';
import {
  api,
  CONDITION_LABELS,
  employeeName,
  errorMessage,
  fileSize,
  formatDate,
  isClosed,
  money,
  ui,
  useAuthGuard,
  useLookups,
  type Asset,
  type AssetEvent,
} from '../_lib/assets';
import AssetActionModal, { type AssetAction } from '../_components/AssetActionModal';
import AssetForm from '../_components/AssetForm';
import AssetLabels from '../_components/AssetLabels';
import EventsTable from '../_components/EventsTable';
import { Modal, Notice, StatusBadge } from '../_components/ui';

export default function AssetDetailPage() {
  const ready = useAuthGuard();
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const assetId = params?.id;
  const { lookups } = useLookups(ready);

  const [asset, setAsset] = useState<Asset | null>(null);
  const [events, setEvents] = useState<AssetEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [action, setAction] = useState<AssetAction | null>(null);
  const [editing, setEditing] = useState(false);
  const [showLabel, setShowLabel] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [historyFilter, setHistoryFilter] = useState<string>('all');

  const load = async () => {
    try {
      const res = await api.get(`/api/assets/${assetId}`);
      setAsset(res.data);
      setEvents(res.events || []);
    } catch (err) {
      setError(errorMessage(err, 'Could not load this asset.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (ready && assetId) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, assetId]);

  const visibleEvents = useMemo(
    () => (historyFilter === 'all' ? events : events.filter((e) => e.event_type === historyFilter)),
    [events, historyFilter]
  );

  const maintenanceCost = useMemo(
    () => events.filter((e) => e.event_type === 'maintenance').reduce((s, e) => s + Number(e.amount || 0), 0),
    [events]
  );

  const uploadFiles = async (list: FileList | null, type: string) => {
    if (!list?.length || !asset) return;
    const fd = new FormData();
    Array.from(list).forEach((file, i) => {
      fd.append(`attachments[${i}]`, file);
      fd.append(`attachment_types[${i}]`, type);
    });
    setBusy(true);
    try {
      await api.post(`/api/assets/${asset.id}/attachments`, fd);
      await load();
    } catch (err) {
      setError(errorMessage(err, 'Upload failed.'));
    } finally {
      setBusy(false);
    }
  };

  const removeAttachment = async (attachmentId: number) => {
    if (!asset) return;
    setBusy(true);
    try {
      await api.delete(`/api/assets/${asset.id}/attachments/${attachmentId}`);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const deleteAsset = async () => {
    if (!asset) return;
    setBusy(true);
    try {
      await api.delete(`/api/assets/${asset.id}`);
      router.push('/dashboard/assets');
    } catch (err) {
      setConfirmDelete(false);
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (!ready || loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <PageSkeleton />
      </div>
    );
  }

  if (!asset) {
    return (
      <div className="space-y-4">
        <Notice message={error || 'Asset not found.'} />
        <Link href="/dashboard/assets" className={ui.secondaryButton}>
          Back to register
        </Link>
      </div>
    );
  }

  const closed = isClosed(asset);
  const depreciable = Math.max(0, Number(asset.purchase_cost) - Number(asset.residual_value));
  const depreciatedPct = depreciable > 0 ? Math.min(100, (Number(asset.accumulated_depreciation) / depreciable) * 100) : 0;

  const field = (label: string, value: React.ReactNode) => (
    <div>
      <dt className="text-xs text-stone-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-stone-900">{value || '—'}</dd>
    </div>
  );

  const actionButtons: { key: AssetAction; label: string }[] = [
    { key: 'maintenance', label: 'Log maintenance' },
    { key: 'transfer', label: 'Transfer' },
    { key: 'revalue', label: 'Revalue' },
    { key: 'impair', label: 'Impairment' },
    { key: 'verify', label: 'Verify' },
  ];

  return (
    <div className="space-y-6">
      <div>
        <Link href="/dashboard/assets" className="text-sm text-stone-500 hover:text-stone-800">
          ← Asset register
        </Link>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-4 border-b border-stone-200 pb-5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-semibold text-stone-900">{asset.name}</h2>
              <StatusBadge status={asset.status} />
            </div>
            <p className="mt-1 font-mono text-sm text-stone-500">
              {asset.asset_code}
              {asset.serial_number ? ` · S/N ${asset.serial_number}` : ''}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setShowLabel(true)} className={ui.secondaryButton}>
              QR / barcode
            </button>
            {!closed && (
              <>
                <button type="button" onClick={() => setEditing(true)} className={ui.secondaryButton}>
                  Edit
                </button>
                {actionButtons.map((b) => (
                  <button key={b.key} type="button" onClick={() => setAction(b.key)} className={ui.secondaryButton}>
                    {b.label}
                  </button>
                ))}
                <button type="button" onClick={() => setAction('dispose')} className={`${ui.secondaryButton} text-rose-700 hover:bg-rose-50`}>
                  Dispose / sell
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      <Notice message={error} onClose={() => setError('')} />
      <Notice message={success} tone="success" onClose={() => setSuccess('')} />

      {closed && (
        <p className="rounded-md border border-stone-200 bg-stone-100 px-4 py-3 text-sm text-stone-600">
          This asset was {asset.status === 'sold' ? 'sold' : asset.status === 'lost' ? 'recorded as lost' : 'disposed of'} on {formatDate(asset.disposed_at)}.
          It is kept for history and reports.
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Value */}
        <section className={`${ui.card} p-5`}>
          <h3 className="text-sm font-semibold text-stone-900">Value</h3>
          <p className="mt-3 text-2xl font-semibold tabular-nums text-stone-900">{money(asset.book_value)}</p>
          <p className="text-xs text-stone-500">Net book value{asset.depreciated_to ? `, depreciated to ${formatDate(asset.depreciated_to)}` : ''}</p>
          <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-stone-100">
            <div className="h-full rounded-full bg-stone-700" style={{ width: `${depreciatedPct}%` }} />
          </div>
          <p className="mt-1 text-xs text-stone-500">{depreciatedPct.toFixed(0)}% of depreciable amount used</p>
          <dl className="mt-5 grid grid-cols-2 gap-4">
            {field('Purchase cost', money(asset.purchase_cost))}
            {field('Accumulated depreciation', money(asset.accumulated_depreciation))}
            {field('Impairment', money(asset.accumulated_impairment || 0))}
            {field('Residual value', money(asset.residual_value))}
            {field('Market value', asset.current_market_value ? money(asset.current_market_value) : null)}
            {field(
              'Method',
              asset.depreciation_method === 'straight_line'
                ? `Straight line, ${Number(asset.useful_life_years)} yrs`
                : `Declining balance, ${Number(asset.depreciation_rate)}% / yr`
            )}
            {field('Maintenance spent', money(maintenanceCost))}
          </dl>
        </section>

        {/* Details */}
        <section className={`${ui.card} p-5 lg:col-span-2`}>
          <h3 className="text-sm font-semibold text-stone-900">Details</h3>
          <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
            {field('Category', asset.category)}
            {field('Branch', asset.company?.name)}
            {field('Department', asset.department?.name)}
            {field('Responsible', employeeName(asset.responsible_employee))}
            {field('Supplier', asset.supplier?.name)}
            {field('Purchase date', formatDate(asset.purchase_date))}
            {field('Condition', CONDITION_LABELS[asset.condition])}
            {field('Last verified', asset.last_verified_at ? formatDate(asset.last_verified_at) : <span className="text-amber-700">Never</span>)}
            {field('Useful life', `${Number(asset.useful_life_years)} years`)}
          </dl>
          {asset.notes && <p className="mt-5 whitespace-pre-line border-t border-stone-100 pt-4 text-sm text-stone-600">{asset.notes}</p>}
        </section>
      </div>

      {/* Attachments */}
      <section className={ui.card}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 px-5 py-3">
          <h3 className="text-sm font-semibold text-stone-900">Attachments</h3>
          <div className="flex flex-wrap gap-2">
            {(['invoice', 'warranty', 'photo', 'other'] as const).map((type) => (
              <label key={type} className={`${ui.secondaryButton} cursor-pointer px-3 py-1.5 text-xs capitalize ${busy ? 'pointer-events-none opacity-60' : ''}`}>
                + {type}
                <input
                  type="file"
                  multiple
                  className="sr-only"
                  accept={type === 'photo' ? 'image/*' : '.pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx'}
                  onChange={(e) => {
                    void uploadFiles(e.target.files, type);
                    e.target.value = '';
                  }}
                />
              </label>
            ))}
          </div>
        </div>
        <ul className="divide-y divide-stone-100">
          {(asset.attachments || []).map((file) => (
            <li key={file.id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
              <span className="min-w-0 truncate">
                <span className="mr-2 rounded bg-stone-100 px-1.5 py-0.5 text-xs capitalize text-stone-600">{file.attachment_type}</span>
                {file.original_name}
                <span className="ml-2 text-xs text-stone-400">{fileSize(file.file_size)}</span>
              </span>
              <span className="flex shrink-0 gap-3">
                <button
                  type="button"
                  onClick={() => api.download(`/api/assets/${asset.id}/attachments/${file.id}`, file.original_name).catch((err) => setError(errorMessage(err, 'Download failed.')))}
                  className="text-stone-700 hover:underline"
                >
                  Download
                </button>
                <button type="button" onClick={() => removeAttachment(file.id)} disabled={busy} className="text-stone-500 hover:text-rose-600">
                  Remove
                </button>
              </span>
            </li>
          ))}
          {!asset.attachments?.length && <li className="px-5 py-6 text-center text-sm text-stone-500">No invoice, warranty or photos attached yet.</li>}
        </ul>
      </section>

      {/* History */}
      <section className={ui.card}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 px-5 py-3">
          <h3 className="text-sm font-semibold text-stone-900">History</h3>
          <select value={historyFilter} onChange={(e) => setHistoryFilter(e.target.value)} className={`${ui.input} w-auto py-1.5`}>
            <option value="all">All events</option>
            <option value="depreciation">Depreciation</option>
            <option value="revaluation">Revaluation</option>
            <option value="impairment">Impairment</option>
            <option value="transfer">Transfers</option>
            <option value="maintenance">Maintenance</option>
            <option value="verification">Verification</option>
            <option value="disposal">Disposal</option>
            <option value="updated">Edits</option>
          </select>
        </div>
        <EventsTable events={visibleEvents} showAsset={false} />
      </section>

      {!closed && (
        <div className="border-t border-stone-200 pt-4">
          <button type="button" onClick={() => setConfirmDelete(true)} className="text-sm text-stone-500 hover:text-rose-600">
            Delete this asset
          </button>
          <p className="text-xs text-stone-400">Only for assets registered by mistake. Assets with depreciation or disposal records cannot be deleted.</p>
        </div>
      )}

      {action && (
        <AssetActionModal
          action={action}
          asset={asset}
          lookups={lookups}
          onClose={() => setAction(null)}
          onDone={(message) => {
            setAction(null);
            setSuccess(message);
            void load();
          }}
        />
      )}

      {editing && (
        <AssetForm
          asset={asset}
          lookups={lookups}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            setSuccess('Changes saved.');
            void load();
          }}
        />
      )}

      {showLabel && <AssetLabels assets={[asset]} companyName={lookups.companies[0]?.name} onClose={() => setShowLabel(false)} />}

      {confirmDelete && (
        <Modal
          title={`Delete ${asset.asset_code}?`}
          onClose={() => setConfirmDelete(false)}
          busy={busy}
          footer={
            <>
              <button type="button" onClick={() => setConfirmDelete(false)} disabled={busy} className={ui.secondaryButton}>
                Cancel
              </button>
              <button type="button" onClick={deleteAsset} disabled={busy} className={ui.dangerButton}>
                {busy ? 'Deleting…' : 'Delete asset'}
              </button>
            </>
          }
        >
          <p className="text-sm text-stone-600">
            This removes <strong>{asset.name}</strong>, its attachments and its history permanently. If the asset was sold or scrapped, use
            “Dispose / sell” instead so the record is kept.
          </p>
        </Modal>
      )}
    </div>
  );
}
