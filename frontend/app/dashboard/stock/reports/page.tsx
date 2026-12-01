'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import axios from '@/lib/http';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

interface InventoryItem {
  id: number;
  name: string;
  code: string;
  type: 'raw_material' | 'finished_good';
  category: string | null;
  unit: string;
  current_stock: number;
  minimum_stock: number;
  maximum_stock: number | null;
  unit_price: number;
  purchase_price?: number | null;
  sell_price?: number | null;
  supplier_name?: string | null;
  location?: string | null;
  status: 'active' | 'inactive';
  updated_at: string;
}

type StockStateFilter = 'all' | 'out_of_stock' | 'low_stock' | 'healthy_stock' | 'over_stock';
type SuperAdminModalMode = 'apply' | 'restore' | 'unlock';
type WidgetVisibilityChange = { widget_key: string; is_visible: boolean };

const stockReportsWidgetItems = [
  { id: 'stock-reports-hero-card', name: 'Stock Reports Hero Card' },
  { id: 'stock-reports-action-buttons', name: 'Stock Reports Action Buttons' },
  { id: 'stock-reports-filters-card', name: 'Stock Reports Filters Card' },
  { id: 'stock-reports-table-card', name: 'Stock Reports Table Card' },
  { id: 'stock-reports-table-headings', name: 'Stock Reports Table Headings' },
];

