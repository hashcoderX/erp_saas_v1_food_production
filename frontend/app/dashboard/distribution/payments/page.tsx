'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import axios from '@/lib/http';
import {
  DISTRIBUTION_OFFLINE_KEYS,
  isLikelyNetworkError,
  makeOfflineEntryId,
  readOfflineQueue,
  writeOfflineQueue,
  type OfflineQueueEntry,
} from '@/lib/distributionOffline';

type PendingOfflinePaymentPayload = {
  payment_number: string;
  distribution_invoice_id: number | null;
  customer_id: number;
  payment_date: string;
  amount: number;
  payment_method: string;
  reference_no: string;
  bank_name: string;
  status: string;
  notes: string;
};

interface CompanyProfile {
  name?: string;
  address?: string;
  phone?: string;
  email?: string;
  logo_url?: string;
}

interface OutstandingReceiptAllocation {
  invoiceNumber: string;
  invoiceDate: string;
  dueBefore: number;
  paidAmount: number;
  dueAfter: number;
}

interface OutstandingReceiptPreview {
  paymentNumber: string;
  customerName: string;
  customerCode: string;
  paymentDate: string;
  paymentMethod: string;
  referenceNo: string;
  bankName: string;
  notes: string;
  totalAmount: number;
  allocations: OutstandingReceiptAllocation[];
}

interface CustomerRecord {
  id: number;
  shop_name?: string;
  customer_code?: string;
  route_id?: number | string | null;
  route?: {
    route_name?: string;
    name?: string;
  } | null;
  route_name?: string;
}

interface InvoiceRecord {
  id: number;
  customer_id: number;
  customer?: {
    shop_name?: string;
    customer_code?: string;
  } | null;
  invoice_number?: string;
  invoice_date?: string;
  due_date?: string | null;
  created_at?: string;
  total?: number;
  paid_amount?: number;
  due_amount?: number;
  balance_amount?: number;
  status?: string;
}

interface PaymentRecord {
  id: number;
  payment_number?: string;
  customer_id?: number;
  distribution_invoice_id?: number | null;
  payment_date?: string;
  payment_method?: string;
  amount?: number;
  status?: string;
  created_at?: string;
  customer?: {
    shop_name?: string;
  } | null;
  invoice?: {
    invoice_number?: string;
  } | null;
}

interface LoadApiRecord {
  route_id?: number | string | null;
  sales_ref_id?: number | string | null;
  status?: string | null;
  load_date?: string | null;
  created_at?: string | null;
}
type SuperAdminModalMode = 'apply' | 'restore' | 'unlock';
type WidgetVisibilityChange = { widget_key: string; is_visible: boolean };

