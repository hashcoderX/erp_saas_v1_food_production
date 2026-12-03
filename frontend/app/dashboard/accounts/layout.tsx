'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const tabs = [
  { name: 'Overview', href: '/dashboard/accounts', exact: true },
  { name: 'Main accounts', href: '/dashboard/accounts/main-account' },
  { name: 'Cash book', href: '/dashboard/accounts/cash-book' },
  { name: 'Cheques', href: '/dashboard/accounts/cheque-registry' },
  { name: 'Bank reconciliation', href: '/dashboard/accounts/bank-reconciliation' },
  { name: 'General ledger', href: '/dashboard/accounts/ledger' },
  { name: 'GRN payments', href: '/dashboard/accounts/grn-payments' },
  { name: 'Advances', href: '/dashboard/accounts/advance-payments' },
  { name: 'Petty cash', href: '/dashboard/accounts/petty-cash' },
  { name: 'Delivery cash', href: '/dashboard/accounts/delivery-cash' },
];

export default function AccountsLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isActive = (tab: (typeof tabs)[number]) =>
    tab.exact ? pathname === tab.href : pathname === tab.href || pathname.startsWith(`${tab.href}/`);

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900">
      <div className="border-b border-stone-200 bg-white">
        <div className="w-full px-4 pt-6 sm:px-6 lg:px-8">
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Accounts</h1>
          <nav aria-label="Accounts sections" className="-mb-px mt-4 flex gap-6 overflow-x-auto">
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

      <div className="w-full px-4 py-6 sm:px-6 lg:px-8">{children}</div>
    </div>
  );
}
