'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import axios from '@/lib/http';
import { ReturnStockChoice, defaultReturnStockAction, type ReturnStockAction } from '@/lib/returnStock';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

type ReturnStatus = 'pending' | 'approved' | 'rejected';
type SettlementType = 'bill_deduction' | 'cash_refund' | 'item_exchange';
type BillingLinkFilter = 'all' | 'with_billing' | 'without_billing';

type RouteInfo = {
  id: number;
  name?: string;
  origin?: string;
  destination?: string;
};

type CustomerInfo = {
  id: number;
  shop_name?: string;
  customer_code?: string;
  route_id?: number | null;
  route?: RouteInfo | null;
};

type InvoiceInfo = {
  id: number;
  invoice_number?: string;
};

type InventoryInfo = {
  id: number;
  name?: string;
  code?: string;
  unit?: string;
};

type ReturnRow = {
  id: number;
  return_number?: string;
  distribution_invoice_id?: number | null;
  customer_id?: number;
  customer?: CustomerInfo | null;
  invoice?: InvoiceInfo | null;
  returnedItem?: InventoryInfo | null;
  exchangeItem?: InventoryInfo | null;
  return_date?: string;
  total_quantity?: number;
  total_amount?: number;
  settlement_type?: SettlementType;
  settlement_amount?: number;
  exchange_quantity?: number;
  reason?: string;
  status?: ReturnStatus;
  notes?: string;
};

type PaginatedResponse<T> = {
  data?: T[];
  next_page_url?: string | null;
};