function DistributionPaymentsPageContent() {
  const [token, setToken] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);
  const [assignedRouteId, setAssignedRouteId] = useState('');
  const [selectedRouteFilter, setSelectedRouteFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [historyCustomerId, setHistoryCustomerId] = useState<number | null>(null);
  const [historyCustomerSelect, setHistoryCustomerSelect] = useState('');
  const [pendingOfflinePayments, setPendingOfflinePayments] = useState<OfflineQueueEntry<PendingOfflinePaymentPayload>[]>([]);
  const [syncingOfflinePayments, setSyncingOfflinePayments] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [paymentEntryMode, setPaymentEntryMode] = useState<'default' | 'outstanding'>('default');
  const [receiptCompany, setReceiptCompany] = useState<CompanyProfile>({});
  const [outstandingReceiptPreview, setOutstandingReceiptPreview] = useState<OutstandingReceiptPreview | null>(null);
  const [receiptPrintLayout, setReceiptPrintLayout] = useState<'80mm' | 'dotmatrix' | 'a4'>('80mm');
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
  const [customerSearchTerm, setCustomerSearchTerm] = useState('');
  const [customerSearchOpen, setCustomerSearchOpen] = useState(false);
  const customerSearchBoxRef = useRef<HTMLDivElement | null>(null);
  const [historyCustomerSearchTerm, setHistoryCustomerSearchTerm] = useState('');
  const [historyCustomerSearchOpen, setHistoryCustomerSearchOpen] = useState(false);
  const historyCustomerSearchBoxRef = useRef<HTMLDivElement | null>(null);
  const pageSize = 10;
  const debtorsPageSize = 10;
  const [debtorsPage, setDebtorsPage] = useState(1);

  const [form, setForm] = useState({
    payment_number: '',
    distribution_invoice_id: '',
    customer_id: '',
    payment_date: new Date().toISOString().split('T')[0],
    amount: '',
    payment_method: 'cash',
    reference_no: '',
    bank_name: '',
    status: 'received',
    notes: '',
  });
  const paymentWidgetItems = [
    { id: 'distribution-payments-nav-back-button', name: 'Payments Back Button' },
    { id: 'distribution-payments-nav-action-buttons', name: 'Payments Nav Action Buttons' },
    { id: 'distribution-payments-offline-status-card', name: 'Payments Offline Status Card' },
    { id: 'distribution-payments-route-filter-card', name: 'Payments Route Filter Card' },
    { id: 'distribution-payments-ledger-filter-card', name: 'Payments Ledger Filter Card' },
    { id: 'distribution-payments-debtors-card', name: 'Payments Debtors Card' },
    { id: 'distribution-payments-records-card', name: 'Payments Records Card' },
    { id: 'distribution-payments-records-table-headings', name: 'Payments Records Table Headings' },
    { id: 'distribution-payments-row-action-buttons', name: 'Payments Row Action Buttons' },
    { id: 'distribution-payments-modal-pane', name: 'Payments Modal Pane' },
    { id: 'distribution-payments-modal-heading', name: 'Payments Modal Heading' },
    { id: 'distribution-payments-modal-action-buttons', name: 'Payments Modal Action Buttons' },
  ];
  const isWidgetVisible = (widgetKey: string) => widgetVisibility[widgetKey] !== false;
  const hiddenWidgetCount = paymentWidgetItems.filter((item) => widgetVisibility[item.id] === false).length;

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

  const restoreHiddenWidgetsAfterFix = () => {
    const hiddenKeys = paymentWidgetItems.map((item) => item.id).filter((key) => widgetVisibility[key] === false);
    if (!hiddenKeys.length) return;
    openSuperAdminConfirmation(hiddenKeys.map((key) => ({ widget_key: key, is_visible: true })), 'restore');
  };

  const showRestoreWidgetList = () => {
    if (!superAdminEmail.trim() || !superAdminPassword) return;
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
        lock_widget_controls: true,
      }, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
      setWidgetVisibility((prev) => ({ ...prev, [widgetKey]: true }));
    } finally {
      setRestoreWidgetLoadingKey(null);
    }
  };

  const openUnlockWidgetsAfterFix = () => openSuperAdminConfirmation([], 'unlock');

  const unlockWidgetControls = async () => {
    if (!token || !superAdminEmail.trim() || !superAdminPassword) return;
    const fallbackWidgetKey = paymentWidgetItems[0]?.id || 'distribution-payments-nav-back-button';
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

  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) router.push('/');
    else setToken(storedToken);
  }, [router]);

  useEffect(() => {
    if (token) {
      resolveAssignedRoute();
      fetchData();
      fetchWidgetVisibility(token);
    }
  }, [token]);

  useEffect(() => {
    if (!token) return;
    void axios.get('/api/companies', {
      headers: { Authorization: `Bearer ${token}` },
      params: { per_page: 1 },
    }).then((response) => {
      const rows = Array.isArray(response.data) ? response.data : (response.data?.data || []);
      if (Array.isArray(rows) && rows[0]) {
        setReceiptCompany(rows[0] as CompanyProfile);
      }
    }).catch((error) => {
      console.error('Error loading company profile for payment receipt:', error);
    });
  }, [token]);

  useEffect(() => {
    const entry = (searchParams.get('entry') || '').trim().toLowerCase();
    const isOutstandingEntry = entry === 'outstanding';
    setPaymentEntryMode(isOutstandingEntry ? 'outstanding' : 'default');
    if (isOutstandingEntry) {
      setShowPaymentModal(true);
      setForm((prev) => ({
        ...prev,
        distribution_invoice_id: '',
        notes: prev.notes || 'Outstanding collection without invoice',
      }));
    }
  }, [searchParams]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setIsOnline(window.navigator.onLine);
    setPendingOfflinePayments(readOfflineQueue<PendingOfflinePaymentPayload>(DISTRIBUTION_OFFLINE_KEYS.payments));

    const onNetworkChange = () => {
      setIsOnline(window.navigator.onLine);
      setPendingOfflinePayments(readOfflineQueue<PendingOfflinePaymentPayload>(DISTRIBUTION_OFFLINE_KEYS.payments));
    };

    window.addEventListener('online', onNetworkChange);
    window.addEventListener('offline', onNetworkChange);

    return () => {
      window.removeEventListener('online', onNetworkChange);
      window.removeEventListener('offline', onNetworkChange);
    };
  }, []);

  useEffect(() => {
    writeOfflineQueue(DISTRIBUTION_OFFLINE_KEYS.payments, pendingOfflinePayments);
  }, [pendingOfflinePayments]);

  const resolveAssignedRoute = async () => {
    const searchParams = typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search)
      : null;

    const routeFromQuery = searchParams?.get('route_id');

    if (routeFromQuery) {
      setAssignedRouteId(routeFromQuery);
      localStorage.setItem('distribution_assigned_route_id', routeFromQuery);
    }

    const cachedRouteId = localStorage.getItem('distribution_assigned_route_id');
    if (cachedRouteId) {
      setAssignedRouteId(cachedRouteId);
    }

    try {
      const userRes = await axios.get('/api/user', {
        headers: { Authorization: `Bearer ${token}` },
      });

      const employeeId = Number(userRes.data?.employee_id || userRes.data?.employee?.id || 0);
      const userData = userRes.data || {};
      const roleNames = [
        String(userData?.role || ''),
        ...(Array.isArray(userData?.roles) ? userData.roles.map((r: unknown) => {
          if (typeof r === 'object' && r !== null && 'name' in r) {
            return String((r as { name?: unknown }).name || '');
          }
          return String(r || '');
        }) : []),
      ].join(' ').toLowerCase();
      const adminUser = !employeeId || roleNames.includes('super admin') || roleNames.includes('admin');
      setIsAdmin(adminUser);

      if (adminUser) {
        const cachedAdminRoute = localStorage.getItem('distribution_admin_payment_route_filter') || '';
        const adminRoute = routeFromQuery || cachedAdminRoute;
        setAssignedRouteId('');
        if (adminRoute) {
          setSelectedRouteFilter(adminRoute);
        }
        return;
      }

      if (routeFromQuery) return;
      if (!employeeId) return;

      const loadsRes = await axios.get('/api/vehicle-loading/loads', {
        headers: { Authorization: `Bearer ${token}` },
      });

      const loads: LoadApiRecord[] = Array.isArray(loadsRes.data)
        ? (loadsRes.data as LoadApiRecord[])
        : (Array.isArray(loadsRes.data?.data) ? (loadsRes.data.data as LoadApiRecord[]) : []);
      const assignedLoad = loads
        .filter((load) => Number(load.sales_ref_id) === employeeId && ['pending', 'in_transit'].includes(String(load.status || '')))
        .sort((a, b) => new Date(b.load_date || b.created_at || 0).getTime() - new Date(a.load_date || a.created_at || 0).getTime())[0];

      if (assignedLoad?.route_id) {
        const routeId = String(assignedLoad.route_id);
        setAssignedRouteId(routeId);
        localStorage.setItem('distribution_assigned_route_id', routeId);
      }
    } catch (error) {
      console.error('Error resolving assigned route on payments page:', error);
    }
  };

  useEffect(() => {
    if (!isAdmin) return;
    localStorage.setItem('distribution_admin_payment_route_filter', selectedRouteFilter || '');
  }, [isAdmin, selectedRouteFilter]);

  const routeOptions = useMemo(() => {
    const map = new Map<string, string>();
    customers.forEach((customer) => {
      const routeId = String(customer?.route_id || '').trim();
      if (!routeId) return;
      const routeLabel = String(customer?.route?.route_name || customer?.route?.name || customer?.route_name || `Route ${routeId}`);
      if (!map.has(routeId)) {
        map.set(routeId, routeLabel);
      }
    });
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [customers]);

  const activeRouteFilter = isAdmin ? selectedRouteFilter : assignedRouteId;

  const scopedCustomers = useMemo(() => {
    if (!activeRouteFilter) return customers;
    return customers.filter((customer) => String(customer?.route_id || '') === activeRouteFilter);
  }, [customers, activeRouteFilter]);

  const formatCustomerOptionLabel = (customer: CustomerRecord) => {
    const name = String(customer?.shop_name || `Customer #${customer?.id || ''}`);
    const code = String(customer?.customer_code || '').trim();
    return code ? `${name} (${code})` : name;
  };

  const selectedFormCustomer = useMemo(() => {
    const customerId = Number(form.customer_id || 0);
    if (!customerId) return null;
    return scopedCustomers.find((customer) => Number(customer.id) === customerId) || null;
  }, [form.customer_id, scopedCustomers]);

  const selectedHistoryCustomerForSelect = useMemo(() => {
    const customerId = Number(historyCustomerSelect || 0);
    if (!customerId) return null;
    return scopedCustomers.find((customer) => Number(customer.id) === customerId) || null;
  }, [historyCustomerSelect, scopedCustomers]);

  const filteredCustomerOptions = useMemo(() => {
    const query = customerSearchTerm.trim().toLowerCase();
    if (!query) return scopedCustomers;

    return scopedCustomers.filter((customer) => {
      const name = String(customer?.shop_name || '').toLowerCase();
      const code = String(customer?.customer_code || '').toLowerCase();
      const routeName = String(customer?.route?.route_name || customer?.route?.name || customer?.route_name || '').toLowerCase();
      return name.includes(query) || code.includes(query) || routeName.includes(query);
    });
  }, [scopedCustomers, customerSearchTerm]);

  const filteredHistoryCustomerOptions = useMemo(() => {
    const query = historyCustomerSearchTerm.trim().toLowerCase();
    if (!query) return scopedCustomers;

    return scopedCustomers.filter((customer) => {
      const name = String(customer?.shop_name || '').toLowerCase();
      const code = String(customer?.customer_code || '').toLowerCase();
      const routeName = String(customer?.route?.route_name || customer?.route?.name || customer?.route_name || '').toLowerCase();
      return name.includes(query) || code.includes(query) || routeName.includes(query);
    });
  }, [scopedCustomers, historyCustomerSearchTerm]);

  const scopedCustomerIdSet = useMemo(
    () => new Set(scopedCustomers.map((customer) => Number(customer.id))),
    [scopedCustomers]
  );

  const scopedInvoices = useMemo(() => {
    if (!activeRouteFilter) return invoices;
    return invoices.filter((invoice) => scopedCustomerIdSet.has(Number(invoice?.customer_id || 0)));
  }, [invoices, scopedCustomerIdSet, activeRouteFilter]);

  const scopedPayments = useMemo(() => {
    if (!activeRouteFilter) return payments;
    return payments.filter((payment) => scopedCustomerIdSet.has(Number(payment?.customer_id || 0)));
  }, [payments, scopedCustomerIdSet, activeRouteFilter]);

  const getInvoiceDueAmount = (invoice: InvoiceRecord): number => {
    const total = Number(invoice?.total || 0);
    const paidAmount = Number(invoice?.paid_amount || 0);
    const explicitDue = Number(invoice?.due_amount || invoice?.balance_amount || 0);

    if (explicitDue > 0) {
      return explicitDue;
    }

    return Math.max(0, total - paidAmount);
  };

  const dueInvoices = useMemo(
    () =>
      scopedInvoices.filter((invoice) => {
        const due = getInvoiceDueAmount(invoice);
        const status = String(invoice?.status || '').toLowerCase();
        return due > 0 && status !== 'paid' && status !== 'cancelled';
      }),
    [scopedInvoices]
  );

  const totalPages = useMemo(
    () => Math.max(1, Math.ceil(scopedPayments.length / pageSize)),
    [scopedPayments.length]
  );

  const pagedPayments = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return scopedPayments.slice(start, start + pageSize);
  }, [scopedPayments, currentPage]);

  const customerDueInvoices = useMemo(() => {
    const customerId = Number(form.customer_id || 0);
    if (!customerId) return dueInvoices;
    return dueInvoices.filter((invoice) => Number(invoice?.customer_id || 0) === customerId);
  }, [dueInvoices, form.customer_id]);

  const customerDueInvoicesOrdered = useMemo(() => {
    return [...customerDueInvoices].sort((a, b) => {
      const aDate = new Date(String(a?.invoice_date || a?.due_date || a?.created_at || '1970-01-01')).getTime();
      const bDate = new Date(String(b?.invoice_date || b?.due_date || b?.created_at || '1970-01-01')).getTime();
      if (aDate !== bDate) return aDate - bDate;
      return Number(a?.id || 0) - Number(b?.id || 0);
    });
  }, [customerDueInvoices]);

  const outstandingDebtors = useMemo(() => {
    const customerById = new Map<number, CustomerRecord>();
    scopedCustomers.forEach((customer) => {
      customerById.set(Number(customer.id), customer);
    });

    const grouped = new Map<number, {
      customer_id: number;
      customer_name: string;
      customer_code: string;
      due_invoices: number;
      total_due: number;
      last_invoice_date: string;
    }>();

    dueInvoices.forEach((invoice) => {
      const customerId = Number(invoice?.customer_id || 0);
      if (!customerId) return;

      const due = getInvoiceDueAmount(invoice);
      const fallbackCustomer = customerById.get(customerId);
      const invoiceDate = String(invoice?.invoice_date || '');

      const current = grouped.get(customerId) || {
        customer_id: customerId,
        customer_name: invoice?.customer?.shop_name || fallbackCustomer?.shop_name || `Customer #${customerId}`,
        customer_code: invoice?.customer?.customer_code || fallbackCustomer?.customer_code || '-',
        due_invoices: 0,
        total_due: 0,
        last_invoice_date: '',
      };

      current.due_invoices += 1;
      current.total_due += due;
      if (!current.last_invoice_date || (invoiceDate && invoiceDate > current.last_invoice_date)) {
        current.last_invoice_date = invoiceDate;
      }

      grouped.set(customerId, current);
    });

    return Array.from(grouped.values()).sort((a, b) => b.total_due - a.total_due);
  }, [dueInvoices, scopedCustomers]);

  const totalOutstandingAmount = useMemo(
    () => outstandingDebtors.reduce((sum, row) => sum + Number(row.total_due || 0), 0),
    [outstandingDebtors]
  );

  const debtorsTotalPages = useMemo(
    () => Math.max(1, Math.ceil(outstandingDebtors.length / debtorsPageSize)),
    [outstandingDebtors.length]
  );

  const pagedOutstandingDebtors = useMemo(() => {
    const start = (debtorsPage - 1) * debtorsPageSize;
    return outstandingDebtors.slice(start, start + debtorsPageSize);
  }, [outstandingDebtors, debtorsPage]);

  const selectedHistoryCustomer = useMemo(() => {
    if (!historyCustomerId) return null;
    return scopedCustomers.find((customer) => Number(customer.id) === Number(historyCustomerId)) || null;
  }, [historyCustomerId, scopedCustomers]);

  const customerLedger = useMemo(() => {
    if (!historyCustomerId) return [] as Array<{
      date: string;
      type: string;
      reference: string;
      details: string;
      debit: number;
      credit: number;
      balance: number;
    }>;

    const customerInvoices = scopedInvoices
      .filter((invoice) => Number(invoice?.customer_id || 0) === Number(historyCustomerId))
      .map((invoice) => ({
        date: String(invoice?.invoice_date || ''),
        created_at: String(invoice?.created_at || ''),
        priority: 1,
        type: 'Invoice',
        reference: String(invoice?.invoice_number || `INV-${invoice?.id || ''}`),
        details: String(invoice?.status || 'pending'),
        debit: Number(invoice?.total || 0),
        credit: 0,
      }));

    const customerPayments = scopedPayments
      .filter((payment) => Number(payment?.customer_id || 0) === Number(historyCustomerId))
      .map((payment) => {
        const status = String(payment?.status || '').toLowerCase();
        const amount = Number(payment?.amount || 0);
        const isBounced = status === 'bounced';

        return {
          date: String(payment?.payment_date || ''),
          created_at: String(payment?.created_at || ''),
          priority: 2,
          type: isBounced ? 'Bounced Payment' : 'Payment',
          reference: String(payment?.payment_number || `PAY-${payment?.id || ''}`),
          details: `${String(payment?.payment_method || '-').replace('_', ' ')} | ${status || '-'}`,
          debit: isBounced ? amount : 0,
          credit: isBounced ? 0 : amount,
        };
      });

    const timeline = [...customerInvoices, ...customerPayments].sort((a, b) => {
      const ad = new Date(a.date || a.created_at || 0).getTime();
      const bd = new Date(b.date || b.created_at || 0).getTime();
      if (ad !== bd) return ad - bd;
      if (a.priority !== b.priority) return a.priority - b.priority;
      return (a.reference || '').localeCompare(b.reference || '');
    });

    let runningBalance = 0;
    return timeline.map((entry) => {
      runningBalance += Number(entry.debit || 0) - Number(entry.credit || 0);
      return {
        date: entry.date,
        type: entry.type,
        reference: entry.reference,
        details: entry.details,
        debit: Number(entry.debit || 0),
        credit: Number(entry.credit || 0),
        balance: runningBalance,
      };
    });
  }, [historyCustomerId, scopedInvoices, scopedPayments]);

  const ledgerTotals = useMemo(() => {
    const debit = customerLedger.reduce((sum, row) => sum + Number(row.debit || 0), 0);
    const credit = customerLedger.reduce((sum, row) => sum + Number(row.credit || 0), 0);
    const closingBalance = customerLedger.length ? Number(customerLedger[customerLedger.length - 1].balance || 0) : 0;

    return {
      debit,
      credit,
      closingBalance,
    };
  }, [customerLedger]);

  const openCustomerHistory = (customerId: number) => {
    setHistoryCustomerId(customerId);
    setShowHistoryModal(true);
  };

  const openSelectedCustomerHistory = () => {
    const customerId = Number(historyCustomerSelect || 0);
    if (!customerId) return;
    openCustomerHistory(customerId);
  };

  useEffect(() => {
    if (!form.distribution_invoice_id) return;
    const selectedInvoiceId = Number(form.distribution_invoice_id);
    const stillValid = customerDueInvoices.some((invoice) => Number(invoice.id) === selectedInvoiceId);

    if (!stillValid) {
      setForm((prev) => ({ ...prev, distribution_invoice_id: '' }));
    }
  }, [customerDueInvoices, form.distribution_invoice_id]);

  useEffect(() => {
    setCurrentPage(1);
  }, [scopedPayments.length]);

  useEffect(() => {
    setDebtorsPage(1);
  }, [outstandingDebtors.length]);

  useEffect(() => {
    if (form.customer_id && !scopedCustomers.some((customer) => Number(customer.id) === Number(form.customer_id))) {
      setForm((prev) => ({
        ...prev,
        customer_id: '',
        distribution_invoice_id: '',
      }));
    }

    if (historyCustomerSelect && !scopedCustomers.some((customer) => Number(customer.id) === Number(historyCustomerSelect))) {
      setHistoryCustomerSelect('');
    }

    if (historyCustomerId && !scopedCustomers.some((customer) => Number(customer.id) === Number(historyCustomerId))) {
      setHistoryCustomerId(null);
      setShowHistoryModal(false);
    }
  }, [scopedCustomers, form.customer_id, historyCustomerSelect, historyCustomerId]);

  useEffect(() => {
    if (selectedFormCustomer) {
      setCustomerSearchTerm(formatCustomerOptionLabel(selectedFormCustomer));
    }
  }, [selectedFormCustomer]);

  useEffect(() => {
    if (selectedHistoryCustomerForSelect) {
      setHistoryCustomerSearchTerm(formatCustomerOptionLabel(selectedHistoryCustomerForSelect));
    }
  }, [selectedHistoryCustomerForSelect]);

  useEffect(() => {
    const onDocumentMouseDown = (event: MouseEvent) => {
      if (customerSearchBoxRef.current && !customerSearchBoxRef.current.contains(event.target as Node)) {
        setCustomerSearchOpen(false);
      }

      if (historyCustomerSearchBoxRef.current && !historyCustomerSearchBoxRef.current.contains(event.target as Node)) {
        setHistoryCustomerSearchOpen(false);
      }
    };

    document.addEventListener('mousedown', onDocumentMouseDown);
    return () => {
      document.removeEventListener('mousedown', onDocumentMouseDown);
    };
  }, []);

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      const [paymentsRes, customersRes, invoicesRes] = await Promise.all([
        axios.get('/api/distribution/payments', { headers: { Authorization: `Bearer ${token}` }, params: { per_page: 100 } }),
        axios.get('/api/distribution/customers', { headers: { Authorization: `Bearer ${token}` }, params: { per_page: 1000 } }),
        axios.get('/api/distribution/invoices', { headers: { Authorization: `Bearer ${token}` }, params: { per_page: 1000 } }),
      ]);

      setPayments(paymentsRes.data?.data?.data || []);
      setCustomers(customersRes.data?.data?.data || []);
      setInvoices(invoicesRes.data?.data?.data || []);
      setForm((prev) => ({ ...prev, payment_number: `PAY-${Date.now()}` }));
    } catch (error) {
      console.error('Error loading payments data:', error);
      setPayments([]);
    } finally {
      setLoading(false);
    }
  }, [token]);

  const syncOfflinePayments = useCallback(async () => {
    if (!token || syncingOfflinePayments || pendingOfflinePayments.length === 0) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    setSyncingOfflinePayments(true);
    try {
      const stillPending: OfflineQueueEntry<PendingOfflinePaymentPayload>[] = [];
      let syncedAny = false;

      for (const entry of pendingOfflinePayments) {
        try {
          await axios.post('/api/distribution/payments', entry.payload, {
            headers: { Authorization: `Bearer ${token}` },
          });
          syncedAny = true;
        } catch (error) {
          if (isLikelyNetworkError(error)) {
            stillPending.push(entry);
            continue;
          }

          console.error('Failed to sync offline payment entry, keeping in queue:', error);
          stillPending.push(entry);
        }
      }

      if (syncedAny) {
        setPendingOfflinePayments(stillPending);
        await fetchData();
      }
    } finally {
      setSyncingOfflinePayments(false);
    }
  }, [token, syncingOfflinePayments, pendingOfflinePayments, fetchData]);

  useEffect(() => {
    if (!token) return;

    const handleOnline = () => {
      syncOfflinePayments();
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleOnline);
    }

    syncOfflinePayments();

    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleOnline);
      }
    };
  }, [token, pendingOfflinePayments.length, syncOfflinePayments]);

  const formatPaymentMethod = (method: string) =>
    String(method || '').replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());

  const openOutstandingReceiptPreview = (
    customerId: number,
    paymentDate: string,
    paymentMethod: string,
    referenceNo: string,
    bankName: string,
    notes: string,
    paymentRows: PendingOfflinePaymentPayload[],
    paymentNumber: string,
  ) => {
    const customer = scopedCustomers.find((row) => Number(row?.id || 0) === Number(customerId))
      || customers.find((row) => Number(row?.id || 0) === Number(customerId));
    const invoiceMap = new Map<number, InvoiceRecord>(
      scopedInvoices
        .filter((invoice) => Number(invoice?.customer_id || 0) === Number(customerId))
        .map((invoice) => [Number(invoice?.id || 0), invoice]),
    );

    const allocations: OutstandingReceiptAllocation[] = paymentRows.map((row) => {
      const invoiceId = Number(row.distribution_invoice_id || 0);
      const invoice = invoiceId > 0 ? invoiceMap.get(invoiceId) : null;
      const dueBefore = invoice ? getInvoiceDueAmount(invoice) : 0;
      const paidAmount = Number(row.amount || 0);
      const dueAfter = invoice ? Math.max(0, dueBefore - paidAmount) : 0;

      return {
        invoiceNumber: invoice?.invoice_number || 'Outstanding Credit',
        invoiceDate: invoice?.invoice_date ? String(invoice.invoice_date) : paymentDate,
        dueBefore,
        paidAmount,
        dueAfter,
      };
    });

    setOutstandingReceiptPreview({
      paymentNumber,
      customerName: String(customer?.shop_name || `Customer #${customerId}`),
      customerCode: String(customer?.customer_code || '-'),
      paymentDate,
      paymentMethod: formatPaymentMethod(paymentMethod),
      referenceNo: referenceNo.trim(),
      bankName: bankName.trim(),
      notes: notes.trim(),
      totalAmount: paymentRows.reduce((sum, row) => sum + Number(row.amount || 0), 0),
      allocations,
    });
  };

  const printOutstandingReceipt = () => {
    if (!outstandingReceiptPreview) return;
    const width = receiptPrintLayout === '80mm' ? '80mm' : '210mm';
    document.documentElement.style.setProperty('--outstanding-receipt-width', width);
    document.documentElement.setAttribute('data-outstanding-print-layout', receiptPrintLayout);
    window.print();
  };

  const createPayment = async (e: React.FormEvent) => {
    e.preventDefault();

    if (form.payment_method === 'check') {
      if (!form.reference_no.trim()) {
        alert('Cheque number is required for check payments.');
        return;
      }

      if (!form.bank_name.trim()) {
        alert('Bank name is required for check payments.');
        return;
      }
    }

    const customerId = Number(form.customer_id || 0);
    const amount = Number(form.amount || 0);
    if (!customerId || amount <= 0) {
      alert('Please select a customer and enter a valid amount.');
      return;
    }

    const selectedInvoiceId = form.distribution_invoice_id ? Number(form.distribution_invoice_id) : null;
    if (paymentEntryMode === 'outstanding' && !selectedInvoiceId && customerDueInvoicesOrdered.length === 0) {
      alert('Selected customer has no due invoices to settle.');
      return;
    }

    const buildOutstandingAllocation = (): PendingOfflinePaymentPayload[] => {
      if (selectedInvoiceId) {
        return [{
          ...form,
          distribution_invoice_id: selectedInvoiceId,
          customer_id: customerId,
          amount,
        }];
      }

      if (paymentEntryMode !== 'outstanding') {
        return [{
          ...form,
          distribution_invoice_id: null,
          customer_id: customerId,
          amount,
        }];
      }

      let remaining = amount;
      const allocations: PendingOfflinePaymentPayload[] = [];

      customerDueInvoicesOrdered.forEach((invoice, index) => {
        if (remaining <= 0) return;
        const due = getInvoiceDueAmount(invoice);
        if (due <= 0) return;

        const applied = Math.min(remaining, due);
        if (applied <= 0) return;

        allocations.push({
          ...form,
          payment_number: `${form.payment_number}-${index + 1}`,
          distribution_invoice_id: Number(invoice.id),
          customer_id: customerId,
          amount: Number(applied.toFixed(2)),
          notes: form.notes?.trim() || 'Outstanding allocation by invoice date',
        });
        remaining -= applied;
      });

      if (allocations.length === 0) {
        return [{
          ...form,
          distribution_invoice_id: null,
          customer_id: customerId,
          amount,
        }];
      }

      if (remaining > 0) {
        allocations.push({
          ...form,
          payment_number: `${form.payment_number}-EX`,
          distribution_invoice_id: null,
          customer_id: customerId,
          amount: Number(remaining.toFixed(2)),
          notes: form.notes?.trim() || 'Outstanding excess credit (no due invoice linked)',
        });
      }

      return allocations;
    };

    const paymentRows = buildOutstandingAllocation();
    const shouldPreviewOutstandingReceipt = paymentEntryMode === 'outstanding';

    const queuePaymentOffline = () => {
      const queuedEntries: OfflineQueueEntry<PendingOfflinePaymentPayload>[] = paymentRows.map((payload) => ({
        id: makeOfflineEntryId('dist-payment'),
        createdAt: new Date().toISOString(),
        payload,
      }));

      setPendingOfflinePayments((previous) => [...previous, ...queuedEntries]);
      setForm({
        payment_number: `PAY-${Date.now()}`,
        distribution_invoice_id: '',
        customer_id: '',
        payment_date: new Date().toISOString().split('T')[0],
        amount: '',
        payment_method: 'cash',
        reference_no: '',
        bank_name: '',
        status: 'received',
        notes: '',
      });
      setShowPaymentModal(false);
      setPaymentEntryMode('default');
      if (shouldPreviewOutstandingReceipt) {
        openOutstandingReceiptPreview(
          customerId,
          form.payment_date,
          form.payment_method,
          form.reference_no,
          form.bank_name,
          form.notes,
          paymentRows,
          form.payment_number,
        );
      }
      alert('No internet connection. Payment saved offline and will sync automatically when connection is restored.');
    };

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      queuePaymentOffline();
      return;
    }

    try {
      setSaving(true);
      if (paymentRows.length > 1) {
        await axios.post('/api/distribution/payments/bulk', { payments: paymentRows }, { headers: { Authorization: `Bearer ${token}` } });
      } else {
        await axios.post('/api/distribution/payments', paymentRows[0], { headers: { Authorization: `Bearer ${token}` } });
      }

      setForm({
        payment_number: `PAY-${Date.now()}`,
        distribution_invoice_id: '',
        customer_id: '',
        payment_date: new Date().toISOString().split('T')[0],
        amount: '',
        payment_method: 'cash',
        reference_no: '',
        bank_name: '',
        status: 'received',
        notes: '',
      });
      setShowPaymentModal(false);
      setPaymentEntryMode('default');
      if (shouldPreviewOutstandingReceipt) {
        openOutstandingReceiptPreview(
          customerId,
          form.payment_date,
          form.payment_method,
          form.reference_no,
          form.bank_name,
          form.notes,
          paymentRows,
          form.payment_number,
        );
      }
      fetchData();
    } catch (error) {
      if (isLikelyNetworkError(error)) {
        queuePaymentOffline();
        return;
      }
      const message = typeof error === 'object' && error !== null && 'response' in error
        ? String((error as { response?: { data?: { message?: string } } }).response?.data?.message || '')
        : '';
      alert(message || 'Failed to record payment');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="text-stone-900">
      <header className="mb-5 flex flex-col gap-3 border-b border-stone-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="contents">
          <div className="contents">
            <div className="flex items-center justify-between sm:justify-start gap-3">
              <div className="flex items-center gap-3">
                <div>
                  <h2 className="text-lg font-semibold text-stone-900">Payments</h2>
                  <p className="mt-0.5 text-sm text-stone-500">Register and track collected payments.</p>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {isWidgetVisible('distribution-payments-nav-action-buttons') && <button
                type="button"
                onClick={() => {
                  setPaymentEntryMode('default');
                  setShowPaymentModal(true);
                }}
                className="rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-700"
              >
                Add payment
              </button>}
              {isWidgetVisible('distribution-payments-nav-action-buttons') && <button
                type="button"
                onClick={() => {
                  setPaymentEntryMode('outstanding');
                  setForm((prev) => ({
                    ...prev,
                    distribution_invoice_id: '',
                    notes: prev.notes || 'Outstanding collection without invoice',
                  }));
                  setShowPaymentModal(true);
                }}
                className="rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
              >
                Collect outstanding (no invoice)
              </button>}
              {!widgetControlsLocked && isWidgetVisible('distribution-payments-nav-action-buttons') && <button type="button" onClick={() => stageWidgetVisibilityChange('distribution-payments-nav-action-buttons', false)} className="rounded-md border border-stone-300 bg-white px-2 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-100">✕</button>}
            </div>
          </div>
        </div>
      </header>

      <div className="w-full space-y-6">

        {isWidgetVisible('distribution-payments-offline-status-card') && <section className={`rounded-lg border px-4 py-3 ${isOnline ? 'border-emerald-200 bg-emerald-50' : 'border-amber-200 bg-amber-50'}`}>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-sm">
            <p className={isOnline ? 'text-emerald-800' : 'text-amber-800'}>
              {isOnline ? 'Online mode: payments sync directly to server.' : 'Offline mode: new payments are saved locally.'}
            </p>
            <div className="flex items-center gap-2"><p className="text-xs font-semibold text-stone-700">
              Pending offline payments: {pendingOfflinePayments.length}
              {syncingOfflinePayments ? ' (syncing...)' : ''}
            </p>{!widgetControlsLocked && <button type="button" onClick={() => stageWidgetVisibilityChange('distribution-payments-offline-status-card', false)} className="rounded-md border border-stone-300 bg-white px-2 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-100">✕</button>}</div>
          </div>
        </section>}

        {isWidgetVisible('distribution-payments-route-filter-card') && <section className="rounded-lg border border-stone-200 bg-white p-3 sm:p-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-stone-900">Route Filter</h2>
            {!isAdmin && assignedRouteId && (
              <span className="text-xs text-green-700 font-medium">Auto route filter enabled</span>
            )}
            {!widgetControlsLocked && <button type="button" onClick={() => stageWidgetVisibilityChange('distribution-payments-route-filter-card', false)} className="rounded-md border border-stone-300 bg-white px-2 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-100">✕</button>}
          </div>

          {isAdmin ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-stone-700 mb-1">Filter By Route</label>
                <select
                  value={selectedRouteFilter}
                  onChange={(e) => setSelectedRouteFilter(e.target.value)}
                  className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
                >
                  <option value="">All Routes</option>
                  {routeOptions.map((route) => (
                    <option key={route.id} value={route.id}>
                      {route.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-1 flex sm:justify-end">
                <button
                  type="button"
                  onClick={() => setSelectedRouteFilter('')}
                  className="w-full sm:w-auto px-4 py-2 rounded-md border border-stone-300 text-sm text-stone-700 hover:bg-stone-50"
                >
                  Clear
                </button>
              </div>
            </div>
          ) : (
            <p className="text-xs text-stone-500">
              Showing data for your allocated route only.
            </p>
          )}
        </section>}

        {isWidgetVisible('distribution-payments-ledger-filter-card') && <section className="rounded-lg border border-stone-200 bg-white p-3 sm:p-4">
          <div className="mb-2">
            <h2 className="text-sm font-semibold text-stone-900">Customer Ledger View</h2>
            <p className="text-xs text-stone-500">Select a customer to open payment and invoice history ledger.</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-stone-700 mb-1">Customer</label>
              <div className="relative" ref={historyCustomerSearchBoxRef}>
                <input
                  type="text"
                  value={historyCustomerSearchTerm}
                  onFocus={() => setHistoryCustomerSearchOpen(true)}
                  onChange={(e) => {
                    const nextValue = e.target.value;
                    setHistoryCustomerSearchTerm(nextValue);
                    setHistoryCustomerSearchOpen(true);
                    setHistoryCustomerSelect('');
                  }}
                  placeholder="Type customer name / code"
                  className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
                  autoComplete="off"
                />
                {historyCustomerSearchOpen && (
                  <div className="absolute left-0 right-0 z-30 mt-1 max-h-52 overflow-auto rounded-md border border-stone-200 bg-white">
                    {filteredHistoryCustomerOptions.length === 0 ? (
                      <p className="px-3 py-2 text-xs text-stone-500">No matching customers</p>
                    ) : (
                      filteredHistoryCustomerOptions.map((customer) => (
                        <button
                          key={customer.id}
                          type="button"
                          onClick={() => {
                            setHistoryCustomerSelect(String(customer.id));
                            setHistoryCustomerSearchTerm(formatCustomerOptionLabel(customer));
                            setHistoryCustomerSearchOpen(false);
                          }}
                          className="block w-full border-b border-stone-100 px-3 py-2 text-left text-sm text-stone-700 last:border-b-0 hover:bg-stone-50"
                        >
                          <span className="font-medium text-stone-900">{customer.shop_name || `Customer #${customer.id}`}</span>
                          {customer.customer_code && <span className="ml-1 text-xs text-stone-500">({customer.customer_code})</span>}
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
            </div>
            <div className="sm:col-span-1 flex sm:justify-end">
              <button
                type="button"
                onClick={openSelectedCustomerHistory}
                disabled={!historyCustomerSelect}
                className="w-full sm:w-auto px-4 py-2 rounded-md bg-stone-900 text-white text-sm font-medium hover:bg-stone-700 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                View History
              </button>
            </div>
          </div>
        </section>}

        {isWidgetVisible('distribution-payments-debtors-card') && <section className="rounded-lg border border-stone-200 bg-white overflow-hidden">
          <div className="px-4 sm:px-6 py-3 border-b border-stone-100 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-stone-900">Outstanding Debtors</h2>
              <p className="text-xs text-stone-500">Customers with unpaid invoices and current due balances.</p>
            </div>
            {!widgetControlsLocked && <button type="button" onClick={() => stageWidgetVisibilityChange('distribution-payments-debtors-card', false)} className="rounded-md border border-stone-300 bg-white px-2 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-100">✕</button>}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 px-4 sm:px-6 py-3 border-b border-stone-100 bg-stone-50">
            <div className="rounded-lg border border-stone-200 bg-white px-3 py-2">
              <p className="text-[11px] text-stone-500">Total Debtors</p>
              <p className="text-base font-semibold text-stone-900">{outstandingDebtors.length}</p>
            </div>
            <div className="rounded-lg border border-stone-200 bg-white px-3 py-2">
              <p className="text-[11px] text-stone-500">Due Invoices</p>
              <p className="text-base font-semibold text-stone-900">{dueInvoices.length}</p>
            </div>
            <div className="rounded-lg border border-stone-200 bg-white px-3 py-2">
              <p className="text-[11px] text-stone-500">Total Outstanding</p>
              <p className="text-base font-semibold text-red-700">{totalOutstandingAmount.toFixed(2)}</p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-stone-200">
              <thead className="bg-stone-50">
                <tr>
                  <th className="px-4 py-2 text-left text-xs text-stone-500">Customer</th>
                  <th className="px-4 py-2 text-left text-xs text-stone-500">Code</th>
                  <th className="px-4 py-2 text-right text-xs text-stone-500">Due Invoices</th>
                  <th className="px-4 py-2 text-right text-xs text-stone-500">Outstanding</th>
                  <th className="px-4 py-2 text-left text-xs text-stone-500">Last Invoice Date</th>
                  <th className="px-4 py-2 text-right text-xs text-stone-500">Actions</th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-stone-200">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-stone-500">Loading...</td>
                  </tr>
                ) : outstandingDebtors.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-stone-500">No outstanding debtors right now.</td>
                  </tr>
                ) : (
                  pagedOutstandingDebtors.map((row) => (
                    <tr key={row.customer_id} className="hover:bg-stone-50">
                      <td className="px-4 py-2 text-sm text-stone-700">{row.customer_name}</td>
                      <td className="px-4 py-2 text-sm text-stone-700">{row.customer_code}</td>
                      <td className="px-4 py-2 text-sm text-stone-700 text-right">{row.due_invoices}</td>
                      <td className="px-4 py-2 text-sm text-right font-semibold text-red-700">{Number(row.total_due).toFixed(2)}</td>
                      <td className="px-4 py-2 text-sm text-stone-700">
                        {row.last_invoice_date ? new Date(row.last_invoice_date).toLocaleDateString() : '-'}
                      </td>
                      <td className="px-4 py-2 text-sm text-right">
                        <button
                          type="button"
                          onClick={() => openCustomerHistory(Number(row.customer_id))}
                          className="px-3 py-1 text-xs rounded-md border border-green-200 text-green-700 hover:bg-stone-50"
                        >
                          View History
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {outstandingDebtors.length > 0 && (
            <div className="px-4 py-3 border-t border-stone-100 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-stone-600">
              <div>
                {(() => {
                  const start = (debtorsPage - 1) * debtorsPageSize + 1;
                  const end = Math.min(outstandingDebtors.length, debtorsPage * debtorsPageSize);
                  return `Showing ${start}-${end} of ${outstandingDebtors.length} debtors`;
                })()}
              </div>
              <div className="inline-flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDebtorsPage((p) => Math.max(1, p - 1))}
                  disabled={debtorsPage === 1}
                  className="px-2.5 py-1 rounded-md border border-stone-300 bg-white text-xs font-medium disabled:opacity-50 disabled:cursor-not-allowed hover:bg-stone-50"
                >
                  Previous
                </button>
                <span className="text-[11px] text-stone-500">
                  Page {debtorsPage} of {debtorsTotalPages}
                </span>
                <button
                  type="button"
                  onClick={() => setDebtorsPage((p) => Math.min(debtorsTotalPages, p + 1))}
                  disabled={debtorsPage === debtorsTotalPages}
                  className="px-2.5 py-1 rounded-md border border-stone-300 bg-white text-xs font-medium disabled:opacity-50 disabled:cursor-not-allowed hover:bg-stone-50"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </section>}

        {isWidgetVisible('distribution-payments-records-card') && <section className="rounded-lg border border-stone-200 bg-white overflow-hidden">
          <div className="px-4 sm:px-6 py-3 border-b border-stone-100 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-stone-900">Payment records</h2>
              <p className="text-xs text-stone-500">Browse all distribution payment entries.</p>
            </div>
            {!widgetControlsLocked && <button type="button" onClick={() => stageWidgetVisibilityChange('distribution-payments-records-card', false)} className="rounded-md border border-stone-300 bg-white px-2 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-100">✕</button>}
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-stone-200">
              {isWidgetVisible('distribution-payments-records-table-headings') && <thead className="bg-stone-50">
                <tr>
                  <th className="px-4 py-2 text-left text-xs text-stone-500">Payment</th>
                  <th className="px-4 py-2 text-left text-xs text-stone-500">Customer</th>
                  <th className="px-4 py-2 text-left text-xs text-stone-500">Invoice</th>
                  <th className="px-4 py-2 text-left text-xs text-stone-500">Method</th>
                  <th className="px-4 py-2 text-left text-xs text-stone-500">Date</th>
                  <th className="px-4 py-2 text-right text-xs text-stone-500">Amount</th>
                  <th className="px-4 py-2 text-left text-xs text-stone-500">Status</th>
                  <th className="px-4 py-2 text-right text-xs text-stone-500">Actions</th>
                </tr>
              </thead>}
              <tbody className="bg-white divide-y divide-stone-200">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-stone-500">Loading...</td>
                  </tr>
                ) : scopedPayments.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-stone-500">No payments yet.</td>
                  </tr>
                ) : (
                  pagedPayments.map((row) => (
                    <tr key={row.id} className="hover:bg-stone-50">
                      <td className="px-4 py-2 text-sm text-stone-700">{row.payment_number}</td>
                      <td className="px-4 py-2 text-sm text-stone-700">{row.customer?.shop_name || '-'}</td>
                      <td className="px-4 py-2 text-sm text-stone-700">{row.invoice?.invoice_number || '-'}</td>
                      <td className="px-4 py-2 text-sm text-stone-700 capitalize">{String(row.payment_method || '-').replace('_', ' ')}</td>
                      <td className="px-4 py-2 text-sm text-stone-700">
                        {row.payment_date ? new Date(row.payment_date).toLocaleDateString() : '-'}
                      </td>
                      <td className="px-4 py-2 text-sm text-stone-700 text-right">{Number(row.amount).toFixed(2)}</td>
                      <td className="px-4 py-2 text-sm text-stone-700">
                        <span className="inline-flex px-2 py-0.5 rounded-full bg-stone-100 text-[11px] font-medium text-stone-700 capitalize">
                          {row.status}
                        </span>
                      </td>
                      <td className="px-4 py-2 text-sm text-right">
                        {isWidgetVisible('distribution-payments-row-action-buttons') && (
                        <button
                          type="button"
                          onClick={() => openCustomerHistory(Number(row.customer_id || 0))}
                          disabled={!row.customer_id}
                          className="px-3 py-1 text-xs rounded-md border border-stone-300 text-stone-700 hover:bg-stone-50 disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          History
                        </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {scopedPayments.length > 0 && (
            <div className="px-4 py-3 border-t border-stone-100 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-stone-600">
              <div>
                {(() => {
                  const start = (currentPage - 1) * pageSize + 1;
                  const end = Math.min(scopedPayments.length, currentPage * pageSize);
                  return `Showing ${start}-${end} of ${scopedPayments.length} payments`;
                })()}
              </div>
              <div className="inline-flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                  className="px-2.5 py-1 rounded-md border border-stone-300 bg-white text-xs font-medium disabled:opacity-50 disabled:cursor-not-allowed hover:bg-stone-50"
                >
                  Previous
                </button>
                <span className="text-[11px] text-stone-500">
                  Page {currentPage} of {totalPages}
                </span>
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage === totalPages}
                  className="px-2.5 py-1 rounded-md border border-stone-300 bg-white text-xs font-medium disabled:opacity-50 disabled:cursor-not-allowed hover:bg-stone-50"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </section>}
      </div>

      {isWidgetVisible('distribution-payments-modal-pane') && showPaymentModal && (
        <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/40">
          <div className="relative w-full h-[90vh] md:h-auto md:w-11/12 max-w-5xl mx-auto bg-white rounded-t-2xl md:rounded-lg border border-stone-200 overflow-hidden md:max-h-[90vh] flex flex-col">
            <div className="flex items-start justify-between px-4 md:px-6 pt-4 pb-3 border-b border-stone-100 bg-stone-50">
              {isWidgetVisible('distribution-payments-modal-heading') && <div>
                <h3 className="text-base sm:text-lg md:text-xl font-semibold text-stone-900">
                  {paymentEntryMode === 'outstanding' ? 'Record outstanding payment' : 'Record new payment'}
                </h3>
                <p className="mt-0.5 text-xs sm:text-sm text-stone-500">Capture cash, check, or bank transfer collections.</p>
              </div>}
              <button
                type="button"
                onClick={() => setShowPaymentModal(false)}
                className="ml-3 inline-flex h-8 w-8 items-center justify-center rounded-full border border-stone-200 bg-white text-stone-500 hover:text-stone-700 hover:bg-stone-50"
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-4 md:px-6 pb-4 md:pb-6">
              <form onSubmit={createPayment} className="space-y-4 pt-4">
                {paymentEntryMode === 'outstanding' && (
                  <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                    Outstanding payment mode: customer and amount are required. Linked invoice is optional.
                  </div>
                )}
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3 sm:gap-4">
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">Payment Number</label>
                    <input
                      value={form.payment_number}
                      onChange={(e) => setForm({ ...form, payment_number: e.target.value })}
                      className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">Customer</label>
                    <div className="relative" ref={customerSearchBoxRef}>
                      <input
                        type="text"
                        value={customerSearchTerm}
                        onFocus={() => setCustomerSearchOpen(true)}
                        onChange={(e) => {
                          const nextValue = e.target.value;
                          setCustomerSearchTerm(nextValue);
                          setCustomerSearchOpen(true);
                          setForm((prev) => ({
                            ...prev,
                            customer_id: '',
                            distribution_invoice_id: '',
                          }));
                        }}
                        placeholder="Type customer name / code"
                        className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
                        autoComplete="off"
                        required
                      />
                      {customerSearchOpen && (
                        <div className="absolute left-0 right-0 z-30 mt-1 max-h-52 overflow-auto rounded-md border border-stone-200 bg-white">
                          {filteredCustomerOptions.length === 0 ? (
                            <p className="px-3 py-2 text-xs text-stone-500">No matching customers</p>
                          ) : (
                            filteredCustomerOptions.map((customer) => (
                              <button
                                key={customer.id}
                                type="button"
                                onClick={() => {
                                  setForm((prev) => ({
                                    ...prev,
                                    customer_id: String(customer.id),
                                    distribution_invoice_id: '',
                                  }));
                                  setCustomerSearchTerm(formatCustomerOptionLabel(customer));
                                  setCustomerSearchOpen(false);
                                }}
                                className="block w-full border-b border-stone-100 px-3 py-2 text-left text-sm text-stone-700 last:border-b-0 hover:bg-stone-50"
                              >
                                <span className="font-medium text-stone-900">{customer.shop_name || `Customer #${customer.id}`}</span>
                                {customer.customer_code && <span className="ml-1 text-xs text-stone-500">({customer.customer_code})</span>}
                              </button>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">Linked Invoice (optional)</label>
                    <select
                      value={form.distribution_invoice_id}
                      onChange={(e) => setForm({ ...form, distribution_invoice_id: e.target.value })}
                      className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
                    >
                      <option value="">
                        {!form.customer_id
                          ? (dueInvoices.length ? 'Select customer first (or choose any due invoice)' : 'No due invoices available')
                          : (customerDueInvoices.length ? 'Select Invoice' : 'No due invoices for selected customer')}
                      </option>
                      {customerDueInvoices.map((invoice) => (
                        <option key={invoice.id} value={invoice.id}>
                          {invoice.invoice_number} - Due {getInvoiceDueAmount(invoice).toFixed(2)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">Payment Date</label>
                    <input
                      type="date"
                      value={form.payment_date}
                      onChange={(e) => setForm({ ...form, payment_date: e.target.value })}
                      className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
                      required
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-4 gap-3 sm:gap-4">
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">Amount</label>
                    <input
                      type="number"
                      step="0.01"
                      value={form.amount}
                      onChange={(e) => setForm({ ...form, amount: e.target.value })}
                      placeholder="0.00"
                      className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">Payment Method</label>
                    <select
                      value={form.payment_method}
                      onChange={(e) => setForm({ ...form, payment_method: e.target.value })}
                      className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
                    >
                      <option value="cash">Cash</option>
                      <option value="check">Check</option>
                      <option value="bank_transfer">Bank Transfer</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">
                      {form.payment_method === 'check' ? 'Cheque No' : 'Reference No'}
                    </label>
                    <input
                      value={form.reference_no}
                      onChange={(e) => setForm({ ...form, reference_no: e.target.value })}
                      placeholder={form.payment_method === 'check' ? 'Enter cheque number' : 'Reference / Cheque no'}
                      className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
                      required={form.payment_method === 'check'}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">
                      Bank Name {form.payment_method === 'check' ? '(required)' : ''}
                    </label>
                    <input
                      value={form.bank_name}
                      onChange={(e) => setForm({ ...form, bank_name: e.target.value })}
                      placeholder="Bank / Branch"
                      className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
                      required={form.payment_method === 'check'}
                    />
                  </div>
                </div>

                {form.payment_method === 'check' && (
                  <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                    Check payment selected: please provide cheque number and bank name.
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-4 items-end">
                  <div className="md:col-span-1">
                    <label className="block text-xs font-medium text-stone-700 mb-1">Status</label>
                    <select
                      value={form.status}
                      onChange={(e) => setForm({ ...form, status: e.target.value })}
                      className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
                    >
                      <option value="received">Received</option>
                      <option value="cleared">Cleared</option>
                      <option value="pending">Pending</option>
                      <option value="bounced">Bounced</option>
                    </select>
                  </div>
                  <div className="md:col-span-1">
                    <label className="block text-xs font-medium text-stone-700 mb-1">Notes</label>
                    <input
                      value={form.notes}
                      onChange={(e) => setForm({ ...form, notes: e.target.value })}
                      placeholder="Additional details"
                      className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
                    />
                  </div>
                  <div className="md:col-span-1 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowPaymentModal(false)}
                      className="w-full md:w-auto px-4 py-2 border border-stone-300 rounded-md text-sm font-medium text-stone-700 hover:bg-stone-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="w-full md:w-auto bg-stone-900 text-white rounded-md px-4 py-2 text-sm font-medium hover:bg-stone-700 disabled:opacity-50"
                    >
                      {saving ? 'Saving...' : 'Register Payment'}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {showHistoryModal && (
        <div className="fixed inset-0 z-[55] flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-lg max-w-5xl w-11/12 md:w-[960px] max-h-[90vh] overflow-hidden flex flex-col border border-stone-200">
            <div className="flex items-start justify-between px-4 py-3 border-b border-stone-100 bg-stone-50">
              <div>
                <h3 className="text-base font-semibold text-stone-900">Customer Payment History</h3>
                <p className="text-xs text-stone-500">
                  {selectedHistoryCustomer?.shop_name || `Customer #${historyCustomerId || '-'}`}
                  {selectedHistoryCustomer?.customer_code ? ` (${selectedHistoryCustomer.customer_code})` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowHistoryModal(false)}
                className="ml-3 inline-flex h-7 w-7 items-center justify-center rounded-full border border-stone-200 bg-white text-stone-500 hover:text-stone-700 hover:bg-stone-50"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 px-4 py-3 border-b border-stone-100 bg-stone-50">
              <div className="rounded-lg border border-stone-200 bg-white px-3 py-2">
                <p className="text-[11px] text-stone-500">Total Debit</p>
                <p className="text-base font-semibold text-stone-900">{ledgerTotals.debit.toFixed(2)}</p>
              </div>
              <div className="rounded-lg border border-stone-200 bg-white px-3 py-2">
                <p className="text-[11px] text-stone-500">Total Credit</p>
                <p className="text-base font-semibold text-green-700">{ledgerTotals.credit.toFixed(2)}</p>
              </div>
              <div className="rounded-lg border border-stone-200 bg-white px-3 py-2">
                <p className="text-[11px] text-stone-500">Closing Balance</p>
                <p className={`text-base font-semibold ${ledgerTotals.closingBalance > 0 ? 'text-red-700' : 'text-stone-900'}`}>
                  {Math.abs(ledgerTotals.closingBalance).toFixed(2)} {ledgerTotals.closingBalance > 0 ? 'Dr' : 'Cr'}
                </p>
              </div>
            </div>

            <div className="flex-1 overflow-auto">
              <table className="min-w-full divide-y divide-stone-200 text-sm">
                <thead className="bg-stone-50">
                  <tr>
                    <th className="px-4 py-2 text-left text-xs text-stone-500">Date</th>
                    <th className="px-4 py-2 text-left text-xs text-stone-500">Type</th>
                    <th className="px-4 py-2 text-left text-xs text-stone-500">Reference</th>
                    <th className="px-4 py-2 text-left text-xs text-stone-500">Details</th>
                    <th className="px-4 py-2 text-right text-xs text-stone-500">Debit</th>
                    <th className="px-4 py-2 text-right text-xs text-stone-500">Credit</th>
                    <th className="px-4 py-2 text-right text-xs text-stone-500">Balance</th>
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-stone-200">
                  {customerLedger.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-stone-500">No ledger entries for this customer.</td>
                    </tr>
                  ) : (
                    customerLedger.map((entry, index) => (
                      <tr key={`${entry.reference}-${index}`} className="hover:bg-stone-50">
                        <td className="px-4 py-2 text-stone-700">{entry.date ? new Date(entry.date).toLocaleDateString() : '-'}</td>
                        <td className="px-4 py-2 text-stone-700">{entry.type}</td>
                        <td className="px-4 py-2 text-stone-700">{entry.reference}</td>
                        <td className="px-4 py-2 text-stone-600">{entry.details}</td>
                        <td className="px-4 py-2 text-right text-stone-800">{entry.debit > 0 ? entry.debit.toFixed(2) : '-'}</td>
                        <td className="px-4 py-2 text-right text-green-700">{entry.credit > 0 ? entry.credit.toFixed(2) : '-'}</td>
                        <td className="px-4 py-2 text-right font-semibold text-stone-900">
                          {Math.abs(entry.balance).toFixed(2)} {entry.balance > 0 ? 'Dr' : 'Cr'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="px-4 py-3 border-t border-stone-100 bg-stone-50 flex justify-end">
              <button
                type="button"
                onClick={() => setShowHistoryModal(false)}
                className="px-4 py-2 border border-stone-300 rounded-md text-sm font-medium text-stone-700 hover:bg-stone-100"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {outstandingReceiptPreview && (
        <div className="outstanding-receipt-modal fixed inset-0 z-[70] flex items-center justify-center bg-stone-900/50 p-3 sm:p-6">
          <div className="outstanding-receipt-shell flex max-h-[96vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg bg-stone-100">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 bg-white px-4 py-3">
              <div>
                <h3 className="text-base font-bold text-stone-900">Outstanding Payment Bill Preview</h3>
                <p className="text-xs text-stone-500">Print as 80mm receipt, dot matrix slip, or A4 statement.</p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={receiptPrintLayout}
                  onChange={(event) => setReceiptPrintLayout(event.target.value as '80mm' | 'dotmatrix' | 'a4')}
                  className="rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900"
                >
                  <option value="80mm">80mm</option>
                  <option value="dotmatrix">Dot Matrix</option>
                  <option value="a4">A4</option>
                </select>
                <button
                  type="button"
                  onClick={() => setOutstandingReceiptPreview(null)}
                  className="rounded-lg border border-stone-300 px-3 py-2 text-sm text-stone-700"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={printOutstandingReceipt}
                  className="rounded-lg bg-stone-900 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-700"
                >
                  Print
                </button>
              </div>
            </div>

            <div className="outstanding-receipt-stage flex-1 overflow-auto p-5">
              <article
                className={`outstanding-receipt-sheet mx-auto bg-white text-stone-900 ${receiptPrintLayout}`}
                style={{ '--outstanding-receipt-width': receiptPrintLayout === '80mm' ? '80mm' : '210mm' } as CSSProperties}
              >
                <header className="outstanding-receipt-header text-center">
                  {receiptCompany.logo_url && <img src={receiptCompany.logo_url} alt="Company logo" className="mx-auto mb-2 max-h-16 max-w-[80%] object-contain" />}
                  <h1 className="text-base font-semibold">{receiptCompany.name || 'Company'}</h1>
                  {receiptCompany.address && <p>{receiptCompany.address}</p>}
                  {receiptCompany.phone && <p>Tel: {receiptCompany.phone}</p>}
                  {receiptCompany.email && <p>{receiptCompany.email}</p>}
                </header>

                <div className="outstanding-receipt-divider" />
                <section className="outstanding-receipt-meta">
                  <p><strong>Payment No:</strong> {outstandingReceiptPreview.paymentNumber}</p>
                  <p><strong>Date:</strong> {new Date(outstandingReceiptPreview.paymentDate).toLocaleDateString()}</p>
                  <p><strong>Customer:</strong> {outstandingReceiptPreview.customerName}</p>
                  <p><strong>Code:</strong> {outstandingReceiptPreview.customerCode || '-'}</p>
                  <p><strong>Method:</strong> {outstandingReceiptPreview.paymentMethod}</p>
                  {outstandingReceiptPreview.referenceNo && <p><strong>Reference:</strong> {outstandingReceiptPreview.referenceNo}</p>}
                  {outstandingReceiptPreview.bankName && <p><strong>Bank:</strong> {outstandingReceiptPreview.bankName}</p>}
                </section>

                <div className="outstanding-receipt-divider" />
                <section>
                  <h2>Outstanding Allocation</h2>
                  {receiptPrintLayout === '80mm' ? (
                    <div className="outstanding-receipt-list">
                      {outstandingReceiptPreview.allocations.map((line, index) => (
                        <div key={`${line.invoiceNumber}-${index}`} className="outstanding-receipt-list-item">
                          <div className="line-one">
                            <span>{line.invoiceNumber}</span>
                            <span>{line.invoiceDate ? new Date(line.invoiceDate).toLocaleDateString() : '-'}</span>
                          </div>
                          <div className="line-two">
                            <span>Due: {line.dueBefore.toFixed(2)}</span>
                            <span>Paid: {line.paidAmount.toFixed(2)}</span>
                            <span>Bal: {line.dueAfter.toFixed(2)}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <table className="outstanding-receipt-table">
                      <thead>
                        <tr>
                          <th>Invoice</th>
                          <th>Date</th>
                          <th className="num">Due Before</th>
                          <th className="num">Paid</th>
                          <th className="num">Due After</th>
                        </tr>
                      </thead>
                      <tbody>
                        {outstandingReceiptPreview.allocations.map((line, index) => (
                          <tr key={`${line.invoiceNumber}-${index}`}>
                            <td>{line.invoiceNumber}</td>
                            <td>{line.invoiceDate ? new Date(line.invoiceDate).toLocaleDateString() : '-'}</td>
                            <td className="num">{line.dueBefore.toFixed(2)}</td>
                            <td className="num">{line.paidAmount.toFixed(2)}</td>
                            <td className="num">{line.dueAfter.toFixed(2)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </section>

                <div className="outstanding-receipt-divider" />
                <section className="outstanding-receipt-summary">
                  <p className="total"><span>Total Paid</span><strong>{outstandingReceiptPreview.totalAmount.toFixed(2)}</strong></p>
                  {outstandingReceiptPreview.notes && <p><span>Notes</span><strong>{outstandingReceiptPreview.notes}</strong></p>}
                </section>

                <footer className="outstanding-receipt-footer">
                  Received by: ____________________ &nbsp;|&nbsp; Customer Sign: ____________________
                </footer>
              </article>
            </div>
          </div>
        </div>
      )}

      {showSuperAdminConfirmModal && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-stone-900/50 p-4"><div className="w-full max-w-lg rounded-lg bg-white"><div className="border-b border-stone-200 px-5 py-4"><h3 className="text-base font-semibold text-stone-900">{superAdminModalMode === 'unlock' ? 'Unlock Widget Controls' : superAdminModalMode === 'restore' ? 'Restore Hidden Widgets' : 'Fix Widget Visibility'}</h3></div><div className="space-y-4 px-5 py-4"><div className="grid gap-3 md:grid-cols-2"><input type="email" value={superAdminEmail} onChange={(e) => setSuperAdminEmail(e.target.value)} placeholder="Super Admin Email" className="rounded-lg border border-stone-300 p-2 text-sm text-stone-900" /><input type="password" value={superAdminPassword} onChange={(e) => setSuperAdminPassword(e.target.value)} placeholder="Super Admin Password" className="rounded-lg border border-stone-300 p-2 text-sm text-stone-900" /></div>{superAdminModalMode === 'restore' && restoreWidgetListVisible && <div className="max-h-48 space-y-2 overflow-y-auto rounded-lg border border-stone-200 p-3">{paymentWidgetItems.filter((item) => widgetVisibility[item.id] === false).map((item) => <div key={item.id} className="flex items-center justify-between gap-2 rounded-md border border-stone-200 px-3 py-2"><span className="text-sm text-stone-700">{item.name}</span><button type="button" onClick={() => restoreHiddenWidgetOneByOne(item.id)} disabled={restoreWidgetLoadingKey === item.id} className="rounded-lg bg-stone-900 px-3 py-1 text-xs font-semibold text-white disabled:opacity-60">{restoreWidgetLoadingKey === item.id ? 'Restoring...' : 'Restore'}</button></div>)}</div>}</div><div className="flex flex-wrap items-center justify-end gap-2 border-t border-stone-200 px-5 py-4"><button type="button" onClick={rollbackPendingWidgetChanges} className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50" disabled={superAdminConfirmLoading}>Cancel</button>{superAdminModalMode === 'restore' && <button type="button" onClick={showRestoreWidgetList} className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50" disabled={superAdminConfirmLoading}>Show Hidden Widgets</button>}<button type="button" onClick={superAdminModalMode === 'unlock' ? unlockWidgetControls : applyWidgetVisibilityChanges} className="rounded-lg bg-stone-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" disabled={superAdminConfirmLoading}>{superAdminConfirmLoading ? 'Processing...' : superAdminModalMode === 'unlock' ? 'Unlock Widgets' : superAdminModalMode === 'restore' ? 'Confirm Restore' : 'Confirm and Fix'}</button></div></div></div>}

      <style jsx global>{`
        .outstanding-receipt-sheet {
          width: var(--outstanding-receipt-width);
          min-height: 140mm;
          padding: 6mm;
          font-family: var(--font-dm-sans), "DM Sans", sans-serif;
          font-size: 12px;
          line-height: 1.4;
        }
        .outstanding-receipt-sheet.dotmatrix {
          font-family: var(--font-dm-sans), "DM Sans", sans-serif;
          font-size: 11px;
          letter-spacing: 0.2px;
        }
        .outstanding-receipt-sheet.a4 {
          width: 210mm;
          max-width: 210mm;
          min-height: 297mm;
          padding: 12mm;
          font-size: 13px;
        }
        .outstanding-receipt-header p,
        .outstanding-receipt-meta p {
          margin: 2px 0;
        }
        .outstanding-receipt-divider {
          border-top: 1px dashed #475569;
          margin: 8px 0;
        }
        .outstanding-receipt-sheet h2 {
          margin: 6px 0 5px;
          border-left: 3px solid #059669;
          padding-left: 6px;
          font-size: 12px;
          font-weight: 800;
          text-transform: uppercase;
        }
        .outstanding-receipt-table {
          width: 100%;
          border-collapse: collapse;
        }
        .outstanding-receipt-table th,
        .outstanding-receipt-table td {
          border-bottom: 1px dotted #94a3b8;
          padding: 4px 2px;
          text-align: left;
        }
        .outstanding-receipt-table .num {
          text-align: right;
        }
        .outstanding-receipt-list-item {
          border-bottom: 1px dotted #94a3b8;
          padding: 4px 0;
        }
        .outstanding-receipt-list-item .line-one,
        .outstanding-receipt-list-item .line-two {
          display: flex;
          justify-content: space-between;
          gap: 8px;
        }
        .outstanding-receipt-list-item .line-one {
          font-weight: 700;
        }
        .outstanding-receipt-list-item .line-two {
          margin-top: 2px;
          font-size: 11px;
        }
        .outstanding-receipt-summary p {
          display: flex;
          justify-content: space-between;
          gap: 12px;
          margin: 4px 0;
        }
        .outstanding-receipt-summary .total {
          border-top: 1px solid #0f766e;
          padding-top: 6px;
          font-size: 14px;
        }
        .outstanding-receipt-footer {
          margin-top: 16px;
          border-top: 1px dashed #475569;
          padding-top: 8px;
          text-align: center;
          font-weight: 700;
        }
        @media print {
          body * {
            visibility: hidden !important;
          }
          .outstanding-receipt-modal,
          .outstanding-receipt-modal * {
            visibility: visible !important;
          }
          .outstanding-receipt-modal {
            display: block !important;
            position: static !important;
            width: var(--outstanding-receipt-width) !important;
            min-height: 0 !important;
            padding: 0 !important;
            background: #fff !important;
          }
          .outstanding-receipt-shell,
          .outstanding-receipt-stage {
            display: contents !important;
          }
          .outstanding-receipt-sheet {
            position: absolute;
            left: 0;
            top: 0;
            width: var(--outstanding-receipt-width);
            margin: 0;
            box-shadow: none;
            border: none;
            min-height: 0;
          }
          html[data-outstanding-print-layout="a4"] .outstanding-receipt-modal,
          html[data-outstanding-print-layout="a4"] .outstanding-receipt-sheet,
          html[data-outstanding-print-layout="dotmatrix"] .outstanding-receipt-modal,
          html[data-outstanding-print-layout="dotmatrix"] .outstanding-receipt-sheet {
            width: 210mm !important;
          }
          html[data-outstanding-print-layout="a4"] .outstanding-receipt-sheet {
            min-height: 297mm;
            padding: 12mm;
          }
          html[data-outstanding-print-layout="dotmatrix"] .outstanding-receipt-sheet {
            min-height: 0;
            padding: 8mm;
          }
        }
      `}</style>
    </div>
  );
}

export default function DistributionPaymentsPage() {
  return (
    <Suspense fallback={<div className="p-4 text-sm text-stone-600">Loading payments...</div>}>
      <DistributionPaymentsPageContent />
    </Suspense>
  );
}
