'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import axios from '@/lib/http';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

type Supplier = {
  id: number;
  name?: string;
};

type PurchaseOrderItem = {
  id: number;
  quantity?: number;
  unit_price?: number;
  total_price?: number;
  received_quantity?: number;
};

type PurchaseOrderRow = {
  id: number;
  order_number?: string;
  order_date?: string;
  expected_delivery_date?: string;
  status?: 'pending' | 'approved' | 'received' | 'cancelled';
  total_amount?: number;
  notes?: string;
  supplier?: Supplier;
  items?: PurchaseOrderItem[];
};

export default function PoReportPage() {
  const [token, setToken] = useState('');
  const [accessReady, setAccessReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<PurchaseOrderRow[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'approved' | 'received' | 'cancelled'>('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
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
        console.error('Error checking PO report access:', error);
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
      const response = await axios.get(`${API_URL}/api/purchasing/purchase-orders`, {
        headers: { Authorization: `Bearer ${tokenToUse}`, Accept: 'application/json' },
      });
      const dataRows = Array.isArray(response.data) ? response.data : [];
      setRows(dataRows);
    } catch (error) {
      console.error('Error loading PO report:', error);
      setRows([]);
      setErrorMessage('Failed to load PO report data.');
    } finally {
      setLoading(false);
    }
  };

  const filteredRows = useMemo(() => {
    const term = search.trim().toLowerCase();

    return rows.filter((row) => {
      if (statusFilter !== 'all' && row.status !== statusFilter) return false;

      if (startDate || endDate) {
        const d = row.order_date ? new Date(`${row.order_date}T00:00:00`) : null;
        if (!d || Number.isNaN(d.getTime())) return false;
        if (startDate && d < new Date(`${startDate}T00:00:00`)) return false;
        if (endDate && d > new Date(`${endDate}T23:59:59`)) return false;
      }

      if (!term) return true;

      const orderNumber = String(row.order_number || '').toLowerCase();
      const supplier = String(row.supplier?.name || '').toLowerCase();
      const notes = String(row.notes || '').toLowerCase();

      return orderNumber.includes(term) || supplier.includes(term) || notes.includes(term);
    });
  }, [rows, search, statusFilter, startDate, endDate]);

  const summary = useMemo(() => {
    const total = filteredRows.length;
    const pending = filteredRows.filter((r) => r.status === 'pending').length;
    const approved = filteredRows.filter((r) => r.status === 'approved').length;
    const received = filteredRows.filter((r) => r.status === 'received').length;
    const cancelled = filteredRows.filter((r) => r.status === 'cancelled').length;
    const totalAmount = filteredRows.reduce((sum, r) => sum + Number(r.total_amount || 0), 0);

    return { total, pending, approved, received, cancelled, totalAmount };
  }, [filteredRows]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / rowsPerPage));
  const pageStart = (currentPage - 1) * rowsPerPage;
  const pageEnd = pageStart + rowsPerPage;
  const pagedRows = filteredRows.slice(pageStart, pageEnd);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, statusFilter, startDate, endDate, rowsPerPage]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const formatMoney = (value?: number) => Number(value || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const toDateLabel = (value?: string) => {
    if (!value) return '-';
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString();
  };

  const rowToExport = (row: PurchaseOrderRow) => {
    const itemCount = Array.isArray(row.items) ? row.items.length : 0;
    const totalQty = Array.isArray(row.items) ? row.items.reduce((sum, it) => sum + Number(it.quantity || 0), 0) : 0;

    return [
      row.order_number || '-',
      toDateLabel(row.order_date),
      row.supplier?.name || '-',
      row.status ? row.status.toUpperCase() : '-',
      String(itemCount),
      String(totalQty),
      formatMoney(row.total_amount),
      toDateLabel(row.expected_delivery_date),
    ];
  };

  const exportCsv = () => {
    const headers = ['PO Number', 'Order Date', 'Supplier', 'Status', 'Item Count', 'Total Qty', 'Total Amount', 'Expected Delivery'];
    const csvContent = [headers, ...filteredRows.map(rowToExport)]
      .map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');

    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `po-report-${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const buildPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    doc.setFontSize(16);
    doc.text('PO Report', 40, 40);
    doc.setFontSize(10);
    doc.text(`Generated: ${new Date().toLocaleString()}`, 40, 58);
    doc.text(`Date Range: ${startDate || '-'} to ${endDate || '-'}`, 40, 72);

    autoTable(doc, {
      startY: 88,
      head: [['PO Number', 'Order Date', 'Supplier', 'Status', 'Item Count', 'Total Qty', 'Total Amount', 'Expected Delivery']],
      body: filteredRows.map(rowToExport),
      theme: 'grid',
      styles: { fontSize: 8, cellPadding: 4 },
      headStyles: { fillColor: [8, 145, 178] },
      margin: { left: 20, right: 20 },
      didDrawPage: () => {
        doc.setFontSize(9);
        doc.text(
          `Summary - Total: ${summary.total}, Pending: ${summary.pending}, Approved: ${summary.approved}, Received: ${summary.received}, Cancelled: ${summary.cancelled}, Total Amount: ${formatMoney(summary.totalAmount)}`,
          20,
          doc.internal.pageSize.getHeight() - 20
        );
      },
    });

    return doc;
  };

  const viewPdf = () => window.open(buildPdf().output('bloburl'), '_blank');
  const downloadPdf = () => buildPdf().save(`po-report-${new Date().toISOString().split('T')[0]}.pdf`);

  if (!token || !accessReady) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <PageSkeleton />
      </div>
    );
  }

  return (
    <div className="text-stone-900">

      <main className="w-full">
        <div className="mb-6 border-b border-stone-200 pb-5">
          <h2 className="text-xl font-semibold tracking-tight text-stone-900">PO <span>Report</span></h2>
          <p className="mt-0.5 text-sm text-stone-500">Purchase orders overview with supplier and value analytics.</p>
        </div>

        {errorMessage && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{errorMessage}</div>}

        <section className="rounded-lg border border-stone-200 bg-white p-4 md:p-5 mb-6">
          <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-stone-700 mb-1">Search</label>
              <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="PO number, supplier, notes" className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2" />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">Status</label>
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as any)} className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2">
                <option value="all">All</option>
                <option value="pending">Pending</option>
                <option value="approved">Approved</option>
                <option value="received">Received</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">From Date</label>
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2" />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">To Date</label>
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2" />
            </div>
            <div className="md:col-span-2 flex items-end">
              <button type="button" onClick={() => fetchRows()} disabled={loading} className="w-full px-4 py-2 bg-stone-900 border border-transparent rounded-md text-sm font-semibold text-white disabled:opacity-60">{loading ? 'Loading...' : 'Refresh Data'}</button>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <button onClick={viewPdf} className="px-4 py-2 rounded-md text-sm font-medium border border-stone-300 bg-white text-stone-700 hover:bg-stone-50">View PDF</button>
            <button onClick={downloadPdf} className="px-4 py-2 rounded-md text-sm font-medium border border-stone-300 bg-white text-stone-700 hover:bg-stone-50">Download PDF</button>
            <button onClick={exportCsv} className="px-4 py-2 rounded-md text-sm font-medium border border-stone-300 bg-white text-stone-700 hover:bg-stone-50">Download CSV (Excel)</button>
          </div>
        </section>

        <section className="rounded-lg border border-stone-200 bg-white overflow-hidden">
          <div className="px-4 py-3 border-b border-stone-100 bg-stone-50 flex flex-wrap gap-3 text-sm text-stone-900">
            <span>Total: <strong>{summary.total}</strong></span>
            <span>Pending: <strong>{summary.pending}</strong></span>
            <span>Approved: <strong>{summary.approved}</strong></span>
            <span>Received: <strong>{summary.received}</strong></span>
            <span>Cancelled: <strong>{summary.cancelled}</strong></span>
            <span>Total Amount: <strong>{formatMoney(summary.totalAmount)}</strong></span>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-stone-200">
              <thead className="bg-stone-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">PO Number</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Order Date</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Supplier</th>
                  <th className="px-4 py-3 text-right text-xs font-medium text-stone-600">Items</th>
                  <th className="px-4 py-3 text-right text-xs font-medium text-stone-600">Qty</th>
                  <th className="px-4 py-3 text-right text-xs font-medium text-stone-600">Total Amount</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Status</th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-stone-100">
                {filteredRows.length === 0 ? (
                  <tr><td colSpan={7} className="px-4 py-10 text-center text-sm text-stone-500">No PO records found.</td></tr>
                ) : (
                  pagedRows.map((row, idx) => {
                    const itemCount = Array.isArray(row.items) ? row.items.length : 0;
                    const totalQty = Array.isArray(row.items) ? row.items.reduce((sum, it) => sum + Number(it.quantity || 0), 0) : 0;
                    return (
                      <tr key={row.id} className={idx % 2 === 0 ? 'bg-white' : 'bg-stone-50/40'}>
                        <td className="px-4 py-3 text-sm text-stone-700">{row.order_number || '-'}</td>
                        <td className="px-4 py-3 text-sm text-stone-700">{toDateLabel(row.order_date)}</td>
                        <td className="px-4 py-3 text-sm text-stone-900 font-medium">{row.supplier?.name || '-'}</td>
                        <td className="px-4 py-3 text-sm text-stone-700 text-right">{itemCount}</td>
                        <td className="px-4 py-3 text-sm text-stone-700 text-right">{totalQty}</td>
                        <td className="px-4 py-3 text-sm text-stone-900 font-semibold text-right">{formatMoney(row.total_amount)}</td>
                        <td className="px-4 py-3 text-sm"><span className="inline-flex px-2 py-1 rounded-full text-xs font-semibold bg-sky-100 text-sky-700">{row.status ? row.status.toUpperCase() : '-'}</span></td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col gap-3 border-t border-stone-100 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-sm text-stone-600">
              Showing {filteredRows.length === 0 ? 0 : pageStart + 1} to {Math.min(pageEnd, filteredRows.length)} of {filteredRows.length} records
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="text-sm text-stone-600">Rows:</label>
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
                className="rounded-md border border-stone-300 px-3 py-1 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Prev
              </button>
              <span className="text-sm text-stone-700">
                Page {currentPage} of {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                disabled={currentPage === totalPages}
                className="rounded-md border border-stone-300 px-3 py-1 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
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
