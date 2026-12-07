'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import axios from '@/lib/http';
import { useRouter } from 'next/navigation';
import OutletDetailModal from './_components/OutletDetailModal';

interface Outlet {
  id: number;
  name: string;
  code: string;
  status: 'active' | 'inactive';
  business_model?: string | null;
  manager_name?: string | null;
  user?: {
    id: number;
    name: string;
    email: string;
  } | null;
}

export default function OutletsPage() {
  const [token, setToken] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [outlets, setOutlets] = useState<Outlet[]>([]);
  const [selected, setSelected] = useState<Outlet | null>(null);
  const router = useRouter();

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) {
      router.push('/');
    } else {
      setToken(storedToken);
    }
  }, [router]);

  useEffect(() => {
    if (token) {
      fetchStats();
    }
  }, [token]);

  const fetchStats = async () => {
    try {
      const response = await axios.get('/api/outlets', {
        headers: { Authorization: `Bearer ${token}` },
        params: { per_page: 100 }
      });

      const outletRows: Outlet[] = response.data.success ? (response.data.data.data || response.data.data || []) : [];
      setOutlets(outletRows);
    } catch (error) {
      console.error('Error fetching outlet stats:', error);
      setOutlets([]);
    } finally {
      setLoaded(true);
    }
  };

  const activeCount = outlets.filter((outlet) => outlet.status === 'active').length;
  const withLogin = outlets.filter((outlet) => outlet.user?.email).length;
  const stats = [
    { label: 'Outlets', value: outlets.length, note: 'on record' },
    { label: 'Active', value: activeCount, note: `${outlets.length - activeCount} inactive` },
    { label: 'With a login', value: withLogin, note: 'outlet user linked' },
  ];

  return (
    <div className="space-y-6">
      <dl className="grid grid-cols-1 divide-y divide-stone-100 rounded-lg border border-stone-200 bg-white sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        {stats.map((stat) => (
          <div key={stat.label} className="px-5 py-4">
            <dt className="text-sm text-stone-500">{stat.label}</dt>
            <dd className="mt-1 text-3xl font-semibold tabular-nums tracking-tight text-stone-900">{loaded ? stat.value : '–'}</dd>
            <dd className="mt-0.5 text-xs text-stone-500">{loaded ? stat.note : ''}</dd>
          </div>
        ))}
      </dl>

      <section className="rounded-lg border border-stone-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 px-5 py-4">
          <div>
            <h2 className="font-semibold text-stone-900">Outlets</h2>
            <p className="mt-0.5 text-sm text-stone-500">Click an outlet to see its business, stock, expenses and returns.</p>
          </div>
          <Link
            href="/dashboard/outlets/management"
            className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm text-stone-700 hover:bg-stone-50"
          >
            Manage outlets
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="bg-stone-50 text-left text-xs text-stone-500">
              <tr>
                <th className="px-4 py-3 font-medium">Outlet</th>
                <th className="px-4 py-3 font-medium">Code</th>
                <th className="px-4 py-3 font-medium">Type</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {!loaded ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-stone-500">Loading…</td>
                </tr>
              ) : outlets.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-stone-500">
                    No outlets yet.{' '}
                    <Link href="/dashboard/outlets/management" className="text-emerald-700 hover:underline">Add the first one</Link>.
                  </td>
                </tr>
              ) : (
                outlets.map((outlet) => (
                  <tr key={outlet.id} className="cursor-pointer hover:bg-stone-50" onClick={() => setSelected(outlet)}>
                    <td className="px-4 py-3">
                      <button type="button" onClick={(e) => { e.stopPropagation(); setSelected(outlet); }} className="text-left font-medium text-stone-900 hover:underline">
                        {outlet.name}
                      </button>
                      {outlet.manager_name && <div className="text-xs text-stone-500">{outlet.manager_name}</div>}
                    </td>
                    <td className="px-4 py-3 text-stone-600">{outlet.code}</td>
                    <td className="px-4 py-3 text-stone-600">{outlet.business_model === 'franchise' ? 'Franchise' : 'Company owned'}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center gap-1.5 text-xs ${outlet.status === 'active' ? 'text-emerald-700' : 'text-stone-500'}`}>
                        <span className={`h-1.5 w-1.5 rounded-full ${outlet.status === 'active' ? 'bg-emerald-500' : 'bg-stone-400'}`} />
                        {outlet.status === 'active' ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setSelected(outlet); }}
                        className="text-sm text-emerald-700 hover:underline"
                      >
                        View details
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {selected && token && (
        <OutletDetailModal outletId={selected.id} outletName={selected.name} token={token} onClose={() => setSelected(null)} />
      )}
    </div>
  );
}
