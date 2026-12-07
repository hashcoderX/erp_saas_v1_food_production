'use client';

import Link from 'next/link';
import { supplierDirectoryEnabled } from '@/lib/flags';
import PageSkeleton from '@/app/components/PageSkeleton';
import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import axios from '@/lib/http';
import SupplierProfileModal from './SupplierProfileModal';

interface Supplier {
  id: number;
  name: string;
  contact_person: string;
  email: string;
  phone: string;
  address: string;
  company: string;
  vat_registered?: boolean;
  vat_number?: string | null;
  status: 'active' | 'inactive';
  outstanding_balance: number;
  created_at: string;
  updated_at: string;
}

type SuperAdminModalMode = 'apply' | 'restore' | 'unlock';
type WidgetVisibilityChange = { widget_key: string; is_visible: boolean };

const stockSuppliersWidgetItems = [
  { id: 'stock-suppliers-hero-card', name: 'Stock Suppliers Hero Card' },
  { id: 'stock-suppliers-add-button', name: 'Stock Suppliers Add Button' },
  { id: 'stock-suppliers-table-card', name: 'Stock Suppliers Table Card' },
  { id: 'stock-suppliers-table-headings', name: 'Stock Suppliers Table Headings' },
  { id: 'stock-suppliers-row-action-buttons', name: 'Stock Suppliers Row Action Buttons' },
  { id: 'stock-suppliers-modal-pane', name: 'Stock Suppliers Modal Pane' },
];

