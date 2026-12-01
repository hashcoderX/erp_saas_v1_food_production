'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import axios from '@/lib/http';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

type CustomerStatus = 'active' | 'inactive';

type RouteInfo = {
  id: number;
  name?: string;
  origin?: string;
  destination?: string;
};

type CustomerRow = {
  id: number;
  shop_name?: string;
  customer_code?: string;
  owner_name?: string;
  phone?: string;
  email?: string;
  address?: string;
  route_id?: number | null;
  route?: RouteInfo | null;
  outstanding?: number;
  status?: CustomerStatus;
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

type LoadRouteEntry = {
  route_id?: number | null;
  route?: RouteInfo | null;
  sequence_no?: number | null;
};

type LoadInfo = {
  id: number;
  sales_ref_id?: number | null;
  sales_ref?: { id?: number | null } | null;
  route_id?: number | null;
  route?: RouteInfo | null;
  load_routes?: LoadRouteEntry[];
  loadRoutes?: LoadRouteEntry[];
};

type CustomerReportCache = {
  savedAt: number;
  rows: CustomerRow[];
};

export default function DistributionCustomerReportPage() {
  const [token, setToken] = useState('');
  const [accessReady, setAccessReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadProgress, setLoadProgress] = useState({ loadedPages: 0, totalPages: 0 });
  const [rows, setRows] = useState<CustomerRow[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | CustomerStatus>('all');
  const [routeFilter, setRouteFilter] = useState('all');
  const [errorMessage, setErrorMessage] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [isSalesRefUser, setIsSalesRefUser] = useState(false);
  const [allocatedRoutes, setAllocatedRoutes] = useState<RouteInfo[]>([]);

  const router = useRouter();
  const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000';
  const CACHE_TTL_MS = 15 * 60 * 1000;

  const getCacheKey = useCallback((authToken: string) => {
    const tokenSuffix = String(authToken || '').slice(-16) || 'anonymous';
    return `distribution-customer-report-cache-v1-${tokenSuffix}`;
  }, []);

  const readRowsCache = useCallback((authToken: string) => {
    try {
      const raw = localStorage.getItem(getCacheKey(authToken));
      if (!raw) return null;

      const parsed = JSON.parse(raw) as CustomerReportCache;
      if (!parsed || !Array.isArray(parsed.rows) || typeof parsed.savedAt !== 'number') {
        return null;
      }

      if (Date.now() - parsed.savedAt > CACHE_TTL_MS) {
        return null;
      }

      return parsed.rows;
    } catch {
      return null;
    }
  }, [CACHE_TTL_MS, getCacheKey]);

  const writeRowsCache = useCallback((authToken: string, reportRows: CustomerRow[]) => {
    try {
      const payload: CustomerReportCache = {
        savedAt: Date.now(),
        rows: reportRows,
      };
      localStorage.setItem(getCacheKey(authToken), JSON.stringify(payload));
    } catch {
      // Ignore quota/serialization failures and continue with live data.
    }
  }, [getCacheKey]);

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) {
      router.push('/');
      return;
    }

    setToken(storedToken);
  }, [router]);

  const loadSalesRefAllocatedRoutes = useCallback(async (authToken: string, employeeId: number) => {
    if (!employeeId) {
      setAllocatedRoutes([]);
      return;
    }

    try {
      const routeMap = new Map<number, RouteInfo>();
      let nextUrl: string | null = `${API_URL}/api/vehicle-loading/loads?per_page=200`;
      let pageCount = 0;

      while (nextUrl && pageCount < 50) {
        const response: { data: { data?: PaginatedResponse<LoadInfo> } } = await axios.get(nextUrl, {
          headers: { Authorization: `Bearer ${authToken}`, Accept: 'application/json' },
        });

        const payload = response.data?.data;
        const pageRows = Array.isArray(payload?.data) ? payload.data : [];

        pageRows
          .filter((load) => Number(load.sales_ref_id || load.sales_ref?.id || 0) === employeeId)
          .forEach((load) => {
            const entries = Array.isArray(load.load_routes)
              ? load.load_routes
              : Array.isArray(load.loadRoutes)
                ? load.loadRoutes
                : [];

            entries.forEach((entry) => {
              const routeId = Number(entry.route_id || entry.route?.id || 0);
              if (!routeId) return;
              const route: RouteInfo = {
                id: routeId,
                name: entry.route?.name,
                origin: entry.route?.origin,
                destination: entry.route?.destination,
              };
              if (!routeMap.has(routeId)) routeMap.set(routeId, route);
            });

            const primaryRouteId = Number(load.route_id || load.route?.id || 0);
            if (primaryRouteId > 0 && !routeMap.has(primaryRouteId)) {
              routeMap.set(primaryRouteId, {
                id: primaryRouteId,
                name: load.route?.name,
                origin: load.route?.origin,
                destination: load.route?.destination,
              });
            }
          });

        nextUrl = payload?.next_page_url || null;
        pageCount += 1;
      }

      setAllocatedRoutes(
        Array.from(routeMap.values()).sort((a, b) => {
          const left = String(a.name || `${a.origin || ''} ${a.destination || ''}`).trim();
          const right = String(b.name || `${b.origin || ''} ${b.destination || ''}`).trim();
          return left.localeCompare(right);
        })
      );
    } catch (error) {
      console.error('Error loading sales ref allocated routes:', error);
      setAllocatedRoutes([]);
    }
  }, [API_URL]);

  const mergeRows = (currentRows: CustomerRow[], incomingRows: CustomerRow[]) => {
    const byKey = new Map<string, CustomerRow>();

    [...currentRows, ...incomingRows].forEach((row) => {
      const key = `${row.id}-${row.customer_code || ''}-${row.route_id || row.route?.id || 0}-${row.created_at || ''}`;
      if (!byKey.has(key)) {
        byKey.set(key, row);
      }
    });

    return Array.from(byKey.values());
  };

  const fetchRows = useCallback(async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;

    try {
      const cachedRows = readRowsCache(tokenToUse);
      if (cachedRows && cachedRows.length > 0) {
        setRows(cachedRows);
      }

      setLoading(true);
      setErrorMessage('');

      const firstPageUrl = `${API_URL}/api/distribution/customers?per_page=200&page=1`;
      const firstPageResponse: { data: { data?: PaginatedResponse<CustomerRow> & { last_page?: number } } } = await axios.get(firstPageUrl, {
        headers: { Authorization: `Bearer ${tokenToUse}`, Accept: 'application/json' },
      });

      const firstPayload = firstPageResponse.data?.data;
      const firstPageRows = Array.isArray(firstPayload?.data) ? firstPayload.data : [];
      const firstTotalPages = Math.max(1, Number((firstPayload as { last_page?: number } | undefined)?.last_page || 1));

      setRows(firstPageRows);
      writeRowsCache(tokenToUse, firstPageRows);
      setLoadProgress({ loadedPages: 1, totalPages: firstTotalPages });

      let nextUrl = firstPayload?.next_page_url || null;
      let pageCount = 1;

      while (nextUrl && pageCount < 50) {
        const response: { data: { data?: PaginatedResponse<CustomerRow> & { last_page?: number } } } = await axios.get(nextUrl, {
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
        const reportedTotalPages = Number((payload as { last_page?: number } | undefined)?.last_page || firstTotalPages || pageCount);
        setLoadProgress({ loadedPages: pageCount, totalPages: Math.max(reportedTotalPages, pageCount) });
      }

      setLoadProgress((prev) => ({
        loadedPages: Math.max(prev.loadedPages, prev.totalPages || prev.loadedPages),
        totalPages: Math.max(prev.totalPages, prev.loadedPages),
      }));
    } catch (error) {
      console.error('Error fetching customer report rows:', error);
      setRows((prevRows) => {
        if (prevRows.length > 0) {
          setErrorMessage('Latest customer data loaded. Failed to load some older pages.');
          return prevRows;
        }

        setErrorMessage('Failed to load customer report data.');
        return [];
      });
    } finally {
      setLoading(false);
    }
  }, [API_URL, token, readRowsCache, writeRowsCache]);

  useEffect(() => {
    if (!token) return;

    const verifyAccess = async () => {
      try {
        const userRes = await axios.get('/api/user', {
          headers: { Authorization: `Bearer ${token}` },
        });

        const userData = (userRes.data || {}) as UserProfile;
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

        setIsSalesRefUser(isSalesRef && !isAdminUser);
        setAccessReady(true);

        void fetchRows(token);

        if (isSalesRef && employeeId > 0) {
          void loadSalesRefAllocatedRoutes(token, employeeId);
        } else {
          setAllocatedRoutes([]);
        }
      } catch (error) {
        console.error('Error checking customer report access:', error);
        router.push('/dashboard');
      }
    };

    verifyAccess();
  }, [token, router, fetchRows, loadSalesRefAllocatedRoutes]);

  const routeOptions = useMemo(() => {
    if (isSalesRefUser && allocatedRoutes.length > 0) {
      return allocatedRoutes.map((route) => ({
        id: String(route.id),
        label: route.name || [route.origin, route.destination].filter(Boolean).join(' -> ') || `Route #${route.id}`,
      }));
    }

    const routeMap = new Map<number, string>();
    rows.forEach((row) => {
      const routeId = Number(row.route_id || row.route?.id || 0);
      if (!routeId) return;
      const label = row.route?.name || [row.route?.origin, row.route?.destination].filter(Boolean).join(' -> ') || `Route #${routeId}`;
      routeMap.set(routeId, label);
    });

    return Array.from(routeMap.entries())
      .map(([id, label]) => ({ id: String(id), label }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [rows, isSalesRefUser, allocatedRoutes]);

  const allowedRouteIdSet = useMemo(() => {
    if (!isSalesRefUser || allocatedRoutes.length === 0) return null;
    return new Set(allocatedRoutes.map((route) => Number(route.id)).filter((id) => id > 0));
  }, [isSalesRefUser, allocatedRoutes]);

  useEffect(() => {
    if (routeFilter === 'all') return;
    if (!routeOptions.some((option) => option.id === routeFilter)) {
      setRouteFilter('all');
    }
  }, [routeFilter, routeOptions]);

  const filteredRows = useMemo(() => {
    const term = search.trim().toLowerCase();

    return rows.filter((row) => {
      if (statusFilter !== 'all' && row.status !== statusFilter) return false;
      const rowRouteId = Number(row.route_id || row.route?.id || 0);
      if (allowedRouteIdSet && rowRouteId > 0 && !allowedRouteIdSet.has(rowRouteId)) return false;
      if (routeFilter !== 'all' && String(rowRouteId) !== routeFilter) return false;

      if (!term) return true;

      const text = [
        row.shop_name,
        row.customer_code,
        row.owner_name,
        row.phone,
        row.email,
        row.address,
        row.route?.name,
        row.route?.origin,
        row.route?.destination,
      ]
        .map((value) => String(value || '').toLowerCase())
        .join(' ');

      return text.includes(term);
    });
  }, [rows, search, statusFilter, routeFilter, allowedRouteIdSet]);

  const summary = useMemo(() => {
    const total = filteredRows.length;
    const active = filteredRows.filter((row) => row.status === 'active').length;
    const inactive = filteredRows.filter((row) => row.status === 'inactive').length;
    const totalOutstanding = filteredRows.reduce((sum, row) => sum + Number(row.outstanding || 0), 0);

    return { total, active, inactive, totalOutstanding };
  }, [filteredRows]);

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
  }, [search, statusFilter, routeFilter, pageSize]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const toDateLabel = (value?: string) => {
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

  const rowToExport = (row: CustomerRow) => {
    return [
      row.customer_code || '-',
      row.shop_name || '-',
      row.owner_name || '-',
      row.phone || '-',
      row.email || '-',
      row.route?.name || '-',
      `${row.route?.origin || '-'} -> ${row.route?.destination || '-'}`,
      row.status ? row.status.toUpperCase() : '-',
      formatMoney(row.outstanding),
      toDateLabel(row.created_at),
    ];
  };

  const exportCsv = () => {
    const headers = [
      'Customer Code',
      'Shop Name',
      'Owner Name',
      'Phone',
      'Email',
      'Route',
      'Origin -> Destination',
      'Status',
      'Outstanding',
      'Created Date',
    ];

    const csvContent = [headers, ...filteredRows.map(rowToExport)]
      .map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');

    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `distribution-customer-report-${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const buildPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });

    doc.setFontSize(16);
    doc.text('Distribution Customer Report', 40, 40);

    doc.setFontSize(10);
    doc.text(`Generated: ${new Date().toLocaleString()}`, 40, 58);
    doc.text(`Status Filter: ${statusFilter === 'all' ? 'ALL' : statusFilter.toUpperCase()}`, 40, 72);
    doc.text(`Route Filter: ${routeFilter === 'all' ? 'ALL' : (routeOptions.find((route) => route.id === routeFilter)?.label || routeFilter)}`, 40, 86);

    autoTable(doc, {
      startY: 100,
      head: [[
        'Code',
        'Shop Name',
        'Owner',
        'Phone',
        'Email',
        'Route',
        'Status',
        'Outstanding',
        'Created',
      ]],
      body: filteredRows.map((row) => {
        const values = rowToExport(row);
        return [
          values[0],
          values[1],
          values[2],
          values[3],
          values[4],
          values[5],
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
          `Summary - Total: ${summary.total}, Active: ${summary.active}, Inactive: ${summary.inactive}, Outstanding: ${formatMoney(summary.totalOutstanding)}`,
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
    doc.save(`distribution-customer-report-${new Date().toISOString().split('T')[0]}.pdf`);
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
            Customer <span>Report</span>
          </h2>
          <p className="mt-0.5 text-sm text-stone-500">Distribution customer profiles with status, route and outstanding analytics.</p>
        </div>

        {errorMessage && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {errorMessage}
          </div>
        )}

        <section className="rounded-lg border border-stone-200 bg-white p-4 md:p-5 mb-6">
          <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-stone-700 mb-1">Search</label>
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Shop, code, owner, phone, email"
                className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">Status</label>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | CustomerStatus)}
                className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
              >
                <option value="all">All</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">Route</label>
              <select
                value={routeFilter}
                onChange={(e) => setRouteFilter(e.target.value)}
                className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
              >
                <option value="all">All</option>
                {routeOptions.map((route) => (
                  <option key={route.id} value={route.id}>{route.label}</option>
                ))}
              </select>
            </div>
            <div className="flex items-end">
              <button
                type="button"
                onClick={() => fetchRows()}
                disabled={loading}
                className="w-full px-4 py-2 bg-stone-900 border border-transparent rounded-md text-sm font-semibold text-white disabled:opacity-60"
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

          {loading && (
            <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              Loading latest customers first, then older pages... {loadProgress.loadedPages > 0 && loadProgress.totalPages > 0
                ? `(${Math.min(loadProgress.loadedPages, loadProgress.totalPages)}/${loadProgress.totalPages} pages)`
                : ''}
            </div>
          )}
        </section>

        <section className="rounded-lg border border-stone-200 bg-white overflow-hidden">
          <div className="px-4 py-3 border-b border-stone-100 bg-stone-50 flex flex-wrap gap-3 text-sm text-stone-900">
            <span>Total: <strong>{summary.total}</strong></span>
            <span>Active: <strong>{summary.active}</strong></span>
            <span>Inactive: <strong>{summary.inactive}</strong></span>
            <span>Total Outstanding: <strong>{formatMoney(summary.totalOutstanding)}</strong></span>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-stone-200">
              <thead className="bg-stone-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Code</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Shop Name</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Owner</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Phone</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Email</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Route</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Status</th>
                  <th className="px-4 py-3 text-right text-xs font-medium text-stone-600">Outstanding</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Created</th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-stone-100">
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-10 text-center text-sm text-stone-500">No customer records found.</td>
                  </tr>
                ) : (
                  pagedRows.map((row, idx) => {
                    const rowKey = `${row.id}-${row.customer_code || 'no-code'}-${row.shop_name || 'no-shop'}-${row.route_id || row.route?.id || 0}-${idx}`;
                    return (
                    <tr key={rowKey} className={idx % 2 === 0 ? 'bg-white' : 'bg-stone-50/40'}>
                      <td className="px-4 py-3 text-sm text-stone-700">{row.customer_code || '-'}</td>
                      <td className="px-4 py-3 text-sm text-stone-900 font-medium">{row.shop_name || '-'}</td>
                      <td className="px-4 py-3 text-sm text-stone-700">{row.owner_name || '-'}</td>
                      <td className="px-4 py-3 text-sm text-stone-700">{row.phone || '-'}</td>
                      <td className="px-4 py-3 text-sm text-stone-700">{row.email || '-'}</td>
                      <td className="px-4 py-3 text-sm text-stone-700">{row.route?.name || '-'}</td>
                      <td className="px-4 py-3 text-sm">
                        <span className={`inline-flex px-2 py-1 rounded-full text-xs font-semibold ${
                          row.status === 'active' ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'
                        }`}>
                          {row.status ? row.status.toUpperCase() : '-'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-sm text-stone-900 font-semibold text-right">{formatMoney(row.outstanding)}</td>
                      <td className="px-4 py-3 text-sm text-stone-700">{toDateLabel(row.created_at)}</td>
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
