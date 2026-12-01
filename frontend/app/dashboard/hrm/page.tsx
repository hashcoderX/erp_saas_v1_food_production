'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { createApiClient } from '@/lib/apiClient';

type HrmModuleCard = {
  id: string;
  name: string;
  icon: string;
  path: string;
  description: string;
  color: string;
  bgColor: string;
  getStats: () => string;
  accessKeywords: string[];
};

type WidgetVisibilityChange = {
  widget_key: string;
  is_visible: boolean;
};

type SuperAdminModalMode = 'apply' | 'restore' | 'unlock';

export default function HRM() {
  const [token, setToken] = useState('');
  const [userRoles, setUserRoles] = useState<string[]>([]);
  const [userPermissions, setUserPermissions] = useState<string[]>([]);
  const [isAdminUser, setIsAdminUser] = useState(false);
  const [accessReady, setAccessReady] = useState(false);
  const [widgetVisibility, setWidgetVisibility] = useState<Record<string, boolean>>({});
  const [, setWidgetToggleLoadingKey] = useState('');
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
  const [activeEmployees, setActiveEmployees] = useState(0);
  const [attendanceRate, setAttendanceRate] = useState(0);
  const [departmentsCount, setDepartmentsCount] = useState(0);
  const [designationsCount, setDesignationsCount] = useState(0);
  const [totalEmployees, setTotalEmployees] = useState(0);
  const [todayAttendance, setTodayAttendance] = useState(0);
  const [pendingLeaves, setPendingLeaves] = useState(0);
  const [totalPayrolls, setTotalPayrolls] = useState(0);
  const [pendingPayrolls, setPendingPayrolls] = useState(0);
  const [processedPayrolls, setProcessedPayrolls] = useState(0);
  const [loading, setLoading] = useState(true);
  const router = useRouter();
  const apiClient = createApiClient();

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) {
      router.push('/');
    } else {
      setToken(storedToken);
    }
  }, [router]);

  useEffect(() => {
    if (token) {
      fetchAccessProfile();
      fetchDashboardData();
    }
  }, [token]);

  const fetchAccessProfile = async () => {
    try {
      const userRes = await apiClient.get('/user', {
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

      setUserRoles(Array.from(new Set(roleNames)));
      setUserPermissions(Array.from(new Set(permissionNames.filter(Boolean))));
      setIsAdminUser(adminUser);

      try {
        const widgetRes = await apiClient.get('/dashboard/widgets/me', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const widgetMap = widgetRes.data?.data?.widgets || {};
        const controlsLocked = Boolean(widgetRes.data?.data?.widget_controls_locked);
        setWidgetVisibility(widgetMap);
        setWidgetControlsLocked(controlsLocked);
      } catch (widgetError) {
        console.error('Error fetching HRM widget visibility:', widgetError);
        setWidgetVisibility({});
        setWidgetControlsLocked(false);
      }
    } catch (error) {
      console.error('Error fetching HRM access profile:', error);
      setUserRoles([]);
      setUserPermissions([]);
      setIsAdminUser(false);
      setWidgetVisibility({});
      setWidgetControlsLocked(false);
    } finally {
      setAccessReady(true);
    }
  };

  const fetchDashboardData = async () => {
    try {
      setLoading(true);
      
      // Fetch all employees
      const employeesResponse = await apiClient.get('/hr/employees', {
        headers: { Authorization: `Bearer ${token}` },
        params: { per_page: 1000 } // Get all employees
      });
      const employeesData = employeesResponse.data.data || employeesResponse.data;
      const totalEmployeesCount = Array.isArray(employeesData) ? employeesData.length : 0;
      const activeEmployeesCount = Array.isArray(employeesData) 
        ? employeesData.filter((emp: any) => emp.status === 'active').length
        : 0;
      setTotalEmployees(totalEmployeesCount);
      setActiveEmployees(activeEmployeesCount);

      // Fetch departments count
      const departmentsResponse = await apiClient.get('/hr/departments', {
        headers: { Authorization: `Bearer ${token}` },
        params: { per_page: 1000 } // Get all departments
      });
      const departmentsCount = departmentsResponse.data.total || 
                               (departmentsResponse.data.data ? departmentsResponse.data.data.length : 0);
      setDepartmentsCount(departmentsCount);

      // Fetch designations count
      const designationsResponse = await apiClient.get('/hr/designations', {
        headers: { Authorization: `Bearer ${token}` },
        params: { per_page: 1000 } // Get all designations
      });
      const designationsCount = designationsResponse.data.total || 
                                 (designationsResponse.data.data ? designationsResponse.data.data.length : 0);
      setDesignationsCount(designationsCount);

      // Fetch today's attendance
      const today = new Date().toISOString().split('T')[0];
      const attendanceResponse = await apiClient.get('/hr/attendance', {
        headers: { Authorization: `Bearer ${token}` },
        params: { date: today, per_page: 1000 }
      });
      
      const attendanceData = attendanceResponse.data.data || attendanceResponse.data;
      const todayAttendanceCount = Array.isArray(attendanceData) ? attendanceData.length : 0;
      setTodayAttendance(todayAttendanceCount);
      
      // Calculate attendance rate
      if (Array.isArray(attendanceData) && attendanceData.length > 0) {
        const presentCount = attendanceData.filter((record: any) => record.status === 'present').length;
        const totalRecords = attendanceData.length;
        const rate = totalRecords > 0 ? Math.round((presentCount / totalRecords) * 100) : 0;
        setAttendanceRate(rate);
      } else {
        setAttendanceRate(0);
      }

      // Fetch pending leaves
      const leavesResponse = await apiClient.get('/hr/leaves', {
        headers: { Authorization: `Bearer ${token}` },
        params: { status: 'pending', per_page: 1000 } // Get all pending leaves
      });
      const leavesData = leavesResponse.data.data || leavesResponse.data;
      const pendingLeavesCount = Array.isArray(leavesData) ? leavesData.length : 0;
      setPendingLeaves(pendingLeavesCount);

      // Fetch payroll statistics
      const payrollsResponse = await apiClient.get('/hr/payrolls', {
        headers: { Authorization: `Bearer ${token}` },
        params: { per_page: 1000 } // Get all payrolls
      });
      const payrollsData = payrollsResponse.data.data || payrollsResponse.data;
      const totalPayrollsCount = Array.isArray(payrollsData) ? payrollsData.length : 0;
      const pendingPayrollsCount = Array.isArray(payrollsData) 
        ? payrollsData.filter((payroll: any) => payroll.status === 'pending').length
        : 0;
      const processedPayrollsCount = Array.isArray(payrollsData) 
        ? payrollsData.filter((payroll: any) => payroll.status === 'processed').length
        : 0;
      setTotalPayrolls(totalPayrollsCount);
      setPendingPayrolls(pendingPayrollsCount);
      setProcessedPayrolls(processedPayrollsCount);
      
    } catch (error) {
      console.error('Error fetching dashboard data:', error);
      // Set default values if API fails
      setActiveEmployees(0);
      setAttendanceRate(0);
      setDepartmentsCount(0);
      setDesignationsCount(0);
      setTotalEmployees(0);
      setTodayAttendance(0);
      setPendingLeaves(0);
      setTotalPayrolls(0);
      setPendingPayrolls(0);
      setProcessedPayrolls(0);
    } finally {
      setLoading(false);
    }
  };

  const hasAnyPermission = (keywords: string[]) => {
    if (isAdminUser) return true;
    return userPermissions.some((permission) => keywords.some((keyword) => permission.includes(keyword)));
  };

  const hrmModules: HrmModuleCard[] = [
    {
      id: 'hrm-candidates',
      name: 'Candidates',
      icon: '/icons/hrm/candidate-search.png',
      path: '/dashboard/hrm/candidates',
      description: 'Manage candidate profiles and hiring pipeline',
      color: 'from-rose-500 to-pink-500',
      bgColor: 'from-rose-50 to-pink-50',
      getStats: () => loading ? '...' : 'Candidate Pipeline',
      accessKeywords: ['view_candidates', 'create_candidates', 'edit_candidates', 'delete_candidates']
    },
    {
      id: 'hrm-employees',
      name: 'Employees',
      icon: '/icons/hrm/team.png',
      path: '/dashboard/hrm/employees',
      description: 'Manage employee records',
      color: 'from-blue-500 to-cyan-500',
      bgColor: 'from-blue-50 to-cyan-50',
      getStats: () => loading ? '...' : `${totalEmployees} Employees`,
      accessKeywords: ['view_employees', 'create_employees', 'edit_employees', 'delete_employees']
    },
    {
      id: 'hrm-departments',
      name: 'Departments',
      icon: '/icons/hrm/org-chart.png',
      path: '/dashboard/hrm/departments',
      description: 'Manage company departments',
      color: 'from-green-500 to-emerald-500',
      bgColor: 'from-green-50 to-emerald-50',
      getStats: () => loading ? '...' : `${departmentsCount} Departments`,
      accessKeywords: ['view_departments', 'create_departments', 'edit_departments', 'delete_departments']
    },
    {
      id: 'hrm-designations',
      name: 'Designations',
      icon: '/icons/hrm/employee-id-card.png',
      path: '/dashboard/hrm/designations',
      description: 'Manage job positions',
      color: 'from-purple-500 to-indigo-500',
      bgColor: 'from-purple-50 to-indigo-50',
      getStats: () => loading ? '...' : `${designationsCount} Positions`,
      accessKeywords: ['view_designations', 'create_designations', 'edit_designations', 'delete_designations']
    },
    {
      id: 'hrm-attendance',
      name: 'Attendance',
      icon: '/icons/hrm/attendance-calendar.png',
      path: '/dashboard/hrm/attendance',
      description: 'Track employee attendance',
      color: 'from-orange-500 to-red-500',
      bgColor: 'from-orange-50 to-red-50',
      getStats: () => loading ? '...' : `${todayAttendance} Marked Today`,
      accessKeywords: ['view_attendance', 'create_attendance', 'edit_attendance', 'delete_attendance']
    },
    {
      id: 'hrm-leaves',
      name: 'Leaves',
      icon: '/icons/hrm/leave-holiday.png',
      path: '/dashboard/hrm/leaves',
      description: 'Manage leave requests',
      color: 'from-teal-500 to-green-500',
      bgColor: 'from-teal-50 to-green-50',
      getStats: () => loading ? '...' : `${pendingLeaves} Pending Requests`,
      accessKeywords: ['view_leaves', 'create_leaves', 'approve_leaves', 'reject_leaves']
    },
    {
      id: 'hrm-roles',
      name: 'Roles & Privileges',
      icon: '/icons/hrm/kitchen-team.png',
      path: '/dashboard/hrm/roles',
      description: 'Manage user roles and permissions',
      color: 'from-indigo-500 to-purple-500',
      bgColor: 'from-indigo-50 to-purple-50',
      getStats: () => loading ? '...' : 'Access Control',
      accessKeywords: ['view_roles', 'create_roles', 'edit_roles', 'delete_roles', 'assign_roles', 'view_permissions', 'create_permissions', 'edit_permissions', 'delete_permissions']
    },
    {
      id: 'hrm-payroll',
      name: 'Payroll',
      icon: '/icons/hrm/salary-envelope.png',
      path: '/dashboard/hrm/payroll',
      description: 'Process payroll and salaries',
      color: 'from-yellow-500 to-orange-500',
      bgColor: 'from-yellow-50 to-orange-50',
      getStats: () => loading ? '...' : `${pendingPayrolls} Pending`,
      accessKeywords: ['view_payrolls', 'create_payrolls', 'edit_payrolls', 'delete_payrolls']
    },
  ];

  const hrmExtraWidgets = [
    { id: 'hrm-hero-active-employees', name: 'HRM Hero Active Employees' },
    { id: 'hrm-hero-attendance-rate', name: 'HRM Hero Attendance Rate' },
    { id: 'hrm-hero-departments', name: 'HRM Hero Departments' },
    { id: 'hrm-modules-section', name: 'HRM Modules Section' },
  ];
  const allHrmWidgetItems = [
    ...hrmModules.map((module) => ({ id: module.id, name: module.name })),
    ...hrmExtraWidgets,
  ];
  const isWidgetVisible = (widgetKey: string) => widgetVisibility[widgetKey] !== false;

  const isSalesRefOnly =
    !isAdminUser && userRoles.length > 0 && userRoles.every((role) => role === 'sales ref');

  const visibleHrmModules = hrmModules.filter((module) => {
    if (widgetVisibility[module.id] === false) return false;
    if (isAdminUser) return true;
    if (module.name === 'Leaves') {
      // All employees should be able to open leave requests.
      return true;
    }
    if (isSalesRefOnly) {
      return module.name === 'Leaves';
    }
    return hasAnyPermission(module.accessKeywords);
  });

  const isModulesSectionVisible = isWidgetVisible('hrm-modules-section');
  const isHeroActiveEmployeesVisible = isWidgetVisible('hrm-hero-active-employees');
  const isHeroAttendanceRateVisible = isWidgetVisible('hrm-hero-attendance-rate');
  const isHeroDepartmentsVisible = isWidgetVisible('hrm-hero-departments');

  const setMyWidgetVisibility = async (widgetKey: string, isVisible: boolean) => {
    try {
      setWidgetToggleLoadingKey(widgetKey);
      await apiClient.put(
        '/dashboard/widgets/me',
        {
          widget_key: widgetKey,
          is_visible: isVisible,
        },
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      setWidgetVisibility((prev) => ({
        ...prev,
        [widgetKey]: isVisible,
      }));
    } catch (error) {
      console.error('Error updating HRM widget visibility:', error);
    } finally {
      setWidgetToggleLoadingKey('');
    }
  };

  const allHrmWidgetKeys = [...hrmModules.map((module) => module.id)];
  const hiddenWidgetCount = allHrmWidgetKeys.filter((key) => widgetVisibility[key] === false).length;

  const restoreAllHiddenWidgets = async () => {
    const hiddenKeys = allHrmWidgetKeys.filter((key) => widgetVisibility[key] === false);
    if (hiddenKeys.length === 0) return;

    try {
      for (const key of hiddenKeys) {
        await apiClient.put(
          '/dashboard/widgets/me',
          {
            widget_key: key,
            is_visible: true,
          },
          {
            headers: { Authorization: `Bearer ${token}` },
          }
        );
      }

      setWidgetVisibility((prev) => {
        const next = { ...prev };
        hiddenKeys.forEach((key) => {
          next[key] = true;
        });
        return next;
      });
    } catch (error) {
      console.error('Error restoring HRM widgets:', error);
    }
  };

  const stageWidgetVisibilityChange = (widgetKey: string, isVisible: boolean) => {
    if (widgetControlsLocked) return;
    setWidgetVisibilitySnapshot((prev) => prev ?? widgetVisibility);
    setWidgetVisibility((prev) => ({
      ...prev,
      [widgetKey]: isVisible,
    }));
    setPendingWidgetChanges((prev) => {
      const remaining = prev.filter((entry) => entry.widget_key !== widgetKey);
      return [...remaining, { widget_key: widgetKey, is_visible: isVisible }];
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

  const openSuperAdminConfirmation = (
    changes: WidgetVisibilityChange[] = [],
    mode: SuperAdminModalMode = 'apply'
  ) => {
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
    if (superAdminModalMode !== 'apply') return;
    if (!pendingWidgetChanges.length) return;
    if (!superAdminEmail.trim() || !superAdminPassword) {
      alert('Please enter Super Admin email and password.');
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
      setWidgetControlsLocked(true);
      setShowSuperAdminConfirmModal(false);
      setPendingWidgetChanges([]);
      setWidgetVisibilitySnapshot(null);
      setSuperAdminEmail('');
      setSuperAdminPassword('');
    } catch (error) {
      console.error('Error applying HRM widget visibility changes:', error);
      alert('Super Admin confirmation failed or widget update failed.');
    } finally {
      setSuperAdminConfirmLoading(false);
    }
  };

  const restoreAllHiddenWidgetsStaged = () => {
    if (widgetControlsLocked) return;
    const hiddenKeys = allHrmWidgetItems
      .map((item) => item.id)
      .filter((key) => widgetVisibility[key] === false);
    if (!hiddenKeys.length) return;

    setWidgetVisibilitySnapshot((prev) => prev ?? widgetVisibility);
    setWidgetVisibility((prev) => {
      const next = { ...prev };
      hiddenKeys.forEach((key) => {
        next[key] = true;
      });
      return next;
    });
    setPendingWidgetChanges((prev) => {
      const mutable = [...prev];
      hiddenKeys.forEach((key) => {
        const remaining = mutable.filter((entry) => entry.widget_key !== key);
        remaining.push({ widget_key: key, is_visible: true });
        mutable.splice(0, mutable.length, ...remaining);
      });
      return mutable;
    });
  };

  const hiddenWidgetCountManaged = allHrmWidgetItems.filter((item) => widgetVisibility[item.id] === false).length;

  const restoreHiddenWidgetsAfterFix = () => {
    const hiddenKeys = allHrmWidgetItems
      .map((item) => item.id)
      .filter((key) => widgetVisibility[key] === false);
    if (!hiddenKeys.length) {
      alert('All widgets are already visible.');
      return;
    }
    openSuperAdminConfirmation(
      hiddenKeys.map((key) => ({ widget_key: key, is_visible: true })),
      'restore'
    );
  };

  const showRestoreWidgetList = () => {
    if (!superAdminEmail.trim() || !superAdminPassword) {
      alert('Please enter Super Admin email and password.');
      return;
    }
    setRestoreWidgetListVisible(true);
  };

  const restoreHiddenWidgetOneByOne = async (widgetKey: string) => {
    if (!superAdminEmail.trim() || !superAdminPassword) {
      alert('Please enter Super Admin email and password.');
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
      setWidgetVisibility((prev) => ({ ...prev, [widgetKey]: true }));
      setPendingWidgetChanges((prev) => prev.filter((change) => change.widget_key !== widgetKey));
    } catch (error) {
      console.error('Error restoring HRM widget:', error);
      alert('Failed to restore widget. Please verify Super Admin credentials and try again.');
    } finally {
      setRestoreWidgetLoadingKey(null);
    }
  };

  const openUnlockWidgetsAfterFix = () => {
    openSuperAdminConfirmation([], 'unlock');
  };

  const unlockWidgetControls = async () => {
    if (superAdminModalMode !== 'unlock') return;
    if (!superAdminEmail.trim() || !superAdminPassword) {
      alert('Please enter Super Admin email and password.');
      return;
    }
    const fallbackWidgetKey = allHrmWidgetItems[0]?.id ?? 'hrm-employees';
    const fallbackVisibility = isWidgetVisible(fallbackWidgetKey);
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
      setWidgetControlsLocked(false);
      setShowSuperAdminConfirmModal(false);
      setSuperAdminModalMode('apply');
      setRestoreWidgetListVisible(false);
      setRestoreWidgetLoadingKey(null);
      setSuperAdminEmail('');
      setSuperAdminPassword('');
      setPendingWidgetChanges([]);
      setWidgetVisibilitySnapshot(null);
    } catch (error) {
      console.error('Error unlocking HRM widget controls:', error);
      alert('Failed to unlock widget controls. Please verify Super Admin credentials and try again.');
    } finally {
      setSuperAdminConfirmLoading(false);
    }
  };

  if (!token || !accessReady) {
    return (
      <div className="min-h-screen bg-stone-50 flex items-center justify-center">
        <PageSkeleton />
      </div>
    );
  }

  const hideBtn =
    'relative z-10 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600';
  const HideIcon = () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3.5 w-3.5" aria-hidden="true">
      <path strokeLinecap="round" d="M6 6l12 12M18 6L6 18" />
    </svg>
  );

  const heroStats = [
    isHeroActiveEmployeesVisible && {
      key: 'hrm-hero-active-employees',
      label: 'Active employees',
      value: loading ? '–' : String(activeEmployees),
      note: loading ? '' : `of ${totalEmployees} on record`,
    },
    isHeroAttendanceRateVisible && {
      key: 'hrm-hero-attendance-rate',
      label: 'Present today',
      value: loading ? '–' : `${attendanceRate}%`,
      note: loading ? '' : `${todayAttendance} marked`,
    },
    isHeroDepartmentsVisible && {
      key: 'hrm-hero-departments',
      label: 'Departments',
      value: loading ? '–' : String(departmentsCount),
      note: loading ? '' : `${designationsCount} positions`,
    },
  ].filter(Boolean) as { key: string; label: string; value: string; note: string }[];

  return (
    <div>
      <main className="w-full">

        {heroStats.length > 0 && (
          <dl
            className="page-enter grid grid-cols-1 divide-y divide-stone-100 rounded-lg border border-stone-200 bg-white sm:grid-cols-3 sm:divide-x sm:divide-y-0"
            style={{ '--enter-delay': '60ms' } as React.CSSProperties}
          >
            {heroStats.map((stat) => (
              <div key={stat.key} className="flex items-start justify-between gap-2 px-5 py-4">
                <div>
                  <dt className="text-sm text-stone-500">{stat.label}</dt>
                  <dd className="mt-1 text-3xl font-semibold tabular-nums tracking-tight text-stone-900">{stat.value}</dd>
                  {stat.note && <dd className="mt-0.5 text-xs tabular-nums text-stone-500">{stat.note}</dd>}
                </div>
                {!widgetControlsLocked && (
                  <button
                    type="button"
                    onClick={() => stageWidgetVisibilityChange(stat.key, false)}
                    className={`${hideBtn} -mr-1.5 -mt-1`}
                    aria-label={`Hide ${stat.label}`}
                    title="Hide"
                  >
                    <HideIcon />
                  </button>
                )}
              </div>
            ))}
          </dl>
        )}

        {isModulesSectionVisible && (
          <section aria-labelledby="hrm-modules-heading" className="mt-8">
            <div className="flex items-center justify-between">
              <h2 id="hrm-modules-heading" className="text-sm font-medium text-stone-500">Sections</h2>
              {!widgetControlsLocked && (
                <button
                  type="button"
                  onClick={() => stageWidgetVisibilityChange('hrm-modules-section', false)}
                  className={hideBtn}
                  aria-label="Hide HRM sections"
                  title="Hide section"
                >
                  <HideIcon />
                </button>
              )}
            </div>

            <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
              {visibleHrmModules.map((module, index) => (
                <div
                  key={module.id}
                  style={{ '--enter-delay': `${100 + index * 40}ms` } as React.CSSProperties}
                  className="page-enter group relative flex items-start gap-4 rounded-lg border border-stone-200 bg-white p-4 transition-colors hover:border-stone-300"
                >
                  {/* Stretched link: whole card is clickable; hide button sits above it. */}
                  <Link
                    href={module.path}
                    className="absolute inset-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                    aria-label={`Open ${module.name}`}
                  />
                  <img src={module.icon} alt="" aria-hidden="true" className="h-12 w-12 shrink-0 object-contain" draggable={false} />
                  <div className="min-w-0 flex-1">
                    <h3 className="text-[15px] font-semibold leading-snug text-stone-900">{module.name}</h3>
                    <p className="mt-0.5 text-sm leading-snug text-stone-500">{module.description}</p>
                    <p className="mt-2 text-xs tabular-nums text-stone-400">{module.getStats()}</p>
                  </div>
                  {!widgetControlsLocked ? (
                    <button
                      type="button"
                      onClick={() => stageWidgetVisibilityChange(module.id, false)}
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
              ))}
            </div>

            {visibleHrmModules.length === 0 && (
              <p className="mt-3 rounded-md border border-stone-200 bg-white px-4 py-3 text-sm text-stone-600">
                No HRM sections are assigned to your role yet. Ask an administrator for access.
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
                    <p className="mb-2 text-xs font-semibold uppercase tracking-[0.1em] text-indigo-700">Hidden widgets</p>
                    {pendingWidgetChanges.length === 0 ? (
                      <p className="text-sm text-indigo-800">All hidden widgets are restored.</p>
                    ) : (
                      <div className="max-h-56 space-y-2 overflow-y-auto">
                        {pendingWidgetChanges.map((change) => {
                          const widgetName =
                            allHrmWidgetItems.find((item) => item.id === change.widget_key)?.name ?? change.widget_key;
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
      </main>
    </div>
  );
}