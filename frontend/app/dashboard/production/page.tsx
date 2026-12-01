'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import axios from '@/lib/http';
import { useRouter } from 'next/navigation';
import { SuperAdminModal } from './_components/ui';

type ProductionArea = {
  id: string;
  widgetKey: string;
  code: string;
  title: string;
  subtitle: string;
  icon: string;
  color: string;
  bgColor: string;
  features: string[];
  path?: string;
};

type SuperAdminModalMode = 'apply' | 'restore' | 'unlock';
type WidgetVisibilityChange = { widget_key: string; is_visible: boolean };

const productionWidgetItems = [
  { id: 'production-areas-grid', name: 'Production Areas Grid' },
  { id: 'production-area-bom-card', name: 'Production BOM Area Card' },
  { id: 'production-area-planning-card', name: 'Production Planning Area Card' },
  { id: 'production-area-execution-card', name: 'Production Execution Area Card' },
  { id: 'production-area-qc-card', name: 'Production Quality Control Area Card' },
  { id: 'production-area-packaging-card', name: 'Production Packaging Area Card' },
];

export default function ProductionPage() {
  const [token, setToken] = useState('');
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
  const hiddenWidgetCount = productionWidgetItems.filter((item) => widgetVisibility[item.id] === false).length;

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) {
      router.push('/');
      return;
    }
    setToken(storedToken);
  }, [router]);

  const fetchWidgetVisibility = useCallback(async (authToken: string) => {
    if (!authToken) return;
    try {
      const response = await axios.get('/api/dashboard/widgets/me', {
        headers: {
          Authorization: `Bearer ${authToken}`,
          Accept: 'application/json',
        },
      });
      setWidgetVisibility(response.data?.data?.widgets || {});
      setWidgetControlsLocked(Boolean(response.data?.data?.widget_controls_locked));
    } catch {
      setWidgetVisibility({});
      setWidgetControlsLocked(false);
    }
  }, []);

  useEffect(() => {
    if (!token) return;
    fetchWidgetVisibility(token);
  }, [token, fetchWidgetVisibility]);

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
        }, {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
          },
        });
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
    const hiddenKeys = productionWidgetItems.map((item) => item.id).filter((key) => widgetVisibility[key] === false);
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
      }, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
      });
      setWidgetVisibility((prev) => ({ ...prev, [widgetKey]: true }));
    } finally {
      setRestoreWidgetLoadingKey(null);
    }
  };

  const openUnlockWidgetsAfterFix = () => openSuperAdminConfirmation([], 'unlock');

  const unlockWidgetControls = async () => {
    if (!token || !superAdminEmail.trim() || !superAdminPassword) return;
    const fallbackWidgetKey = productionWidgetItems[0]?.id || 'production-hero-card';

    try {
      setSuperAdminConfirmLoading(true);
      await axios.put('/api/dashboard/widgets/me', {
        widget_key: fallbackWidgetKey,
        is_visible: isWidgetVisible(fallbackWidgetKey),
        super_admin_email: superAdminEmail.trim(),
        super_admin_password: superAdminPassword,
        lock_widget_controls: false,
      }, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
      });
      setWidgetControlsLocked(false);
      setShowSuperAdminConfirmModal(false);
      setPendingWidgetChanges([]);
      setWidgetVisibilitySnapshot(null);
    } finally {
      setSuperAdminConfirmLoading(false);
    }
  };

  const productionAreas: ProductionArea[] = useMemo(
    () => [
      {
        id: 'formula-management-bom',
        widgetKey: 'production-area-bom-card',
        code: '01',
        title: 'Formula Management - BOM',
        subtitle: 'Create and control product recipes with full costing and revision control.',
        icon: '/icons/production/bom.png',
        color: 'from-emerald-500 to-teal-500',
        bgColor: 'from-emerald-50 to-teal-50',
        features: [
          'Create product recipe',
          'Define ingredients and quantities',
          'Standard production batch size',
          'Cost calculation per item',
          'Version control for recipes',
        ],
        path: '/dashboard/production/bom',
      },
      {
        id: 'production-planning',
        widgetKey: 'production-area-planning-card',
        code: '02',
        title: 'Production Planning',
        subtitle: 'Plan what to produce, when to produce, and how much to produce.',
        icon: '/icons/production/planning.png',
        color: 'from-cyan-500 to-blue-500',
        bgColor: 'from-cyan-50 to-blue-50',
        features: [
          'Production schedule',
          'Batch planning',
          'Production target',
          'Daily production plan',
          'Production order creation',
        ],
        path: '/dashboard/production/planning',
      },
      {
        id: 'production-execution',
        widgetKey: 'production-area-execution-card',
        code: '03',
        title: 'Production Execution',
        subtitle: 'Track live manufacturing with consumption, assignments, and progress visibility.',
        icon: '/icons/production/execution.png',
        color: 'from-amber-500 to-orange-500',
        bgColor: 'from-amber-50 to-orange-50',
        features: [
          'Start production batch',
          'Raw material consumption',
          'Machine / workstation assignment',
          'Worker assignment',
          'Production status tracking',
          'Wastage recording',
        ],
        path: '/dashboard/production/execution',
      },
      {
        id: 'quality-control',
        widgetKey: 'production-area-qc-card',
        code: '04',
        title: 'Quality Control',
        subtitle: 'Ensure consistent product quality and food safety across every batch.',
        icon: '/icons/production/quality-control.png',
        color: 'from-violet-500 to-purple-500',
        bgColor: 'from-violet-50 to-purple-50',
        features: [
          'Quality inspection',
          'Batch approval',
          'Rejected product tracking',
          'Food safety checklist',
          'QC reports',
        ],
        path: '/dashboard/production/quality-control',
      },
      {
        id: 'packaging-management',
        widgetKey: 'production-area-packaging-card',
        code: '05',
        title: 'Packaging Management',
        subtitle: 'Control packing flow, labels, and finished packed output.',
        icon: '/icons/production/packaging.png',
        color: 'from-rose-500 to-pink-500',
        bgColor: 'from-rose-50 to-pink-50',
        features: [
          'Packaging material tracking',
          'Packaging batch',
          'Label printing',
          'Barcode / QR generation',
          'Packed quantity tracking',
        ],
        path: '/dashboard/production/packaging',
      },
    ],
    []
  );

  if (!token) {
    return (
      <div className="min-h-screen bg-stone-50 flex items-center justify-center">
        <PageSkeleton />
      </div>
    );
  }

  const visibleAreas = productionAreas.filter((area) => isWidgetVisible(area.widgetKey));
  const hideBtn =
    'relative z-10 inline-flex h-7 w-7 items-center justify-center rounded-md text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600';

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900">
      <main className="w-full px-4 py-8 sm:px-6 lg:px-8">
        <header className="page-enter flex items-end justify-between gap-4 border-b border-stone-200 pb-5">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Production</h1>
            <p className="mt-1 text-sm text-stone-500">
              Recipes, planning, the production floor, quality checks and packing, in the order work moves through them.
            </p>
          </div>
          {isWidgetVisible('production-areas-grid') && !widgetControlsLocked && (
            <button
              type="button"
              onClick={() => stageWidgetVisibilityChange('production-areas-grid', false)}
              className="shrink-0 rounded-md px-2 py-1 text-xs text-stone-500 transition-colors hover:bg-stone-100 hover:text-stone-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
            >
              Hide section
            </button>
          )}
        </header>

        {isWidgetVisible('production-areas-grid') && (
          <section aria-label="Production areas" className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {visibleAreas.map((area, index) => (
              <article
                key={area.id}
                style={{ '--enter-delay': `${60 + index * 50}ms` } as React.CSSProperties}
                className="page-enter group relative flex flex-col rounded-lg border border-stone-200 bg-white p-5 transition-colors hover:border-stone-300 has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-emerald-600"
              >
                <div className="flex items-start justify-between gap-3">
                  <img
                    src={area.icon}
                    alt=""
                    aria-hidden="true"
                    className="h-14 w-14 object-contain"
                    draggable={false}
                  />
                  <div className="flex items-center gap-1">
                    <span className="font-mono text-xs tabular-nums text-stone-400">{area.code}</span>
                    {!widgetControlsLocked && (
                      <button
                        type="button"
                        onClick={() => stageWidgetVisibilityChange(area.widgetKey, false)}
                        className={hideBtn}
                        aria-label={`Hide ${area.title}`}
                        title="Hide this card"
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3.5 w-3.5" aria-hidden="true">
                          <path strokeLinecap="round" d="M6 6l12 12M18 6L6 18" />
                        </svg>
                      </button>
                    )}
                  </div>
                </div>

                <h2 className="mt-4 text-base font-semibold text-stone-900">
                  {area.path ? (
                    // Stretched link: the whole card is clickable, the hide button sits above it (z-10).
                    <Link href={area.path} className="after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none">
                      {area.title}
                    </Link>
                  ) : (
                    area.title
                  )}
                </h2>
                <p className="mt-1 text-sm leading-relaxed text-stone-600">{area.subtitle}</p>

                <ul className="mt-4 grid grid-cols-1 gap-x-5 gap-y-1.5 border-t border-stone-100 pt-4 text-[13px] text-stone-600 sm:grid-cols-2">
                  {area.features.map((feature) => (
                    <li key={feature} className="flex gap-2">
                      <span aria-hidden="true" className="text-stone-300">–</span>
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>

                <div className="mt-auto pt-5">
                  {area.path ? (
                    <span className="inline-flex items-center gap-1 text-sm font-medium text-emerald-700 group-hover:text-emerald-800">
                      Open
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" className="h-4 w-4 transition-transform group-hover:translate-x-0.5">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14M13 6l6 6-6 6" />
                      </svg>
                    </span>
                  ) : (
                    <span className="text-sm text-stone-400">Coming soon</span>
                  )}
                </div>
              </article>
            ))}
          </section>
        )}

        {isWidgetVisible('production-areas-grid') && visibleAreas.length === 0 && (
          <p className="mt-6 text-sm text-stone-500">All production cards are hidden.</p>
        )}
      </main>

      {showSuperAdminConfirmModal && (
        <SuperAdminModal
          mode={superAdminModalMode}
          email={superAdminEmail}
          password={superAdminPassword}
          onEmail={setSuperAdminEmail}
          onPassword={setSuperAdminPassword}
          loading={superAdminConfirmLoading}
          hiddenItems={productionWidgetItems.filter((item) => widgetVisibility[item.id] === false)}
          showList={restoreWidgetListVisible}
          restoringKey={restoreWidgetLoadingKey}
          onRestoreOne={restoreHiddenWidgetOneByOne}
          onShowList={showRestoreWidgetList}
          onCancel={rollbackPendingWidgetChanges}
          onConfirm={superAdminModalMode === 'unlock' ? unlockWidgetControls : applyWidgetVisibilityChanges}
        />
      )}
    </div>
  );
}
