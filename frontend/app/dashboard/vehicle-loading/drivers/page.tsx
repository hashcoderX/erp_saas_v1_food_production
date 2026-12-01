'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import axios from '@/lib/http';

type DriverStatus = 'active' | 'inactive' | 'suspended';
type LicenseType = 'light' | 'heavy' | 'special';
type SuperAdminModalMode = 'apply' | 'restore' | 'unlock';
type WidgetVisibilityChange = { widget_key: string; is_visible: boolean };

type Driver = {
  id: number;
  name: string;
  employee_id: string;
  license_number: string;
  license_type: LicenseType;
  license_expiry: string;
  phone: string;
  email: string;
  status: DriverStatus;
  experience_years: number;
  emergency_contact: string;
  emergency_phone: string;
  department?: string;
  designation?: string;
};

const PAGE_SIZE = 10;
const vehicleLoadingDriversWidgetItems = [
  { id: 'vehicle-loading-drivers-hero-card', name: 'Vehicle Loading Drivers Hero Card' },
  { id: 'vehicle-loading-drivers-message-banner', name: 'Vehicle Loading Drivers Message Banner' },
  { id: 'vehicle-loading-drivers-filters-card', name: 'Vehicle Loading Drivers Filters Card' },
  { id: 'vehicle-loading-drivers-table-card', name: 'Vehicle Loading Drivers Table Card' },
  { id: 'vehicle-loading-drivers-summary-cards', name: 'Vehicle Loading Drivers Summary Cards' },
];

