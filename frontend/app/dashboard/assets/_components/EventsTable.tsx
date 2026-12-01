'use client';

import Link from 'next/link';
import {
  CONDITION_LABELS,
  DISPOSAL_METHODS,
  EVENT_LABELS,
  formatDate,
  MAINTENANCE_TYPES,
  money,
  ui,
  type AssetEvent,
} from '../_lib/assets';
import { EmptyRow } from './ui';

/** One-line plain-language description of what happened. */
export const describeEvent = (e: AssetEvent): string => {
  const d = e.details || {};
  switch (e.event_type) {
    case 'registered':
      return `Registered at ${money(e.amount)}${e.to_company?.name ? ` in ${e.to_company.name}` : ''}`;
    case 'updated':
      return `Changed: ${(d.changed_fields || []).map((f: string) => f.replace(/_id$/, '').replace(/_/g, ' ')).join(', ') || 'details'}`;
    case 'depreciation':
      return `${d.months || ''} month${d.months === 1 ? '' : 's'} (${formatDate(d.period_from)} – ${formatDate(d.period_to)})`;
    case 'revaluation':
      return `${Number(e.amount) >= 0 ? 'Surplus' : 'Deficit'} of ${money(Math.abs(Number(e.amount)))}`;
    case 'impairment':
      return `Impairment loss of ${money(e.amount)}`;
    case 'transfer': {
      const from = [e.from_company?.name, e.from_department?.name].filter(Boolean).join(' · ') || 'Unassigned';
      const to = [e.to_company?.name, e.to_department?.name].filter(Boolean).join(' · ') || 'Unassigned';
      return `${from} → ${to}`;
    }
    case 'maintenance':
      return [MAINTENANCE_TYPES[d.maintenance_type || ''] || 'Maintenance', d.vendor ? `by ${d.vendor}` : '', d.next_due_date ? `· next due ${formatDate(d.next_due_date)}` : '']
        .filter(Boolean)
        .join(' ');
    case 'disposal':
      return `${DISPOSAL_METHODS[d.method || ''] || 'Disposed'}${d.buyer ? ` to ${d.buyer}` : ''} · ${Number(d.gain_loss) >= 0 ? 'gain' : 'loss'} ${money(Math.abs(Number(d.gain_loss || 0)))}`;
    case 'verification':
      return [d.found ? 'Found' : 'NOT FOUND', d.location_matches ? 'right location' : 'wrong location', CONDITION_LABELS[d.condition as keyof typeof CONDITION_LABELS] || '']
        .filter(Boolean)
        .join(' · ');
    default:
      return '';
  }
};

export default function EventsTable({
  events,
  showAsset = true,
  amountLabel = 'Amount',
  empty = 'Nothing recorded yet.',
}: {
  events: AssetEvent[];
  showAsset?: boolean;
  amountLabel?: string;
  empty?: string;
}) {
  const cols = showAsset ? 6 : 5;
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full divide-y divide-stone-200">
        <thead className="bg-stone-50">
          <tr>
            <th className={ui.th}>Date</th>
            {showAsset && <th className={ui.th}>Asset</th>}
            <th className={ui.th}>Event</th>
            <th className={ui.th}>Details</th>
            <th className={`${ui.th} text-right`}>{amountLabel}</th>
            <th className={ui.th}>By</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-stone-100">
          {events.map((e) => (
            <tr key={e.id} className="align-top">
              <td className={`${ui.td} whitespace-nowrap`}>{formatDate(e.event_date)}</td>
              {showAsset && (
                <td className={ui.td}>
                  {e.asset ? (
                    <Link href={`/dashboard/assets/${e.asset.id}`} className="font-medium text-stone-900 hover:underline">
                      {e.asset.name}
                      <span className="block text-xs font-normal text-stone-500">{e.asset.asset_code}</span>
                    </Link>
                  ) : (
                    '—'
                  )}
                </td>
              )}
              <td className={`${ui.td} whitespace-nowrap font-medium text-stone-900`}>{EVENT_LABELS[e.event_type]}</td>
              <td className={ui.td}>
                {describeEvent(e)}
                {e.notes && <span className="mt-0.5 block text-xs text-stone-500">{e.notes}</span>}
              </td>
              <td className={`${ui.td} whitespace-nowrap text-right tabular-nums`}>
                {e.amount !== null && e.amount !== undefined ? money(e.amount) : '—'}
                {e.book_value_after !== null && e.event_type !== 'registered' && (
                  <span className="block text-xs text-stone-400">Book value {money(e.book_value_after)}</span>
                )}
              </td>
              <td className={`${ui.td} whitespace-nowrap text-stone-500`}>{e.creator?.name || '—'}</td>
            </tr>
          ))}
          {events.length === 0 && <EmptyRow colSpan={cols}>{empty}</EmptyRow>}
        </tbody>
      </table>
    </div>
  );
}
