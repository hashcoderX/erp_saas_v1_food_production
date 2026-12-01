'use client';

import Link from 'next/link';
import EventTab from '../_components/EventTab';
import { formatDate, money, today, ui, type AssetEvent } from '../_lib/assets';

/** Latest maintenance per asset that has a next service date set. */
const upcomingServices = (events: AssetEvent[]) => {
  const latest = new Map<number, AssetEvent>();
  events.forEach((e) => {
    if (!latest.has(e.asset_id)) latest.set(e.asset_id, e); // events arrive newest first
  });
  return Array.from(latest.values())
    .filter((e) => e.details?.next_due_date)
    .sort((a, b) => String(a.details?.next_due_date).localeCompare(String(b.details?.next_due_date)))
    .slice(0, 8);
};

export default function MaintenancePage() {
  return (
    <EventTab
      eventType="maintenance"
      action="maintenance"
      title="Maintenance history"
      description="Services, repairs and inspections for every asset, with what they cost."
      buttonLabel="Log maintenance"
      amountLabel="Cost"
      empty="No maintenance recorded in this period."
      renderSummary={(events) => {
        const total = events.reduce((s, e) => s + Number(e.amount || 0), 0);
        const upcoming = upcomingServices(events);
        const now = today();
        return (
          <div className="grid gap-4 lg:grid-cols-3">
            <div className={`${ui.card} px-4 py-3`}>
              <p className="text-xs text-stone-500">Spent in this period</p>
              <p className="mt-1 text-xl font-semibold tabular-nums text-stone-900">{money(total)}</p>
              <p className="text-xs text-stone-400">
                {events.length} job{events.length === 1 ? '' : 's'}
              </p>
            </div>
            <div className={`${ui.card} lg:col-span-2`}>
              <p className="border-b border-stone-200 px-4 py-2.5 text-xs font-medium text-stone-500">Next services due</p>
              <ul className="divide-y divide-stone-100">
                {upcoming.map((e) => {
                  const overdue = String(e.details?.next_due_date) < now;
                  return (
                    <li key={e.id} className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
                      <Link href={`/dashboard/assets/${e.asset_id}`} className="min-w-0 truncate text-stone-900 hover:underline">
                        {e.asset?.name} <span className="text-stone-500">· {e.asset?.asset_code}</span>
                      </Link>
                      <span className={`shrink-0 ${overdue ? 'font-medium text-rose-700' : 'text-stone-600'}`}>
                        {overdue ? 'Overdue · ' : ''}
                        {formatDate(e.details?.next_due_date)}
                      </span>
                    </li>
                  );
                })}
                {upcoming.length === 0 && <li className="px-4 py-4 text-sm text-stone-500">No upcoming services scheduled.</li>}
              </ul>
            </div>
          </div>
        );
      }}
    />
  );
}
