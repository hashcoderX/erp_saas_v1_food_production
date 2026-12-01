'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { isAxiosError } from '@/lib/http';
import { createApiClient } from '../../../lib/apiClient';
import { DISTRIBUTION_OFFLINE_KEYS, readOfflineQueue } from '@/lib/distributionOffline';
import { syncDistributionOfflineQueues } from '@/lib/distributionSync';

interface RouteCustomer {
  id: number;
  shop_name: string;
  customer_code: string;
  outstanding?: number;
  route_id?: number | null;
  created_at?: string;
}

interface AssignedLoadRoute {
  route_id?: number | null;
  sequence_no?: number | null;
  route?: {
    id?: number;
    name?: string;
    origin?: string;
    destination?: string;
  } | null;
}

interface SalesRefLoadAvailability {
  id: number;
  load_number?: string;
  status?: string;
  load_date?: string;
  delivery_date?: string | null;
  routeNames: string[];
  vehicleLabel?: string;
  salesRefLabel?: string;
  driverLabel?: string;
}

interface LoadAvailabilitySummary {
  load: {
    id: number;
    load_number: string;
    status: string;
    load_date: string;
    delivery_date: string | null;
  };
  period: {
    from: string;
    to: string;
  };
  invoices: {
    count: number;
    total_amount: number;
    total_outstanding?: number;
    total_cost: number;
    total_profit: number;
  };
  payments: {
    total_collected: number;
    by_method: Record<string, { total: number; count: number }>;
    cheques: Array<{
      id: number;
      payment_number: string;
      payment_date: string;
      amount: number;
      payment_method: string;
      reference_no: string | null;
      bank_name: string | null;
      status: string;
    }>;
  };
  returns?: Array<{
    id: number;
    return_number?: string;
    return_date: string;
    total_quantity: number;
    total_amount: number;
    settlement_type?: string | null;
    status?: string;
    reason?: string | null;
    customer?: {
      shop_name?: string;
      customer_code?: string;
    } | null;
    invoice?: {
      invoice_number?: string;
    } | null;
    returned_item?: {
      name?: string;
      code?: string;
      unit?: string;
    } | null;
    returnedItem?: {
      name?: string;
      code?: string;
      unit?: string;
    } | null;
  }>;
  items: Array<{
    item_code: string;
    item_name: string;
    unit: string | null;
    sold_qty: number;
    sold_value: number;
    return_qty: number;
    exchange_return_qty?: number;
    damaged_return_qty?: number;
    return_value: number;
    net_qty: number;
    net_value: number;
    cost_value: number;
    profit: number;
  }>;
}

interface LoadAvailabilityItem {
  id: number;
  load_id: number;
  product_code: string;
  name: string;
  qty: number; // current available qty in vehicle
  loaded_qty?: number;
  out_price?: number;
  sell_price?: number;
}

interface DistributionDashboardCache {
  savedAt: number;
  stats: { customers: number; invoices: number; returns: number; payments: number };
  route: { id: number | null; ids: number[]; name: string; names: string[] };
  customers: RouteCustomer[];
}

type SuperAdminModalMode = 'apply' | 'restore' | 'unlock';
type WidgetVisibilityChange = { widget_key: string; is_visible: boolean };

const getDistributionCacheKey = (token: string) => `distribution_dashboard_cache_${token.slice(-16)}`;

