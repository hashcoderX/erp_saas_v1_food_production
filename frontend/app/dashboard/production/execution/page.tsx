'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import axios from '@/lib/http';
import { Badge, Empty, HideButton, Notice, PageHeader, Stat, SuperAdminModal, statusTone, ui } from '../_components/ui';

type StepKey = 'step1' | 'step2' | 'step3' | 'step4';
type SuperAdminModalMode = 'apply' | 'restore' | 'unlock';
type WidgetVisibilityChange = { widget_key: string; is_visible: boolean };

const productionExecutionWidgetItems = [
  { id: 'production-execution-nav-bar', name: 'Production Execution Navigation Bar' },
  { id: 'production-execution-flow-card', name: 'Production Execution Flow Card' },
  { id: 'production-execution-summary-cards', name: 'Production Execution Summary Cards' },
  { id: 'production-execution-step-panels', name: 'Production Execution Step Panels' },
];

type QueueRow = {
  id: number;
  plan_date: string;
  shift?: string | null;
  target_quantity: number;
  priority: 'low' | 'medium' | 'high';
  status: 'draft' | 'scheduled' | 'order_created' | 'in_progress' | 'completed' | 'cancelled';
  order_number?: string | null;
  product?: { id: number; code: string; name: string; unit: string };
  bom?: { id: number; version: string; batch_size: number } | null;
};

type BatchRow = {
  id: number;
  batch_no?: string | null;
  production_plan_id?: number | null;
  production_quantity: number;
  produced_quantity: number;
  wastage_quantity: number;
  machine_name?: string | null;
  workstation_name?: string | null;
  worker_name?: string | null;
  status: 'started' | 'completed' | 'cancelled';
  started_at?: string | null;
  completed_at?: string | null;
  cancelled_at?: string | null;
  plan?: { id: number; order_number?: string | null; status: string; plan_date: string; shift?: string | null } | null;
  product?: { id: number; code: string; name: string; unit: string };
  bom?: { id: number; version: string; batch_size: number } | null;
};