export default function StockReports() {
  const [token, setToken] = useState('');
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [storeType, setStoreType] = useState<'all' | 'raw_material' | 'finished_good'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [stockStateFilter, setStockStateFilter] = useState<StockStateFilter>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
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
  const hiddenWidgetCount = stockReportsWidgetItems.filter((item) => widgetVisibility[item.id] === false).length;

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
    const hiddenKeys = stockReportsWidgetItems.map((item) => item.id).filter((key) => widgetVisibility[key] === false);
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
    const fallbackWidgetKey = stockReportsWidgetItems[0]?.id || 'stock-reports-hero-card';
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
      fetchReportData();
      fetchWidgetVisibility(token);
    }
  }, [token]);

  const toSafeNumber = (value: unknown): number => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  };

  const resolvePrice = (item: Partial<InventoryItem>): number => {
    const unitPrice = toSafeNumber(item.unit_price);
    const purchasePrice = toSafeNumber(item.purchase_price);
    const sellPrice = toSafeNumber(item.sell_price);

    if (unitPrice > 0) return unitPrice;
    if (purchasePrice > 0) return purchasePrice;
    if (sellPrice > 0) return sellPrice;
    return unitPrice || purchasePrice || sellPrice || 0;
  };

  const getStockStatus = (item: InventoryItem) => {
    if (item.current_stock <= 0) {
      return { key: 'out_of_stock' as const, label: 'Out of Stock', color: 'bg-red-100 text-red-700 border-red-200' };
    }
    if (item.current_stock <= item.minimum_stock) {
      return { key: 'low_stock' as const, label: 'Low Stock', color: 'bg-amber-100 text-amber-700 border-amber-200' };
    }
    if (item.maximum_stock && item.current_stock > item.maximum_stock) {
      return { key: 'over_stock' as const, label: 'Overstock', color: 'bg-blue-100 text-blue-700 border-blue-200' };
    }
    return { key: 'healthy_stock' as const, label: 'Healthy', color: 'bg-emerald-100 text-emerald-700 border-emerald-200' };
  };

  const fetchReportData = async () => {
    try {
      setLoading(true);
      const response = await axios.get('/api/stock/inventory', {
        headers: { Authorization: `Bearer ${token}` },
        params: { per_page: 2000 }
      });

      if (response.data.success) {
        const rows = response.data.data?.data || response.data.data || [];
        const normalized = rows.map((item: Record<string, unknown>) => ({
          ...item,
          current_stock: toSafeNumber(item.current_stock),
          minimum_stock: toSafeNumber(item.minimum_stock),
          maximum_stock: item.maximum_stock !== null ? toSafeNumber(item.maximum_stock) : null,
          unit_price: toSafeNumber(item.unit_price),
          purchase_price: item.purchase_price !== null ? toSafeNumber(item.purchase_price) : null,
          sell_price: item.sell_price !== null ? toSafeNumber(item.sell_price) : null,
        }));
        setItems(normalized);
      } else {
        setItems([]);
      }
    } catch (error) {
      console.error('Error loading stock report data:', error);
      setItems([]);
    } finally {
      setLoading(false);
    }
  };

  const filteredItems = items.filter((item) => {
    const keyword = search.trim().toLowerCase();
    const matchesSearch =
      !keyword ||
      item.name.toLowerCase().includes(keyword) ||
      String(item.code || '').toLowerCase().includes(keyword) ||
      String(item.category || '').toLowerCase().includes(keyword) ||
      String(item.supplier_name || '').toLowerCase().includes(keyword);

    const matchesType = storeType === 'all' || item.type === storeType;
    const matchesStatus = statusFilter === 'all' || item.status === statusFilter;
    const itemStockState = getStockStatus(item).key;
    const matchesStock = stockStateFilter === 'all' || itemStockState === stockStateFilter;

    const updatedDate = item.updated_at ? new Date(item.updated_at) : null;
    const fromDate = dateFrom ? new Date(dateFrom) : null;
    const toDate = dateTo ? new Date(`${dateTo}T23:59:59`) : null;
    const matchesDateFrom = !fromDate || (updatedDate && updatedDate >= fromDate);
    const matchesDateTo = !toDate || (updatedDate && updatedDate <= toDate);

    return matchesSearch && matchesType && matchesStatus && matchesStock && matchesDateFrom && matchesDateTo;
  });

  useEffect(() => {
    setCurrentPage(1);
  }, [search, storeType, statusFilter, stockStateFilter, dateFrom, dateTo]);

  const totalItems = filteredItems.length;
  const lowStockCount = filteredItems.filter((item) => getStockStatus(item).key === 'low_stock').length;
  const outOfStockCount = filteredItems.filter((item) => getStockStatus(item).key === 'out_of_stock').length;
  const reportValue = filteredItems.reduce((sum, item) => sum + (item.current_stock * resolvePrice(item)), 0);
  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const startIndex = (safeCurrentPage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, filteredItems.length);
  const paginatedItems = filteredItems.slice(startIndex, endIndex);

  const resetFilters = () => {
    setSearch('');
    setStoreType('all');
    setStatusFilter('all');
    setStockStateFilter('all');
    setDateFrom('');
    setDateTo('');
    setCurrentPage(1);
  };

  const escapeCsv = (value: unknown): string => {
    const str = String(value ?? '');
    if (/[",\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const downloadCsv = () => {
    const headers = [
      'Item Name',
      'Code',
      'Store Type',
      'Category',
      'Current Stock',
      'Minimum Stock',
      'Maximum Stock',
      'Unit',
      'Unit Price (LKR)',
      'Purchase Price (LKR)',
      'Sell Price (LKR)',
      'Supplier',
      'Location',
      'Status',
      'Stock State',
      'Updated At'
    ];

    const lines = filteredItems.map((item) => [
      item.name,
      item.code,
      item.type === 'raw_material' ? 'Raw Material' : 'Finished Good',
      item.category || 'Uncategorized',
      item.current_stock.toFixed(2),
      item.minimum_stock.toFixed(2),
      (item.maximum_stock ?? 0).toFixed(2),
      item.unit,
      resolvePrice(item).toFixed(2),
      toSafeNumber(item.purchase_price).toFixed(2),
      toSafeNumber(item.sell_price).toFixed(2),
      item.supplier_name || 'N/A',
      item.location || 'N/A',
      item.status,
      getStockStatus(item).label,
      item.updated_at ? new Date(item.updated_at).toLocaleString() : 'N/A',
    ]);

    const csvContent = [headers, ...lines]
      .map((line) => line.map((cell) => escapeCsv(cell)).join(','))
      .join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `stock-report-${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const downloadPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    const generatedOn = new Date().toLocaleString();

    doc.setFontSize(18);
    doc.text('Stock Report', 40, 40);
    doc.setFontSize(10);
    doc.setTextColor(90);
    doc.text(`Generated: ${generatedOn}`, 40, 60);
    doc.text(`Rows: ${filteredItems.length}`, 40, 74);

    autoTable(doc, {
      startY: 92,
      head: [[
        'Item', 'Code', 'Type', 'Stock', 'Min', 'Max', 'Unit Price', 'Supplier', 'Status', 'Stock State'
      ]],
      body: filteredItems.map((item) => [
        item.name,
        item.code,
        item.type === 'raw_material' ? 'Raw Material' : 'Finished Good',
        item.current_stock.toFixed(2),
        item.minimum_stock.toFixed(2),
        (item.maximum_stock ?? 0).toFixed(2),
        `LKR ${resolvePrice(item).toFixed(2)}`,
        item.supplier_name || 'N/A',
        item.status,
        getStockStatus(item).label,
      ]),
      styles: {
        fontSize: 9,
        cellPadding: 6,
      },
      headStyles: {
        fillColor: [194, 65, 12],
        textColor: [255, 255, 255],
      },
      alternateRowStyles: {
        fillColor: [250, 250, 250],
      },
      margin: { left: 24, right: 24 },
    });

    doc.save(`stock-report-${new Date().toISOString().split('T')[0]}.pdf`);
  };

  if (!token) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <PageSkeleton />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {isWidgetVisible('stock-reports-hero-card') && <div className="page-enter space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-stone-900">Stock Reports</h2>
            <p className="mt-0.5 max-w-2xl text-sm text-stone-500">Generate filtered inventory reports and export polished CSV or PDF snapshots for procurement and management review.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-3 pt-1">
              {isWidgetVisible('stock-reports-action-buttons') && <button
                onClick={downloadCsv}
                className="inline-flex items-center rounded-md border border-stone-300 bg-white px-3.5 py-2 text-sm font-medium text-stone-700 transition hover:bg-stone-100"
              >
                Download CSV
              </button>}
              {isWidgetVisible('stock-reports-action-buttons') && <button
                onClick={downloadPdf}
                className="inline-flex items-center rounded-md border border-stone-300 bg-white px-3.5 py-2 text-sm font-medium text-stone-700 transition hover:bg-stone-100"
              >
                Download PDF
              </button>}
              {isWidgetVisible('stock-reports-action-buttons') && <button
                onClick={fetchReportData}
                className="inline-flex items-center rounded-md border border-stone-200 bg-white px-3.5 py-2 text-sm font-medium text-stone-800 transition hover:bg-stone-50"
              >
                Refresh
              </button>}
              {!widgetControlsLocked && isWidgetVisible('stock-reports-action-buttons') && <button type="button" onClick={() => stageWidgetVisibilityChange('stock-reports-action-buttons', false)} className="rounded-md border border-stone-300 bg-white px-2 py-1 text-xs font-medium text-stone-700 hover:bg-stone-100">✕</button>}
            </div>
            {!widgetControlsLocked && <button type="button" onClick={() => stageWidgetVisibilityChange('stock-reports-hero-card', false)} className="inline-flex h-7 w-7 items-center justify-center rounded-md text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700" aria-label="Hide header" title="Hide">×</button>}
          </div>
        </div>
        <dl className="grid grid-cols-1 divide-y divide-stone-100 rounded-lg border border-stone-200 bg-white sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <div className="px-5 py-4">
            <dt className="text-sm text-stone-500">Rows in Report</dt>
            <dd className="mt-1 text-3xl font-semibold tabular-nums tracking-tight text-stone-900">{totalItems}</dd>
            <dd className="mt-0.5 text-xs text-stone-500">Based on your current filters</dd>
          </div>
          <div className="px-5 py-4">
            <dt className="text-sm text-stone-500">Out of Stock</dt>
            <dd className="mt-1 text-3xl font-semibold tabular-nums tracking-tight text-stone-900">{outOfStockCount}</dd>
            <dd className="mt-0.5 text-xs text-stone-500">Need immediate action</dd>
          </div>
          <div className="px-5 py-4">
            <dt className="text-sm text-stone-500">Low Stock</dt>
            <dd className="mt-1 text-3xl font-semibold tabular-nums tracking-tight text-stone-900">{lowStockCount}</dd>
            <dd className="mt-0.5 text-xs text-stone-500">Near reorder point</dd>
          </div>
        </dl>
      </div>}

      {isWidgetVisible('stock-reports-filters-card') && <div className="overflow-hidden rounded-lg border border-stone-200 bg-white">
        <div className="border-b border-stone-200 bg-white px-5 py-4">
          <h4 className="text-sm font-semibold text-stone-800">Filter Reports</h4>
        </div>
        <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
          <div className="xl:col-span-2">
            <label className="block text-xs font-semibold text-stone-500">Search</label>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Item, code, category, supplier"
              className="mt-1.5 block w-full rounded-md border border-stone-200 bg-white px-3.5 py-2.5 text-sm text-stone-900 transition-all duration-200 placeholder:text-stone-400 focus:border-stone-500 focus:ring-2 focus:ring-emerald-600/20 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-500">Store Type</label>
            <select
              value={storeType}
              onChange={(e) => setStoreType(e.target.value as 'all' | 'raw_material' | 'finished_good')}
              className="mt-1.5 block w-full rounded-md border border-stone-200 bg-white px-3.5 py-2.5 text-sm text-stone-900 transition-all duration-200 focus:border-stone-500 focus:ring-2 focus:ring-emerald-600/20 focus:outline-none"
            >
              <option value="all">All</option>
              <option value="raw_material">Raw Material</option>
              <option value="finished_good">Finished Good</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-500">Item Status</label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
              className="mt-1.5 block w-full rounded-md border border-stone-200 bg-white px-3.5 py-2.5 text-sm text-stone-900 transition-all duration-200 focus:border-stone-500 focus:ring-2 focus:ring-emerald-600/20 focus:outline-none"
            >
              <option value="all">All</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-500">Stock State</label>
            <select
              value={stockStateFilter}
              onChange={(e) => setStockStateFilter(e.target.value as StockStateFilter)}
              className="mt-1.5 block w-full rounded-md border border-stone-200 bg-white px-3.5 py-2.5 text-sm text-stone-900 transition-all duration-200 focus:border-stone-500 focus:ring-2 focus:ring-emerald-600/20 focus:outline-none"
            >
              <option value="all">All</option>
              <option value="out_of_stock">Out of Stock</option>
              <option value="low_stock">Low Stock</option>
              <option value="healthy_stock">Healthy</option>
              <option value="over_stock">Overstock</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-500">Updated From</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="mt-1.5 block w-full rounded-md border border-stone-200 bg-white px-3.5 py-2.5 text-sm text-stone-900 transition-all duration-200 focus:border-stone-500 focus:ring-2 focus:ring-emerald-600/20 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-500">Updated To</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="mt-1.5 block w-full rounded-md border border-stone-200 bg-white px-3.5 py-2.5 text-sm text-stone-900 transition-all duration-200 focus:border-stone-500 focus:ring-2 focus:ring-emerald-600/20 focus:outline-none"
            />
          </div>

          <div className="md:col-span-2 lg:col-span-4 xl:col-span-6 flex justify-end">
            <button
              onClick={resetFilters}
              className="rounded-full border border-stone-200 bg-stone-50 px-4 py-2 text-sm font-semibold text-stone-800 transition hover:bg-stone-100"
            >
              Reset Filters
            </button>
          </div>
        </div>
        {!widgetControlsLocked && <div className="px-5 pb-4"><button type="button" onClick={() => stageWidgetVisibilityChange('stock-reports-filters-card', false)} className="rounded-md px-1.5 py-0.5 text-sm text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Hide" title="Hide">×</button></div>}
      </div>}

      {isWidgetVisible('stock-reports-table-card') && <div className="overflow-hidden rounded-lg border border-stone-200 bg-white">
        <div className="border-b border-stone-100 px-5 py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h4 className="text-base font-semibold text-stone-900">Stock Report Table</h4>
            <p className="text-sm tabular-nums text-stone-500">Total Value: LKR {reportValue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
          </div>
        </div>

        {loading ? (
          <div className="flex justify-center py-12">
            <PageSkeleton compact />
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="py-14 text-center">
            <p className="text-base font-semibold text-stone-700">No records match your report filters</p>
            <p className="mt-2 text-sm text-stone-500">Adjust filter values or reset filters to expand the report set.</p>
          </div>
        ) : (
          <>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-stone-200">
              {isWidgetVisible('stock-reports-table-headings') && <thead className="bg-stone-100/80">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-stone-500">Item</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-stone-500">Type</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-stone-500">Stock</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-stone-500">Price</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-stone-500">Supplier</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-stone-500">Status</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-stone-500">Updated</th>
                </tr>
              </thead>}
              <tbody className="divide-y divide-stone-200 bg-white">
                {paginatedItems.map((item) => {
                  const stockMeta = getStockStatus(item);
                  return (
                    <tr key={item.id} className="transition hover:bg-stone-50">
                      <td className="px-4 py-3.5 text-sm text-stone-700">
                        <p className="font-semibold text-stone-900">{item.name}</p>
                        <p className="text-xs text-stone-500">{item.code} • {item.category || 'Uncategorized'}</p>
                      </td>
                      <td className="px-4 py-3.5 text-sm text-stone-700">
                        {item.type === 'raw_material' ? 'Raw Material' : 'Finished Good'}
                      </td>
                      <td className="px-4 py-3.5 text-sm text-stone-700">
                        <p>{item.current_stock.toFixed(2)} {item.unit}</p>
                        <p className="text-xs text-stone-500">Min: {item.minimum_stock.toFixed(2)}</p>
                      </td>
                      <td className="px-4 py-3.5 text-sm font-semibold text-stone-900">
                        LKR {resolvePrice(item).toFixed(2)}
                      </td>
                      <td className="px-4 py-3.5 text-sm text-stone-700">
                        {item.supplier_name || 'N/A'}
                      </td>
                      <td className="px-4 py-3.5 text-sm text-stone-700">
                        <div className="flex items-center gap-2">
                          <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${stockMeta.color}`}>
                            {stockMeta.label}
                          </span>
                          <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${item.status === 'active' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-stone-300 bg-stone-100 text-stone-600'}`}>
                            {item.status}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-sm text-stone-600">
                        {item.updated_at ? new Date(item.updated_at).toLocaleDateString() : 'N/A'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          <div className="flex flex-col gap-3 border-t border-stone-200 bg-stone-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-stone-600">
              Showing {filteredItems.length === 0 ? 0 : startIndex + 1} to {endIndex} of {filteredItems.length} records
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
                <span className="text-sm font-semibold text-stone-700">
                  Page {safeCurrentPage} of {totalPages}
                </span>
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
        {!widgetControlsLocked && <div className="px-5 pb-4 sm:px-6"><button type="button" onClick={() => stageWidgetVisibilityChange('stock-reports-table-card', false)} className="rounded-md px-1.5 py-0.5 text-sm text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Hide" title="Hide">×</button></div>}
      </div>}

      {showSuperAdminConfirmModal && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-stone-900/50 p-4"><div className="w-full max-w-lg rounded-xl bg-white shadow-xl"><div className="border-b border-stone-200 px-5 py-4"><h3 className="text-base font-semibold text-stone-900">{superAdminModalMode === 'unlock' ? 'Unlock Widget Controls' : superAdminModalMode === 'restore' ? 'Restore Hidden Widgets' : 'Fix Widget Visibility'}</h3></div><div className="space-y-4 px-5 py-4"><div className="grid gap-3 md:grid-cols-2"><input type="email" value={superAdminEmail} onChange={(e) => setSuperAdminEmail(e.target.value)} placeholder="Super Admin Email" className="rounded-lg border border-stone-300 p-2 text-sm text-stone-900" /><input type="password" value={superAdminPassword} onChange={(e) => setSuperAdminPassword(e.target.value)} placeholder="Super Admin Password" className="rounded-lg border border-stone-300 p-2 text-sm text-stone-900" /></div>{superAdminModalMode === 'restore' && restoreWidgetListVisible && <div className="max-h-48 space-y-2 overflow-y-auto rounded-lg border border-stone-200 p-3">{stockReportsWidgetItems.filter((item) => widgetVisibility[item.id] === false).map((item) => <div key={item.id} className="flex items-center justify-between gap-2 rounded-md border border-stone-200 px-3 py-2"><span className="text-sm text-stone-700">{item.name}</span><button type="button" onClick={() => restoreHiddenWidgetOneByOne(item.id)} disabled={restoreWidgetLoadingKey === item.id} className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white disabled:opacity-60">{restoreWidgetLoadingKey === item.id ? 'Restoring...' : 'Restore'}</button></div>)}</div>}</div><div className="flex flex-wrap items-center justify-end gap-2 border-t border-stone-200 px-5 py-4"><button type="button" onClick={rollbackPendingWidgetChanges} className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50" disabled={superAdminConfirmLoading}>Cancel</button>{superAdminModalMode === 'restore' && <button type="button" onClick={showRestoreWidgetList} className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50" disabled={superAdminConfirmLoading}>Show Hidden Widgets</button>}<button type="button" onClick={superAdminModalMode === 'unlock' ? unlockWidgetControls : applyWidgetVisibilityChanges} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" disabled={superAdminConfirmLoading}>{superAdminConfirmLoading ? 'Processing...' : superAdminModalMode === 'unlock' ? 'Unlock Widgets' : superAdminModalMode === 'restore' ? 'Confirm Restore' : 'Confirm and Fix'}</button></div></div></div>}
    </div>
  );
}