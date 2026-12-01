'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import axios from '@/lib/http';

interface Designation {
  id: number;
  name: string;
  description: string;
  created_at: string;
  updated_at: string;
}

type WidgetVisibilityChange = {
  widget_key: string;
  is_visible: boolean;
};

type SuperAdminModalMode = 'apply' | 'restore' | 'unlock';

export default function Designations() {
  const [token, setToken] = useState('');
  const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000';
  const [designations, setDesignations] = useState<Designation[]>([]);
  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editingDesignation, setEditingDesignation] = useState<Designation | null>(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [designationToDelete, setDesignationToDelete] = useState<Designation | null>(null);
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
  const designationWidgetItems = [
    { id: 'hrm-designations-hero-card', name: 'Designations Hero Card' },
    { id: 'hrm-designations-hero-title', name: 'Designations Hero Title' },
    { id: 'hrm-designations-hero-subtitle', name: 'Designations Hero Subtitle' },
    { id: 'hrm-designations-hero-stats', name: 'Designations Hero Stats' },
    { id: 'hrm-designations-list-card', name: 'Designations List Card' },
    { id: 'hrm-designations-list-heading', name: 'Designations List Heading' },
    { id: 'hrm-designations-list-table-headings', name: 'Designations Table Headings' },
    { id: 'hrm-designations-form-pane', name: 'Designations Form Pane' },
    { id: 'hrm-designations-form-heading', name: 'Designations Form Heading' },
    { id: 'hrm-designations-form-action-buttons', name: 'Designations Form Action Buttons' },
    { id: 'hrm-designations-delete-modal-pane', name: 'Designations Delete Pane' },
    { id: 'hrm-designations-delete-modal-heading', name: 'Designations Delete Heading' },
    { id: 'hrm-designations-delete-modal-action-buttons', name: 'Designations Delete Action Buttons' },
    { id: 'hrm-designations-message-modal-pane', name: 'Designations Message Pane' },
    { id: 'hrm-designations-message-modal-heading', name: 'Designations Message Heading' },
  ];
  const isWidgetVisible = (widgetKey: string) => widgetVisibility[widgetKey] !== false;
  const hiddenWidgetCount = designationWidgetItems.filter((item) => widgetVisibility[item.id] === false).length;

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) {
      router.push('/');
    } else {
      setToken(storedToken);
      setApiError(null);
      fetchDesignations(storedToken);
      fetchWidgetVisibility(storedToken);
    }
  }, [router]);

  const fetchDesignations = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;
    
    try {
      const response = await axios.get(`${API_URL}/api/hr/designations`, {
        headers: { Authorization: `Bearer ${tokenToUse}`, Accept: 'application/json' },
      });
      setDesignations(response.data.data || []);
    } catch (error) {
      const err: any = error;
      console.error('Error fetching designations:', err?.response?.status, err?.response?.data || err?.message);
      setApiError(
        err?.response?.data?.message ||
        err?.response?.data?.error ||
        `Failed to fetch designations (${err?.response?.status || 'network error'})`
      );
    }
  };

  const fetchWidgetVisibility = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;
    try {
      const response = await axios.get(`${API_URL}/api/dashboard/widgets/me`, {
        headers: { Authorization: `Bearer ${tokenToUse}`, Accept: 'application/json' },
      });
      const widgetMap = response.data?.data?.widgets || {};
      const controlsLocked = Boolean(response.data?.data?.widget_controls_locked);
      setWidgetVisibility(widgetMap);
      setWidgetControlsLocked(controlsLocked);
    } catch (error) {
      const err: any = error;
      console.error('Error fetching designation widget visibility:', err?.response?.status, err?.response?.data || err?.message);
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
      setMessageModalType('error');
      setMessageModalTitle('Widget Update Failed');
      setMessageModalBody('Please enter Super Admin email and password.');
      setShowMessageModal(true);
      return;
    }
    try {
      setSuperAdminConfirmLoading(true);
      for (const change of pendingWidgetChanges) {
        await axios.put(
          `${API_URL}/api/dashboard/widgets/me`,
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
      console.error('Error applying designation widget changes:', err?.response?.status, err?.response?.data || err?.message);
      setMessageModalType('error');
      setMessageModalTitle('Widget Update Failed');
      setMessageModalBody('Super Admin confirmation failed or widget update failed.');
      setShowMessageModal(true);
    } finally {
      setSuperAdminConfirmLoading(false);
    }
  };

  const restoreAllHiddenWidgetsStaged = () => {
    if (widgetControlsLocked) return;
    const hiddenKeys = designationWidgetItems.map((item) => item.id).filter((key) => widgetVisibility[key] === false);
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
      const next = [...prev];
      hiddenKeys.forEach((key) => {
        const remaining = next.filter((entry) => entry.widget_key !== key);
        remaining.push({ widget_key: key, is_visible: true });
        next.splice(0, next.length, ...remaining);
      });
      return next;
    });
  };

  const restoreHiddenWidgetsAfterFix = () => {
    const hiddenKeys = designationWidgetItems.map((item) => item.id).filter((key) => widgetVisibility[key] === false);
    if (!hiddenKeys.length) {
      setMessageModalType('success');
      setMessageModalTitle('Nothing to Restore');
      setMessageModalBody('All widgets are already visible.');
      setShowMessageModal(true);
      return;
    }
    openSuperAdminConfirmation(hiddenKeys.map((key) => ({ widget_key: key, is_visible: true })), 'restore');
  };

  const showRestoreWidgetList = () => {
    if (!superAdminEmail.trim() || !superAdminPassword) {
      setMessageModalType('error');
      setMessageModalTitle('Super Admin Required');
      setMessageModalBody('Please enter Super Admin email and password.');
      setShowMessageModal(true);
      return;
    }
    setRestoreWidgetListVisible(true);
  };

  const restoreHiddenWidgetOneByOne = async (widgetKey: string) => {
    if (!superAdminEmail.trim() || !superAdminPassword) {
      setMessageModalType('error');
      setMessageModalTitle('Super Admin Required');
      setMessageModalBody('Please enter Super Admin email and password.');
      setShowMessageModal(true);
      return;
    }
    try {
      setRestoreWidgetLoadingKey(widgetKey);
      await axios.put(
        `${API_URL}/api/dashboard/widgets/me`,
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
      console.error('Error restoring designation widget:', err?.response?.status, err?.response?.data || err?.message);
      setMessageModalType('error');
      setMessageModalTitle('Restore Failed');
      setMessageModalBody('Failed to restore widget.');
      setShowMessageModal(true);
    } finally {
      setRestoreWidgetLoadingKey(null);
    }
  };

  const openUnlockWidgetsAfterFix = () => openSuperAdminConfirmation([], 'unlock');

  const unlockWidgetControls = async () => {
    if (superAdminModalMode !== 'unlock') return;
    if (!superAdminEmail.trim() || !superAdminPassword) {
      setMessageModalType('error');
      setMessageModalTitle('Super Admin Required');
      setMessageModalBody('Please enter Super Admin email and password.');
      setShowMessageModal(true);
      return;
    }
    const fallbackWidgetKey = designationWidgetItems[0]?.id ?? 'hrm-designations-hero-card';
    const fallbackVisibility = isWidgetVisible(fallbackWidgetKey);
    try {
      setSuperAdminConfirmLoading(true);
      await axios.put(
        `${API_URL}/api/dashboard/widgets/me`,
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
      console.error('Error unlocking designation widgets:', err?.response?.status, err?.response?.data || err?.message);
      setMessageModalType('error');
      setMessageModalTitle('Unlock Failed');
      setMessageModalBody('Failed to unlock widget controls.');
      setShowMessageModal(true);
    } finally {
      setSuperAdminConfirmLoading(false);
    }
  };

  const resetForm = () => {
    setName('');
    setDescription('');
    setEditingDesignation(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    const designationData = {
      name,
      description,
    };

    try {
      if (editingDesignation) {
        await axios.put(`${API_URL}/api/hr/designations/${editingDesignation.id}`, designationData, {
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        });
      } else {
        await axios.post(`${API_URL}/api/hr/designations`, designationData, {
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        });
      }
      fetchDesignations();
      setShowForm(false);
      resetForm();
    } catch (error) {
      console.error('Error saving designation:', error);
      setMessageModalType('error');
      setMessageModalTitle('Save Failed');
      setMessageModalBody('Failed to save designation. Please try again.');
      setShowMessageModal(true);
    } finally {
      setLoading(false);
    }
  };

  const handleEdit = (designation: Designation) => {
    setEditingDesignation(designation);
    setName(designation.name);
    setDescription(designation.description);
    setShowForm(true);
  };

  const handleDelete = (designation: Designation) => {
    setDesignationToDelete(designation);
    setShowDeleteModal(true);
  };

  const confirmDelete = async () => {
    if (!designationToDelete) return;

    try {
      await axios.delete(`${API_URL}/api/hr/designations/${designationToDelete.id}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      setShowDeleteModal(false);
      setDesignationToDelete(null);
      fetchDesignations();
    } catch (error) {
      const err: any = error;
      console.error('Error deleting designation:', err?.response?.status, err?.response?.data || err?.message);
      setShowDeleteModal(false);
      setMessageModalType('error');
      setMessageModalTitle('Delete Failed');
      setMessageModalBody('Failed to delete designation. Please try again.');
      setShowMessageModal(true);
    }
  };

  if (!token) {
    return <div>Loading...</div>;
  }

  return (
    <div>

      <main className="w-full">
        {apiError && (
          <div className="mb-6 rounded-xl border border-red-200 bg-red-50 text-red-700 px-4 py-3">
            {apiError}
          </div>
        )}
        {isWidgetVisible('hrm-designations-hero-card') && (
          <div className="page-enter relative mb-6 pr-8">
            {!widgetControlsLocked && (
              <button
                onClick={() => stageWidgetVisibilityChange('hrm-designations-hero-card', false)}
                className="absolute right-0 top-0 inline-flex h-7 w-7 items-center justify-center rounded-md text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                title="Hide this widget"
              >
                ×
              </button>
            )}
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-6">
              <div>
                <div className="flex items-center space-x-3 mb-4">
                  
                  <div>
                    {isWidgetVisible('hrm-designations-hero-title') && (
                      <h2 className="text-2xl sm:text-3xl md:text-4xl font-bold text-stone-900">Designation Management</h2>
                    )}
                    {isWidgetVisible('hrm-designations-hero-subtitle') && (
                      <p className="text-sm sm:text-base md:text-lg text-stone-600">Manage job positions and titles</p>
                    )}
                  </div>
                </div>
                {isWidgetVisible('hrm-designations-hero-stats') && (
                  <div className="flex flex-col sm:flex-row gap-4 sm:space-x-6 sm:gap-0 mt-2 sm:mt-4">
                    <div className="text-center">
                      <div className="text-xl sm:text-2xl font-bold text-blue-600">{designations.length}</div>
                      <div className="text-sm text-stone-500">Total Designations</div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {showForm && isWidgetVisible('hrm-designations-form-pane') && (
          <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
            <div className="bg-white rounded-lg shadow-xl w-full max-w-xl max-h-[90vh] overflow-y-auto">
              <div className="bg-stone-900 p-6">
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-3">
                    <div className="w-12 h-12 bg-white/20 rounded-xl flex items-center justify-center text-2xl">🏷️</div>
                    {isWidgetVisible('hrm-designations-form-heading') && (
                      <div>
                        <h3 className="text-xl font-bold text-white">
                          {editingDesignation ? 'Edit Designation' : 'Add New Designation'}
                        </h3>
                        <p className="text-white/80">
                          {editingDesignation ? 'Update designation information' : 'Create a new designation'}
                        </p>
                      </div>
                    )}
                  </div>
                  <button
                    onClick={() => setShowForm(false)}
                    className="w-10 h-10 bg-white/20 rounded-xl flex items-center justify-center text-white hover:bg-white/30 transition-colors"
                  >
                    ✕
                  </button>
                </div>
              </div>
              <div className="p-6">
                <form onSubmit={handleSubmit} className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-stone-700 mb-2">Designation Name *</label>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full px-4 py-3 border border-stone-300 rounded-md focus:ring-2 focus:ring-emerald-600/20 focus:border-stone-500 transition-all duration-200 text-stone-900 placeholder-stone-500"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-stone-700 mb-2">Description</label>
                    <textarea
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      rows={3}
                      className="w-full px-4 py-3 border border-stone-300 rounded-md focus:ring-2 focus:ring-emerald-600/20 focus:border-stone-500 transition-all duration-200 text-stone-900 placeholder-stone-500"
                    />
                  </div>
                  {isWidgetVisible('hrm-designations-form-action-buttons') && (
                    <div className="flex justify-end space-x-3 pt-4 border-t border-stone-100">
                      <button
                        type="button"
                        onClick={() => setShowForm(false)}
                        className="px-6 py-3 text-stone-600 border border-stone-300 rounded-xl hover:bg-stone-50 transition-all duration-200 font-medium"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={loading}
                        className="bg-stone-900 hover:bg-stone-700 text-white px-6 py-3 rounded-xl font-medium transition-all duration-300 transform shadow-lg disabled:opacity-50 disabled:cursor-not-allowed disabled:transform-none"
                      >
                        {loading ? 'Saving...' : (editingDesignation ? 'Update Designation' : 'Create Designation')}
                      </button>
                    </div>
                  )}
                </form>
              </div>
            </div>
          </div>
        )}

        {isWidgetVisible('hrm-designations-list-card') && (
          <div className="bg-white rounded-lg shadow-xl border border-stone-200 overflow-hidden relative">
            {!widgetControlsLocked && (
              <button
                onClick={() => stageWidgetVisibilityChange('hrm-designations-list-card', false)}
                className="absolute top-3 right-3 w-8 h-8 rounded-full bg-red-500 text-white hover:bg-red-600 flex items-center justify-center text-sm z-10"
                title="Hide this widget"
              >
                ×
              </button>
            )}
            {isWidgetVisible('hrm-designations-list-heading') && (
              <div className="px-6 py-4 border-b border-stone-200 bg-stone-50">
                <h3 className="text-lg font-semibold text-stone-900 flex items-center space-x-2">
                  <svg className="w-5 h-5 text-blue-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v10a2 2 0 002 2h8a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                  </svg>
                  <span>Designation List</span>
                </h3>
              </div>
            )}
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-stone-200">
              {isWidgetVisible('hrm-designations-list-table-headings') && (
                <thead className="bg-stone-50">
                  <tr>
                    <th className="px-6 py-3 text-left text-xs font-medium text-stone-600">
                      Name
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-stone-600">
                      Description
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-stone-600">
                      Created
                    </th>
                  </tr>
                </thead>
              )}
              <tbody className="bg-white divide-y divide-stone-200">
                {designations.map((designation) => (
                  <tr key={designation.id} className="hover:bg-stone-50 transition-colors duration-200">
                    <td className="px-6 py-4 whitespace-nowrap text-sm font-semibold text-stone-900">
                      {designation.name}
                    </td>
                    <td className="px-6 py-4 text-sm text-stone-900">
                      {designation.description || 'No description'}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-stone-900">
                      {new Date(designation.created_at).toLocaleDateString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        )}

        {showSuperAdminConfirmModal && (
          <div className="fixed inset-0 z-[75] flex items-center justify-center p-4">
            <div
              className="absolute inset-0 bg-black/50"
              onClick={() => {
                if (!superAdminConfirmLoading) rollbackPendingWidgetChanges();
              }}
            />
            <div className="relative w-full max-w-lg rounded-lg bg-white shadow-xl border border-stone-200">
              <div className="px-6 py-4 border-b border-stone-100">
                <h3 className="text-lg font-semibold text-stone-900">
                  {superAdminModalMode === 'apply' && 'Super Admin Confirmation'}
                  {superAdminModalMode === 'restore' && 'Restore Hidden Widgets'}
                  {superAdminModalMode === 'unlock' && 'Unlock Widget Controls'}
                </h3>
                <p className="mt-1 text-sm text-stone-600">
                  {superAdminModalMode === 'apply' && 'Confirm credentials to apply and lock widget controls.'}
                  {superAdminModalMode === 'restore' && 'Confirm credentials to list and restore hidden widgets.'}
                  {superAdminModalMode === 'unlock' && 'Confirm credentials to unlock widget controls.'}
                </p>
              </div>
              <div className="px-6 py-4 space-y-4">
                <div>
                  <label className="block text-sm font-medium text-stone-700 mb-1">Super Admin Email</label>
                  <input
                    type="email"
                    value={superAdminEmail}
                    onChange={(e) => setSuperAdminEmail(e.target.value)}
                    className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm text-stone-900"
                    placeholder="superadmin@company.com"
                    disabled={superAdminConfirmLoading}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-stone-700 mb-1">Super Admin Password</label>
                  <input
                    type="password"
                    value={superAdminPassword}
                    onChange={(e) => setSuperAdminPassword(e.target.value)}
                    className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm text-stone-900"
                    placeholder="Enter password"
                    disabled={superAdminConfirmLoading}
                  />
                </div>

                {superAdminModalMode === 'restore' && restoreWidgetListVisible && (
                  <div className="max-h-56 overflow-auto rounded-lg border border-stone-200 divide-y divide-stone-100">
                    {designationWidgetItems
                      .filter((item) => widgetVisibility[item.id] === false)
                      .map((item) => (
                        <div key={item.id} className="px-3 py-2 flex items-center justify-between gap-2">
                          <div className="text-sm text-stone-800">{item.name}</div>
                          <button
                            onClick={() => restoreHiddenWidgetOneByOne(item.id)}
                            disabled={restoreWidgetLoadingKey === item.id}
                            className="px-3 py-1.5 rounded-lg border border-emerald-200 text-emerald-700 hover:bg-emerald-50 disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            {restoreWidgetLoadingKey === item.id ? 'Restoring...' : 'Restore'}
                          </button>
                        </div>
                      ))}
                    {designationWidgetItems.filter((item) => widgetVisibility[item.id] === false).length === 0 && (
                      <div className="px-3 py-3 text-sm text-stone-500">All widgets are visible.</div>
                    )}
                  </div>
                )}
              </div>
              <div className="px-6 py-4 border-t border-stone-100 flex justify-end gap-3">
                <button
                  onClick={rollbackPendingWidgetChanges}
                  disabled={superAdminConfirmLoading}
                  className="px-4 py-2 rounded-lg border border-stone-300 text-stone-700 hover:bg-stone-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                {superAdminModalMode === 'apply' && (
                  <button
                    onClick={applyWidgetVisibilityChanges}
                    disabled={superAdminConfirmLoading || !pendingWidgetChanges.length}
                    className="px-4 py-2 rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {superAdminConfirmLoading ? 'Applying...' : 'Confirm & Lock'}
                  </button>
                )}
                {superAdminModalMode === 'restore' && !restoreWidgetListVisible && (
                  <button
                    onClick={showRestoreWidgetList}
                    disabled={superAdminConfirmLoading}
                    className="px-4 py-2 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    Show Hidden Widgets
                  </button>
                )}
                {superAdminModalMode === 'unlock' && (
                  <button
                    onClick={unlockWidgetControls}
                    disabled={superAdminConfirmLoading}
                    className="px-4 py-2 rounded-lg bg-stone-900 text-white hover:bg-stone-900 disabled:opacity-50"
                  >
                    {superAdminConfirmLoading ? 'Unlocking...' : 'Unlock Widgets'}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {showDeleteModal && isWidgetVisible('hrm-designations-delete-modal-pane') && (
          <div className="fixed inset-0 bg-black/50 z-[60] flex items-center justify-center p-4">
            <div className="bg-white rounded-lg shadow-xl w-full max-w-md overflow-hidden border border-red-200">
              {isWidgetVisible('hrm-designations-delete-modal-heading') && (
                <div className="px-5 py-4 bg-stone-900">
                  <h4 className="text-white font-semibold">Confirm Deletion</h4>
                </div>
              )}
              <div className="p-5 space-y-3">
                <p className="text-sm text-stone-700">
                  Are you sure you want to delete
                  <span className="font-semibold"> {designationToDelete?.name || 'this designation'}</span>?
                </p>
                <p className="text-xs text-red-700">This action cannot be undone.</p>
              </div>
              {isWidgetVisible('hrm-designations-delete-modal-action-buttons') && (
                <div className="px-5 py-4 bg-stone-50 border-t border-stone-100 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowDeleteModal(false);
                      setDesignationToDelete(null);
                    }}
                    className="px-4 py-2 rounded-lg border border-stone-300 text-sm text-stone-700 hover:bg-stone-100"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={confirmDelete}
                    className="px-4 py-2 rounded-lg bg-red-600 text-sm font-semibold text-white hover:bg-red-700"
                  >
                    Delete
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {showMessageModal && isWidgetVisible('hrm-designations-message-modal-pane') && (
          <div className="fixed inset-0 bg-black/50 z-[70] flex items-center justify-center p-4">
            <div className="bg-white rounded-lg shadow-xl w-full max-w-md overflow-hidden border border-stone-200">
              {isWidgetVisible('hrm-designations-message-modal-heading') && (
                <div
                  className={`px-5 py-4 ${
                    messageModalType === 'error'
                      ? 'bg-rose-600'
                      : 'bg-stone-900'
                  }`}
                >
                  <h4 className="text-white font-semibold">{messageModalTitle}</h4>
                </div>
              )}
              <div className="p-5">
                <p className="text-sm text-stone-700">{messageModalBody}</p>
              </div>
              <div className="px-5 py-4 bg-stone-50 border-t border-stone-100 flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowMessageModal(false)}
                  className="px-4 py-2 rounded-lg border border-stone-300 text-sm text-stone-700 hover:bg-stone-100"
                >
                  OK
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}