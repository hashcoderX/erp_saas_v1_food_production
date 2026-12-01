'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { createApiClient } from '@/lib/apiClient';
import { clearOfflineSession } from '@/lib/offlineSession';
import { syncDistributionOfflineQueues } from '@/lib/distributionSync';
import CompanySetupModal from './_components/CompanySetupModal';

type DashboardModule = {
  id: string;
  name: string;
  icon: string;
  color: string;
  bgColor: string;
  path?: string;
  comingSoon?: boolean;
  adminOnly?: boolean;
  accessKeywords: string[];
  description?: string;
};

type SalesTargetPreview = {
  id: number;
  period_key?: string;
  target_amount?: number | string;
  achieved_amount?: number | string;
  target_quantity?: number | string;
  achieved_quantity?: number | string;
};

type DashboardAccessCache = {
  savedAt: number;
  userRoles: string[];
  userPermissions: string[];
  isAdminUser: boolean;
  isSalesRefUser: boolean;
  userDisplayName?: string;
  userDisplayId?: string;
  widgetVisibility: Record<string, boolean>;
  widgetControlsLocked: boolean;
};

type SalesTargetCache = {
  savedAt: number;
  rows: SalesTargetPreview[];
};

type CompanyRow = {
  id?: number;
  name?: string;
};

type WidgetVisibilityChange = {
  widget_key: string;
  is_visible: boolean;
};

type SuperAdminModalMode = 'apply' | 'restore' | 'unlock';

type NetworkStrength = 'critical' | 'normal' | 'good';

type BrowserConnectionInfo = {
  effectiveType?: string;
  downlink?: number;
  rtt?: number;
  addEventListener?: (type: 'change', listener: () => void) => void;
  removeEventListener?: (type: 'change', listener: () => void) => void;
};

type UiAlertModalState = {
  open: boolean;
  title: string;
  message: string;
};

const DASHBOARD_RECENT_ROUTES_KEY = 'dashboard_recent_routes_v1';
const DASHBOARD_RECENT_ROUTES_MAX = 8;
const DASHBOARD_ACCESS_CACHE_PREFIX = 'dashboard_access_cache_';
const DASHBOARD_ACCESS_CACHE_MAX_ROLES = 40;
const DASHBOARD_ACCESS_CACHE_MAX_PERMISSIONS = 220;
const SIDEBAR_WIDGET_VISIBILITY_CACHE_KEY = 'dashboard_sidebar_widget_visibility_v1';
const SIDEBAR_WIDGET_CONTROLS_LOCKED_KEY = 'dashboard_widget_controls_locked_v1';
const SIDEBAR_WIDGET_STATE_CHANGED_EVENT = 'dashboard-widget-controls-updated';

const getConnectionStrength = (connection?: BrowserConnectionInfo | null): NetworkStrength => {
  if (!connection) return 'normal';

  const effectiveType = String(connection.effectiveType || '').toLowerCase();
  const downlink = Number(connection.downlink ?? 0);
  const rtt = Number(connection.rtt ?? 0);

  if (effectiveType.includes('slow-2g') || effectiveType === '2g' || downlink > 0 && downlink < 1 || rtt >= 350) {
    return 'critical';
  }

  if (effectiveType === '3g' || (downlink >= 1 && downlink < 5) || (rtt >= 150 && rtt < 350)) {
    return 'normal';
  }

  return 'good';
};

