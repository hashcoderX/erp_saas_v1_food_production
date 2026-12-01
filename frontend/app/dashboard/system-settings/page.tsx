'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import axios from '@/lib/http';

type CompanyRow = {
  id: number;
  name: string;
  logo_path?: string | null;
  logo_url?: string | null;
  updated_at?: string;
};

type AppModalState = {
  open: boolean;
  mode: 'alert' | 'confirm';
  title: string;
  message: string;
  confirmText: string;
  cancelText: string;
  onConfirm?: (() => void) | null;
};

const toSafeStorageUrl = (value: string, apiBase: string): string => {
  const raw = String(value || '').trim();
  if (!raw) return '';

  const baseOrigin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : apiBase || '';

  if (raw.startsWith('/storage/')) {
    return `${baseOrigin}${raw}`;
  }

  if (raw.startsWith('http://') || raw.startsWith('https://')) {
    try {
      const parsed = new URL(raw);
      if (parsed.pathname.startsWith('/storage/')) {
        return `${baseOrigin}${parsed.pathname}${parsed.search || ''}`;
      }
    } catch {
      return raw;
    }
  }

  return raw;
};

export default function SystemSettingsPage() {
  const [token, setToken] = useState('');
  const [accessReady, setAccessReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [systemEnabled, setSystemEnabled] = useState(true);
  const [companyName, setCompanyName] = useState('');
  const [companyLogoUrl, setCompanyLogoUrl] = useState('');
  const [logoLoading, setLogoLoading] = useState(false);
  const [logoLoadError, setLogoLoadError] = useState(false);
  const [backupDownloading, setBackupDownloading] = useState(false);
  const [lastBackupAt, setLastBackupAt] = useState('');
  const [maintenanceRunning, setMaintenanceRunning] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState('');
  const [maintenanceModeLabel, setMaintenanceModeLabel] = useState('');
  const [lastMaintenanceAt, setLastMaintenanceAt] = useState('');
  const [modalState, setModalState] = useState<AppModalState>({
    open: false,
    mode: 'alert',
    title: '',
    message: '',
    confirmText: 'OK',
    cancelText: 'Cancel',
    onConfirm: null,
  });

  const API_BASE = '';

  const router = useRouter();

  const closeModal = () => {
    setModalState((prev) => ({
      ...prev,
      open: false,
      onConfirm: null,
    }));
  };

  const showAlertModal = (title: string, message: string) => {
    setModalState({
      open: true,
      mode: 'alert',
      title,
      message,
      confirmText: 'OK',
      cancelText: 'Cancel',
      onConfirm: null,
    });
  };

  const showConfirmModal = (
    title: string,
    message: string,
    onConfirm: () => void,
    confirmText = 'Confirm',
    cancelText = 'Cancel'
  ) => {
    setModalState({
      open: true,
      mode: 'confirm',
      title,
      message,
      confirmText,
      cancelText,
      onConfirm,
    });
  };

  const handleModalConfirm = () => {
    const confirmAction = modalState.onConfirm;
    closeModal();
    if (confirmAction) {
      confirmAction();
    }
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

    const bootstrap = async () => {
      try {
        const userRes = await axios.get('/api/user', {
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
          .join(' ')
          .toLowerCase();

        const adminUser =
          !employeeId ||
          roleNames.includes('super admin') ||
          roleNames.includes('superadmin') ||
          roleNames.includes('administrator') ||
          roleNames.includes('admin');

        setIsAdmin(adminUser);

        if (!adminUser) {
          router.push('/dashboard');
          return;
        }

        await fetchSystemSetting(token);
        await fetchCompanyLogo(token);
      } catch (error) {
        console.error('Error loading system settings access:', error);
        router.push('/dashboard');
      } finally {
        setAccessReady(true);
      }
    };

    bootstrap();
  }, [token, router]);

  const fetchSystemSetting = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;

    try {
      setLoading(true);
      const res = await axios.get('/api/system-settings', {
        headers: { Authorization: `Bearer ${tokenToUse}` },
      });

      setSystemEnabled(Boolean(res?.data?.system_enabled));
    } catch (error) {
      console.error('Error fetching system settings:', error);
      showAlertModal('Load Failed', 'Failed to load system settings.');
    } finally {
      setLoading(false);
    }
  };

  const buildLogoUrl = (company: CompanyRow): string => {
    const rawUrl = String(company.logo_url || '').trim();
    const logoPath = String(company.logo_path || '').trim();
    const cacheSuffix = company.updated_at ? `?v=${encodeURIComponent(company.updated_at)}` : '';

    if (rawUrl) {
      if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
        return `${toSafeStorageUrl(rawUrl, API_BASE)}${cacheSuffix}`;
      }

      if (rawUrl.startsWith('/')) {
        return `${toSafeStorageUrl(`${API_BASE}${rawUrl}`, API_BASE)}${cacheSuffix}`;
      }

      return `${toSafeStorageUrl(`${API_BASE}/${rawUrl}`, API_BASE)}${cacheSuffix}`;
    }

    if (logoPath) {
      const normalized = logoPath.replace(/^\/+/, '');
      return `${toSafeStorageUrl(`${API_BASE}/storage/${normalized}`, API_BASE)}${cacheSuffix}`;
    }

    return '';
  };

  const fetchCompanyLogo = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;

    try {
      setLogoLoading(true);
      setLogoLoadError(false);
      const res = await axios.get(`${API_BASE}/api/companies`, {
        headers: { Authorization: `Bearer ${tokenToUse}` },
      });

      const companies: CompanyRow[] = Array.isArray(res.data) ? res.data : [];
      const company = companies[0];

      if (!company) {
        setCompanyName('');
        setCompanyLogoUrl('');
        return;
      }

      setCompanyName(company.name || '');
      setCompanyLogoUrl(buildLogoUrl(company));
    } catch (error) {
      console.error('Error fetching company logo:', error);
      setCompanyLogoUrl('');
      setCompanyName('');
    } finally {
      setLogoLoading(false);
    }
  };

  const saveSystemSetting = async () => {
    try {
      setSaving(true);
      await axios.put(
        '/api/system-settings',
        { system_enabled: systemEnabled },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      showAlertModal(
        'System Setting Updated',
        systemEnabled
          ? 'System enabled successfully.'
          : 'System disabled. Employee login is now restricted.'
      );
    } catch (error: any) {
      console.error('Error updating system setting:', error);
      showAlertModal(
        'Update Failed',
        String(error?.response?.data?.message || 'Failed to update system setting.')
      );
    } finally {
      setSaving(false);
    }
  };

  const downloadDatabaseBackup = async () => {
    try {
      setBackupDownloading(true);
      const res = await axios.get('/api/database-backup/download', {
        headers: { Authorization: `Bearer ${token}` },
        responseType: 'blob',
      });

      const disposition = String(res.headers?.['content-disposition'] || '');
      const matched = disposition.match(/filename="?([^";]+)"?/i);
      const fileName =
        matched?.[1] ||
        String(res.headers?.['x-backup-filename'] || '') ||
        `database_backup_${new Date().toISOString().slice(0, 10)}.sql`;

      const blobUrl = window.URL.createObjectURL(new Blob([res.data], { type: 'application/sql' }));
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(blobUrl);

      setLastBackupAt(new Date().toLocaleString());
    } catch (error: any) {
      console.error('Error downloading database backup:', error);
      showAlertModal(
        'Backup Failed',
        error?.response?.status === 403
          ? 'You are not allowed to download database backups.'
          : 'Failed to generate database backup.'
      );
    } finally {
      setBackupDownloading(false);
    }
  };

  const runSystemMaintenance = async (action: 'cache' | 'garbage' | 'full') => {
    const actionLabel =
      action === 'cache'
        ? 'Cache Clearing'
        : action === 'garbage'
          ? 'Garbage Cleaning'
          : 'Full Optimization';

    try {
      setMaintenanceRunning(true);
      setMaintenanceMessage('');
      setMaintenanceModeLabel(actionLabel);

      const res = await axios.post(
        '/api/system/maintenance',
        { action },
        { headers: { Authorization: `Bearer ${token}` } }
      );

      const message = String(res?.data?.message || `${actionLabel} completed successfully.`);
      setMaintenanceMessage(message);
      setLastMaintenanceAt(new Date().toLocaleString());
      showAlertModal('Maintenance Completed', message);
    } catch (error: any) {
      console.error('Error running system maintenance:', error);
      const message = String(error?.response?.data?.message || 'System maintenance failed.');
      setMaintenanceMessage(message);
      showAlertModal('Maintenance Failed', message);
    } finally {
      setMaintenanceRunning(false);
      setMaintenanceModeLabel('');
    }
  };

  const requestSaveConfirmation = () => {
    showConfirmModal(
      'Confirm System Status Update',
      systemEnabled
        ? 'This will allow employees to log in to the system. Continue?'
        : 'This will block employee login (admins remain allowed). Continue?',
      () => {
        void saveSystemSetting();
      },
      'Yes, Save'
    );
  };

  const requestBackupConfirmation = () => {
    showConfirmModal(
      'Confirm Database Backup',
      'Generate and download a full database SQL backup now?',
      () => {
        void downloadDatabaseBackup();
      },
      'Download Backup'
    );
  };

  const requestMaintenanceConfirmation = (action: 'cache' | 'garbage' | 'full') => {
    const actionText = action === 'cache'
      ? 'clear runtime cache only'
      : action === 'garbage'
        ? 'clean stale files only'
        : 'run full optimization (cache clear, cleanup, and cache rebuild)';

    showConfirmModal(
      'Confirm System Maintenance',
      `Are you sure you want to ${actionText}?`,
      () => {
        void runSystemMaintenance(action);
      },
      'Run Now'
    );
  };

  const primaryButton =
    'inline-flex items-center justify-center gap-2 rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60';
  const secondaryButton =
    'inline-flex items-center justify-center gap-2 rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 transition-colors hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60';

  const maintenanceActions: { key: 'cache' | 'garbage' | 'full'; label: string; runningLabel: string; title: string; description: string }[] = [
    {
      key: 'cache',
      label: 'Clear cache',
      runningLabel: 'Cache Clearing',
      title: 'Clear runtime cache',
      description: 'Use this if recent changes are not showing up.',
    },
    {
      key: 'garbage',
      label: 'Clean up',
      runningLabel: 'Garbage Cleaning',
      title: 'Remove stale files',
      description: 'Deletes old temporary files and logs to free up space.',
    },
    {
      key: 'full',
      label: 'Optimize',
      runningLabel: 'Full Optimization',
      title: 'Full optimization',
      description: 'Clears the cache, cleans up, then rebuilds the cache. Takes a little longer.',
    },
  ];

  if (!token || !accessReady) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <PageSkeleton />
      </div>
    );
  }

  if (!isAdmin) {
    return null;
  }

  const sectionClass = 'grid gap-4 border-t border-stone-200 py-8 md:grid-cols-[240px_1fr] md:gap-10';
  const panelClass = 'rounded-lg border border-stone-200 bg-white';

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900">
      <div className="w-full max-w-5xl px-4 py-6 sm:px-6 lg:px-8">
        {/* Page header */}
        <div className="flex flex-wrap items-start justify-between gap-4 pb-6">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">System settings</h1>
            <p className="mt-1 text-sm text-stone-500">Sign-in access, backups and housekeeping for the whole system.</p>
          </div>
          <button type="button" onClick={() => router.push('/dashboard')} className={secondaryButton}>
            Back to dashboard
          </button>
        </div>

        {/* Login access */}
        <section className={sectionClass}>
          <div>
            <h2 className="text-sm font-semibold">Employee sign-in</h2>
            <p className="mt-1 text-sm text-stone-500">
              Turn this off during maintenance or stock counts. Admins can always sign in.
            </p>
          </div>

          <div className={panelClass}>
            {loading ? (
              <p className="px-5 py-4 text-sm text-stone-500">Loading current setting…</p>
            ) : (
              <label className="flex cursor-pointer items-center justify-between gap-4 px-5 py-4">
                <div>
                  <p className="text-sm font-medium">Allow employees to sign in</p>
                  <p className="mt-0.5 text-sm text-stone-500">
                    {systemEnabled ? 'Everyone with an account can sign in.' : 'Only admin users can sign in right now.'}
                  </p>
                </div>
                <span className="relative inline-flex shrink-0">
                  <input
                    type="checkbox"
                    checked={systemEnabled}
                    onChange={(e) => setSystemEnabled(e.target.checked)}
                    className="peer sr-only"
                  />
                  <span className="h-6 w-11 rounded-full bg-stone-300 transition-colors peer-checked:bg-emerald-600 peer-focus-visible:ring-2 peer-focus-visible:ring-emerald-600 peer-focus-visible:ring-offset-2" />
                  <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-5" />
                </span>
              </label>
            )}

            {!systemEnabled && !loading && (
              <p className="border-t border-amber-200 bg-amber-50 px-5 py-3 text-sm text-amber-800">
                Employee sign-in will be blocked once you save.
              </p>
            )}

            <div className="flex justify-end gap-2 border-t border-stone-200 bg-stone-50 px-5 py-3">
              <button type="button" onClick={() => fetchSystemSetting()} disabled={loading || saving} className={secondaryButton}>
                Revert
              </button>
              <button type="button" onClick={requestSaveConfirmation} disabled={loading || saving} className={primaryButton}>
                {saving ? 'Saving…' : 'Save'}
              </button>
            </div>
          </div>
        </section>

        {/* Backup */}
        <section className={sectionClass}>
          <div>
            <h2 className="text-sm font-semibold">Database backup</h2>
            <p className="mt-1 text-sm text-stone-500">
              Download a full copy of the database as a .sql file. Keep it somewhere safe, as it contains all business and staff data.
            </p>
          </div>

          <div className={`${panelClass} flex flex-col gap-4 px-5 py-4 sm:flex-row sm:items-center sm:justify-between`}>
            <div>
              <p className="text-sm font-medium">Full database export</p>
              <p className="mt-0.5 text-sm text-stone-500">
                {lastBackupAt ? `Last downloaded ${lastBackupAt}` : 'Large databases can take a minute to prepare.'}
              </p>
            </div>
            <button type="button" onClick={requestBackupConfirmation} disabled={backupDownloading} className={`${primaryButton} shrink-0`}>
              {backupDownloading ? 'Preparing…' : 'Download backup'}
            </button>
          </div>
        </section>

        {/* Maintenance */}
        <section className={sectionClass}>
          <div>
            <h2 className="text-sm font-semibold">Maintenance</h2>
            <p className="mt-1 text-sm text-stone-500">Housekeeping tasks that keep the system quick. Safe to run during the day.</p>
            {lastMaintenanceAt && <p className="mt-3 text-xs text-stone-400">Last run {lastMaintenanceAt}</p>}
          </div>

          <div>
            <ul className={`${panelClass} divide-y divide-stone-200`}>
              {maintenanceActions.map((action) => {
                const running = maintenanceRunning && maintenanceModeLabel === action.runningLabel;
                return (
                  <li key={action.key} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-sm font-medium">{action.title}</p>
                      <p className="mt-0.5 text-sm text-stone-500">{action.description}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => requestMaintenanceConfirmation(action.key)}
                      disabled={maintenanceRunning}
                      className={`${secondaryButton} shrink-0 sm:w-28`}
                    >
                      {running ? 'Running…' : action.label}
                    </button>
                  </li>
                );
              })}
            </ul>
            {maintenanceMessage && <p className="mt-3 text-sm text-stone-600">{maintenanceMessage}</p>}
          </div>
        </section>

        {/* Company logo */}
        <section className={sectionClass}>
          <div>
            <h2 className="text-sm font-semibold">Company logo</h2>
            <p className="mt-1 text-sm text-stone-500">
              Shown in the sidebar and on printed documents. Change it in{' '}
              <button
                type="button"
                onClick={() => router.push('/dashboard/company-settings')}
                className="font-medium text-stone-900 underline underline-offset-2 hover:text-emerald-700"
              >
                Company settings
              </button>
              .
            </p>
          </div>

          <div className={`${panelClass} flex flex-col gap-4 px-5 py-4 sm:flex-row sm:items-center sm:justify-between`}>
            {logoLoading ? (
              <p className="text-sm text-stone-500">Loading logo…</p>
            ) : companyLogoUrl && !logoLoadError ? (
              <div className="flex min-w-0 items-center gap-4">
                <div className="flex h-16 w-32 shrink-0 items-center justify-center overflow-hidden rounded-md border border-stone-200 bg-white p-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={companyLogoUrl}
                    alt={`${companyName || 'Company'} logo`}
                    className="max-h-full max-w-full object-contain"
                    onError={() => setLogoLoadError(true)}
                  />
                </div>
                <p className="truncate text-sm font-medium">{companyName || 'Company'}</p>
              </div>
            ) : (
              <p className="text-sm text-stone-500">No logo found. Upload one in Company settings.</p>
            )}
            <button
              type="button"
              onClick={() => {
                setLogoLoadError(false);
                void fetchCompanyLogo();
              }}
              className={`${secondaryButton} shrink-0`}
            >
              Reload
            </button>
          </div>
        </section>
      </div>

      {modalState.open && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-stone-950/50 p-4">
          <div className="w-full max-w-md rounded-lg border border-stone-200 bg-white shadow-xl">
            <div className="px-5 pt-5">
              <h4 className="text-base font-semibold text-stone-900">{modalState.title}</h4>
              <p className="mt-2 text-sm text-stone-600">{modalState.message}</p>
            </div>
            <div className="mt-5 flex items-center justify-end gap-2 border-t border-stone-200 bg-stone-50 px-5 py-3">
              {modalState.mode === 'confirm' && (
                <button type="button" onClick={closeModal} className={secondaryButton}>
                  {modalState.cancelText}
                </button>
              )}
              <button
                type="button"
                onClick={modalState.mode === 'confirm' ? handleModalConfirm : closeModal}
                className={primaryButton}
              >
                {modalState.confirmText}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
