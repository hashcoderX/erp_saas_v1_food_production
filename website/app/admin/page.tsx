'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { adminApi, fmtDate, fmtMoney, fmtTotals, type Overview } from '@/lib/admin';
import { Badge, Notice, Panel, Stat } from '@/components/admin/ui';
import TenantTable from '@/components/admin/TenantTable';
import Skeleton from '@/components/ui/Skeleton';
import { supplierDirectoryEnabled } from '@/lib/flags';

export default function AdminOverviewPage() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    adminApi.overview().then(
      (d) => active && setData(d),
      (e: Error) => active && setError(e.message)
    );
    return () => {
      active = false;
    };
  }, []);

  if (error) return <Notice tone="error">{error}</Notice>;
  if (!data) {
    return (
      <div className="grid gap-4" aria-busy="true">
        <Skeleton className="h-8 w-48" />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    );
  }

  const { companies: c, billing: b, revenue: r } = data;

  return (
    <div className="grid gap-6">
      <h1 className="text-2xl font-extrabold tracking-tight text-ink">Overview</h1>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Live companies" value={c.active} hint={`${c.suspended} suspended · ${c.total} sign-ups in all`} />
        <Stat label="Paying" value={b.paying} tone="green" hint={`${b.trialing} on free trial · ${b.licensed ?? 0} licensed`} />
        <Stat label="Payment failed" value={b.past_due} tone={b.past_due ? 'red' : undefined} hint={`${r.failed_charges_7_days} failed charges this week`} />
        <Stat label="Revenue, 7 days" value={fmtTotals(r.last_7_days)} hint={`${fmtTotals(r.last_30_days)} in 30 days`} />
      </div>

      <div className={`grid gap-3 sm:grid-cols-2 ${supplierDirectoryEnabled ? 'lg:grid-cols-5' : 'lg:grid-cols-4'}`}>
        <Stat label="New sign-ups, 7 days" value={data.signups_7_days} />
        <Link href="/admin/chats" className="rounded-2xl transition hover:ring-2 hover:ring-green-soft">
          <Stat
            label="Website chats"
            value={data.chats?.unread ?? 0}
            tone={data.chats?.unread ? 'red' : undefined}
            hint={`unread messages · ${data.chats?.open ?? 0} open ${data.chats?.open === 1 ? 'chat' : 'chats'}`}
          />
        </Link>
        <Link href="/admin/learners?status=new" className="rounded-2xl transition hover:ring-2 hover:ring-green-soft">
          <Stat
            label="Academy registrations"
            value={data.learners?.new ?? 0}
            tone={data.learners?.new ? 'green' : undefined}
            hint={`new to follow up · ${data.learners?.total ?? 0} in total`}
          />
        </Link>
        <Link href="/admin/custom-erp?status=new" className="rounded-2xl transition hover:ring-2 hover:ring-green-soft">
          <Stat
            label="Custom ERP requests"
            value={data.custom_erp?.new ?? 0}
            tone={data.custom_erp?.new ? 'green' : undefined}
            hint={`new · ${data.custom_erp?.open ?? 0} still open`}
          />
        </Link>
        {supplierDirectoryEnabled && (
          <Link href="/admin/suppliers?status=pending" className="rounded-2xl transition hover:ring-2 hover:ring-green-soft">
            <Stat
              label="Suppliers to approve"
              value={data.suppliers?.pending ?? 0}
              tone={data.suppliers?.pending ? 'red' : undefined}
              hint={`${data.suppliers?.approved ?? 0} listed in the directory`}
            />
          </Link>
        )}
        <Stat label="Waiting for card" value={c.awaiting_card} hint="Registered but did not finish the card step. Open one to activate it by hand." />
        <Stat label="Setting up / failed" value={`${c.setting_up} / ${c.failed}`} tone={c.failed ? 'red' : undefined} />
      </div>

      <Panel title="Needs attention" action={<Link href="/admin/companies?billing=past_due" className="text-sm font-semibold text-green hover:underline">All payment problems</Link>}>
        {data.attention.length === 0 ? <p className="text-sm text-muted">Nothing needs attention.</p> : <TenantTable rows={data.attention} />}
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Latest sign-ups" action={<Link href="/admin/companies" className="text-sm font-semibold text-green hover:underline">All companies</Link>}>
          {data.recent_signups.length === 0 ? <p className="text-sm text-muted">No companies yet.</p> : <TenantTable rows={data.recent_signups} compact />}
        </Panel>
        <Panel title="Latest payments">
          {data.recent_payments.length === 0 ? (
            <p className="text-sm text-muted">No payments yet.</p>
          ) : (
            <ul className="divide-y divide-line text-sm">
              {data.recent_payments.map((p, i) => (
                <li key={i} className="flex items-center gap-3 py-2">
                  <div className="min-w-0 flex-1">
                    {p.code ? (
                      <Link href={`/admin/companies/${p.code}`} className="font-semibold text-ink hover:underline">
                        {p.company}
                      </Link>
                    ) : (
                      <span className="font-semibold">{p.company ?? '—'}</span>
                    )}
                    <p className="truncate text-xs text-muted">{p.status === 'paid' ? fmtDate(p.at, true) : p.message || fmtDate(p.at, true)}</p>
                  </div>
                  <span className="tabular-nums">{fmtMoney(p.amount, p.currency)}</span>
                  <Badge tone={p.status === 'paid' ? 'green' : 'red'}>{p.status}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
