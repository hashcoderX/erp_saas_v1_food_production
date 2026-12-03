'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useEffect, useMemo, useState } from 'react';
import LocationPicker, { type PickedLocation } from '@/app/components/LocationPicker';
import { mapsLink } from '@/lib/googleMaps';
import { useRouter } from 'next/navigation';
import axios from '@/lib/http';

interface Customer {
  id: number;
  shop_name: string;
  customer_code: string;
  owner_name?: string;
  phone?: string;
  email?: string;
  address?: string;
  route_id?: number | null;
  route?: {
    id: number;
    name: string;
    origin: string;
    destination: string;
  } | null;
  outstanding?: number;
  status: 'active' | 'inactive';
  latitude?: number | string | null;
  longitude?: number | string | null;
  location_accuracy?: number | string | null;
  location_source?: 'gps' | 'map' | 'manual' | null;
}

interface RouteOption {
  id: number;
  name: string;
  origin: string;
  destination: string;
}

interface CustomersPageCache {
  savedAt: number;
  customers: Customer[];
  routes: RouteOption[];
  routeId: string;
  routeIds: string[];
}

type SuperAdminModalMode = 'apply' | 'restore' | 'unlock';
type WidgetVisibilityChange = { widget_key: string; is_visible: boolean };

const getCustomersCacheKey = (token: string) => `distribution_customers_cache_${token.slice(-16)}`;