export default function DistributionPage() {
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [routeResolving, setRouteResolving] = useState(true);
  const [assignedRouteId, setAssignedRouteId] = useState<number | null>(null);
  const [assignedRouteIds, setAssignedRouteIds] = useState<number[]>([]);
  const [assignedRouteName, setAssignedRouteName] = useState('');
  const [assignedRouteNames, setAssignedRouteNames] = useState<string[]>([]);
  const [isSuperAdminView, setIsSuperAdminView] = useState(false);
  const [isSalesRefUser, setIsSalesRefUser] = useState(false);
  const [customerCount, setCustomerCount] = useState(0);
  const [invoiceCount, setInvoiceCount] = useState(0);
  const [returnCount, setReturnCount] = useState(0);
  const [paymentCount, setPaymentCount] = useState(0);
  const [routeCustomers, setRouteCustomers] = useState<RouteCustomer[]>([]);
  const [routeCustomersLoading, setRouteCustomersLoading] = useState(false);
  const [customerPerfLoading, setCustomerPerfLoading] = useState(false);
  const [customerRegistrationPerf, setCustomerRegistrationPerf] = useState({
    currentMonth: 0,
    previousMonth: 0,
    currentLabel: '',
    previousLabel: '',
  });
  const [loadAvailability, setLoadAvailability] = useState<SalesRefLoadAvailability[]>([]);
  const [loadAvailabilityCount, setLoadAvailabilityCount] = useState(0);
  const [isLoadDetailModalOpen, setIsLoadDetailModalOpen] = useState(false);
  const [selectedLoad, setSelectedLoad] = useState<SalesRefLoadAvailability | null>(null);
  const [selectedLoadSummary, setSelectedLoadSummary] = useState<LoadAvailabilitySummary | null>(null);
  const [selectedLoadItems, setSelectedLoadItems] = useState<LoadAvailabilityItem[]>([]);
  const [loadDetailLoading, setLoadDetailLoading] = useState(false);
  const [loadDetailError, setLoadDetailError] = useState('');
  const [isOnline, setIsOnline] = useState(true);
  const [pendingOfflineCounts, setPendingOfflineCounts] = useState({
    invoices: 0,
    payments: 0,
    returns: 0,
  });
  const [widgetVisibility, setWidgetVisibility] = useState<Record<string, boolean>>({});
  const [widgetControlsLocked, setWidgetControlsLocked] = useState(true);
  const [showSuperAdminConfirmModal, setShowSuperAdminConfirmModal] = useState(false);
  const [superAdminModalMode, setSuperAdminModalMode] = useState<SuperAdminModalMode>('apply');
  const [pendingWidgetChanges, setPendingWidgetChanges] = useState<WidgetVisibilityChange[]>([]);
  const [widgetVisibilitySnapshot, setWidgetVisibilitySnapshot] = useState<Record<string, boolean> | null>(null);
  const [superAdminEmail, setSuperAdminEmail] = useState('');
  const [superAdminPassword, setSuperAdminPassword] = useState('');
  const [superAdminConfirmLoading, setSuperAdminConfirmLoading] = useState(false);
  const [restoreWidgetListVisible, setRestoreWidgetListVisible] = useState(false);
  const [restoreWidgetLoadingKey, setRestoreWidgetLoadingKey] = useState<string | null>(null);
  const cacheHydratedRef = useRef(false);
  const offlineSyncInFlightRef = useRef(false);
  const router = useRouter();

  const api = useMemo(() => createApiClient(token), [token]);

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) {
      router.push('/');
    } else {
      setToken(storedToken);
      try {
        const cached = JSON.parse(localStorage.getItem(getDistributionCacheKey(storedToken)) || 'null') as DistributionDashboardCache | null;
        if (cached?.stats && cached.route) {
          setCustomerCount(cached.stats.customers);
          setInvoiceCount(cached.stats.invoices);
          setReturnCount(cached.stats.returns);
          setPaymentCount(cached.stats.payments);
          setAssignedRouteId(cached.route.id);
          setAssignedRouteIds(cached.route.ids || []);
          setAssignedRouteName(cached.route.name || '');
          setAssignedRouteNames(cached.route.names || []);
          setRouteCustomers(cached.customers || []);
          setLoading(false);
          setRouteResolving(false);
          cacheHydratedRef.current = true;
        }
      } catch {
        localStorage.removeItem(getDistributionCacheKey(storedToken));
      }
    }
  }, [router]);

  useEffect(() => {
    if (token) {
      void Promise.all([fetchStats(), resolveAssignedRoute(), fetchWidgetVisibility()]);
    }
  }, [token]);

  useEffect(() => {
    if (token && assignedRouteIds.length > 0) {
      fetchRouteCustomers();
    } else {
      setRouteCustomers([]);
    }
  }, [token, assignedRouteIds]);

  useEffect(() => {
    if (!token) return;
    void fetchCustomerRegistrationPerformance();
  }, [token, assignedRouteIds]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const refreshOfflineSnapshot = () => {
      setIsOnline(window.navigator.onLine);
      setPendingOfflineCounts({
        invoices: readOfflineQueue(DISTRIBUTION_OFFLINE_KEYS.invoices).length,
        payments: readOfflineQueue(DISTRIBUTION_OFFLINE_KEYS.payments).length,
        returns: readOfflineQueue(DISTRIBUTION_OFFLINE_KEYS.returns).length,
      });
    };

    refreshOfflineSnapshot();

    window.addEventListener('online', refreshOfflineSnapshot);
    window.addEventListener('offline', refreshOfflineSnapshot);
    window.addEventListener('focus', refreshOfflineSnapshot);

    return () => {
      window.removeEventListener('online', refreshOfflineSnapshot);
      window.removeEventListener('offline', refreshOfflineSnapshot);
      window.removeEventListener('focus', refreshOfflineSnapshot);
    };
  }, []);

  useEffect(() => {
    if (!token || typeof window === 'undefined') return;

    const syncWhenOnline = async () => {
      if (!window.navigator.onLine || offlineSyncInFlightRef.current) return;
      offlineSyncInFlightRef.current = true;
      try {
        const result = await syncDistributionOfflineQueues(token);
        setPendingOfflineCounts({
          invoices: result.pendingInvoices,
          payments: result.pendingPayments,
          returns: result.pendingReturns,
        });
      } catch (error) {
        console.error('Failed to sync distribution offline queues:', error);
      } finally {
        offlineSyncInFlightRef.current = false;
      }
    };

    void syncWhenOnline();
    window.addEventListener('online', syncWhenOnline);
    window.addEventListener('focus', syncWhenOnline);
    return () => {
      window.removeEventListener('online', syncWhenOnline);
      window.removeEventListener('focus', syncWhenOnline);
    };
  }, [token]);

  const handleUnauthorized = (error: unknown) => {
    if (isAxiosError(error) && error.response?.status === 401) {
      localStorage.removeItem('token');
      setToken('');
      router.push('/');
      return true;
    }

    return false;
  };

  const distributionWidgetItems = [
    { id: 'distribution-nav-back-button', name: 'Distribution Back Button' },
    { id: 'distribution-offline-status-card', name: 'Distribution Offline Status Card' },
    { id: 'distribution-hero-card', name: 'Distribution Hero Card' },
    { id: 'distribution-modules-grid', name: 'Distribution Modules Grid' },
    { id: 'distribution-load-availability-section', name: 'Distribution Load Availability Section' },
    { id: 'distribution-customer-performance-section', name: 'Distribution Customer Performance Section' },
    { id: 'distribution-customer-performance-cards', name: 'Distribution Customer Performance Cards' },
    { id: 'distribution-load-details-modal-pane', name: 'Distribution Load Details Modal Pane' },
    { id: 'distribution-load-details-modal-heading', name: 'Distribution Load Details Modal Heading' },
    { id: 'distribution-load-details-modal-action-buttons', name: 'Distribution Load Details Action Buttons' },
    { id: 'distribution-load-details-cards', name: 'Distribution Load Details Cards' },
    { id: 'distribution-route-customers-section', name: 'Distribution Route Customers Section' },
    { id: 'distribution-route-customers-action-link', name: 'Distribution Route Customers Action Link' },
    { id: 'distribution-route-customers-cards', name: 'Distribution Route Customers Cards' },
    { id: 'distribution-module-load-availability-card', name: 'Distribution Load Availability Module Card' },
    { id: 'distribution-module-customers-card', name: 'Distribution Customers Module Card' },
    { id: 'distribution-module-invoices-card', name: 'Distribution Invoices Module Card' },
    { id: 'distribution-module-returns-card', name: 'Distribution Returns Module Card' },
    { id: 'distribution-module-payments-card', name: 'Distribution Payments Module Card' },
    { id: 'distribution-module-outstanding-payment-card', name: 'Distribution Outstanding Payment Module Card' },
    { id: 'distribution-module-delivery-expenses-card', name: 'Distribution Delivery Expenses Module Card' },
    { id: 'distribution-module-live-locations-card', name: 'Distribution Live Locations Module Card' },
    { id: 'distribution-module-reports-card', name: 'Distribution Reports Module Card' },
    { id: 'distribution-load-details-card-vehicle', name: 'Load Details Vehicle Card' },
    { id: 'distribution-load-details-card-sales-ref', name: 'Load Details Sales Ref Card' },
    { id: 'distribution-load-details-card-driver', name: 'Load Details Driver Card' },
    { id: 'distribution-load-details-card-routes', name: 'Load Details Routes Card' },
    { id: 'distribution-load-details-card-loaded-qty', name: 'Load Details Loaded Qty Card' },
    { id: 'distribution-load-details-card-sold-qty', name: 'Load Details Sold Qty Card' },
    { id: 'distribution-load-details-card-return-qty', name: 'Load Details Return Qty Card' },
    { id: 'distribution-load-details-card-available-qty', name: 'Load Details Available Qty Card' },
    { id: 'distribution-load-details-card-invoices', name: 'Load Details Invoices Card' },
    { id: 'distribution-load-details-card-total-sales', name: 'Load Details Total Sales Card' },
    { id: 'distribution-load-details-card-collected', name: 'Load Details Collected Card' },
    { id: 'distribution-load-details-card-outstanding', name: 'Load Details Outstanding Card' },
    { id: 'distribution-load-details-card-selling-performance', name: 'Load Details Selling Performance Card' },
    { id: 'distribution-load-details-card-cash-collection', name: 'Load Details Cash Collection Card' },
    { id: 'distribution-load-details-card-bank-transfer', name: 'Load Details Bank Transfer Card' },
    { id: 'distribution-load-details-card-cheque-collection', name: 'Load Details Cheque Collection Card' },
    { id: 'distribution-load-details-card-cheque-details', name: 'Load Details Cheque Details Card' },
    { id: 'distribution-load-details-card-no-cheque', name: 'Load Details No Cheque Card' },
    { id: 'distribution-load-details-card-return-details', name: 'Load Details Return Details Card' },
    { id: 'distribution-load-details-card-no-returns', name: 'Load Details No Returns Card' },
    { id: 'distribution-load-details-card-item-table', name: 'Load Details Item Table Card' },
    { id: 'distribution-load-details-card-period', name: 'Load Details Period Card' },
  ];
  const isWidgetVisible = (widgetKey: string) => widgetVisibility[widgetKey] !== false;
  const hiddenWidgetCount = distributionWidgetItems.filter((item) => widgetVisibility[item.id] === false).length;

  const fetchWidgetVisibility = async () => {
    try {
      const response = await api.get('/dashboard/widgets/me');
      setWidgetVisibility(response.data?.data?.widgets || {});
      setWidgetControlsLocked(Boolean(response.data?.data?.widget_controls_locked));
    } catch (error) {
      if (handleUnauthorized(error)) return;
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
    if (!['apply', 'restore'].includes(superAdminModalMode) || !pendingWidgetChanges.length) return;
    if (!superAdminEmail.trim() || !superAdminPassword) return;
    try {
      setSuperAdminConfirmLoading(true);
      for (const change of pendingWidgetChanges) {
        await api.put('/dashboard/widgets/me', {
          widget_key: change.widget_key,
          is_visible: change.is_visible,
          super_admin_email: superAdminEmail.trim(),
          super_admin_password: superAdminPassword,
          lock_widget_controls: true,
        });
      }
      setWidgetVisibility((prev) => {
        const next = { ...prev };
        pendingWidgetChanges.forEach((change) => {
          next[change.widget_key] = change.is_visible;
        });
        return next;
      });
      setWidgetControlsLocked(true);
      setShowSuperAdminConfirmModal(false);
      setPendingWidgetChanges([]);
      setWidgetVisibilitySnapshot(null);
      setRestoreWidgetListVisible(false);
      setRestoreWidgetLoadingKey(null);
      setSuperAdminEmail('');
      setSuperAdminPassword('');
    } catch (error) {
      if (handleUnauthorized(error)) return;
      console.error('Failed to apply widget visibility changes:', error);
    } finally {
      setSuperAdminConfirmLoading(false);
    }
  };

  const restoreHiddenWidgetsAfterFix = () => {
    const hiddenKeys = distributionWidgetItems.map((item) => item.id).filter((key) => widgetVisibility[key] === false);
    if (!hiddenKeys.length) return;
    openSuperAdminConfirmation(hiddenKeys.map((key) => ({ widget_key: key, is_visible: true })), 'restore');
  };

  const showRestoreWidgetList = () => {
    if (!superAdminEmail.trim() || !superAdminPassword) return;
    setRestoreWidgetListVisible(true);
  };

  const restoreHiddenWidgetOneByOne = async (widgetKey: string) => {
    if (!superAdminEmail.trim() || !superAdminPassword) return;
    try {
      setRestoreWidgetLoadingKey(widgetKey);
      await api.put('/dashboard/widgets/me', {
        widget_key: widgetKey,
        is_visible: true,
        super_admin_email: superAdminEmail.trim(),
        super_admin_password: superAdminPassword,
        lock_widget_controls: true,
      });
      setWidgetVisibility((prev) => ({ ...prev, [widgetKey]: true }));
      setPendingWidgetChanges((prev) => prev.filter((entry) => entry.widget_key !== widgetKey));
    } catch (error) {
      if (handleUnauthorized(error)) return;
      console.error('Failed to restore widget visibility:', error);
    } finally {
      setRestoreWidgetLoadingKey(null);
    }
  };

  const openUnlockWidgetsAfterFix = () => openSuperAdminConfirmation([], 'unlock');

  const unlockWidgetControls = async () => {
    if (!superAdminEmail.trim() || !superAdminPassword) return;
    const fallbackWidgetKey = distributionWidgetItems[0]?.id || 'distribution-nav-back-button';
    try {
      setSuperAdminConfirmLoading(true);
      await api.put('/dashboard/widgets/me', {
        widget_key: fallbackWidgetKey,
        is_visible: isWidgetVisible(fallbackWidgetKey),
        super_admin_email: superAdminEmail.trim(),
        super_admin_password: superAdminPassword,
        lock_widget_controls: false,
      });
      setWidgetControlsLocked(false);
      setShowSuperAdminConfirmModal(false);
      setPendingWidgetChanges([]);
      setWidgetVisibilitySnapshot(null);
    } catch (error) {
      if (handleUnauthorized(error)) return;
      console.error('Failed to unlock widget controls:', error);
    } finally {
      setSuperAdminConfirmLoading(false);
    }
  };

  const resolveAssignedRoute = async () => {
    const mapLoadsToAvailability = (rawLoads: any[]): SalesRefLoadAvailability[] => {
      return rawLoads.map((load: any) => {
        const entryRoutes: AssignedLoadRoute[] = Array.isArray(load.load_routes)
          ? [...load.load_routes].sort((a, b) => Number(a.sequence_no || 0) - Number(b.sequence_no || 0))
          : [{ route_id: load.route_id, route: load.route }];

        const routeNames = entryRoutes
          .map((entry) => entry.route?.name || [entry.route?.origin, entry.route?.destination].filter(Boolean).join(' to ') || '')
          .filter(Boolean);

        return {
          id: Number(load.id),
          load_number: load.load_number,
          status: load.status,
          load_date: load.load_date,
          delivery_date: load.delivery_date,
          routeNames,
          vehicleLabel: load.vehicle?.registration_number || load.vehicle?.type || '-',
          salesRefLabel: [load.sales_ref?.employee_code, load.sales_ref?.first_name, load.sales_ref?.last_name]
            .filter(Boolean)
            .join(' ') || load.sales_ref?.name || '-',
          driverLabel: [load.driver?.employee_code, load.driver?.first_name, load.driver?.last_name]
            .filter(Boolean)
            .join(' ') || load.driver?.name || '-',
        };
      });
    };

    try {
      setRouteResolving(true);

      const [userRes, loadsRes] = await Promise.all([
        api.get('/user'),
        api.get('/vehicle-loading/loads'),
      ]);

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
      const roleBlob = roleNames.join(' ');
      const adminUser =
        !employeeId ||
        roleBlob.includes('super admin') ||
        roleBlob.includes('superadmin') ||
        roleBlob.includes('administrator') ||
        roleBlob.includes('admin');

      if (!employeeId && !adminUser) {
        setIsSuperAdminView(false);
        setIsSalesRefUser(false);
        setAssignedRouteId(null);
        setAssignedRouteIds([]);
        setAssignedRouteName('');
        setAssignedRouteNames([]);
        localStorage.removeItem('distribution_assigned_route_id');
        localStorage.removeItem('distribution_assigned_route_name');
        return;
      }

      const loads = Array.isArray(loadsRes.data) ? loadsRes.data : (loadsRes.data?.data || []);
      if (adminUser) {
        setIsSuperAdminView(true);
        setIsSalesRefUser(false);
        const activeLoads = loads
          .filter((load: any) => ['pending', 'in_transit'].includes(String(load.status || '').toLowerCase()))
          .sort((a: any, b: any) => new Date(b.load_date || b.created_at || 0).getTime() - new Date(a.load_date || a.created_at || 0).getTime());

        const availabilityRows = mapLoadsToAvailability(activeLoads);
        setLoadAvailability(availabilityRows);
        setLoadAvailabilityCount(availabilityRows.length);
        setAssignedRouteId(null);
        setAssignedRouteIds([]);
        setAssignedRouteName('');
        setAssignedRouteNames([]);
        persistDashboardCache({
          route: {
            id: null,
            ids: [],
            name: '',
            names: [],
          },
        });
        localStorage.removeItem('distribution_assigned_route_id');
        localStorage.removeItem('distribution_assigned_route_name');
        return;
      }

      setIsSuperAdminView(false);
      setIsSalesRefUser(true);
      const inTransitAssignedLoads = loads
        .filter((load: any) => Number(load.sales_ref_id) === employeeId && String(load.status) === 'in_transit')
        .sort((a: any, b: any) => new Date(b.load_date || b.created_at || 0).getTime() - new Date(a.load_date || a.created_at || 0).getTime());

      const availabilityRows: SalesRefLoadAvailability[] = mapLoadsToAvailability(inTransitAssignedLoads);

      setLoadAvailability(availabilityRows);
      setLoadAvailabilityCount(availabilityRows.length);

      const assignedLoad = inTransitAssignedLoads[0];
      if (!assignedLoad?.route_id) {
        setAssignedRouteId(null);
        setAssignedRouteIds([]);
        setAssignedRouteName('');
        setAssignedRouteNames([]);
        localStorage.removeItem('distribution_assigned_route_id');
        localStorage.removeItem('distribution_assigned_route_name');
        return;
      }

      const routeId = Number(assignedLoad.route_id);
      const loadRoutes: AssignedLoadRoute[] = Array.isArray(assignedLoad.load_routes)
        ? [...assignedLoad.load_routes].sort((a, b) => Number(a.sequence_no || 0) - Number(b.sequence_no || 0))
        : [];
      const routeEntries = loadRoutes.length > 0
        ? loadRoutes
        : [{ route_id: routeId, route: assignedLoad.route }];
      const routeNames = routeEntries
        .map((entry) => {
          const route = entry.route;
          return route?.name || [route?.origin, route?.destination].filter(Boolean).join(' to ') || '';
        })
        .filter(Boolean);
      const routeIds = routeEntries
        .map((entry) => Number(entry.route_id || entry.route?.id || 0))
        .filter((id) => id > 0);
      const routeName = routeNames[0] || assignedLoad.route?.name || '';

      setAssignedRouteId(routeId);
      setAssignedRouteIds(Array.from(new Set(routeIds)));
      setAssignedRouteName(routeName);
      setAssignedRouteNames(routeNames);
      persistDashboardCache({
        route: {
          id: routeId,
          ids: Array.from(new Set(routeIds)),
          name: routeName,
          names: routeNames,
        },
      });
      localStorage.setItem('distribution_assigned_route_id', String(routeId));
      localStorage.setItem('distribution_assigned_route_name', routeName);
    } catch (error) {
      if (handleUnauthorized(error)) return;
      console.error('Error resolving assigned route:', error);
      setIsSuperAdminView(false);
      setLoadAvailability([]);
      setLoadAvailabilityCount(0);
      const cachedRouteId = localStorage.getItem('distribution_assigned_route_id');
      const cachedRouteName = localStorage.getItem('distribution_assigned_route_name') || '';
      if (cachedRouteId) {
        setAssignedRouteId(Number(cachedRouteId));
        setAssignedRouteIds([Number(cachedRouteId)]);
        setAssignedRouteName(cachedRouteName);
        setAssignedRouteNames(cachedRouteName ? [cachedRouteName] : []);
      }
    } finally {
      setRouteResolving(false);
    }
  };

  const fetchStats = async () => {
    const readTotal = (payload: unknown) => {
      const data = payload as { data?: { total?: number | string } } | null;
      return Number(data?.data?.total) || 0;
    };

    const isTimeoutError = (error: unknown) => {
      if (!isAxiosError(error)) return false;
      const code = String(error.code || '').toUpperCase();
      const message = String(error.message || '').toLowerCase();
      return code === 'ECONNABORTED' || message.includes('timeout');
    };

    try {
      const [customersRes, invoicesRes, returnsRes, paymentsRes] = await Promise.allSettled([
        api.get('/distribution/customers', { params: { per_page: 1 }, timeout: 30000 }),
        api.get('/distribution/invoices', { params: { per_page: 1 }, timeout: 30000 }),
        api.get('/distribution/returns', { params: { per_page: 1 }, timeout: 30000 }),
        api.get('/distribution/payments', { params: { per_page: 1 }, timeout: 30000 }),
      ]);

      const customersTotal = customersRes.status === 'fulfilled' ? readTotal(customersRes.value.data) : customerCount;
      const invoicesTotal = invoicesRes.status === 'fulfilled' ? readTotal(invoicesRes.value.data) : invoiceCount;
      const returnsTotal = returnsRes.status === 'fulfilled' ? readTotal(returnsRes.value.data) : returnCount;
      const paymentsTotal = paymentsRes.status === 'fulfilled' ? readTotal(paymentsRes.value.data) : paymentCount;

      setCustomerCount(customersTotal);
      setInvoiceCount(invoicesTotal);
      setReturnCount(returnsTotal);
      setPaymentCount(paymentsTotal);
      persistDashboardCache({
        stats: {
          customers: customersTotal,
          invoices: invoicesTotal,
          returns: returnsTotal,
          payments: paymentsTotal,
        },
      });

      const failures = [customersRes, invoicesRes, returnsRes, paymentsRes].filter(
        (result) => result.status === 'rejected',
      ) as PromiseRejectedResult[];
      if (failures.length > 0) {
        const hasTimeout = failures.some((result) => isTimeoutError(result.reason));
        console.error(
          hasTimeout
            ? 'Distribution stats: partial timeout; keeping cached/last known values for failed endpoints.'
            : 'Distribution stats: partial failures; keeping cached/last known values for failed endpoints.',
          failures.map((result) => result.reason),
        );
      }
    } catch (error) {
      if (handleUnauthorized(error)) return;
      console.error('Error fetching distribution stats:', error);
    } finally {
      setLoading(false);
    }
  };

  const persistDashboardCache = (updates: Partial<DistributionDashboardCache>) => {
    if (!token || typeof window === 'undefined') return;
    try {
      const key = getDistributionCacheKey(token);
      const previous = JSON.parse(localStorage.getItem(key) || '{}') as Partial<DistributionDashboardCache>;
      localStorage.setItem(key, JSON.stringify({
        ...previous,
        ...updates,
        savedAt: Date.now(),
      }));
    } catch {
      // Cache is an optimization; network data remains authoritative.
    }
  };

  const fetchRouteCustomers = async () => {
    try {
      setRouteCustomersLoading(true);
      const res = await api.get('/distribution/customers', {
        params: { per_page: 100 },
      });

      const allCustomers: RouteCustomer[] = res.data?.data?.data || [];
      const filtered = allCustomers.filter((customer) =>
        assignedRouteIds.map(String).includes(String(customer.route_id ?? ''))
      );

      setRouteCustomers(filtered);
      persistDashboardCache({ customers: filtered });
    } catch (error) {
      if (handleUnauthorized(error)) return;
      console.error('Error fetching route customers on distribution dashboard:', error);
      setRouteCustomers([]);
    } finally {
      setRouteCustomersLoading(false);
    }
  };

  const fetchCustomerRegistrationPerformance = async () => {
    try {
      setCustomerPerfLoading(true);
      const rows: RouteCustomer[] = [];
      let page = 1;
      let hasNextPage = true;

      while (hasNextPage && page <= 20) {
        const res = await api.get('/distribution/customers', {
          params: { per_page: 200, page },
        });

        const payload = res.data?.data;
        const pageRows: RouteCustomer[] = Array.isArray(payload?.data)
          ? payload.data
          : Array.isArray(payload)
            ? payload
            : [];

        rows.push(...pageRows);
        hasNextPage = Boolean(payload?.next_page_url) && pageRows.length > 0;
        page += 1;
      }

      const routeIdSet = new Set(assignedRouteIds.map((id) => String(id)));
      const scopedRows = routeIdSet.size > 0
        ? rows.filter((customer) => routeIdSet.has(String(customer.route_id ?? '')))
        : rows;

      const now = new Date();
      const currentStart = new Date(now.getFullYear(), now.getMonth(), 1);
      const nextStart = new Date(now.getFullYear(), now.getMonth() + 1, 1);
      const previousStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);

      const isInsideRange = (dateValue: string | undefined, from: Date, to: Date) => {
        if (!dateValue) return false;
        const parsed = new Date(dateValue);
        if (Number.isNaN(parsed.getTime())) return false;
        return parsed >= from && parsed < to;
      };

      const currentMonth = scopedRows.filter((row) => isInsideRange(row.created_at, currentStart, nextStart)).length;
      const previousMonth = scopedRows.filter((row) => isInsideRange(row.created_at, previousStart, currentStart)).length;

      setCustomerRegistrationPerf({
        currentMonth,
        previousMonth,
        currentLabel: currentStart.toLocaleDateString(undefined, { month: 'short', year: 'numeric' }),
        previousLabel: previousStart.toLocaleDateString(undefined, { month: 'short', year: 'numeric' }),
      });
    } catch (error) {
      if (handleUnauthorized(error)) return;
      console.error('Error loading customer registration performance:', error);
      const now = new Date();
      const currentStart = new Date(now.getFullYear(), now.getMonth(), 1);
      const previousStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      setCustomerRegistrationPerf({
        currentMonth: 0,
        previousMonth: 0,
        currentLabel: currentStart.toLocaleDateString(undefined, { month: 'short', year: 'numeric' }),
        previousLabel: previousStart.toLocaleDateString(undefined, { month: 'short', year: 'numeric' }),
      });
    } finally {
      setCustomerPerfLoading(false);
    }
  };

  const openLoadDetailsModal = async (load: SalesRefLoadAvailability) => {
    setSelectedLoad(load);
    setIsLoadDetailModalOpen(true);
    setLoadDetailLoading(true);
    setLoadDetailError('');
    setSelectedLoadSummary(null);
    setSelectedLoadItems([]);

    try {
      const [summaryRes, itemsRes] = await Promise.all([
        api.get(`/vehicle-loading/loads/${load.id}/delivery-summary`),
        api.get('/vehicle-loading/load-items', { params: { load_id: load.id } }),
      ]);

      const summaryPayload = summaryRes.data?.data as LoadAvailabilitySummary | undefined;
      const rawItems = Array.isArray(itemsRes.data) ? itemsRes.data : (itemsRes.data?.data || []);
      const mappedItems: LoadAvailabilityItem[] = rawItems.map((item: any) => ({
        id: Number(item.id),
        load_id: Number(item.load_id),
        product_code: String(item.product_code || ''),
        name: String(item.name || ''),
        qty: Number(item.qty || 0),
        loaded_qty: item.loaded_qty !== undefined && item.loaded_qty !== null ? Number(item.loaded_qty) : undefined,
        out_price: Number(item.out_price || 0),
        sell_price: Number(item.sell_price || 0),
      }));

      setSelectedLoadSummary(summaryPayload || null);
      setSelectedLoadItems(mappedItems);
    } catch (error) {
      if (handleUnauthorized(error)) return;
      console.error('Error loading load availability details:', error);
      setLoadDetailError('Unable to load load details. Please try again.');
    } finally {
      setLoadDetailLoading(false);
    }
  };

  const closeLoadDetailsModal = () => {
    setIsLoadDetailModalOpen(false);
    setSelectedLoad(null);
    setSelectedLoadSummary(null);
    setSelectedLoadItems([]);
    setLoadDetailError('');
  };

  const modules = [
    { name: 'Load Availability', icon: '/icons/modules/vehicle-loading.png', path: '#load-availability', stat: loadAvailabilityCount, desc: 'See in-transit loads for your allocated route', widgetKey: 'distribution-module-load-availability-card' },
    { name: 'Customers (Shops)', icon: '/icons/modules/outlets.png', path: '/dashboard/distribution/customers', stat: customerCount, desc: 'Register and manage shops', widgetKey: 'distribution-module-customers-card' },
    { name: 'Invoices', icon: '/icons/hrm/payslip.png', path: '/dashboard/distribution/invoices', stat: invoiceCount, desc: 'Create and track invoices', widgetKey: 'distribution-module-invoices-card' },
    { name: 'Returns', icon: '/icons/modules/orders.png', path: '/dashboard/distribution/returns', stat: returnCount, desc: 'Manage customer returns', widgetKey: 'distribution-module-returns-card' },
    { name: 'Payments', icon: '/icons/hrm/salary-envelope.png', path: '/dashboard/distribution/payments', stat: paymentCount, desc: 'Check, cash, and bank transfers', widgetKey: 'distribution-module-payments-card' },
    { name: 'Outstanding Payment', icon: '/icons/modules/accounts.png', path: '/dashboard/distribution/payments?entry=outstanding', stat: paymentCount, desc: 'Collect outstanding without creating a new invoice', widgetKey: 'distribution-module-outstanding-payment-card' },
    { name: 'Delivery Expenses', icon: '/icons/hrm/tax-deductions.png', path: '/dashboard/distribution/delivery-expenses', stat: null as number | null, desc: 'Add delivery expenses in a dedicated section', widgetKey: 'distribution-module-delivery-expenses-card' },
    { name: 'Live Locations', icon: '/icons/modules/distribution.png', path: '/dashboard/distribution/live-locations', stat: null as number | null, desc: 'Track all ref locations on map', widgetKey: 'distribution-module-live-locations-card' },
    { name: 'Reports', icon: '/icons/modules/reports.png', path: '/dashboard/reports', stat: null as number | null, desc: 'Sales and delivery balance reports', widgetKey: 'distribution-module-reports-card' },
  ];

  const hasAllocatedRoute = assignedRouteIds.length > 0 || Boolean(assignedRouteId);
  const isSalesRefWithoutAllocatedRoute = !routeResolving && isSalesRefUser && !hasAllocatedRoute;
  const restrictedModuleNames = new Set(['Invoices', 'Returns', 'Delivery Expenses']);
  const visibleModules = modules.filter(
    (module) => !(isSalesRefWithoutAllocatedRoute && restrictedModuleNames.has(module.name))
  );

  const getModulePath = (path: string) => {
    if (path.startsWith('#')) return path;
    if (path === '/dashboard/reports') return path;
    if (!assignedRouteId) return path;
    if (path.includes('?')) {
      return `${path}&route_id=${assignedRouteId}`;
    }
    return `${path}?route_id=${assignedRouteId}`;
  };

  const formatDate = (value?: string | null) => {
    if (!value) return '-';
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return String(value);
    return parsed.toLocaleDateString();
  };

  const formatNumber = (value: number) => Number(value || 0).toFixed(2);

  const loadDetailRows = useMemo(() => {
    const summaryByCode = new Map<string, LoadAvailabilitySummary['items'][number]>();
    (selectedLoadSummary?.items || []).forEach((item) => {
      const key = String(item.item_code || item.item_name || '').trim().toLowerCase();
      if (key) summaryByCode.set(key, item);
    });

    const rows = selectedLoadItems.map((item) => {
      const key = String(item.product_code || item.name || '').trim().toLowerCase();
      const summary = summaryByCode.get(key);
      const soldQty = Number(summary?.sold_qty || 0);
      const returnQty = Number(summary?.return_qty || 0);
      const exchangeReturnQty = Number(summary?.exchange_return_qty || 0);
      const damagedReturnQty = Number(summary?.damaged_return_qty || 0);
      const availableQty = Math.max(0, Number(item.qty || 0));
      const loadedQty = Math.max(
        0,
        Number(item.loaded_qty ?? (availableQty + soldQty - returnQty))
      );

      return {
        key: `${item.id}-${item.product_code}`,
        code: item.product_code,
        name: item.name,
        loadedQty,
        soldQty,
        returnQty,
        exchangeReturnQty,
        damagedReturnQty,
        availableQty,
        returnValue: Number(summary?.return_value || 0),
      };
    });

    const loadedCodes = new Set(rows.map((row) => String(row.code || row.name).trim().toLowerCase()));
    (selectedLoadSummary?.items || []).forEach((summaryItem) => {
      const key = String(summaryItem.item_code || summaryItem.item_name || '').trim().toLowerCase();
      if (!key || loadedCodes.has(key)) return;

      rows.push({
        key: `summary-${key}`,
        code: summaryItem.item_code || '-',
        name: summaryItem.item_name || '-',
        loadedQty: Math.max(0, Number(summaryItem.sold_qty || 0)),
        soldQty: Number(summaryItem.sold_qty || 0),
        returnQty: Number(summaryItem.return_qty || 0),
        exchangeReturnQty: Number(summaryItem.exchange_return_qty || 0),
        damagedReturnQty: Number(summaryItem.damaged_return_qty || 0),
        availableQty: 0,
        returnValue: Number(summaryItem.return_value || 0),
      });
    });

    return rows;
  }, [selectedLoadItems, selectedLoadSummary]);

  const loadDetailTotals = useMemo(() => {
    const loadedQty = loadDetailRows.reduce((sum, row) => sum + Number(row.loadedQty || 0), 0);
    const soldQty = loadDetailRows.reduce((sum, row) => sum + Number(row.soldQty || 0), 0);
    const returnQty = loadDetailRows.reduce((sum, row) => sum + Number(row.returnQty || 0), 0);
    const availableQty = loadDetailRows.reduce((sum, row) => sum + Number(row.availableQty || 0), 0);
    const returnValue = loadDetailRows.reduce((sum, row) => sum + Number(row.returnValue || 0), 0);
    const totalSales = Number(selectedLoadSummary?.invoices?.total_amount || 0);
    const totalCollected = Number(selectedLoadSummary?.payments?.total_collected || 0);
    const outstandingFromInvoices = Number(selectedLoadSummary?.invoices?.total_outstanding || 0);
    const outstanding = outstandingFromInvoices > 0
      ? outstandingFromInvoices
      : Math.max(0, totalSales - totalCollected);

    return {
      loadedQty,
      soldQty,
      returnQty,
      availableQty,
      returnValue,
      totalSales,
      totalCollected,
      outstanding,
      invoiceCount: Number(selectedLoadSummary?.invoices?.count || 0),
    };
  }, [loadDetailRows, selectedLoadSummary]);

  const customerPerfTrend = useMemo(() => {
    const current = Number(customerRegistrationPerf.currentMonth || 0);
    const previous = Number(customerRegistrationPerf.previousMonth || 0);
    const difference = current - previous;
    const changePercent = previous > 0 ? (difference / previous) * 100 : (current > 0 ? 100 : 0);
    const peak = Math.max(current, previous, 1);

    return {
      difference,
      changePercent,
      currentBar: (current / peak) * 100,
      previousBar: (previous / peak) * 100,
    };
  }, [customerRegistrationPerf]);

  const collectionByMethod = useMemo(() => {
    const byMethod = selectedLoadSummary?.payments?.by_method || {};
    return {
      cash: Number(byMethod.cash?.total || 0),
      cheque: Number(byMethod.check?.total || 0),
      bankTransfer: Number(byMethod.bank_transfer?.total || 0),
    };
  }, [selectedLoadSummary]);

  const performanceMetrics = useMemo(() => {
    const sales = Number(loadDetailTotals.totalSales || 0);
    const collected = Number(loadDetailTotals.totalCollected || 0);
    const availableQty = Number(loadDetailTotals.availableQty || 0);
    const soldQty = Number(loadDetailTotals.soldQty || 0);
    const returnedQtyFromItems = Number(loadDetailTotals.returnQty || 0);
    const returnedQtyFromReturns = Number(
      (selectedLoadSummary?.returns || []).reduce((sum, row) => sum + Number(row?.total_quantity || 0), 0)
    );
    const returnedQty = Math.max(returnedQtyFromItems, returnedQtyFromReturns);

    const invoiceCost = Number(selectedLoadSummary?.invoices?.total_cost || 0);
    const totalProfitFromInvoiceByCost = sales - invoiceCost;
    const totalProfitFromInvoiceField = Number(selectedLoadSummary?.invoices?.total_profit || 0);
    const itemProfitAgg = (selectedLoadSummary?.items || []).reduce(
      (acc, row) => {
        acc.sold += Number(row?.sold_value || 0);
        acc.cost += Number(row?.cost_value || 0);
        acc.profit += Number(row?.profit || 0);
        return acc;
      },
      { sold: 0, cost: 0, profit: 0 }
    );
    const totalProfitFromItemsByCost = itemProfitAgg.sold - itemProfitAgg.cost;
    const totalProfitFromItemsField = itemProfitAgg.profit;

    const loadItemPriceMap = new Map(
      selectedLoadItems.map((item) => [String(item.product_code || '').trim().toLowerCase(), Number(item.out_price || 0)])
    );
    const summaryItems = selectedLoadSummary?.items || [];
    const totalProfitFromSummarySalesAndOutPrice = summaryItems.reduce((sum, item) => {
      const codeKey = String(item?.item_code || item?.item_name || '').trim().toLowerCase();
      if (!codeKey) return sum;

      const outPrice = Number(loadItemPriceMap.get(codeKey) || 0);
      if (outPrice <= 0) return sum;

      const netQty = Number(item?.net_qty ?? (Number(item?.sold_qty || 0) - Number(item?.return_qty || 0)));
      const netValue = Number(item?.net_value ?? (Number(item?.sold_value || 0) - Number(item?.return_value || 0)));

      if (!Number.isFinite(netQty) || !Number.isFinite(netValue) || netQty <= 0) return sum;

      const costValue = outPrice * netQty;
      return sum + (netValue - costValue);
    }, 0);

    const hasInvoiceCostData = invoiceCost > 0;
    const hasItemCostData = itemProfitAgg.cost > 0;
    const hasOutPriceCostFallback = totalProfitFromSummarySalesAndOutPrice !== 0;

    const totalProfit = hasInvoiceCostData
      ? totalProfitFromInvoiceByCost
      : hasItemCostData
        ? totalProfitFromItemsByCost
        : hasOutPriceCostFallback
          ? totalProfitFromSummarySalesAndOutPrice
        : totalProfitFromInvoiceField !== 0
          ? totalProfitFromInvoiceField
          : totalProfitFromItemsField;

    const collectionRate = sales > 0 ? Math.min(100, (collected / sales) * 100) : 0;
    const marginRate = sales > 0 ? Math.max(-100, Math.min(100, (totalProfit / sales) * 100)) : 0;
    const marginBarRate = Math.max(0, marginRate);
    const soldVsHandledRate = soldQty + availableQty > 0 ? Math.min(100, (soldQty / (soldQty + availableQty)) * 100) : 0;
    const returnRate = soldQty > 0 ? Math.min(100, (returnedQty / soldQty) * 100) : 0;

    return {
      collectionRate,
      marginRate,
      marginBarRate,
      soldVsHandledRate,
      returnRate,
      totalProfit,
      returnedQty,
    };
  }, [loadDetailRows, loadDetailTotals, selectedLoadItems, selectedLoadSummary]);

  const hideBtnClass =
    'relative z-10 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600';
  const HideIcon = () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3.5 w-3.5" aria-hidden="true">
      <path strokeLinecap="round" d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
  const HideButton = ({ widgetKey, label, className = '' }: { widgetKey: string; label: string; className?: string }) =>
    widgetControlsLocked ? null : (
      <button
        type="button"
        onClick={() => stageWidgetVisibilityChange(widgetKey, false)}
        className={`${hideBtnClass} ${className}`}
        aria-label={`Hide ${label}`}
        title="Hide"
      >
        <HideIcon />
      </button>
    );

  const renderModalCardCloseButton = (widgetKey: string) => {
    if (widgetControlsLocked || !isWidgetVisible(widgetKey)) return null;
    return (
      <button
        type="button"
        onClick={() => stageWidgetVisibilityChange(widgetKey, false)}
        className="absolute right-1.5 top-1.5 inline-flex h-6 w-6 items-center justify-center rounded-md text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700"
        title="Hide card"
        aria-label="Hide card"
      >
        <HideIcon />
      </button>
    );
  };

  if (!token) return null;

  const routeLine = routeResolving
    ? 'Detecting assigned route…'
    : isSuperAdminView
    ? 'Super admin view: showing all active loads.'
    : assignedRouteId
    ? `Route: ${assignedRouteNames.length > 0 ? assignedRouteNames.join(', ') : assignedRouteName || `#${assignedRouteId}`}`
    : '';

  const cardModules = visibleModules.filter((module) => isWidgetVisible(module.widgetKey));

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900">
      <main className="w-full space-y-8 px-4 py-8 sm:px-6 lg:px-8">
        {/* Header */}
        {isWidgetVisible('distribution-hero-card') && (
          <header className="page-enter flex items-end justify-between gap-4 border-b border-stone-200 pb-5">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Distribution</h1>
              <p className="mt-1 text-sm text-stone-500">Shops, invoices, returns and payments on the road.</p>
              {routeLine && <p className="mt-2 text-sm font-medium text-emerald-700">{routeLine}</p>}
            </div>
            <HideButton widgetKey="distribution-hero-card" label="page header" />
          </header>
        )}

        {/* Sync status: quiet when online, prominent when offline */}
        {isWidgetVisible('distribution-offline-status-card') && (
          <section
            aria-label="Sync status"
            className={`flex flex-col gap-2 rounded-md border px-4 py-2.5 text-sm sm:flex-row sm:items-center sm:justify-between ${
              isOnline ? 'border-stone-200 bg-white text-stone-600' : 'border-amber-300 bg-amber-50 text-amber-900'
            }`}
          >
            <p className="flex items-center gap-2">
              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${isOnline ? 'bg-emerald-500' : 'bg-amber-500'}`} />
              {isOnline
                ? 'Online. Entries sync to the server.'
                : 'Offline. Entries are saved on this device and sync when the connection returns.'}
            </p>
            <div className="flex items-center gap-3">
              <p className="text-xs tabular-nums text-stone-500">
                Waiting to sync: {pendingOfflineCounts.invoices} invoices · {pendingOfflineCounts.payments} payments · {pendingOfflineCounts.returns} returns
              </p>
              <HideButton widgetKey="distribution-offline-status-card" label="sync status" />
            </div>
          </section>
        )}

        {isSalesRefWithoutAllocatedRoute && (
          <p role="alert" className="border-l-2 border-amber-500 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            No route is assigned to your account, so Invoices, Returns and Delivery Expenses are hidden. Ask an administrator to assign a route.
          </p>
        )}

        {/* Modules */}
        {isWidgetVisible('distribution-modules-grid') && (
          <section aria-labelledby="dist-modules-heading">
            <div className="flex items-center justify-between">
              <h2 id="dist-modules-heading" className="text-sm font-medium text-stone-500">Sections</h2>
              <HideButton widgetKey="distribution-modules-grid" label="sections" />
            </div>
            <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
              {cardModules.map((module, index) => (
                <div
                  key={module.name}
                  style={{ '--enter-delay': `${60 + index * 35}ms` } as React.CSSProperties}
                  className="page-enter group relative flex items-start gap-4 rounded-lg border border-stone-200 bg-white p-4 transition-colors hover:border-stone-300"
                >
                  <Link
                    href={getModulePath(module.path)}
                    className="absolute inset-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                    aria-label={`Open ${module.name}`}
                  />
                  <img src={module.icon} alt="" aria-hidden="true" className="h-11 w-11 shrink-0 object-contain" draggable={false} />
                  <div className="min-w-0 flex-1">
                    <h3 className="text-[15px] font-semibold leading-snug text-stone-900">{module.name}</h3>
                    <p className="mt-0.5 text-sm leading-snug text-stone-500">{module.desc}</p>
                    {typeof module.stat === 'number' && (
                      <p className="mt-2 text-xs tabular-nums text-stone-400">
                        {loading ? '…' : `${module.stat} ${module.stat === 1 ? 'record' : 'records'}`}
                      </p>
                    )}
                  </div>
                  <HideButton widgetKey={module.widgetKey} label={module.name} className="-mr-1.5 -mt-1" />
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Load availability */}
        {isWidgetVisible('distribution-load-availability-section') && (
          <section id="load-availability" aria-labelledby="loads-heading" className="rounded-lg border border-stone-200 bg-white">
            <div className="flex items-start justify-between gap-3 border-b border-stone-100 px-5 py-4">
              <div>
                <h2 id="loads-heading" className="text-base font-semibold text-stone-900">Loads on your route</h2>
                <p className="mt-0.5 text-sm text-stone-500">In-transit loads for your allocated route. Select one for details.</p>
              </div>
              <HideButton widgetKey="distribution-load-availability-section" label="loads" />
            </div>

            {routeResolving ? (
              <p className="px-5 py-6 text-sm text-stone-500">Checking loads…</p>
            ) : loadAvailability.length === 0 ? (
              <p className="px-5 py-6 text-sm text-stone-500">No active loads assigned right now.</p>
            ) : (
              <ul className="divide-y divide-stone-100">
                {loadAvailability.map((load) => (
                  <li key={load.id}>
                    <button
                      type="button"
                      onClick={() => openLoadDetailsModal(load)}
                      className="group grid w-full grid-cols-2 gap-x-4 gap-y-1 px-5 py-3 text-left text-sm transition-colors hover:bg-stone-50 focus-visible:bg-stone-50 focus-visible:outline-none sm:grid-cols-[1.2fr_1fr_1fr_1.5fr_auto] sm:items-center"
                    >
                      <span className="font-medium text-stone-900">
                        {load.load_number || `Load #${load.id}`}
                        <span className={`ml-2 text-xs font-normal ${load.status === 'in_transit' ? 'text-sky-700' : 'text-amber-700'}`}>
                          {String(load.status || '').replace('_', ' ')}
                        </span>
                      </span>
                      <span className="text-stone-500">
                        <span className="sm:hidden">Loaded </span>
                        {formatDate(load.load_date)}
                      </span>
                      <span className="text-stone-500">
                        <span className="sm:hidden">Delivery </span>
                        {formatDate(load.delivery_date)}
                      </span>
                      <span className="truncate text-stone-600">{load.routeNames.length ? load.routeNames.join(', ') : '–'}</span>
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" className="hidden h-4 w-4 text-stone-300 transition-transform group-hover:translate-x-0.5 group-hover:text-stone-500 sm:block">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                      </svg>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {/* New customer registrations */}
        {isWidgetVisible('distribution-customer-performance-section') && (
          <section aria-labelledby="reg-heading" className="rounded-lg border border-stone-200 bg-white">
            <div className="flex items-start justify-between gap-3 border-b border-stone-100 px-5 py-4">
              <div>
                <h2 id="reg-heading" className="text-base font-semibold text-stone-900">New shops registered</h2>
                <p className="mt-0.5 text-sm text-stone-500">This month against last month, within your route scope.</p>
              </div>
              <div className="flex items-center">
                {isWidgetVisible('distribution-customer-performance-cards') && (
                  <HideButton widgetKey="distribution-customer-performance-cards" label="registration figures" />
                )}
                <HideButton widgetKey="distribution-customer-performance-section" label="registrations section" />
              </div>
            </div>

            {customerPerfLoading ? (
              <p className="px-5 py-6 text-sm text-stone-500">Loading…</p>
            ) : isWidgetVisible('distribution-customer-performance-cards') ? (
              <div className="grid grid-cols-1 divide-y divide-stone-100 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                {[
                  { label: customerRegistrationPerf.previousLabel || 'Last month', value: customerRegistrationPerf.previousMonth, bar: customerPerfTrend.previousBar, color: 'bg-stone-400' },
                  { label: customerRegistrationPerf.currentLabel || 'This month', value: customerRegistrationPerf.currentMonth, bar: customerPerfTrend.currentBar, color: 'bg-emerald-600' },
                ].map((m) => (
                  <div key={m.label} className="px-5 py-4">
                    <p className="text-sm text-stone-500">{m.label}</p>
                    <p className="mt-1 text-3xl font-semibold tabular-nums tracking-tight text-stone-900">{m.value}</p>
                    <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-stone-100">
                      <div className={`h-full rounded-full ${m.color}`} style={{ width: `${Math.max(0, Math.min(100, m.bar))}%` }} />
                    </div>
                  </div>
                ))}
                <div className="px-5 py-4">
                  <p className="text-sm text-stone-500">Change</p>
                  <p className={`mt-1 text-3xl font-semibold tabular-nums tracking-tight ${customerPerfTrend.difference >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                    {customerPerfTrend.difference >= 0 ? '+' : ''}
                    {customerPerfTrend.difference}
                  </p>
                  <p className="mt-1 text-xs tabular-nums text-stone-500">
                    {customerPerfTrend.difference >= 0 ? '+' : ''}
                    {customerPerfTrend.changePercent.toFixed(1)}% month over month
                  </p>
                </div>
              </div>
            ) : (
              <p className="px-5 py-6 text-sm text-stone-500">Registration figures are hidden.</p>
            )}
          </section>
        )}

        {isWidgetVisible('distribution-load-details-modal-pane') && isLoadDetailModalOpen && (
          <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 p-4">
            <div className="w-full max-w-5xl rounded-lg bg-white shadow-xl max-h-[90vh] overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
                {isWidgetVisible('distribution-load-details-modal-heading') && (
                  <div>
                    <h3 className="text-lg font-semibold text-slate-900">Load Details: {selectedLoad?.load_number || (selectedLoad ? `Load #${selectedLoad.id}` : '-')}</h3>
                    <p className="text-xs text-slate-500">In-transit availability, sold quantity, return details, and financial summary.</p>
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <button type="button" onClick={closeLoadDetailsModal} className="rounded-md border border-stone-300 px-3 py-1.5 text-sm text-stone-700 hover:bg-stone-100">Close</button>
                </div>
              </div>

              <div className="overflow-y-auto p-5 space-y-4 max-h-[78vh]">
                {loadDetailLoading ? (
                  <p className="text-sm text-slate-500">Loading load details...</p>
                ) : loadDetailError ? (
                  <p className="text-sm text-rose-600">{loadDetailError}</p>
                ) : (
                  isWidgetVisible('distribution-load-details-cards') ? (
                  <>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {isWidgetVisible('distribution-load-details-card-vehicle') && <div className="relative rounded-md border border-stone-200 bg-stone-50/60 p-3">
                        {renderModalCardCloseButton('distribution-load-details-card-vehicle')}
                        <p className="text-xs text-stone-500">Vehicle</p>
                        <p className="text-sm font-semibold text-slate-900 mt-1">{selectedLoad?.vehicleLabel || '-'}</p>
                      </div>}
                      {isWidgetVisible('distribution-load-details-card-sales-ref') && <div className="relative rounded-md border border-stone-200 bg-stone-50/60 p-3">
                        {renderModalCardCloseButton('distribution-load-details-card-sales-ref')}
                        <p className="text-xs text-stone-500">Sales Ref</p>
                        <p className="text-sm font-semibold text-slate-900 mt-1">{selectedLoad?.salesRefLabel || '-'}</p>
                      </div>}
                      {isWidgetVisible('distribution-load-details-card-driver') && <div className="relative rounded-md border border-stone-200 bg-stone-50/60 p-3">
                        {renderModalCardCloseButton('distribution-load-details-card-driver')}
                        <p className="text-xs text-stone-500">Driver</p>
                        <p className="text-sm font-semibold text-slate-900 mt-1">{selectedLoad?.driverLabel || '-'}</p>
                      </div>}
                      {isWidgetVisible('distribution-load-details-card-routes') && <div className="relative rounded-md border border-stone-200 bg-stone-50/60 p-3">
                        {renderModalCardCloseButton('distribution-load-details-card-routes')}
                        <p className="text-xs text-stone-500">Routes</p>
                        <p className="text-sm font-semibold text-slate-900 mt-1">{selectedLoad?.routeNames?.length ? selectedLoad.routeNames.join(' | ') : '-'}</p>
                      </div>}
                    </div>

                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                      {isWidgetVisible('distribution-load-details-card-loaded-qty') && <div className="relative rounded-md border border-stone-200 bg-stone-50/60 p-3"><p className="text-xs text-stone-500">Loaded Qty</p>{renderModalCardCloseButton('distribution-load-details-card-loaded-qty')}<p className="text-lg font-semibold text-slate-900">{formatNumber(loadDetailTotals.loadedQty)}</p></div>}
                      {isWidgetVisible('distribution-load-details-card-sold-qty') && <div className="relative rounded-md border border-stone-200 bg-stone-50/60 p-3"><p className="text-xs text-stone-500">Sold Qty</p>{renderModalCardCloseButton('distribution-load-details-card-sold-qty')}<p className="text-lg font-semibold text-slate-900">{formatNumber(loadDetailTotals.soldQty)}</p></div>}
                      {isWidgetVisible('distribution-load-details-card-return-qty') && <div className="relative rounded-md border border-stone-200 bg-stone-50/60 p-3"><p className="text-xs text-stone-500">Return Qty</p>{renderModalCardCloseButton('distribution-load-details-card-return-qty')}<p className="text-lg font-semibold text-slate-900">{formatNumber(loadDetailTotals.returnQty)}</p></div>}
                      {isWidgetVisible('distribution-load-details-card-available-qty') && <div className="relative rounded-md border border-stone-200 bg-stone-50/60 p-3"><p className="text-xs text-stone-500">Available Qty</p>{renderModalCardCloseButton('distribution-load-details-card-available-qty')}<p className="text-lg font-semibold tabular-nums text-emerald-700">{formatNumber(loadDetailTotals.availableQty)}</p></div>}
                    </div>

                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                      {isWidgetVisible('distribution-load-details-card-invoices') && <div className="relative rounded-md border border-stone-200 p-3"><p className="text-xs text-stone-500">Invoices</p>{renderModalCardCloseButton('distribution-load-details-card-invoices')}<p className="text-base font-semibold text-slate-900">{loadDetailTotals.invoiceCount}</p></div>}
                      {isWidgetVisible('distribution-load-details-card-total-sales') && <div className="relative rounded-md border border-stone-200 p-3"><p className="text-xs text-stone-500">Total Sales</p>{renderModalCardCloseButton('distribution-load-details-card-total-sales')}<p className="text-base font-semibold text-slate-900">{formatNumber(loadDetailTotals.totalSales)}</p></div>}
                      {isWidgetVisible('distribution-load-details-card-collected') && <div className="relative rounded-md border border-stone-200 p-3"><p className="text-xs text-stone-500">Collected</p>{renderModalCardCloseButton('distribution-load-details-card-collected')}<p className="text-base font-semibold text-slate-900">{formatNumber(loadDetailTotals.totalCollected)}</p></div>}
                      {isWidgetVisible('distribution-load-details-card-outstanding') && <div className="relative rounded-md border border-stone-200 p-3"><p className="text-xs text-stone-500">Outstanding</p>{renderModalCardCloseButton('distribution-load-details-card-outstanding')}<p className="text-base font-semibold text-slate-900">{formatNumber(loadDetailTotals.outstanding)}</p></div>}
                    </div>

                    {isWidgetVisible('distribution-load-details-card-selling-performance') && <div className="relative rounded-md border border-stone-200 bg-white p-4">
                      {renderModalCardCloseButton('distribution-load-details-card-selling-performance')}
                      <div className="flex items-center justify-between mb-3">
                        <h4 className="text-sm font-semibold text-slate-900">Selling Performance Preview</h4>
                        
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="rounded-md border border-stone-200 p-3">
                          <div className="flex items-center justify-between mb-1.5 text-xs text-stone-600"><span>Collection Rate</span><span>{performanceMetrics.collectionRate.toFixed(1)}%</span></div>
                          <div className="h-1.5 overflow-hidden rounded-full bg-stone-100">
                            <div className="h-full rounded-full bg-emerald-600" style={{ width: `${performanceMetrics.collectionRate}%` }} />
                          </div>
                        </div>

                        <div className="rounded-md border border-stone-200 p-3">
                          <div className="flex items-center justify-between mb-1.5 text-xs text-stone-600"><span>Sold Ratio</span><span>{performanceMetrics.soldVsHandledRate.toFixed(1)}%</span></div>
                          <div className="h-1.5 overflow-hidden rounded-full bg-stone-100">
                            <div className="h-full rounded-full bg-sky-600" style={{ width: `${performanceMetrics.soldVsHandledRate}%` }} />
                          </div>
                        </div>

                        <div className="rounded-md border border-stone-200 p-3">
                          <div className="flex items-center justify-between mb-1.5 text-xs text-stone-600"><span>Return Rate</span><span>{performanceMetrics.returnRate.toFixed(1)}%</span></div>
                          <div className="h-1.5 overflow-hidden rounded-full bg-stone-100">
                            <div className="h-full rounded-full bg-amber-500" style={{ width: `${performanceMetrics.returnRate}%` }} />
                          </div>
                        </div>
                      </div>

                      <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="rounded-md border border-stone-200 bg-stone-50/60 p-3">
                          <p className="text-xs text-stone-500">Collection Efficiency</p>
                          <p className="text-base font-semibold text-slate-900">{performanceMetrics.collectionRate >= 85 ? 'High' : performanceMetrics.collectionRate >= 60 ? 'Medium' : 'Needs Attention'}</p>
                        </div>
                      </div>
                    </div>}

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {isWidgetVisible('distribution-load-details-card-cash-collection') && <div className="relative rounded-md border border-stone-200 bg-stone-50/60 p-3">
                        {renderModalCardCloseButton('distribution-load-details-card-cash-collection')}
                        <p className="text-xs text-stone-500">Cash Collection</p>
                        <p className="mt-1 text-base font-semibold tabular-nums text-stone-900">{formatNumber(collectionByMethod.cash)}</p>
                      </div>}
                      {isWidgetVisible('distribution-load-details-card-bank-transfer') && <div className="relative rounded-md border border-stone-200 bg-stone-50/60 p-3">
                        {renderModalCardCloseButton('distribution-load-details-card-bank-transfer')}
                        <p className="text-xs text-stone-500">Bank Transfer</p>
                        <p className="mt-1 text-base font-semibold tabular-nums text-stone-900">{formatNumber(collectionByMethod.bankTransfer)}</p>
                      </div>}
                      {isWidgetVisible('distribution-load-details-card-cheque-collection') && <div className="relative rounded-md border border-stone-200 bg-stone-50/60 p-3">
                        {renderModalCardCloseButton('distribution-load-details-card-cheque-collection')}
                        <p className="text-xs text-stone-500">Cheque Collection</p>
                        <p className="mt-1 text-base font-semibold tabular-nums text-stone-900">{formatNumber(collectionByMethod.cheque)}</p>
                      </div>}
                    </div>

                    {selectedLoadSummary?.payments?.cheques?.length ? (
                      isWidgetVisible('distribution-load-details-card-cheque-details') ? <div className="relative rounded-md border border-stone-200 overflow-hidden">
                        {renderModalCardCloseButton('distribution-load-details-card-cheque-details')}
                        <div className="border-b border-stone-200 bg-stone-50 px-3 py-2">
                          <p className="text-sm font-medium text-stone-700">Collected Cheque Details</p>
                        </div>
                        <div className="overflow-x-auto">
                          <table className="min-w-full text-sm">
                            <thead className="bg-white text-xs font-medium text-stone-500">
                              <tr>
                                <th className="px-3 py-2 text-left">Payment #</th>
                                <th className="px-3 py-2 text-left">Date</th>
                                <th className="px-3 py-2 text-left">Reference</th>
                                <th className="px-3 py-2 text-left">Bank</th>
                                <th className="px-3 py-2 text-left">Status</th>
                                <th className="px-3 py-2 text-right">Amount</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {selectedLoadSummary.payments.cheques.map((chq) => (
                                <tr key={chq.id}>
                                  <td className="px-3 py-2 text-slate-800">{chq.payment_number || '-'}</td>
                                  <td className="px-3 py-2 text-slate-700">{formatDate(chq.payment_date)}</td>
                                  <td className="px-3 py-2 text-slate-700">{chq.reference_no || '-'}</td>
                                  <td className="px-3 py-2 text-slate-700">{chq.bank_name || '-'}</td>
                                  <td className="px-3 py-2 text-slate-700">{chq.status || '-'}</td>
                                  <td className="px-3 py-2 text-right text-slate-900 font-semibold">{formatNumber(Number(chq.amount || 0))}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div> : null
                    ) : (
                      isWidgetVisible('distribution-load-details-card-no-cheque') ? <div className="relative rounded-md border border-stone-200 bg-stone-50/60 p-3">
                        {renderModalCardCloseButton('distribution-load-details-card-no-cheque')}
                        <p className="text-xs text-slate-600">No cheque collections recorded for this load.</p>
                      </div> : null
                    )}

                    {selectedLoadSummary?.returns?.length ? (
                      isWidgetVisible('distribution-load-details-card-return-details') ? <div className="relative rounded-md border border-stone-200 overflow-hidden">
                        {renderModalCardCloseButton('distribution-load-details-card-return-details')}
                        <div className="border-b border-stone-200 bg-stone-50 px-3 py-2">
                          <p className="text-sm font-medium text-stone-700">Return Details</p>
                        </div>
                        <div className="overflow-x-auto">
                          <table className="min-w-full text-sm">
                            <thead className="bg-white text-xs font-medium text-stone-500">
                              <tr>
                                <th className="px-3 py-2 text-left">Return #</th>
                                <th className="px-3 py-2 text-left">Date</th>
                                <th className="px-3 py-2 text-left">Customer</th>
                                <th className="px-3 py-2 text-left">Invoice</th>
                                <th className="px-3 py-2 text-left">Type</th>
                                <th className="px-3 py-2 text-right">Qty</th>
                                <th className="px-3 py-2 text-right">Amount</th>
                                <th className="px-3 py-2 text-left">Status</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {selectedLoadSummary.returns.map((ret) => {
                                const settlementType = String(ret.settlement_type || '').toLowerCase();
                                const settlementLabel = settlementType === 'bill_deduction'
                                  ? 'Deduct bill'
                                  : settlementType === 'cash_refund'
                                    ? 'Cash refund'
                                    : settlementType === 'item_exchange'
                                      ? 'Item exchange'
                                      : (ret.settlement_type || '-');
                                const customerName = ret.customer?.shop_name || '-';
                                const customerCode = ret.customer?.customer_code ? ` (${ret.customer.customer_code})` : '';

                                return (
                                  <tr key={ret.id}>
                                    <td className="px-3 py-2 text-slate-800">{ret.return_number || `RET-${ret.id}`}</td>
                                    <td className="px-3 py-2 text-slate-700">{formatDate(ret.return_date)}</td>
                                    <td className="px-3 py-2 text-slate-700">{customerName}{customerCode}</td>
                                    <td className="px-3 py-2 text-slate-700">{ret.invoice?.invoice_number || '-'}</td>
                                    <td className="px-3 py-2 text-slate-700">{settlementLabel}</td>
                                    <td className="px-3 py-2 text-right text-slate-700">{formatNumber(Number(ret.total_quantity || 0))}</td>
                                    <td className="px-3 py-2 text-right font-semibold text-slate-900">{formatNumber(Number(ret.total_amount || 0))}</td>
                                    <td className="px-3 py-2 text-slate-700">{ret.status || '-'}</td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div> : null
                    ) : (
                      isWidgetVisible('distribution-load-details-card-no-returns') ? <div className="relative rounded-md border border-stone-200 bg-stone-50/60 p-3">
                        {renderModalCardCloseButton('distribution-load-details-card-no-returns')}
                        <p className="text-xs text-slate-600">No returns recorded for this load period.</p>
                      </div> : null
                    )}

                    {isWidgetVisible('distribution-load-details-card-item-table') && <div className="relative rounded-md border border-stone-200 overflow-hidden">
                      {renderModalCardCloseButton('distribution-load-details-card-item-table')}
                      <div className="overflow-x-auto">
                        <table className="min-w-full text-sm">
                          <thead className="bg-stone-50 text-xs font-medium text-stone-500">
                            <tr>
                              <th className="px-3 py-2 text-left">Item</th>
                              <th className="px-3 py-2 text-right">Loaded Qty</th>
                              <th className="px-3 py-2 text-right">Sold Qty</th>
                              <th className="px-3 py-2 text-right">Return Qty</th>
                              <th className="px-3 py-2 text-right">Available Qty</th>
                              <th className="px-3 py-2 text-right">Return Value</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {loadDetailRows.length === 0 ? (
                              <tr><td colSpan={6} className="px-3 py-6 text-center text-slate-500">No item-level records found for this load.</td></tr>
                            ) : (
                              loadDetailRows.map((row) => (
                                <tr key={row.key}>
                                  <td className="px-3 py-2 text-slate-800">{row.code} - {row.name}</td>
                                  <td className="px-3 py-2 text-right text-slate-700">{formatNumber(row.loadedQty)}</td>
                                  <td className="px-3 py-2 text-right text-slate-700">{formatNumber(row.soldQty)}</td>
                                  <td className="px-3 py-2 text-right text-slate-700">
                                    <div className="flex flex-col items-end gap-1">
                                      <span>{formatNumber(row.returnQty)}</span>
                                      {row.exchangeReturnQty > 0 && (
                                        <span className="text-[11px] text-indigo-700">
                                          Exchange {formatNumber(row.exchangeReturnQty)}
                                        </span>
                                      )}
                                      {row.damagedReturnQty > 0 && (
                                        <span className="text-[11px] text-rose-700">
                                          Damage {formatNumber(row.damagedReturnQty)}
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                  <td className="px-3 py-2 text-right font-semibold text-emerald-700">{formatNumber(row.availableQty)}</td>
                                  <td className="px-3 py-2 text-right text-slate-700">{formatNumber(row.returnValue)}</td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>}

                    {selectedLoadSummary?.period && isWidgetVisible('distribution-load-details-card-period') && (
                      <div className="relative rounded-md border border-stone-200 bg-stone-50/60 p-3">
                        {renderModalCardCloseButton('distribution-load-details-card-period')}
                        <p className="text-xs text-slate-500">Period: {formatDate(selectedLoadSummary.period.from)} to {formatDate(selectedLoadSummary.period.to)}</p>
                      </div>
                    )}
                  </>
                  ) : (
                    <p className="text-sm text-slate-500">Load detail cards are hidden.</p>
                  )
                )}
              </div>
            </div>
          </div>
        )}

        {assignedRouteId && isWidgetVisible('distribution-route-customers-section') && (
          <section aria-labelledby="route-customers-heading" className="rounded-lg border border-stone-200 bg-white">
            <div className="flex items-start justify-between gap-3 border-b border-stone-100 px-5 py-4">
              <div>
                <h2 id="route-customers-heading" className="text-base font-semibold text-stone-900">Shops on your route</h2>
                <p className="mt-0.5 text-sm text-stone-500">Customers on your assigned route, with outstanding balances.</p>
              </div>
              <div className="flex items-center gap-1">
                {isWidgetVisible('distribution-route-customers-action-link') && (
                  <>
                    <Link
                      href={getModulePath('/dashboard/distribution/customers')}
                      className="rounded-md px-2.5 py-1.5 text-sm font-medium text-emerald-700 transition-colors hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                    >
                      View all
                    </Link>
                    <HideButton widgetKey="distribution-route-customers-action-link" label="view all link" />
                  </>
                )}
                {isWidgetVisible('distribution-route-customers-cards') && (
                  <HideButton widgetKey="distribution-route-customers-cards" label="shop list" />
                )}
                <HideButton widgetKey="distribution-route-customers-section" label="shops section" />
              </div>
            </div>

            {routeCustomersLoading ? (
              <p className="px-5 py-6 text-sm text-stone-500">Loading shops…</p>
            ) : routeCustomers.length === 0 ? (
              <p className="px-5 py-6 text-sm text-stone-500">No shops found for this route.</p>
            ) : isWidgetVisible('distribution-route-customers-cards') ? (
              <ul className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 [&>li]:border-b [&>li]:border-stone-100 sm:[&>li]:border-r">
                {routeCustomers.slice(0, 9).map((customer) => (
                  <li key={customer.id} className="flex items-baseline justify-between gap-3 px-5 py-3 text-sm">
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-stone-900">{customer.shop_name}</span>
                      <span className="text-xs text-stone-400">{customer.customer_code}</span>
                    </span>
                    {typeof customer.outstanding === 'number' && (
                      <span className={`shrink-0 tabular-nums ${customer.outstanding > 0 ? 'text-stone-900' : 'text-stone-400'}`}>
                        {customer.outstanding.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 py-6 text-sm text-stone-500">The shop list is hidden.</p>
            )}
          </section>
        )}

        {showSuperAdminConfirmModal && (
          <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/50 p-4">
            <div className="w-full max-w-lg rounded-xl bg-white shadow-2xl">
              <div className="border-b border-slate-200 px-5 py-4">
                <h3 className="text-base font-semibold text-slate-900">
                  {superAdminModalMode === 'unlock' ? 'Unlock Widget Controls' : superAdminModalMode === 'restore' ? 'Restore Hidden Widgets' : 'Fix Widget Visibility'}
                </h3>
              </div>
              <div className="space-y-4 px-5 py-4">
                <p className="text-sm text-slate-600">
                  {superAdminModalMode === 'unlock'
                    ? 'Enter Super Admin credentials to unlock widget controls.'
                    : superAdminModalMode === 'restore'
                      ? 'Authenticate and restore hidden widgets one by one.'
                      : 'Authenticate and apply pending visibility changes.'}
                </p>
                <div className="grid gap-3 md:grid-cols-2">
                  <input
                    type="email"
                    value={superAdminEmail}
                    onChange={(e) => setSuperAdminEmail(e.target.value)}
                    placeholder="Super Admin Email"
                    className="rounded-lg border border-slate-300 p-2 text-sm text-slate-900"
                  />
                  <input
                    type="password"
                    value={superAdminPassword}
                    onChange={(e) => setSuperAdminPassword(e.target.value)}
                    placeholder="Super Admin Password"
                    className="rounded-lg border border-slate-300 p-2 text-sm text-slate-900"
                  />
                </div>
                {superAdminModalMode === 'restore' && restoreWidgetListVisible && (
                  <div className="max-h-48 space-y-2 overflow-y-auto rounded-lg border border-slate-200 p-3">
                    {distributionWidgetItems
                      .filter((item) => widgetVisibility[item.id] === false)
                      .map((item) => (
                        <div key={item.id} className="flex items-center justify-between gap-2 rounded-md border border-slate-200 px-3 py-2">
                          <span className="text-sm text-slate-700">{item.name}</span>
                          <button
                            type="button"
                            onClick={() => restoreHiddenWidgetOneByOne(item.id)}
                            disabled={restoreWidgetLoadingKey === item.id}
                            className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white disabled:opacity-60"
                          >
                            {restoreWidgetLoadingKey === item.id ? 'Restoring...' : 'Restore'}
                          </button>
                        </div>
                      ))}
                    {distributionWidgetItems.every((item) => widgetVisibility[item.id] !== false) && (
                      <p className="text-sm text-slate-500">No hidden widgets remain.</p>
                    )}
                  </div>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-5 py-4">
                <button
                  type="button"
                  onClick={rollbackPendingWidgetChanges}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  disabled={superAdminConfirmLoading}
                >
                  Cancel
                </button>
                {superAdminModalMode === 'restore' && (
                  <button
                    type="button"
                    onClick={showRestoreWidgetList}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                    disabled={superAdminConfirmLoading}
                  >
                    Show Hidden Widgets
                  </button>
                )}
                <button
                  type="button"
                  onClick={superAdminModalMode === 'unlock' ? unlockWidgetControls : applyWidgetVisibilityChanges}
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
                  disabled={superAdminConfirmLoading}
                >
                  {superAdminConfirmLoading ? 'Processing...' : superAdminModalMode === 'unlock' ? 'Unlock Widgets' : superAdminModalMode === 'restore' ? 'Confirm Restore & Fix' : 'Confirm and Fix'}
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
