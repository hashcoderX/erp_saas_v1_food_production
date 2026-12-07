'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

/** Each tab also stays selected on the pages it leads to (an outlet's account, store and sales). */
const tabs = [
  { name: 'Overview', href: '/dashboard/outlets', exact: true },
  {
    name: 'Outlets',
    href: '/dashboard/outlets/management',
    also: ['/dashboard/outlets/cashiers/', '/dashboard/outlets/account/', '/dashboard/outlets/store/', '/dashboard/outlets/sales/'],
  },
];

export default function OutletsLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isActive = (tab: (typeof tabs)[number]) => {
    if (tab.exact) return pathname === tab.href;
    if (pathname === tab.href || pathname.startsWith(`${tab.href}/`)) return true;
    return (tab.also ?? []).some((prefix) => pathname.startsWith(prefix));
  };

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900">
      <div className="border-b border-stone-200 bg-white">
        <div className="w-full px-4 pt-6 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Outlets</h1>
            <Link href="/dashboard/orders" className="text-sm text-stone-600 hover:text-stone-900 hover:underline">
              Delivery orders
            </Link>
          </div>
          <nav aria-label="Outlet sections" className="-mb-px mt-4 flex gap-6 overflow-x-auto">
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
