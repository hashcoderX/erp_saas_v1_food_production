'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import axios from '@/lib/http';
import { businessSummary, type OutletBusiness } from '@/lib/outletBusiness';

type OutletInfo = Partial<OutletBusiness> & {
  id: number;
  name: string;
  code: string;
};

type StockLine = {
  inventory_item_id: number;
  name: string;
  code: string;
  unit: string;
  available_quantity: number;
};

export default function OutletStorePage() {
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [outlet, setOutlet] = useState<OutletInfo | null>(null);
  const [stockLines, setStockLines] = useState<StockLine[]>([]);
  const [suppliedValue, setSuppliedValue] = useState(0);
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

        const [outletRes, stockRes] = await Promise.all([
          axios.get(`${API_URL}/api/outlets/${outletId}`, {
            headers: { Authorization: `Bearer ${token}` },
          }),
          axios.get(`${API_URL}/api/outlets/${outletId}/stock-report`, {
            headers: { Authorization: `Bearer ${token}` },
          }),
        ]);

        const outletData = outletRes.data?.data;
        const stocks = stockRes.data?.data?.stocks || [];

        setOutlet(outletData ? {
          id: outletData.id,
          name: outletData.name,
          code: outletData.code,
          business_model: outletData.business_model,
          franchise_discount: outletData.franchise_discount,
          payment_terms: outletData.payment_terms,
          credit_days: outletData.credit_days,
        } : null);
        setStockLines(stocks);
        setSuppliedValue(Number(stockRes.data?.data?.supplied_value || 0));
      } catch (error: any) {
        console.error('Error loading outlet store page:', error);
        setMessage(error?.response?.data?.message || 'Failed to load outlet store.');
        setOutlet(null);
        setStockLines([]);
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

  const totals = useMemo(() => {
    const totalQty = stockLines.reduce((sum, line) => sum + Number(line.available_quantity || 0), 0);
    return {
      itemCount: stockLines.length,
      totalQty,
    };
  }, [stockLines]);

  if (loading) {
    return <PageSkeleton />;
  }

  const isFranchise = outlet?.business_model === 'franchise';

  return (
    <div className="space-y-6">
      <div>
        <Link href="/dashboard/outlets/management" className="text-sm text-stone-500 hover:text-stone-800">
          ← All outlets
        </Link>
        <h2 className="mt-2 text-lg font-semibold text-stone-900">{outlet ? `${outlet.name} stock` : 'Outlet stock'}</h2>
        <p className="mt-1 text-sm text-stone-500">
          {outlet ? `${outlet.code} · ${businessSummary(outlet)}. ` : ''}What this outlet holds from transfers out of central inventory.
        </p>
      </div>

      {message && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{message}</div>
      )}

      <dl className={`grid grid-cols-1 divide-y divide-stone-100 rounded-lg border border-stone-200 bg-white sm:divide-x sm:divide-y-0 ${isFranchise ? 'sm:max-w-2xl sm:grid-cols-3' : 'sm:max-w-md sm:grid-cols-2'}`}>
        <div className="px-5 py-4">
          <dt className="text-sm text-stone-500">Items</dt>
          <dd className="mt-1 text-2xl font-semibold tabular-nums text-stone-900">{totals.itemCount}</dd>
        </div>
        <div className="px-5 py-4">
          <dt className="text-sm text-stone-500">Total quantity</dt>
          <dd className="mt-1 text-2xl font-semibold tabular-nums text-stone-900">{totals.totalQty.toFixed(2)}</dd>
        </div>
        {isFranchise && (
          <div className="px-5 py-4">
            <dt className="text-sm text-stone-500">Charged for stock</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums text-stone-900">
              {suppliedValue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </dd>
            <dd className="mt-0.5 text-xs text-stone-500">At {Number(outlet?.franchise_discount || 0)}% off selling price</dd>
          </div>
        )}
      </dl>

      <section className="rounded-lg border border-stone-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="bg-stone-50 text-left text-xs text-stone-500">
              <tr>
                <th className="px-4 py-3 font-medium">Item</th>
                <th className="px-4 py-3 font-medium">Code</th>
                <th className="px-4 py-3 font-medium">Unit</th>
                <th className="px-4 py-3 text-right font-medium">Available</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {stockLines.length === 0 ? (
                <tr>
                  <td colSpan={4} className="p-8 text-center text-stone-500">Nothing has been transferred to this outlet yet.</td>
                </tr>
              ) : (
                stockLines.map((line) => (
                  <tr key={line.inventory_item_id} className="hover:bg-stone-50">
                    <td className="px-4 py-3 text-stone-900">{line.name}</td>
                    <td className="px-4 py-3 text-stone-600">{line.code}</td>
                    <td className="px-4 py-3 text-stone-600">{line.unit || '—'}</td>
                    <td className="px-4 py-3 text-right font-medium tabular-nums text-stone-900">{Number(line.available_quantity || 0).toFixed(2)}</td>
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