export default function Suppliers() {
  const [token, setToken] = useState('');
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [viewingSupplier, setViewingSupplier] = useState<Supplier | null>(null);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [formData, setFormData] = useState({
    name: '',
    contact_person: '',
    email: '',
    phone: '',
    address: '',
    company: '',
    vat_registered: false,
    vat_number: '',
    status: 'active' as 'active' | 'inactive',
    outstanding_balance: 0,
  });
  const [saving, setSaving] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<number | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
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
  const hiddenWidgetCount = stockSuppliersWidgetItems.filter((item) => widgetVisibility[item.id] === false).length;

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
      fetchSuppliers();
      fetchWidgetVisibility(token);
    }
  }, [token]);

  useEffect(() => {
    setCurrentPage(1);
  }, [suppliers.length]);

  const fetchSuppliers = async () => {
    try {
      setLoading(true);
      const response = await axios.get('/api/stock/suppliers', {
        headers: { Authorization: `Bearer ${token}` },
        params: { per_page: 100 } // Get all suppliers for now
      });

      if (response.data.success) {
        const suppliersData = response.data.data.data || response.data.data || [];
        // Ensure outstanding_balance is a number
        const formattedSuppliers = suppliersData.map((supplier: Record<string, unknown>) => ({
          ...supplier,
          outstanding_balance: Number(supplier.outstanding_balance) || 0
        }));
        setSuppliers(formattedSuppliers);
      } else {
        console.error('Failed to fetch suppliers:', response.data.message);
        setSuppliers([]);
      }
    } catch (error) {
      console.error('Error fetching suppliers:', error);
      // Keep mock data as fallback for development
      const mockSuppliers: Supplier[] = [
        {
          id: 1,
          name: 'ABC Supplies Ltd',
          contact_person: 'John Smith',
          email: 'john@abc-supplies.com',
          phone: '+1-555-0123',
          address: '123 Business St, City, State 12345',
          company: 'ABC Supplies Ltd',
          status: 'active',
          outstanding_balance: 2500.00,
          created_at: '2024-01-15T10:00:00Z',
          updated_at: '2024-01-15T10:00:00Z'
        },
        {
          id: 2,
          name: 'Global Traders Inc',
          contact_person: 'Sarah Johnson',
          email: 'sarah@global-traders.com',
          phone: '+1-555-0456',
          address: '456 Commerce Ave, City, State 12346',
          company: 'Global Traders Inc',
          status: 'active',
          outstanding_balance: 1250.50,
          created_at: '2024-01-20T14:30:00Z',
          updated_at: '2024-01-20T14:30:00Z'
        }
      ];
      setSuppliers(mockSuppliers);
    } finally {
      setLoading(false);
    }
  };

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
    const hiddenKeys = stockSuppliersWidgetItems.map((item) => item.id).filter((key) => widgetVisibility[key] === false);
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
    const fallbackWidgetKey = stockSuppliersWidgetItems[0]?.id || 'stock-suppliers-hero-card';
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim()) return;

    try {
      setSaving(true);
      if (editingSupplier) {
        // Update existing supplier
        const response = await axios.put(`/api/stock/suppliers/${editingSupplier.id}`, formData, {
          headers: { Authorization: `Bearer ${token}` }
        });

        if (response.data.success) {
          setSuppliers(prev => prev.map(sup =>
            sup.id === editingSupplier.id
              ? { ...response.data.data, outstanding_balance: Number(response.data.data.outstanding_balance) || 0 }
              : sup
          ));
        } else {
          throw new Error(response.data.message || 'Failed to update supplier');
        }
      } else {
        // Create new supplier
        const response = await axios.post('/api/stock/suppliers', formData, {
          headers: { Authorization: `Bearer ${token}` }
        });

        if (response.data.success) {
          setSuppliers(prev => [...prev, { ...response.data.data, outstanding_balance: Number(response.data.data.outstanding_balance) || 0 }]);
        } else {
          throw new Error(response.data.message || 'Failed to create supplier');
        }
      }

      setShowModal(false);
      setEditingSupplier(null);
      resetForm();
    } catch (error: unknown) {
      console.error('Error saving supplier:', error);
      const apiError = error as { response?: { data?: { message?: string } }; message?: string };
      alert(apiError.response?.data?.message || apiError.message || 'Failed to save supplier');
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (supplier: Supplier) => {
    setEditingSupplier(supplier);
    setFormData({
      name: supplier.name,
      contact_person: supplier.contact_person,
      email: supplier.email,
      phone: supplier.phone,
      address: supplier.address,
      company: supplier.company,
      vat_registered: Boolean(supplier.vat_registered),
      vat_number: supplier.vat_number || '',
      status: supplier.status,
      outstanding_balance: supplier.outstanding_balance,
    });
    setShowModal(true);
  };

  const handleDelete = async (id: number) => {
    try {
      const response = await axios.delete(`/api/stock/suppliers/${id}`, {
        headers: { Authorization: `Bearer ${token}` }
      });

      if (response.data.success) {
        setSuppliers(prev => prev.filter(sup => sup.id !== id));
        setDeleteConfirm(null);
      } else {
        throw new Error(response.data.message || 'Failed to delete supplier');
      }
    } catch (error: unknown) {
      console.error('Error deleting supplier:', error);
      const apiError = error as { response?: { data?: { message?: string } }; message?: string };
      alert(apiError.response?.data?.message || apiError.message || 'Failed to delete supplier');
    }
  };

  const resetForm = () => {
    setFormData({
      name: '',
      contact_person: '',
      email: '',
      phone: '',
      address: '',
      company: '',
      vat_registered: false,
      vat_number: '',
      status: 'active',
      outstanding_balance: 0,
    });
  };

  const openAddModal = () => {
    setEditingSupplier(null);
    resetForm();
    setShowModal(true);
  };

  const supplierLabelClass = 'mb-1 block text-xs font-medium text-stone-600';
  const supplierFieldClass =
    'block w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder-stone-400 outline-none transition focus:border-stone-500 focus:ring-2 focus:ring-emerald-600/20';

  const totalPages = Math.max(1, Math.ceil(suppliers.length / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const startIndex = (safeCurrentPage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, suppliers.length);
  const paginatedSuppliers = suppliers.slice(startIndex, endIndex);

  if (!token) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <PageSkeleton />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      {isWidgetVisible('stock-suppliers-hero-card') && <div className="page-enter space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-stone-900">Supplier Management</h2>
            <p className="mt-0.5 max-w-2xl text-sm text-stone-500">Manage supplier profiles, communication channels, and payable snapshots in one polished command center.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {supplierDirectoryEnabled && <Link href="/dashboard/stock/supplier-directory" className="inline-flex items-center rounded-md border border-stone-300 bg-white px-3.5 py-2 text-sm font-medium text-stone-800 transition hover:bg-stone-100">
              Find in supplier directory
            </Link>}
            {isWidgetVisible('stock-suppliers-add-button') && <button
              onClick={openAddModal}
              className="inline-flex items-center rounded-md bg-stone-900 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-stone-700"
            >
              <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
              Add Supplier
            </button>}
            {!widgetControlsLocked && isWidgetVisible('stock-suppliers-add-button') && <button type="button" onClick={() => stageWidgetVisibilityChange('stock-suppliers-add-button', false)} className="rounded-md border border-stone-300 bg-white px-2 py-1 text-xs font-medium text-stone-700 hover:bg-stone-100">✕</button>}
            {!widgetControlsLocked && <button type="button" onClick={() => stageWidgetVisibilityChange('stock-suppliers-hero-card', false)} className="inline-flex h-7 w-7 items-center justify-center rounded-md text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700" aria-label="Hide header" title="Hide">×</button>}
          </div>
        </div>
        <dl className="grid grid-cols-1 divide-y divide-stone-100 rounded-lg border border-stone-200 bg-white sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <div className="px-5 py-4">
            <dt className="text-sm text-stone-500">Total Suppliers</dt>
            <dd className="mt-1 text-3xl font-semibold tabular-nums tracking-tight text-stone-900">{suppliers.length}</dd>
            <dd className="mt-0.5 text-xs text-stone-500">Active vendor records in your system</dd>
          </div>
          <div className="px-5 py-4">
            <dt className="text-sm text-stone-500">Active</dt>
            <dd className="mt-1 text-3xl font-semibold tabular-nums tracking-tight text-stone-900">{suppliers.filter((s) => s.status === 'active').length}</dd>
            <dd className="mt-0.5 text-xs text-stone-500">Ready for procurement operations</dd>
          </div>
          <div className="px-5 py-4">
            <dt className="text-sm text-stone-500">Inactive</dt>
            <dd className="mt-1 text-3xl font-semibold tabular-nums tracking-tight text-stone-900">{suppliers.filter((s) => s.status === 'inactive').length}</dd>
            <dd className="mt-0.5 text-xs text-stone-500">Archived or paused vendors</dd>
          </div>
        </dl>
      </div>}

      {/* Suppliers Table */}
      {isWidgetVisible('stock-suppliers-table-card') && <div className="overflow-hidden rounded-lg border border-stone-200 bg-white">
        <div className="border-b border-stone-100 px-5 py-3.5">
          <h4 className="text-base font-semibold text-stone-900">Supplier Directory</h4>
        </div>
        <div className="px-4 py-5 sm:p-6">
          {loading ? (
            <div className="flex justify-center py-8">
              <PageSkeleton compact />
            </div>
          ) : suppliers.length === 0 ? (
            <div className="text-center py-8">
              <div className="text-stone-500 text-sm">No suppliers found</div>
              <button
                onClick={openAddModal}
                className="mt-4 rounded-full bg-stone-900 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-stone-700"
              >
                Add Your First Supplier
              </button>
            </div>
          ) : (
            <>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-stone-200">
                {isWidgetVisible('stock-suppliers-table-headings') && <thead className="bg-stone-100/80">
                  <tr>
                    <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                      Supplier
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                      Contact
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                      Status
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                      Outstanding Balance
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                      Actions
                    </th>
                  </tr>
                </thead>}
                <tbody className="bg-white divide-y divide-stone-200">
                  {paginatedSuppliers.map((supplier) => (
                    <tr
                      key={supplier.id}
                      onClick={() => setViewingSupplier(supplier)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') setViewingSupplier(supplier);
                      }}
                      tabIndex={0}
                      title="View supplier"
                      className="cursor-pointer transition hover:bg-stone-50 focus:bg-stone-50 focus:outline-none"
                    >
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="flex items-center">
                          <div className="flex-shrink-0 h-10 w-10">
                            <div className="h-10 w-10 rounded-full bg-stone-100 flex items-center justify-center">
                              <span className="text-stone-700 font-medium text-sm">
                                {supplier.name.charAt(0).toUpperCase()}
                              </span>
                            </div>
                          </div>
                          <div className="ml-4">
                            <div className="text-sm font-medium text-stone-900">
                              {supplier.name}
                            </div>
                            <div className="text-sm text-stone-500">
                              {supplier.company}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="text-sm text-stone-900">{supplier.contact_person}</div>
                        <div className="text-sm text-stone-500">{supplier.email}</div>
                        <div className="text-sm text-stone-500">{supplier.phone}</div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <span className={`inline-flex px-2 py-1 text-xs font-semibold rounded-full ${
                          supplier.status === 'active'
                            ? 'bg-green-100 text-green-800'
                            : 'bg-red-100 text-red-800'
                        }`}>
                          {supplier.status === 'active' ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-stone-900">
                        LKR {Number(supplier.outstanding_balance).toFixed(2)}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm font-medium" onClick={(e) => e.stopPropagation()}>
                        {isWidgetVisible('stock-suppliers-row-action-buttons') && <button
                          onClick={() => handleEdit(supplier)}
                          className="mr-2 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
                        >
                          Edit
                        </button>}
                        {isWidgetVisible('stock-suppliers-row-action-buttons') && <button
                          onClick={() => setDeleteConfirm(supplier.id)}
                          className="rounded-full border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 transition hover:bg-red-100"
                        >
                          Delete
                        </button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!widgetControlsLocked && <div className="px-5 pb-4 sm:px-6"><button type="button" onClick={() => stageWidgetVisibilityChange('stock-suppliers-table-card', false)} className="rounded-md px-1.5 py-0.5 text-sm text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Hide" title="Hide">×</button></div>}
            </div>

            <div className="mt-4 flex flex-col gap-3 border-t border-stone-200 bg-stone-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-stone-600">
                Showing {suppliers.length === 0 ? 0 : startIndex + 1} to {endIndex} of {suppliers.length} suppliers
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2">
                  <label className="text-xs font-semibold text-stone-500">Rows</label>
                  <select
                    value={pageSize}
                    onChange={(e) => {
                      setPageSize(Number(e.target.value));
                      setCurrentPage(1);
                    }}
                    className="rounded-lg border border-stone-200 bg-white px-2 py-1.5 text-sm text-stone-700"
                  >
                    <option value={10}>10</option>
                    <option value={25}>25</option>
                    <option value={50}>50</option>
                    <option value={100}>100</option>
                  </select>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                    disabled={safeCurrentPage <= 1}
                    className="rounded-full border border-stone-200 bg-white px-3.5 py-1.5 text-sm font-semibold text-stone-800 transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Previous
                  </button>
                  <span className="text-sm font-semibold text-stone-700">
                    Page {safeCurrentPage} of {totalPages}
                  </span>
                  <button
                    onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                    disabled={safeCurrentPage >= totalPages}
                    className="rounded-full border border-stone-200 bg-white px-3.5 py-1.5 text-sm font-semibold text-stone-800 transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Next
                  </button>
                </div>
              </div>
            </div>
            </>
          )}
        </div>
      </div>}

      {/* Add/Edit Modal */}
      {isWidgetVisible('stock-suppliers-modal-pane') && showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/50 p-4" role="dialog" aria-modal="true" aria-labelledby="supplier-form-title">
          <form
            onSubmit={handleSubmit}
            className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-stone-200 bg-white text-stone-900 shadow-xl"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-4 border-b border-stone-200 px-6 py-4">
              <div>
                <h3 id="supplier-form-title" className="text-lg font-semibold">
                  {editingSupplier ? `Edit ${editingSupplier.name}` : 'Add supplier'}
                </h3>
                <p className="text-sm text-stone-500">
                  Fields marked <span className="text-rose-600">*</span> are required. Everything else can be added later.
                </p>
              </div>
              <button type="button" onClick={() => setShowModal(false)} className="rounded-md p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Close">
                <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18 18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6">
              {/* Supplier */}
              <section className="grid gap-4 border-b border-stone-200 py-5 md:grid-cols-[160px_minmax(0,1fr)] md:gap-8">
                <div>
                  <h4 className="text-sm font-semibold">Supplier</h4>
                  <p className="mt-1 text-xs text-stone-500">The name used on purchase orders and GRNs.</p>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="sup-name" className={supplierLabelClass}>
                      Supplier name <span className="text-rose-600">*</span>
                    </label>
                    <input
                      id="sup-name"
                      type="text"
                      required
                      autoFocus
                      value={formData.name}
                      onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      className={supplierFieldClass}
                      placeholder="e.g. Lanka Flour Mills"
                    />
                  </div>
                  <div>
                    <label htmlFor="sup-company" className={supplierLabelClass}>
                      Registered company name
                    </label>
                    <input
                      id="sup-company"
                      type="text"
                      value={formData.company}
                      onChange={(e) => setFormData({ ...formData, company: e.target.value })}
                      className={supplierFieldClass}
                      placeholder="If different from the supplier name"
                    />
                  </div>
                  <div className="sm:col-span-2 rounded-md border border-stone-200 p-3">
                    <label className="flex items-start gap-3">
                      <input type="checkbox" checked={formData.vat_registered} onChange={(e) => setFormData({ ...formData, vat_registered: e.target.checked })} className="mt-1 h-4 w-4 rounded border-stone-300" />
                      <span>
                        <span className="block text-sm font-medium text-stone-800">Supplier is VAT registered</span>
                        <span className="block text-xs text-stone-500">Their invoices include VAT that your business can claim back (only when your company is VAT registered).</span>
                      </span>
                    </label>
                    {formData.vat_registered && (
                      <input
                        type="text"
                        value={formData.vat_number}
                        onChange={(e) => setFormData({ ...formData, vat_number: e.target.value })}
                        className={`mt-2 ${supplierFieldClass}`}
                        placeholder="Supplier's VAT registration no."
                      />
                    )}
                  </div>
                  <fieldset className="sm:col-span-2">
                    <legend className={supplierLabelClass}>Status</legend>
                    <div className="inline-grid grid-cols-2 overflow-hidden rounded-md border border-stone-300 text-sm">
                      {(['active', 'inactive'] as const).map((s) => (
                        <label
                          key={s}
                          className={`cursor-pointer border-l border-stone-300 px-4 py-1.5 text-center first:border-l-0 ${
                            formData.status === s ? 'bg-stone-900 text-white' : 'bg-white text-stone-700 hover:bg-stone-50'
                          }`}
                        >
                          <input
                            type="radio"
                            name="sup-status"
                            value={s}
                            checked={formData.status === s}
                            onChange={() => setFormData({ ...formData, status: s })}
                            className="sr-only"
                          />
                          {s === 'active' ? 'Active' : 'Inactive'}
                        </label>
                      ))}
                    </div>
                    <p className="mt-1 text-xs text-stone-500">Inactive suppliers are hidden when creating new purchase orders.</p>
                  </fieldset>
                </div>
              </section>

              {/* Contact */}
              <section className="grid gap-4 border-b border-stone-200 py-5 md:grid-cols-[160px_minmax(0,1fr)] md:gap-8">
                <div>
                  <h4 className="text-sm font-semibold">Contact</h4>
                  <p className="mt-1 text-xs text-stone-500">Who to call about orders and deliveries.</p>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label htmlFor="sup-person" className={supplierLabelClass}>
                      Contact person <span className="text-rose-600">*</span>
                    </label>
                    <input
                      id="sup-person"
                      type="text"
                      required
                      value={formData.contact_person}
                      onChange={(e) => setFormData({ ...formData, contact_person: e.target.value })}
                      className={supplierFieldClass}
                      placeholder="Full name"
                    />
                  </div>
                  <div>
                    <label htmlFor="sup-phone" className={supplierLabelClass}>
                      Phone
                    </label>
                    <input
                      id="sup-phone"
                      type="tel"
                      value={formData.phone}
                      onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                      className={supplierFieldClass}
                      placeholder="e.g. 0771234567"
                    />
                  </div>
                  <div>
                    <label htmlFor="sup-email" className={supplierLabelClass}>
                      Email
                    </label>
                    <input
                      id="sup-email"
                      type="email"
                      value={formData.email}
                      onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                      className={supplierFieldClass}
                      placeholder="orders@supplier.lk"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="sup-address" className={supplierLabelClass}>
                      Address
                    </label>
                    <textarea
                      id="sup-address"
                      rows={2}
                      value={formData.address}
                      onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                      className={`${supplierFieldClass} resize-none`}
                      placeholder="Street, town"
                    />
                  </div>
                </div>
              </section>

              {/* Balance */}
              <section className="grid gap-4 py-5 md:grid-cols-[160px_minmax(0,1fr)] md:gap-8">
                <div>
                  <h4 className="text-sm font-semibold">Amount owed</h4>
                  <p className="mt-1 text-xs text-stone-500">
                    {editingSupplier ? 'What you currently owe this supplier.' : 'Any amount already owed before using this system.'}
                  </p>
                </div>
                <div className="max-w-xs">
                  <label htmlFor="sup-balance" className={supplierLabelClass}>
                    {editingSupplier ? 'Outstanding balance' : 'Opening balance'}
                  </label>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-stone-500">LKR</span>
                    <input
                      id="sup-balance"
                      type="number"
                      step="0.01"
                      min="0"
                      value={formData.outstanding_balance}
                      onChange={(e) => setFormData({ ...formData, outstanding_balance: Number(e.target.value) || 0 })}
                      className={`${supplierFieldClass} pl-12 text-right tabular-nums`}
                      placeholder="0.00"
                    />
                  </div>
                  <p className="mt-1 text-xs text-stone-500">Leave at 0 for a new supplier.</p>
                </div>
              </section>
            </div>

            {/* Footer */}
            <div className="flex justify-end gap-2 border-t border-stone-200 bg-stone-50 px-6 py-3">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="inline-flex items-center justify-center rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center justify-center rounded-md bg-stone-900 px-5 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saving ? 'Saving…' : editingSupplier ? 'Save changes' : 'Add supplier'}
              </button>
            </div>
          </form>
        </div>
      )}

      {viewingSupplier && (
        <SupplierProfileModal
          supplier={viewingSupplier}
          token={token}
          onClose={() => setViewingSupplier(null)}
          onEdit={(sup) => {
            setViewingSupplier(null);
            handleEdit(sup as Supplier);
          }}
        />
      )}

      {/* Delete Confirmation Modal */}
      {deleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/55 p-4">
          <div className="w-full max-w-md overflow-hidden rounded-lg border border-stone-200 bg-white">
            <div className="bg-rose-600 px-6 py-5 text-white">
              <div className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-stone-200 bg-white/10 text-xl">
                ⚠
              </div>
              <h3 className="mt-3 text-xl font-semibold">Delete Supplier</h3>
              <p className="mt-1 text-sm text-white/90">This action is permanent and cannot be undone.</p>
            </div>
            <div className="px-6 py-5">
              <p className="text-sm text-stone-600">
                Are you sure you want to delete this supplier record from the directory?
              </p>
              <div className="mt-6 flex justify-end space-x-3">
                <button
                  onClick={() => setDeleteConfirm(null)}
                  className="rounded-full border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-stone-700 transition hover:bg-stone-50"
                >
                  Cancel
                </button>
                <button
                  onClick={() => handleDelete(deleteConfirm)}
                  className="rounded-full border border-transparent bg-rose-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-rose-700"
                >
                  Delete
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showSuperAdminConfirmModal && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-stone-900/50 p-4"><div className="w-full max-w-lg rounded-xl bg-white shadow-xl"><div className="border-b border-stone-200 px-5 py-4"><h3 className="text-base font-semibold text-stone-900">{superAdminModalMode === 'unlock' ? 'Unlock Widget Controls' : superAdminModalMode === 'restore' ? 'Restore Hidden Widgets' : 'Fix Widget Visibility'}</h3></div><div className="space-y-4 px-5 py-4"><div className="grid gap-3 md:grid-cols-2"><input type="email" value={superAdminEmail} onChange={(e) => setSuperAdminEmail(e.target.value)} placeholder="Super Admin Email" className="rounded-lg border border-stone-300 p-2 text-sm text-stone-900" /><input type="password" value={superAdminPassword} onChange={(e) => setSuperAdminPassword(e.target.value)} placeholder="Super Admin Password" className="rounded-lg border border-stone-300 p-2 text-sm text-stone-900" /></div>{superAdminModalMode === 'restore' && restoreWidgetListVisible && <div className="max-h-48 space-y-2 overflow-y-auto rounded-lg border border-stone-200 p-3">{stockSuppliersWidgetItems.filter((item) => widgetVisibility[item.id] === false).map((item) => <div key={item.id} className="flex items-center justify-between gap-2 rounded-md border border-stone-200 px-3 py-2"><span className="text-sm text-stone-700">{item.name}</span><button type="button" onClick={() => restoreHiddenWidgetOneByOne(item.id)} disabled={restoreWidgetLoadingKey === item.id} className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white disabled:opacity-60">{restoreWidgetLoadingKey === item.id ? 'Restoring...' : 'Restore'}</button></div>)}</div>}</div><div className="flex flex-wrap items-center justify-end gap-2 border-t border-stone-200 px-5 py-4"><button type="button" onClick={rollbackPendingWidgetChanges} className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50" disabled={superAdminConfirmLoading}>Cancel</button>{superAdminModalMode === 'restore' && <button type="button" onClick={showRestoreWidgetList} className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50" disabled={superAdminConfirmLoading}>Show Hidden Widgets</button>}<button type="button" onClick={superAdminModalMode === 'unlock' ? unlockWidgetControls : applyWidgetVisibilityChanges} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" disabled={superAdminConfirmLoading}>{superAdminConfirmLoading ? 'Processing...' : superAdminModalMode === 'unlock' ? 'Unlock Widgets' : superAdminModalMode === 'restore' ? 'Confirm Restore' : 'Confirm and Fix'}</button></div></div></div>}
    </div>
  );
}