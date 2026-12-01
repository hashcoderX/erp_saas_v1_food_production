'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import axios from '@/lib/http';
import PlanDetailsModal from './PlanDetailsModal';
import { Badge, Empty, HideButton, Notice, PageHeader, Stat, StatRow, SuperAdminModal, readable, statusTone, ui } from '../_components/ui';

type Product = {
  id: number;
  name: string;
  code: string;
  unit: string;
};

type Bom = {
  id: number;
  product_id: number;
  version: string;
  batch_size: number;
  product?: Product;
};

type ProductionPlan = {
  id: number;
  product_id: number;
  bom_id?: number | null;
  plan_date: string;
  shift?: string | null;
  target_quantity: number;
  batch_count: number;
  priority: 'low' | 'medium' | 'high';
  status: 'draft' | 'scheduled' | 'order_created' | 'in_progress' | 'completed' | 'cancelled';
  order_number?: string | null;
  notes?: string | null;
  product?: Product;
  bom?: Bom | null;
};

type PlanSummary = {
  total_plans: number;
  today_plans: number;
  total_target_quantity: number;
  scheduled_or_order_created: number;
};

type QuickFilterKey = 'all' | 'today' | 'this_week' | 'pending_orders';
type SuperAdminModalMode = 'apply' | 'restore' | 'unlock';
type WidgetVisibilityChange = { widget_key: string; is_visible: boolean };

const productionPlanningWidgetItems = [
  { id: 'production-planning-nav-bar', name: 'Production Planning Navigation Bar' },
  { id: 'production-planning-flow-card', name: 'Production Planning Flow Card' },
  { id: 'production-planning-summary-cards', name: 'Production Planning Summary Cards' },
  { id: 'production-planning-content-panels', name: 'Production Planning Content Panels' },
  { id: 'production-planning-order-confirm-modal', name: 'Production Planning Order Confirm Modal' },
];

const toDateInput = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const getWeekRange = (): { start: string; end: string } => {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = today.getDay();
  const diffFromMonday = day === 0 ? 6 : day - 1;
  const monday = new Date(today);
  monday.setDate(today.getDate() - diffFromMonday);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);

  return {
    start: toDateInput(monday),
    end: toDateInput(sunday),
  };
};

const parseList = (payload: any): any[] => {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.data?.data)) return payload.data.data;
  return [];
};

