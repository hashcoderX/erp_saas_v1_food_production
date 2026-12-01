'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import axios from '@/lib/http';

interface DashboardSummarySnapshot {
  totalItems: number;
  lowStockItems: number;
  totalSuppliers: number;
  outOfStockItems: number;
  cachedAt: number;
}

type SuperAdminModalMode = 'apply' | 'restore' | 'unlock';
type WidgetVisibilityChange = { widget_key: string; is_visible: boolean };

const STOCK_DASHBOARD_CACHE_KEY = 'stock-dashboard-summary-v1';
const STOCK_DASHBOARD_CACHE_TTL_MS = 5 * 60 * 1000;

const stockWidgetItems = [
  { id: 'stock-dashboard-hero-card', name: 'Stock Hero Card' },
  { id: 'stock-dashboard-hero-action-button', name: 'Stock Hero Action Button' },
  { id: 'stock-dashboard-stats-section', name: 'Stock Stats Section' },
  { id: 'stock-dashboard-stat-total-items', name: 'Stock Total Items Card' },
  { id: 'stock-dashboard-stat-low-stock-items', name: 'Stock Low Stock Card' },
  { id: 'stock-dashboard-stat-total-suppliers', name: 'Stock Total Suppliers Card' },
  { id: 'stock-dashboard-stat-out-of-stock-items', name: 'Stock Out Of Stock Card' },
  { id: 'stock-dashboard-quick-actions-card', name: 'Stock Quick Actions Card' },
  { id: 'stock-dashboard-quick-action-inventory', name: 'Stock Quick Action Inventory' },
  { id: 'stock-dashboard-quick-action-suppliers', name: 'Stock Quick Action Suppliers' },
  { id: 'stock-dashboard-quick-action-levels', name: 'Stock Quick Action Levels' },
  { id: 'stock-dashboard-quick-action-reports', name: 'Stock Quick Action Reports' },
  { id: 'stock-dashboard-quick-action-transfers', name: 'Stock Quick Action Transfers' },
  { id: 'stock-dashboard-recent-activity-card', name: 'Stock Recent Activity Card' },
];

const quickActions = [
  { key: 'stock-dashboard-quick-action-goods-in', href: '/dashboard/stock/goods-in', icon: '/icons/modules/manage-stock.png', title: 'Goods in', subtitle: 'Accept deliveries into stock' },
  { key: 'stock-dashboard-quick-action-inventory', href: '/dashboard/stock/inventory', icon: '/icons/modules/manage-stock.png', title: 'Inventory', subtitle: 'Items, pricing and batches' },
  { key: 'stock-dashboard-quick-action-suppliers', href: '/dashboard/stock/suppliers', icon: '/icons/modules/vehicle-loading.png', title: 'Suppliers', subtitle: 'Partners and sourcing' },
  { key: 'stock-dashboard-quick-action-levels', href: '/dashboard/stock/levels', icon: '/icons/hrm/sales-targets.png', title: 'Stock levels', subtitle: 'Watch reorder thresholds' },
  { key: 'stock-dashboard-quick-action-reports', href: '/dashboard/stock/reports', icon: '/icons/modules/reports.png', title: 'Reports', subtitle: 'Usage and valuation' },
  { key: 'stock-dashboard-quick-action-transfers', href: '/dashboard/stock/transfers', icon: '/icons/modules/distribution.png', title: 'Transfers', subtitle: 'Send stock to outlets' },
];

