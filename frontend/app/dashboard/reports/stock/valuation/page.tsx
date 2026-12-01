'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import axios from '@/lib/http';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

type InventoryRow = {
  id: number;
  code?: string;
  name?: string;
  category?: string;
  type?: 'raw_material' | 'finished_good';
  current_stock?: number;
  unit_price?: number;
  status?: 'active' | 'inactive';
};

type Paginated<T> = {
  data?: T[];
  next_page_url?: string | null;
};

export default function FullStockValuationReportPage() {
  const [token, setToken] = useState('');
  const [accessReady, setAccessReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<InventoryRow[]>([]);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'raw_material' | 'finished_good'>('all');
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
    const boot = async () => {
      try {
        await fetchRows(token);
      } finally {
        setAccessReady(true);
      }
    };
    boot();
  }, [token]);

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
        allRows.push(...(Array.isArray(payload?.data) ? payload.data : []));
        nextUrl = payload?.next_page_url || null;
        pageCount += 1;
      }

      setRows(allRows);
    } catch (error) {
      console.error('Error loading stock valuation report:', error);
      setRows([]);
      setErrorMessage('Failed to load stock valuation report.');
    } finally {
      setLoading(false);
    }
  };

  const filteredRows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (typeFilter !== 'all' && r.type !== typeFilter) return false;
      if (!term) return true;
      return [r.code, r.name, r.category].map((v) => String(v || '').toLowerCase()).join(' ').includes(term);
    });
  }, [rows, search, typeFilter]);

  const withValues = useMemo(() => filteredRows.map((r) => ({ ...r, stock_value: Number(r.current_stock || 0) * Number(r.unit_price || 0) })), [filteredRows]);

  const totalPages = Math.max(1, Math.ceil(withValues.length / rowsPerPage));
  const pageStart = (currentPage - 1) * rowsPerPage;
  const pageEnd = pageStart + rowsPerPage;
  const pagedRows = withValues.slice(pageStart, pageEnd);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, typeFilter, rowsPerPage]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const summary = useMemo(() => {
    const totalItems = withValues.length;
    const totalValue = withValues.reduce((sum, r) => sum + r.stock_value, 0);
    const rawValue = withValues.filter((r) => r.type === 'raw_material').reduce((sum, r) => sum + r.stock_value, 0);
    const finishedValue = withValues.filter((r) => r.type === 'finished_good').reduce((sum, r) => sum + r.stock_value, 0);
    return { totalItems, totalValue, rawValue, finishedValue };
  }, [withValues]);

  const fmt = (n?: number) => Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const toType = (v?: string) => (v ? v.replace('_', ' ').toUpperCase() : '-');
  const rowToExport = (r: any) => [r.code || '-', r.name || '-', toType(r.type), r.category || '-', fmt(r.current_stock), fmt(r.unit_price), fmt(r.stock_value)];

  const exportCsv = () => {
    const headers = ['Code', 'Item', 'Type', 'Category', 'Stock Qty', 'Unit Price', 'Stock Value'];
    const csv = [headers, ...withValues.map(rowToExport)].map((line) => line.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `full-stock-valuation-report-${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const buildPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    doc.setFontSize(16);
    doc.text('Full Stock Valuation Report', 40, 40);
    autoTable(doc, {
      startY: 60,
      head: [['Code', 'Item', 'Type', 'Category', 'Stock Qty', 'Unit Price', 'Stock Value']],
      body: withValues.map(rowToExport),
      theme: 'grid',
      styles: { fontSize: 8, cellPadding: 4 },
      headStyles: { fillColor: [190, 24, 93] },
      margin: { left: 20, right: 20 },
      didDrawPage: () => {
        doc.setFontSize(9);
        doc.text(`Summary - Items: ${summary.totalItems}, Total: ${fmt(summary.totalValue)}, Raw: ${fmt(summary.rawValue)}, Finished: ${fmt(summary.finishedValue)}`, 20, doc.internal.pageSize.getHeight() - 20);
      },
    });
    return doc;
  };

  if (!token || !accessReady) return <div className="flex min-h-[50vh] items-center justify-center"><PageSkeleton /></div>;

  return (
    <div className="text-stone-900">
      <main className="w-full">
        <h2 className="text-xl font-semibold tracking-tight text-stone-900">Full Stock Valuation Report</h2>
        <p className="text-stone-900 mb-6">Inventory value by item and overall totals.</p>
        {errorMessage && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{errorMessage}</div>}

        <section className="rounded-lg border border-stone-200 bg-white p-4 mb-6">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search code, item, category" className="md:col-span-2 rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2" />
            <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as any)} className="rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"><option value="all">All Types</option><option value="raw_material">Raw Material</option><option value="finished_good">Finished Good</option></select>
            <button onClick={() => fetchRows()} disabled={loading} className="px-4 py-2 bg-stone-900 rounded-md text-sm font-semibold text-white disabled:opacity-60">{loading ? 'Loading...' : 'Refresh Data'}</button>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <button onClick={() => window.open(buildPdf().output('bloburl'), '_blank')} className="px-4 py-2 rounded-md text-sm font-medium border border-stone-300 bg-white text-stone-700 hover:bg-stone-50">View PDF</button>
            <button onClick={() => buildPdf().save(`full-stock-valuation-report-${new Date().toISOString().split('T')[0]}.pdf`)} className="px-4 py-2 rounded-md text-sm font-medium border border-stone-300 bg-white text-stone-700 hover:bg-stone-50">Download PDF</button>
            <button onClick={exportCsv} className="px-4 py-2 rounded-md text-sm font-medium border border-stone-300 bg-white text-stone-700 hover:bg-stone-50">Download CSV (Excel)</button>
          </div>
        </section>

        <section className="rounded-lg border border-stone-200 bg-white overflow-hidden">
          <div className="px-4 py-3 border-b border-stone-100 bg-pink-50 flex flex-wrap gap-3 text-sm text-stone-900"><span>Items: <strong>{summary.totalItems}</strong></span><span>Total Value: <strong>{fmt(summary.totalValue)}</strong></span><span>Raw Value: <strong>{fmt(summary.rawValue)}</strong></span><span>Finished Value: <strong>{fmt(summary.finishedValue)}</strong></span></div>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-stone-200"><thead className="bg-stone-50"><tr><th className="px-4 py-3 text-left text-xs font-medium text-stone-900">Code</th><th className="px-4 py-3 text-left text-xs font-medium text-stone-900">Item</th><th className="px-4 py-3 text-left text-xs font-medium text-stone-900">Type</th><th className="px-4 py-3 text-left text-xs font-medium text-stone-900">Category</th><th className="px-4 py-3 text-right text-xs font-medium text-stone-900">Qty</th><th className="px-4 py-3 text-right text-xs font-medium text-stone-900">Unit Price</th><th className="px-4 py-3 text-right text-xs font-medium text-stone-900">Value</th></tr></thead>
              <tbody className="bg-white divide-y divide-stone-100">{withValues.length === 0 ? <tr><td colSpan={7} className="px-4 py-10 text-center text-sm text-stone-900">No valuation records found.</td></tr> : pagedRows.map((r, i) => <tr key={r.id} className={i % 2 === 0 ? 'bg-white' : 'bg-stone-50/40'}><td className="px-4 py-3 text-sm text-stone-900">{r.code || '-'}</td><td className="px-4 py-3 text-sm text-stone-900 font-medium">{r.name || '-'}</td><td className="px-4 py-3 text-sm text-stone-900">{toType(r.type)}</td><td className="px-4 py-3 text-sm text-stone-900">{r.category || '-'}</td><td className="px-4 py-3 text-sm text-stone-900 text-right">{fmt(r.current_stock)}</td><td className="px-4 py-3 text-sm text-stone-900 text-right">{fmt(r.unit_price)}</td><td className="px-4 py-3 text-sm text-stone-900 font-semibold text-right">{fmt(r.stock_value)}</td></tr>)}</tbody></table>
          </div>

          <div className="flex flex-col gap-3 border-t border-stone-100 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-sm text-stone-900">
              Showing {withValues.length === 0 ? 0 : pageStart + 1} to {Math.min(pageEnd, withValues.length)} of {withValues.length} records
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
              <span className="text-sm text-stone-900">Page {currentPage} of {totalPages}</span>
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