export default function Dashboard() {
  const [token, setToken] = useState('');
  const [userRoles, setUserRoles] = useState<string[]>([]);
  const [userPermissions, setUserPermissions] = useState<string[]>([]);
  const [widgetVisibility, setWidgetVisibility] = useState<Record<string, boolean>>({});
  const [isAdminUser, setIsAdminUser] = useState(false);
  const [accessReady, setAccessReady] = useState(false);
  const [showSuperAdminConfirmModal, setShowSuperAdminConfirmModal] = useState(false);
  const [superAdminModalMode, setSuperAdminModalMode] = useState<SuperAdminModalMode>('apply');
  const [restoreWidgetListVisible, setRestoreWidgetListVisible] = useState(false);
  const [restoreWidgetLoadingKey, setRestoreWidgetLoadingKey] = useState<string | null>(null);
  const [pendingWidgetChanges, setPendingWidgetChanges] = useState<WidgetVisibilityChange[]>([]);
  const [widgetVisibilitySnapshot, setWidgetVisibilitySnapshot] = useState<Record<string, boolean> | null>(null);
  const [widgetControlsLocked, setWidgetControlsLocked] = useState(false);
  const [superAdminEmail, setSuperAdminEmail] = useState('');
  const [superAdminPassword, setSuperAdminPassword] = useState('');
  const [superAdminConfirmLoading, setSuperAdminConfirmLoading] = useState(false);
  const [showLockedWidgetControlsModal, setShowLockedWidgetControlsModal] = useState(false);
  const [isSalesRefUser, setIsSalesRefUser] = useState(false);
  const [salesTargets, setSalesTargets] = useState<SalesTargetPreview[]>([]);
  const [targetsLoading, setTargetsLoading] = useState(false);
  const [companyDisplayName, setCompanyDisplayName] = useState('Ceylon-ERP');
  const [navigatingPath, setNavigatingPath] = useState<string | null>(null);
  const [loggedUserName, setLoggedUserName] = useState('User');
  const [loggedUserId, setLoggedUserId] = useState('-');
  const [isNetworkOnline, setIsNetworkOnline] = useState(true);
  const [networkStrength, setNetworkStrength] = useState<NetworkStrength>('normal');
  const [uiAlertModal, setUiAlertModal] = useState<UiAlertModalState>({
    open: false,
    title: '',
    message: '',
  });
  const router = useRouter();
  const pathname = usePathname();
  const apiClient = createApiClient();
  const syncInFlightRef = useRef(false);
  const hasPrefetchedRoutesRef = useRef(false);

  const getAccessCacheKey = (authToken: string) => `dashboard_access_cache_${authToken.slice(-16)}`;
  const getSalesTargetCacheKey = (authToken: string) => `dashboard_sales_targets_cache_${authToken.slice(-16)}`;

  const compactAccessCachePayload = (payload: DashboardAccessCache): DashboardAccessCache => ({
    ...payload,
    userRoles: Array.isArray(payload.userRoles)
      ? payload.userRoles.slice(0, DASHBOARD_ACCESS_CACHE_MAX_ROLES)
      : [],
    userPermissions: Array.isArray(payload.userPermissions)
      ? payload.userPermissions.slice(0, DASHBOARD_ACCESS_CACHE_MAX_PERMISSIONS)
      : [],
  });

  const writeAccessCacheSafely = (authToken: string, payload: DashboardAccessCache) => {
    if (!authToken || typeof window === 'undefined') return;

    const cacheKey = getAccessCacheKey(authToken);
    const compactPayload = compactAccessCachePayload(payload);
    const minimalPayload: DashboardAccessCache = {
      ...compactPayload,
      userRoles: compactPayload.userRoles.slice(0, 10),
      userPermissions: [],
    };

    const attempts = [payload, compactPayload, minimalPayload];

    for (const candidate of attempts) {
      try {
        localStorage.setItem(cacheKey, JSON.stringify(candidate));
        return;
      } catch {
        // Try next, smaller payload.
      }
    }

    try {
      for (let i = localStorage.length - 1; i >= 0; i -= 1) {
        const key = localStorage.key(i);
        if (!key || key === cacheKey) continue;
        if (key.startsWith(DASHBOARD_ACCESS_CACHE_PREFIX)) {
          localStorage.removeItem(key);
        }
      }

      localStorage.setItem(cacheKey, JSON.stringify(minimalPayload));
    } catch {
      try {
        localStorage.removeItem(cacheKey);
      } catch {
        // Ignore final cache cleanup errors.
      }
    }
  };

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) {
      // No silent sign-in from the offline snapshot (W-02): offline sign-in needs the password on the sign-in page.
      router.push('/');
    } else {
      setToken(storedToken);
    }
  }, [router]);

  // Ends the session on the server too, so a copied token stops working (W-20).
  const handleLogout = async (everywhere = false) => {
    const current = token || localStorage.getItem('token') || '';
    if (current) {
      try {
        await createApiClient(current).post(everywhere ? '/logout-all' : '/logout');
      } catch {
        // Offline or already expired: the local sign-in is cleared below either way.
      }
    }
    localStorage.removeItem('token');
    clearOfflineSession();
    router.push('/');
  };

  useEffect(() => {
    if (!token) return;

    const hydrateAccessFromCache = () => {
      try {
        const cached = JSON.parse(localStorage.getItem(getAccessCacheKey(token)) || 'null') as DashboardAccessCache | null;
        if (!cached) return false;
        setUserRoles(Array.isArray(cached.userRoles) ? cached.userRoles : []);
        setUserPermissions(Array.isArray(cached.userPermissions) ? cached.userPermissions : []);
        setIsAdminUser(Boolean(cached.isAdminUser));
        setIsSalesRefUser(Boolean(cached.isSalesRefUser));
        if (cached.userDisplayName) setLoggedUserName(cached.userDisplayName);
        if (cached.userDisplayId) setLoggedUserId(cached.userDisplayId);
        setWidgetVisibility(cached.widgetVisibility || {});
        setWidgetControlsLocked(Boolean(cached.widgetControlsLocked));
        return true;
      } catch {
        return false;
      }
    };

    const fetchUserAccess = async () => {
      try {
        const userRes = await apiClient.get('/user', {
          headers: { Authorization: `Bearer ${token}` },
        });

        const userData = userRes.data || {};
        const employeeId = Number(userData?.employee_id || userData?.employee?.id || 0);
        const resolvedDisplayName = String(
          userData?.name || userData?.employee?.name || userData?.employee?.full_name || userData?.email || 'User'
        );
        const resolvedDisplayId = String(
          userData?.employee_id || userData?.employee?.id || userData?.id || '-'
        );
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
                ? role.permissions.map((permission: any) =>
                    String(permission?.name || '').trim().toLowerCase()
                  )
                : []
            )
          : [];

        const roleBlob = roleNames.join(' ');
        const adminUser =
          !employeeId ||
          roleBlob.includes('super admin') ||
          roleBlob.includes('superadmin') ||
          roleBlob.includes('administrator') ||
          roleBlob.includes('admin');

        const isOutletUser = roleNames.some((role) => role.includes('outlet_user'));
        const salesRefUser = roleNames.some(
          (role) => role.includes('sales ref') || role.includes('sales representative') || role.includes('sales_ref')
        );
        if (!adminUser && isOutletUser) {
          router.push('/outlet-pos');
          return;
        }

        setUserRoles(Array.from(new Set(roleNames)));
        setUserPermissions(Array.from(new Set(permissionNames.filter(Boolean))));
        setIsAdminUser(adminUser);
        setIsSalesRefUser(salesRefUser);
        setLoggedUserName(resolvedDisplayName);
        setLoggedUserId(resolvedDisplayId);

        try {
          const widgetRes = await apiClient.get('/dashboard/widgets/me', {
            headers: { Authorization: `Bearer ${token}` },
          });
          const widgetMap = widgetRes.data?.data?.widgets || {};
          const controlsLocked = Boolean(widgetRes.data?.data?.widget_controls_locked);
          setWidgetVisibility(widgetMap);
          setWidgetControlsLocked(controlsLocked);
          localStorage.setItem(SIDEBAR_WIDGET_VISIBILITY_CACHE_KEY, JSON.stringify(widgetMap));
          localStorage.setItem(SIDEBAR_WIDGET_CONTROLS_LOCKED_KEY, controlsLocked ? '1' : '0');
          window.dispatchEvent(new Event(SIDEBAR_WIDGET_STATE_CHANGED_EVENT));
          writeAccessCacheSafely(token, {
            savedAt: Date.now(),
            userRoles: Array.from(new Set(roleNames)),
            userPermissions: Array.from(new Set(permissionNames.filter(Boolean))),
            isAdminUser: adminUser,
            isSalesRefUser: salesRefUser,
            userDisplayName: resolvedDisplayName,
            userDisplayId: resolvedDisplayId,
            widgetVisibility: widgetMap,
            widgetControlsLocked: controlsLocked,
          } satisfies DashboardAccessCache);
        } catch (widgetError) {
          console.error('Error fetching widget visibility:', widgetError);
          setWidgetVisibility({});
          setWidgetControlsLocked(false);
          writeAccessCacheSafely(token, {
            savedAt: Date.now(),
            userRoles: Array.from(new Set(roleNames)),
            userPermissions: Array.from(new Set(permissionNames.filter(Boolean))),
            isAdminUser: adminUser,
            isSalesRefUser: salesRefUser,
            userDisplayName: resolvedDisplayName,
            userDisplayId: resolvedDisplayId,
            widgetVisibility: {},
            widgetControlsLocked: false,
          } satisfies DashboardAccessCache);
        }
      } catch (error) {
        console.error('Error fetching dashboard access profile:', error);
        const usedCache = hydrateAccessFromCache();
        if (!usedCache) {
          setUserRoles([]);
          setUserPermissions([]);
          setIsAdminUser(false);
          setIsSalesRefUser(false);
          setWidgetVisibility({});
        }
      } finally {
        setAccessReady(true);
      }
    };

    fetchUserAccess();
  }, [token, router]);

  useEffect(() => {
    if (!token) return;

    const hydrateSalesTargetsFromCache = () => {
      try {
        const cached = JSON.parse(localStorage.getItem(getSalesTargetCacheKey(token)) || 'null') as SalesTargetCache | null;
        if (!cached || !Array.isArray(cached.rows)) return false;
        setSalesTargets(cached.rows);
        return true;
      } catch {
        return false;
      }
    };

    const fetchSalesTargetPreview = async () => {
      try {
        setTargetsLoading(true);
        const response = await apiClient.get('/sales-targets', {
          headers: { Authorization: `Bearer ${token}` },
          params: { per_page: 500 },
        });

        const payload = response.data?.data;
        const items = Array.isArray(payload?.data) ? payload.data : Array.isArray(payload) ? payload : [];
        setSalesTargets(items);
        localStorage.setItem(
          getSalesTargetCacheKey(token),
          JSON.stringify({
            savedAt: Date.now(),
            rows: items,
          } satisfies SalesTargetCache),
        );
      } catch (error) {
        console.error('Error loading sales target preview:', error);
        const usedCache = hydrateSalesTargetsFromCache();
        if (!usedCache) {
          setSalesTargets([]);
        }
      } finally {
        setTargetsLoading(false);
      }
    };

    fetchSalesTargetPreview();
  }, [token]);

  useEffect(() => {
    if (!token) return;

    const fetchCompanyName = async () => {
      try {
        const response = await apiClient.get('/companies', {
          headers: { Authorization: `Bearer ${token}` },
        });

        const companies: CompanyRow[] = Array.isArray(response.data)
          ? response.data
          : Array.isArray(response.data?.data)
            ? response.data.data
            : [];

        const companyName = String(companies[0]?.name || '').trim();
        if (companyName) {
          setCompanyDisplayName(companyName);
        }
      } catch (error) {
        console.error('Error loading company name for dashboard:', error);
      }
    };

    void fetchCompanyName();
  }, [token]);

  useEffect(() => {
    if (!token || typeof window === 'undefined') return;

    const syncWhenOnline = async () => {
      if (!window.navigator.onLine) return;
      if (syncInFlightRef.current) return;

      syncInFlightRef.current = true;
      try {
        await syncDistributionOfflineQueues(token);
      } catch (error) {
        console.error('Error syncing distribution offline queues from dashboard:', error);
      } finally {
        syncInFlightRef.current = false;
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

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const connection = (navigator as Navigator & {
      connection?: BrowserConnectionInfo;
      mozConnection?: BrowserConnectionInfo;
      webkitConnection?: BrowserConnectionInfo;
    }).connection
      || (navigator as Navigator & { mozConnection?: BrowserConnectionInfo }).mozConnection
      || (navigator as Navigator & { webkitConnection?: BrowserConnectionInfo }).webkitConnection;

    const updateConnectionState = () => {
      setIsNetworkOnline(window.navigator.onLine);
      if (!window.navigator.onLine) {
        setNetworkStrength('critical');
        return;
      }
      setNetworkStrength(getConnectionStrength(connection));
    };

    updateConnectionState();
    window.addEventListener('online', updateConnectionState);
    window.addEventListener('offline', updateConnectionState);
    connection?.addEventListener?.('change', updateConnectionState);

    return () => {
      window.removeEventListener('online', updateConnectionState);
      window.removeEventListener('offline', updateConnectionState);
      connection?.removeEventListener?.('change', updateConnectionState);
    };
  }, []);

  const networkLabel = useMemo(() => {
    if (!isNetworkOnline) {
      return {
        dotClass: 'bg-rose-500',
        textClass: 'text-rose-700',
        label: 'Internet Critical',
      };
    }

    if (networkStrength === 'critical') {
      return {
        dotClass: 'bg-orange-500',
        textClass: 'text-orange-700',
        label: 'Internet Critical',
      };
    }

    if (networkStrength === 'normal') {
      return {
        dotClass: 'bg-amber-500',
        textClass: 'text-amber-700',
        label: 'Internet Normal',
      };
    }

    return {
      dotClass: 'bg-emerald-500',
      textClass: 'text-emerald-700',
      label: 'Internet Good',
    };
  }, [isNetworkOnline, networkStrength]);

  const targetsSummary = useMemo(() => {
    const safeNumber = (value: unknown) => {
      const num = Number(value);
      return Number.isFinite(num) ? num : 0;
    };

    const totalTargetAmount = salesTargets.reduce((sum, item) => sum + safeNumber(item.target_amount), 0);
    const totalAchievedAmount = salesTargets.reduce((sum, item) => sum + safeNumber(item.achieved_amount), 0);
    const totalTargetQty = salesTargets.reduce((sum, item) => sum + safeNumber(item.target_quantity), 0);
    const totalAchievedQty = salesTargets.reduce((sum, item) => sum + safeNumber(item.achieved_quantity), 0);

    const amountProgress = totalTargetAmount > 0 ? Math.min(100, (totalAchievedAmount / totalTargetAmount) * 100) : 0;
    const qtyProgress = totalTargetQty > 0 ? Math.min(100, (totalAchievedQty / totalTargetQty) * 100) : 0;

    return {
      totalTargetAmount,
      totalAchievedAmount,
      totalTargetQty,
      totalAchievedQty,
      amountProgress,
      qtyProgress,
    };
  }, [salesTargets]);

  const hasModuleAccess = (keywords: string[]) => {
    if (isAdminUser) return true;
    if (keywords.length === 0) return false;

    return userPermissions.some((permission) => keywords.some((keyword) => permission.includes(keyword)));
  };

  const modules: DashboardModule[] = [
    {
      id: 'hrm',
      name: 'HRM (Human Resource Management)',
      icon: '/icons/modules/hrm.png',
      color: 'from-red-500 to-pink-500',
      bgColor: 'from-red-50 to-pink-50',
      path: '/dashboard/hrm',
      accessKeywords: ['hrm', 'employee', 'department', 'designation', 'attendance', 'leave', 'payroll', 'candidate', 'role', 'permission'],
    },
    {
      id: 'reports',
      name: 'Reports',
      icon: '/icons/modules/reports.png',
      color: 'from-rose-500 to-red-500',
      bgColor: 'from-rose-50 to-red-50',
      path: '/dashboard/reports',
      accessKeywords: ['report'],
    },
    {
      id: 'production',
      name: 'Production',
      icon: '/icons/modules/production.png',
      color: 'from-emerald-500 to-teal-500',
      bgColor: 'from-emerald-50 to-teal-50',
      path: '/dashboard/production',
      accessKeywords: ['production', 'bom', 'formula', 'batch', 'planning', 'quality', 'qc', 'packaging'],
    },
    {
      id: 'purchasing',
      name: 'Purchasing / Procurement',
      icon: '/icons/modules/purchasing.png',
      color: 'from-cyan-500 to-blue-500',
      bgColor: 'from-cyan-50 to-blue-50',
      path: '/dashboard/purchasing',
      accessKeywords: ['purchasing', 'procurement', 'purchesing', 'purchase', 'grn'],
    },
    {
      id: 'outlets',
      name: 'Outlets',
      icon: '/icons/modules/outlets.png',
      color: 'from-violet-500 to-purple-500',
      bgColor: 'from-violet-50 to-purple-50',
      path: '/dashboard/outlets',
      accessKeywords: ['outlet', 'branch'],
    },
    {
      id: 'stock',
      name: 'Manage Stock',
      icon: '/icons/modules/manage-stock.png',
      color: 'from-orange-500 to-red-500',
      bgColor: 'from-orange-50 to-red-50',
      path: '/dashboard/stock',
      accessKeywords: ['stock', 'inventory', 'supplier', 'transfer'],
    },
    {
      id: 'vehicle-loading',
      name: 'Vehicle Loading',
      icon: '/icons/modules/vehicle-loading.png',
      color: 'from-blue-500 to-indigo-500',
      bgColor: 'from-blue-50 to-indigo-50',
      path: '/dashboard/vehicle-loading',
      accessKeywords: ['vehicle-loading', 'vehicle', 'load', 'route'],
    },
    {
      id: 'distribution',
      name: 'Distribution',
      icon: '/icons/modules/distribution.png',
      color: 'from-green-500 to-teal-500',
      bgColor: 'from-green-50 to-teal-50',
      path: '/dashboard/distribution',
      accessKeywords: ['distribution', 'customer', 'invoice', 'return', 'payment'],
    },
    {
      id: 'accounts',
      name: 'Accounts',
      icon: '/icons/modules/accounts.png',
      color: 'from-emerald-500 to-cyan-500',
      bgColor: 'from-emerald-50 to-cyan-50',
      path: '/dashboard/accounts',
      accessKeywords: ['account', 'accounts', 'ledger', 'cash', 'petty', 'finance'],
    },
    {
      id: 'assets',
      name: 'Assets & Liabilities',
      icon: '/icons/modules/assets-liabilities.png',
      color: 'from-stone-500 to-stone-700',
      bgColor: 'from-stone-50 to-stone-100',
      path: '/dashboard/assets/overview',
      accessKeywords: ['asset', 'assets', 'liability', 'liabilities', 'account', 'accounts', 'finance'],
    },
  ];

  const adminSettingCards: DashboardModule[] = [
    {
      id: 'company-settings',
      name: 'Company Settings',
      icon: '/icons/settings/company-settings.png',
      color: 'from-blue-500 to-cyan-500',
      bgColor: 'from-blue-50 to-cyan-50',
      path: '/dashboard/company-settings',
      accessKeywords: [],
      adminOnly: true,
      description: 'Manage company profile for invoices and documents',
    },
    {
      id: 'user-management',
      name: 'User Management',
      icon: '/icons/settings/user-management.png',
      color: 'from-green-500 to-emerald-500',
      bgColor: 'from-green-50 to-emerald-50',
      path: '/dashboard/hrm/roles',
      accessKeywords: [],
      adminOnly: true,
      description: 'Manage users and permissions',
    },
    {
      id: 'system-settings',
      name: 'System Settings',
      icon: '/icons/settings/system-settings.png',
      color: 'from-purple-500 to-indigo-500',
      bgColor: 'from-purple-50 to-indigo-50',
      path: '/dashboard/system-settings',
      accessKeywords: [],
      adminOnly: true,
      description: 'Configure system preferences',
    },
    {
      id: 'security-settings',
      name: 'Security Settings',
      icon: '/icons/settings/security-settings.png',
      color: 'from-red-500 to-pink-500',
      bgColor: 'from-red-50 to-pink-50',
      path: '/dashboard/security-settings',
      accessKeywords: [],
      adminOnly: true,
      description: 'Manage security configurations',
    },
    {
      id: 'backup-restore',
      name: 'Backup & Restore',
      icon: '/icons/settings/backup-restore.png',
      color: 'from-teal-500 to-green-500',
      bgColor: 'from-teal-50 to-green-50',
      path: '/dashboard/backup-restore',
      accessKeywords: [],
      adminOnly: true,
      description: 'Manage data backups',
    },
  ];

  const allWidgetCards = [...modules, ...adminSettingCards];
  const dashboardSectionWidgets = [
    { id: 'sales-target-preview', name: 'Sales Target Preview' },
    { id: 'sales-target-actions', name: 'Sales Target Actions' },
    { id: 'sales-target-amount-card', name: 'Sales Target Amount Progress' },
    { id: 'sales-target-quantity-card', name: 'Sales Target Quantity Progress' },
    { id: 'sales-target-vs-achieved-card', name: 'Sales Target vs Achieved' },
    { id: 'settings-configuration', name: 'Settings & System Configuration' },
    { id: 'settings-configuration-note', name: 'Settings Configuration Help Note' },
  ];
  const allWidgetItems = [...allWidgetCards, ...dashboardSectionWidgets];
  const isWidgetVisible = (widgetKey: string) => widgetVisibility[widgetKey] !== false;

  const visibleModules = modules.filter((module) => {
    if (module.adminOnly) return isAdminUser;
    const widgetAllowed = widgetVisibility[module.id] !== false;
    if (!widgetAllowed) return false;
    if (module.id === 'hrm') {
      // Keep HRM entry visible so every employee can access leave requests.
      return true;
    }
    if (isAdminUser) return true;
    const roleAllowed = hasModuleAccess(module.accessKeywords);
    return roleAllowed && widgetAllowed;
  });

  const visibleAdminSettingCards = adminSettingCards.filter((card) => widgetVisibility[card.id] !== false);
  const isSalesTargetWidgetVisible = isWidgetVisible('sales-target-preview');
  const isSalesTargetActionsVisible = isWidgetVisible('sales-target-actions');
  const isSalesTargetAmountCardVisible = isWidgetVisible('sales-target-amount-card');
  const isSalesTargetQuantityCardVisible = isWidgetVisible('sales-target-quantity-card');
  const isSalesTargetVsAchievedCardVisible = isWidgetVisible('sales-target-vs-achieved-card');
  const isSettingsConfigurationVisible = isWidgetVisible('settings-configuration');
  const isSettingsConfigurationNoteVisible = isWidgetVisible('settings-configuration-note');

  useEffect(() => {
    if (!accessReady || hasPrefetchedRoutesRef.current) return;
    hasPrefetchedRoutesRef.current = true;

    const defaultPaths = [
      '/dashboard/reports',
      '/dashboard/distribution',
      '/dashboard/stock',
      '/dashboard/purchasing',
      '/dashboard/reports/distribution/sales',
      '/dashboard/hrm/sales-targets',
    ];

    let recentPaths: string[] = [];
    try {
      const raw = localStorage.getItem(DASHBOARD_RECENT_ROUTES_KEY);
      recentPaths = raw ? (JSON.parse(raw) as string[]) : [];
      if (!Array.isArray(recentPaths)) recentPaths = [];
    } catch {
      recentPaths = [];
    }

    const modulePaths = visibleModules
      .map((module) => module.path)
      .filter((path): path is string => Boolean(path));

    const paths = Array.from(new Set([...modulePaths, ...defaultPaths, ...recentPaths])).filter((path) => path !== '/dashboard');

    const prefetchWork = () => {
      paths.forEach((path) => {
        try {
          router.prefetch(path);
        } catch {
          // Ignore prefetch failures to keep navigation resilient.
        }
      });
    };

    setTimeout(prefetchWork, 0);
  }, [accessReady, router, visibleModules]);

  useEffect(() => {
    setNavigatingPath(null);
  }, [pathname]);

  useEffect(() => {
    if (!navigatingPath) return;
    const timeoutId = window.setTimeout(() => {
      setNavigatingPath(null);
    }, 2500);

    return () => window.clearTimeout(timeoutId);
  }, [navigatingPath]);

  const rememberRecentRoute = (path: string) => {
    try {
      const raw = localStorage.getItem(DASHBOARD_RECENT_ROUTES_KEY);
      const prev = raw ? (JSON.parse(raw) as string[]) : [];
      const safePrev = Array.isArray(prev) ? prev : [];
      const next = [path, ...safePrev.filter((entry) => entry !== path)].slice(0, DASHBOARD_RECENT_ROUTES_MAX);
      localStorage.setItem(DASHBOARD_RECENT_ROUTES_KEY, JSON.stringify(next));
    } catch {
      // Ignore localStorage failures.
    }
  };

  const navigateFast = (path: string) => {
    setNavigatingPath(path);
    rememberRecentRoute(path);
    try {
      router.prefetch(path);
    } catch {
      // Ignore prefetch failures and continue navigation.
    }
    router.push(path);
  };

  const openSuperAdminConfirmation = (
    changes: WidgetVisibilityChange[] = [],
    mode: SuperAdminModalMode = 'apply'
  ) => {
    if (mode !== 'unlock' && !changes.length) return;
    setSuperAdminModalMode(mode);
    setRestoreWidgetListVisible(false);
    setRestoreWidgetLoadingKey(null);
    setPendingWidgetChanges(changes);
    setSuperAdminEmail('');
    setSuperAdminPassword('');
    setShowSuperAdminConfirmModal(true);
  };

  const queueWidgetVisibilityChange = (change: WidgetVisibilityChange) => {
    setPendingWidgetChanges((prev) => {
      const remaining = prev.filter((entry) => entry.widget_key !== change.widget_key);
      return [...remaining, change];
    });
  };

  const rollbackPendingWidgetChanges = () => {
    if (widgetVisibilitySnapshot) {
      setWidgetVisibility(widgetVisibilitySnapshot);
    }
    setPendingWidgetChanges([]);
    setWidgetVisibilitySnapshot(null);
    setShowSuperAdminConfirmModal(false);
    setSuperAdminModalMode('apply');
    setRestoreWidgetListVisible(false);
    setRestoreWidgetLoadingKey(null);
    setSuperAdminEmail('');
    setSuperAdminPassword('');
  };

  const lockWidgetControls = () => {
    setWidgetControlsLocked(true);
    setPendingWidgetChanges([]);
    setWidgetVisibilitySnapshot(null);
    setSuperAdminModalMode('apply');
    try {
      localStorage.setItem(SIDEBAR_WIDGET_CONTROLS_LOCKED_KEY, '1');
      window.dispatchEvent(new Event(SIDEBAR_WIDGET_STATE_CHANGED_EVENT));
      if (!token) return;
      const raw = localStorage.getItem(getAccessCacheKey(token));
      const cached = raw ? (JSON.parse(raw) as DashboardAccessCache) : null;
      if (cached) {
        writeAccessCacheSafely(token, {
          ...cached,
          widgetControlsLocked: true,
        } satisfies DashboardAccessCache);
      }
    } catch (cacheError) {
      console.error('Error caching widget control lock state:', cacheError);
    }
  };

  const unlockWidgetControlsInState = () => {
    setWidgetControlsLocked(false);
    setPendingWidgetChanges([]);
    setWidgetVisibilitySnapshot(null);
    setShowSuperAdminConfirmModal(false);
    setSuperAdminModalMode('apply');
    setRestoreWidgetListVisible(false);
    setRestoreWidgetLoadingKey(null);
    setSuperAdminEmail('');
    setSuperAdminPassword('');
    try {
      localStorage.setItem(SIDEBAR_WIDGET_CONTROLS_LOCKED_KEY, '0');
      window.dispatchEvent(new Event(SIDEBAR_WIDGET_STATE_CHANGED_EVENT));
      if (!token) return;
      const raw = localStorage.getItem(getAccessCacheKey(token));
      const cached = raw ? (JSON.parse(raw) as DashboardAccessCache) : null;
      if (cached) {
        writeAccessCacheSafely(token, {
          ...cached,
          widgetControlsLocked: false,
        } satisfies DashboardAccessCache);
      }
    } catch (cacheError) {
      console.error('Error caching widget control unlock state:', cacheError);
    }
  };

  const applyWidgetVisibilityChanges = async () => {
    if (superAdminModalMode !== 'apply') return;
    if (!pendingWidgetChanges.length) return;
    if (!superAdminEmail.trim() || !superAdminPassword) {
      openUiAlertModal('Super Admin Required', 'Please enter Super Admin email and password.');
      return;
    }

    try {
      setSuperAdminConfirmLoading(true);

      for (const change of pendingWidgetChanges) {
        await apiClient.put(
          '/dashboard/widgets/me',
          {
            widget_key: change.widget_key,
            is_visible: change.is_visible,
            super_admin_email: superAdminEmail.trim(),
            super_admin_password: superAdminPassword,
            lock_widget_controls: true,
          },
          {
            headers: { Authorization: `Bearer ${token}` },
          }
        );
      }

      const visibilityPatch: Record<string, boolean> = {};
      pendingWidgetChanges.forEach((change) => {
        visibilityPatch[change.widget_key] = change.is_visible;
      });
      setWidgetVisibility((prev) => ({
        ...prev,
        ...visibilityPatch,
      }));
      syncSidebarVisibilityPatch(visibilityPatch);

      setShowSuperAdminConfirmModal(false);
      setPendingWidgetChanges([]);
      setWidgetVisibilitySnapshot(null);
      setSuperAdminEmail('');
      setSuperAdminPassword('');
      lockWidgetControls();
    } catch (error) {
      console.error('Error applying widget visibility changes:', error);
      openUiAlertModal('Widget Update Failed', 'Super Admin confirmation failed or widget update failed.');
    } finally {
      setSuperAdminConfirmLoading(false);
    }
  };

  const showRestoreWidgetList = () => {
    if (!superAdminEmail.trim() || !superAdminPassword) {
      openUiAlertModal('Super Admin Required', 'Please enter Super Admin email and password.');
      return;
    }
    setRestoreWidgetListVisible(true);
  };

  const unlockWidgetControls = async () => {
    if (superAdminModalMode !== 'unlock') return;
    if (!superAdminEmail.trim() || !superAdminPassword) {
      openUiAlertModal('Super Admin Required', 'Please enter Super Admin email and password.');
      return;
    }

    const fallbackWidgetKey = allWidgetItems[0]?.id ?? 'hrm';
    const fallbackVisibility = widgetVisibility[fallbackWidgetKey] !== false;

    try {
      setSuperAdminConfirmLoading(true);
      await apiClient.put(
        '/dashboard/widgets/me',
        {
          widget_key: fallbackWidgetKey,
          is_visible: fallbackVisibility,
          super_admin_email: superAdminEmail.trim(),
          super_admin_password: superAdminPassword,
          lock_widget_controls: false,
        },
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      unlockWidgetControlsInState();
    } catch (error) {
      console.error('Error unlocking widget controls:', error);
      openUiAlertModal(
        'Unlock Failed',
        'Failed to unlock widget controls. Please verify Super Admin credentials and try again.'
      );
    } finally {
      setSuperAdminConfirmLoading(false);
    }
  };

  const restoreHiddenWidgetOneByOne = async (widgetKey: string) => {
    if (!superAdminEmail.trim() || !superAdminPassword) {
      openUiAlertModal('Super Admin Required', 'Please enter Super Admin email and password.');
      return;
    }

    try {
      setRestoreWidgetLoadingKey(widgetKey);
      await apiClient.put(
        '/dashboard/widgets/me',
        {
          widget_key: widgetKey,
          is_visible: true,
          super_admin_email: superAdminEmail.trim(),
          super_admin_password: superAdminPassword,
          lock_widget_controls: true,
        },
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      setWidgetVisibility((prev) => ({
        ...prev,
        [widgetKey]: true,
      }));
      syncSidebarVisibilityPatch({ [widgetKey]: true });
      setPendingWidgetChanges((prev) => prev.filter((change) => change.widget_key !== widgetKey));
    } catch (error) {
      console.error('Error restoring widget:', error);
      openUiAlertModal(
        'Restore Failed',
        'Failed to restore widget. Please verify Super Admin credentials and try again.'
      );
    } finally {
      setRestoreWidgetLoadingKey(null);
    }
  };

  const setMyWidgetVisibility = (widgetKey: string, isVisible: boolean) => {
    if (widgetControlsLocked) return;
    setWidgetVisibilitySnapshot((prev) => prev ?? widgetVisibility);
    setWidgetVisibility((prev) => ({
      ...prev,
      [widgetKey]: isVisible,
    }));
    queueWidgetVisibilityChange({ widget_key: widgetKey, is_visible: isVisible });
  };

  const restoreAllHiddenWidgets = () => {
    if (widgetControlsLocked) return;
    const hiddenKeys = allWidgetItems
      .map((card) => card.id)
      .filter((cardId) => widgetVisibility[cardId] === false);

    if (hiddenKeys.length === 0) return;
    setWidgetVisibilitySnapshot((prev) => prev ?? widgetVisibility);
    setWidgetVisibility((prev) => {
      const next = { ...prev };
      hiddenKeys.forEach((key) => {
        next[key] = true;
      });
      return next;
    });
    hiddenKeys.forEach((key) => {
      queueWidgetVisibilityChange({ widget_key: key, is_visible: true });
    });
  };

  const openUiAlertModal = (title: string, message: string) => {
    setUiAlertModal({
      open: true,
      title,
      message,
    });
  };

  const closeUiAlertModal = () => {
    setUiAlertModal((prev) => ({
      ...prev,
      open: false,
    }));
  };

  const syncSidebarVisibilityPatch = (patch: Record<string, boolean>) => {
    try {
      const raw = localStorage.getItem(SIDEBAR_WIDGET_VISIBILITY_CACHE_KEY);
      const current = raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
      const next = {
        ...(current && typeof current === 'object' ? current : {}),
        ...patch,
      };
      localStorage.setItem(SIDEBAR_WIDGET_VISIBILITY_CACHE_KEY, JSON.stringify(next));
      window.dispatchEvent(new Event(SIDEBAR_WIDGET_STATE_CHANGED_EVENT));
    } catch {
      // Ignore sidebar cache sync issues.
    }
  };

  const restoreHiddenWidgetsAfterFix = () => {
    const hiddenKeys = allWidgetItems
      .map((card) => card.id)
      .filter((cardId) => widgetVisibility[cardId] === false);

    if (hiddenKeys.length === 0) {
      openUiAlertModal('Nothing to Restore', 'All widgets are already visible.');
      return;
    }

    openSuperAdminConfirmation(
      hiddenKeys.map((key) => ({
        widget_key: key,
        is_visible: true,
      })),
      'restore'
    );
  };

  const openUnlockWidgetsAfterFix = () => {
    openSuperAdminConfirmation([], 'unlock');
  };

  const openLockWidgetsAfterUnlock = () => {
    const fallbackWidgetKey = allWidgetItems[0]?.id ?? 'hrm';
    const fallbackVisibility = widgetVisibility[fallbackWidgetKey] !== false;

    openSuperAdminConfirmation(
      [
        {
          widget_key: fallbackWidgetKey,
          is_visible: fallbackVisibility,
        },
      ],
      'apply'
    );
  };

  const hiddenWidgetCount = allWidgetItems.filter((card) => widgetVisibility[card.id] === false).length;

  const handleModuleClick = (module: DashboardModule) => {
    if (module.path) {
      navigateFast(module.path);
      return;
    }

    if (module.comingSoon) {
      openUiAlertModal('Coming Soon', `${module.name} module coming soon!`);
    }
  };

  if (!token || !accessReady) {
    return (
      <div className="min-h-screen bg-stone-50 px-4 py-8 sm:px-6 lg:px-8">
        <div className="w-full animate-pulse space-y-6">
          <div className="h-12 w-72 rounded-md bg-stone-200/70" />
          <div className="h-36 rounded-lg bg-stone-200/70" />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="h-40 rounded-lg bg-stone-200/70" />
            <div className="h-40 rounded-lg bg-stone-200/70" />
            <div className="h-40 rounded-lg bg-stone-200/70" />
            <div className="h-40 rounded-lg bg-stone-200/70" />
          </div>
        </div>
      </div>
    );
  }

  // ---- Presentation helpers (restrained, light UI) ----
  const fmt = (value: number) =>
    value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const pct = (value: number) => Math.max(0, Math.min(100, value));
  const hideBtn =
    'relative z-10 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600';
  const HideIcon = () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3.5 w-3.5" aria-hidden="true">
      <path strokeLinecap="round" d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
  const toolbarBtn =
    'rounded-md border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 transition-colors hover:bg-stone-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600';
  const moduleBlurb = (module: { id: string; name: string }) => {
    switch (module.name) {
      case 'HRM (Human Resource Management)':
        return 'Employees, attendance, leave and payroll';
      case 'Manage Stock':
        return 'Inventory levels and item balances';
      case 'Vehicle Loading':
        return 'Plan and complete vehicle loads';
      case 'Production':
        return 'Recipes, batches and the production floor';
      case 'Outlets':
        return 'Retail outlets and point of sale';
      case 'Distribution':
        return 'Customers, invoices, returns and payments';
      case 'Accounts':
        return 'Company books, cash accounts and balances';
      case 'Assets & Liabilities':
        return 'Fixed assets, loans, payables and repayments';
      case 'Reports':
        return 'Business reports and insights';
      default:
        return module.id === 'purchasing' ? 'Purchase orders, suppliers and GRN' : 'Open module';
    }
  };
  const today = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900">
      {navigatingPath && (
        <div className="fixed inset-x-0 top-0 z-[85] h-0.5 overflow-hidden bg-emerald-100" role="progressbar" aria-label="Opening module">
          <div className="h-full w-1/3 animate-pulse bg-emerald-600" />
        </div>
      )}

      <main className="w-full px-4 py-8 sm:px-6 lg:px-8">
        {/* Page header */}
        <header className="page-enter flex flex-col gap-4 border-b border-stone-200 pb-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-sm text-stone-500" suppressHydrationWarning>{today}</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-stone-900">
              {companyDisplayName ? `Welcome to ${companyDisplayName}` : 'Dashboard'}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
            <span className="text-stone-600">
              {loggedUserName}
              <span className="ml-1.5 text-stone-400">#{loggedUserId}</span>
            </span>
            <span className={`inline-flex items-center gap-1.5 ${networkLabel.textClass}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${networkLabel.dotClass}`} />
              {networkLabel.label}
            </span>
            <button
              type="button"
              onClick={() => setShowLockedWidgetControlsModal(true)}
              className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-stone-500 transition-colors hover:bg-stone-100 hover:text-stone-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
              title="Widget controls"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M10.3 4.3c.4-1.7 2.9-1.7 3.4 0a1.7 1.7 0 0 0 2.6 1.1c1.5-.9 3.3.8 2.4 2.4a1.7 1.7 0 0 0 1 2.5c1.8.5 1.8 2.9 0 3.4a1.7 1.7 0 0 0-1 2.6c.9 1.5-.9 3.3-2.4 2.4a1.7 1.7 0 0 0-2.6 1c-.5 1.8-2.9 1.8-3.4 0a1.7 1.7 0 0 0-2.5-1c-1.6.9-3.3-.9-2.4-2.4a1.7 1.7 0 0 0-1.1-2.6c-1.7-.5-1.7-2.9 0-3.4a1.7 1.7 0 0 0 1.1-2.5c-.9-1.6.8-3.3 2.4-2.4a1.7 1.7 0 0 0 2.5-1.1Z" />
                <circle cx="12" cy="12" r="3" />
              </svg>
              Widgets
            </button>
            <button
              type="button"
              onClick={() => void handleLogout(true)}
              title="Sign out on every computer and phone where you are signed in"
              className="rounded-md px-2 py-1.5 text-xs font-medium text-stone-500 transition-colors hover:bg-stone-100 hover:text-stone-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
            >
              Log out everywhere
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="rounded-md border border-stone-300 bg-white px-3 py-1.5 font-medium text-stone-700 transition-colors hover:bg-stone-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
            >
              Log out
            </button>
          </div>
        </header>

        {/* Widget edit toolbar (only while controls are unlocked) */}
        {!widgetControlsLocked && (
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <span className="mr-auto">Layout editing is on. Use × to hide a widget.</span>
            {hiddenWidgetCount > 0 && (
              <button type="button" onClick={restoreAllHiddenWidgets} className={toolbarBtn}>
                Restore hidden ({hiddenWidgetCount})
              </button>
            )}
            {pendingWidgetChanges.length > 0 && (
              <>
                <button type="button" onClick={rollbackPendingWidgetChanges} className={toolbarBtn}>
                  Discard changes
                </button>
                <button
                  type="button"
                  onClick={() => openSuperAdminConfirmation(pendingWidgetChanges)}
                  className={toolbarBtn}
                >
                  Save changes ({pendingWidgetChanges.length})
                </button>
              </>
            )}
            <button
              type="button"
              onClick={openLockWidgetsAfterUnlock}
              className="rounded-md bg-stone-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
            >
              Lock layout
            </button>
          </div>
        )}

        {/* Sales targets */}
        {isSalesTargetWidgetVisible && (
          <section aria-labelledby="targets-heading" className="page-enter mt-6 rounded-lg border border-stone-200 bg-white" style={{ '--enter-delay': '60ms' } as React.CSSProperties}>
            <div className="flex flex-col gap-3 border-b border-stone-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 id="targets-heading" className="text-base font-semibold text-stone-900">Sales targets</h2>
                <p className="mt-0.5 text-sm text-stone-500">Total achieved against target, across all reps.</p>
              </div>
              <div className="flex items-center gap-1">
                {isSalesTargetActionsVisible && (
                  <>
                    <button
                      type="button"
                      onClick={() => navigateFast('/dashboard/reports/distribution/sales')}
                      className="rounded-md px-2.5 py-1.5 text-sm font-medium text-emerald-700 transition-colors hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                    >
                      Team performance
                    </button>
                    {!isSalesRefUser && (
                      <button
                        type="button"
                        onClick={() => navigateFast('/dashboard/hrm/sales-targets')}
                        className="rounded-md px-2.5 py-1.5 text-sm font-medium text-emerald-700 transition-colors hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                      >
                        Manage targets
                      </button>
                    )}
                    {!widgetControlsLocked && (
                      <button
                        type="button"
                        onClick={() => setMyWidgetVisibility('sales-target-actions', false)}
                        className={hideBtn}
                        aria-label="Hide sales target actions"
                        title="Hide actions"
                      >
                        <HideIcon />
                      </button>
                    )}
                  </>
                )}
                {!widgetControlsLocked && (
                  <button
                    type="button"
                    onClick={() => setMyWidgetVisibility('sales-target-preview', false)}
                    className={hideBtn}
                    aria-label="Hide sales targets"
                    title="Hide section"
                  >
                    <HideIcon />
                  </button>
                )}
              </div>
            </div>

            {targetsLoading ? (
              <div className="grid grid-cols-1 gap-px bg-stone-100 md:grid-cols-2">
                <div className="h-28 animate-pulse bg-white" />
                <div className="h-28 animate-pulse bg-white" />
              </div>
            ) : salesTargets.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-stone-500">No sales targets have been set yet.</p>
            ) : (
              <>
                {(isSalesTargetAmountCardVisible || isSalesTargetQuantityCardVisible) && (
                  <div className="grid grid-cols-1 divide-y divide-stone-100 md:grid-cols-2 md:divide-x md:divide-y-0">
                    {[
                      isSalesTargetAmountCardVisible && {
                        key: 'sales-target-amount-card',
                        label: 'Amount',
                        progress: targetsSummary.amountProgress,
                        achieved: fmt(targetsSummary.totalAchievedAmount),
                        target: fmt(targetsSummary.totalTargetAmount),
                        bar: 'bg-emerald-600',
                      },
                      isSalesTargetQuantityCardVisible && {
                        key: 'sales-target-quantity-card',
                        label: 'Quantity',
                        progress: targetsSummary.qtyProgress,
                        achieved: fmt(targetsSummary.totalAchievedQty),
                        target: fmt(targetsSummary.totalTargetQty),
                        bar: 'bg-sky-600',
                      },
                    ]
                      .filter(Boolean)
                      .map((stat) => {
                        const s = stat as { key: string; label: string; progress: number; achieved: string; target: string; bar: string };
                        return (
                          <div key={s.key} className="px-5 py-4">
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-sm text-stone-500">{s.label}</p>
                              {!widgetControlsLocked && (
                                <button
                                  type="button"
                                  onClick={() => setMyWidgetVisibility(s.key, false)}
                                  className={`${hideBtn} -mr-1.5 -mt-1`}
                                  aria-label={`Hide ${s.label.toLowerCase()} progress`}
                                  title="Hide"
                                >
                                  <HideIcon />
                                </button>
                              )}
                            </div>
                            <p className="mt-1 text-3xl font-semibold tabular-nums tracking-tight text-stone-900">
                              {s.progress.toFixed(1)}
                              <span className="ml-0.5 text-lg font-normal text-stone-400">%</span>
                            </p>
                            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-stone-100">
                              <div className={`h-full rounded-full ${s.bar} transition-[width] duration-700`} style={{ width: `${pct(s.progress)}%` }} />
                            </div>
                            <p className="mt-2 text-xs tabular-nums text-stone-500">
                              {s.achieved} <span className="text-stone-400">of</span> {s.target}
                            </p>
                          </div>
                        );
                      })}
                  </div>
                )}

                {isSalesTargetVsAchievedCardVisible && (
                  <div className="border-t border-stone-100 px-5 py-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-medium text-stone-700">Target vs achieved</h3>
                      {!widgetControlsLocked && (
                        <button
                          type="button"
                          onClick={() => setMyWidgetVisibility('sales-target-vs-achieved-card', false)}
                          className={hideBtn}
                          aria-label="Hide target vs achieved"
                          title="Hide"
                        >
                          <HideIcon />
                        </button>
                      )}
                    </div>
                    <dl className="mt-3 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                      {[
                        { label: 'Amount', a: targetsSummary.totalAchievedAmount, t: targetsSummary.totalTargetAmount, p: targetsSummary.amountProgress, bar: 'bg-emerald-600' },
                        { label: 'Quantity', a: targetsSummary.totalAchievedQty, t: targetsSummary.totalTargetQty, p: targetsSummary.qtyProgress, bar: 'bg-sky-600' },
                      ].map((row) => (
                        <div key={row.label}>
                          <div className="flex items-baseline justify-between">
                            <dt className="text-stone-500">{row.label}</dt>
                            <dd className="tabular-nums text-stone-700">
                              {fmt(row.a)} / {fmt(row.t)}
                            </dd>
                          </div>
                          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-stone-100">
                            <div className={`h-full rounded-full ${row.bar}`} style={{ width: `${pct(row.p)}%` }} />
                          </div>
                        </div>
                      ))}
                    </dl>
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {/* Modules */}
        <section aria-labelledby="modules-heading" className="mt-8">
          <h2 id="modules-heading" className="text-sm font-medium text-stone-500">Modules</h2>
          <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {visibleModules.map((module, index) => {
              const opening = Boolean(navigatingPath && module.path === navigatingPath);
              return (
                <div
                  key={module.id ?? index}
                  style={{ '--enter-delay': `${100 + index * 40}ms` } as React.CSSProperties}
                  className={`page-enter group relative flex items-start gap-4 rounded-lg border border-stone-200 bg-white p-4 transition-colors hover:border-stone-300 ${
                    opening ? 'pointer-events-none opacity-70' : ''
                  }`}
                >
                  {/* Stretched button: whole card is clickable; hide button sits above it. */}
                  <button
                    type="button"
                    onClick={() => handleModuleClick(module)}
                    className="absolute inset-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                    aria-label={`Open ${module.name}`}
                  />
                  <img src={module.icon} alt="" aria-hidden="true" className="h-12 w-12 shrink-0 object-contain" draggable={false} />
                  <div className="min-w-0 flex-1">
                    <h3 className="text-[15px] font-semibold leading-snug text-stone-900">{module.name}</h3>
                    <p className="mt-0.5 text-sm leading-snug text-stone-500">
                      {opening ? 'Opening…' : moduleBlurb(module)}
                    </p>
                  </div>
                  {!widgetControlsLocked ? (
                    <button
                      type="button"
                      onClick={() => setMyWidgetVisibility(module.id, false)}
                      className={`${hideBtn} -mr-1.5 -mt-1`}
                      aria-label={`Hide ${module.name}`}
                      title="Hide"
                    >
                      <HideIcon />
                    </button>
                  ) : (
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" className="mt-1 h-4 w-4 shrink-0 text-stone-300 transition-transform group-hover:translate-x-0.5 group-hover:text-stone-500">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                    </svg>
                  )}
                </div>
              );
            })}
          </div>

          {visibleModules.length === 0 && (
            <p className="mt-3 rounded-md border border-stone-200 bg-white px-4 py-3 text-sm text-stone-600">
              No modules are assigned to your role yet. Ask an administrator to grant view permissions.
            </p>
          )}
        </section>

        {/* Settings */}
        {isAdminUser && isSettingsConfigurationVisible && (
          <section aria-labelledby="settings-heading" className="mt-10 mb-12">
            <div className="flex items-center justify-between">
              <div>
                <h2 id="settings-heading" className="text-sm font-medium text-stone-500">Settings</h2>
              </div>
              {!widgetControlsLocked && (
                <button
                  type="button"
                  onClick={() => setMyWidgetVisibility('settings-configuration', false)}
                  className={hideBtn}
                  aria-label="Hide settings section"
                  title="Hide section"
                >
                  <HideIcon />
                </button>
              )}
            </div>

            <ul className="mt-3 grid grid-cols-1 overflow-hidden rounded-lg border border-stone-200 bg-white sm:grid-cols-2 xl:grid-cols-3 [&>li]:border-stone-100 [&>li]:border-b sm:[&>li]:border-r">
              {visibleAdminSettingCards.map((setting, index) => (
                <li key={setting.id ?? index} className="group relative flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-stone-50">
                  <button
                    type="button"
                    onClick={() => {
                      if (setting.path) navigateFast(setting.path);
                    }}
                    className="absolute inset-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-600"
                    aria-label={`Open ${setting.name}`}
                  />
                  <img src={setting.icon} alt="" aria-hidden="true" className="h-10 w-10 shrink-0 object-contain" draggable={false} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-stone-900">{setting.name}</p>
                    <p className="truncate text-[13px] text-stone-500">{setting.description || 'System setting'}</p>
                  </div>
                  {!widgetControlsLocked && (
                    <button
                      type="button"
                      onClick={() => setMyWidgetVisibility(setting.id, false)}
                      className={hideBtn}
                      aria-label={`Hide ${setting.name}`}
                      title="Hide"
                    >
                      <HideIcon />
                    </button>
                  )}
                </li>
              ))}
            </ul>

            {isSettingsConfigurationNoteVisible && (
              <p className="mt-3 flex items-center gap-2 text-xs text-stone-500">
                Hiding or restoring widgets asks for Super Admin email and password.
                {!widgetControlsLocked && (
                  <button
                    type="button"
                    onClick={() => setMyWidgetVisibility('settings-configuration-note', false)}
                    className="rounded px-1 text-stone-400 underline-offset-2 hover:text-stone-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                  >
                    Dismiss
                  </button>
                )}
              </p>
            )}
          </section>
        )}

        {showSuperAdminConfirmModal && (
          <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4">
            <div className="w-full max-w-md rounded-2xl border border-white/40 bg-white p-5 shadow-2xl">
              <div className="flex items-center justify-between border-b border-gray-200 pb-3">
                <h3 className="text-lg font-semibold text-gray-900">Super Admin Confirmation</h3>
                <button
                  type="button"
                  onClick={() => {
                    if (superAdminConfirmLoading) return;
                    rollbackPendingWidgetChanges();
                  }}
                  className="rounded-full border border-gray-300 px-2 py-1 text-xs text-gray-700 hover:bg-gray-100"
                >
                  Close
                </button>
              </div>

              <div className="mt-4 space-y-4">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-[0.12em] text-gray-500">Super Admin Email</label>
                  <input
                    type="email"
                    value={superAdminEmail}
                    onChange={(e) => setSuperAdminEmail(e.target.value)}
                    className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm text-gray-900"
                    placeholder="superadmin@company.com"
                    autoComplete="username"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-[0.12em] text-gray-500">Super Admin Password</label>
                  <input
                    type="password"
                    value={superAdminPassword}
                    onChange={(e) => setSuperAdminPassword(e.target.value)}
                    className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm text-gray-900"
                    placeholder="Enter password"
                    autoComplete="current-password"
                  />
                </div>
                {superAdminModalMode !== 'unlock' && !restoreWidgetListVisible && (
                  <div className="rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-600">
                    Pending widget updates: <strong>{pendingWidgetChanges.length}</strong>
                  </div>
                )}
                {superAdminModalMode === 'unlock' && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                    Confirm Super Admin credentials to unlock widget controls and show close buttons again.
                  </div>
                )}

                {superAdminModalMode === 'restore' && restoreWidgetListVisible && (
                  <div className="rounded-xl border border-indigo-100 bg-indigo-50/70 px-3 py-3">
                    <p className="mb-2 text-xs font-semibold uppercase tracking-[0.1em] text-indigo-700">
                      Hidden widgets
                    </p>
                    {pendingWidgetChanges.length === 0 ? (
                      <p className="text-sm text-indigo-800">All hidden widgets are restored.</p>
                    ) : (
                      <div className="max-h-56 space-y-2 overflow-y-auto">
                        {pendingWidgetChanges.map((change) => {
                          const widgetName =
                            allWidgetItems.find((card) => card.id === change.widget_key)?.name ?? change.widget_key;
                          const isRestoring = restoreWidgetLoadingKey === change.widget_key;

                          return (
                            <div
                              key={change.widget_key}
                              className="flex items-center justify-between rounded-lg border border-indigo-100 bg-white px-3 py-2"
                            >
                              <span className="text-sm font-medium text-gray-800">{widgetName}</span>
                              <button
                                type="button"
                                disabled={Boolean(restoreWidgetLoadingKey)}
                                onClick={() => restoreHiddenWidgetOneByOne(change.widget_key)}
                                className="rounded-lg border border-indigo-300 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-60"
                              >
                                {isRestoring ? 'Restoring...' : 'Restore'}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="mt-5 flex justify-end gap-2 border-t border-gray-200 pt-3">
                <button
                  type="button"
                  onClick={() => {
                    if (superAdminConfirmLoading) return;
                    rollbackPendingWidgetChanges();
                  }}
                  className="rounded-xl border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-100"
                >
                  Cancel
                </button>
                {superAdminModalMode === 'apply' ? (
                  <button
                    type="button"
                    disabled={superAdminConfirmLoading}
                    onClick={applyWidgetVisibilityChanges}
                    className="rounded-lg bg-stone-900 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-700 disabled:opacity-60"
                  >
                    {superAdminConfirmLoading ? 'Confirming...' : 'Confirm & Apply'}
                  </button>
                ) : superAdminModalMode === 'restore' ? (
                  <button
                    type="button"
                    disabled={superAdminConfirmLoading || restoreWidgetListVisible}
                    onClick={showRestoreWidgetList}
                    className="rounded-lg bg-stone-900 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-700 disabled:opacity-60"
                  >
                    Show Hidden Widgets
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={superAdminConfirmLoading}
                    onClick={unlockWidgetControls}
                    className="rounded-lg bg-stone-900 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-700 disabled:opacity-60"
                  >
                    {superAdminConfirmLoading ? 'Unlocking...' : 'Unlock Widgets'}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {showLockedWidgetControlsModal && (
          <div className="fixed inset-0 z-[82] flex items-center justify-center bg-black/40 p-4">
            <div className="w-full max-w-3xl rounded-2xl border border-white/40 bg-white p-5 shadow-2xl">
              <div className="flex items-center justify-between border-b border-gray-200 pb-3">
                <h3 className="text-lg font-semibold text-gray-900">Widget Lock Controls</h3>
                <button
                  type="button"
                  onClick={() => setShowLockedWidgetControlsModal(false)}
                  className="rounded-full border border-gray-300 px-2 py-1 text-xs text-gray-700 hover:bg-gray-100"
                >
                  Close
                </button>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                {widgetControlsLocked ? (
                  <>
                    <div className="rounded-full border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-700">
                      Widget controls locked after Super Admin confirmation.
                    </div>
                    {hiddenWidgetCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowLockedWidgetControlsModal(false);
                          restoreHiddenWidgetsAfterFix();
                        }}
                        className="rounded-full border border-indigo-300 bg-indigo-50 px-4 py-2 text-sm font-semibold text-indigo-700 transition hover:bg-indigo-100"
                      >
                        Restore Widgets ({hiddenWidgetCount})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setShowLockedWidgetControlsModal(false);
                        openUnlockWidgetsAfterFix();
                      }}
                      className="rounded-full border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-700 transition hover:bg-amber-100"
                    >
                      Unlock Widgets
                    </button>
                  </>
                ) : (
                  <>
                    <div className="rounded-full border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-700">
                      Widget controls currently unlocked.
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setShowLockedWidgetControlsModal(false);
                        openLockWidgetsAfterUnlock();
                      }}
                      className="rounded-full border border-emerald-300 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-700 transition hover:bg-emerald-100"
                    >
                      Lock Widgets
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {uiAlertModal.open && (
          <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/40 p-4">
            <div className="w-full max-w-md rounded-2xl border border-white/40 bg-white p-5 shadow-2xl">
              <div className="flex items-center justify-between border-b border-gray-200 pb-3">
                <h3 className="text-lg font-semibold text-gray-900">{uiAlertModal.title || 'Notice'}</h3>
                <button
                  type="button"
                  onClick={closeUiAlertModal}
                  className="rounded-full border border-gray-300 px-2 py-1 text-xs text-gray-700 hover:bg-gray-100"
                >
                  Close
                </button>
              </div>

              <p className="mt-4 text-sm leading-6 text-gray-700">{uiAlertModal.message}</p>

              <div className="mt-5 flex justify-end border-t border-gray-200 pt-3">
                <button
                  type="button"
                  onClick={closeUiAlertModal}
                  className="rounded-lg bg-stone-900 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-700"
                >
                  OK
                </button>
              </div>
            </div>
          </div>
        )}
        {accessReady && token && <CompanySetupModal token={token} isAdmin={isAdminUser} />}
      </main>
    </div>
  );
}