export default function ProductionPlanningPage() {
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [applyingFilters, setApplyingFilters] = useState(false);
  const [creatingOrderPlanId, setCreatingOrderPlanId] = useState<number | null>(null);
  const [planToDelete, setPlanToDelete] = useState<ProductionPlan | null>(null);
  const [deletingPlanId, setDeletingPlanId] = useState<number | null>(null);
  const [message, setMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  const [products, setProducts] = useState<Product[]>([]);
  const [boms, setBoms] = useState<Bom[]>([]);
  const [plans, setPlans] = useState<ProductionPlan[]>([]);
  const [summary, setSummary] = useState<PlanSummary>({
    total_plans: 0,
    today_plans: 0,
    total_target_quantity: 0,
    scheduled_or_order_created: 0,
  });

  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [quickFilter, setQuickFilter] = useState<QuickFilterKey>('all');

  const [viewingPlan, setViewingPlan] = useState<ProductionPlan | null>(null);
  const [confirmModal, setConfirmModal] = useState<{ open: boolean; plan: ProductionPlan | null }>({
    open: false,
    plan: null,
  });

  const [planProductId, setPlanProductId] = useState<number>(0);
  const [planBomId, setPlanBomId] = useState<number>(0);
  const [planDate, setPlanDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [planShift, setPlanShift] = useState('Morning');
  const [planTargetQuantity, setPlanTargetQuantity] = useState('100');
  const [planBatchCount, setPlanBatchCount] = useState('1');
  const [planPriority, setPlanPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [planNotes, setPlanNotes] = useState('');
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
  const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000';
  const isWidgetVisible = (widgetKey: string) => widgetVisibility[widgetKey] !== false;
  const hiddenWidgetCount = productionPlanningWidgetItems.filter((item) => widgetVisibility[item.id] === false).length;

  const authHeaders = (authToken: string) => ({ Authorization: `Bearer ${authToken}` });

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
    const storedToken = localStorage.getItem('token');
    if (!storedToken || storedToken === 'undefined' || storedToken === 'null') {
      router.push('/');
      return;
    }
    setToken(storedToken);
  }, [router]);

  const loadMasterData = async (authToken: string) => {
    const [productsRes, bomsRes] = await Promise.all([
      axios.get(`${API_URL}/api/production/products`, { headers: authHeaders(authToken) }),
      axios.get(`${API_URL}/api/production/boms`, { headers: authHeaders(authToken) }),
    ]);

    setProducts(parseList(productsRes.data));
    setBoms(parseList(bomsRes.data));
  };

  const loadPlans = async (
    authToken: string,
    filters?: { from_date?: string; to_date?: string; status?: string }
  ) => {
    const effectiveFromDate = filters?.from_date ?? fromDate;
    const effectiveToDate = filters?.to_date ?? toDate;
    const effectiveStatus = filters?.status ?? statusFilter;

    const res = await axios.get(`${API_URL}/api/production/plans`, {
      headers: authHeaders(authToken),
      params: {
        from_date: effectiveFromDate || undefined,
        to_date: effectiveToDate || undefined,
        status: effectiveStatus || undefined,
        per_page: 200,
      },
    });

    setPlans(res.data?.data?.data || []);
    setSummary(res.data?.data?.summary || {
      total_plans: 0,
      today_plans: 0,
      total_target_quantity: 0,
      scheduled_or_order_created: 0,
    });
  };

  const loadAll = async (authToken: string) => {
    try {
      setLoading(true);
      setMessage('');
      setErrorMessage('');
      await Promise.all([loadMasterData(authToken), loadPlans(authToken)]);
    } catch (error: any) {
      console.error('Failed to load production planning data:', error);
      if (error?.response?.status === 401) {
        localStorage.removeItem('token');
        router.push('/');
        return;
      }
      setErrorMessage(error?.response?.data?.message || 'Failed to load planning data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!token) return;
    loadAll(token);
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
    const hiddenKeys = productionPlanningWidgetItems.map((item) => item.id).filter((key) => widgetVisibility[key] === false);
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
    const fallbackWidgetKey = productionPlanningWidgetItems[0]?.id || 'production-planning-nav-bar';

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

  const filteredBomsForProduct = useMemo(() => {
    if (!planProductId) return boms;
    return boms.filter((bom) => Number(bom.product_id) === Number(planProductId));
  }, [boms, planProductId]);

  const latestPlanForSelectedProduct = useMemo(() => {
    if (!planProductId) return null;

    const productPlans = plans.filter((plan) => Number(plan.product_id) === Number(planProductId));
    if (productPlans.length === 0) return null;

    return productPlans.reduce((latest, current) => {
      const latestDate = new Date(String(latest.plan_date)).getTime();
      const currentDate = new Date(String(current.plan_date)).getTime();

      if (currentDate > latestDate) return current;
      if (currentDate === latestDate && Number(current.id) > Number(latest.id)) return current;
      return latest;
    });
  }, [plans, planProductId]);

  const sortedPlans = useMemo(() => {
    return [...plans].sort((a, b) => {
      const aDate = new Date(String(a.plan_date)).getTime();
      const bDate = new Date(String(b.plan_date)).getTime();

      if (aDate !== bDate) return bDate - aDate;
      return Number(b.id) - Number(a.id);
    });
  }, [plans]);

  const todayPlans = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return sortedPlans.filter((plan) => String(plan.plan_date).slice(0, 10) === today);
  }, [sortedPlans]);

  useEffect(() => {
    if (!latestPlanForSelectedProduct) return;

    const latestTarget = Number(latestPlanForSelectedProduct.target_quantity || 0);
    if (latestTarget > 0) {
      setPlanTargetQuantity(String(latestTarget));
    }
  }, [latestPlanForSelectedProduct]);

  const createPlan = async () => {
    if (!token) return;
    setMessage('');
    setErrorMessage('');

    if (!planProductId) {
      setErrorMessage('Please select a finished product before saving the plan.');
      return;
    }

    if (!planDate) {
      setErrorMessage('Please select the production date.');
      return;
    }

    if (Number(planTargetQuantity || 0) <= 0) {
      setErrorMessage('Target quantity must be greater than 0.');
      return;
    }

    if (Number(planBatchCount || 0) <= 0) {
      setErrorMessage('Batch count must be greater than 0.');
      return;
    }

    try {
      setSaving(true);
      await axios.post(
        `${API_URL}/api/production/plans`,
        {
          product_id: planProductId,
          bom_id: planBomId || null,
          plan_date: planDate,
          shift: planShift || null,
          target_quantity: Number(planTargetQuantity || 0),
          batch_count: Number(planBatchCount || 0),
          priority: planPriority,
          status: 'scheduled',
          notes: planNotes || null,
        },
        { headers: authHeaders(token) }
      );

      setPlanProductId(0);
      setPlanBomId(0);
      setPlanDate(new Date().toISOString().slice(0, 10));
      setPlanShift('Morning');
      setPlanTargetQuantity('100');
      setPlanBatchCount('1');
      setPlanPriority('medium');
      setPlanNotes('');
      setMessage('Production plan created successfully.');
      setErrorMessage('');
      await loadAll(token);
    } catch (error: any) {
      const apiMessage = error?.response?.data?.message || 'Failed to create production plan.';
      const firstError = Object.values(error?.response?.data?.errors || {})?.[0] as string[] | undefined;
      setErrorMessage(firstError?.[0] || apiMessage);
    } finally {
      setSaving(false);
    }
  };

  const deletePlan = async (plan: ProductionPlan) => {
    if (!token) return;
    try {
      setDeletingPlanId(plan.id);
      setMessage('');
      setErrorMessage('');
      const res = await axios.delete(`${API_URL}/api/production/plans/${plan.id}`, { headers: authHeaders(token) });
      setPlanToDelete(null);
      setViewingPlan((v) => (v && v.id === plan.id ? null : v));
      setMessage(res.data?.message || 'Plan deleted.');
      await loadPlans(token);
    } catch (error) {
      setPlanToDelete(null);
      setErrorMessage((error as { response?: { data?: { message?: string } } })?.response?.data?.message || 'Could not delete the plan.');
    } finally {
      setDeletingPlanId(null);
    }
  };

  const createOrder = async (planId: number) => {
    if (!token) return;
    try {
      setCreatingOrderPlanId(planId);
      setMessage('');
      setErrorMessage('');
      await axios.post(`${API_URL}/api/production/plans/${planId}/create-order`, {}, { headers: authHeaders(token) });
      setMessage('Production order created from selected plan.');
      await loadPlans(token);
    } catch (error: any) {
      const apiMessage = error?.response?.data?.message || 'Failed to create production order.';
      const firstError = Object.values(error?.response?.data?.errors || {})?.[0] as string[] | undefined;
      setErrorMessage(firstError?.[0] || apiMessage);
    } finally {
      setCreatingOrderPlanId(null);
    }
  };

  const openCreateOrderConfirm = (plan: ProductionPlan) => {
    setConfirmModal({ open: true, plan });
  };

  const closeCreateOrderConfirm = () => {
    setConfirmModal({ open: false, plan: null });
  };

  const confirmCreateOrder = async () => {
    if (!confirmModal.plan) return;
    const planId = confirmModal.plan.id;
    closeCreateOrderConfirm();
    await createOrder(planId);
  };

  const applyQuickFilter = async (key: QuickFilterKey) => {
    const today = toDateInput(new Date());
    const weekRange = getWeekRange();

    setQuickFilter(key);
    if (key === 'all') {
      setFromDate('');
      setToDate('');
      setStatusFilter('');
    } else if (key === 'today') {
      setFromDate(today);
      setToDate(today);
      setStatusFilter('');
    } else if (key === 'this_week') {
      setFromDate(weekRange.start);
      setToDate(weekRange.end);
      setStatusFilter('');
    } else if (key === 'pending_orders') {
      setFromDate('');
      setToDate('');
      setStatusFilter('scheduled');
    }

    if (!token) return;

    try {
      setMessage('');
      setErrorMessage('');
      await axios.get(`${API_URL}/api/production/plans`, {
        headers: authHeaders(token),
        params: {
          from_date: key === 'today' ? today : key === 'this_week' ? weekRange.start : undefined,
          to_date: key === 'today' ? today : key === 'this_week' ? weekRange.end : undefined,
          status: key === 'pending_orders' ? 'scheduled' : undefined,
          per_page: 200,
        },
      }).then((res) => {
        setPlans(res.data?.data?.data || []);
        setSummary(res.data?.data?.summary || {
          total_plans: 0,
          today_plans: 0,
          total_target_quantity: 0,
          scheduled_or_order_created: 0,
        });
      });
    } catch (error: any) {
      setErrorMessage(error?.response?.data?.message || 'Failed to apply quick filter.');
    }
  };

  const applyFilters = async () => {
    if (!token) return;

    if (fromDate && toDate && fromDate > toDate) {
      setErrorMessage('From Date cannot be later than To Date.');
      return;
    }

    try {
      setApplyingFilters(true);
      setMessage('');
      setErrorMessage('');
      await loadPlans(token, {
        from_date: fromDate,
        to_date: toDate,
        status: statusFilter,
      });
      setMessage('Filters applied.');
    } catch (error: any) {
      setErrorMessage(error?.response?.data?.message || 'Failed to apply filters.');
    } finally {
      setApplyingFilters(false);
    }
  };


  const priorityTone = (priority: ProductionPlan['priority']) => (priority === 'high' ? 'red' : priority === 'medium' ? 'amber' : 'neutral');
  const qty = (v: number | string | null | undefined, digits = 3) =>
    Number(v || 0).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: digits });
  const productLabel = (plan: ProductionPlan) => `${plan.product?.code || '—'} · ${plan.product?.name || '—'}`;

  const quickFilters: { key: QuickFilterKey; label: string }[] = [
    { key: 'all', label: 'All plans' },
    { key: 'today', label: 'Today' },
    { key: 'this_week', label: 'This week' },
    { key: 'pending_orders', label: 'Waiting for an order' },
  ];

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-stone-50">
        <PageSkeleton />
      </div>
    );
  }

  return (
    <div className={ui.page}>
      <main className={ui.main}>
        {isWidgetVisible('production-planning-nav-bar') && (
          <div className="relative">
            <PageHeader
              title="Production planning"
              description="Decide what to make, when and how much, then turn each plan into a production order."
            />
            {!widgetControlsLocked && (
              <HideButton onClick={() => stageWidgetVisibilityChange('production-planning-nav-bar', false)} className="absolute right-0 top-0" />
            )}
          </div>
        )}

        {isWidgetVisible('production-planning-flow-card') && (
          <div className="relative">
            <ol className="grid gap-px overflow-hidden rounded-lg border border-stone-200 bg-stone-200 text-sm sm:grid-cols-4">
              {['Check existing plans', 'Add a plan for the day', "Review today's queue", 'Create the production order'].map((step, i) => (
                <li key={step} className="flex items-center gap-3 bg-white px-4 py-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-stone-300 text-xs font-semibold text-stone-600">
                    {i + 1}
                  </span>
                  <span className="text-stone-700">{step}</span>
                </li>
              ))}
            </ol>
            {!widgetControlsLocked && (
              <HideButton onClick={() => stageWidgetVisibilityChange('production-planning-flow-card', false)} className="absolute -right-2 -top-2" />
            )}
          </div>
        )}

        {message && <Notice tone="success" onClose={() => setMessage('')}>{message}</Notice>}
        {errorMessage && <Notice tone="error" onClose={() => setErrorMessage('')}>{errorMessage}</Notice>}

        {isWidgetVisible('production-planning-summary-cards') && (
          <StatRow onHide={!widgetControlsLocked ? () => stageWidgetVisibilityChange('production-planning-summary-cards', false) : undefined}>
            <Stat label="Plans" value={summary.total_plans} hint="Matching the current filter" />
            <Stat label="Planned for today" value={summary.today_plans} />
            <Stat label="Total target quantity" value={qty(summary.total_target_quantity)} />
            <Stat label="Scheduled or ordered" value={summary.scheduled_or_order_created} />
          </StatRow>
        )}

        {isWidgetVisible('production-planning-content-panels') && (
          <>
            <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
              {/* New plan */}
              <section className={ui.panel}>
                <div className={ui.panelHead}>
                  <div>
                    <h2 className={ui.panelTitle}>New production plan</h2>
                    <p className={ui.panelHint}>Pick the product first. The BOM version is optional.</p>
                  </div>
                </div>
                <div className={`${ui.panelBody} grid gap-4 sm:grid-cols-2`}>
                  <div>
                    <label htmlFor="plan-product" className={ui.label}>
                      Product <span className="text-rose-600">*</span>
                    </label>
                    <select
                      id="plan-product"
                      value={planProductId}
                      onChange={(e) => {
                        setPlanProductId(Number(e.target.value));
                        setPlanBomId(0);
                      }}
                      className={ui.input}
                    >
                      <option value={0}>Select product</option>
                      {products.map((product) => (
                        <option key={product.id} value={product.id}>
                          {product.code} · {product.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="plan-bom" className={ui.label}>
                      BOM version
                    </label>
                    <select id="plan-bom" value={planBomId} onChange={(e) => setPlanBomId(Number(e.target.value))} className={ui.input}>
                      <option value={0}>Use the current BOM</option>
                      {filteredBomsForProduct.map((bom) => (
                        <option key={bom.id} value={bom.id}>
                          {bom.version} · batch {qty(bom.batch_size)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="plan-date" className={ui.label}>
                      Date <span className="text-rose-600">*</span>
                    </label>
                    <input id="plan-date" type="date" value={planDate} onChange={(e) => setPlanDate(e.target.value)} className={ui.input} />
                  </div>
                  <div>
                    <label htmlFor="plan-shift" className={ui.label}>
                      Shift
                    </label>
                    <select id="plan-shift" value={planShift} onChange={(e) => setPlanShift(e.target.value)} className={ui.input}>
                      <option value="Morning">Morning</option>
                      <option value="Evening">Evening</option>
                      <option value="Night">Night</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="plan-target" className={ui.label}>
                      Target quantity <span className="text-rose-600">*</span>
                    </label>
                    <input
                      id="plan-target"
                      type="number"
                      min="0"
                      step="0.001"
                      value={planTargetQuantity}
                      onChange={(e) => setPlanTargetQuantity(e.target.value)}
                      className={ui.input}
                    />
                    {latestPlanForSelectedProduct && (
                      <p className="mt-1 text-xs text-stone-500">Filled from the last plan for this product.</p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="plan-batches" className={ui.label}>
                      Number of batches <span className="text-rose-600">*</span>
                    </label>
                    <input
                      id="plan-batches"
                      type="number"
                      min="0"
                      step="0.01"
                      value={planBatchCount}
                      onChange={(e) => setPlanBatchCount(e.target.value)}
                      className={ui.input}
                    />
                    <p className="mt-1 text-xs text-stone-500">How many production runs for this date and shift.</p>
                  </div>
                  <div>
                    <label htmlFor="plan-priority" className={ui.label}>
                      Priority
                    </label>
                    <select
                      id="plan-priority"
                      value={planPriority}
                      onChange={(e) => setPlanPriority(e.target.value as 'low' | 'medium' | 'high')}
                      className={ui.input}
                    >
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="plan-notes" className={ui.label}>
                      Notes
                    </label>
                    <input id="plan-notes" value={planNotes} onChange={(e) => setPlanNotes(e.target.value)} className={ui.input} placeholder="Optional" />
                  </div>
                </div>
                <div className="flex justify-end border-t border-stone-200 bg-stone-50 px-5 py-3">
                  <button type="button" disabled={saving} onClick={createPlan} className={ui.primary}>
                    {saving ? 'Saving…' : 'Save plan'}
                  </button>
                </div>
              </section>

              {/* Today */}
              <section className={ui.panel}>
                <div className={ui.panelHead}>
                  <div>
                    <h2 className={ui.panelTitle}>Today&apos;s queue</h2>
                    <p className={ui.panelHint}>
                      {todayPlans.length} {todayPlans.length === 1 ? 'plan' : 'plans'} for{' '}
                      {new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' })}
                    </p>
                  </div>
                </div>
                {todayPlans.length === 0 ? (
                  <Empty>Nothing planned for today.</Empty>
                ) : (
                  <ul className="max-h-[460px] divide-y divide-stone-100 overflow-y-auto">
                    {todayPlans.map((plan) => (
                      <li key={plan.id} className="px-5 py-3">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-sm font-medium text-stone-900">{productLabel(plan)}</p>
                          <Badge tone={statusTone(plan.status)}>{readable(plan.status)}</Badge>
                        </div>
                        <p className="mt-1 text-xs text-stone-500">
                          {plan.shift || 'No shift'} · target {qty(plan.target_quantity)} · {qty(plan.batch_count, 2)} batches ·{' '}
                          <span className={plan.priority === 'high' ? 'font-medium text-rose-700' : ''}>{plan.priority} priority</span>
                        </p>
                        {plan.order_number && <p className="mt-0.5 text-xs text-stone-700">Order {plan.order_number}</p>}
                        {plan.notes && <p className="mt-0.5 text-xs text-stone-500">{plan.notes}</p>}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>

            {/* All plans */}
            <section className={ui.panel}>
              <div className={ui.panelHead}>
                <div>
                  <h2 className={ui.panelTitle}>Plans and production orders</h2>
                  <p className={ui.panelHint}>Newest first. Create the order when a plan is ready to start.</p>
                </div>
                <div className="flex flex-wrap gap-1" role="tablist" aria-label="Quick filters">
                  {quickFilters.map((f) => (
                    <button
                      key={f.key}
                      type="button"
                      role="tab"
                      aria-selected={quickFilter === f.key}
                      onClick={() => applyQuickFilter(f.key)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                        quickFilter === f.key ? 'bg-stone-900 text-white' : 'text-stone-600 hover:bg-stone-100'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid gap-3 border-b border-stone-200 bg-stone-50 px-5 py-3 sm:grid-cols-[repeat(3,minmax(0,1fr))_auto_auto] sm:items-end">
                <div>
                  <label htmlFor="plan-from" className={ui.label}>
                    From
                  </label>
                  <input id="plan-from" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className={ui.input} />
                </div>
                <div>
                  <label htmlFor="plan-to" className={ui.label}>
                    To
                  </label>
                  <input id="plan-to" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className={ui.input} />
                </div>
                <div>
                  <label htmlFor="plan-status" className={ui.label}>
                    Status
                  </label>
                  <select id="plan-status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={ui.input}>
                    <option value="">Any status</option>
                    <option value="draft">Draft</option>
                    <option value="scheduled">Scheduled</option>
                    <option value="order_created">Order created</option>
                    <option value="in_progress">In progress</option>
                    <option value="completed">Completed</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </div>
                <button type="button" disabled={applyingFilters} onClick={applyFilters} className={ui.primary}>
                  {applyingFilters ? 'Filtering…' : 'Filter'}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setQuickFilter('all');
                    setFromDate('');
                    setToDate('');
                    setStatusFilter('');
                    if (!token) return;
                    try {
                      setMessage('');
                      setErrorMessage('');
                      await loadPlans(token);
                    } catch (error) {
                      setErrorMessage((error as { response?: { data?: { message?: string } } })?.response?.data?.message || 'Failed to clear filters.');
                    }
                  }}
                  className={ui.secondary}
                >
                  Clear
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="min-w-full">
                  <thead className={ui.tableHead}>
                    <tr>
                      <th className={ui.th}>Date</th>
                      <th className={ui.th}>Product</th>
                      <th className={ui.thRight}>Target</th>
                      <th className={ui.thRight}>Batches</th>
                      <th className={ui.th}>Shift</th>
                      <th className={ui.th}>Priority</th>
                      <th className={ui.th}>Status</th>
                      <th className={ui.th}>Order</th>
                      <th className={ui.thRight}>
                        <span className="sr-only">Action</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className={ui.tableBody}>
                    {sortedPlans.length === 0 ? (
                      <tr>
                        <td colSpan={9}>
                          <Empty>No plans match. Change the filter or add a plan above.</Empty>
                        </td>
                      </tr>
                    ) : (
                      sortedPlans.map((plan) => (
                        <tr
                          key={plan.id}
                          onClick={() => setViewingPlan(plan)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') setViewingPlan(plan);
                          }}
                          tabIndex={0}
                          title="View plan"
                          className={`${ui.row} cursor-pointer focus:bg-stone-50 focus:outline-none`}
                        >
                          <td className={`${ui.td} whitespace-nowrap`}>{String(plan.plan_date).slice(0, 10)}</td>
                          <td className={`${ui.td} font-medium text-stone-900`}>{productLabel(plan)}</td>
                          <td className={ui.tdRight}>{qty(plan.target_quantity)}</td>
                          <td className={ui.tdRight}>{qty(plan.batch_count, 2)}</td>
                          <td className={ui.td}>{plan.shift || '—'}</td>
                          <td className={ui.td}>
                            <Badge tone={priorityTone(plan.priority)}>{plan.priority}</Badge>
                          </td>
                          <td className={ui.td}>
                            <Badge tone={statusTone(plan.status)}>{readable(plan.status)}</Badge>
                          </td>
                          <td className={`${ui.td} whitespace-nowrap`}>{plan.order_number || <span className="text-stone-400">—</span>}</td>
                          <td className={`${ui.td} text-right`} onClick={(e) => e.stopPropagation()}>
                            <div className="inline-flex items-center gap-1.5">
                              {plan.order_number ? (
                                <span className="px-1 text-xs text-stone-400">Ordered</span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => openCreateOrderConfirm(plan)}
                                  disabled={creatingOrderPlanId === plan.id}
                                  className={ui.smallDark}
                                >
                                  {creatingOrderPlanId === plan.id ? 'Creating…' : 'Create order'}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setPlanToDelete(plan)}
                                disabled={deletingPlanId === plan.id}
                                className={ui.danger}
                                aria-label={`Delete plan for ${plan.product?.name || 'product'} on ${String(plan.plan_date).slice(0, 10)}`}
                              >
                                {deletingPlanId === plan.id ? 'Deleting…' : 'Delete'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {!widgetControlsLocked && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => stageWidgetVisibilityChange('production-planning-content-panels', false)}
                  className="text-xs text-stone-400 hover:text-stone-700"
                >
                  Hide planning panels
                </button>
              </div>
            )}
          </>
        )}
      </main>

      {viewingPlan && (
        <PlanDetailsModal
          plan={sortedPlans.find((p) => p.id === viewingPlan.id) || viewingPlan}
          boms={boms}
          token={token}
          creating={creatingOrderPlanId === viewingPlan.id}
          onClose={() => setViewingPlan(null)}
          onCreateOrder={() => {
            const p = sortedPlans.find((x) => x.id === viewingPlan.id) || viewingPlan;
            setViewingPlan(null);
            openCreateOrderConfirm(p);
          }}
          onDelete={() => setPlanToDelete(sortedPlans.find((x) => x.id === viewingPlan.id) || viewingPlan)}
        />
      )}

      {planToDelete && (
        <div className={`${ui.overlay} z-[70]`} role="alertdialog" aria-modal="true" aria-labelledby="plan-delete-title">
          <div className={`${ui.modal} max-w-md`}>
            <div className="px-5 py-5">
              <h3 id="plan-delete-title" className="text-base font-semibold">
                Delete this plan?
              </h3>
              <p className="mt-2 text-sm text-stone-600">
                {productLabel(planToDelete)} on {String(planToDelete.plan_date).slice(0, 10)}
                {planToDelete.shift ? `, ${planToDelete.shift.toLowerCase()} shift` : ''} · target {qty(planToDelete.target_quantity)}.
              </p>
              {planToDelete.order_number && (
                <p className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  Its production order {planToDelete.order_number} will be removed too. Plans that production has already started from can&apos;t be deleted.
                </p>
              )}
            </div>
            <div className={ui.modalFoot}>
              <button type="button" onClick={() => setPlanToDelete(null)} disabled={deletingPlanId !== null} className={ui.secondary}>
                Cancel
              </button>
              <button
                type="button"
                onClick={() => deletePlan(planToDelete)}
                disabled={deletingPlanId !== null}
                className="inline-flex items-center justify-center rounded-md bg-rose-700 px-4 py-2 text-sm font-medium text-white hover:bg-rose-800 disabled:opacity-50"
              >
                {deletingPlanId === planToDelete.id ? 'Deleting…' : 'Delete plan'}
              </button>
            </div>
          </div>
        </div>
      )}

      {isWidgetVisible('production-planning-order-confirm-modal') && confirmModal.open && confirmModal.plan && (
        <div className={ui.overlay} role="dialog" aria-modal="true" aria-labelledby="order-confirm-title">
          <div className={`${ui.modal} max-w-md`}>
            <div className={ui.modalHead}>
              <h3 id="order-confirm-title" className="text-base font-semibold">
                Create production order?
              </h3>
            </div>
            <div className="space-y-3 px-5 py-4 text-sm text-stone-700">
              <p>
                {productLabel(confirmModal.plan)} on {String(confirmModal.plan.plan_date).slice(0, 10)}
                {confirmModal.plan.shift ? `, ${confirmModal.plan.shift.toLowerCase()} shift` : ''}.
              </p>
              <dl className="grid grid-cols-2 gap-3 rounded-md border border-stone-200 bg-stone-50 px-3 py-2">
                <div>
                  <dt className="text-xs text-stone-500">Target</dt>
                  <dd className="font-medium tabular-nums">{qty(confirmModal.plan.target_quantity)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-stone-500">Batches</dt>
                  <dd className="font-medium tabular-nums">{qty(confirmModal.plan.batch_count, 2)}</dd>
                </div>
              </dl>
            </div>
            <div className={ui.modalFoot}>
              <button type="button" onClick={closeCreateOrderConfirm} className={ui.secondary}>
                Cancel
              </button>
              <button type="button" onClick={confirmCreateOrder} className={ui.primary}>
                Create order
              </button>
            </div>
          </div>
        </div>
      )}

      {showSuperAdminConfirmModal && (
        <SuperAdminModal
          mode={superAdminModalMode}
          email={superAdminEmail}
          password={superAdminPassword}
          onEmail={setSuperAdminEmail}
          onPassword={setSuperAdminPassword}
          loading={superAdminConfirmLoading}
          hiddenItems={productionPlanningWidgetItems.filter((item) => widgetVisibility[item.id] === false)}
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