export default function DistributionCustomersPage() {
  const [token, setToken] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);
  const [assignedRouteId, setAssignedRouteId] = useState('');
  const [assignedRouteIds, setAssignedRouteIds] = useState<string[]>([]);
  const [selectedRouteFilter, setSelectedRouteFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [routes, setRoutes] = useState<RouteOption[]>([]);
  const [searchText, setSearchText] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [outstandingFilter, setOutstandingFilter] = useState<'all' | 'with_due' | 'zero_due'>('all');
  const [minOutstanding, setMinOutstanding] = useState('');
  const [maxOutstanding, setMaxOutstanding] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const pageSize = 10;
  const emptyLocation: PickedLocation = { latitude: null, longitude: null, accuracy: null, source: null };
  const [location, setLocation] = useState<PickedLocation>(emptyLocation);
  const [formData, setFormData] = useState({
    shop_name: '',
    customer_code: '',
    owner_name: '',
    phone: '',
    address: '',
    route_id: '',
    outstanding: '',
    status: 'active' as 'active' | 'inactive',
  });
  const router = useRouter();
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

  const generateCustomerCode = () => {
    const now = new Date();
    const pad = (n: number) => n.toString().padStart(2, '0');
    const datePart = `${now.getFullYear().toString().slice(-2)}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
    const timePart = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const randomPart = Math.floor(Math.random() * 1000).toString().padStart(3, '0');
    return `CUS-${datePart}${timePart}-${randomPart}`;
  };

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) {
      router.push('/');
    } else {
      setToken(storedToken);
      try {
        const cached = JSON.parse(localStorage.getItem(getCustomersCacheKey(storedToken)) || 'null') as CustomersPageCache | null;
        if (cached) {
          setCustomers(cached.customers || []);
          setRoutes(cached.routes || []);
          setAssignedRouteId(cached.routeId || '');
          setAssignedRouteIds(cached.routeIds || []);
          setLoading(false);
        }
      } catch {
        localStorage.removeItem(getCustomersCacheKey(storedToken));
      }
    }
  }, [router]);

  useEffect(() => {
    if (token) {
      fetchRoutes();
      resolveAssignedRoute();
      fetchWidgetVisibility();
    }
  }, [token]);

  useEffect(() => {
    if (token) {
      fetchCustomers();
    }
  }, [token, selectedRouteFilter]);

  const filteredCustomers = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const min = minOutstanding.trim() === '' ? null : Number(minOutstanding);
    const max = maxOutstanding.trim() === '' ? null : Number(maxOutstanding);

    return customers.filter((customer) => {
      const customerOutstanding = Number(customer.outstanding || 0);

      const matchesText = !q || [
        customer.shop_name,
        customer.customer_code,
        customer.owner_name || '',
        customer.phone || '',
        customer.address || '',
        customer.route?.name || '',
      ].some((value) => String(value).toLowerCase().includes(q));

      const matchesStatus = statusFilter === 'all' || customer.status === statusFilter;

      const matchesOutstandingType =
        outstandingFilter === 'all' ||
        (outstandingFilter === 'with_due' && customerOutstanding > 0) ||
        (outstandingFilter === 'zero_due' && customerOutstanding <= 0);

      const matchesMin = min === null || Number.isNaN(min) || customerOutstanding >= min;
      const matchesMax = max === null || Number.isNaN(max) || customerOutstanding <= max;

      return matchesText && matchesStatus && matchesOutstandingType && matchesMin && matchesMax;
    });
  }, [customers, searchText, statusFilter, outstandingFilter, minOutstanding, maxOutstanding]);

  useEffect(() => {
    setCurrentPage(1);
  }, [filteredCustomers.length]);

  const totalPages = useMemo(
    () => Math.max(1, Math.ceil(filteredCustomers.length / pageSize)),
    [filteredCustomers.length, pageSize]
  );

  const pagedCustomers = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredCustomers.slice(start, start + pageSize);
  }, [filteredCustomers, currentPage, pageSize]);

  const visiblePages = useMemo(() => {
    const maxVisible = 5;
    if (totalPages <= maxVisible) {
      return Array.from({ length: totalPages }, (_, index) => index + 1);
    }

    const half = Math.floor(maxVisible / 2);
    let start = Math.max(1, currentPage - half);
    const end = Math.min(totalPages, start + maxVisible - 1);
    start = Math.max(1, end - maxVisible + 1);

    return Array.from({ length: end - start + 1 }, (_, index) => start + index);
  }, [currentPage, totalPages]);

  const rowStart = filteredCustomers.length === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const rowEnd = Math.min(currentPage * pageSize, filteredCustomers.length);
  const customerWidgetItems = [
    { id: 'distribution-customers-nav-back-button', name: 'Customers Back Button' },
    { id: 'distribution-customers-hero-card', name: 'Customers Hero Card' },
    { id: 'distribution-customers-hero-action-buttons', name: 'Customers Hero Action Buttons' },
    { id: 'distribution-customers-filters-card', name: 'Customers Filters Card' },
    { id: 'distribution-customers-table-card', name: 'Customers Table Card' },
    { id: 'distribution-customers-table-headings', name: 'Customers Table Headings' },
    { id: 'distribution-customers-row-action-buttons', name: 'Customers Row Action Buttons' },
    { id: 'distribution-customers-pagination-controls', name: 'Customers Pagination Controls' },
    { id: 'distribution-customers-form-modal-pane', name: 'Customers Form Modal Pane' },
    { id: 'distribution-customers-form-modal-heading', name: 'Customers Form Modal Heading' },
    { id: 'distribution-customers-form-modal-action-buttons', name: 'Customers Form Modal Action Buttons' },
  ];
  const isWidgetVisible = (widgetKey: string) => widgetVisibility[widgetKey] !== false;
  const hiddenWidgetCount = customerWidgetItems.filter((item) => widgetVisibility[item.id] === false).length;

  const fetchWidgetVisibility = async () => {
    if (!token) return;
    try {
      const response = await axios.get('/api/dashboard/widgets/me', {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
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
    if (superAdminModalMode !== 'apply' || !pendingWidgetChanges.length) return;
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
    const hiddenKeys = customerWidgetItems.map((item) => item.id).filter((key) => widgetVisibility[key] === false);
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
    if (!superAdminEmail.trim() || !superAdminPassword) return;
    const fallbackWidgetKey = customerWidgetItems[0]?.id || 'distribution-customers-nav-back-button';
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

  const routeFilterOptions = useMemo(() => {
    if (isAdmin) {
      return routes;
    }

    const allowedIds = new Set(
      assignedRouteIds.length > 0
        ? assignedRouteIds
        : (assignedRouteId ? [assignedRouteId] : [])
    );

    return routes.filter((route) => allowedIds.has(String(route.id)));
  }, [isAdmin, routes, assignedRouteIds, assignedRouteId]);

  const modalRouteOptions = useMemo(() => {
    if (isAdmin) return routes;
    return routeFilterOptions;
  }, [isAdmin, routes, routeFilterOptions]);

  useEffect(() => {
    if (isAdmin || !selectedRouteFilter) return;
    const allowedIds = new Set(routeFilterOptions.map((route) => String(route.id)));
    if (!allowedIds.has(selectedRouteFilter)) {
      setSelectedRouteFilter('');
    }
  }, [isAdmin, selectedRouteFilter, routeFilterOptions]);

  const resolveAssignedRoute = async () => {
    const routeFromQuery = typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('route_id')
      : null;

    try {
      const userRes = await axios.get('/api/user', { headers: { Authorization: `Bearer ${token}` } });
      const userData = userRes.data || {};
      const employeeId = Number(userData?.employee_id || userData?.employee?.id || 0);
      const roleNames = [
        String(userData?.role || ''),
        ...(Array.isArray(userData?.roles)
          ? userData.roles.map((role: unknown) => {
              if (typeof role === 'string') return role;
              if (role && typeof role === 'object' && 'name' in role) {
                return String((role as { name?: string }).name || '');
              }
              return '';
            })
          : []),
      ].join(' ').toLowerCase();
      const adminUser = !employeeId || roleNames.includes('super admin') || roleNames.includes('admin');
      setIsAdmin(adminUser);

      if (adminUser) {
        const adminRoute = routeFromQuery || localStorage.getItem('distribution_admin_route_filter') || '';
        setAssignedRouteId('');
        setAssignedRouteIds([]);
        if (adminRoute) {
          setSelectedRouteFilter(adminRoute);
        }
      } else if (routeFromQuery) {
        setSelectedRouteFilter(routeFromQuery);
      }
    } catch (error) {
      console.error('Error resolving the signed-in user on customers page:', error);
    }
  };

  const fetchCustomers = async () => {
    try {
      setLoading(true);
      const routeFilterId = selectedRouteFilter.trim();
      const res = await axios.get('/api/distribution/customers', {
        headers: { Authorization: `Bearer ${token}` },
        params: { per_page: 1000, ...(routeFilterId ? { route_id: routeFilterId } : {}) },
      });

      // The server limits sales reps to their allocated routes and adds what each customer owes on open invoices.
      const rows: (Customer & { invoice_outstanding?: number | string | null })[] = res.data?.data?.data || [];
      const list = rows.map((customer) => ({ ...customer, outstanding: Number(customer.invoice_outstanding || 0) }));
      const allocated: string[] | null = Array.isArray(res.data?.allocated_route_ids) ? res.data.allocated_route_ids.map(String) : null;

      setCustomers(list);
      if (allocated && !routeFilterId) {
        setAssignedRouteIds(allocated);
        setAssignedRouteId(allocated[0] || '');
      }
      persistCustomersCache({
        customers: list,
        ...(allocated && !routeFilterId ? { routeIds: allocated, routeId: allocated[0] || '' } : {}),
      });
    } catch (error) {
      console.error('Error fetching customers:', error);
      setCustomers([]);
    } finally {
      setLoading(false);
    }
  };

  const persistCustomersCache = (updates: Partial<CustomersPageCache>) => {
    if (!token || typeof window === 'undefined') return;
    try {
      const key = getCustomersCacheKey(token);
      const previous = JSON.parse(localStorage.getItem(key) || '{}') as Partial<CustomersPageCache>;
      localStorage.setItem(key, JSON.stringify({ ...previous, ...updates, savedAt: Date.now() }));
    } catch {
      // Cache is only an optimization.
    }
  };

  const fetchRoutes = async () => {
    try {
      const res = await axios.get('/api/vehicle-loading/routes', {
        headers: { Authorization: `Bearer ${token}` },
      });
      setRoutes(Array.isArray(res.data) ? res.data : (res.data?.data || []));
      persistCustomersCache({ routes: Array.isArray(res.data) ? res.data : (res.data?.data || []) });
    } catch (error) {
      console.error('Error fetching routes:', error);
      setRoutes([]);
    }
  };

  const resetForm = () => {
    const defaultRouteId = isAdmin
      ? selectedRouteFilter
      : (selectedRouteFilter || assignedRouteIds[0] || assignedRouteId || '');

    setFormData({
      shop_name: '',
      customer_code: generateCustomerCode(),
      owner_name: '',
      phone: '',
      address: '',
      route_id: defaultRouteId,
      outstanding: '',
      status: 'active',
    });
    setLocation(emptyLocation);
    setEditingCustomer(null);
  };

  useEffect(() => {
    if (!isAdmin) return;
    localStorage.setItem('distribution_admin_route_filter', selectedRouteFilter || '');
  }, [isAdmin, selectedRouteFilter]);

  const openCreate = () => {
    resetForm();
    setShowModal(true);
  };

  const openEdit = (customer: Customer) => {
    setEditingCustomer(customer);
    setFormData({
      shop_name: customer.shop_name,
      customer_code: customer.customer_code,
      owner_name: customer.owner_name || '',
      phone: customer.phone || '',
      address: customer.address || '',
      route_id: customer.route_id ? String(customer.route_id) : '',
      outstanding: String(customer.outstanding ?? ''),
      status: customer.status,
    });
    const lat = customer.latitude === null || customer.latitude === undefined || customer.latitude === '' ? null : Number(customer.latitude);
    const lng = customer.longitude === null || customer.longitude === undefined || customer.longitude === '' ? null : Number(customer.longitude);
    setLocation({
      latitude: lat,
      longitude: lng,
      accuracy: customer.location_accuracy ? Number(customer.location_accuracy) : null,
      source: customer.location_source ?? (lat !== null ? 'manual' : null),
    });
    setShowModal(true);
  };

  const routeLabel = useMemo(() => {
    if (assignedRouteIds.length > 0) {
      if (assignedRouteIds.length === 1) {
        const selectedRoute = routes.find((route) => String(route.id) === assignedRouteIds[0]);
        if (!selectedRoute) return `Route #${assignedRouteIds[0]}`;
        return `${selectedRoute.name} (${selectedRoute.origin} → ${selectedRoute.destination})`;
      }
      return `${assignedRouteIds.length} routes allocated`;
    }

    if (!assignedRouteId) return '';
    const selectedRoute = routes.find((route) => String(route.id) === assignedRouteId);
    if (!selectedRoute) return `Route #${assignedRouteId}`;
    return `${selectedRoute.name} (${selectedRoute.origin} → ${selectedRoute.destination})`;
  }, [routes, assignedRouteId, assignedRouteIds]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      if (editingCustomer) {
        await axios.put(`/api/distribution/customers/${editingCustomer.id}`, {
          ...formData,
          route_id: formData.route_id ? Number(formData.route_id) : null,
          outstanding: Number(formData.outstanding || 0),
          latitude: location.latitude,
          longitude: location.longitude,
          location_accuracy: location.accuracy,
          location_source: location.source,
        }, {
          headers: { Authorization: `Bearer ${token}` }
        });
      } else {
        await axios.post('/api/distribution/customers', {
          ...formData,
          route_id: formData.route_id ? Number(formData.route_id) : null,
          outstanding: Number(formData.outstanding || 0),
          latitude: location.latitude,
          longitude: location.longitude,
          location_accuracy: location.accuracy,
          location_source: location.source,
        }, {
          headers: { Authorization: `Bearer ${token}` }
        });
      }
      setShowModal(false);
      resetForm();
      fetchCustomers();
    } catch (error: unknown) {
      const message =
        typeof error === 'object' &&
        error !== null &&
        'response' in error &&
        (error as { response?: { data?: { message?: string } } }).response?.data?.message
          ? String((error as { response?: { data?: { message?: string } } }).response?.data?.message)
          : 'Failed to save customer';
      alert(message);
    } finally {
      setSaving(false);
    }
  };

  const deleteCustomer = async (customer: Customer) => {
    if (!confirm(`Delete customer ${customer.shop_name}?`)) {
      return;
    }

    try {
      await axios.delete(`/api/distribution/customers/${customer.id}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      fetchCustomers();
    } catch {
      alert('Failed to delete customer');
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <PageSkeleton />
      </div>
    );
  }

  return (
    <div className="text-stone-900">

      <div className="w-full">

        {isWidgetVisible('distribution-customers-hero-card') && <div className="mb-5 flex flex-col gap-3 border-b border-stone-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-stone-900">Customers</h2>
            <p className="mt-0.5 text-sm text-stone-500">
              Shops on your routes, with what each one owes.
            </p>
            {!isAdmin && assignedRouteId && (
              <p className="mt-1 text-sm text-stone-600">Route: {routeLabel}</p>
            )}
          </div>
          {isWidgetVisible('distribution-customers-hero-action-buttons') && <div className="flex flex-wrap gap-2">
            <button
              onClick={openCreate}
              className="rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-700"
            >
              Add Customer
            </button>
            {!widgetControlsLocked && <button type="button" onClick={() => stageWidgetVisibilityChange('distribution-customers-hero-action-buttons', false)} className="rounded-md border border-stone-300 bg-white px-2 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-100">✕</button>}
          </div>}
          {!widgetControlsLocked && <button type="button" onClick={() => stageWidgetVisibilityChange('distribution-customers-hero-card', false)} className="w-fit rounded-md border border-stone-300 bg-white px-2 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-100">✕</button>}
        </div>}

        {isWidgetVisible('distribution-customers-filters-card') && <div className="mb-4 rounded-lg border border-stone-200 bg-white p-3 sm:p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
            <h2 className="text-sm font-semibold text-stone-700">Advanced Search</h2>
            <p className="text-xs text-stone-500">Search by shop/code/contact and filter by status and outstanding amount.</p>
            </div>
            {!widgetControlsLocked && <button type="button" onClick={() => stageWidgetVisibilityChange('distribution-customers-filters-card', false)} className="rounded-md border border-stone-300 bg-white px-2 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-100">✕</button>}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-7 gap-3 sm:gap-4 items-end">
            <div className="md:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-stone-500">Search</label>
              <input
                type="text"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Shop, code, owner, phone, address"
                className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-2.5 text-sm text-stone-900 transition placeholder:text-stone-400 focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-stone-200"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-500">Route</label>
              <select
                value={selectedRouteFilter}
                onChange={(e) => setSelectedRouteFilter(e.target.value)}
                className="w-full rounded-lg border border-stone-200 bg-white px-3 py-2.5 text-sm text-stone-900 transition focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-stone-200"
              >
                <option value="">{isAdmin ? 'All Routes' : 'All Allocated Routes'}</option>
                {routeFilterOptions.map((route) => (
                  <option key={route.id} value={String(route.id)}>
                    {route.name} ({route.origin} → {route.destination})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-500">Status</label>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
                className="w-full rounded-lg border border-stone-200 bg-white px-3 py-2.5 text-sm text-stone-900 transition focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-stone-200"
              >
                <option value="all">All</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-500">Outstanding</label>
              <select
                value={outstandingFilter}
                onChange={(e) => setOutstandingFilter(e.target.value as 'all' | 'with_due' | 'zero_due')}
                className="w-full rounded-lg border border-stone-200 bg-white px-3 py-2.5 text-sm text-stone-900 transition focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-stone-200"
              >
                <option value="all">All</option>
                <option value="with_due">With Due</option>
                <option value="zero_due">Zero Due</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-500">Min Outstanding</label>
              <input
                type="number"
                step="0.01"
                value={minOutstanding}
                onChange={(e) => setMinOutstanding(e.target.value)}
                placeholder="0.00"
                className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-900 transition focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-stone-200"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-500">Max Outstanding</label>
              <input
                type="number"
                step="0.01"
                value={maxOutstanding}
                onChange={(e) => setMaxOutstanding(e.target.value)}
                placeholder="0.00"
                className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-900 transition focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-stone-200"
              />
            </div>
          </div>
          <div className="mt-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <p className="text-xs text-stone-500">Matched {filteredCustomers.length} of {customers.length} customer(s).</p>
            <button
              type="button"
              onClick={() => {
                setSearchText('');
                setSelectedRouteFilter('');
                setStatusFilter('all');
                setOutstandingFilter('all');
                setMinOutstanding('');
                setMaxOutstanding('');
              }}
              className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 transition hover:bg-stone-100"
            >
              Reset Filters
            </button>
          </div>
        </div>}

        {isWidgetVisible('distribution-customers-table-card') && <div className="overflow-hidden rounded-lg border border-stone-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 px-5 py-4">
            <h2 className="text-lg font-semibold text-stone-900">Shops Table</h2>
            <div className="flex items-center gap-2"><div className="text-sm text-stone-600">Showing {rowStart} to {rowEnd} of {filteredCustomers.length}</div>{!widgetControlsLocked && <button type="button" onClick={() => stageWidgetVisibilityChange('distribution-customers-table-card', false)} className="rounded-md border border-stone-300 bg-white px-2 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-100">✕</button>}</div>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-stone-200">
              {isWidgetVisible('distribution-customers-table-headings') && <thead className="bg-stone-100">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">Shop Name</th>
                  <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">Code</th>
                  <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">Owner</th>
                  <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">Phone</th>
                  <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">Route</th>
                  <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">Location</th>
                  <th className="px-6 py-3 text-right text-xs font-semibold text-stone-500">Outstanding</th>
                  <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">Status</th>
                  <th className="px-6 py-3 text-right text-xs font-semibold text-stone-500">Actions</th>
                </tr>
              </thead>}
              <tbody className="bg-white divide-y divide-stone-100">
                {filteredCustomers.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-6 py-10 text-center text-sm text-stone-500">No customers found.</td>
                  </tr>
                ) : (
                  pagedCustomers.map((customer) => (
                    <tr key={customer.id} className="transition hover:bg-stone-50">
                      <td className="px-6 py-4 whitespace-nowrap text-sm font-semibold text-stone-900">{customer.shop_name}</td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-stone-700">{customer.customer_code}</td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-stone-700">{customer.owner_name || '-'}</td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-stone-700">{customer.phone || '-'}</td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-stone-700">{customer.route?.name || '-'}</td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm">
                        {customer.latitude !== null && customer.latitude !== undefined && customer.longitude !== null && customer.longitude !== undefined ? (
                          <a href={mapsLink(Number(customer.latitude), Number(customer.longitude))} target="_blank" rel="noreferrer" className="text-stone-700 underline hover:text-stone-900">
                            View on map
                          </a>
                        ) : (
                          <span className="text-stone-400">Not set</span>
                        )}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-stone-700 text-right">{Number(customer.outstanding || 0).toFixed(2)}</td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium capitalize ${
                          customer.status === 'active' ? 'border border-emerald-200 bg-emerald-100 text-emerald-700' : 'border border-stone-200 bg-stone-100 text-stone-700'
                        }`}>
                          {customer.status}
                        </span>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                        {isWidgetVisible('distribution-customers-row-action-buttons') && (
                        <div className="flex justify-end gap-2">
                          <button
                            onClick={() => openEdit(customer)}
                            className="rounded-lg border border-stone-200 bg-stone-50 px-3 py-1.5 text-sm font-semibold text-stone-700 transition hover:bg-stone-100"
                          >
                            Edit
                          </button>
                          <button
                            onClick={() => deleteCustomer(customer)}
                            className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-sm font-semibold text-rose-700 transition hover:bg-rose-100"
                          >
                            Delete
                          </button>
                        </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {filteredCustomers.length > 0 && isWidgetVisible('distribution-customers-pagination-controls') && (
            <div className="flex flex-col gap-3 border-t border-stone-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-sm text-stone-600">Page {currentPage} of {totalPages}</div>
              <div className="inline-flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                  className="rounded-lg border border-stone-200 px-3 py-1.5 text-sm text-stone-700 transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Previous
                </button>

                {visiblePages.map((pageNo) => (
                  <button
                    key={pageNo}
                    type="button"
                    onClick={() => setCurrentPage(pageNo)}
                    className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                      currentPage === pageNo
                        ? 'bg-stone-900 text-white'
                        : 'border border-stone-200 text-stone-700 hover:bg-stone-50'
                    }`}
                  >
                    {pageNo}
                  </button>
                ))}

                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage === totalPages}
                  className="rounded-lg border border-stone-200 px-3 py-1.5 text-sm text-stone-700 transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>}
      </div>

      {isWidgetVisible('distribution-customers-form-modal-pane') && showModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-stone-900/50 px-3 py-6 sm:px-4">
          <div className="relative mx-auto w-full max-w-3xl rounded-lg border border-stone-200 bg-white p-5 sm:p-6">
            <div className="mb-5 flex flex-col gap-3 border-b border-stone-200 pb-4 sm:flex-row sm:items-start sm:justify-between">
              {isWidgetVisible('distribution-customers-form-modal-heading') && <div>
                <h3 className="text-lg font-semibold text-stone-900">
                  {editingCustomer ? 'Edit customer' : 'New customer'}
                </h3>
                <p className="mt-1 text-sm text-stone-600">
                  Shop details, route and where the shop is.
                </p>
              </div>}
            </div>

            <form onSubmit={handleSave} className="space-y-5">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-stone-500">Shop Name</label>
                  <input
                    type="text"
                    value={formData.shop_name}
                    onChange={(e) => setFormData({ ...formData, shop_name: e.target.value })}
                    className="w-full rounded-lg border border-emerald-200 bg-white px-3.5 py-2.5 text-sm text-stone-900 transition placeholder:text-stone-400 focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-stone-200"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-stone-500">Customer Code</label>
                  <input
                    type="text"
                    value={formData.customer_code}
                    onChange={(e) => setFormData({ ...formData, customer_code: e.target.value })}
                    className="w-full rounded-lg border border-stone-200 bg-white px-3.5 py-2.5 text-sm text-stone-900 transition focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-stone-200"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-stone-500">Owner Name</label>
                  <input
                    type="text"
                    value={formData.owner_name}
                    onChange={(e) => setFormData({ ...formData, owner_name: e.target.value })}
                    className="w-full rounded-lg border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 transition focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-stone-200"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-stone-500">Phone</label>
                  <input
                    type="text"
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    className="w-full rounded-lg border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 transition focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-stone-200"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-stone-500">Route</label>
                  <select
                    value={formData.route_id}
                    onChange={(e) => setFormData({ ...formData, route_id: e.target.value })}
                    className="w-full rounded-lg border border-stone-200 bg-white px-3.5 py-2.5 text-sm text-stone-900 transition focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-stone-200"
                  >
                    <option value="">Select Route</option>
                    {modalRouteOptions.map((route) => (
                      <option key={route.id} value={route.id}>{route.name} ({route.origin}{' -> '}{route.destination})</option>
                    ))}
                  </select>
                  {!isAdmin && modalRouteOptions.length > 0 && (
                    <p className="mt-1 text-xs font-medium text-emerald-700">Routes are loaded from your allocated load routes. You can select any allocated route.</p>
                  )}
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-stone-500">Status</label>
                  <select
                    value={formData.status}
                    onChange={(e) => setFormData({ ...formData, status: e.target.value as 'active' | 'inactive' })}
                    className="w-full rounded-lg border border-stone-200 bg-white px-3.5 py-2.5 text-sm text-stone-900 transition focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-stone-200"
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-stone-500">Outstanding</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={formData.outstanding}
                    onChange={(e) => setFormData({ ...formData, outstanding: e.target.value })}
                    className="w-full rounded-lg border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 transition placeholder:text-stone-400 focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-stone-200"
                    placeholder="0.00"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-stone-500">Address</label>
                <textarea
                  value={formData.address}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                  className="w-full rounded-lg border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 transition placeholder:text-stone-400 focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-stone-200"
                  rows={3}
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-stone-500">Shop location</label>
                <LocationPicker value={location} onChange={setLocation} />
              </div>

              {isWidgetVisible('distribution-customers-form-modal-action-buttons') && <div className="flex flex-col-reverse gap-2 border-t border-stone-200 pt-4 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setShowModal(false);
                    resetForm();
                  }}
                  className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-stone-700 transition hover:bg-stone-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg border border-transparent bg-stone-900 hover:bg-stone-700 px-4 py-2 text-sm font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {saving ? 'Saving…' : editingCustomer ? 'Save changes' : 'Add customer'}
                </button>
              </div>}
            </form>
          </div>
        </div>
      )}

      {showSuperAdminConfirmModal && <div className="fixed inset-0 z-[60] flex items-center justify-center bg-stone-900/50 p-4"><div className="w-full max-w-lg rounded-lg bg-white"><div className="border-b border-stone-200 px-5 py-4"><h3 className="text-base font-semibold text-stone-900">{superAdminModalMode === 'unlock' ? 'Unlock Widget Controls' : superAdminModalMode === 'restore' ? 'Restore Hidden Widgets' : 'Fix Widget Visibility'}</h3></div><div className="space-y-4 px-5 py-4"><div className="grid gap-3 md:grid-cols-2"><input type="email" value={superAdminEmail} onChange={(e) => setSuperAdminEmail(e.target.value)} placeholder="Super Admin Email" className="rounded-lg border border-stone-300 p-2 text-sm text-stone-900" /><input type="password" value={superAdminPassword} onChange={(e) => setSuperAdminPassword(e.target.value)} placeholder="Super Admin Password" className="rounded-lg border border-stone-300 p-2 text-sm text-stone-900" /></div>{superAdminModalMode === 'restore' && restoreWidgetListVisible && <div className="max-h-48 space-y-2 overflow-y-auto rounded-lg border border-stone-200 p-3">{customerWidgetItems.filter((item) => widgetVisibility[item.id] === false).map((item) => <div key={item.id} className="flex items-center justify-between gap-2 rounded-md border border-stone-200 px-3 py-2"><span className="text-sm text-stone-700">{item.name}</span><button type="button" onClick={() => restoreHiddenWidgetOneByOne(item.id)} disabled={restoreWidgetLoadingKey === item.id} className="rounded-lg bg-stone-900 px-3 py-1 text-xs font-semibold text-white disabled:opacity-60">{restoreWidgetLoadingKey === item.id ? 'Restoring...' : 'Restore'}</button></div>)}</div>}</div><div className="flex flex-wrap items-center justify-end gap-2 border-t border-stone-200 px-5 py-4"><button type="button" onClick={rollbackPendingWidgetChanges} className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50" disabled={superAdminConfirmLoading}>Cancel</button>{superAdminModalMode === 'restore' && <button type="button" onClick={showRestoreWidgetList} className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50" disabled={superAdminConfirmLoading}>Show Hidden Widgets</button>}<button type="button" onClick={superAdminModalMode === 'unlock' ? unlockWidgetControls : applyWidgetVisibilityChanges} className="rounded-lg bg-stone-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" disabled={superAdminConfirmLoading}>{superAdminConfirmLoading ? 'Processing...' : superAdminModalMode === 'unlock' ? 'Unlock Widgets' : superAdminModalMode === 'restore' ? 'Confirm Restore' : 'Confirm and Fix'}</button></div></div></div>}
    </div>
  );
}
