'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import axios from '@/lib/http';

type InvoiceStatus = 'pending' | 'partial' | 'paid' | 'cancelled';

type CustomerInfo = {
  id: number;
  shop_name?: string;
  customer_code?: string;
};

type InvoiceItem = {
  id: number;
};

type InvoiceRow = {
  id: number;
  invoice_number?: string;
  customer_id?: number;
  customer?: CustomerInfo | null;
  invoice_date?: string;
  due_date?: string | null;
  subtotal?: number;
  discount?: number;
  total?: number;
  paid_amount?: number;
  status?: InvoiceStatus;
  items?: InvoiceItem[];
  items_count?: number;
  created_at?: string;
};

type PaginatedResponse<T> = {
  data?: T[];
  next_page_url?: string | null;
};

type PermissionLike = {
  name?: string;
};

type RoleLike = {
  name?: string;
  permissions?: PermissionLike[];
};

type UserProfile = {
  employee_id?: number | null;
  employee?: { id?: number | null } | null;
  role?: string | null;
  roles?: Array<string | RoleLike>;
};

type UserProfileCache = {
  savedAt: number;
  profile: UserProfile;
};

export default function DistributionInvoiceReportPage() {
  const today = new Date().toISOString().slice(0, 10);

  const [token, setToken] = useState('');
  const [accessReady, setAccessReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<InvoiceRow[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | InvoiceStatus>('all');
  const [customerFilter, setCustomerFilter] = useState('all');
  const [fromDate, setFromDate] = useState(today);
  const [toDate, setToDate] = useState(today);
  const [appliedSearch, setAppliedSearch] = useState('');
  const [appliedStatusFilter, setAppliedStatusFilter] = useState<'all' | InvoiceStatus>('all');
  const [appliedCustomerFilter, setAppliedCustomerFilter] = useState('all');
  const [appliedFromDate, setAppliedFromDate] = useState(today);
  const [appliedToDate, setAppliedToDate] = useState(today);
  const [errorMessage, setErrorMessage] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(20);
  const fetchRunRef = useRef(0);

  const router = useRouter();
  const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000';
  const PROFILE_CACHE_TTL_MS = 30 * 60 * 1000;

  const getProfileCacheKey = (authToken: string) => {
    const tokenSuffix = String(authToken || '').slice(-16) || 'anonymous';
    return `distribution-invoice-report-profile-v1-${tokenSuffix}`;
  };

  const readProfileCache = (authToken: string): UserProfile | null => {
    try {
      const raw = localStorage.getItem(getProfileCacheKey(authToken));
      if (!raw) return null;
      const parsed = JSON.parse(raw) as UserProfileCache;
      if (!parsed || typeof parsed.savedAt !== 'number' || !parsed.profile) return null;
      if (Date.now() - parsed.savedAt > PROFILE_CACHE_TTL_MS) return null;
      return parsed.profile;
    } catch {
      return null;
    }
  };

  const writeProfileCache = (authToken: string, profile: UserProfile) => {
    try {
      const payload: UserProfileCache = {
        savedAt: Date.now(),
        profile,
      };
      localStorage.setItem(getProfileCacheKey(authToken), JSON.stringify(payload));
    } catch {
      // Ignore localStorage failures.
    }
  };

  const isTimeoutError = (error: unknown) => {
    if (!error || typeof error !== 'object') return false;
    const maybeCode = (error as { code?: string }).code;
    const maybeMessage = String((error as { message?: string }).message || '').toLowerCase();
    return maybeCode === 'ECONNABORTED' || maybeMessage.includes('timeout');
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
        let userData: UserProfile | null = null;

        try {
          const userRes = await axios.get('/api/user', {
            headers: { Authorization: `Bearer ${token}` },
            timeout: 15000,
          });
          userData = (userRes.data || {}) as UserProfile;
          writeProfileCache(token, userData);
        } catch (firstError) {
          if (!isTimeoutError(firstError)) throw firstError;

          try {
            const retryRes = await axios.get('/api/user', {
              headers: { Authorization: `Bearer ${token}` },
              timeout: 30000,
            });
            userData = (retryRes.data || {}) as UserProfile;
            writeProfileCache(token, userData);
          } catch (retryError) {
            if (!isTimeoutError(retryError)) throw retryError;

            const cachedProfile = readProfileCache(token);
            if (!cachedProfile) throw retryError;
            userData = cachedProfile;
            setErrorMessage('Server is slow. Using cached access profile and loading data.');
          }
        }

        if (!userData) {
          throw new Error('Unable to resolve user profile for access check.');
        }

        const employeeId = Number(userData?.employee_id || userData?.employee?.id || 0);

        const roleNames = [
          String(userData?.role || ''),
          ...(Array.isArray(userData?.roles)
            ? userData.roles.map((role) => String(typeof role === 'string' ? role : role?.name || ''))
            : []),
        ]
          .map((role) => role.trim().toLowerCase())
          .filter(Boolean);

        const permissionNames = Array.isArray(userData?.roles)
          ? userData.roles.flatMap((role) =>
              typeof role === 'string'
                ? []
                : Array.isArray(role?.permissions)
                ? role.permissions.map((permission) => String(permission?.name || '').trim().toLowerCase())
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

        await fetchRows(token, {
          search: '',
          statusFilter: 'all',
          fromDate: today,
          toDate: today,
          customerFilter: 'all',
        });
      } catch (error) {
        if (isTimeoutError(error)) {
          console.error('Invoice report access check timed out:', error);
          setErrorMessage('Unable to verify access right now due to server timeout. Please try again.');
        } else {
          console.error('Error checking invoice report access:', error);
          router.push('/dashboard');
        }
      } finally {
        setAccessReady(true);
      }
    };

    verifyAccess();
  }, [token, router, today]);

  const fetchRows = async (
    authToken?: string,
    filters?: {
      search: string;
      statusFilter: 'all' | InvoiceStatus;
      customerFilter: string;
      fromDate: string;
      toDate: string;
    }
  ) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;
    const runId = ++fetchRunRef.current;
    const requestedFilters = filters || {
      search,
      statusFilter,
      customerFilter,
      fromDate,
      toDate,
    };

    try {
      setLoading(true);
      setErrorMessage('');

      const params = new URLSearchParams();
      params.set('per_page', '200');
      params.set('exclude_cancelled', '1');
      params.set('report_mode', '1');
      if (requestedFilters.fromDate) params.set('from_date', requestedFilters.fromDate);
      if (requestedFilters.toDate) params.set('to_date', requestedFilters.toDate);
      if (requestedFilters.statusFilter !== 'all') params.set('status', requestedFilters.statusFilter);
      if (requestedFilters.search.trim()) params.set('q', requestedFilters.search.trim());

      let nextUrl: string | null = `${API_URL}/api/distribution/invoices?${params.toString()}`;
      const allRows: InvoiceRow[] = [];
      let pageCount = 0;

      while (nextUrl && pageCount < 200) {
        const response: { data: { data?: PaginatedResponse<InvoiceRow> } } = await axios.get(nextUrl, {
          headers: { Authorization: `Bearer ${tokenToUse}`, Accept: 'application/json' },
        });

        if (runId !== fetchRunRef.current) return;

        const payload = response.data?.data;
        const pageRows = Array.isArray(payload?.data) ? payload.data : [];
        allRows.push(...pageRows);
        nextUrl = payload?.next_page_url || null;
        pageCount += 1;
      }

      if (runId !== fetchRunRef.current) return;
      setRows(allRows);
      setAppliedSearch(requestedFilters.search);
      setAppliedStatusFilter(requestedFilters.statusFilter);
      setAppliedCustomerFilter(requestedFilters.customerFilter);
      setAppliedFromDate(requestedFilters.fromDate);
      setAppliedToDate(requestedFilters.toDate);
    } catch (error) {
      if (runId !== fetchRunRef.current) return;
      console.error('Error fetching invoice report rows:', error);
      setRows([]);
      setErrorMessage('Failed to load invoice report data.');
    } finally {
      if (runId === fetchRunRef.current) setLoading(false);
    }
  };

  const handleSearch = () => {
    void fetchRows(undefined, {
      search,
      statusFilter,
      customerFilter,
      fromDate,
      toDate,
    });
  };

  const resetToToday = () => {
    setSearch('');
    setStatusFilter('all');
    setCustomerFilter('all');
    setFromDate(today);
    setToDate(today);
    void fetchRows(undefined, {
      search: '',
      statusFilter: 'all',
      customerFilter: 'all',
      fromDate: today,
      toDate: today,
    });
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

  const getOutstanding = (row: InvoiceRow) => {
    const outstanding = parseAmount(row.total) - parseAmount(row.paid_amount);
    return outstanding > 0 ? outstanding : 0;
  };

  const filteredRows = useMemo(() => {
    const term = appliedSearch.trim().toLowerCase();

    return rows.filter((row) => {
      if (String(row.status || '').toLowerCase() === 'cancelled') return false;
      if (appliedStatusFilter !== 'all' && row.status !== appliedStatusFilter) return false;
      if (appliedCustomerFilter !== 'all' && String(row.customer?.shop_name || '') !== appliedCustomerFilter) return false;

      if (appliedFromDate) {
        const d = row.invoice_date ? new Date(row.invoice_date) : null;
        if (!d || Number.isNaN(d.getTime()) || d < new Date(appliedFromDate)) return false;
      }

      if (appliedToDate) {
        const d = row.invoice_date ? new Date(row.invoice_date) : null;
        if (!d || Number.isNaN(d.getTime()) || d > new Date(appliedToDate + 'T23:59:59')) return false;
      }

      if (!term) return true;

      const text = [
        row.invoice_number,
        row.customer?.shop_name,
        row.customer?.customer_code,
        row.status,
        row.invoice_date,
      ]
        .map((value) => String(value || '').toLowerCase())
        .join(' ');

      return text.includes(term);
    });
  }, [rows, appliedSearch, appliedStatusFilter, appliedCustomerFilter, appliedFromDate, appliedToDate]);

  const summary = useMemo(() => {
    const totalInvoices = filteredRows.length;
    const invoiceTotal = filteredRows.reduce((sum, row) => sum + parseAmount(row.total), 0);
    const paidTotal = filteredRows.reduce((sum, row) => sum + parseAmount(row.paid_amount), 0);
    const outstandingTotal = filteredRows.reduce((sum, row) => sum + getOutstanding(row), 0);

    const statusCounts = {
      pending: filteredRows.filter((row) => row.status === 'pending').length,
      partial: filteredRows.filter((row) => row.status === 'partial').length,
      paid: filteredRows.filter((row) => row.status === 'paid').length,
      cancelled: filteredRows.filter((row) => row.status === 'cancelled').length,
    };

    return {
      totalInvoices,
      invoiceTotal,
      paidTotal,
      outstandingTotal,
      statusCounts,
    };
  }, [filteredRows]);

  useEffect(() => {
    setCurrentPage(1);
  }, [appliedSearch, appliedStatusFilter, appliedCustomerFilter, appliedFromDate, appliedToDate, rowsPerPage, rows.length]);

  const totalPages = useMemo(() => {
    return Math.max(1, Math.ceil(filteredRows.length / rowsPerPage));
  }, [filteredRows.length, rowsPerPage]);

  const safeCurrentPage = Math.min(currentPage, totalPages);

  const paginatedRows = useMemo(() => {
    const start = (safeCurrentPage - 1) * rowsPerPage;
    const end = start + rowsPerPage;
    return filteredRows.slice(start, end);
  }, [filteredRows, safeCurrentPage, rowsPerPage]);

  const pageStart = filteredRows.length === 0 ? 0 : (safeCurrentPage - 1) * rowsPerPage + 1;
  const pageEnd = filteredRows.length === 0 ? 0 : Math.min(pageStart + paginatedRows.length - 1, filteredRows.length);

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
            Invoice <span>Report</span>
          </h2>
          <p className="mt-0.5 text-sm text-stone-500">Invoice totals, paid value and customer-wise invoice trend overview.</p>
        </div>

        {errorMessage && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-base text-red-700">
            {errorMessage}
          </div>
        )}

        <section className="rounded-lg border border-stone-200 bg-white p-4 md:p-5 mb-6">
          <div className="grid grid-cols-1 md:grid-cols-6 gap-3">
            <div className="md:col-span-2">
              <label className="block text-sm font-medium text-stone-700 mb-1">Search</label>
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Invoice no, customer code, customer name"
                className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">Status</label>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | InvoiceStatus)}
                className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
              >
                <option value="all">All</option>
                <option value="pending">Pending</option>
                <option value="partial">Partial</option>
                <option value="paid">Paid</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">Customer</label>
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
              <label className="block text-sm font-medium text-stone-700 mb-1">From Date</label>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">To Date</label>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
              />
            </div>
            <div className="md:col-span-6 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={resetToToday}
                disabled={loading}
                className="px-4 py-2 bg-white border border-stone-300 rounded-md text-sm font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-60"
              >
                Today Data
              </button>
              <button
                type="button"
                onClick={handleSearch}
                disabled={loading}
                className="px-4 py-2 bg-stone-900 border border-transparent rounded-md text-sm font-semibold text-white disabled:opacity-60"
              >
                {loading ? 'Loading...' : 'Search'}
              </button>
            </div>
            <div className="md:col-span-6 flex justify-end items-center gap-2">
              <label className="text-sm font-medium text-stone-700">Rows per page</label>
              <select
                value={rowsPerPage}
                onChange={(e) => setRowsPerPage(Number(e.target.value))}
                className="rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
              >
                {[10, 20, 25, 50, 100].map((size) => (
                  <option key={size} value={size}>{size}</option>
                ))}
              </select>
            </div>
          </div>

        </section>

        <section className="rounded-lg border border-stone-200 bg-white overflow-hidden">
          <div className="px-4 py-3 border-b border-stone-100 bg-stone-50 flex flex-wrap gap-3 text-base text-stone-900">
            <span>Total Invoices: <strong>{summary.totalInvoices}</strong></span>
            <span>Invoice Total: <strong>{formatMoney(summary.invoiceTotal)}</strong></span>
            <span>Paid: <strong>{formatMoney(summary.paidTotal)}</strong></span>
            <span>Outstanding: <strong>{formatMoney(summary.outstandingTotal)}</strong></span>
            <span>Pending: <strong>{summary.statusCounts.pending}</strong></span>
            <span>Partial: <strong>{summary.statusCounts.partial}</strong></span>
            <span>Paid: <strong>{summary.statusCounts.paid}</strong></span>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-stone-200">
              <thead className="bg-stone-50">
                <tr>
                  <th className="px-4 py-3 text-left text-sm font-medium text-stone-600">Invoice #</th>
                  <th className="px-4 py-3 text-left text-sm font-medium text-stone-600">Customer</th>
                  <th className="px-4 py-3 text-left text-sm font-medium text-stone-600">Invoice Date</th>
                  <th className="px-4 py-3 text-left text-sm font-medium text-stone-600">Due Date</th>
                  <th className="px-4 py-3 text-left text-sm font-medium text-stone-600">Status</th>
                  <th className="px-4 py-3 text-right text-sm font-medium text-stone-600">Items</th>
                  <th className="px-4 py-3 text-right text-sm font-medium text-stone-600">Sub Total</th>
                  <th className="px-4 py-3 text-right text-sm font-medium text-stone-600">Discount</th>
                  <th className="px-4 py-3 text-right text-sm font-medium text-stone-600">Total</th>
                  <th className="px-4 py-3 text-right text-sm font-medium text-stone-600">Paid</th>
                  <th className="px-4 py-3 text-right text-sm font-medium text-stone-600">Outstanding</th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-stone-100">
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="px-4 py-10 text-center text-base text-stone-500">No invoice records found.</td>
                  </tr>
                ) : (
                  paginatedRows.map((row, idx) => (
                    <tr key={row.id} className={((pageStart - 1 + idx) % 2) === 0 ? 'bg-white' : 'bg-stone-50/40'}>
                      <td className="px-4 py-3 text-[15px] text-stone-700">{row.invoice_number || '-'}</td>
                      <td className="px-4 py-3 text-[15px] text-stone-900 font-medium">
                        {(row.customer?.customer_code || '-') + ' - ' + (row.customer?.shop_name || '-')}
                      </td>
                      <td className="px-4 py-3 text-[15px] text-stone-700">{toDateLabel(row.invoice_date)}</td>
                      <td className="px-4 py-3 text-[15px] text-stone-700">{toDateLabel(row.due_date)}</td>
                      <td className="px-4 py-3 text-[15px]">
                        <span className={`inline-flex px-2 py-1 rounded-full text-sm font-semibold ${statusBadgeClass(row.status)}`}>
                          {row.status ? row.status.toUpperCase() : '-'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-[15px] text-right text-stone-700">{Number(row.items_count ?? (row.items || []).length)}</td>
                      <td className="px-4 py-3 text-[15px] text-right text-stone-700">{formatMoney(row.subtotal)}</td>
                      <td className="px-4 py-3 text-[15px] text-right text-stone-700">{formatMoney(row.discount)}</td>
                      <td className="px-4 py-3 text-[15px] text-right text-stone-900 font-semibold">{formatMoney(row.total)}</td>
                      <td className="px-4 py-3 text-[15px] text-right text-stone-700">{formatMoney(row.paid_amount)}</td>
                      <td className="px-4 py-3 text-[15px] text-right text-stone-900 font-semibold">{formatMoney(getOutstanding(row))}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="px-4 py-3 border-t border-stone-100 bg-white flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="text-base text-stone-600">
              Showing <strong>{pageStart}</strong> to <strong>{pageEnd}</strong> of <strong>{filteredRows.length}</strong> invoices
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                disabled={safeCurrentPage <= 1}
                className="px-3 py-1.5 rounded-md border border-stone-300 text-base text-stone-700 disabled:opacity-50 disabled:cursor-not-allowed hover:bg-stone-50"
              >
                Previous
              </button>
              <span className="text-base text-stone-700">
                Page <strong>{safeCurrentPage}</strong> of <strong>{totalPages}</strong>
              </span>
              <button
                type="button"
                onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                disabled={safeCurrentPage >= totalPages}
                className="px-3 py-1.5 rounded-md border border-stone-300 text-base text-stone-700 disabled:opacity-50 disabled:cursor-not-allowed hover:bg-stone-50"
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