export default function ProductionExecutionPage() {
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [activeStep, setActiveStep] = useState<StepKey>('step1');

  const [queue, setQueue] = useState<QueueRow[]>([]);
  const [batches, setBatches] = useState<BatchRow[]>([]);
  const [historyRows, setHistoryRows] = useState<BatchRow[]>([]);

  const [historyFromDate, setHistoryFromDate] = useState('');
  const [historyToDate, setHistoryToDate] = useState('');
  const [historyStatus, setHistoryStatus] = useState<'completed' | 'cancelled' | ''>('');
  const [historySearch, setHistorySearch] = useState('');
  const [historyCurrentPage, setHistoryCurrentPage] = useState(1);
  const historyPageSize = 10;

  const [selectedPlanId, setSelectedPlanId] = useState<number>(0);
  const [machineName, setMachineName] = useState('Machine-01');
  const [workstationName, setWorkstationName] = useState('WS-A');
  const [workerName, setWorkerName] = useState('');
  const [startNotes, setStartNotes] = useState('');

  const [updateBatchId, setUpdateBatchId] = useState<number>(0);
  const [updateStatus, setUpdateStatus] = useState<'started' | 'completed' | 'cancelled'>('started');
  const [updateProducedQty, setUpdateProducedQty] = useState('0');
  const [updateWastageQty, setUpdateWastageQty] = useState('0');
  const [updateNotes, setUpdateNotes] = useState('');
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

  const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000';
  const router = useRouter();
  const isWidgetVisible = (widgetKey: string) => widgetVisibility[widgetKey] !== false;
  const hiddenWidgetCount = productionExecutionWidgetItems.filter((item) => widgetVisibility[item.id] === false).length;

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

  const stepTabs: Array<{ key: StepKey; label: string }> = [
    { key: 'step1', label: 'Start a batch' },
    { key: 'step2', label: 'Update a batch' },
    { key: 'step3', label: 'Running now' },
    { key: 'step4', label: 'History' },
  ];

  const readableStatus = (status: string) => status.replace('_', ' ');

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken || storedToken === 'undefined' || storedToken === 'null') {
      router.push('/');
      return;
    }
    setToken(storedToken);
  }, [router]);

  const loadData = async (authToken: string) => {
    try {
      setLoading(true);
      setMessage('');
      setErrorMessage('');
      const [queueRes, batchesRes, historyRes] = await Promise.all([
        axios.get(`${API_URL}/api/production/execution/queue`, { headers: authHeaders(authToken) }),
        axios.get(`${API_URL}/api/production/execution/active-batches`, { headers: authHeaders(authToken) }),
        axios.get(`${API_URL}/api/production/execution/batch-history`, {
          headers: authHeaders(authToken),
          params: {
            from_date: historyFromDate || undefined,
            to_date: historyToDate || undefined,
            status: historyStatus || undefined,
            search: historySearch || undefined,
            per_page: 200,
          },
        }),
      ]);

      setQueue(queueRes.data?.data || []);
      setBatches(batchesRes.data?.data || []);
      setHistoryRows(historyRes.data?.data?.data || []);
    } catch (error: any) {
      console.error('Failed to load execution data:', error);
      if (error?.response?.status === 401) {
        localStorage.removeItem('token');
        router.push('/');
        return;
      }
      setErrorMessage(error?.response?.data?.message || 'Failed to load execution data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!token) return;
    loadData(token);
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
    const hiddenKeys = productionExecutionWidgetItems.map((item) => item.id).filter((key) => widgetVisibility[key] === false);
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
    const fallbackWidgetKey = productionExecutionWidgetItems[0]?.id || 'production-execution-nav-bar';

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

  const applyHistoryFilters = async () => {
    if (!token) return;
    setHistoryCurrentPage(1);
    await loadData(token);
    setActiveStep('step4');
  };

  const historyTotalPages = Math.max(1, Math.ceil(historyRows.length / historyPageSize));
  const historyStartIndex = (historyCurrentPage - 1) * historyPageSize;
  const pagedHistoryRows = historyRows.slice(historyStartIndex, historyStartIndex + historyPageSize);

  useEffect(() => {
    setHistoryCurrentPage((prev) => Math.min(prev, historyTotalPages));
  }, [historyTotalPages]);

  const exportHistoryCsv = () => {
    if (historyRows.length === 0) {
      setErrorMessage('No history rows available to export.');
      setMessage('');
      return;
    }

    const headers = [
      'Batch ID',
      'Batch No',
      'Order Number',
      'Plan Date',
      'Product Code',
      'Product Name',
      'Target Qty',
      'Produced Qty',
      'Wastage Qty',
      'Status',
      'Machine',
      'Workstation',
      'Worker',
      'Started At',
      'Completed At',
      'Cancelled At',
    ];

    const rows = historyRows.map((row) => [
      row.id,
      row.batch_no || '',
      row.plan?.order_number || '',
      row.plan?.plan_date || '',
      row.product?.code || '',
      row.product?.name || '',
      Number(row.production_quantity || 0).toFixed(3),
      Number(row.produced_quantity || 0).toFixed(3),
      Number(row.wastage_quantity || 0).toFixed(3),
      row.status,
      row.machine_name || '',
      row.workstation_name || '',
      row.worker_name || '',
      row.started_at || '',
      row.completed_at || '',
      row.cancelled_at || '',
    ]);

    const csv = [headers, ...rows]
      .map((line) => line.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `production_batch_history_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const startBatch = async () => {
    if (!token) return;
    setMessage('');
    setErrorMessage('');

    if (!selectedPlanId) {
      setErrorMessage('Select a queued plan first.');
      return;
    }

    try {
      setSaving(true);
      await axios.post(
        `${API_URL}/api/production/execution/start-batch`,
        {
          production_plan_id: selectedPlanId,
          machine_name: machineName || null,
          workstation_name: workstationName || null,
          worker_name: workerName || null,
          notes: startNotes || null,
        },
        { headers: authHeaders(token) }
      );

      setSelectedPlanId(0);
      setWorkerName('');
      setStartNotes('');
      setMessage('Production batch started successfully. Raw materials consumed from inventory.');
      setErrorMessage('');
      await loadData(token);
      setActiveStep('step2');
    } catch (error: any) {
      const apiMessage = error?.response?.data?.message || 'Failed to start production batch.';
      const firstError = Object.values(error?.response?.data?.errors || {})?.[0] as string[] | undefined;
      setErrorMessage(firstError?.[0] || apiMessage);
    } finally {
      setSaving(false);
    }
  };

  const updateBatch = async () => {
    if (!token) return;
    setMessage('');
    setErrorMessage('');

    if (!updateBatchId) {
      setErrorMessage('Select active batch first.');
      return;
    }

    try {
      setSaving(true);
      await axios.put(
        `${API_URL}/api/production/execution/batches/${updateBatchId}`,
        {
          status: updateStatus,
          produced_quantity: Number(updateProducedQty || 0),
          wastage_quantity: Number(updateWastageQty || 0),
          notes: updateNotes || null,
        },
        { headers: authHeaders(token) }
      );

      setUpdateNotes('');
      setMessage('Production batch updated successfully.');
      setErrorMessage('');
      await loadData(token);

      if (updateStatus === 'completed' || updateStatus === 'cancelled') {
        setActiveStep('step4');
      } else {
        setActiveStep('step3');
      }
    } catch (error: any) {
      const apiMessage = error?.response?.data?.message || 'Failed to update batch.';
      const firstError = Object.values(error?.response?.data?.errors || {})?.[0] as string[] | undefined;
      setErrorMessage(firstError?.[0] || apiMessage);
    } finally {
      setSaving(false);
    }
  };


  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-stone-50">
        <PageSkeleton />
      </div>
    );
  }

  const qty = (v: number | string | null | undefined) => Number(v || 0).toLocaleString(undefined, { maximumFractionDigits: 3 });
  const selectedQueuePlan = queue.find((p) => Number(p.id) === Number(selectedPlanId));
  const selectedActiveBatch = batches.find((b) => Number(b.id) === Number(updateBatchId));

  return (
    <div className={ui.page}>
      <main className={ui.main}>
        {isWidgetVisible('production-execution-nav-bar') && (
          <div className="relative">
            <PageHeader
              title="Production floor"
              description="Start batches from planned orders, record what was made and wasted, and keep the batch history."
            />
            {!widgetControlsLocked && (
              <HideButton onClick={() => stageWidgetVisibilityChange('production-execution-nav-bar', false)} className="absolute right-0 top-0" />
            )}
          </div>
        )}

        {isWidgetVisible('production-execution-summary-cards') && (
          <div className="relative">
            <dl className="grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-stone-200 bg-stone-200 sm:grid-cols-3">
              <Stat label="Waiting to start" value={queue.length} hint="Plans with a production order" />
              <Stat label="Running now" value={batches.length} hint="Started batches" />
              <Stat label="Finished batches" value={historyRows.length} hint="Completed or cancelled, in the history filter" />
            </dl>
            {!widgetControlsLocked && (
              <HideButton onClick={() => stageWidgetVisibilityChange('production-execution-summary-cards', false)} className="absolute -right-2 -top-2" />
            )}
          </div>
        )}

        {message && <Notice tone="success" onClose={() => setMessage('')}>{message}</Notice>}
        {errorMessage && <Notice tone="error" onClose={() => setErrorMessage('')}>{errorMessage}</Notice>}

        {isWidgetVisible('production-execution-step-panels') && (
          <section className={ui.panel}>
            {/* Steps */}
            <div className="relative border-b border-stone-200">
              <nav className="grid grid-cols-2 sm:grid-cols-4" aria-label="Steps">
                {stepTabs.map((tab, i) => {
                  const active = activeStep === tab.key;
                  const count = tab.key === 'step1' ? queue.length : tab.key === 'step2' || tab.key === 'step3' ? batches.length : historyRows.length;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setActiveStep(tab.key)}
                      aria-current={active ? 'step' : undefined}
                      className={`flex items-center gap-3 border-b-2 px-5 py-3 text-left text-sm transition-colors ${
                        active ? 'border-stone-900 text-stone-900' : 'border-transparent text-stone-500 hover:bg-stone-50 hover:text-stone-800'
                      }`}
                    >
                      <span
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                          active ? 'bg-stone-900 text-white' : 'border border-stone-300 text-stone-500'
                        }`}
                      >
                        {i + 1}
                      </span>
                      <span className="min-w-0 flex-1 truncate font-medium">{tab.label}</span>
                      <span className="text-xs tabular-nums text-stone-400">{count}</span>
                    </button>
                  );
                })}
              </nav>
              {isWidgetVisible('production-execution-flow-card') && (
                <p className="border-t border-stone-100 bg-stone-50 px-5 py-2 text-xs text-stone-500">
                  Start a batch from the queue, update it as work finishes, watch running batches, then review or export the history.
                  {!widgetControlsLocked && (
                    <button
                      type="button"
                      onClick={() => stageWidgetVisibilityChange('production-execution-flow-card', false)}
                      className="ml-2 text-stone-400 underline-offset-2 hover:text-stone-700 hover:underline"
                    >
                      Hide tip
                    </button>
                  )}
                </p>
              )}
            </div>

            {/* Step 1: start */}
            {activeStep === 'step1' && (
              <div>
                <div className="grid gap-4 p-5 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label htmlFor="exec-plan" className={ui.label}>
                      Planned order <span className="text-rose-600">*</span>
                    </label>
                    <select id="exec-plan" value={selectedPlanId} onChange={(e) => setSelectedPlanId(Number(e.target.value))} className={ui.input}>
                      <option value={0}>{queue.length === 0 ? 'Nothing waiting. Create an order in Planning first.' : 'Select a planned order'}</option>
                      {queue.map((plan) => (
                        <option key={plan.id} value={plan.id}>
                          {plan.order_number || `Plan #${plan.id}`} · {plan.product?.code || '—'} {plan.product?.name || ''} · {String(plan.plan_date).slice(0, 10)} · {qty(plan.target_quantity)}{' '}
                          {plan.product?.unit || ''}
                        </option>
                      ))}
                    </select>
                    {selectedQueuePlan && (
                      <p className="mt-1 text-xs text-stone-500">
                        {selectedQueuePlan.shift || 'No shift'} shift · {selectedQueuePlan.priority} priority
                        {selectedQueuePlan.bom ? ` · BOM ${selectedQueuePlan.bom.version}` : ''}
                      </p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="exec-machine" className={ui.label}>
                      Machine
                    </label>
                    <input id="exec-machine" value={machineName} onChange={(e) => setMachineName(e.target.value)} className={ui.input} placeholder="e.g. Machine-01" />
                  </div>
                  <div>
                    <label htmlFor="exec-ws" className={ui.label}>
                      Workstation
                    </label>
                    <input id="exec-ws" value={workstationName} onChange={(e) => setWorkstationName(e.target.value)} className={ui.input} placeholder="e.g. WS-A" />
                  </div>
                  <div>
                    <label htmlFor="exec-worker" className={ui.label}>
                      Operator
                    </label>
                    <input id="exec-worker" value={workerName} onChange={(e) => setWorkerName(e.target.value)} className={ui.input} placeholder="Who is running it" />
                  </div>
                  <div>
                    <label htmlFor="exec-notes" className={ui.label}>
                      Notes
                    </label>
                    <input id="exec-notes" value={startNotes} onChange={(e) => setStartNotes(e.target.value)} className={ui.input} placeholder="Optional" />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 bg-stone-50 px-5 py-3">
                  <p className="text-xs text-stone-500">Starting takes the raw materials in the BOM out of stock.</p>
                  <button type="button" disabled={saving} onClick={startBatch} className={ui.primary}>
                    {saving ? 'Starting…' : 'Start batch'}
                  </button>
                </div>
              </div>
            )}

            {/* Step 2: update */}
            {activeStep === 'step2' && (
              <div>
                <div className="grid gap-4 p-5 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label htmlFor="exec-batch" className={ui.label}>
                      Running batch <span className="text-rose-600">*</span>
                    </label>
                    <select
                      id="exec-batch"
                      value={updateBatchId}
                      onChange={(e) => {
                        const id = Number(e.target.value);
                        setUpdateBatchId(id);
                        const found = batches.find((batch) => batch.id === id);
                        if (found) {
                          setUpdateStatus(found.status);
                          setUpdateProducedQty(String(found.produced_quantity ?? 0));
                          setUpdateWastageQty(String(found.wastage_quantity ?? 0));
                        }
                      }}
                      className={ui.input}
                    >
                      <option value={0}>{batches.length === 0 ? 'No batches running' : 'Select a running batch'}</option>
                      {batches.map((batch) => (
                        <option key={batch.id} value={batch.id}>
                          {batch.batch_no || `#${batch.id}`} · {batch.product?.code || '—'} {batch.product?.name || ''} · target {qty(batch.production_quantity)}
                        </option>
                      ))}
                    </select>
                    {selectedActiveBatch && (
                      <p className="mt-1 text-xs text-stone-500">
                        Target {qty(selectedActiveBatch.production_quantity)} {selectedActiveBatch.product?.unit || ''}
                        {selectedActiveBatch.started_at ? ` · started ${new Date(selectedActiveBatch.started_at).toLocaleString()}` : ''}
                      </p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="exec-produced" className={ui.label}>
                      Produced quantity
                    </label>
                    <input
                      id="exec-produced"
                      type="number"
                      min="0"
                      step="0.001"
                      value={updateProducedQty}
                      onChange={(e) => setUpdateProducedQty(e.target.value)}
                      className={ui.input}
                    />
                  </div>
                  <div>
                    <label htmlFor="exec-wastage" className={ui.label}>
                      Wasted quantity
                    </label>
                    <input
                      id="exec-wastage"
                      type="number"
                      min="0"
                      step="0.001"
                      value={updateWastageQty}
                      onChange={(e) => setUpdateWastageQty(e.target.value)}
                      className={ui.input}
                    />
                  </div>
                  <fieldset className="sm:col-span-2">
                    <legend className={ui.label}>Status</legend>
                    <div className="inline-grid grid-cols-3 overflow-hidden rounded-md border border-stone-300 text-sm">
                      {(
                        [
                          { v: 'started', l: 'Still running' },
                          { v: 'completed', l: 'Completed' },
                          { v: 'cancelled', l: 'Cancelled' },
                        ] as const
                      ).map((o) => (
                        <label
                          key={o.v}
                          className={`cursor-pointer border-l border-stone-300 px-4 py-2 text-center first:border-l-0 ${
                            updateStatus === o.v
                              ? o.v === 'cancelled'
                                ? 'bg-rose-600 text-white'
                                : 'bg-stone-900 text-white'
                              : 'bg-white text-stone-700 hover:bg-stone-50'
                          }`}
                        >
                          <input
                            type="radio"
                            name="exec-status"
                            value={o.v}
                            checked={updateStatus === o.v}
                            onChange={() => setUpdateStatus(o.v)}
                            className="sr-only"
                          />
                          {o.l}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <div className="sm:col-span-2">
                    <label htmlFor="exec-update-notes" className={ui.label}>
                      Notes
                    </label>
                    <input id="exec-update-notes" value={updateNotes} onChange={(e) => setUpdateNotes(e.target.value)} className={ui.input} placeholder="Optional" />
                  </div>
                </div>
                <div className="flex justify-end border-t border-stone-200 bg-stone-50 px-5 py-3">
                  <button type="button" disabled={saving} onClick={updateBatch} className={ui.primary}>
                    {saving ? 'Saving…' : 'Save update'}
                  </button>
                </div>
              </div>
            )}

            {/* Step 3: running */}
            {activeStep === 'step3' && (
              <div className="overflow-x-auto">
                <table className="min-w-full">
                  <thead className={ui.tableHead}>
                    <tr>
                      <th className={ui.th}>Batch</th>
                      <th className={ui.th}>Product</th>
                      <th className={ui.thRight}>Target</th>
                      <th className={ui.thRight}>Produced</th>
                      <th className={ui.thRight}>Wasted</th>
                      <th className={ui.th}>Machine · station · operator</th>
                      <th className={ui.th}>Status</th>
                    </tr>
                  </thead>
                  <tbody className={ui.tableBody}>
                    {batches.length === 0 ? (
                      <tr>
                        <td colSpan={7}>
                          <Empty>No batches running right now.</Empty>
                        </td>
                      </tr>
                    ) : (
                      batches.map((batch) => (
                        <tr key={batch.id} className={ui.row}>
                          <td className={ui.td}>
                            <p className="font-medium text-stone-900">{batch.batch_no || `#${batch.id}`}</p>
                            {batch.plan?.order_number && <p className="text-xs text-stone-500">{batch.plan.order_number}</p>}
                          </td>
                          <td className={ui.td}>
                            {batch.product?.code || '—'} · {batch.product?.name || '—'}
                          </td>
                          <td className={ui.tdRight}>{qty(batch.production_quantity)}</td>
                          <td className={ui.tdRight}>{qty(batch.produced_quantity)}</td>
                          <td className={`${ui.tdRight} ${Number(batch.wastage_quantity) > 0 ? 'text-rose-700' : ''}`}>{qty(batch.wastage_quantity)}</td>
                          <td className={`${ui.td} text-xs text-stone-500`}>
                            {[batch.machine_name, batch.workstation_name, batch.worker_name].map((v) => v || '—').join(' · ')}
                          </td>
                          <td className={ui.td}>
                            <Badge tone={statusTone(batch.status)}>{batch.status === 'started' ? 'running' : readableStatus(batch.status)}</Badge>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* Step 4: history */}
            {activeStep === 'step4' && (
              <div>
                <div className="grid gap-3 border-b border-stone-200 bg-stone-50 px-5 py-3 sm:grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,1.5fr)_auto_auto] sm:items-end">
                  <div>
                    <label htmlFor="hist-from" className={ui.label}>
                      From
                    </label>
                    <input id="hist-from" type="date" value={historyFromDate} onChange={(e) => setHistoryFromDate(e.target.value)} className={ui.input} />
                  </div>
                  <div>
                    <label htmlFor="hist-to" className={ui.label}>
                      To
                    </label>
                    <input id="hist-to" type="date" value={historyToDate} onChange={(e) => setHistoryToDate(e.target.value)} className={ui.input} />
                  </div>
                  <div>
                    <label htmlFor="hist-status" className={ui.label}>
                      Status
                    </label>
                    <select
                      id="hist-status"
                      value={historyStatus}
                      onChange={(e) => setHistoryStatus(e.target.value as 'completed' | 'cancelled' | '')}
                      className={ui.input}
                    >
                      <option value="">Completed or cancelled</option>
                      <option value="completed">Completed</option>
                      <option value="cancelled">Cancelled</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="hist-search" className={ui.label}>
                      Search
                    </label>
                    <input id="hist-search" value={historySearch} onChange={(e) => setHistorySearch(e.target.value)} className={ui.input} placeholder="Product or order number" />
                  </div>
                  <button type="button" onClick={applyHistoryFilters} className={ui.primary}>
                    Filter
                  </button>
                  <button type="button" onClick={exportHistoryCsv} className={ui.secondary}>
                    CSV
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="min-w-full">
                    <thead className={ui.tableHead}>
                      <tr>
                        <th className={ui.th}>Batch</th>
                        <th className={ui.th}>Product</th>
                        <th className={ui.thRight}>Target</th>
                        <th className={ui.thRight}>Produced</th>
                        <th className={ui.thRight}>Wasted</th>
                        <th className={ui.th}>Status</th>
                        <th className={ui.th}>Started</th>
                      </tr>
                    </thead>
                    <tbody className={ui.tableBody}>
                      {historyRows.length === 0 ? (
                        <tr>
                          <td colSpan={7}>
                            <Empty>No finished batches match the filter.</Empty>
                          </td>
                        </tr>
                      ) : (
                        pagedHistoryRows.map((row) => (
                          <tr key={row.id} className={ui.row}>
                            <td className={ui.td}>
                              <p className="font-medium text-stone-900">{row.batch_no || `#${row.id}`}</p>
                              {row.plan?.order_number && <p className="text-xs text-stone-500">{row.plan.order_number}</p>}
                            </td>
                            <td className={ui.td}>
                              {row.product?.code || '—'} · {row.product?.name || '—'}
                            </td>
                            <td className={ui.tdRight}>{qty(row.production_quantity)}</td>
                            <td className={ui.tdRight}>{qty(row.produced_quantity)}</td>
                            <td className={`${ui.tdRight} ${Number(row.wastage_quantity) > 0 ? 'text-rose-700' : ''}`}>{qty(row.wastage_quantity)}</td>
                            <td className={ui.td}>
                              <Badge tone={statusTone(row.status)}>{row.status}</Badge>
                            </td>
                            <td className={`${ui.td} whitespace-nowrap text-stone-500`}>{row.started_at ? new Date(row.started_at).toLocaleString() : '—'}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
                {historyRows.length > 0 && (
                  <div className="flex items-center justify-between border-t border-stone-200 px-5 py-3 text-xs text-stone-500">
                    <p>
                      {historyStartIndex + 1}–{Math.min(historyStartIndex + historyPageSize, historyRows.length)} of {historyRows.length}
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setHistoryCurrentPage((prev) => Math.max(1, prev - 1))}
                        disabled={historyCurrentPage <= 1}
                        className={ui.small}
                      >
                        Previous
                      </button>
                      <span>
                        Page {historyCurrentPage} of {historyTotalPages}
                      </span>
                      <button
                        type="button"
                        onClick={() => setHistoryCurrentPage((prev) => Math.min(historyTotalPages, prev + 1))}
                        disabled={historyCurrentPage >= historyTotalPages}
                        className={ui.small}
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {!widgetControlsLocked && (
              <div className="flex justify-end border-t border-stone-200 px-5 py-2">
                <button type="button" onClick={() => stageWidgetVisibilityChange('production-execution-step-panels', false)} className="text-xs text-stone-400 hover:text-stone-700">
                  Hide this panel
                </button>
              </div>
            )}
          </section>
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
          hiddenItems={productionExecutionWidgetItems.filter((item) => widgetVisibility[item.id] === false)}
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