type LoadRouteEntry = {
  route_id?: number | null;
  route?: RouteInfo | null;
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

type LookupCustomer = {
  id: number;
  shop_name?: string;
  customer_code?: string;
};

type LookupInvoice = {
  id: number;
  invoice_number?: string;
  customer_id?: number | null;
};

type LookupInventoryItem = {
  id: number;
  code?: string;
  item_code?: string;
  product_code?: string;
  sku?: string;
  name?: string;
  type?: string;
  item_type?: string;
  category?: string;
  category_name?: string;
  item_category?: string;
  stock_type?: string;
  inventory_type?: string;
};

export default function DistributionReturnsReportPage() {
  const [token, setToken] = useState('');
  const [accessReady, setAccessReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<ReturnRow[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ReturnStatus>('all');
  const [settlementFilter, setSettlementFilter] = useState<'all' | SettlementType>('all');
  const [customerFilter, setCustomerFilter] = useState('all');
  const [routeFilter, setRouteFilter] = useState('all');
  const [billingLinkFilter, setBillingLinkFilter] = useState<BillingLinkFilter>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(25);
  const [showFilters, setShowFilters] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');
  const [isSalesRefUser, setIsSalesRefUser] = useState(false);
  const [allocatedRoutes, setAllocatedRoutes] = useState<RouteInfo[]>([]);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [savingReturn, setSavingReturn] = useState(false);
  const [createErrorMessage, setCreateErrorMessage] = useState('');
  const [createCustomers, setCreateCustomers] = useState<LookupCustomer[]>([]);
  const [createInvoices, setCreateInvoices] = useState<LookupInvoice[]>([]);
  const [createInventoryItems, setCreateInventoryItems] = useState<LookupInventoryItem[]>([]);
  const [createForm, setCreateForm] = useState({
    return_number: `RET-${Date.now()}`,
    customer_id: '',
    distribution_invoice_id: '',
    inventory_item_id: '',
    return_date: new Date().toISOString().split('T')[0],
    total_quantity: '',
    total_amount: '',
    status: 'pending' as ReturnStatus,
    stock_action: defaultReturnStockAction(false) as ReturnStockAction,
    reason: '',
    notes: '',
  });

  const router = useRouter();
  const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000';

  const routeLabel = (route?: RouteInfo | null) =>
    route?.name || [route?.origin, route?.destination].filter(Boolean).join(' -> ') || '';

  const getInventoryCode = (item: LookupInventoryItem) =>
    String(item.code || item.item_code || item.product_code || item.sku || '').trim();

  const isRawMaterialInventory = (item: LookupInventoryItem) => {
    const code = getInventoryCode(item).toLowerCase();
    if (code.startsWith('rm-') || code.startsWith('raw-')) return true;
    if (String(item.name || '').trim().toLowerCase().startsWith('rm-')) return true;

    const flags = [
      item.type,
      item.item_type,
      item.category,
      item.category_name,
      item.item_category,
      item.stock_type,
      item.inventory_type,
    ]
      .map((value) => String(value || '').toLowerCase())
      .join(' ');

    return flags.includes('raw_material') || flags.includes('raw material');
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

    const loadSalesRefAllocatedRoutes = async (authToken: string, employeeId: number) => {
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
              const routeEntries = Array.isArray(load.load_routes)
                ? load.load_routes
                : Array.isArray(load.loadRoutes)
                  ? load.loadRoutes
                  : [];

              routeEntries.forEach((entry) => {
                const routeId = Number(entry.route_id || entry.route?.id || 0);
                if (!routeId) return;
                if (!routeMap.has(routeId)) {
                  routeMap.set(routeId, {
                    id: routeId,
                    name: entry.route?.name,
                    origin: entry.route?.origin,
                    destination: entry.route?.destination,
                  });
                }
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
          Array.from(routeMap.values()).sort((a, b) =>
            routeLabel(a).localeCompare(routeLabel(b))
          )
        );
      } catch (error) {
        console.error('Error loading allocated routes for returns report:', error);
        setAllocatedRoutes([]);
      }
    };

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
            ? userData.roles.map((role) =>
                typeof role === 'string' ? role : String(role?.name || '')
              )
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

        setIsSalesRefUser(isSalesRef && !isAdminUser);
        if (isSalesRef && employeeId > 0) {
          await loadSalesRefAllocatedRoutes(token, employeeId);
        } else {
          setAllocatedRoutes([]);
        }

        if (!isAdminUser && !hasReportPermission && !isSalesRef) {
          router.push('/dashboard');
          return;
        }

        await fetchRows(token);
      } catch (error) {
        console.error('Error checking returns report access:', error);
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

      const allRows: ReturnRow[] = [];
      let nextUrl: string | null = `${API_URL}/api/distribution/returns?per_page=200`;
      let pageCount = 0;

      while (nextUrl && pageCount < 50) {
        const response: { data: { data?: PaginatedResponse<ReturnRow> } } = await axios.get(nextUrl, {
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
      console.error('Error fetching returns report rows:', error);
      setRows([]);
      setErrorMessage('Failed to load returns report data.');
    } finally {
      setLoading(false);
    }
  };

  const resetCreateForm = () => {
    setCreateForm({
      return_number: `RET-${Date.now()}`,
      customer_id: '',
      distribution_invoice_id: '',
      inventory_item_id: '',
      return_date: new Date().toISOString().split('T')[0],
      total_quantity: '',
      total_amount: '',
      status: 'pending',
      stock_action: defaultReturnStockAction(false),
      reason: '',
      notes: '',
    });
  };

  const loadCreateLookups = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;

    try {
      const [customersRes, invoicesRes, inventoryRes] = await Promise.all([
        axios.get('/api/distribution/customers', {
          headers: { Authorization: `Bearer ${tokenToUse}` },
          params: { per_page: 1000 },
        }),
        axios.get('/api/distribution/invoices', {
          headers: { Authorization: `Bearer ${tokenToUse}` },
          params: { per_page: 1000, exclude_cancelled: 1 },
        }),
        axios.get('/api/stock/inventory', {
          headers: { Authorization: `Bearer ${tokenToUse}` },
          params: { per_page: 1000 },
        }),
      ]);

      const customerRows = Array.isArray(customersRes.data?.data?.data)
        ? customersRes.data.data.data
        : Array.isArray(customersRes.data?.data)
          ? customersRes.data.data
          : [];
      const invoiceRows = Array.isArray(invoicesRes.data?.data?.data)
        ? invoicesRes.data.data.data
        : Array.isArray(invoicesRes.data?.data)
          ? invoicesRes.data.data
          : [];
      const inventoryRows = Array.isArray(inventoryRes.data?.data?.data)
        ? inventoryRes.data.data.data
        : Array.isArray(inventoryRes.data?.data)
          ? inventoryRes.data.data
          : [];

      const inventoryOptions = (inventoryRows as LookupInventoryItem[]).filter((item) => !isRawMaterialInventory(item));

      setCreateCustomers(customerRows as LookupCustomer[]);
      setCreateInvoices(invoiceRows as LookupInvoice[]);
      setCreateInventoryItems(inventoryOptions);
    } catch (error) {
      console.error('Error loading return modal lookups:', error);
      setCreateCustomers([]);
      setCreateInvoices([]);
      setCreateInventoryItems([]);
    }
  };

  const openCreateModal = async () => {
    setCreateErrorMessage('');
    resetCreateForm();
    await loadCreateLookups();
    setShowCreateModal(true);
  };

  const submitCreateReturn = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!token) return;

    if (!createForm.customer_id) {
      setCreateErrorMessage('Please select a customer.');
      return;
    }

    const quantity = Number(createForm.total_quantity || 0);
    const amount = Number(createForm.total_amount || 0);
    if (quantity <= 0 || amount < 0) {
      setCreateErrorMessage('Please enter valid quantity and amount.');
      return;
    }

    const returnedItem = createInventoryItems.find((item) => Number(item.id) === Number(createForm.inventory_item_id));
    const returnedItemCode = String(returnedItem?.code || returnedItem?.item_code || returnedItem?.product_code || returnedItem?.sku || '');

    try {
      setSavingReturn(true);
      setCreateErrorMessage('');

      await axios.post('/api/distribution/returns', {
        return_lines: returnedItem && returnedItemCode
          ? [{
              inventory_item_id: Number(returnedItem.id),
              item_code: returnedItemCode,
              item_name: String(returnedItem.name || returnedItemCode),
              quantity,
              unit_price: quantity > 0 ? amount / quantity : 0,
              amount,
              is_damaged: false,
              is_exchange: false,
              stock_action: createForm.stock_action,
            }]
          : [],
        return_number: createForm.return_number,
        customer_id: Number(createForm.customer_id),
        distribution_invoice_id: createForm.distribution_invoice_id ? Number(createForm.distribution_invoice_id) : null,
        returned_inventory_item_id: createForm.inventory_item_id ? Number(createForm.inventory_item_id) : null,
        return_date: createForm.return_date,
        total_quantity: quantity,
        total_amount: amount,
        settlement_type: 'bill_deduction',
        settlement_amount: amount,
        exchange_inventory_item_id: null,
        exchange_quantity: 0,
        reason: createForm.reason || null,
        status: createForm.status,
        notes: createForm.notes || null,
      }, {
        headers: { Authorization: `Bearer ${token}` },
      });

      setShowCreateModal(false);
      resetCreateForm();
      await fetchRows(token);
    } catch (error: unknown) {
      const message =
        typeof error === 'object' &&
        error !== null &&
        'response' in error &&
        (error as { response?: { data?: { message?: string } } }).response?.data?.message
          ? String((error as { response?: { data?: { message?: string } } }).response?.data?.message)
          : 'Failed to record return.';
      setCreateErrorMessage(message);
    } finally {
      setSavingReturn(false);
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

  const routeOptions = useMemo(() => {
    if (isSalesRefUser && allocatedRoutes.length > 0) {
      return allocatedRoutes.map((route) => ({
        id: String(route.id),
        label: routeLabel(route),
      }));
    }

    const routeMap = new Map<number, string>();
    rows.forEach((row) => {
      const routeId = Number(row.customer?.route_id || row.customer?.route?.id || 0);
      if (!routeId) return;
      routeMap.set(routeId, routeLabel(row.customer?.route));
    });

    return Array.from(routeMap.entries())
      .map(([id, label]) => ({ id: String(id), label: label || `Route #${id}` }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [rows, isSalesRefUser, allocatedRoutes]);

  const createInvoiceOptions = useMemo(() => {
    const selectedCustomerId = Number(createForm.customer_id || 0);
    if (!selectedCustomerId) return createInvoices;
    return createInvoices.filter((invoice) => Number(invoice.customer_id || 0) === selectedCustomerId);
  }, [createInvoices, createForm.customer_id]);

  const safeCreateInventoryItems = createInventoryItems.filter((item) => !isRawMaterialInventory(item));

  useEffect(() => {
    if (routeFilter === 'all') return;
    if (!routeOptions.some((option) => option.id === routeFilter)) {
      setRouteFilter('all');
    }
  }, [routeFilter, routeOptions]);

  const parseAmount = (value?: number) => Number(value || 0);

  const resetAllFilters = () => {
    setSearch('');
    setStatusFilter('all');
    setSettlementFilter('all');
    setCustomerFilter('all');
    setRouteFilter('all');
    setBillingLinkFilter('all');
    setFromDate('');
    setToDate('');
  };

  const applyQuickDateRange = (days: number) => {
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - Math.max(0, days - 1));

    const toDateInput = (date: Date) => {
      const year = date.getFullYear();
      const month = String(date.getMonth() + 1).padStart(2, '0');
      const day = String(date.getDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    };

    setFromDate(toDateInput(start));
    setToDate(toDateInput(end));
  };

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (search.trim()) count += 1;
    if (statusFilter !== 'all') count += 1;
    if (settlementFilter !== 'all') count += 1;
    if (customerFilter !== 'all') count += 1;
    if (routeFilter !== 'all') count += 1;
    if (billingLinkFilter !== 'all') count += 1;
    if (fromDate) count += 1;
    if (toDate) count += 1;
    return count;
  }, [search, statusFilter, settlementFilter, customerFilter, routeFilter, billingLinkFilter, fromDate, toDate]);

  const filteredRows = useMemo(() => {
    const term = search.trim().toLowerCase();

    return rows.filter((row) => {
      if (statusFilter !== 'all' && row.status !== statusFilter) return false;
      if (settlementFilter !== 'all' && row.settlement_type !== settlementFilter) return false;
      if (customerFilter !== 'all' && String(row.customer?.shop_name || '') !== customerFilter) return false;
      if (routeFilter !== 'all' && String(row.customer?.route_id || row.customer?.route?.id || '') !== routeFilter) return false;

      const hasBillingInvoice = Boolean(row.distribution_invoice_id || row.invoice?.id || row.invoice?.invoice_number);
      if (billingLinkFilter === 'with_billing' && !hasBillingInvoice) return false;
      if (billingLinkFilter === 'without_billing' && hasBillingInvoice) return false;

      if (fromDate) {
        const d = row.return_date ? new Date(row.return_date) : null;
        if (!d || Number.isNaN(d.getTime()) || d < new Date(fromDate)) return false;
      }

      if (toDate) {
        const d = row.return_date ? new Date(row.return_date) : null;
        if (!d || Number.isNaN(d.getTime()) || d > new Date(toDate + 'T23:59:59')) return false;
      }

      if (!term) return true;

      const text = [
        row.return_number,
        row.customer?.shop_name,
        row.customer?.customer_code,
        row.invoice?.invoice_number,
        row.returnedItem?.name,
        row.returnedItem?.code,
        row.exchangeItem?.name,
        row.status,
        row.settlement_type,
        row.reason,
      ]
        .map((value) => String(value || '').toLowerCase())
        .join(' ');

      return text.includes(term);
    });
  }, [rows, search, statusFilter, settlementFilter, customerFilter, routeFilter, billingLinkFilter, fromDate, toDate]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / rowsPerPage));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const startIndex = (safeCurrentPage - 1) * rowsPerPage;
  const endIndex = Math.min(startIndex + rowsPerPage, filteredRows.length);

  const pagedRows = useMemo(() => {
    return filteredRows.slice(startIndex, endIndex);
  }, [filteredRows, startIndex, endIndex]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, statusFilter, settlementFilter, customerFilter, routeFilter, billingLinkFilter, fromDate, toDate, rowsPerPage]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const summary = useMemo(() => {
    const totalReturns = filteredRows.length;
    const totalQuantity = filteredRows.reduce((sum, row) => sum + Number(row.total_quantity || 0), 0);
    const totalAmount = filteredRows.reduce((sum, row) => sum + parseAmount(row.total_amount), 0);
    const settlementAmount = filteredRows.reduce((sum, row) => sum + parseAmount(row.settlement_amount), 0);

    const settlementTotals = {
      bill_deduction: filteredRows
        .filter((row) => row.settlement_type === 'bill_deduction')
        .reduce((sum, row) => sum + parseAmount(row.settlement_amount), 0),
      cash_refund: filteredRows
        .filter((row) => row.settlement_type === 'cash_refund')
        .reduce((sum, row) => sum + parseAmount(row.settlement_amount), 0),
      item_exchange: filteredRows
        .filter((row) => row.settlement_type === 'item_exchange')
        .reduce((sum, row) => sum + parseAmount(row.settlement_amount), 0),
    };

    const statusCounts = {
      pending: filteredRows.filter((row) => row.status === 'pending').length,
      approved: filteredRows.filter((row) => row.status === 'approved').length,
      rejected: filteredRows.filter((row) => row.status === 'rejected').length,
    };
    const billingCounts = {
      withBilling: filteredRows.filter((row) => Boolean(row.distribution_invoice_id || row.invoice?.id || row.invoice?.invoice_number)).length,
      withoutBilling: filteredRows.filter((row) => !Boolean(row.distribution_invoice_id || row.invoice?.id || row.invoice?.invoice_number)).length,
    };

    return {
      totalReturns,
      totalQuantity,
      totalAmount,
      settlementAmount,
      settlementTotals,
      statusCounts,
      billingCounts,
    };
  }, [filteredRows]);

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

  const settlementLabel = (value?: SettlementType) => {
    if (value === 'cash_refund') return 'Cash Refund';
    if (value === 'item_exchange') return 'Item Exchange';
    return 'Bill Deduction';
  };

  const settlementBadgeClass = (value?: SettlementType) => {
    if (value === 'cash_refund') return 'bg-blue-100 text-blue-700';
    if (value === 'item_exchange') return 'bg-purple-100 text-purple-700';
    return 'bg-emerald-100 text-emerald-700';
  };

  const statusBadgeClass = (status?: ReturnStatus) => {
    if (status === 'approved') return 'bg-emerald-100 text-emerald-700';
    if (status === 'pending') return 'bg-amber-100 text-amber-700';
    return 'bg-red-100 text-red-700';
  };

  const rowToExport = (row: ReturnRow) => {
    const hasBillingInvoice = Boolean(row.distribution_invoice_id || row.invoice?.id || row.invoice?.invoice_number);
    return [
      row.return_number || '-',
      hasBillingInvoice ? (row.invoice?.invoice_number || '-') : 'WITHOUT BILLING',
      row.customer?.customer_code || '-',
      row.customer?.shop_name || '-',
      toDateLabel(row.return_date),
      row.returnedItem ? `${row.returnedItem.code || '-'} - ${row.returnedItem.name || '-'}` : '-',
      Number(row.total_quantity || 0).toFixed(2),
      formatMoney(row.total_amount),
      settlementLabel(row.settlement_type),
      formatMoney(row.settlement_amount),
      row.exchangeItem ? `${row.exchangeItem.code || '-'} - ${row.exchangeItem.name || '-'}` : '-',
      Number(row.exchange_quantity || 0).toFixed(2),
      row.status ? row.status.toUpperCase() : '-',
      row.reason || '-',
    ];
  };

  const exportCsv = () => {
    const headers = [
      'Return Number',
      'Invoice Number',
      'Customer Code',
      'Customer Name',
      'Return Date',
      'Returned Item',
      'Return Qty',
      'Return Amount',
      'Settlement Type',
      'Settlement Amount',
      'Exchange Item',
      'Exchange Qty',
      'Status',
      'Reason',
    ];

    const csvContent = [headers, ...filteredRows.map(rowToExport)]
      .map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');

    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `distribution-returns-report-${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const buildPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });

    doc.setFontSize(16);
    doc.text('Distribution Returns Report', 40, 40);

    doc.setFontSize(10);
    doc.text(`Generated: ${new Date().toLocaleString()}`, 40, 58);
    doc.text(`Status Filter: ${statusFilter === 'all' ? 'ALL' : statusFilter.toUpperCase()}`, 40, 72);
    doc.text(`Settlement Filter: ${settlementFilter === 'all' ? 'ALL' : settlementLabel(settlementFilter)}`, 40, 86);

    autoTable(doc, {
      startY: 100,
      head: [[
        'Return #',
        'Invoice #',
        'Customer',
        'Date',
        'Returned Item',
        'Qty',
        'Amount',
        'Settlement',
        'Settle Amount',
        'Status',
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
          values[12],
        ];
      }),
      theme: 'grid',
      styles: { fontSize: 8, cellPadding: 4 },
      headStyles: { fillColor: [22, 163, 74] },
      margin: { left: 20, right: 20 },
      didDrawPage: () => {
        doc.setFontSize(9);
        doc.text(
          `Returns: ${summary.totalReturns} | Return Amount: ${formatMoney(summary.totalAmount)} | Settlement Amount: ${formatMoney(summary.settlementAmount)} | Bill Deduction: ${formatMoney(summary.settlementTotals.bill_deduction)} | Cash Refund: ${formatMoney(summary.settlementTotals.cash_refund)} | Item Exchange: ${formatMoney(summary.settlementTotals.item_exchange)}`,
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
    doc.save(`distribution-returns-report-${new Date().toISOString().split('T')[0]}.pdf`);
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
            Returns <span>Report</span>
          </h2>
          <p className="mt-0.5 text-sm text-stone-500">Distribution returns by item, settlement mode, customer, and status.</p>
        </div>

        {errorMessage && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {errorMessage}
          </div>
        )}

        <section className="rounded-lg border border-stone-200 bg-white p-4 md:p-5 mb-6">
          <div className="mb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-stone-800">Filters</h2>
              <span className="inline-flex items-center rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-xs font-semibold text-teal-700">
                Active: {activeFilterCount}
              </span>
              {loading && (
                <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700">
                  Refreshing...
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowFilters((prev) => !prev)}
                className="px-3 py-1.5 rounded-md text-xs font-semibold border border-stone-300 bg-white text-stone-700 hover:bg-stone-100"
              >
                {showFilters ? 'Hide Filters' : 'Show Filters'}
              </button>
              <button
                type="button"
                onClick={resetAllFilters}
                className="px-3 py-1.5 rounded-md text-xs font-semibold border border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
              >
                Clear All Filters
              </button>
            </div>
          </div>

          {showFilters && (
          <div className="grid grid-cols-1 md:grid-cols-8 gap-3">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-stone-700 mb-1">Search</label>
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Return no, invoice, customer, item"
                className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">Status</label>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | ReturnStatus)}
                className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
              >
                <option value="all">All</option>
                <option value="pending">Pending</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">Settlement</label>
              <select
                value={settlementFilter}
                onChange={(e) => setSettlementFilter(e.target.value as 'all' | SettlementType)}
                className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
              >
                <option value="all">All</option>
                <option value="bill_deduction">Bill Deduction</option>
                <option value="cash_refund">Cash Refund</option>
                <option value="item_exchange">Item Exchange</option>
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
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">Billing Link</label>
              <select
                value={billingLinkFilter}
                onChange={(e) => setBillingLinkFilter(e.target.value as BillingLinkFilter)}
                className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
              >
                <option value="all">All</option>
                <option value="with_billing">With Billing</option>
                <option value="without_billing">Without Billing</option>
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
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-stone-700 mb-1">Quick Date Range</label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => applyQuickDateRange(7)}
                  className="px-2.5 py-1.5 rounded-md text-xs font-semibold border border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
                >
                  Last 7 Days
                </button>
                <button
                  type="button"
                  onClick={() => applyQuickDateRange(30)}
                  className="px-2.5 py-1.5 rounded-md text-xs font-semibold border border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
                >
                  Last 30 Days
                </button>
                <button
                  type="button"
                  onClick={() => applyQuickDateRange(90)}
                  className="px-2.5 py-1.5 rounded-md text-xs font-semibold border border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
                >
                  Last 90 Days
                </button>
              </div>
            </div>
            <div className="md:col-span-6 flex justify-end">
              <button
                type="button"
                onClick={() => fetchRows()}
                disabled={loading}
                className="px-4 py-2 bg-stone-900 border border-transparent rounded-md text-sm font-semibold text-white disabled:opacity-60"
              >
                {loading ? 'Loading...' : 'Refresh Data'}
              </button>
            </div>
          </div>
          )}

          <div className="mt-4 flex flex-wrap gap-2">
            <button onClick={() => void openCreateModal()} className="px-4 py-2 rounded-md text-sm font-medium border border-emerald-200 bg-emerald-600 text-white hover:bg-emerald-700">
              Add Return
            </button>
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

          {isSalesRefUser && allocatedRoutes.length > 0 && (
            <div className="mt-4 rounded-lg border border-emerald-100 bg-emerald-50/60 p-3">
              <p className="text-xs font-semibold text-emerald-700">Allocated Routes Preview</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {allocatedRoutes.map((route) => (
                  <span key={route.id} className="inline-flex items-center rounded-full border border-emerald-200 bg-white px-2.5 py-1 text-xs text-emerald-800">
                    {routeLabel(route)}
                  </span>
                ))}
              </div>
            </div>
          )}
        </section>

        <section className="rounded-lg border border-stone-200 bg-white overflow-hidden">
          <div className="px-4 py-4 border-b border-stone-100 bg-stone-50 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
            <div className="rounded-lg border border-green-200 bg-white px-3 py-2">
              <p className="text-[11px] text-stone-500">Total Returns</p>
              <p className="text-lg font-bold text-stone-900">{summary.totalReturns}</p>
            </div>
            <div className="rounded-lg border border-green-200 bg-white px-3 py-2">
              <p className="text-[11px] text-stone-500">Total Qty</p>
              <p className="text-lg font-bold text-stone-900">{summary.totalQuantity.toFixed(2)}</p>
            </div>
            <div className="rounded-lg border border-green-200 bg-white px-3 py-2">
              <p className="text-[11px] text-stone-500">Return Amount</p>
              <p className="text-lg font-bold text-stone-900">{formatMoney(summary.totalAmount)}</p>
            </div>
            <div className="rounded-lg border border-green-200 bg-white px-3 py-2">
              <p className="text-[11px] text-stone-500">Settlement Amount</p>
              <p className="text-lg font-bold text-stone-900">{formatMoney(summary.settlementAmount)}</p>
            </div>
            <div className="rounded-lg border border-green-200 bg-white px-3 py-2">
              <p className="text-[11px] text-stone-500">With / Without Billing</p>
              <p className="text-sm font-bold text-stone-900">{summary.billingCounts.withBilling} / {summary.billingCounts.withoutBilling}</p>
            </div>
            <div className="rounded-lg border border-green-200 bg-white px-3 py-2">
              <p className="text-[11px] text-stone-500">Bill Deduction</p>
              <p className="text-lg font-bold text-emerald-700">{formatMoney(summary.settlementTotals.bill_deduction)}</p>
            </div>
            <div className="rounded-lg border border-green-200 bg-white px-3 py-2">
              <p className="text-[11px] text-stone-500">Cash Refund</p>
              <p className="text-lg font-bold text-blue-700">{formatMoney(summary.settlementTotals.cash_refund)}</p>
            </div>
            <div className="rounded-lg border border-green-200 bg-white px-3 py-2">
              <p className="text-[11px] text-stone-500">Item Exchange</p>
              <p className="text-lg font-bold text-purple-700">{formatMoney(summary.settlementTotals.item_exchange)}</p>
            </div>
            <div className="rounded-lg border border-green-200 bg-white px-3 py-2">
              <p className="text-[11px] text-stone-500">Pending</p>
              <p className="text-lg font-bold text-amber-700">{summary.statusCounts.pending}</p>
            </div>
            <div className="rounded-lg border border-green-200 bg-white px-3 py-2">
              <p className="text-[11px] text-stone-500">Approved / Rejected</p>
              <p className="text-sm font-bold text-stone-900">{summary.statusCounts.approved} / {summary.statusCounts.rejected}</p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-stone-200">
              <thead className="bg-stone-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Return #</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Invoice #</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Customer</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Date</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Returned Item</th>
                  <th className="px-4 py-3 text-right text-xs font-medium text-stone-600">Qty</th>
                  <th className="px-4 py-3 text-right text-xs font-medium text-stone-600">Return Amt</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Settlement</th>
                  <th className="px-4 py-3 text-right text-xs font-medium text-stone-600">Settle Amt</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Exchange Item</th>
                  <th className="px-4 py-3 text-right text-xs font-medium text-stone-600">Exch. Qty</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Status</th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-stone-100">
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="px-4 py-10 text-center text-sm text-stone-500">No returns records found.</td>
                  </tr>
                ) : (
                  pagedRows.map((row, idx) => (
                    <tr key={`${row.id}-${row.return_number || 'no-return'}-${row.return_date || 'no-date'}-${idx}`} className={idx % 2 === 0 ? 'bg-white' : 'bg-stone-50/40'}>
                      <td className="px-4 py-3 text-sm text-stone-700">{row.return_number || '-'}</td>
                      <td className="px-4 py-3 text-sm text-stone-700">
                        {row.distribution_invoice_id || row.invoice?.id || row.invoice?.invoice_number ? (
                          row.invoice?.invoice_number || '-'
                        ) : (
                          <span className="inline-flex rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700">
                            WITHOUT BILLING
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-sm text-stone-900 font-medium">
                        {(row.customer?.customer_code || '-') + ' - ' + (row.customer?.shop_name || '-')}
                      </td>
                      <td className="px-4 py-3 text-sm text-stone-700">{toDateLabel(row.return_date)}</td>
                      <td className="px-4 py-3 text-sm text-stone-700">
                        {row.returnedItem ? `${row.returnedItem.code || '-'} - ${row.returnedItem.name || '-'}` : '-'}
                      </td>
                      <td className="px-4 py-3 text-sm text-right text-stone-700">{Number(row.total_quantity || 0).toFixed(2)}</td>
                      <td className="px-4 py-3 text-sm text-right text-stone-900 font-semibold">{formatMoney(row.total_amount)}</td>
                      <td className="px-4 py-3 text-sm">
                        <span className={`inline-flex px-2 py-1 rounded-full text-xs font-semibold ${settlementBadgeClass(row.settlement_type)}`}>
                          {settlementLabel(row.settlement_type)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-sm text-right text-stone-700">{formatMoney(row.settlement_amount)}</td>
                      <td className="px-4 py-3 text-sm text-stone-700">
                        {row.exchangeItem ? `${row.exchangeItem.code || '-'} - ${row.exchangeItem.name || '-'}` : '-'}
                      </td>
                      <td className="px-4 py-3 text-sm text-right text-stone-700">{Number(row.exchange_quantity || 0).toFixed(2)}</td>
                      <td className="px-4 py-3 text-sm">
                        <span className={`inline-flex px-2 py-1 rounded-full text-xs font-semibold ${statusBadgeClass(row.status)}`}>
                          {row.status ? row.status.toUpperCase() : '-'}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="px-4 py-3 border-t border-stone-100 bg-stone-50/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center gap-2 text-sm text-stone-700">
              <span>Rows per page:</span>
              <select
                value={rowsPerPage}
                onChange={(e) => setRowsPerPage(Number(e.target.value))}
                className="rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-1"
              >
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
              <span className="text-stone-600">
                {filteredRows.length === 0 ? '0-0' : `${startIndex + 1}-${endIndex}`} of {filteredRows.length}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                disabled={safeCurrentPage <= 1}
                className="px-3 py-1.5 rounded-md text-sm font-medium border border-stone-300 bg-white text-stone-700 hover:bg-stone-100 disabled:opacity-50"
              >
                Prev
              </button>
              <span className="text-sm text-stone-700 min-w-[120px] text-center">
                Page {safeCurrentPage} of {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                disabled={safeCurrentPage >= totalPages}
                className="px-3 py-1.5 rounded-md text-sm font-medium border border-stone-300 bg-white text-stone-700 hover:bg-stone-100 disabled:opacity-50"
              >
                Next
              </button>
            </div>
          </div>
        </section>

        {showCreateModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
            <div className="w-full max-w-6xl rounded-lg border border-stone-200 bg-white p-5">
              <div className="mb-4 flex items-start justify-between gap-4">
                <div>
                  <h3 className="text-2xl font-semibold text-stone-900">Add Return</h3>
                  <p className="text-sm text-stone-600">Link a return to a customer and optionally to an invoice and item.</p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="rounded-md border border-stone-300 px-3 py-1.5 text-sm text-stone-700 hover:bg-stone-50"
                >
                  Close
                </button>
              </div>

              {createErrorMessage && (
                <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                  {createErrorMessage}
                </div>
              )}

              <form onSubmit={submitCreateReturn}>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
                  <label className="text-sm font-medium text-stone-700">
                    Return Number
                    <input
                      type="text"
                      value={createForm.return_number}
                      onChange={(e) => setCreateForm((prev) => ({ ...prev, return_number: e.target.value }))}
                      className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm text-stone-900"
                      required
                    />
                  </label>
                  <label className="text-sm font-medium text-stone-700">
                    Customer
                    <select
                      value={createForm.customer_id}
                      onChange={(e) => setCreateForm((prev) => ({ ...prev, customer_id: e.target.value, distribution_invoice_id: '' }))}
                      className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm text-stone-900"
                      required
                    >
                      <option value="">Select Customer</option>
                      {createCustomers.map((customer) => (
                        <option key={customer.id} value={customer.id}>
                          {(customer.shop_name || '-') + (customer.customer_code ? ` (${customer.customer_code})` : '')}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-sm font-medium text-stone-700">
                    Linked Invoice (optional)
                    <select
                      value={createForm.distribution_invoice_id}
                      onChange={(e) => setCreateForm((prev) => ({ ...prev, distribution_invoice_id: e.target.value }))}
                      className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm text-stone-900"
                    >
                      <option value="">Select Invoice</option>
                      {createInvoiceOptions.map((invoice) => (
                        <option key={invoice.id} value={invoice.id}>{invoice.invoice_number || `Invoice #${invoice.id}`}</option>
                      ))}
                    </select>
                  </label>
                  <label className="text-sm font-medium text-stone-700">
                    Return Date
                    <input
                      type="date"
                      value={createForm.return_date}
                      onChange={(e) => setCreateForm((prev) => ({ ...prev, return_date: e.target.value }))}
                      className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm text-stone-900"
                      required
                    />
                  </label>

                  <label className="text-sm font-medium text-stone-700">
                    Returned Item (optional)
                    <select
                      value={createForm.inventory_item_id}
                      onChange={(e) => setCreateForm((prev) => ({ ...prev, inventory_item_id: e.target.value }))}
                      className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm text-stone-900"
                    >
                      <option value="">Select Item</option>
                      {safeCreateInventoryItems.map((item) => (
                        <option key={item.id} value={item.id}>
                          {(getInventoryCode(item) || '-') + ' - ' + (item.name || '-')}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-sm font-medium text-stone-700">
                    Total Quantity
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={createForm.total_quantity}
                      onChange={(e) => setCreateForm((prev) => ({ ...prev, total_quantity: e.target.value }))}
                      className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm text-stone-900"
                      required
                    />
                  </label>
                  <label className="text-sm font-medium text-stone-700">
                    Total Amount
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={createForm.total_amount}
                      onChange={(e) => setCreateForm((prev) => ({ ...prev, total_amount: e.target.value }))}
                      className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm text-stone-900"
                      required
                    />
                  </label>
                  <label className="text-sm font-medium text-stone-700">
                    Status
                    <select
                      value={createForm.status}
                      onChange={(e) => setCreateForm((prev) => ({ ...prev, status: e.target.value as ReturnStatus }))}
                      className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm text-stone-900"
                    >
                      <option value="pending">Pending</option>
                      <option value="approved">Approved</option>
                      <option value="rejected">Rejected</option>
                    </select>
                  </label>
                </div>

                <div className="mt-4">
                  <ReturnStockChoice
                    name="report-return-stock"
                    value={createForm.stock_action}
                    onChange={(stockAction) => setCreateForm((prev) => ({ ...prev, stock_action: stockAction }))}
                  />
                </div>

                <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
                  <label className="text-sm font-medium text-stone-700 md:col-span-1">
                    Reason
                    <input
                      type="text"
                      value={createForm.reason}
                      onChange={(e) => setCreateForm((prev) => ({ ...prev, reason: e.target.value }))}
                      placeholder="Reason for return"
                      className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm text-stone-900"
                    />
                  </label>
                  <label className="text-sm font-medium text-stone-700 md:col-span-2">
                    Notes
                    <input
                      type="text"
                      value={createForm.notes}
                      onChange={(e) => setCreateForm((prev) => ({ ...prev, notes: e.target.value }))}
                      placeholder="Additional details"
                      className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 text-sm text-stone-900"
                    />
                  </label>
                </div>

                <div className="mt-5 flex justify-end">
                  <button
                    type="submit"
                    disabled={savingReturn}
                    className="rounded-md bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                  >
                    {savingReturn ? 'Saving...' : 'Record Return'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
