'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api } from './_lib/assets';

type Tab = { name: string; href: string; exact?: boolean; badge?: number };
type Area = 'overview' | 'assets' | 'liabilities' | 'valuation';

const ROOT = '/dashboard/assets';
const LIABILITY_ROOT = `${ROOT}/liabilities`;
const VALUATION_ROOT = `${ROOT}/valuation`;
const OVERVIEW = `${ROOT}/overview`;

const assetTabs: Tab[] = [
  { name: 'Asset register', href: ROOT, exact: true },
  { name: 'Categories', href: `${ROOT}/categories` },
  { name: 'Depreciation', href: `${ROOT}/depreciation` },
  { name: 'Revaluation', href: `${ROOT}/revaluation` },
  { name: 'Maintenance', href: `${ROOT}/maintenance` },
  { name: 'Transfers', href: `${ROOT}/transfers` },
  { name: 'Disposals', href: `${ROOT}/disposals` },
  { name: 'Verification', href: `${ROOT}/verification` },
  { name: 'Reports', href: `${ROOT}/reports` },
];

const valuationTabs: Tab[] = [
  { name: 'Dashboard', href: VALUATION_ROOT, exact: true },
  { name: 'Market adjustments', href: `${VALUATION_ROOT}/adjustments` },
  { name: 'Snapshots', href: `${VALUATION_ROOT}/snapshots` },
  { name: 'Reports & exports', href: `${VALUATION_ROOT}/reports` },
];

const areaOf = (pathname: string): Area => {
  if (pathname.startsWith(OVERVIEW)) return 'overview';
  if (pathname.startsWith(LIABILITY_ROOT)) return 'liabilities';
  if (pathname.startsWith(VALUATION_ROOT)) return 'valuation';
  return 'assets';
};

export default function AssetsLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const area = areaOf(pathname);
  const [overdueCount, setOverdueCount] = useState(0);

  // Overdue liability instalments are flagged from every page in this section.
  useEffect(() => {
    let active = true;
    api
      .get('/api/liabilities/alerts', { days: 7 })
      .then((res) => {
        if (active) setOverdueCount(Number(res?.data?.overdue_count || 0));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [pathname]);

  const liabilityTabs: Tab[] = [
    { name: 'Register', href: LIABILITY_ROOT, exact: true },
    { name: 'Due & overdue', href: `${LIABILITY_ROOT}/overdue`, badge: overdueCount },
    { name: 'Payments', href: `${LIABILITY_ROOT}/payments` },
    { name: 'Reports', href: `${LIABILITY_ROOT}/reports` },
  ];

  const tabs = area === 'assets' ? assetTabs : area === 'liabilities' ? liabilityTabs : area === 'valuation' ? valuationTabs : [];

  const isActive = (tab: Tab) => {
    if (tab.exact) {
      // Detail pages (/…/123) belong to the register tab.
      const detail = new RegExp(`^${tab.href.replace(/\//g, '\\/')}\\/\\d+`);
      return pathname === tab.href || detail.test(pathname);
    }
    return pathname === tab.href || pathname.startsWith(`${tab.href}/`);
  };

  const areas: { key: Area; label: string; href: string; dot?: boolean }[] = [
    { key: 'overview', label: 'Overview', href: OVERVIEW },
    { key: 'assets', label: 'Assets', href: ROOT },
    { key: 'liabilities', label: 'Liabilities', href: LIABILITY_ROOT, dot: overdueCount > 0 },
    { key: 'valuation', label: 'Company valuation', href: VALUATION_ROOT },
  ];

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900">
      <div className="border-b border-stone-200 bg-white">
        <div className="w-full px-4 pt-6 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Assets &amp; liabilities</h1>
            <div className="inline-flex max-w-full overflow-x-auto rounded-md border border-stone-200 bg-stone-50 p-0.5 text-sm" role="tablist" aria-label="Choose area">
              {areas.map((a) => (
                <Link
                  key={a.key}
                  href={a.href}
                  role="tab"
                  aria-selected={area === a.key}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded px-3 py-1.5 font-medium sm:px-4 ${
                    area === a.key ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-500 hover:text-stone-800'
                  }`}
                >
                  {a.label}
                  {a.dot && <span className="h-1.5 w-1.5 rounded-full bg-rose-600" aria-label={`${overdueCount} overdue`} />}
                </Link>
              ))}
            </div>
          </div>
          {tabs.length > 0 ? (
            <nav aria-label="Section pages" className="-mb-px mt-4 flex gap-6 overflow-x-auto">
              {tabs.map((tab) => {
                const active = isActive(tab);
                return (
                  <Link
                    key={tab.href}
                    href={tab.href}
                    aria-current={active ? 'page' : undefined}
                    className={`inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 pb-3 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 ${
                      active
                        ? 'border-stone-900 font-medium text-stone-900'
                        : 'border-transparent text-stone-500 hover:border-stone-300 hover:text-stone-800'
                    }`}
                  >
                    {tab.name}
                    {!!tab.badge && <span className="rounded-full bg-rose-600 px-1.5 py-px text-[11px] font-semibold leading-4 text-white">{tab.badge}</span>}
                  </Link>
                );
              })}
            </nav>
          ) : (
            <div className="h-4" />
          )}
        </div>
      </div>

      <div className="w-full px-4 py-6 sm:px-6 lg:px-8">{children}</div>
    </div>
  );
}
