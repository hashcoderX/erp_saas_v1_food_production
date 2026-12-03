'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const tabs = [
  { name: 'Overview', href: '/dashboard/distribution', exact: true },
  { name: 'Customers', href: '/dashboard/distribution/customers' },
  { name: 'Invoices', href: '/dashboard/distribution/invoices' },
  { name: 'Payments', href: '/dashboard/distribution/payments' },
  { name: 'Returns', href: '/dashboard/distribution/returns' },
  { name: 'Delivery expenses', href: '/dashboard/distribution/delivery-expenses' },
  { name: 'Live locations', href: '/dashboard/distribution/live-locations' },
];

export default function DistributionLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isActive = (tab: (typeof tabs)[number]) =>
    tab.exact ? pathname === tab.href : pathname === tab.href || pathname.startsWith(`${tab.href}/`);

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900">
      <div className="border-b border-stone-200 bg-white print:hidden">
        <div className="w-full px-4 pt-6 sm:px-6 lg:px-8">
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Distribution</h1>
          <nav aria-label="Distribution sections" className="-mb-px mt-4 flex gap-6 overflow-x-auto">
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
