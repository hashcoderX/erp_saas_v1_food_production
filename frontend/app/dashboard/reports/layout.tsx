'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import axios from '@/lib/http';
import { REPORT_CATEGORIES, isSalesRefRoles } from './_lib/catalog';

const OVERVIEW = '/dashboard/reports';

export default function ReportsLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [salesRefOnly, setSalesRefOnly] = useState<boolean | null>(null);

  // Sales reps only get distribution reports, matching the Reports overview.
  useEffect(() => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    if (!token) return;
    let active = true;
    axios
      .get('/api/user', { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => {
        const user = res.data || {};
        const roles = [String(user.role || ''), ...(Array.isArray(user.roles) ? user.roles.map((r: { name?: string }) => String(r?.name || '')) : [])];
        const employeeId = Number(user.employee_id || user.employee?.id || 0);
        if (active) setSalesRefOnly(Boolean(employeeId) && isSalesRefRoles(roles));
      })
      .catch(() => active && setSalesRefOnly(false));
    return () => {
      active = false;
    };
  }, []);

  const categories = salesRefOnly ? REPORT_CATEGORIES.filter((c) => c.name === 'Distribution Reports') : REPORT_CATEGORIES;
  const current = REPORT_CATEGORIES.find((c) => pathname === c.base || pathname.startsWith(`${c.base}/`));

  const tabClass = (active: boolean) =>
    `whitespace-nowrap border-b-2 pb-3 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 ${
      active ? 'border-stone-900 font-medium text-stone-900' : 'border-transparent text-stone-500 hover:border-stone-300 hover:text-stone-800'
    }`;

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900">
      <div className="border-b border-stone-200 bg-white">
        <div className="w-full px-4 pt-6 sm:px-6 lg:px-8">
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Reports</h1>
          <nav aria-label="Report areas" className="-mb-px mt-4 flex gap-6 overflow-x-auto">
            <Link href={OVERVIEW} aria-current={pathname === OVERVIEW ? 'page' : undefined} className={tabClass(pathname === OVERVIEW)}>
              Overview
            </Link>
            {salesRefOnly !== null &&
              categories.map((c) => {
                const active = current?.name === c.name;
                return (
                  <Link key={c.name} href={c.reports[0].path} aria-current={active ? 'page' : undefined} className={tabClass(active)}>
                    {c.tab}
                  </Link>
                );
              })}
          </nav>
        </div>
      </div>

      {current && current.reports.length > 1 && (
        <div className="border-b border-stone-200 bg-white/60">
          <nav aria-label={`${current.tab} reports`} className="flex gap-1 overflow-x-auto px-4 py-2 sm:px-6 lg:px-8">
            {current.reports.map((r) => {
              const active = pathname === r.path;
              return (
                <Link
                  key={r.path}
                  href={r.path}
                  aria-current={active ? 'page' : undefined}
                  className={`whitespace-nowrap rounded-md px-3 py-1.5 text-sm transition-colors ${
                    active ? 'bg-stone-900 font-medium text-white' : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
                  }`}
                >
                  {r.name.replace(/ Reports?$/, '')}
                </Link>
              );
            })}
          </nav>
        </div>
      )}

      <main className="w-full px-4 py-6 sm:px-6 lg:px-8">{children}</main>
    </div>
  );
}
