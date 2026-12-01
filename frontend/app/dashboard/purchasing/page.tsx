'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import axios from '@/lib/http';
import { useRouter } from 'next/navigation';

export default function PurchasingPage() {
  const [stats, setStats] = useState({
    purchaseOrders: 0,
    suppliers: 0,
    inventoryItems: 0,
  });
  const [token, setToken] = useState('');
  const [widgetVisibility, setWidgetVisibility] = useState<Record<string, boolean>>({});
  const router = useRouter();

  // Widgets hidden earlier by a super admin stay hidden.
  const isWidgetVisible = (widgetKey: string) => widgetVisibility[widgetKey] !== false;

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) {
      router.push('/');
    } else {
      setToken(storedToken);
    }
  }, [router]);

  const fetchWidgetVisibility = useCallback(async (authToken: string) => {
    if (!authToken) return;
    try {
      const response = await axios.get('/api/dashboard/widgets/me', {
        headers: {
          Authorization: `Bearer ${authToken}`,
          Accept: 'application/json',
        },
      });
      setWidgetVisibility(response.data?.data?.widgets || {});
    } catch {
      setWidgetVisibility({});
    }
  }, []);

  const fetchStats = useCallback(async () => {
    if (!token) return;

    try {
      const [ordersRes, suppliersRes, inventoryRes] = await Promise.all([
        axios.get('/api/purchasing/purchase-orders', {
          headers: { Authorization: `Bearer ${token}` },
        }),
        axios.get('/api/stock/suppliers', {
          headers: { Authorization: `Bearer ${token}` },
          params: { per_page: 100 },
        }),
        axios.get('/api/stock/inventory', {
          headers: { Authorization: `Bearer ${token}` },
          params: { per_page: 100 },
        }),
      ]);

      const purchaseOrders = ordersRes.data?.data || ordersRes.data || [];
      const suppliers = suppliersRes.data?.success ? (suppliersRes.data?.data?.data || suppliersRes.data?.data || []) : [];
      const inventoryItems = inventoryRes.data?.success ? (inventoryRes.data?.data?.data || []) : [];

      setStats({
        purchaseOrders: purchaseOrders.length,
        suppliers: suppliers.length,
        inventoryItems: inventoryItems.length,
      });
    } catch (error) {
      console.error('Error fetching stats:', error);
      setStats({
        purchaseOrders: 0,
        suppliers: 0,
        inventoryItems: 0,
      });
    }
  }, [token]);

  useEffect(() => {
    if (!token) return;
    fetchStats();
    fetchWidgetVisibility(token);
  }, [token, fetchStats, fetchWidgetVisibility]);

  const sections = [
    {
      title: 'Purchase orders',
      description: 'Raise and track orders for raw materials, finished products and office assets.',
      href: '/dashboard/purchasing/purchase-orders',
      icon: '/icons/modules/purchasing.png',
    },
    {
      title: 'Goods received',
      description: 'Record deliveries against purchase orders, with quality checks and stock updates.',
      href: '/dashboard/purchasing/grn',
      icon: '/icons/modules/manage-stock.png',
    },
  ];

  const overview = [
    { label: 'Purchase orders', value: stats.purchaseOrders },
    { label: 'Suppliers', value: stats.suppliers },
    { label: 'Inventory items', value: stats.inventoryItems },
  ];

  return (
    <div className="space-y-8">
      {isWidgetVisible('purchasing-overview-card') && (
        <dl className="page-enter grid grid-cols-1 divide-y divide-stone-100 rounded-lg border border-stone-200 bg-white sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          {overview.map((stat) => (
            <div key={stat.label} className="px-5 py-4">
              <dt className="text-sm text-stone-500">{stat.label}</dt>
              <dd className="mt-1 text-3xl font-semibold tabular-nums tracking-tight text-stone-900">{stat.value}</dd>
            </div>
          ))}
        </dl>
      )}

      {isWidgetVisible('purchasing-sections-grid') && (
        <section aria-labelledby="purchasing-sections-heading">
          <h2 id="purchasing-sections-heading" className="text-sm font-medium text-stone-500">Sections</h2>
          <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {sections.map((section, index) => (
              <Link
                key={section.href}
                href={section.href}
                style={{ '--enter-delay': `${60 + index * 50}ms` } as React.CSSProperties}
                className="page-enter group flex items-start gap-4 rounded-lg border border-stone-200 bg-white p-5 transition-colors hover:border-stone-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
              >
                <img src={section.icon} alt="" aria-hidden="true" className="h-12 w-12 shrink-0 object-contain" draggable={false} />
                <div className="min-w-0 flex-1">
                  <h3 className="text-[15px] font-semibold text-stone-900">{section.title}</h3>
                  <p className="mt-0.5 text-sm leading-relaxed text-stone-500">{section.description}</p>
                </div>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" className="mt-1 h-4 w-4 shrink-0 text-stone-300 transition-transform group-hover:translate-x-0.5 group-hover:text-stone-500">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                </svg>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
