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
  unit?: string;
  current_stock?: number;
  minimum_stock?: number;
  maximum_stock?: number;
  unit_price?: number;
  status?: 'active' | 'inactive';
};

type Paginated<T> = {
  data?: T[];
  next_page_url?: string | null;
};

export default function FinishedGoodStockReportPage() {
  const [token, setToken] = useState('');
  const [accessReady, setAccessReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<InventoryRow[]>([]);
  const [search, setSearch] = useState('');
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
      let nextUrl: string | null = `${API_URL}/api/stock/inventory?per_page=200&type=finished_good`;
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
      console.error('Error loading finished goods report:', error);
      setRows([]);
      setErrorMessage('Failed to load finished goods stock report.');
    } finally {
      setLoading(false);
    }
  };

  const isLow = (r: InventoryRow) => Number(r.current_stock || 0) <= Number(r.minimum_stock || 0);
  const isOut = (r: InventoryRow) => Number(r.current_stock || 0) <= 0;

  const filteredRows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (stockFilter === 'low' && !isLow(r)) return false;
      if (stockFilter === 'out' && !isOut(r)) return false;
      if (!term) return true;
      return [r.code, r.name, r.category].map((v) => String(v || '').toLowerCase()).join(' ').includes(term);
    });
  }, [rows, search, stockFilter]);

  const summary = useMemo(() => ({
    total: filteredRows.length,
    low: filteredRows.filter(isLow).length,
    out: filteredRows.filter(isOut).length,
  }), [filteredRows]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / rowsPerPage));
  const pageStart = (currentPage - 1) * rowsPerPage;
  const pageEnd = pageStart + rowsPerPage;
  const pagedRows = filteredRows.slice(pageStart, pageEnd);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, stockFilter, rowsPerPage]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const qty = (n?: number) => Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const rowToExport = (r: InventoryRow) => [r.code || '-', r.name || '-', r.category || '-', qty(r.current_stock), qty(r.minimum_stock), qty(r.maximum_stock), r.unit || '-'];

  const exportCsv = () => {
    const headers = ['Code', 'Item', 'Category', 'Current', 'Min', 'Max', 'Unit'];
    const csv = [headers, ...filteredRows.map(rowToExport)].map((line) => line.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `finished-good-stock-report-${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const buildPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    doc.setFontSize(16);
    doc.text('Finished Good Stock Report', 40, 40);
    autoTable(doc, {
      startY: 60,
      head: [['Code', 'Item', 'Category', 'Current', 'Min', 'Max', 'Unit']],
      body: filteredRows.map(rowToExport),
      theme: 'grid',
      styles: { fontSize: 8, cellPadding: 4 },
      headStyles: { fillColor: [37, 99, 235] },
      margin: { left: 20, right: 20 },
    });
    return doc;
  };

  if (!token || !accessReady) return <div className="flex min-h-[50vh] items-center justify-center"><PageSkeleton /></div>;

  return (
    <div className="text-stone-900">
      <main className="w-full">
        <h2 className="text-xl font-semibold tracking-tight text-stone-900">Finished Good Stock Report</h2>
        <p className="text-stone-900 mb-6">Finished goods availability and stock-risk overview.</p>
        {errorMessage && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{errorMessage}</div>}

        <section className="rounded-lg border border-stone-200 bg-white p-4 mb-6">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search code, item, category" className="md:col-span-2 rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2" />
            <select value={stockFilter} onChange={(e) => setStockFilter(e.target.value as any)} className="rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"><option value="all">All Levels</option><option value="low">Low Stock</option><option value="out">Out of Stock</option></select>
            <button onClick={() => fetchRows()} disabled={loading} className="px-4 py-2 bg-stone-900 rounded-md text-sm font-semibold text-white disabled:opacity-60">{loading ? 'Loading...' : 'Refresh Data'}</button>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <button onClick={() => window.open(buildPdf().output('bloburl'), '_blank')} className="px-4 py-2 rounded-md text-sm font-medium border border-stone-300 bg-white text-stone-700 hover:bg-stone-50">View PDF</button>
            <button onClick={() => buildPdf().save(`finished-good-stock-report-${new Date().toISOString().split('T')[0]}.pdf`)} className="px-4 py-2 rounded-md text-sm font-medium border border-stone-300 bg-white text-stone-700 hover:bg-stone-50">Download PDF</button>
            <button onClick={exportCsv} className="px-4 py-2 rounded-md text-sm font-medium border border-stone-300 bg-white text-stone-700 hover:bg-stone-50">Download CSV (Excel)</button>
          </div>
        </section>

        <section className="rounded-lg border border-stone-200 bg-white overflow-hidden">
          <div className="px-4 py-3 border-b border-stone-100 bg-blue-50 flex flex-wrap gap-3 text-sm text-stone-900"><span>Total: <strong>{summary.total}</strong></span><span>Low: <strong>{summary.low}</strong></span><span>Out: <strong>{summary.out}</strong></span></div>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-stone-200"><thead className="bg-stone-50"><tr><th className="px-4 py-3 text-left text-xs font-medium text-stone-900">Code</th><th className="px-4 py-3 text-left text-xs font-medium text-stone-900">Item</th><th className="px-4 py-3 text-left text-xs font-medium text-stone-900">Category</th><th className="px-4 py-3 text-right text-xs font-medium text-stone-900">Current</th><th className="px-4 py-3 text-right text-xs font-medium text-stone-900">Min</th><th className="px-4 py-3 text-right text-xs font-medium text-stone-900">Max</th></tr></thead>
              <tbody className="bg-white divide-y divide-stone-100">{filteredRows.length === 0 ? <tr><td colSpan={6} className="px-4 py-10 text-center text-sm text-stone-900">No finished goods found.</td></tr> : pagedRows.map((r, i) => <tr key={r.id} className={i % 2 === 0 ? 'bg-white' : 'bg-stone-50/40'}><td className="px-4 py-3 text-sm text-stone-900">{r.code || '-'}</td><td className="px-4 py-3 text-sm text-stone-900 font-medium">{r.name || '-'}</td><td className="px-4 py-3 text-sm text-stone-900">{r.category || '-'}</td><td className="px-4 py-3 text-sm text-stone-900 text-right">{qty(r.current_stock)}</td><td className="px-4 py-3 text-sm text-stone-900 text-right">{qty(r.minimum_stock)}</td><td className="px-4 py-3 text-sm text-stone-900 text-right">{qty(r.maximum_stock)}</td></tr>)}</tbody></table>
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
