'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import axios from '@/lib/http';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

type InvoiceStatus = 'pending' | 'partial' | 'paid' | 'cancelled';

type CustomerInfo = {
  id: number;
  shop_name?: string;
  customer_code?: string;
};

type InvoiceRow = {
  id: number;
  invoice_number?: string;
  customer_id?: number;
  customer?: CustomerInfo | null;
  invoice_date?: string;
  due_date?: string | null;
  total?: number;
  paid_amount?: number;
  status?: InvoiceStatus;
};

type PaginatedResponse<T> = {
  data?: T[];
  next_page_url?: string | null;
};

type OutstandingRowsCache = {
  savedAt: number;
  rows: InvoiceRow[];
};

const OUTSTANDING_ROWS_CACHE_TTL_MS = 15 * 60 * 1000;

const todayAtMidnight = () => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
};

export default function DistributionOutstandingReportPage() {
  const [token, setToken] = useState('');
  const [accessReady, setAccessReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<InvoiceRow[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | InvoiceStatus>('all');
  const [agingFilter, setAgingFilter] = useState<'all' | 'current' | '1_30' | '31_60' | '61_plus'>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const router = useRouter();
  const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000';
  const getOutstandingCacheKey = (authToken: string) => `distribution_outstanding_rows_${authToken.slice(-16)}`;

  const hydrateRowsFromCache = (authToken?: string) => {
    if (typeof window === 'undefined') return false;
    const tokenToUse = authToken || token;
    if (!tokenToUse) return false;

    try {
      const raw = window.localStorage.getItem(getOutstandingCacheKey(tokenToUse));
      if (!raw) return false;

      const parsed = JSON.parse(raw) as OutstandingRowsCache | null;
      if (!parsed || !Array.isArray(parsed.rows)) return false;

      const age = Date.now() - Number(parsed.savedAt || 0);
      if (age > OUTSTANDING_ROWS_CACHE_TTL_MS) return false;

      setRows(parsed.rows);
      return true;
    } catch {
      return false;
    }
  };

  const saveRowsToCache = (nextRows: InvoiceRow[], authToken?: string) => {
    if (typeof window === 'undefined') return;
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;

    try {
      const payload: OutstandingRowsCache = {
        savedAt: Date.now(),
        rows: nextRows,
      };
      window.localStorage.setItem(getOutstandingCacheKey(tokenToUse), JSON.stringify(payload));
    } catch {
      // Ignore cache persistence failures.
    }
  };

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
          ...(Array.isArray(userData?.roles)
            ? userData.roles.map((role: any) => String(role?.name || role || ''))
            : []),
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
        const isAdminUser =
          !employeeId ||
          roleBlob.includes('super admin') ||
          roleBlob.includes('superadmin') ||
          roleBlob.includes('administrator') ||
          roleBlob.includes('admin');

        const hasReportPermission = permissionNames.some((permission: string) => permission.includes('report'));
        const isSalesRef =
          roleBlob.includes('sales ref') ||
          roleBlob.includes('sales representative') ||
          roleBlob.includes('sales_ref');

        if (!isAdminUser && !hasReportPermission && !isSalesRef) {
          router.push('/dashboard');
          return;
        }

        const hydrated = hydrateRowsFromCache(token);
        setAccessReady(true);
        void fetchRows(token, { silent: hydrated, progressive: true });
        return;
      } catch (error) {
        console.error('Error checking outstanding report access:', error);
        router.push('/dashboard');
      }
    };

    verifyAccess();
  }, [token, router]);

  const fetchRows = async (
    authToken?: string,
    options?: { silent?: boolean; progressive?: boolean }
  ) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;

    const silent = Boolean(options?.silent);
    const progressive = options?.progressive !== false;

    try {
      if (!silent) {
        setLoading(true);
      }
      setErrorMessage('');

      const allRows: InvoiceRow[] = [];
      let nextUrl: string | null = `${API_URL}/api/distribution/invoices?per_page=200&exclude_cancelled=1`;
      let pageCount = 0;

      while (nextUrl && pageCount < 50) {
        const response: { data: { data?: PaginatedResponse<InvoiceRow> } } = await axios.get(nextUrl, {
          headers: { Authorization: `Bearer ${tokenToUse}`, Accept: 'application/json' },
        });

        const payload = response.data?.data;
        const pageRows = Array.isArray(payload?.data) ? payload.data : [];
        allRows.push(...pageRows);

        if (progressive) {
          setRows([...allRows]);
        }

        nextUrl = payload?.next_page_url || null;
        pageCount += 1;
      }

      setRows(allRows);
      saveRowsToCache(allRows, tokenToUse);
    } catch (error) {
      console.error('Error fetching outstanding rows:', error);
      setErrorMessage('Failed to load outstanding data.');
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  };

  const parseAmount = (value?: number) => Number(value || 0);

  const getOutstanding = (row: InvoiceRow) => {
    const outstanding = parseAmount(row.total) - parseAmount(row.paid_amount);
    return outstanding > 0 ? outstanding : 0;
  };

  const getAgingDays = (row: InvoiceRow) => {
    if (!row.due_date) return 0;
    const due = new Date(row.due_date);
    if (Number.isNaN(due.getTime())) return 0;

    const diff = todayAtMidnight().getTime() - new Date(due.getFullYear(), due.getMonth(), due.getDate()).getTime();
    return Math.floor(diff / (1000 * 60 * 60 * 24));
  };

  const getAgingBucket = (row: InvoiceRow): 'current' | '1_30' | '31_60' | '61_plus' => {
    const days = getAgingDays(row);
    if (days <= 0) return 'current';
    if (days <= 30) return '1_30';
    if (days <= 60) return '31_60';
    return '61_plus';
  };

  const filteredRows = useMemo(() => {
    const term = search.trim().toLowerCase();

    return rows
      .filter((row) => String(row.status || '').toLowerCase() !== 'cancelled')
      .filter((row) => getOutstanding(row) > 0)
      .filter((row) => {
        if (statusFilter !== 'all' && row.status !== statusFilter) return false;
        if (agingFilter !== 'all' && getAgingBucket(row) !== agingFilter) return false;

        if (fromDate) {
          const d = row.invoice_date ? new Date(row.invoice_date) : null;
          if (!d || Number.isNaN(d.getTime()) || d < new Date(fromDate)) return false;
        }

        if (toDate) {
          const d = row.invoice_date ? new Date(row.invoice_date) : null;
          if (!d || Number.isNaN(d.getTime()) || d > new Date(toDate + 'T23:59:59')) return false;
        }

        if (!term) return true;

        const text = [
          row.invoice_number,
          row.customer?.shop_name,
          row.customer?.customer_code,
          row.status,
          row.invoice_date,
          row.due_date,
        ]
          .map((value) => String(value || '').toLowerCase())
          .join(' ');

        return text.includes(term);
      });
  }, [rows, search, statusFilter, agingFilter, fromDate, toDate]);

  const summary = useMemo(() => {
    const totalOutstanding = filteredRows.reduce((sum, row) => sum + getOutstanding(row), 0);

    const aging = {
      current: 0,
      oneTo30: 0,
      thirtyOneTo60: 0,
      sixtyOnePlus: 0,
    };

    filteredRows.forEach((row) => {
      const amount = getOutstanding(row);
      const bucket = getAgingBucket(row);

      if (bucket === 'current') aging.current += amount;
      if (bucket === '1_30') aging.oneTo30 += amount;
      if (bucket === '31_60') aging.thirtyOneTo60 += amount;
      if (bucket === '61_plus') aging.sixtyOnePlus += amount;
    });

    return {
      totalInvoices: filteredRows.length,
      totalOutstanding,
      aging,
    };
  }, [filteredRows]);

  const agingProgress = useMemo(() => {
    const total = Number(summary.totalOutstanding || 0);
    const toPct = (value: number) => (total > 0 ? (Number(value || 0) / total) * 100 : 0);

    return {
      currentPct: toPct(summary.aging.current),
      oneTo30Pct: toPct(summary.aging.oneTo30),
      thirtyOneTo60Pct: toPct(summary.aging.thirtyOneTo60),
      sixtyOnePlusPct: toPct(summary.aging.sixtyOnePlus),
    };
  }, [summary]);

  const totalPages = useMemo(
    () => Math.max(1, Math.ceil(filteredRows.length / pageSize)),
    [filteredRows.length, pageSize]
  );

  const pagedRows = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredRows.slice(start, start + pageSize);
  }, [filteredRows, currentPage, pageSize]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, statusFilter, agingFilter, fromDate, toDate, pageSize]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const toDateLabel = (value?: string | null) => {
    if (!value) return '-';
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return value;
    return parsed.toLocaleDateString();
  };

  const formatMoney = (value?: number) => {
    return Number(value || 0).toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  };

  const statusBadgeClass = (status?: InvoiceStatus) => {
    if (status === 'paid') return 'bg-emerald-100 text-emerald-700';
    if (status === 'partial') return 'bg-amber-100 text-amber-700';
    if (status === 'cancelled') return 'bg-stone-200 text-stone-700';
    return 'bg-red-100 text-red-700';
  };

  const agingBadgeClass = (bucket: string) => {
    if (bucket === 'current') return 'bg-emerald-100 text-emerald-700';
    if (bucket === '1_30') return 'bg-yellow-100 text-yellow-700';
    if (bucket === '31_60') return 'bg-orange-100 text-orange-700';
    return 'bg-red-100 text-red-700';
  };

  const agingLabel = (bucket: string) => {
    if (bucket === 'current') return 'Current';
    if (bucket === '1_30') return '1-30 Days';
    if (bucket === '31_60') return '31-60 Days';
    return '61+ Days';
  };

  const agingRowClass = (bucket: string, idx: number) => {
    if (bucket === 'current') return idx % 2 === 0 ? 'bg-emerald-50/40' : 'bg-emerald-50/20';
    if (bucket === '1_30') return idx % 2 === 0 ? 'bg-yellow-50/40' : 'bg-yellow-50/20';
    if (bucket === '31_60') return idx % 2 === 0 ? 'bg-orange-50/40' : 'bg-orange-50/20';
    return idx % 2 === 0 ? 'bg-red-50/40' : 'bg-red-50/20';
  };

  const rowToExport = (row: InvoiceRow) => {
    const bucket = getAgingBucket(row);
    return [
      row.invoice_number || '-',
      row.customer?.customer_code || '-',
      row.customer?.shop_name || '-',
      toDateLabel(row.invoice_date),
      toDateLabel(row.due_date),
      row.status ? row.status.toUpperCase() : '-',
      formatMoney(row.total),
      formatMoney(row.paid_amount),
      formatMoney(getOutstanding(row)),
      String(Math.max(0, getAgingDays(row))),
      agingLabel(bucket),
    ];
  };

  const exportCsv = () => {
    const headers = [
      'Invoice Number',
      'Customer Code',
      'Customer Name',
      'Invoice Date',
      'Due Date',
      'Status',
      'Total',
      'Paid',
      'Outstanding',
      'Aging Days',
      'Aging Bucket',
    ];

    const csvContent = [headers, ...filteredRows.map(rowToExport)]
      .map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');

    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `distribution-outstanding-report-${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const buildPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });

    doc.setFontSize(16);
    doc.text('Distribution Outstanding Report', 40, 40);

    doc.setFontSize(10);
    doc.text(`Generated: ${new Date().toLocaleString()}`, 40, 58);
    doc.text(`Status Filter: ${statusFilter === 'all' ? 'ALL' : statusFilter.toUpperCase()}`, 40, 72);
    doc.text(`Aging Filter: ${agingFilter === 'all' ? 'ALL' : agingLabel(agingFilter)}`, 40, 86);

    autoTable(doc, {
      startY: 100,
      head: [[
        'Invoice #',
        'Customer',
        'Invoice Date',
        'Due Date',
        'Status',
        'Total',
        'Paid',
        'Outstanding',
        'Aging Days',
        'Bucket',
      ]],
      body: filteredRows.map((row) => {
        const values = rowToExport(row);
        return [
          values[0],
          `${values[1]} - ${values[2]}`,
          values[3],
          values[4],
          values[5],
          values[6],
          values[7],
          values[8],
          values[9],
          values[10],
        ];
      }),
      theme: 'grid',
      styles: { fontSize: 8, cellPadding: 4 },
      headStyles: { fillColor: [22, 163, 74] },
      margin: { left: 20, right: 20 },
      didDrawPage: () => {
        doc.setFontSize(9);
        doc.text(
          `Total Invoices: ${summary.totalInvoices} | Total Outstanding: ${formatMoney(summary.totalOutstanding)} | Current: ${formatMoney(summary.aging.current)} | 1-30: ${formatMoney(summary.aging.oneTo30)} | 31-60: ${formatMoney(summary.aging.thirtyOneTo60)} | 61+: ${formatMoney(summary.aging.sixtyOnePlus)}`,
          20,
          doc.internal.pageSize.getHeight() - 20
        );
      },
    });

    return doc;
  };

  const viewPdf = () => {
    const doc = buildPdf();
    const url = doc.output('bloburl');
    window.open(url, '_blank');
  };

  const downloadPdf = () => {
    const doc = buildPdf();
    doc.save(`distribution-outstanding-report-${new Date().toISOString().split('T')[0]}.pdf`);
  };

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
          <h2 className="text-xl font-semibold tracking-tight text-stone-900">
            Outstanding <span>Report</span>
          </h2>
          <p className="mt-0.5 text-sm text-stone-500">Open invoice balances with aging analysis for distribution customers.</p>
        </div>

        {errorMessage && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {errorMessage}
          </div>
        )}

        <section className="rounded-lg border border-stone-200 bg-white p-4 md:p-5 mb-6">
          <div className="grid grid-cols-1 md:grid-cols-6 gap-3">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-stone-700 mb-1">Search</label>
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Invoice no, customer name, code"
                className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">Status</label>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | InvoiceStatus)}
                className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
              >
                <option value="all">All</option>
                <option value="pending">Pending</option>
                <option value="partial">Partial</option>
                <option value="paid">Paid</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">Aging</label>
              <select
                value={agingFilter}
                onChange={(e) => setAgingFilter(e.target.value as 'all' | 'current' | '1_30' | '31_60' | '61_plus')}
                className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
              >
                <option value="all">All</option>
                <option value="current">Current</option>
                <option value="1_30">1-30 Days</option>
                <option value="31_60">31-60 Days</option>
                <option value="61_plus">61+ Days</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">From Date</label>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">To Date</label>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
              />
            </div>
            <div className="md:col-span-6 flex justify-end">
              <button
                type="button"
                onClick={() => fetchRows(undefined, { silent: false, progressive: true })}
                disabled={loading}
                className="px-4 py-2 bg-stone-900 border border-transparent rounded-md text-sm font-semibold text-white disabled:opacity-60"
              >
                {loading ? 'Loading...' : 'Refresh Data'}
              </button>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <button onClick={viewPdf} className="px-4 py-2 rounded-md text-sm font-medium border border-stone-300 bg-white text-stone-700 hover:bg-stone-50">
              View PDF
            </button>
            <button onClick={downloadPdf} className="px-4 py-2 rounded-md text-sm font-medium border border-stone-300 bg-white text-stone-700 hover:bg-stone-50">
              Download PDF
            </button>
            <button onClick={exportCsv} className="px-4 py-2 rounded-md text-sm font-medium border border-stone-300 bg-white text-stone-700 hover:bg-stone-50">
              Download CSV (Excel)
            </button>
          </div>
        </section>

        <section className="rounded-lg border border-stone-200 bg-white overflow-hidden">
          <div className="px-4 py-3 border-b border-stone-100 bg-stone-50 flex flex-wrap gap-3 text-sm text-stone-900">
            <span>Open Invoices: <strong>{summary.totalInvoices}</strong></span>
            <span>Total Outstanding: <strong>{formatMoney(summary.totalOutstanding)}</strong></span>
            <span>Current: <strong>{formatMoney(summary.aging.current)}</strong></span>
            <span>1-30 Days: <strong>{formatMoney(summary.aging.oneTo30)}</strong></span>
            <span>31-60 Days: <strong>{formatMoney(summary.aging.thirtyOneTo60)}</strong></span>
            <span>61+ Days: <strong>{formatMoney(summary.aging.sixtyOnePlus)}</strong></span>
          </div>

          <div className="px-4 py-3 border-b border-stone-100 bg-white">
            <p className="mb-2 text-xs font-semibold text-stone-600">Aging Distribution</p>
            <div className="h-4 w-full overflow-hidden rounded-full border border-stone-200 bg-stone-100">
              <div className="flex h-full w-full">
                <div className="h-full bg-emerald-500" style={{ width: `${agingProgress.currentPct}%` }} title={`Current ${agingProgress.currentPct.toFixed(1)}%`} />
                <div className="h-full bg-yellow-500" style={{ width: `${agingProgress.oneTo30Pct}%` }} title={`1-30 Days ${agingProgress.oneTo30Pct.toFixed(1)}%`} />
                <div className="h-full bg-orange-500" style={{ width: `${agingProgress.thirtyOneTo60Pct}%` }} title={`31-60 Days ${agingProgress.thirtyOneTo60Pct.toFixed(1)}%`} />
                <div className="h-full bg-red-500" style={{ width: `${agingProgress.sixtyOnePlusPct}%` }} title={`61+ Days ${agingProgress.sixtyOnePlusPct.toFixed(1)}%`} />
              </div>
            </div>
            <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-1 text-emerald-700"><span className="h-2 w-2 rounded-full bg-emerald-500" />Current {agingProgress.currentPct.toFixed(1)}%</span>
              <span className="inline-flex items-center gap-1 rounded-full bg-yellow-50 px-2 py-1 text-yellow-700"><span className="h-2 w-2 rounded-full bg-yellow-500" />1-30 {agingProgress.oneTo30Pct.toFixed(1)}%</span>
              <span className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-2 py-1 text-orange-700"><span className="h-2 w-2 rounded-full bg-orange-500" />31-60 {agingProgress.thirtyOneTo60Pct.toFixed(1)}%</span>
              <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-1 text-red-700"><span className="h-2 w-2 rounded-full bg-red-500" />61+ {agingProgress.sixtyOnePlusPct.toFixed(1)}%</span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-stone-200">
              <thead className="bg-stone-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Invoice #</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Customer</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Invoice Date</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Due Date</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Status</th>
                  <th className="px-4 py-3 text-right text-xs font-medium text-stone-600">Total</th>
                  <th className="px-4 py-3 text-right text-xs font-medium text-stone-600">Paid</th>
                  <th className="px-4 py-3 text-right text-xs font-medium text-stone-600">Outstanding</th>
                  <th className="px-4 py-3 text-right text-xs font-medium text-stone-600">Aging Days</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Aging Bucket</th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-stone-100">
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="px-4 py-10 text-center text-sm text-stone-500">No outstanding invoice records found.</td>
                  </tr>
                ) : (
                  pagedRows.map((row, idx) => {
                    const bucket = getAgingBucket(row);
                    const rowKey = `${row.id}-${row.invoice_number || 'no-invoice'}-${row.customer_id || 0}-${row.invoice_date || 'no-date'}-${idx}`;
                    return (
                      <tr key={rowKey} className={agingRowClass(bucket, idx)}>
                        <td className="px-4 py-3 text-sm text-stone-700">{row.invoice_number || '-'}</td>
                        <td className="px-4 py-3 text-sm text-stone-900 font-medium">
                          {(row.customer?.customer_code || '-') + ' - ' + (row.customer?.shop_name || '-')}
                        </td>
                        <td className="px-4 py-3 text-sm text-stone-700">{toDateLabel(row.invoice_date)}</td>
                        <td className="px-4 py-3 text-sm text-stone-700">{toDateLabel(row.due_date)}</td>
                        <td className="px-4 py-3 text-sm">
                          <span className={`inline-flex px-2 py-1 rounded-full text-xs font-semibold ${statusBadgeClass(row.status)}`}>
                            {row.status ? row.status.toUpperCase() : '-'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-sm text-right text-stone-700">{formatMoney(row.total)}</td>
                        <td className="px-4 py-3 text-sm text-right text-stone-700">{formatMoney(row.paid_amount)}</td>
                        <td className="px-4 py-3 text-sm text-right text-stone-900 font-semibold">{formatMoney(getOutstanding(row))}</td>
                        <td className="px-4 py-3 text-sm text-right text-stone-700">{Math.max(0, getAgingDays(row))}</td>
                        <td className="px-4 py-3 text-sm">
                          <span className={`inline-flex px-2 py-1 rounded-full text-xs font-semibold ${agingBadgeClass(bucket)}`}>
                            {agingLabel(bucket)}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {filteredRows.length > 0 && (
            <div className="flex flex-col gap-3 border-t border-stone-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-stone-600">
                Showing {(currentPage - 1) * pageSize + 1}
                {' - '}
                {Math.min(currentPage * pageSize, filteredRows.length)}
                {' of '}
                {filteredRows.length} records
              </p>

              <div className="flex flex-wrap items-center gap-2">
                <label className="text-xs text-stone-600">Rows:</label>
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value) || 20)}
                  className="rounded-md border border-stone-300 bg-white px-2 py-1 text-xs text-stone-900"
                >
                  <option value={10}>10</option>
                  <option value={20}>20</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>

                <button
                  type="button"
                  onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                  disabled={currentPage <= 1}
                  className="rounded-md border border-stone-300 bg-white px-3 py-1 text-xs text-stone-700 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Previous
                </button>

                <span className="text-xs text-stone-600">Page {currentPage} of {totalPages}</span>

                <button
                  type="button"
                  onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                  disabled={currentPage >= totalPages}
                  className="rounded-md border border-stone-300 bg-white px-3 py-1 text-xs text-stone-700 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