export default function DriversPage() {
  const [token, setToken] = useState('');
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | DriverStatus>('all');
  const [currentPage, setCurrentPage] = useState(1);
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
  const router = useRouter();
  const isWidgetVisible = (widgetKey: string) => widgetVisibility[widgetKey] !== false;
  const hiddenWidgetCount = vehicleLoadingDriversWidgetItems.filter((item) => widgetVisibility[item.id] === false).length;

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken || storedToken === 'undefined' || storedToken === 'null') {
      router.push('/');
      return;
    }

    setToken(storedToken);
  }, [router]);

  useEffect(() => {
    if (!token) return;

    const load = async () => {
      await fetchDrivers(token);
      await fetchWidgetVisibility(token);
    };

    load();
  }, [token]);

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

  const showRestoreWidgetList = () => {
    const hiddenKeys = vehicleLoadingDriversWidgetItems.map((item) => item.id).filter((key) => widgetVisibility[key] === false);
    if (!hiddenKeys.length) return;
    openSuperAdminConfirmation(hiddenKeys.map((key) => ({ widget_key: key, is_visible: true })), 'restore');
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
        lock_widget_controls: false,
      }, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
      setWidgetVisibility((prev) => ({ ...prev, [widgetKey]: true }));
    } finally {
      setRestoreWidgetLoadingKey(null);
    }
  };

  const openUnlockWidgetsAfterFix = () => openSuperAdminConfirmation([], 'unlock');

  const unlockWidgetControls = async () => {
    if (!token || !superAdminEmail.trim() || !superAdminPassword) return;
    const fallbackWidgetKey = vehicleLoadingDriversWidgetItems[0]?.id || 'vehicle-loading-drivers-hero-card';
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

  const fetchDrivers = async (authToken: string) => {
    try {
      setLoading(true);
      setMessage('');

      const response = await axios.get('/api/hr/employees', {
        headers: { Authorization: `Bearer ${authToken}` },
        params: { per_page: 1000 },
        validateStatus: () => true,
      });

      if (response.status === 401) {
        localStorage.removeItem('token');
        router.push('/');
        return;
      }

      if (response.status >= 400) {
        setDrivers([]);
        setMessage(response.data?.message || 'Failed to load drivers.');
        return;
      }

      const payload = response.data;
      const employees: unknown[] = Array.isArray(payload)
        ? payload
        : (payload?.data?.data || payload?.data || []);

      const hasDriverRole = (text: string): boolean => {
        const normalized = text.toLowerCase();
        if (!normalized.includes('driver')) return false;

        const excludedTerms = ['helper', 'assistant', 'attendant', 'loader', 'clerk'];
        return !excludedTerms.some((term) => normalized.includes(term));
      };

      const driverCandidates = employees.filter((emp) => {
        const employee = emp as Record<string, unknown>;
        const designation = employee.designation && typeof employee.designation === 'object'
          ? (employee.designation as Record<string, unknown>)
          : null;
        const designationName = String(designation?.name || employee.designation_name || employee.designation || '').trim();
        const positionName = String(employee.position || employee.job_title || employee.title || '').trim();
        const roleNames = Array.isArray(employee.roles)
          ? employee.roles.map((role) => {
            if (typeof role === 'string') return role;
            if (role && typeof role === 'object' && 'name' in role) return String((role as { name?: unknown }).name || '');
            return '';
          }).join(' ')
          : String(employee.role || '');

        return [designationName, positionName, roleNames].some((value) => hasDriverRole(value));
      });

      const normalized: Driver[] = driverCandidates
        .map((emp) => {
          const employee = emp as Record<string, unknown>;
          const employeeDepartment = employee.department && typeof employee.department === 'object'
            ? (employee.department as Record<string, unknown>)
            : null;
          const employeeDesignation = employee.designation && typeof employee.designation === 'object'
            ? (employee.designation as Record<string, unknown>)
            : null;
          const firstName = String(employee.first_name || '').trim();
          const lastName = String(employee.last_name || '').trim();
          const displayName = `${firstName} ${lastName}`.trim() || String(employee.name || 'Unknown Driver');

          const rawStatus = String(employee.status || '').toLowerCase();
          const status: DriverStatus = rawStatus === 'suspended'
            ? 'suspended'
            : rawStatus === 'active'
              ? 'active'
              : 'inactive';

          const rawLicenseType = String(employee.license_type || '').toLowerCase();
          const licenseType: LicenseType = rawLicenseType === 'light' || rawLicenseType === 'special'
            ? rawLicenseType
            : 'heavy';

          return {
            id: Number(employee.id || 0),
            name: displayName,
            employee_id: String(employee.employee_id || employee.employee_code || '-'),
            license_number: String(employee.driving_license || employee.license_number || '-'),
            license_type: licenseType,
            license_expiry: String(employee.license_expiry || ''),
            phone: String(employee.phone || employee.mobile || '-'),
            email: String(employee.email || '-'),
            status,
            experience_years: Number(employee.experience_years || 0),
            emergency_contact: String(employee.emergency_contact || '-'),
            emergency_phone: String(employee.emergency_phone || '-'),
            department: String(employeeDepartment?.name || employee.department_name || '-'),
            designation: String(employeeDesignation?.name || employee.designation_name || '-'),
          };
        })
        .filter((driver) => driver.id > 0);

      setDrivers(normalized);
    } catch (error) {
      console.error('Error fetching drivers:', error);
      setDrivers([]);
      setMessage('Unable to load drivers right now.');
    } finally {
      setLoading(false);
    }
  };

  const filteredDrivers = useMemo(() => {
    return drivers.filter((driver) => {
      const searchText = `${driver.name} ${driver.employee_id} ${driver.license_number} ${driver.phone}`.toLowerCase();
      const matchesSearch = searchText.includes(searchTerm.toLowerCase());
      const matchesStatus = statusFilter === 'all' || driver.status === statusFilter;
      return matchesSearch && matchesStatus;
    });
  }, [drivers, searchTerm, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredDrivers.length / PAGE_SIZE));

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, statusFilter]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const paginatedDrivers = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return filteredDrivers.slice(start, start + PAGE_SIZE);
  }, [filteredDrivers, currentPage]);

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

  const rowStart = filteredDrivers.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1;
  const rowEnd = Math.min(currentPage * PAGE_SIZE, filteredDrivers.length);

  const isLicenseExpired = (value: string): boolean => {
    if (!value) return false;
    const date = new Date(value);
    return Number.isFinite(date.getTime()) && date < new Date();
  };

  const activeCount = drivers.filter((driver) => driver.status === 'active').length;

  const expiringSoonCount = drivers.filter((driver) => {
    if (!driver.license_expiry) return false;
    const expiryDate = new Date(driver.license_expiry);
    if (!Number.isFinite(expiryDate.getTime())) return false;
    const daysUntilExpiry = Math.ceil((expiryDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
    return daysUntilExpiry > 0 && daysUntilExpiry <= 30;
  }).length;

  const expiredCount = drivers.filter((driver) => isLicenseExpired(driver.license_expiry)).length;

  const averageExperience = drivers.length
    ? Math.round(drivers.reduce((sum, driver) => sum + Number(driver.experience_years || 0), 0) / drivers.length)
    : 0;

  const getStatusClass = (status: DriverStatus): string => {
    if (status === 'active') return 'border border-emerald-200 bg-emerald-100 text-emerald-700';
    if (status === 'suspended') return 'border border-rose-200 bg-rose-100 text-rose-700';
    return 'border border-stone-200 bg-stone-100 text-stone-700';
  };

  const getLicenseTypeClass = (type: LicenseType): string => {
    if (type === 'light') return 'border border-cyan-200 bg-cyan-100 text-cyan-700';
    if (type === 'special') return 'border border-indigo-200 bg-indigo-100 text-indigo-700';
    return 'border border-amber-200 bg-amber-100 text-amber-700';
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <PageSkeleton />
      </div>
    );
  }

  return (
    <div className="relative space-y-6">
      {isWidgetVisible('vehicle-loading-drivers-hero-card') && <section className="page-enter">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-stone-900">Drivers</h2>
            <p className="mt-1 text-sm text-stone-600">Live drivers synced from HR employees with transport-related roles.</p>
          </div>
          <div className="rounded-full border border-cyan-200 bg-cyan-50 px-4 py-2 text-xs font-semibold text-cyan-700">
            HR Linked
          </div>
        </div>
        {!widgetControlsLocked && <div className="mt-3"><button type="button" onClick={() => stageWidgetVisibilityChange('vehicle-loading-drivers-hero-card', false)} className="rounded-md px-1.5 py-0.5 text-sm text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Hide" title="Hide">×</button></div>}
      </section>}

      {isWidgetVisible('vehicle-loading-drivers-message-banner') && message && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">{message}</div>
      )}
      {!widgetControlsLocked && isWidgetVisible('vehicle-loading-drivers-message-banner') && message && <button type="button" onClick={() => stageWidgetVisibilityChange('vehicle-loading-drivers-message-banner', false)} className="w-fit rounded-md px-1.5 py-0.5 text-sm text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Hide" title="Hide">×</button>}

      {isWidgetVisible('vehicle-loading-drivers-filters-card') && <section className="rounded-lg border border-stone-200 bg-white p-5">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-[1fr_220px]">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-stone-500">Search Drivers</label>
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search by name, employee ID, license, or phone"
              className="w-full rounded-md border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 placeholder:text-stone-400 transition focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-stone-500">Status Filter</label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | DriverStatus)}
              className="w-full rounded-md border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 transition focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
            >
              <option value="all">All Status</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
              <option value="suspended">Suspended</option>
            </select>
          </div>
        </div>
        {!widgetControlsLocked && <div className="mt-3"><button type="button" onClick={() => stageWidgetVisibilityChange('vehicle-loading-drivers-filters-card', false)} className="rounded-md px-1.5 py-0.5 text-sm text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Hide" title="Hide">×</button></div>}
      </section>}

      {isWidgetVisible('vehicle-loading-drivers-table-card') && <section className="overflow-hidden rounded-lg border border-stone-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200/80 px-5 py-4">
          <h2 className="text-lg font-semibold text-stone-900">Drivers Table</h2>
          <div className="text-sm text-stone-600">Showing {rowStart} to {rowEnd} of {filteredDrivers.length}</div>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-stone-200">
            <thead className="bg-stone-100/80">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">Driver Info</th>
                <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">Employee ID</th>
                <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">License Details</th>
                <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">Department</th>
                <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">Status</th>
                <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">Contact</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 bg-white">
              {paginatedDrivers.map((driver) => (
                <tr key={driver.id} className="transition hover:bg-emerald-50/35">
                  <td className="whitespace-nowrap px-6 py-4">
                    <div className="flex items-center">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-xs font-semibold text-emerald-700">
                        DR
                      </div>
                      <div className="ml-4">
                        <div className="text-sm font-semibold text-stone-900">{driver.name}</div>
                        <div className="text-xs text-stone-500">{driver.designation || '-'}</div>
                      </div>
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-6 py-4 text-sm font-medium text-stone-900">{driver.employee_id}</td>
                  <td className="whitespace-nowrap px-6 py-4">
                    <div className="text-sm text-stone-900">{driver.license_number}</div>
                    <div className="mt-1 flex items-center gap-2">
                      <span className={`rounded-full px-2 py-1 text-xs font-semibold capitalize ${getLicenseTypeClass(driver.license_type)}`}>
                        {driver.license_type}
                      </span>
                      <span className={`text-xs ${isLicenseExpired(driver.license_expiry) ? 'font-semibold text-rose-600' : 'text-stone-500'}`}>
                        Exp: {driver.license_expiry ? new Date(driver.license_expiry).toLocaleDateString() : '-'}
                      </span>
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-6 py-4 text-sm text-stone-600">
                    <div>{driver.department || '-'}</div>
                    <div className="text-xs text-stone-400">{Number(driver.experience_years || 0)} yrs exp</div>
                  </td>
                  <td className="whitespace-nowrap px-6 py-4">
                    <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${getStatusClass(driver.status)}`}>
                      {driver.status}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-6 py-4 text-sm text-stone-600">
                    <div>{driver.phone || '-'}</div>
                    <div className="text-xs text-stone-400">{driver.email || '-'}</div>
                  </td>
                </tr>
              ))}

              {paginatedDrivers.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-6 py-10 text-center">
                    <div className="text-base font-medium text-stone-800">No Drivers Found</div>
                    <p className="mt-1 text-sm text-stone-500">
                      {searchTerm || statusFilter !== 'all'
                        ? 'Try adjusting your search or filter criteria.'
                        : 'No drivers are currently assigned to transport or logistics roles.'}
                    </p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-col gap-3 border-t border-stone-200/80 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-sm text-stone-600">Page {currentPage} of {totalPages}</div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCurrentPage((prev) => Math.max(prev - 1, 1))}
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
                    ? 'bg-emerald-600 text-white'
                    : 'border border-stone-200 text-stone-700 hover:bg-stone-50'
                }`}
              >
                {pageNo}
              </button>
            ))}

            <button
              type="button"
              onClick={() => setCurrentPage((prev) => Math.min(prev + 1, totalPages))}
              disabled={currentPage === totalPages}
              className="rounded-lg border border-stone-200 px-3 py-1.5 text-sm text-stone-700 transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Next
            </button>
          </div>
        </div>
        {!widgetControlsLocked && <div className="px-5 pb-4"><button type="button" onClick={() => stageWidgetVisibilityChange('vehicle-loading-drivers-table-card', false)} className="rounded-md px-1.5 py-0.5 text-sm text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Hide" title="Hide">×</button></div>}
      </section>}

      {isWidgetVisible('vehicle-loading-drivers-summary-cards') && <section className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-lg border border-stone-200 bg-white p-5 shadow-sm">
          <p className="text-xs text-stone-500">Active Drivers</p>
          <p className="mt-2 text-3xl font-bold text-stone-900">{activeCount}</p>
        </div>

        <div className="rounded-lg border border-stone-200 bg-white p-5 shadow-sm">
          <p className="text-xs text-stone-500">License Expiring Soon</p>
          <p className="mt-2 text-3xl font-bold text-stone-900">{expiringSoonCount}</p>
        </div>

        <div className="rounded-lg border border-stone-200 bg-white p-5 shadow-sm">
          <p className="text-xs text-stone-500">Expired Licenses</p>
          <p className="mt-2 text-3xl font-bold text-stone-900">{expiredCount}</p>
        </div>

        <div className="rounded-lg border border-stone-200 bg-white p-5 shadow-sm">
          <p className="text-xs text-stone-500">Avg Experience</p>
          <p className="mt-2 text-3xl font-bold text-stone-900">{averageExperience} yrs</p>
        </div>
        {!widgetControlsLocked && <div className="md:col-span-2 xl:col-span-4"><button type="button" onClick={() => stageWidgetVisibilityChange('vehicle-loading-drivers-summary-cards', false)} className="rounded-md px-1.5 py-0.5 text-sm text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Hide" title="Hide">×</button></div>}
      </section>}

      {showSuperAdminConfirmModal && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-stone-900/50 p-4"><div className="w-full max-w-lg rounded-xl bg-white shadow-xl"><div className="border-b border-stone-200 px-5 py-4"><h3 className="text-base font-semibold text-stone-900">{superAdminModalMode === 'unlock' ? 'Unlock Widget Controls' : superAdminModalMode === 'restore' ? 'Restore Hidden Widgets' : 'Fix Widget Visibility'}</h3></div><div className="space-y-4 px-5 py-4"><div className="grid gap-3 md:grid-cols-2"><input type="email" value={superAdminEmail} onChange={(e) => setSuperAdminEmail(e.target.value)} placeholder="Super Admin Email" className="rounded-lg border border-stone-300 p-2 text-sm text-stone-900" /><input type="password" value={superAdminPassword} onChange={(e) => setSuperAdminPassword(e.target.value)} placeholder="Super Admin Password" className="rounded-lg border border-stone-300 p-2 text-sm text-stone-900" /></div>{superAdminModalMode === 'restore' && restoreWidgetListVisible && <div className="max-h-48 space-y-2 overflow-y-auto rounded-lg border border-stone-200 p-3">{vehicleLoadingDriversWidgetItems.filter((item) => widgetVisibility[item.id] === false).map((item) => <div key={item.id} className="flex items-center justify-between gap-2 rounded-md border border-stone-200 px-3 py-2"><span className="text-sm text-stone-700">{item.name}</span><button type="button" onClick={() => restoreHiddenWidgetOneByOne(item.id)} disabled={restoreWidgetLoadingKey === item.id} className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white disabled:opacity-60">{restoreWidgetLoadingKey === item.id ? 'Restoring...' : 'Restore'}</button></div>)}</div>}</div><div className="flex flex-wrap items-center justify-end gap-2 border-t border-stone-200 px-5 py-4"><button type="button" onClick={rollbackPendingWidgetChanges} className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50" disabled={superAdminConfirmLoading}>Cancel</button>{superAdminModalMode === 'restore' && <button type="button" onClick={showRestoreWidgetList} className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50" disabled={superAdminConfirmLoading}>Show Hidden Widgets</button>}<button type="button" onClick={superAdminModalMode === 'unlock' ? unlockWidgetControls : applyWidgetVisibilityChanges} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" disabled={superAdminConfirmLoading}>{superAdminConfirmLoading ? 'Processing...' : superAdminModalMode === 'unlock' ? 'Unlock Widgets' : superAdminModalMode === 'restore' ? 'Confirm Restore' : 'Confirm and Fix'}</button></div></div></div>}
    </div>
  );
}
