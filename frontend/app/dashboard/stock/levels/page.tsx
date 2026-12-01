'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import axios from '@/lib/http';

interface StockItem {
  id: number;
  name: string;
  code: string;
  type: 'raw_material' | 'finished_good';
  unit: string;
  current_stock: number;
  minimum_stock: number;
  maximum_stock: number | null;
  status: 'active' | 'inactive';
}

type SuperAdminModalMode = 'apply' | 'restore' | 'unlock';
type WidgetVisibilityChange = { widget_key: string; is_visible: boolean };

const stockLevelsWidgetItems = [
  { id: 'stock-levels-hero-card', name: 'Stock Levels Hero Card' },
  { id: 'stock-levels-refresh-button', name: 'Stock Levels Refresh Button' },
  { id: 'stock-levels-table-card', name: 'Stock Levels Table Card' },
  { id: 'stock-levels-table-headings', name: 'Stock Levels Table Headings' },
];

export default function StockLevels() {
  const [token, setToken] = useState('');
  const [items, setItems] = useState<StockItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [widgetVisibility, setWidgetVisibility] = useState<Record<string, boolean>>({});
  const [widgetControlsLocked, setWidgetControlsLocked] = useState(false);
  const [showSuperAdminConfirmModal, setShowSuperAdminConfirmModal] = useState(false);
  const [superAdminModalMode, setSuperAdminModalMode] = useState<SuperAdminModalMode>('apply');
  const [pendingWidgetChanges, setPendingWidgetChanges] = useState<WidgetVisibilityChange[]>([]);
  const [widgetVisibilitySnapshot, setWidgetVisibilitySnapshot] = useState<Record<string, boolean> | null>(null);
  const [superAdminEmail, setSuperAdminEmail] = useState('');
  const [superAdminPassword, setSuperAdminPassword] = useState('');
  const [superAdminConfirmLoading, setSuperAdminConfirmLoading] = useState(false);
  const [restoreWidgetListVisible, setRestoreWidgetListVisible] = useState(false);
  const [restoreWidgetLoadingKey, setRestoreWidgetLoadingKey] = useState<string | null>(null);
  const router = useRouter();
  const isWidgetVisible = (widgetKey: string) => widgetVisibility[widgetKey] !== false;
  const hiddenWidgetCount = stockLevelsWidgetItems.filter((item) => widgetVisibility[item.id] === false).length;

  const fetchWidgetVisibility = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;
    try {
      const response = await axios.get('/api/dashboard/widgets/me', {
        headers: { Authorization: `Bearer ${tokenToUse}`, Accept: 'application/json' },
      });
      setWidgetVisibility(response.data?.data?.widgets || {});
      setWidgetControlsLocked(Boolean(response.data?.data?.widget_controls_locked));
    } catch {
      setWidgetVisibility({});
      setWidgetControlsLocked(false);
    }
  };

  const stageWidgetVisibilityChange = (widgetKey: string, isVisible: boolean) => {
    if (widgetControlsLocked) return;
    setWidgetVisibilitySnapshot((prev) => prev ?? widgetVisibility);
    setWidgetVisibility((prev) => ({ ...prev, [widgetKey]: isVisible }));
    setPendingWidgetChanges((prev) => {
      const remaining = prev.filter((entry) => entry.widget_key !== widgetKey);
      return [...remaining, { widget_key: widgetKey, is_visible: isVisible }];
    });
  };

  const rollbackPendingWidgetChanges = () => {
    if (widgetVisibilitySnapshot) setWidgetVisibility(widgetVisibilitySnapshot);
    setPendingWidgetChanges([]);
    setWidgetVisibilitySnapshot(null);
    setShowSuperAdminConfirmModal(false);
    setSuperAdminModalMode('apply');
    setRestoreWidgetListVisible(false);
    setRestoreWidgetLoadingKey(null);
    setSuperAdminEmail('');
    setSuperAdminPassword('');
  };

  const openSuperAdminConfirmation = (changes: WidgetVisibilityChange[] = [], mode: SuperAdminModalMode = 'apply') => {
    if (mode !== 'unlock' && !changes.length) return;
    setSuperAdminModalMode(mode);
    setPendingWidgetChanges(changes);
    setRestoreWidgetListVisible(false);
    setRestoreWidgetLoadingKey(null);
    setSuperAdminEmail('');
    setSuperAdminPassword('');
    setShowSuperAdminConfirmModal(true);
  };

  const applyWidgetVisibilityChanges = async () => {
    if (superAdminModalMode !== 'apply' || !pendingWidgetChanges.length || !token) return;
    if (!superAdminEmail.trim() || !superAdminPassword) return;
    try {
      setSuperAdminConfirmLoading(true);
      for (const change of pendingWidgetChanges) {
        await axios.put('/api/dashboard/widgets/me', {
          widget_key: change.widget_key,
          is_visible: change.is_visible,
          super_admin_email: superAdminEmail.trim(),
          super_admin_password: superAdminPassword,
          lock_widget_controls: true,
        }, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
      }
      setWidgetControlsLocked(true);
      setShowSuperAdminConfirmModal(false);
      setPendingWidgetChanges([]);
      setWidgetVisibilitySnapshot(null);
    } finally {
      setSuperAdminConfirmLoading(false);
    }
  };

  const showRestoreWidgetList = () => {
    const hiddenKeys = stockLevelsWidgetItems.map((item) => item.id).filter((key) => widgetVisibility[key] === false);
    if (!hiddenKeys.length) return;
    openSuperAdminConfirmation(hiddenKeys.map((key) => ({ widget_key: key, is_visible: true })), 'restore');
    setRestoreWidgetListVisible(true);
  };

  const restoreHiddenWidgetOneByOne = async (widgetKey: string) => {
    if (!token || !superAdminEmail.trim() || !superAdminPassword) return;
    try {
      setRestoreWidgetLoadingKey(widgetKey);
      await axios.put('/api/dashboard/widgets/me', {
        widget_key: widgetKey,
        is_visible: true,
        super_admin_email: superAdminEmail.trim(),
        super_admin_password: superAdminPassword,
        lock_widget_controls: false,
      }, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
      setWidgetVisibility((prev) => ({ ...prev, [widgetKey]: true }));
    } finally {
      setRestoreWidgetLoadingKey(null);
    }
  };

  const openUnlockWidgetsAfterFix = () => openSuperAdminConfirmation([], 'unlock');

  const unlockWidgetControls = async () => {
    if (!token || !superAdminEmail.trim() || !superAdminPassword) return;
    const fallbackWidgetKey = stockLevelsWidgetItems[0]?.id || 'stock-levels-hero-card';
    try {
      setSuperAdminConfirmLoading(true);
      await axios.put('/api/dashboard/widgets/me', {
        widget_key: fallbackWidgetKey,
        is_visible: isWidgetVisible(fallbackWidgetKey),
        super_admin_email: superAdminEmail.trim(),
        super_admin_password: superAdminPassword,
        lock_widget_controls: false,
      }, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
      setWidgetControlsLocked(false);
      setShowSuperAdminConfirmModal(false);
      setPendingWidgetChanges([]);
      setWidgetVisibilitySnapshot(null);
    } finally {
      setSuperAdminConfirmLoading(false);
    }
  };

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
      fetchStockItems();
      fetchWidgetVisibility(token);
    }
  }, [token]);

  const fetchStockItems = async () => {
    try {
      setLoading(true);
      const response = await axios.get('/api/stock/inventory', {
        headers: { Authorization: `Bearer ${token}` },
        params: { per_page: 2000 },
      });

      if (response.data.success) {
        const rows = response.data.data?.data || response.data.data || [];
        const normalized = rows.map((item: Record<string, unknown>) => ({
          ...item,
          current_stock: Number(item.current_stock) || 0,
          minimum_stock: Number(item.minimum_stock) || 0,
          maximum_stock: item.maximum_stock !== null ? Number(item.maximum_stock) || 0 : null,
        }));
        setItems(normalized);
      } else {
        setItems([]);
      }
    } catch (error) {
      console.error('Error fetching stock levels:', error);
      setItems([]);
    } finally {
      setLoading(false);
    }
  };

  const getStockStatus = (item: StockItem) => {
    if (item.current_stock <= 0) {
      return { key: 'out', label: 'Out of Stock', color: 'border-red-200 bg-red-100 text-red-700' };
    }
    if (item.current_stock <= item.minimum_stock) {
      return { key: 'low', label: 'Low Stock', color: 'border-amber-200 bg-amber-100 text-amber-700' };
    }
    if (item.maximum_stock && item.current_stock > item.maximum_stock) {
      return { key: 'over', label: 'Overstock', color: 'border-blue-200 bg-blue-100 text-blue-700' };
    }
    return { key: 'healthy', label: 'Healthy', color: 'border-emerald-200 bg-emerald-100 text-emerald-700' };
  };

  const totalTracked = items.length;
  const lowStockCount = items.filter((item) => getStockStatus(item).key === 'low').length;
  const healthyCount = items.filter((item) => getStockStatus(item).key === 'healthy').length;
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const startIndex = (safeCurrentPage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, items.length);
  const paginatedItems = items.slice(startIndex, endIndex);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  if (!token) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <PageSkeleton />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {isWidgetVisible('stock-levels-hero-card') && <div className="page-enter space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-stone-900">Stock Levels</h2>
            <p className="mt-0.5 max-w-2xl text-sm text-stone-500">Monitor current stock levels, identify shortages early, and prepare restocking decisions with confidence.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            
            {!widgetControlsLocked && <button type="button" onClick={() => stageWidgetVisibilityChange('stock-levels-hero-card', false)} className="inline-flex h-7 w-7 items-center justify-center rounded-md text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700" aria-label="Hide header" title="Hide">×</button>}
          </div>
        </div>
        <dl className="grid grid-cols-1 divide-y divide-stone-100 rounded-lg border border-stone-200 bg-white sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <div className="px-5 py-4">
            <dt className="text-sm text-stone-500">Total Tracked</dt>
            <dd className="mt-1 text-3xl font-semibold tabular-nums tracking-tight text-stone-900">{totalTracked}</dd>
            <dd className="mt-0.5 text-xs text-stone-500">Connected from live inventory records</dd>
          </div>
          <div className="px-5 py-4">
            <dt className="text-sm text-stone-500">Low Stock</dt>
            <dd className="mt-1 text-3xl font-semibold tabular-nums tracking-tight text-stone-900">{lowStockCount}</dd>
            <dd className="mt-0.5 text-xs text-stone-500">Below reorder threshold</dd>
          </div>
          <div className="px-5 py-4">
            <dt className="text-sm text-stone-500">Healthy</dt>
            <dd className="mt-1 text-3xl font-semibold tabular-nums tracking-tight text-stone-900">{healthyCount}</dd>
            <dd className="mt-0.5 text-xs text-stone-500">Within target range</dd>
          </div>
        </dl>
      </div>}

      {isWidgetVisible('stock-levels-table-card') && <div className="overflow-hidden rounded-lg border border-stone-200 bg-white">
        <div className="border-b border-stone-100 px-5 py-3.5">
          <h4 className="text-base font-semibold text-stone-900">Stock Monitoring Grid</h4>
        </div>

        <div className="p-6 sm:p-8">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-lg border border-stone-200 bg-stone-50 p-4">
              <p className="text-xs font-semibold text-stone-700">Filter</p>
              <p className="mt-2 text-sm text-stone-600">Store Type: All</p>
            </div>
            <div className="rounded-lg border border-stone-200 bg-stone-50 p-4">
              <p className="text-xs font-semibold text-stone-700">Threshold</p>
              <p className="mt-2 text-sm text-stone-600">Reorder Alert: Enabled</p>
            </div>
            <div className="rounded-lg border border-stone-200 bg-stone-50 p-4">
              <p className="text-xs font-semibold text-stone-700">Refresh</p>
              {isWidgetVisible('stock-levels-refresh-button') && <button
                onClick={fetchStockItems}
                className="mt-2 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-sm font-semibold text-stone-800 transition hover:bg-stone-50"
              >
                Refresh Data
              </button>}
              {!widgetControlsLocked && isWidgetVisible('stock-levels-refresh-button') && <button type="button" onClick={() => stageWidgetVisibilityChange('stock-levels-refresh-button', false)} className="ml-2 mt-2 rounded-md px-1.5 py-0.5 text-sm text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Hide" title="Hide">×</button>}
            </div>
          </div>

          <div className="mt-6 overflow-hidden rounded-lg border border-stone-200 bg-white">
            {loading ? (
              <div className="flex justify-center py-12">
                <PageSkeleton compact />
              </div>
            ) : items.length === 0 ? (
              <div className="py-16 text-center">
                <p className="text-base font-semibold text-stone-700">No stock level records yet</p>
                <p className="mt-2 text-sm text-stone-500">Inventory items will appear here automatically.</p>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-stone-200">
                    {isWidgetVisible('stock-levels-table-headings') && <thead className="bg-stone-100/80">
                      <tr>
                        <th className="px-4 py-3 text-left text-xs font-semibold text-stone-500">Item</th>
                        <th className="px-4 py-3 text-left text-xs font-semibold text-stone-500">Store</th>
                        <th className="px-4 py-3 text-left text-xs font-semibold text-stone-500">Current</th>
                        <th className="px-4 py-3 text-left text-xs font-semibold text-stone-500">Minimum</th>
                        <th className="px-4 py-3 text-left text-xs font-semibold text-stone-500">Status</th>
                      </tr>
                    </thead>}
                    <tbody className="divide-y divide-stone-200 bg-white">
                      {paginatedItems.map((item) => {
                        const stockMeta = getStockStatus(item);
                        return (
                          <tr key={item.id} className="transition hover:bg-stone-50">
                            <td className="px-4 py-3.5 text-sm text-stone-700">
                              <p className="font-semibold text-stone-900">{item.name}</p>
                              <p className="text-xs text-stone-500">{item.code}</p>
                            </td>
                            <td className="px-4 py-3.5 text-sm text-stone-700">
                              {item.type === 'raw_material' ? 'Raw Material' : 'Finished Good'}
                            </td>
                            <td className="px-4 py-3.5 text-sm text-stone-700">
                              {item.current_stock.toFixed(2)} {item.unit}
                            </td>
                            <td className="px-4 py-3.5 text-sm text-stone-700">
                              {item.minimum_stock.toFixed(2)} {item.unit}
                            </td>
                            <td className="px-4 py-3.5 text-sm">
                              <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${stockMeta.color}`}>
                                {stockMeta.label}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-col gap-3 border-t border-stone-200 bg-stone-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm text-stone-600">
                    Showing {items.length === 0 ? 0 : startIndex + 1} to {endIndex} of {items.length} records
                  </p>
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-center gap-2">
                      <label className="text-xs font-semibold text-stone-500">Rows</label>
                      <select
                        value={pageSize}
                        onChange={(e) => {
                          setPageSize(Number(e.target.value));
                          setCurrentPage(1);
                        }}
                        className="rounded-lg border border-stone-200 bg-white px-2 py-1.5 text-sm text-stone-700"
                      >
                        <option value={10}>10</option>
                        <option value={25}>25</option>
                        <option value={50}>50</option>
                        <option value={100}>100</option>
                      </select>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                        disabled={safeCurrentPage <= 1}
                        className="rounded-full border border-stone-200 bg-white px-3.5 py-1.5 text-sm font-semibold text-stone-800 transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Previous
                      </button>
                      <span className="text-sm font-semibold text-stone-700">Page {safeCurrentPage} of {totalPages}</span>
                      <button
                        onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                        disabled={safeCurrentPage >= totalPages}
                        className="rounded-full border border-stone-200 bg-white px-3.5 py-1.5 text-sm font-semibold text-stone-800 transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
        {!widgetControlsLocked && <div className="px-5 pb-4 sm:px-6"><button type="button" onClick={() => stageWidgetVisibilityChange('stock-levels-table-card', false)} className="rounded-md px-1.5 py-0.5 text-sm text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Hide" title="Hide">×</button></div>}
      </div>}

      {showSuperAdminConfirmModal && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-stone-900/50 p-4"><div className="w-full max-w-lg rounded-xl bg-white shadow-xl"><div className="border-b border-stone-200 px-5 py-4"><h3 className="text-base font-semibold text-stone-900">{superAdminModalMode === 'unlock' ? 'Unlock Widget Controls' : superAdminModalMode === 'restore' ? 'Restore Hidden Widgets' : 'Fix Widget Visibility'}</h3></div><div className="space-y-4 px-5 py-4"><div className="grid gap-3 md:grid-cols-2"><input type="email" value={superAdminEmail} onChange={(e) => setSuperAdminEmail(e.target.value)} placeholder="Super Admin Email" className="rounded-lg border border-stone-300 p-2 text-sm text-stone-900" /><input type="password" value={superAdminPassword} onChange={(e) => setSuperAdminPassword(e.target.value)} placeholder="Super Admin Password" className="rounded-lg border border-stone-300 p-2 text-sm text-stone-900" /></div>{superAdminModalMode === 'restore' && restoreWidgetListVisible && <div className="max-h-48 space-y-2 overflow-y-auto rounded-lg border border-stone-200 p-3">{stockLevelsWidgetItems.filter((item) => widgetVisibility[item.id] === false).map((item) => <div key={item.id} className="flex items-center justify-between gap-2 rounded-md border border-stone-200 px-3 py-2"><span className="text-sm text-stone-700">{item.name}</span><button type="button" onClick={() => restoreHiddenWidgetOneByOne(item.id)} disabled={restoreWidgetLoadingKey === item.id} className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white disabled:opacity-60">{restoreWidgetLoadingKey === item.id ? 'Restoring...' : 'Restore'}</button></div>)}</div>}</div><div className="flex flex-wrap items-center justify-end gap-2 border-t border-stone-200 px-5 py-4"><button type="button" onClick={rollbackPendingWidgetChanges} className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50" disabled={superAdminConfirmLoading}>Cancel</button>{superAdminModalMode === 'restore' && <button type="button" onClick={showRestoreWidgetList} className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50" disabled={superAdminConfirmLoading}>Show Hidden Widgets</button>}<button type="button" onClick={superAdminModalMode === 'unlock' ? unlockWidgetControls : applyWidgetVisibilityChanges} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" disabled={superAdminConfirmLoading}>{superAdminConfirmLoading ? 'Processing...' : superAdminModalMode === 'unlock' ? 'Unlock Widgets' : superAdminModalMode === 'restore' ? 'Confirm Restore' : 'Confirm and Fix'}</button></div></div></div>}
    </div>
  );
}