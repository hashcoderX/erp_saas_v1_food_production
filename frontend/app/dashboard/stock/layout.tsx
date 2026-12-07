'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import axios from '@/lib/http';
import { supplierDirectoryEnabled } from '@/lib/flags';

const tabs = [
  { name: 'Overview', href: '/dashboard/stock', exact: true },
  { name: 'Goods in', href: '/dashboard/stock/goods-in' },
  { name: 'Inventory', href: '/dashboard/stock/inventory' },
  { name: 'Suppliers', href: '/dashboard/stock/suppliers' },
  ...(supplierDirectoryEnabled ? [{ name: 'Supplier directory', href: '/dashboard/stock/supplier-directory' }] : []),
  { name: 'Stock levels', href: '/dashboard/stock/levels' },
  { name: 'Transfers', href: '/dashboard/stock/transfers' },
  { name: 'Outlet returns', href: '/dashboard/stock/outlet-returns' },
  { name: 'Reports', href: '/dashboard/stock/reports' },
];

export default function StockLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  // Deliveries waiting for the store keeper, shown on the Goods in tab.
  const [waiting, setWaiting] = useState(0);
  // Returns from outlets not yet counted in, shown on the Outlet returns tab.
  const [returning, setReturning] = useState(0);
  useEffect(() => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    if (!token) return;
    let active = true;
    axios
      .get('/api/stock/goods-in', { headers: { Authorization: `Bearer ${token}` }, params: { status: 'pending' } })
      .then((res) => active && setWaiting(Number(res.data?.counts?.pending || 0)))
      .catch(() => {});
    axios
      .get('/api/stock/outlet-returns', { headers: { Authorization: `Bearer ${token}` }, params: { status: 'pending' } })
      .then((res) => active && setReturning(Number(res.data?.counts?.pending || 0)))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [pathname]);
  const isActive = (tab: (typeof tabs)[number]) =>
    tab.exact ? pathname === tab.href : pathname === tab.href || pathname.startsWith(`${tab.href}/`);

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900">
      <div className="border-b border-stone-200 bg-white">
        <div className="w-full px-4 pt-6 sm:px-6 lg:px-8">
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Stock</h1>
          <nav aria-label="Stock sections" className="-mb-px mt-4 flex gap-6 overflow-x-auto">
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
                  {tab.href === '/dashboard/stock/outlet-returns' && returning > 0 && (
                    <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 text-xs font-medium tabular-nums text-amber-800">{returning}</span>
                  )}
                  {tab.href === '/dashboard/stock/goods-in' && waiting > 0 && (
                    <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 text-xs font-medium tabular-nums text-amber-800">{waiting}</span>
                  )}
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
