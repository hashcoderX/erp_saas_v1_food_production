'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import axios from '@/lib/http';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

type StockType = 'raw_material' | 'finished_good';
type StockStatus = 'active' | 'inactive';

type InventoryRow = {
  id: number;
  code?: string;
  name?: string;
  category?: string;
  type?: StockType;
  unit?: string;
  current_stock?: number;
  minimum_stock?: number;
  maximum_stock?: number;
  unit_price?: number;
  status?: StockStatus;
  supplier_name?: string;
  location?: string;
};

type Paginated<T> = {
  data?: T[];
  next_page_url?: string | null;
};

export default function FullStockReportPage() {
  const [token, setToken] = useState('');
  const [accessReady, setAccessReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<InventoryRow[]>([]);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | StockType>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | StockStatus>('all');
  const [stockFilter, setStockFilter] = useState<'all' | 'low' | 'out'>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [errorMessage, setErrorMessage] = useState('');

  const router = useRouter();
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
    if (!token) return;

    const verifyAccess = async () => {
      try {
        const userRes = await axios.get('/api/user', {
          headers: { Authorization: `Bearer ${token}` },
        });

        const userData = userRes.data || {};
        const employeeId = Number(userData?.employee_id || userData?.employee?.id || 0);
        const roleNames = [
          String(userData?.role || ''),
          ...(Array.isArray(userData?.roles) ? userData.roles.map((role: any) => String(role?.name || role || '')) : []),
        ]
          .map((role) => role.trim().toLowerCase())
          .filter(Boolean);

        const permissionNames = Array.isArray(userData?.roles)
          ? userData.roles.flatMap((role: any) =>
              Array.isArray(role?.permissions)
                ? role.permissions.map((permission: any) => String(permission?.name || '').trim().toLowerCase())
                : []
            )
          : [];

        const roleBlob = roleNames.join(' ');
        const isAdminUser = !employeeId || roleBlob.includes('super admin') || roleBlob.includes('superadmin') || roleBlob.includes('administrator') || roleBlob.includes('admin');
        const hasReportPermission = permissionNames.some((permission: string) => permission.includes('report'));

        if (!isAdminUser && !hasReportPermission) {
          router.push('/dashboard');
          return;
        }

        await fetchRows(token);
      } catch (error) {
        console.error('Error checking full stock report access:', error);
        router.push('/dashboard');
      } finally {
        setAccessReady(true);
      }
    };

    verifyAccess();
  }, [token, router]);

  const fetchRows = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;

    try {
      setLoading(true);
      setErrorMessage('');

      const allRows: InventoryRow[] = [];
      let nextUrl: string | null = `${API_URL}/api/stock/inventory?per_page=200`;
      let pageCount = 0;

      while (nextUrl && pageCount < 50) {
        const response: { data: { data?: Paginated<InventoryRow> } } = await axios.get(nextUrl, {
          headers: { Authorization: `Bearer ${tokenToUse}`, Accept: 'application/json' },
        });

        const payload = response.data?.data;
        const pageRows = Array.isArray(payload?.data) ? payload.data : [];
        allRows.push(...pageRows);

        nextUrl = payload?.next_page_url || null;
        pageCount += 1;
      }

      setRows(allRows);
    } catch (error) {
      console.error('Error loading stock report:', error);
      setRows([]);
      setErrorMessage('Failed to load stock report data.');
    } finally {
      setLoading(false);
    }
  };

  const isLowStock = (row: InventoryRow) => Number(row.current_stock || 0) <= Number(row.minimum_stock || 0);
  const isOutOfStock = (row: InventoryRow) => Number(row.current_stock || 0) <= 0;

  const filteredRows = useMemo(() => {
    const term = search.trim().toLowerCase();

    return rows.filter((row) => {
      if (typeFilter !== 'all' && row.type !== typeFilter) return false;
      if (statusFilter !== 'all' && row.status !== statusFilter) return false;
      if (stockFilter === 'low' && !isLowStock(row)) return false;
      if (stockFilter === 'out' && !isOutOfStock(row)) return false;

      if (!term) return true;

      const text = [row.code, row.name, row.category, row.supplier_name, row.location]
        .map((v) => String(v || '').toLowerCase())
        .join(' ');

      return text.includes(term);
    });
  }, [rows, search, typeFilter, statusFilter, stockFilter]);

  const summary = useMemo(() => {
    const total = filteredRows.length;
    const raw = filteredRows.filter((r) => r.type === 'raw_material').length;
    const finished = filteredRows.filter((r) => r.type === 'finished_good').length;
    const low = filteredRows.filter((r) => isLowStock(r)).length;
    const out = filteredRows.filter((r) => isOutOfStock(r)).length;

    return { total, raw, finished, low, out };
  }, [filteredRows]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / rowsPerPage));
  const pageStart = (currentPage - 1) * rowsPerPage;
  const pageEnd = pageStart + rowsPerPage;
  const pagedRows = filteredRows.slice(pageStart, pageEnd);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, typeFilter, statusFilter, stockFilter, rowsPerPage]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const formatQty = (value?: number) => Number(value || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const toType = (value?: string) => (value ? value.replace('_', ' ').toUpperCase() : '-');

  const rowToExport = (row: InventoryRow) => [
    row.code || '-',
    row.name || '-',
    toType(row.type),
    row.category || '-',
    formatQty(row.current_stock),
    formatQty(row.minimum_stock),
    formatQty(row.maximum_stock),
    row.unit || '-',
    row.status ? row.status.toUpperCase() : '-',
  ];

  const exportCsv = () => {
    const headers = ['Code', 'Item Name', 'Type', 'Category', 'Current Stock', 'Min Stock', 'Max Stock', 'Unit', 'Status'];
    const csvContent = [headers, ...filteredRows.map(rowToExport)]
      .map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');

    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `full-stock-report-${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const buildPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    doc.setFontSize(16);
    doc.text('Full Stock Report', 40, 40);
    doc.setFontSize(10);
    doc.text(`Generated: ${new Date().toLocaleString()}`, 40, 58);

    autoTable(doc, {
      startY: 74,
      head: [['Code', 'Item Name', 'Type', 'Category', 'Current', 'Min', 'Max', 'Unit', 'Status']],
      body: filteredRows.map(rowToExport),
      theme: 'grid',
      styles: { fontSize: 8, cellPadding: 4 },
      headStyles: { fillColor: [234, 88, 12] },
      margin: { left: 20, right: 20 },
      didDrawPage: () => {
        doc.setFontSize(9);
        doc.text(`Summary - Total: ${summary.total}, Raw: ${summary.raw}, Finished: ${summary.finished}, Low: ${summary.low}, Out: ${summary.out}`, 20, doc.internal.pageSize.getHeight() - 20);
      },
    });

    return doc;
  };

  const viewPdf = () => window.open(buildPdf().output('bloburl'), '_blank');
  const downloadPdf = () => buildPdf().save(`full-stock-report-${new Date().toISOString().split('T')[0]}.pdf`);

  if (!token || !accessReady) {
    return <div className="flex min-h-[50vh] items-center justify-center"><PageSkeleton /></div>;
  }

  return (
    <div className="text-stone-900">

      <main className="w-full">
        <div className="mb-6 border-b border-stone-200 pb-5">
          <h2 className="text-xl font-semibold tracking-tight text-stone-900">Full <span>Stock Report</span></h2>
          <p className="mt-0.5 text-sm text-stone-500">Overall stock report by type, category, and stock health.</p>
        </div>

        {errorMessage && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{errorMessage}</div>}

        <section className="rounded-lg border border-stone-200 bg-white p-4 mb-6">
          <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
            <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search code, item, category" className="md:col-span-2 rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2" />
            <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as any)} className="rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2">
              <option value="all">All Types</option>
              <option value="raw_material">Raw Material</option>
              <option value="finished_good">Finished Good</option>
            </select>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as any)} className="rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2">
              <option value="all">All Status</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
            <select value={stockFilter} onChange={(e) => setStockFilter(e.target.value as any)} className="rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2">
              <option value="all">All Stock Levels</option>
              <option value="low">Low Stock</option>
              <option value="out">Out of Stock</option>
            </select>
            <button onClick={() => fetchRows()} disabled={loading} className="md:col-span-2 px-4 py-2 bg-stone-900 rounded-md text-sm font-semibold text-white disabled:opacity-60">{loading ? 'Loading...' : 'Refresh Data'}</button>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <button onClick={viewPdf} className="px-4 py-2 rounded-md text-sm font-medium border border-stone-300 bg-white text-stone-700 hover:bg-stone-50">View PDF</button>
            <button onClick={downloadPdf} className="px-4 py-2 rounded-md text-sm font-medium border border-stone-300 bg-white text-stone-700 hover:bg-stone-50">Download PDF</button>
            <button onClick={exportCsv} className="px-4 py-2 rounded-md text-sm font-medium border border-stone-300 bg-white text-stone-700 hover:bg-stone-50">Download CSV (Excel)</button>
          </div>
        </section>

        <section className="rounded-lg border border-stone-200 bg-white overflow-hidden">
          <div className="px-4 py-3 border-b border-stone-100 bg-orange-50 flex flex-wrap gap-3 text-sm text-stone-900">
            <span>Total: <strong>{summary.total}</strong></span>
            <span>Raw: <strong>{summary.raw}</strong></span>
            <span>Finished: <strong>{summary.finished}</strong></span>
            <span>Low: <strong>{summary.low}</strong></span>
            <span>Out: <strong>{summary.out}</strong></span>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-stone-200">
              <thead className="bg-stone-50"><tr>
                <th className="px-4 py-3 text-left text-xs font-medium text-stone-900">Code</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-stone-900">Item</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-stone-900">Type</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-stone-900">Category</th>
                <th className="px-4 py-3 text-right text-xs font-medium text-stone-900">Current</th>
                <th className="px-4 py-3 text-right text-xs font-medium text-stone-900">Min</th>
                <th className="px-4 py-3 text-right text-xs font-medium text-stone-900">Max</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-stone-900">Status</th>
              </tr></thead>
              <tbody className="bg-white divide-y divide-stone-100">
                {filteredRows.length === 0 ? <tr><td colSpan={8} className="px-4 py-10 text-center text-sm text-stone-900">No stock items found.</td></tr> : pagedRows.map((row, idx) => (
                  <tr key={row.id} className={idx % 2 === 0 ? 'bg-white' : 'bg-stone-50/40'}>
                    <td className="px-4 py-3 text-sm text-stone-900">{row.code || '-'}</td>
                    <td className="px-4 py-3 text-sm text-stone-900 font-medium">{row.name || '-'}</td>
                    <td className="px-4 py-3 text-sm text-stone-900">{toType(row.type)}</td>
                    <td className="px-4 py-3 text-sm text-stone-900">{row.category || '-'}</td>
                    <td className="px-4 py-3 text-sm text-stone-900 text-right">{formatQty(row.current_stock)}</td>
                    <td className="px-4 py-3 text-sm text-stone-900 text-right">{formatQty(row.minimum_stock)}</td>
                    <td className="px-4 py-3 text-sm text-stone-900 text-right">{formatQty(row.maximum_stock)}</td>
                    <td className="px-4 py-3 text-sm text-stone-900">{row.status ? row.status.toUpperCase() : '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col gap-3 border-t border-stone-100 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-sm text-stone-900">
              Showing {filteredRows.length === 0 ? 0 : pageStart + 1} to {Math.min(pageEnd, filteredRows.length)} of {filteredRows.length} records
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="text-sm text-stone-900">Rows:</label>
              <select
                value={rowsPerPage}
                onChange={(e) => setRowsPerPage(Number(e.target.value))}
                className="rounded-md border border-stone-300 px-2 py-1 text-sm text-stone-900"
              >
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>

              <button
                type="button"
                onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                disabled={currentPage === 1}
                className="rounded-md border border-stone-300 px-3 py-1 text-sm font-medium text-stone-900 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Prev
              </button>
              <span className="text-sm text-stone-900">
                Page {currentPage} of {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                disabled={currentPage === totalPages}
                className="rounded-md border border-stone-300 px-3 py-1 text-sm font-medium text-stone-900 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Next
              </button>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
