'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { createApiClient } from '@/lib/apiClient';
import { REPORT_CATEGORIES, isSalesRefRoles } from './_lib/catalog';

type ApiRole = { name?: string; permissions?: { name?: string }[] } | string;

export default function ReportsPage() {
  const [token, setToken] = useState('');
  const [accessReady, setAccessReady] = useState(false);
  const [isAdminUser, setIsAdminUser] = useState(false);
  const [reportPermission, setReportPermission] = useState(false);
  const [isSalesRefUser, setIsSalesRefUser] = useState(false);
  const [widgetVisibility, setWidgetVisibility] = useState<Record<string, boolean>>({});
  const [widgetControlsLocked, setWidgetControlsLocked] = useState(false);
  const [widgetToggleLoadingKey, setWidgetToggleLoadingKey] = useState('');
  const router = useRouter();
  const apiClient = createApiClient();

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

    const fetchAccessProfile = async () => {
      try {
        const userRes = await apiClient.get('/user', { headers: { Authorization: `Bearer ${token}` } });
        const userData = userRes.data || {};
        const employeeId = Number(userData?.employee_id || userData?.employee?.id || 0);
        const apiRoles: ApiRole[] = Array.isArray(userData?.roles) ? userData.roles : [];

        const roleNames = [String(userData?.role || ''), ...apiRoles.map((role) => String(typeof role === 'string' ? role : role?.name || ''))]
          .map((role) => role.trim().toLowerCase())
          .filter(Boolean);

        const permissionNames = apiRoles.flatMap((role) =>
          typeof role !== 'string' && Array.isArray(role?.permissions)
            ? role.permissions.map((permission) => String(permission?.name || '').trim().toLowerCase())
            : []
        );

        const roleBlob = roleNames.join(' ');
        const adminUser = !employeeId || roleBlob.includes('admin');
        const hasReportPermission = permissionNames.some((permission) => permission.includes('report'));
        const isSalesRef = isSalesRefRoles(roleNames);

        setIsAdminUser(adminUser);
        setReportPermission(hasReportPermission);
        setIsSalesRefUser(isSalesRef);

        try {
          const widgetRes = await apiClient.get('/dashboard/widgets/me', { headers: { Authorization: `Bearer ${token}` } });
          setWidgetVisibility(widgetRes.data?.data?.widgets || {});
          setWidgetControlsLocked(Boolean(widgetRes.data?.data?.widget_controls_locked));
        } catch (widgetError) {
          console.error('Error fetching report widget visibility:', widgetError);
          setWidgetVisibility({});
          setWidgetControlsLocked(false);
        }

        if (!adminUser && !hasReportPermission && !isSalesRef) {
          router.push('/dashboard');
        }
      } catch (error) {
        console.error('Error fetching reports access profile:', error);
        router.push('/dashboard');
      } finally {
        setAccessReady(true);
      }
    };

    fetchAccessProfile();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, router]);

  const visibleCategories = useMemo(
    () =>
      (isSalesRefUser ? REPORT_CATEGORIES.filter((category) => category.name === 'Distribution Reports') : REPORT_CATEGORIES)
        .map((category) => ({
          ...category,
          reports: category.reports.filter((report) => widgetVisibility[`reports-card-${category.name}-${report.name}`] !== false),
        }))
        .filter((category) => widgetVisibility[`reports-category-${category.name}`] !== false && category.reports.length > 0),
    [isSalesRefUser, widgetVisibility]
  );

  const totalReports = visibleCategories.reduce((sum, category) => sum + category.reports.length, 0);

  const allReportWidgetKeys = REPORT_CATEGORIES.flatMap((category) => [
    `reports-category-${category.name}`,
    ...category.reports.map((report) => `reports-card-${category.name}-${report.name}`),
  ]);
  const hiddenWidgetCount = allReportWidgetKeys.filter((key) => widgetVisibility[key] === false).length;

  const setReportWidgetVisibility = async (widgetKey: string, isVisible: boolean) => {
    try {
      setWidgetToggleLoadingKey(widgetKey);
      await apiClient.put('/dashboard/widgets/me', { widget_key: widgetKey, is_visible: isVisible }, { headers: { Authorization: `Bearer ${token}` } });
      setWidgetVisibility((previous) => ({ ...previous, [widgetKey]: isVisible }));
    } catch (error) {
      console.error('Error updating report widget visibility:', error);
      alert('Failed to update report widget visibility.');
    } finally {
      setWidgetToggleLoadingKey('');
    }
  };

  const restoreAllHiddenWidgets = async () => {
    const hiddenKeys = allReportWidgetKeys.filter((key) => widgetVisibility[key] === false);
    if (hiddenKeys.length === 0) return;
    try {
      for (const key of hiddenKeys) {
        await apiClient.put('/dashboard/widgets/me', { widget_key: key, is_visible: true }, { headers: { Authorization: `Bearer ${token}` } });
      }
      setWidgetVisibility((previous) => {
        const next = { ...previous };
        hiddenKeys.forEach((key) => {
          next[key] = true;
        });
        return next;
      });
    } catch (error) {
      console.error('Error restoring report widgets:', error);
      alert('Failed to restore report widgets.');
    }
  };

  if (!token || !accessReady) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <PageSkeleton />
      </div>
    );
  }

  if (!isAdminUser && !reportPermission && !isSalesRefUser) {
    return null;
  }

  const overview = [
    { label: 'Reports available', value: totalReports },
    { label: 'Business areas', value: visibleCategories.length },
    { label: 'Export formats', value: 'PDF · CSV' },
  ];

  return (
    <div className="space-y-8">
      <dl className="page-enter grid grid-cols-1 divide-y divide-stone-100 rounded-lg border border-stone-200 bg-white sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        {overview.map((stat) => (
          <div key={stat.label} className="px-5 py-4">
            <dt className="text-sm text-stone-500">{stat.label}</dt>
            <dd className="mt-1 text-3xl font-semibold tabular-nums tracking-tight text-stone-900">{stat.value}</dd>
          </div>
        ))}
      </dl>

      {hiddenWidgetCount > 0 && !widgetControlsLocked && (
        <p className="flex flex-wrap items-center gap-3 text-sm text-stone-500">
          {hiddenWidgetCount} report{hiddenWidgetCount === 1 ? ' is' : 's are'} hidden.
          <button type="button" onClick={restoreAllHiddenWidgets} className="font-medium text-stone-800 underline underline-offset-2 hover:text-stone-950">
            Show all again
          </button>
        </p>
      )}

      {visibleCategories.map((category, categoryIndex) => (
        <section key={category.name} aria-labelledby={`reports-${categoryIndex}`}>
          <div className="flex items-center justify-between gap-3">
            <h2 id={`reports-${categoryIndex}`} className="flex items-center gap-2 text-sm font-medium text-stone-500">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={category.icon} alt="" aria-hidden="true" className="h-5 w-5 object-contain" draggable={false} />
              {category.tab}
              <span className="text-stone-400">· {category.reports.length}</span>
            </h2>
            {!widgetControlsLocked && (
              <button
                type="button"
                onClick={() => setReportWidgetVisibility(`reports-category-${category.name}`, false)}
                disabled={widgetToggleLoadingKey === `reports-category-${category.name}`}
                className="text-xs text-stone-400 hover:text-stone-700 disabled:opacity-60"
              >
                {widgetToggleLoadingKey === `reports-category-${category.name}` ? 'Hiding…' : 'Hide section'}
              </button>
            )}
          </div>

          <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {category.reports.map((report, index) => {
              const widgetKey = `reports-card-${category.name}-${report.name}`;
              return (
                <div
                  key={report.path}
                  style={{ '--enter-delay': `${60 + index * 40}ms` } as React.CSSProperties}
                  className="page-enter group relative flex items-start gap-4 rounded-lg border border-stone-200 bg-white p-5 transition-colors hover:border-stone-300"
                >
                  <Link
                    href={report.path}
                    className="absolute inset-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                    aria-label={`Open ${report.name}`}
                  />
                  <div className="min-w-0 flex-1">
                    <h3 className="text-[15px] font-semibold text-stone-900">{report.name}</h3>
                    <p className="mt-0.5 text-sm leading-relaxed text-stone-500">{report.description}</p>
                  </div>
                  {!widgetControlsLocked ? (
                    <button
                      type="button"
                      onClick={() => setReportWidgetVisibility(widgetKey, false)}
                      disabled={widgetToggleLoadingKey === widgetKey}
                      className="relative z-10 -mr-1 -mt-1 rounded p-1 text-stone-300 hover:bg-stone-100 hover:text-stone-600 disabled:opacity-60"
                      title="Hide this report"
                      aria-label={`Hide ${report.name}`}
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4" aria-hidden="true">
                        <path strokeLinecap="round" d="M6 6l12 12M18 6L6 18" />
                      </svg>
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
        </section>
      ))}

      {visibleCategories.length === 0 && (
        <p className="rounded-lg border border-stone-200 bg-white px-5 py-10 text-center text-sm text-stone-500">No reports to show.</p>
      )}
    </div>
  );
}
