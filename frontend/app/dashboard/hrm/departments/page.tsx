'use client';

import { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import axios from '@/lib/http';
import { DEPARTMENT_LIST_GROUPS, DEPARTMENT_LIST_OPTIONS, DEPARTMENT_LIST_ROWS } from './departmentList';

interface Department {
  id: number;
  name: string;
  category?: string | null;
  sort_order?: number | null;
  description: string;
  created_at: string;
  updated_at: string;
}

type WidgetVisibilityChange = {
  widget_key: string;
  is_visible: boolean;
};

type SuperAdminModalMode = 'apply' | 'restore' | 'unlock';

export default function Departments() {
  const [token, setToken] = useState('');
  const [departments, setDepartments] = useState<Department[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(false);
  const [listLoading, setListLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');
  const [apiError, setApiError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editingDepartment, setEditingDepartment] = useState<Department | null>(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showDefaultDepartmentModal, setShowDefaultDepartmentModal] = useState(false);
  const [departmentToDelete, setDepartmentToDelete] = useState<Department | null>(null);
  const [deletingDepartment, setDeletingDepartment] = useState(false);
  const [savingDefaultDepartments, setSavingDefaultDepartments] = useState(false);
  const [showMessageModal, setShowMessageModal] = useState(false);
  const [messageModalTitle, setMessageModalTitle] = useState('');
  const [messageModalBody, setMessageModalBody] = useState('');
  const [messageModalType, setMessageModalType] = useState<'error' | 'success'>('error');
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

  // Form fields
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const departmentWidgetItems = [
    { id: 'hrm-departments-nav-back-button', name: 'Departments Back Button' },
    { id: 'hrm-departments-nav-logout-button', name: 'Departments Logout Button' },
    { id: 'hrm-departments-hero-card', name: 'Departments Hero Card' },
    { id: 'hrm-departments-hero-title', name: 'Departments Hero Title' },
    { id: 'hrm-departments-hero-subtitle', name: 'Departments Hero Subtitle' },
    { id: 'hrm-departments-hero-stats', name: 'Departments Hero Stats' },
    { id: 'hrm-departments-hero-add-button', name: 'Add Department Button' },
    { id: 'hrm-departments-list-card', name: 'Department List Card' },
    { id: 'hrm-departments-list-heading', name: 'Department List Heading' },
    { id: 'hrm-departments-list-filter-controls', name: 'Department Filter Controls' },
    { id: 'hrm-departments-list-table-headings', name: 'Department Table Headings' },
    { id: 'hrm-departments-row-action-buttons', name: 'Department Row Action Buttons' },
    { id: 'hrm-departments-pagination-controls', name: 'Department Pagination Controls' },
    { id: 'hrm-departments-form-pane', name: 'Department Form Pane' },
    { id: 'hrm-departments-form-heading', name: 'Department Form Heading' },
    { id: 'hrm-departments-form-action-buttons', name: 'Department Form Action Buttons' },
    { id: 'hrm-departments-delete-modal-pane', name: 'Delete Confirmation Pane' },
    { id: 'hrm-departments-delete-modal-heading', name: 'Delete Confirmation Heading' },
    { id: 'hrm-departments-delete-modal-action-buttons', name: 'Delete Confirmation Action Buttons' },
    { id: 'hrm-departments-message-modal-pane', name: 'Message Modal Pane' },
    { id: 'hrm-departments-message-modal-heading', name: 'Message Modal Heading' },
  ];
  const isWidgetVisible = (widgetKey: string) => widgetVisibility[widgetKey] !== false;

  const filteredDepartments = useMemo(() => {
    const keyword = searchTerm.trim().toLowerCase();
    if (!keyword) return departments;

    return departments.filter((department) =>
      department.name?.toLowerCase().includes(keyword) ||
      String(department.category || '').toLowerCase().includes(keyword) ||
      String(department.description || '').toLowerCase().includes(keyword)
    );
  }, [departments, searchTerm]);

  const pageSize = 10;
  const totalPages = Math.max(1, Math.ceil(filteredDepartments.length / pageSize));
  const startIndex = (currentPage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, filteredDepartments.length);
  const paginatedDepartments = filteredDepartments.slice(startIndex, startIndex + pageSize);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm]);

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) {
      router.push('/');
    } else {
      setToken(storedToken);
      setApiError(null);
      fetchDepartments(storedToken);
      fetchWidgetVisibility(storedToken);
    }
  }, [router]);

  const fetchDepartments = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;
    
    try {
      const response = await axios.get('/api/hr/departments', {
        headers: { Authorization: `Bearer ${tokenToUse}`, Accept: 'application/json' },
      });
      setDepartments(response.data.data || []);
      setCurrentPage(1);
    } catch (error) {
      const err: any = error;
      console.error('Error fetching departments:', err?.response?.status, err?.response?.data || err?.message);
      setApiError(
        err?.response?.data?.message ||
        err?.response?.data?.error ||
        `Failed to fetch departments (${err?.response?.status || 'network error'})`
      );
    } finally {
      setListLoading(false);
    }
  };

  const fetchWidgetVisibility = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;
    try {
      const response = await axios.get('/api/dashboard/widgets/me', {
        headers: { Authorization: `Bearer ${tokenToUse}`, Accept: 'application/json' },
      });
      const widgetMap = response.data?.data?.widgets || {};
      const controlsLocked = Boolean(response.data?.data?.widget_controls_locked);
      setWidgetVisibility(widgetMap);
      setWidgetControlsLocked(controlsLocked);
    } catch (error) {
      const err: any = error;
      console.error('Error fetching department widget visibility:', err?.response?.status, err?.response?.data || err?.message);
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

  const applyWidgetVisibilityChanges = async () => {
    if (superAdminModalMode !== 'apply') return;
    if (!pendingWidgetChanges.length) return;
    if (!superAdminEmail.trim() || !superAdminPassword) {
      showModalMessage('Widget Update Failed', 'Please enter Super Admin email and password.', 'error');
      return;
    }
    try {
      setSuperAdminConfirmLoading(true);
      for (const change of pendingWidgetChanges) {
        await axios.put(
          '/api/dashboard/widgets/me',
          {
            widget_key: change.widget_key,
            is_visible: change.is_visible,
            super_admin_email: superAdminEmail.trim(),
            super_admin_password: superAdminPassword,
            lock_widget_controls: true,
          },
          { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } }
        );
      }
      setWidgetControlsLocked(true);
      setShowSuperAdminConfirmModal(false);
      setPendingWidgetChanges([]);
      setWidgetVisibilitySnapshot(null);
      setSuperAdminEmail('');
      setSuperAdminPassword('');
    } catch (error) {
      const err: any = error;
      console.error('Error applying department widget changes:', err?.response?.status, err?.response?.data || err?.message);
      showModalMessage('Widget Update Failed', 'Super Admin confirmation failed or widget update failed.', 'error');
    } finally {
      setSuperAdminConfirmLoading(false);
    }
  };

  const showRestoreWidgetList = () => {
    if (!superAdminEmail.trim() || !superAdminPassword) {
      showModalMessage('Super Admin Required', 'Please enter Super Admin email and password.', 'error');
      return;
    }
    setRestoreWidgetListVisible(true);
  };

  const restoreHiddenWidgetOneByOne = async (widgetKey: string) => {
    if (!superAdminEmail.trim() || !superAdminPassword) {
      showModalMessage('Super Admin Required', 'Please enter Super Admin email and password.', 'error');
      return;
    }
    try {
      setRestoreWidgetLoadingKey(widgetKey);
      await axios.put(
        '/api/dashboard/widgets/me',
        {
          widget_key: widgetKey,
          is_visible: true,
          super_admin_email: superAdminEmail.trim(),
          super_admin_password: superAdminPassword,
          lock_widget_controls: true,
        },
        { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } }
      );
      setWidgetVisibility((prev) => ({ ...prev, [widgetKey]: true }));
      setPendingWidgetChanges((prev) => prev.filter((change) => change.widget_key !== widgetKey));
    } catch (error) {
      const err: any = error;
      console.error('Error restoring department widget:', err?.response?.status, err?.response?.data || err?.message);
      showModalMessage('Restore Failed', 'Failed to restore widget.', 'error');
    } finally {
      setRestoreWidgetLoadingKey(null);
    }
  };

  const unlockWidgetControls = async () => {
    if (superAdminModalMode !== 'unlock') return;
    if (!superAdminEmail.trim() || !superAdminPassword) {
      showModalMessage('Super Admin Required', 'Please enter Super Admin email and password.', 'error');
      return;
    }
    const fallbackWidgetKey = departmentWidgetItems[0]?.id ?? 'hrm-departments-hero-card';
    const fallbackVisibility = isWidgetVisible(fallbackWidgetKey);
    try {
      setSuperAdminConfirmLoading(true);
      await axios.put(
        '/api/dashboard/widgets/me',
        {
          widget_key: fallbackWidgetKey,
          is_visible: fallbackVisibility,
          super_admin_email: superAdminEmail.trim(),
          super_admin_password: superAdminPassword,
          lock_widget_controls: false,
        },
        { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } }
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
      const err: any = error;
      console.error('Error unlocking department widgets:', err?.response?.status, err?.response?.data || err?.message);
      showModalMessage('Unlock Failed', 'Failed to unlock widget controls.', 'error');
    } finally {
      setSuperAdminConfirmLoading(false);
    }
  };

  const resetForm = () => {
    setName('');
    setDescription('');
    setEditingDepartment(null);
  };

  const showModalMessage = (
    title: string,
    body: string,
    type: 'error' | 'success' = 'error'
  ) => {
    setMessageModalTitle(title);
    setMessageModalBody(body);
    setMessageModalType(type);
    setShowMessageModal(true);
  };

  const extractApiErrorMessage = (error: any, fallback: string) => {
    const validationErrors = error?.response?.data?.errors;
    if (validationErrors && typeof validationErrors === 'object') {
      const flattenedErrors = Object.values(validationErrors)
        .flat()
        .map((item) => String(item))
        .filter(Boolean);
      if (flattenedErrors.length > 0) {
        return flattenedErrors.join(', ');
      }
    }

    const message =
      error?.response?.data?.message ||
      error?.response?.data?.error ||
      error?.message ||
      fallback;

    if (
      typeof message === 'string' &&
      (message.toLowerCase().includes('foreign key') ||
        message.toLowerCase().includes('constraint fails'))
    ) {
      return 'This department cannot be deleted because it is used by employee records. Reassign or remove those employees first.';
    }

    return message;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalizedName = name.trim();
    const normalizedDescription = description.trim();

    if (!normalizedName) {
      showModalMessage('Save Failed', 'Department name is required.', 'error');
      return;
    }

    const hasDuplicateName = departments.some((department) => {
      const isSameDepartment = editingDepartment && department.id === editingDepartment.id;
      if (isSameDepartment) return false;
      return String(department.name || '').trim().toLowerCase() === normalizedName.toLowerCase();
    });

    if (hasDuplicateName) {
      showModalMessage('Save Failed', 'A department with this name already exists.', 'error');
      return;
    }

    setLoading(true);

    const departmentData = {
      name: normalizedName,
      description: normalizedDescription || null,
    };

    try {
      if (editingDepartment) {
        await axios.put(`/api/hr/departments/${editingDepartment.id}`, departmentData, {
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        });
      } else {
        await axios.post('/api/hr/departments', departmentData, {
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        });
      }
      fetchDepartments();
      setShowForm(false);
      resetForm();
    } catch (error) {
      const err: any = error;
      console.error('Error saving department:', err?.response?.status, err?.response?.data || err?.message);
      showModalMessage(
        'Save Failed',
        extractApiErrorMessage(err, 'Failed to save department. Please try again.'),
        'error'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSaveDefaultDepartments = async () => {
    setSavingDefaultDepartments(true);
    setApiError(null);

    try {
      const response = await axios.post(
        '/api/hr/departments/save-default-list',
        // Send the list in the order shown, with each department's category.
        { departments: DEPARTMENT_LIST_ROWS },
        { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } }
      );

      const createdCount = Number(response?.data?.data?.created_count || 0);
      const existingCount = Number(response?.data?.data?.existing_count || 0);
      const updatedCount = Number(response?.data?.data?.updated_count || 0);
      await fetchDepartments();
      setShowDefaultDepartmentModal(false);
      showModalMessage(
        'Default Departments Saved',
        `Added ${createdCount} new department(s). ${existingCount} already existed` +
          (updatedCount > 0 ? `, and ${updatedCount} of those were given their category.` : '.'),
        'success'
      );
    } catch (error) {
      const err: any = error;
      console.error('Error saving default departments:', err?.response?.status, err?.response?.data || err?.message);
      showModalMessage(
        'Save Failed',
        extractApiErrorMessage(err, 'Failed to save default department list. Please try again.'),
        'error'
      );
    } finally {
      setSavingDefaultDepartments(false);
    }
  };

  const handleEdit = (department: Department) => {
    setEditingDepartment(department);
    setName(department.name);
    setDescription(department.description);
    setShowForm(true);
  };

  const handleDelete = (department: Department) => {
    setDepartmentToDelete(department);
    setShowDeleteModal(true);
  };

  const confirmDelete = async () => {
    if (!departmentToDelete) return;
    setDeletingDepartment(true);
    try {
      await axios.delete(`/api/hr/departments/${departmentToDelete.id}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      setShowDeleteModal(false);
      setDepartmentToDelete(null);
      fetchDepartments();
    } catch (error) {
      const err: any = error;
      const status = err?.response?.status;
      const message = extractApiErrorMessage(err, 'Failed to delete department. Please try again.');
      setShowDeleteModal(false);
      setDepartmentToDelete(null);
      if (status && status >= 500) {
        console.error('Error deleting department:', status, err?.response?.data || err?.message);
      }
      showModalMessage('Delete Failed', message, 'error');
    } finally {
      setDeletingDepartment(false);
    }
  };

  // ---------- Presentation helpers ----------
  const accentPalette = [
    { badge: 'bg-emerald-600', soft: 'bg-emerald-50 text-emerald-700' },
    { badge: 'bg-cyan-600', soft: 'bg-cyan-50 text-cyan-700' },
    { badge: 'bg-violet-600', soft: 'bg-violet-50 text-violet-700' },
    { badge: 'bg-amber-600', soft: 'bg-amber-50 text-amber-700' },
    { badge: 'bg-rose-600', soft: 'bg-rose-50 text-rose-700' },
    { badge: 'bg-lime-600', soft: 'bg-lime-50 text-lime-700' },
  ];

  const accentFor = (value: string) => {
    let hash = 0;
    for (let i = 0; i < value.length; i += 1) hash = (hash * 31 + value.charCodeAt(i)) >>> 0;
    return accentPalette[hash % accentPalette.length];
  };

  const initialsFor = (value: string) =>
    String(value || '?')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((word) => word.charAt(0).toUpperCase())
      .join('') || '?';

  const formatDate = (value: string) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    return date.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
  };

  const relativeTime = (value: string) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const days = Math.floor((Date.now() - date.getTime()) / 86400000);
    if (days <= 0) return 'Today';
    if (days === 1) return 'Yesterday';
    if (days < 30) return `${days} days ago`;
    const months = Math.floor(days / 30);
    if (months < 12) return `${months} month${months > 1 ? 's' : ''} ago`;
    const years = Math.floor(months / 12);
    return `${years} year${years > 1 ? 's' : ''} ago`;
  };

  const now = new Date();
  const documentedCount = departments.filter((d) => String(d.description || '').trim()).length;
  const newThisMonth = departments.filter((d) => {
    const created = new Date(d.created_at);
    return created.getFullYear() === now.getFullYear() && created.getMonth() === now.getMonth();
  }).length;
  const latestDepartment = [...departments].sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  )[0];
  const documentedPercent = departments.length ? Math.round((documentedCount / departments.length) * 100) : 0;

  const statCards = [
    {
      label: 'Total departments',
      value: departments.length,
      hint: 'Across the organization',
      icon: 'M3 21h18M5 21V7l7-4 7 4v14M9 9h1m-1 4h1m4-4h1m-1 4h1M10 21v-4h4v4',
      tone: 'bg-emerald-50 text-emerald-700',
    },
    {
      label: 'New this month',
      value: newThisMonth,
      hint: now.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
      icon: 'M12 6v6l4 2m6-2a10 10 0 11-20 0 10 10 0 0120 0z',
      tone: 'bg-cyan-50 text-cyan-700',
    },
    {
      label: 'Documented',
      value: `${documentedPercent}%`,
      hint: `${documentedCount} with descriptions`,
      icon: 'M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z',
      tone: 'bg-violet-50 text-violet-700',
    },
    {
      label: 'Latest added',
      value: latestDepartment?.name || '—',
      hint: latestDepartment ? relativeTime(latestDepartment.created_at) : 'No departments yet',
      icon: 'M5 3v4M3 5h4M6 17v4m-2-2h4m5-16l2.286 6.857L21 12l-5.714 2.143L13 21l-2.286-6.857L5 12l5.714-2.143L13 3z',
      tone: 'bg-amber-50 text-amber-700',
    },
  ];

  const pageNumbers = (() => {
    const pages: (number | '…')[] = [];
    for (let p = 1; p <= totalPages; p += 1) {
      if (p === 1 || p === totalPages || Math.abs(p - currentPage) <= 1) pages.push(p);
      else if (pages[pages.length - 1] !== '…') pages.push('…');
    }
    return pages;
  })();

  const renderHideWidgetButton = (widgetKey: string) =>
    widgetControlsLocked ? null : (
      <button
        type="button"
        onClick={() => stageWidgetVisibilityChange(widgetKey, false)}
        className="absolute top-3 right-3 z-20 flex h-7 w-7 items-center justify-center rounded-full border border-stone-300 bg-white text-sm font-bold text-stone-600 shadow-sm transition hover:bg-stone-100"
        title="Hide this widget"
      >
        ×
      </button>
    );

  const inputClass =
    'w-full rounded-md border border-stone-200 bg-stone-50/60 px-4 py-3 text-sm text-stone-900 placeholder-stone-400 outline-none transition focus:border-stone-500 focus:bg-white focus:ring-2 focus:ring-emerald-600/20';

  const primaryButton =
    'inline-flex items-center justify-center gap-2 rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60';

  const secondaryButton =
    'inline-flex items-center justify-center gap-2 rounded-md border border-stone-200 bg-white px-4 py-2 text-sm font-medium text-stone-700 transition-colors hover:bg-stone-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60';

  if (!token) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <div className="flex items-center gap-3 text-stone-500">
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-stone-400 border-t-transparent" />
          <span className="text-sm font-medium">Loading departments…</span>
        </div>
      </div>
    );
  }

  return (
    <div>
      <main className="w-full space-y-6">
        {apiError && (
          <div className="flex items-start gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            <svg className="mt-0.5 h-5 w-5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
            </svg>
            <span className="flex-1">{apiError}</span>
            <button onClick={() => setApiError(null)} className="text-rose-400 hover:text-rose-700" title="Dismiss">×</button>
          </div>
        )}

        {/* Header */}
        {isWidgetVisible('hrm-departments-hero-card') && (
          <section className="page-enter relative border-b border-stone-200 pb-5">
            {renderHideWidgetButton('hrm-departments-hero-card')}

            <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between lg:pr-10">
              <div className="flex items-start gap-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-stone-100 text-stone-700">
                  <svg className="h-7 w-7" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 21h18M5 21V7l7-4 7 4v14M9 9h1m-1 4h1m4-4h1m-1 4h1M10 21v-4h4v4" />
                  </svg>
                </div>
                <div>
                  {isWidgetVisible('hrm-departments-hero-title') && (
                    <h2 className="text-lg font-semibold text-stone-900">Department Management</h2>
                  )}
                  {isWidgetVisible('hrm-departments-hero-subtitle') && (
                    <p className="mt-0.5 max-w-xl text-sm text-stone-500">
                      Shape your company structure — create, organize and maintain every team in one place.
                    </p>
                  )}
                </div>
              </div>

              {isWidgetVisible('hrm-departments-hero-add-button') && (
                <div className="flex flex-col gap-2 sm:flex-row lg:shrink-0">
                  <button
                    onClick={() => setShowDefaultDepartmentModal(true)}
                    disabled={savingDefaultDepartments}
                    className={secondaryButton}
                  >
                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 10h16M4 14h10M4 18h6" />
                    </svg>
                    {savingDefaultDepartments ? 'Saving defaults…' : 'Load default list'}
                  </button>
                  <button
                    onClick={() => {
                      resetForm();
                      setShowForm(true);
                    }}
                    className={primaryButton}
                  >
                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 5v14m-7-7h14" />
                    </svg>
                    Add department
                  </button>
                </div>
              )}
            </div>

            {isWidgetVisible('hrm-departments-hero-stats') && (
              <div className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {statCards.map((stat) => (
                  <div key={stat.label} className="rounded-lg bg-white p-4 ring-1 ring-inset ring-stone-200">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-medium text-stone-400">{stat.label}</p>
                      <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${stat.tone}`}>
                        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={stat.icon} />
                        </svg>
                      </span>
                    </div>
                    <p className="mt-2 truncate text-2xl font-bold tracking-tight text-stone-900" title={String(stat.value)}>
                      {listLoading ? <span className="inline-block h-7 w-16 animate-pulse rounded bg-stone-100" /> : stat.value}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-stone-500">{stat.hint}</p>
                    {stat.label === 'Documented' && (
                      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-stone-100">
                        <div className="h-full rounded-full bg-violet-500 transition-all duration-700" style={{ width: `${documentedPercent}%` }} />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Department list */}
        {isWidgetVisible('hrm-departments-list-card') && (
          <section className="relative overflow-hidden rounded-lg border border-stone-200/80 bg-white">
            {renderHideWidgetButton('hrm-departments-list-card')}

            <div className="flex flex-col gap-4 border-b border-stone-100 px-5 py-5 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
              {isWidgetVisible('hrm-departments-list-heading') && (
                <div>
                  <h2 className="flex items-center gap-2 text-lg font-bold text-stone-900">
                    All departments
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200">
                      {filteredDepartments.length}
                    </span>
                  </h2>
                  <p className="text-sm text-stone-500">Search, edit or remove departments.</p>
                </div>
              )}

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center lg:mr-8">
                {isWidgetVisible('hrm-departments-list-filter-controls') && (
                  <div className="relative w-full sm:w-80">
                    <svg className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-4.35-4.35M17 11a6 6 0 11-12 0 6 6 0 0112 0z" />
                    </svg>
                    <input
                      type="text"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder="Search name or description…"
                      className="w-full rounded-md border border-stone-200 bg-stone-50 py-2.5 pl-10 pr-9 text-sm text-stone-900 placeholder-stone-400 outline-none transition focus:border-stone-500 focus:bg-white focus:ring-2 focus:ring-emerald-600/20"
                    />
                    {searchTerm && (
                      <button
                        type="button"
                        onClick={() => setSearchTerm('')}
                        className="absolute right-2.5 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full bg-stone-200 text-xs text-stone-600 hover:bg-stone-300"
                        title="Clear search"
                      >
                        ×
                      </button>
                    )}
                  </div>
                )}
                <div className="inline-flex shrink-0 self-start rounded-xl bg-stone-100 p-1 sm:self-auto">
                  {(['table', 'grid'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setViewMode(mode)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold capitalize transition ${
                        viewMode === mode ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-500 hover:text-stone-800'
                      }`}
                    >
                      <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d={mode === 'table' ? 'M4 6h16M4 12h16M4 18h16' : 'M4 5h6v6H4zM14 5h6v6h-6zM4 15h6v6H4zM14 15h6v6h-6z'}
                        />
                      </svg>
                      {mode}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {listLoading ? (
              <div className="space-y-3 p-6">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="flex animate-pulse items-center gap-4">
                    <div className="h-10 w-10 rounded-lg bg-stone-100" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3 w-1/4 rounded bg-stone-100" />
                      <div className="h-3 w-2/3 rounded bg-stone-100" />
                    </div>
                  </div>
                ))}
              </div>
            ) : paginatedDepartments.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                <div className="flex h-16 w-16 items-center justify-center rounded-lg bg-white text-emerald-500 ring-1 ring-emerald-100">
                  <svg className="h-8 w-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M3 21h18M5 21V7l7-4 7 4v14M10 21v-4h4v4" />
                  </svg>
                </div>
                <h3 className="mt-4 text-base font-semibold text-stone-900">
                  {searchTerm ? 'No matching departments' : 'No departments yet'}
                </h3>
                <p className="mt-1 max-w-sm text-sm text-stone-500">
                  {searchTerm
                    ? `Nothing matches “${searchTerm}”. Try a different keyword.`
                    : 'Start by adding your first department, or load the default department list.'}
                </p>
                {searchTerm ? (
                  <button type="button" onClick={() => setSearchTerm('')} className={`mt-5 ${secondaryButton}`}>
                    Clear search
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      resetForm();
                      setShowForm(true);
                    }}
                    className={`mt-5 ${primaryButton}`}
                  >
                    Add department
                  </button>
                )}
              </div>
            ) : viewMode === 'table' ? (
              <div className="overflow-x-auto">
                <table className="min-w-full">
                  {isWidgetVisible('hrm-departments-list-table-headings') && (
                    <thead>
                      <tr className="bg-stone-50/80 text-left text-[11px] font-semibold text-stone-500">
                        <th className="px-6 py-3">Department</th>
                        <th className="px-6 py-3">Category</th>
                        <th className="px-6 py-3">Description</th>
                        <th className="px-6 py-3">Created</th>
                        <th className="px-6 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                  )}
                  <tbody className="divide-y divide-stone-100">
                    {paginatedDepartments.map((department) => {
                      const accent = accentFor(department.name || '');
                      return (
                        <tr key={department.id} className="group transition hover:bg-emerald-50/40">
                          <td className="whitespace-nowrap px-6 py-4">
                            <div className="flex items-center gap-3">
                              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${accent.badge} text-sm font-bold text-white`}>
                                {initialsFor(department.name)}
                              </span>
                              <div className="min-w-0">
                                <p className="truncate font-semibold text-stone-900">{department.name}</p>
                                <p className="text-xs text-stone-400">ID #{department.id}</p>
                              </div>
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-6 py-4 text-sm">
                            {department.category ? (
                              <span className="text-stone-700">{department.category}</span>
                            ) : (
                              <span className="text-stone-400">Added manually</span>
                            )}
                          </td>
                          <td className="max-w-md px-6 py-4 text-sm">
                            {department.description ? (
                              <p className="line-clamp-2 text-stone-600">{department.description}</p>
                            ) : (
                              <span className="inline-flex items-center rounded-md bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-400">
                                No description
                              </span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-6 py-4">
                            <p className="text-sm font-medium text-stone-700">{formatDate(department.created_at)}</p>
                            <p className="text-xs text-stone-400">{relativeTime(department.created_at)}</p>
                          </td>
                          <td className="whitespace-nowrap px-6 py-4 text-right">
                            {isWidgetVisible('hrm-departments-row-action-buttons') && (
                              <div className="inline-flex items-center gap-1 opacity-80 transition group-hover:opacity-100">
                                <button
                                  onClick={() => handleEdit(department)}
                                  className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-stone-600 ring-1 ring-inset ring-stone-200 transition hover:bg-emerald-50 hover:text-emerald-700 hover:ring-emerald-200"
                                >
                                  <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                                  </svg>
                                  Edit
                                </button>
                                <button
                                  onClick={() => handleDelete(department)}
                                  className="flex h-[30px] w-[30px] items-center justify-center rounded-lg text-stone-500 ring-1 ring-inset ring-stone-200 transition hover:bg-rose-50 hover:text-rose-600 hover:ring-rose-200"
                                  title="Delete"
                                >
                                  <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                  </svg>
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2 sm:p-6 xl:grid-cols-3 2xl:grid-cols-4">
                {paginatedDepartments.map((department) => {
                  const accent = accentFor(department.name || '');
                  return (
                    <div
                      key={department.id}
                      className="group relative flex flex-col rounded-lg border border-stone-200 bg-white p-5 transition hover:border-stone-300 hover:shadow-md"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <span className={`flex h-12 w-12 items-center justify-center rounded-lg ${accent.badge} text-base font-bold text-white`}>
                          {initialsFor(department.name)}
                        </span>
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${accent.soft}`}>
                          {relativeTime(department.created_at)}
                        </span>
                      </div>
                      <h3 className="mt-4 truncate text-base font-bold text-stone-900" title={department.name}>
                        {department.name}
                      </h3>
                      <p className="mt-0.5 truncate text-xs text-stone-500">{department.category || 'Added manually'}</p>
                      <p className="mt-1 line-clamp-3 min-h-[3.75rem] text-sm text-stone-500">
                        {department.description || <span className="italic text-stone-400">No description provided.</span>}
                      </p>
                      <div className="mt-4 flex items-center justify-between border-t border-stone-100 pt-3">
                        <span className="text-xs text-stone-400">{formatDate(department.created_at)}</span>
                        {isWidgetVisible('hrm-departments-row-action-buttons') && (
                          <div className="flex gap-1">
                            <button
                              onClick={() => handleEdit(department)}
                              className="flex h-8 w-8 items-center justify-center rounded-lg text-stone-500 transition hover:bg-emerald-50 hover:text-emerald-600"
                              title="Edit"
                            >
                              <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                              </svg>
                            </button>
                            <button
                              onClick={() => handleDelete(department)}
                              className="flex h-8 w-8 items-center justify-center rounded-lg text-stone-500 transition hover:bg-rose-50 hover:text-rose-600"
                              title="Delete"
                            >
                              <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                              </svg>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {isWidgetVisible('hrm-departments-pagination-controls') && !listLoading && filteredDepartments.length > 0 && (
              <div className="flex flex-col gap-3 border-t border-stone-100 bg-stone-50/60 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                <p className="text-sm text-stone-500">
                  Showing <span className="font-semibold text-stone-800">{startIndex + 1}</span>–
                  <span className="font-semibold text-stone-800">{endIndex}</span> of{' '}
                  <span className="font-semibold text-stone-800">{filteredDepartments.length}</span>
                  {filteredDepartments.length !== departments.length ? ` (filtered from ${departments.length})` : ''}
                </p>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                    disabled={currentPage === 1}
                    className="flex h-9 w-9 items-center justify-center rounded-md text-stone-500 transition hover:bg-white hover:shadow-sm disabled:cursor-not-allowed disabled:opacity-40"
                    title="Previous page"
                  >
                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                    </svg>
                  </button>
                  {pageNumbers.map((p, i) =>
                    p === '…' ? (
                      <span key={`gap-${i}`} className="px-1 text-sm text-stone-400">…</span>
                    ) : (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setCurrentPage(p)}
                        className={`h-9 min-w-[2.25rem] rounded-md px-2 text-sm font-semibold transition ${
                          p === currentPage ? 'bg-stone-900 text-white' : 'text-stone-600 hover:bg-white hover:shadow-sm'
                        }`}
                      >
                        {p}
                      </button>
                    )
                  )}
                  <button
                    type="button"
                    onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                    disabled={currentPage === totalPages}
                    className="flex h-9 w-9 items-center justify-center rounded-md text-stone-500 transition hover:bg-white hover:shadow-sm disabled:cursor-not-allowed disabled:opacity-40"
                    title="Next page"
                  >
                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                    </svg>
                  </button>
                </div>
              </div>
            )}
          </section>
        )}

        {/* Add / edit drawer */}
        {showForm && isWidgetVisible('hrm-departments-form-pane') && (
          <div className="fixed inset-0 z-50 flex justify-end">
            <div className="absolute inset-0 bg-stone-950/50" onClick={() => !loading && setShowForm(false)} />
            <div className="relative flex h-full w-full max-w-lg flex-col bg-white shadow-xl">
              <div className="bg-stone-900 px-6 py-6 text-white">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className={`flex h-12 w-12 items-center justify-center rounded-lg ${accentFor(name || 'new').badge} text-base font-bold text-white shadow-lg`}>
                      {name.trim() ? initialsFor(name) : '+'}
                    </span>
                    {isWidgetVisible('hrm-departments-form-heading') && (
                      <div>
                        <h3 className="text-lg font-bold">{editingDepartment ? 'Edit department' : 'New department'}</h3>
                        <p className="text-sm text-stone-400">
                          {editingDepartment ? 'Update the department details' : 'Add a team to your organization'}
                        </p>
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowForm(false)}
                    className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-white/80 ring-1 ring-white/15 transition hover:bg-white/20"
                    title="Close"
                  >
                    ✕
                  </button>
                </div>
              </div>

              <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-hidden">
                <div className="flex-1 space-y-5 overflow-y-auto px-6 py-6">
                  <div>
                    <label className="mb-1.5 block text-sm font-semibold text-stone-700">
                      Department name <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      list="department-master-list"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Select or type a department name"
                      className={inputClass}
                      autoFocus
                      required
                    />
                    <datalist id="department-master-list">
                      {DEPARTMENT_LIST_OPTIONS.map((departmentName) => (
                        <option key={departmentName} value={departmentName} />
                      ))}
                    </datalist>
                    <p className="mt-1.5 text-xs text-stone-400">Pick from the master list suggestions or type a custom name.</p>
                  </div>
                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <label className="block text-sm font-semibold text-stone-700">Description</label>
                      <span className="text-xs text-stone-400">{description.length} chars</span>
                    </div>
                    <textarea
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      rows={5}
                      placeholder="What does this department do?"
                      className={`${inputClass} resize-none`}
                    />
                  </div>
                </div>

                {isWidgetVisible('hrm-departments-form-action-buttons') && (
                  <div className="flex justify-end gap-2 border-t border-stone-100 bg-stone-50 px-6 py-4">
                    <button type="button" onClick={() => setShowForm(false)} className={secondaryButton}>
                      Cancel
                    </button>
                    <button type="submit" disabled={loading} className={primaryButton}>
                      {loading && <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />}
                      {loading ? 'Saving…' : editingDepartment ? 'Update department' : 'Create department'}
                    </button>
                  </div>
                )}
              </form>
            </div>
          </div>
        )}

        {/* Super admin confirmation */}
        {showSuperAdminConfirmModal && (
          <div className="fixed inset-0 z-[75] flex items-center justify-center p-4">
            <div
              className="absolute inset-0 bg-stone-950/50"
              onClick={() => {
                if (!superAdminConfirmLoading) rollbackPendingWidgetChanges();
              }}
            />
            <div className="relative w-full max-w-lg overflow-hidden rounded-lg bg-white shadow-xl">
              <div className="flex items-start gap-3 border-b border-stone-100 px-6 py-5">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-600 ring-1 ring-amber-200">
                  <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                  </svg>
                </span>
                <div>
                  <h3 className="text-lg font-bold text-stone-900">
                    {superAdminModalMode === 'apply' && 'Super Admin Confirmation'}
                    {superAdminModalMode === 'restore' && 'Restore Hidden Widgets'}
                    {superAdminModalMode === 'unlock' && 'Unlock Widget Controls'}
                  </h3>
                  <p className="mt-0.5 text-sm text-stone-500">
                    {superAdminModalMode === 'apply' && 'Confirm credentials to apply and lock widget controls.'}
                    {superAdminModalMode === 'restore' && 'Confirm credentials to list and restore hidden widgets.'}
                    {superAdminModalMode === 'unlock' && 'Confirm credentials to unlock widget controls.'}
                  </p>
                </div>
              </div>
              <div className="space-y-4 px-6 py-5">
                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-stone-700">Super Admin Email</label>
                  <input
                    type="email"
                    value={superAdminEmail}
                    onChange={(e) => setSuperAdminEmail(e.target.value)}
                    className={inputClass}
                    placeholder="superadmin@company.com"
                    disabled={superAdminConfirmLoading}
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-stone-700">Super Admin Password</label>
                  <input
                    type="password"
                    value={superAdminPassword}
                    onChange={(e) => setSuperAdminPassword(e.target.value)}
                    className={inputClass}
                    placeholder="Enter password"
                    disabled={superAdminConfirmLoading}
                  />
                </div>

                {superAdminModalMode === 'restore' && restoreWidgetListVisible && (
                  <div className="max-h-56 divide-y divide-stone-100 overflow-auto rounded-lg border border-stone-200">
                    {departmentWidgetItems
                      .filter((item) => widgetVisibility[item.id] === false)
                      .map((item) => (
                        <div key={item.id} className="flex items-center justify-between gap-2 px-3 py-2">
                          <div className="text-sm text-stone-800">{item.name}</div>
                          <button
                            onClick={() => restoreHiddenWidgetOneByOne(item.id)}
                            disabled={restoreWidgetLoadingKey === item.id}
                            className="rounded-md border border-emerald-200 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {restoreWidgetLoadingKey === item.id ? 'Restoring…' : 'Restore'}
                          </button>
                        </div>
                      ))}
                    {departmentWidgetItems.filter((item) => widgetVisibility[item.id] === false).length === 0 && (
                      <div className="px-3 py-3 text-sm text-stone-500">All widgets are visible.</div>
                    )}
                  </div>
                )}
              </div>
              <div className="flex justify-end gap-2 border-t border-stone-100 bg-stone-50 px-6 py-4">
                <button onClick={rollbackPendingWidgetChanges} disabled={superAdminConfirmLoading} className={secondaryButton}>
                  Cancel
                </button>
                {superAdminModalMode === 'apply' && (
                  <button
                    onClick={applyWidgetVisibilityChanges}
                    disabled={superAdminConfirmLoading || !pendingWidgetChanges.length}
                    className={primaryButton}
                  >
                    {superAdminConfirmLoading ? 'Applying…' : 'Confirm & Lock'}
                  </button>
                )}
                {superAdminModalMode === 'restore' && !restoreWidgetListVisible && (
                  <button onClick={showRestoreWidgetList} disabled={superAdminConfirmLoading} className={primaryButton}>
                    Show Hidden Widgets
                  </button>
                )}
                {superAdminModalMode === 'unlock' && (
                  <button onClick={unlockWidgetControls} disabled={superAdminConfirmLoading} className={primaryButton}>
                    {superAdminConfirmLoading ? 'Unlocking…' : 'Unlock Widgets'}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Default department list */}
        {showDefaultDepartmentModal && (
          <div className="fixed inset-0 z-[65] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-stone-950/50" onClick={() => !savingDefaultDepartments && setShowDefaultDepartmentModal(false)} />
            <div className="relative flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg bg-white shadow-xl">
              <div className="bg-stone-900 px-6 py-5 text-white">
                <h4 className="text-lg font-bold">Default department list</h4>
                <p className="mt-0.5 text-sm text-stone-400">
                  {DEPARTMENT_LIST_OPTIONS.length} departments across {DEPARTMENT_LIST_GROUPS.length} categories. Existing ones are skipped.
                </p>
              </div>
              <div className="grid flex-1 grid-cols-1 gap-3 overflow-y-auto p-5 sm:grid-cols-2">
                {DEPARTMENT_LIST_GROUPS.map((group) => {
                  const accent = accentFor(group.category);
                  return (
                    <div key={group.category} className="rounded-lg border border-stone-200 p-4">
                      <div className="mb-3 flex items-center justify-between gap-2">
                        <p className="text-sm font-bold text-stone-800">{group.category}</p>
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${accent.soft}`}>{group.items.length}</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {group.items.map((departmentName) => (
                          <span
                            key={`${group.category}-${departmentName}`}
                            className="rounded-md bg-stone-50 px-2 py-1 text-xs font-medium text-stone-600 ring-1 ring-inset ring-stone-200"
                          >
                            {departmentName}
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="flex justify-end gap-2 border-t border-stone-100 bg-stone-50 px-6 py-4">
                <button
                  type="button"
                  onClick={() => setShowDefaultDepartmentModal(false)}
                  disabled={savingDefaultDepartments}
                  className={secondaryButton}
                >
                  Cancel
                </button>
                <button type="button" onClick={handleSaveDefaultDepartments} disabled={savingDefaultDepartments} className={primaryButton}>
                  {savingDefaultDepartments && <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />}
                  {savingDefaultDepartments ? 'Saving…' : 'Confirm & Save'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Delete confirmation */}
        {showDeleteModal && isWidgetVisible('hrm-departments-delete-modal-pane') && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
            <div
              className="absolute inset-0 bg-stone-950/50"
              onClick={() => {
                if (deletingDepartment) return;
                setShowDeleteModal(false);
                setDepartmentToDelete(null);
              }}
            />
            <div className="relative w-full max-w-md rounded-lg bg-white p-6 text-center shadow-xl">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-lg bg-rose-50 text-rose-500">
                <svg className="h-7 w-7" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                </svg>
              </div>
              {isWidgetVisible('hrm-departments-delete-modal-heading') && (
                <h4 className="mt-4 text-lg font-bold text-stone-900">Delete department?</h4>
              )}
              <p className="mt-2 text-sm text-stone-500">
                <span className="font-semibold text-stone-800">{departmentToDelete?.name || 'This department'}</span> will be
                permanently removed. This action cannot be undone.
              </p>
              {isWidgetVisible('hrm-departments-delete-modal-action-buttons') && (
                <div className="mt-6 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (deletingDepartment) return;
                      setShowDeleteModal(false);
                      setDepartmentToDelete(null);
                    }}
                    disabled={deletingDepartment}
                    className={secondaryButton}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={confirmDelete}
                    disabled={deletingDepartment}
                    className="inline-flex items-center justify-center gap-2 rounded-md bg-rose-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-rose-700 disabled:opacity-60"
                  >
                    {deletingDepartment && <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />}
                    {deletingDepartment ? 'Deleting…' : 'Delete'}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Message modal */}
        {showMessageModal && isWidgetVisible('hrm-departments-message-modal-pane') && (
          <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-stone-950/50" onClick={() => setShowMessageModal(false)} />
            <div className="relative w-full max-w-md rounded-lg bg-white p-6 text-center shadow-xl">
              <div
                className={`mx-auto flex h-14 w-14 items-center justify-center rounded-lg ${
                  messageModalType === 'error' ? 'bg-rose-50 text-rose-500' : 'bg-emerald-50 text-emerald-600'
                }`}
              >
                <svg className="h-7 w-7" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d={messageModalType === 'error' ? 'M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z' : 'M5 13l4 4L19 7'}
                  />
                </svg>
              </div>
              {isWidgetVisible('hrm-departments-message-modal-heading') && (
                <h4 className="mt-4 text-lg font-bold text-stone-900">{messageModalTitle}</h4>
              )}
              <p className="mt-2 text-sm text-stone-500">{messageModalBody}</p>
              <button type="button" onClick={() => setShowMessageModal(false)} className={`mt-6 w-full ${primaryButton}`}>
                OK
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
