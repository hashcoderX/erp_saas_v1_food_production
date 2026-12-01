'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import axios from '@/lib/http';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

type PaymentMethod = 'cash' | 'check' | 'bank_transfer';
type PaymentStatus = 'received' | 'cleared' | 'bounced' | 'pending';

type CustomerInfo = {
  id: number;
  shop_name?: string;
  customer_code?: string;
};

type InvoiceInfo = {
  id: number;
  invoice_number?: string;
  total?: number;
  paid_amount?: number;
  status?: string;
};

type PaymentRow = {
  id: number;
  payment_number?: string;
  distribution_invoice_id?: number | null;
  customer_id?: number;
  customer?: CustomerInfo | null;
  invoice?: InvoiceInfo | null;
  payment_date?: string;
  amount?: number;
  payment_method?: PaymentMethod;
  reference_no?: string;
  bank_name?: string;
  status?: PaymentStatus;
  notes?: string;
};

type PaginatedResponse<T> = {
  data?: T[];
  next_page_url?: string | null;
  last_page?: number;
};

type CollectionReportCache = {
  savedAt: number;
  rows: PaymentRow[];
};

export default function DistributionCollectionReportPage() {
  const [token, setToken] = useState('');
  const [accessReady, setAccessReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<PaymentRow[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | PaymentStatus>('all');
  const [methodFilter, setMethodFilter] = useState<'all' | PaymentMethod>('all');
  const [customerFilter, setCustomerFilter] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(20);
  const [loadProgress, setLoadProgress] = useState({ loadedPages: 0, totalPages: 0 });

  const router = useRouter();
  const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000';
  const CACHE_TTL_MS = 15 * 60 * 1000;

  const getCacheKey = useCallback((authToken: string) => {
    const tokenSuffix = String(authToken || '').slice(-16) || 'anonymous';
    return `distribution-collection-report-cache-v1-${tokenSuffix}`;
  }, []);

  const readRowsCache = useCallback((authToken: string): PaymentRow[] | null => {
    try {
      const raw = localStorage.getItem(getCacheKey(authToken));
      if (!raw) return null;
      const parsed = JSON.parse(raw) as CollectionReportCache;
      if (!parsed || typeof parsed.savedAt !== 'number' || !Array.isArray(parsed.rows)) return null;
      if (Date.now() - parsed.savedAt > CACHE_TTL_MS) return null;
      return parsed.rows;
    } catch {
      return null;
    }
  }, [CACHE_TTL_MS, getCacheKey]);

  const writeRowsCache = useCallback((authToken: string, reportRows: PaymentRow[]) => {
    try {
      const payload: CollectionReportCache = {
        savedAt: Date.now(),
        rows: reportRows,
      };
      localStorage.setItem(getCacheKey(authToken), JSON.stringify(payload));
    } catch {
      // Ignore localStorage quota/serialization errors.
    }
  }, [getCacheKey]);

  const getRowStableKey = useCallback((row: PaymentRow) => {
    return [
      String(row.id || ''),
      String(row.payment_number || ''),
      String(row.distribution_invoice_id || ''),
      String(row.customer_id || ''),
      String(row.payment_date || ''),
      String(row.amount || ''),
      String(row.reference_no || ''),
      String(row.bank_name || ''),
    ].join('|');
  }, []);

  const mergeRows = useCallback((currentRows: PaymentRow[], incomingRows: PaymentRow[]) => {
    const map = new Map<string, PaymentRow>();
    [...currentRows, ...incomingRows].forEach((row) => {
      const key = getRowStableKey(row);
      if (!map.has(key)) {
        map.set(key, row);
      }
    });
    return Array.from(map.values());
  }, [getRowStableKey]);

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

        const cachedRows = readRowsCache(token);
        const cacheHasData = Boolean(cachedRows && cachedRows.length > 0);

        if (cacheHasData) {
          setRows(cachedRows || []);
        }

        setAccessReady(true);

        if (!cacheHasData) {
          await fetchRows(token, { skipLoading: false });
        } else {
          void fetchRows(token, { skipLoading: true });
        }
      } catch (error) {
        console.error('Error checking collection report access:', error);
        router.push('/dashboard');
      } finally {
        setAccessReady(true);
      }
    };

    verifyAccess();
  }, [token, router, readRowsCache]);

  const fetchRows = async (authToken?: string, options?: { skipLoading?: boolean }) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;

    try {
      if (!options?.skipLoading) setLoading(true);
      setErrorMessage('');

      const firstPageUrl = `${API_URL}/api/distribution/payments?per_page=200&page=1`;
      const firstResponse: { data: { data?: PaginatedResponse<PaymentRow> } } = await axios.get(firstPageUrl, {
        headers: { Authorization: `Bearer ${tokenToUse}`, Accept: 'application/json' },
      });

      const firstPayload = firstResponse.data?.data;
      const firstRows = Array.isArray(firstPayload?.data) ? firstPayload.data : [];
      const firstTotalPages = Math.max(1, Number(firstPayload?.last_page || 1));

      setRows(firstRows);
      setLoadProgress({ loadedPages: 1, totalPages: firstTotalPages });
      writeRowsCache(tokenToUse, firstRows);

      let nextUrl: string | null = firstPayload?.next_page_url || null;
      let pageCount = 1;

      while (nextUrl && pageCount < 50) {
        const response: { data: { data?: PaginatedResponse<PaymentRow> } } = await axios.get(nextUrl, {
          headers: { Authorization: `Bearer ${tokenToUse}`, Accept: 'application/json' },
        });

        const payload = response.data?.data;
        const pageRows = Array.isArray(payload?.data) ? payload.data : [];

        setRows((previousRows) => {
          const merged = mergeRows(previousRows, pageRows);
          writeRowsCache(tokenToUse, merged);
          return merged;
        });

        nextUrl = payload?.next_page_url || null;
        pageCount += 1;
        const reportedTotalPages = Math.max(pageCount, Number(payload?.last_page || firstTotalPages));
        setLoadProgress({ loadedPages: pageCount, totalPages: reportedTotalPages });
      }

      setLoadProgress((previous) => ({
        loadedPages: Math.max(previous.loadedPages, previous.totalPages || previous.loadedPages),
        totalPages: Math.max(previous.totalPages, previous.loadedPages),
      }));
    } catch (error) {
      console.error('Error fetching collection report rows:', error);
      setRows((previousRows) => {
        if (previousRows.length > 0) {
          setErrorMessage('Some pages failed to load. Showing available collection data.');
          return previousRows;
        }

        setErrorMessage('Failed to load collection report data.');
        return [];
      });
    } finally {
      setLoading(false);
    }
  };

  const customerOptions = useMemo(() => {
    return Array.from(
      new Set(
        rows
          .map((row) => row.customer?.shop_name)
          .filter((name): name is string => Boolean(name && name.trim()))
      )
    ).sort();
  }, [rows]);

  const parseAmount = (value?: number) => Number(value || 0);

  const filteredRows = useMemo(() => {
    const term = search.trim().toLowerCase();

    return rows.filter((row) => {
      if (statusFilter !== 'all' && row.status !== statusFilter) return false;
      if (methodFilter !== 'all' && row.payment_method !== methodFilter) return false;
      if (customerFilter !== 'all' && String(row.customer?.shop_name || '') !== customerFilter) return false;

      if (fromDate) {
        const d = row.payment_date ? new Date(row.payment_date) : null;
        if (!d || Number.isNaN(d.getTime()) || d < new Date(fromDate)) return false;
      }

      if (toDate) {
        const d = row.payment_date ? new Date(row.payment_date) : null;
        if (!d || Number.isNaN(d.getTime()) || d > new Date(toDate + 'T23:59:59')) return false;
      }

      if (!term) return true;

      const text = [
        row.payment_number,
        row.customer?.shop_name,
        row.customer?.customer_code,
        row.payment_method,
        row.status,
        row.reference_no,
        row.bank_name,
        row.invoice?.invoice_number,
      ]
        .map((value) => String(value || '').toLowerCase())
        .join(' ');

      return text.includes(term);
    });
  }, [rows, search, statusFilter, methodFilter, customerFilter, fromDate, toDate]);

  const summary = useMemo(() => {
    const totalCollections = filteredRows.reduce((sum, row) => sum + parseAmount(row.amount), 0);

    const methodTotals = {
      cash: filteredRows.filter((row) => row.payment_method === 'cash').reduce((sum, row) => sum + parseAmount(row.amount), 0),
      check: filteredRows.filter((row) => row.payment_method === 'check').reduce((sum, row) => sum + parseAmount(row.amount), 0),
      bank_transfer: filteredRows.filter((row) => row.payment_method === 'bank_transfer').reduce((sum, row) => sum + parseAmount(row.amount), 0),
    };

    const statusCounts = {
      received: filteredRows.filter((row) => row.status === 'received').length,
      cleared: filteredRows.filter((row) => row.status === 'cleared').length,
      bounced: filteredRows.filter((row) => row.status === 'bounced').length,
      pending: filteredRows.filter((row) => row.status === 'pending').length,
    };

    return {
      totalPayments: filteredRows.length,
      totalCollections,
      methodTotals,
      statusCounts,
    };
  }, [filteredRows]);

  const totalPages = useMemo(() => Math.max(1, Math.ceil(filteredRows.length / rowsPerPage)), [filteredRows.length, rowsPerPage]);

  const paginatedRows = useMemo(() => {
    const startIndex = (currentPage - 1) * rowsPerPage;
    return filteredRows.slice(startIndex, startIndex + rowsPerPage);
  }, [filteredRows, currentPage, rowsPerPage]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, statusFilter, methodFilter, customerFilter, fromDate, toDate, rowsPerPage]);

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

  const paymentMethodLabel = (value?: PaymentMethod) => {
    if (value === 'bank_transfer') return 'Bank Transfer';
    if (value === 'check') return 'Check';
    return 'Cash';
  };

  const methodBadgeClass = (method?: PaymentMethod) => {
    if (method === 'bank_transfer') return 'bg-blue-100 text-blue-700';
    if (method === 'check') return 'bg-purple-100 text-purple-700';
    return 'bg-emerald-100 text-emerald-700';
  };

  const statusBadgeClass = (status?: PaymentStatus) => {
    if (status === 'cleared') return 'bg-emerald-100 text-emerald-700';
    if (status === 'received') return 'bg-blue-100 text-blue-700';
    if (status === 'pending') return 'bg-amber-100 text-amber-700';
    return 'bg-red-100 text-red-700';
  };

  const rowToExport = (row: PaymentRow) => {
    return [
      row.payment_number || '-',
      row.invoice?.invoice_number || '-',
      row.customer?.customer_code || '-',
      row.customer?.shop_name || '-',
      toDateLabel(row.payment_date),
      paymentMethodLabel(row.payment_method),
      row.status ? row.status.toUpperCase() : '-',
      formatMoney(row.amount),
      row.reference_no || '-',
      row.bank_name || '-',
    ];
  };

  const exportCsv = () => {
    const headers = [
      'Payment Number',
      'Invoice Number',
      'Customer Code',
      'Customer Name',
      'Payment Date',
      'Method',
      'Status',
      'Amount',
      'Reference No',
      'Bank Name',
    ];

    const csvContent = [headers, ...filteredRows.map(rowToExport)]
      .map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');

    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `distribution-collection-report-${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const buildPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });

    doc.setFontSize(16);
    doc.text('Distribution Collection Report', 40, 40);

    doc.setFontSize(10);
    doc.text(`Generated: ${new Date().toLocaleString()}`, 40, 58);
    doc.text(`Status Filter: ${statusFilter === 'all' ? 'ALL' : statusFilter.toUpperCase()}`, 40, 72);
    doc.text(`Method Filter: ${methodFilter === 'all' ? 'ALL' : paymentMethodLabel(methodFilter)}`, 40, 86);

    autoTable(doc, {
      startY: 100,
      head: [[
        'Payment #',
        'Invoice #',
        'Customer',
        'Date',
        'Method',
        'Status',
        'Amount',
        'Ref No',
        'Bank',
      ]],
      body: filteredRows.map((row) => {
        const values = rowToExport(row);
        return [
          values[0],
          values[1],
          `${values[2]} - ${values[3]}`,
          values[4],
          values[5],
          values[6],
          values[7],
          values[8],
          values[9],
        ];
      }),
      theme: 'grid',
      styles: { fontSize: 8, cellPadding: 4 },
      headStyles: { fillColor: [22, 163, 74] },
      margin: { left: 20, right: 20 },
      didDrawPage: () => {
        doc.setFontSize(9);
        doc.text(
          `Payments: ${summary.totalPayments} | Total: ${formatMoney(summary.totalCollections)} | Cash: ${formatMoney(summary.methodTotals.cash)} | Check: ${formatMoney(summary.methodTotals.check)} | Bank Transfer: ${formatMoney(summary.methodTotals.bank_transfer)}`,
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
    doc.save(`distribution-collection-report-${new Date().toISOString().split('T')[0]}.pdf`);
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
            Collection <span>Report</span>
          </h2>
          <p className="mt-0.5 text-sm text-stone-500">Collections by customer, payment method and status with export-ready insights.</p>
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
                placeholder="Payment no, invoice no, customer, ref"
                className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">Status</label>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | PaymentStatus)}
                className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
              >
                <option value="all">All</option>
                <option value="received">Received</option>
                <option value="cleared">Cleared</option>
                <option value="pending">Pending</option>
                <option value="bounced">Bounced</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">Method</label>
              <select
                value={methodFilter}
                onChange={(e) => setMethodFilter(e.target.value as 'all' | PaymentMethod)}
                className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
              >
                <option value="all">All</option>
                <option value="cash">Cash</option>
                <option value="check">Check</option>
                <option value="bank_transfer">Bank Transfer</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">Customer</label>
              <select
                value={customerFilter}
                onChange={(e) => setCustomerFilter(e.target.value)}
                className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
              >
                <option value="all">All</option>
                {customerOptions.map((customerName) => (
                  <option key={customerName} value={customerName}>{customerName}</option>
                ))}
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
                onClick={() => fetchRows(undefined, { skipLoading: false })}
                disabled={loading}
                className="px-4 py-2 bg-stone-900 border border-transparent rounded-md text-sm font-semibold text-white disabled:opacity-60"
              >
                {loading ? 'Loading...' : 'Refresh Data'}
              </button>
            </div>
          </div>

          {loading && (
            <div className="mt-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
              Loading latest first, then remaining pages...
              {loadProgress.totalPages > 0 ? ` (${Math.min(loadProgress.loadedPages, loadProgress.totalPages)}/${loadProgress.totalPages})` : ''}
            </div>
          )}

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
            <span>Total Payments: <strong>{summary.totalPayments}</strong></span>
            <span>Total Collection: <strong>{formatMoney(summary.totalCollections)}</strong></span>
            <span>Cash: <strong>{formatMoney(summary.methodTotals.cash)}</strong></span>
            <span>Check: <strong>{formatMoney(summary.methodTotals.check)}</strong></span>
            <span>Bank Transfer: <strong>{formatMoney(summary.methodTotals.bank_transfer)}</strong></span>
            <span>Cleared: <strong>{summary.statusCounts.cleared}</strong></span>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-stone-200">
              <thead className="bg-stone-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Payment #</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Invoice #</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Customer</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Date</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Method</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Status</th>
                  <th className="px-4 py-3 text-right text-xs font-medium text-stone-600">Amount</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Reference</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Bank</th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-stone-100">
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-10 text-center text-sm text-stone-500">No collection records found.</td>
                  </tr>
                ) : (
                  paginatedRows.map((row, idx) => {
                    const stableKey = `${getRowStableKey(row)}|${idx}`;
                    return (
                    <tr key={stableKey} className={idx % 2 === 0 ? 'bg-white' : 'bg-stone-50/40'}>
                      <td className="px-4 py-3 text-sm text-stone-700">{row.payment_number || '-'}</td>
                      <td className="px-4 py-3 text-sm text-stone-700">{row.invoice?.invoice_number || '-'}</td>
                      <td className="px-4 py-3 text-sm text-stone-900 font-medium">
                        {(row.customer?.customer_code || '-') + ' - ' + (row.customer?.shop_name || '-')}
                      </td>
                      <td className="px-4 py-3 text-sm text-stone-700">{toDateLabel(row.payment_date)}</td>
                      <td className="px-4 py-3 text-sm">
                        <span className={`inline-flex px-2 py-1 rounded-full text-xs font-semibold ${methodBadgeClass(row.payment_method)}`}>
                          {paymentMethodLabel(row.payment_method)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-sm">
                        <span className={`inline-flex px-2 py-1 rounded-full text-xs font-semibold ${statusBadgeClass(row.status)}`}>
                          {row.status ? row.status.toUpperCase() : '-'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-sm text-right text-stone-900 font-semibold">{formatMoney(row.amount)}</td>
                      <td className="px-4 py-3 text-sm text-stone-700">{row.reference_no || '-'}</td>
                      <td className="px-4 py-3 text-sm text-stone-700">{row.bank_name || '-'}</td>
                    </tr>
                  );
                  })
                )}
              </tbody>
            </table>
          </div>

          {filteredRows.length > 0 && (
            <div className="flex flex-col gap-3 border-t border-stone-100 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-stone-600">
                Showing {(currentPage - 1) * rowsPerPage + 1}
                {' - '}
                {Math.min(currentPage * rowsPerPage, filteredRows.length)}
                {' of '}
                {filteredRows.length} records
              </p>

              <div className="flex flex-wrap items-center gap-2">
                <label className="text-xs text-stone-600" htmlFor="collection-rows-per-page">Rows:</label>
                <select
                  id="collection-rows-per-page"
                  value={rowsPerPage}
                  onChange={(e) => setRowsPerPage(Number(e.target.value) || 20)}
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
