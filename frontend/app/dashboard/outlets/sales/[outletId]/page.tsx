'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import axios from '@/lib/http';

type OutletInfo = {
  id: number;
  name: string;
  code: string;
};

type ItemWiseRow = {
  inventory_item_id: number;
  item_code: string;
  item_name: string;
  unit: string;
  total_qty: number;
  total_amount: number;
};

type SaleRow = {
  id: number;
  sale_number: string;
  sale_date: string;
  customer_name: string | null;
  total_quantity: number;
  total_amount: number;
};

export default function OutletSalesPage() {
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [outlet, setOutlet] = useState<OutletInfo | null>(null);
  const [totals, setTotals] = useState({ total_sales: 0, total_quantity: 0, total_amount: 0 });
  const [itemWise, setItemWise] = useState<ItemWiseRow[]>([]);
  const [sales, setSales] = useState<SaleRow[]>([]);
  const [message, setMessage] = useState('');

  const router = useRouter();
  const params = useParams<{ outletId: string }>();
  const outletId = params?.outletId;
  const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000';

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) {
      router.push('/');
      return;
    }

    setToken(storedToken);
  }, [router]);

  useEffect(() => {
    if (!token || !outletId) return;

    const load = async () => {
      try {
        setLoading(true);
        setMessage('');

        const res = await axios.get(`${API_URL}/api/outlet-pos/outlets/${outletId}/sales-report`, {
          headers: { Authorization: `Bearer ${token}` },
        });

        const data = res.data?.data || {};
        setOutlet(data?.outlet || null);
        setTotals(data?.totals || { total_sales: 0, total_quantity: 0, total_amount: 0 });
        setItemWise(data?.item_wise || []);
        setSales(data?.sales || []);
      } catch (error: any) {
        console.error('Error loading outlet sales page:', error);
        setMessage(error?.response?.data?.message || 'Failed to load outlet sales records.');
        setOutlet(null);
        setTotals({ total_sales: 0, total_quantity: 0, total_amount: 0 });
        setItemWise([]);
        setSales([]);
        if (error?.response?.status === 401) {
          localStorage.removeItem('token');
          router.push('/');
        }
      } finally {
        setLoading(false);
      }
    };

    load();
  }, [token, outletId, API_URL, router]);

  const topItems = useMemo(() => itemWise.slice(0, 5), [itemWise]);

  if (loading) {
    return <PageSkeleton />;
  }

  const thCls = 'px-4 py-3 font-medium';
  const stats = [
    { label: 'Sales', value: String(Number(totals.total_sales || 0)) },
    { label: 'Quantity sold', value: Number(totals.total_quantity || 0).toFixed(2) },
    { label: 'Amount', value: Number(totals.total_amount || 0).toFixed(2) },
  ];

  return (
    <div className="space-y-6">
      <div>
        <Link href="/dashboard/outlets/management" className="text-sm text-stone-500 hover:text-stone-800">
          ← All outlets
        </Link>
        <h2 className="mt-2 text-lg font-semibold text-stone-900">{outlet ? `${outlet.name} sales` : 'Outlet sales'}</h2>
        <p className="mt-1 text-sm text-stone-500">
          {outlet ? `${outlet.code} · ` : ''}Every sale recorded at this outlet, by item and by bill.
        </p>
      </div>

      {message && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{message}</div>
      )}

      <dl className="grid grid-cols-1 divide-y divide-stone-100 rounded-lg border border-stone-200 bg-white sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        {stats.map((stat) => (
          <div key={stat.label} className="px-5 py-4">
            <dt className="text-sm text-stone-500">{stat.label}</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums text-stone-900">{stat.value}</dd>
          </div>
        ))}
      </dl>

      {topItems.length > 0 && (
        <p className="text-sm text-stone-600">
          <span className="text-stone-500">Best sellers:</span>{' '}
          {topItems.map((line) => `${line.item_name} (${Number(line.total_qty || 0).toFixed(2)})`).join(', ')}
        </p>
      )}

      <section className="rounded-lg border border-stone-200 bg-white shadow-sm">
        <h3 className="border-b border-stone-200 px-5 py-4 font-semibold text-stone-900">By item</h3>
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="bg-stone-50 text-left text-xs text-stone-500">
              <tr>
                <th className={thCls}>Item</th>
                <th className={thCls}>Code</th>
                <th className={thCls}>Unit</th>
                <th className={`${thCls} text-right`}>Quantity</th>
                <th className={`${thCls} text-right`}>Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {itemWise.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-stone-500">No sales yet.</td>
                </tr>
              ) : (
                itemWise.map((line) => (
                  <tr key={`${line.inventory_item_id}-${line.item_code}`} className="hover:bg-stone-50">
                    <td className="px-4 py-3 text-stone-900">{line.item_name}</td>
                    <td className="px-4 py-3 text-stone-600">{line.item_code}</td>
                    <td className="px-4 py-3 text-stone-600">{line.unit || '—'}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-stone-900">{Number(line.total_qty || 0).toFixed(2)}</td>
                    <td className="px-4 py-3 text-right font-medium tabular-nums text-stone-900">{Number(line.total_amount || 0).toFixed(2)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-lg border border-stone-200 bg-white shadow-sm">
        <h3 className="border-b border-stone-200 px-5 py-4 font-semibold text-stone-900">Bills</h3>
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="bg-stone-50 text-left text-xs text-stone-500">
              <tr>
                <th className={thCls}>Sale no.</th>
                <th className={thCls}>Date</th>
                <th className={thCls}>Customer</th>
                <th className={`${thCls} text-right`}>Quantity</th>
                <th className={`${thCls} text-right`}>Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {sales.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-stone-500">No bills yet.</td>
                </tr>
              ) : (
                sales.map((record) => (
                  <tr key={record.id} className="hover:bg-stone-50">
                    <td className="px-4 py-3 font-medium text-stone-900">{record.sale_number}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-stone-600">{new Date(record.sale_date).toLocaleString()}</td>
                    <td className="px-4 py-3 text-stone-600">{record.customer_name || '—'}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-stone-900">{Number(record.total_quantity || 0).toFixed(2)}</td>
                    <td className="px-4 py-3 text-right font-medium tabular-nums text-stone-900">{Number(record.total_amount || 0).toFixed(2)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
