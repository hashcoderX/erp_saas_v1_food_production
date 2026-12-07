import Link from 'next/link';
import type { ReactNode } from 'react';
import { fmtDate, type TenantRow } from '@/lib/admin';
import { BillingBadge, StatusBadge } from '@/components/admin/ui';

/** Companies with their status, billing state and dates; each name opens the company. Optional buttons per row. */
export default function TenantTable({ rows, compact = false, actions }: { rows: TenantRow[]; compact?: boolean; actions?: (t: TenantRow) => ReactNode }) {
  return (
    <div className="-mx-4 overflow-x-auto sm:-mx-5">
      <table className="w-full min-w-[560px] text-left text-sm">
        <thead className="text-xs uppercase tracking-wide text-muted">
          <tr>
            <th className="px-4 py-2 font-semibold sm:px-5">Company</th>
            <th className="px-2 py-2 font-semibold">Status</th>
            <th className="px-2 py-2 font-semibold">Billing</th>
            {!compact && <th className="px-2 py-2 font-semibold">Plan</th>}
            <th className="px-4 py-2 font-semibold sm:px-5">{compact ? 'Signed up' : 'Works until'}</th>
            {actions && <th className="px-4 py-2 text-right font-semibold sm:px-5">Actions</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((t) => (
            <tr key={t.code} className="hover:bg-surface">
              <td className="px-4 py-2.5 sm:px-5">
                <Link href={`/admin/companies/${t.code}`} className="font-semibold text-ink hover:underline">
                  {t.company_name}
                </Link>
                <p className="text-xs text-muted">
                  {t.code} · {t.owner_email}
                </p>
              </td>
              <td className="px-2 py-2.5">
                <StatusBadge status={t.status} />
              </td>
              <td className="px-2 py-2.5">
                <BillingBadge status={t.billing_status} />
              </td>
              {!compact && <td className="px-2 py-2.5">{t.plan_name ?? t.plan}</td>}
              <td className="px-4 py-2.5 text-muted sm:px-5">{fmtDate(compact ? t.created_at : t.access_until)}</td>
              {actions && <td className="px-4 py-2.5 sm:px-5">{actions(t)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