export default function StockManagement() {
  const [token, setToken] = useState('');
  const [totalItems, setTotalItems] = useState(0);
  const [lowStockItems, setLowStockItems] = useState(0);
  const [totalSuppliers, setTotalSuppliers] = useState(0);
  const [outOfStockItems, setOutOfStockItems] = useState(0);
  const [loading, setLoading] = useState(true);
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
  const hiddenWidgetCount = stockWidgetItems.filter((item) => widgetVisibility[item.id] === false).length;

  const statCards = useMemo(() => ([
    { key: 'stock-dashboard-stat-total-items', title: 'Items', raw: totalItems, value: totalItems.toLocaleString(), alert: '' },
    { key: 'stock-dashboard-stat-low-stock-items', title: 'Low stock', raw: lowStockItems, value: lowStockItems.toLocaleString(), alert: 'text-amber-700' },
    { key: 'stock-dashboard-stat-total-suppliers', title: 'Suppliers', raw: totalSuppliers, value: totalSuppliers.toLocaleString(), alert: '' },
    { key: 'stock-dashboard-stat-out-of-stock-items', title: 'Out of stock', raw: outOfStockItems, value: outOfStockItems.toLocaleString(), alert: 'text-rose-700' },
  ]), [totalItems, lowStockItems, totalSuppliers, outOfStockItems]);

  const readDashboardSummaryCache = (): DashboardSummarySnapshot | null => {
    try {
      const raw = localStorage.getItem(STOCK_DASHBOARD_CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<DashboardSummarySnapshot>;
      if (
        typeof parsed.totalItems !== 'number' ||
        typeof parsed.lowStockItems !== 'number' ||
        typeof parsed.totalSuppliers !== 'number' ||
        typeof parsed.outOfStockItems !== 'number' ||
        typeof parsed.cachedAt !== 'number'
      ) {
        return null;
      }
      if (Date.now() - parsed.cachedAt > STOCK_DASHBOARD_CACHE_TTL_MS) {
        return null;
      }
      return parsed as DashboardSummarySnapshot;
    } catch {
      return null;
    }
  };

  const writeDashboardSummaryCache = (snapshot: Omit<DashboardSummarySnapshot, 'cachedAt'>) => {
    const payload: DashboardSummarySnapshot = { ...snapshot, cachedAt: Date.now() };
    localStorage.setItem(STOCK_DASHBOARD_CACHE_KEY, JSON.stringify(payload));
  };

  const applyDashboardSummary = (snapshot: Omit<DashboardSummarySnapshot, 'cachedAt'>) => {
    setTotalItems(snapshot.totalItems);
    setLowStockItems(snapshot.lowStockItems);
    setTotalSuppliers(snapshot.totalSuppliers);
    setOutOfStockItems(snapshot.outOfStockItems);
  };

  const getPaginatedTotal = (responseData: unknown): number => {
    if (!responseData || typeof responseData !== 'object') return 0;
    const paginated = (responseData as { data?: unknown }).data;
    if (!paginated || typeof paginated !== 'object') return 0;
    const total = (paginated as { total?: unknown }).total;
    return typeof total === 'number' ? total : 0;
  };

  const fetchWidgetVisibility = useCallback(async (authToken?: string) => {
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
  }, [token]);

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
    const hiddenKeys = stockWidgetItems.map((item) => item.id).filter((key) => widgetVisibility[key] === false);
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
    const fallbackWidgetKey = stockWidgetItems[0]?.id || 'stock-dashboard-hero-card';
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

  const fetchDashboardData = useCallback(async () => {
    const cachedSnapshot = readDashboardSummaryCache();
    if (cachedSnapshot) {
      applyDashboardSummary(cachedSnapshot);
      setLoading(false);
    }

    try {
      setLoading(true);
      const requestConfig = {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        timeout: 20000,
      };

      const [inventoryTotalResponse, inventoryLowStockResponse, inventoryOutOfStockResponse, suppliersResponse] = await Promise.all([
        axios.get('/api/stock/inventory', {
          ...requestConfig,
          params: { per_page: 1 },
        }),
        axios.get('/api/stock/inventory', {
          ...requestConfig,
          params: { per_page: 1, low_stock: 'true' },
        }),
        axios.get('/api/stock/inventory', {
          ...requestConfig,
          params: { per_page: 1, out_of_stock: 'true' },
        }),
        axios.get('/api/stock/suppliers', {
          ...requestConfig,
          params: { per_page: 1 },
        }),
      ]);

      const nextSnapshot = {
        totalItems: getPaginatedTotal(inventoryTotalResponse.data),
        lowStockItems: getPaginatedTotal(inventoryLowStockResponse.data),
        totalSuppliers: getPaginatedTotal(suppliersResponse.data),
        outOfStockItems: getPaginatedTotal(inventoryOutOfStockResponse.data),
      };

      applyDashboardSummary(nextSnapshot);
      writeDashboardSummaryCache(nextSnapshot);
    } catch (error) {
      console.error('Error fetching dashboard data:', error);
      if (!cachedSnapshot) {
        applyDashboardSummary({
          totalItems: 0,
          lowStockItems: 0,
          totalSuppliers: 0,
          outOfStockItems: 0,
        });
      }
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (token) {
      fetchDashboardData();
      fetchWidgetVisibility(token);
    }
  }, [token, fetchDashboardData, fetchWidgetVisibility]);

  if (!token || loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <PageSkeleton />
      </div>
    );
  }

  const hideBtnClass =
    'relative z-10 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600';
  const HideButton = ({ widgetKey, label, className = '' }: { widgetKey: string; label: string; className?: string }) =>
    widgetControlsLocked ? null : (
      <button
        type="button"
        onClick={() => stageWidgetVisibilityChange(widgetKey, false)}
        className={`${hideBtnClass} ${className}`}
        aria-label={`Hide ${label}`}
        title="Hide"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3.5 w-3.5" aria-hidden="true">
          <path strokeLinecap="round" d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    );
  const toolbarBtn =
    'rounded-md border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 transition-colors hover:bg-stone-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 disabled:cursor-not-allowed disabled:opacity-50';

  const visibleStats = statCards.filter((stat) => isWidgetVisible(stat.key));
  const visibleActions = quickActions.filter((action) => isWidgetVisible(action.key));

  return (
    <div className="space-y-8">
      {/* Intro + primary action */}
      {isWidgetVisible('stock-dashboard-hero-card') && (
        <div className="page-enter flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="max-w-2xl text-sm text-stone-500">
            Inventory health, supplier coverage and items that need attention.
          </p>
          <div className="flex items-center gap-1">
            {isWidgetVisible('stock-dashboard-hero-action-button') && (
              <>
                <Link
                  href="/dashboard/stock/inventory"
                  className="rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
                >
                  Open inventory
                </Link>
                <HideButton widgetKey="stock-dashboard-hero-action-button" label="open inventory button" />
              </>
            )}
            <HideButton widgetKey="stock-dashboard-hero-card" label="intro" />
          </div>
        </div>
      )}

      {/* Stats */}
      {isWidgetVisible('stock-dashboard-stats-section') && visibleStats.length > 0 && (
        <section aria-label="Stock summary">
          <div className="mb-2 flex justify-end">
            <HideButton widgetKey="stock-dashboard-stats-section" label="stock summary" />
          </div>
          <dl
            className="page-enter grid grid-cols-2 rounded-lg border border-stone-200 bg-white xl:grid-cols-4 [&>div]:border-stone-100 max-xl:[&>div:nth-child(-n+2)]:border-b max-xl:[&>div:nth-child(odd)]:border-r xl:[&>div:not(:last-child)]:border-r"
            style={{ '--enter-delay': '40ms' } as React.CSSProperties}
          >
            {visibleStats.map((stat) => (
              <div key={stat.key} className="flex items-start justify-between gap-2 px-5 py-4">
                <div>
                  <dt className="text-sm text-stone-500">{stat.title}</dt>
                  <dd className={`mt-1 text-3xl font-semibold tabular-nums tracking-tight ${stat.alert && stat.raw > 0 ? stat.alert : 'text-stone-900'}`}>
                    {stat.value}
                  </dd>
                </div>
                <HideButton widgetKey={stat.key} label={stat.title} className="-mr-1.5 -mt-1" />
              </div>
            ))}
          </dl>
        </section>
      )}

      {/* Quick actions */}
      {isWidgetVisible('stock-dashboard-quick-actions-card') && (
        <section aria-labelledby="stock-actions-heading">
          <div className="flex items-center justify-between">
            <h2 id="stock-actions-heading" className="text-sm font-medium text-stone-500">Go to</h2>
            <HideButton widgetKey="stock-dashboard-quick-actions-card" label="shortcuts" />
          </div>
          <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
            {visibleActions.map((action, index) => (
              <div
                key={action.key}
                style={{ '--enter-delay': `${80 + index * 40}ms` } as React.CSSProperties}
                className="page-enter group relative flex items-start gap-3 rounded-lg border border-stone-200 bg-white p-4 transition-colors hover:border-stone-300"
              >
                <Link
                  href={action.href}
                  className="absolute inset-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                  aria-label={action.title}
                />
                <img src={action.icon} alt="" aria-hidden="true" className="h-10 w-10 shrink-0 object-contain" draggable={false} />
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-semibold text-stone-900">{action.title}</h3>
                  <p className="mt-0.5 text-[13px] text-stone-500">{action.subtitle}</p>
                </div>
                <HideButton widgetKey={action.key} label={action.title} className="-mr-1.5 -mt-1" />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Recent activity */}
      {isWidgetVisible('stock-dashboard-recent-activity-card') && (
        <section aria-labelledby="stock-activity-heading" className="rounded-lg border border-stone-200 bg-white">
          <div className="flex items-center justify-between border-b border-stone-100 px-5 py-3.5">
            <h2 id="stock-activity-heading" className="text-base font-semibold text-stone-900">Recent activity</h2>
            <HideButton widgetKey="stock-dashboard-recent-activity-card" label="recent activity" />
          </div>
          <p className="px-5 py-10 text-center text-sm text-stone-500">
            Stock movements will show here once activity tracking is switched on.
          </p>
        </section>
      )}

      {/* Widget controls (admin) */}
      <section aria-label="Widget controls" className="flex flex-wrap items-center gap-2 border-t border-stone-200 pt-4 text-xs text-stone-500">
        <span className="mr-auto">
          {widgetControlsLocked ? 'Layout is locked.' : 'Layout editing is on. Use × to hide a widget.'}
          {pendingWidgetChanges.length > 0 && ` ${pendingWidgetChanges.length} unsaved change${pendingWidgetChanges.length === 1 ? '' : 's'}.`}
        </span>
        <button type="button" onClick={showRestoreWidgetList} disabled={hiddenWidgetCount === 0} className={toolbarBtn}>
          Restore hidden ({hiddenWidgetCount})
        </button>
        {widgetControlsLocked ? (
          <button type="button" onClick={openUnlockWidgetsAfterFix} className={toolbarBtn}>
            Unlock layout
          </button>
        ) : (
          <button
            type="button"
            onClick={() => openSuperAdminConfirmation(pendingWidgetChanges, 'apply')}
            disabled={pendingWidgetChanges.length === 0}
            className="rounded-md bg-stone-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Save layout
          </button>
        )}
      </section>

      {showSuperAdminConfirmModal && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/50 p-4"><div className="w-full max-w-lg rounded-xl bg-white shadow-2xl"><div className="border-b border-slate-200 px-5 py-4"><h3 className="text-base font-semibold text-slate-900">{superAdminModalMode === 'unlock' ? 'Unlock Widget Controls' : superAdminModalMode === 'restore' ? 'Restore Hidden Widgets' : 'Fix Widget Visibility'}</h3></div><div className="space-y-4 px-5 py-4"><div className="grid gap-3 md:grid-cols-2"><input type="email" value={superAdminEmail} onChange={(e) => setSuperAdminEmail(e.target.value)} placeholder="Super Admin Email" className="rounded-lg border border-slate-300 p-2 text-sm text-slate-900" /><input type="password" value={superAdminPassword} onChange={(e) => setSuperAdminPassword(e.target.value)} placeholder="Super Admin Password" className="rounded-lg border border-slate-300 p-2 text-sm text-slate-900" /></div>{superAdminModalMode === 'restore' && restoreWidgetListVisible && <div className="max-h-48 space-y-2 overflow-y-auto rounded-lg border border-slate-200 p-3">{stockWidgetItems.filter((item) => widgetVisibility[item.id] === false).map((item) => <div key={item.id} className="flex items-center justify-between gap-2 rounded-md border border-slate-200 px-3 py-2"><span className="text-sm text-slate-700">{item.name}</span><button type="button" onClick={() => restoreHiddenWidgetOneByOne(item.id)} disabled={restoreWidgetLoadingKey === item.id} className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white disabled:opacity-60">{restoreWidgetLoadingKey === item.id ? 'Restoring...' : 'Restore'}</button></div>)}</div>}</div><div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-5 py-4"><button type="button" onClick={rollbackPendingWidgetChanges} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50" disabled={superAdminConfirmLoading}>Cancel</button>{superAdminModalMode === 'restore' && <button type="button" onClick={showRestoreWidgetList} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50" disabled={superAdminConfirmLoading}>Show Hidden Widgets</button>}<button type="button" onClick={superAdminModalMode === 'unlock' ? unlockWidgetControls : applyWidgetVisibilityChanges} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" disabled={superAdminConfirmLoading}>{superAdminConfirmLoading ? 'Processing...' : superAdminModalMode === 'unlock' ? 'Unlock Widgets' : superAdminModalMode === 'restore' ? 'Confirm Restore' : 'Confirm and Fix'}</button></div></div></div>}
    </div>
  );
}
