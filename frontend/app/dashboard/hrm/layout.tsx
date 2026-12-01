'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const tabs = [
  { name: 'Overview', href: '/dashboard/hrm', exact: true },
  { name: 'Employees', href: '/dashboard/hrm/employees' },
  { name: 'Attendance', href: '/dashboard/hrm/attendance' },
  { name: 'Leaves', href: '/dashboard/hrm/leaves' },
  { name: 'Payroll', href: '/dashboard/hrm/payroll' },
  { name: 'Departments', href: '/dashboard/hrm/departments' },
  { name: 'Designations', href: '/dashboard/hrm/designations' },
  { name: 'Roles', href: '/dashboard/hrm/roles' },
  { name: 'Candidates', href: '/dashboard/hrm/candidates' },
  { name: 'Sales targets', href: '/dashboard/hrm/sales-targets' },
];

export default function HRMLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isActive = (tab: (typeof tabs)[number]) =>
    tab.exact ? pathname === tab.href : pathname === tab.href || pathname.startsWith(`${tab.href}/`);

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900">
      <div className="border-b border-stone-200 bg-white">
        <div className="w-full px-4 pt-6 sm:px-6 lg:px-8">
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Human Resources</h1>
          <nav aria-label="HRM sections" className="-mb-px mt-4 flex gap-6 overflow-x-auto">
            {tabs.map((tab) => {
              const active = isActive(tab);
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  aria-current={active ? 'page' : undefined}
                  className={`whitespace-nowrap border-b-2 pb-3 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 ${
                    active
                      ? 'border-stone-900 font-medium text-stone-900'
                      : 'border-transparent text-stone-500 hover:border-stone-300 hover:text-stone-800'
                  }`}
                >
                  {tab.name}
                </Link>
              );
            })}
          </nav>
        </div>
      </div>

      <main className="w-full px-4 py-6 sm:px-6 lg:px-8">{children}</main>
    </div>
  );
}
