'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import axios from '@/lib/http';
import { Badge, Empty, HideButton, Notice, PageHeader, Stat, SuperAdminModal, statusTone, ui } from '../_components/ui';

type BatchRow = {
  id: number;
  batch_no?: string | null;
  status: 'completed' | 'cancelled' | 'started';
  production_quantity: number;
  produced_quantity: number;
  wastage_quantity: number;
  started_at?: string | null;
  completed_at?: string | null;
  plan?: { order_number?: string | null; plan_date?: string | null } | null;
  product?: { code: string; name: string; unit: string };
};

type QcInspection = {
  id: number;
  production_order_id: number;
  inspection_date: string;
  inspector_name: string;
  quality_status: 'approved' | 'rejected' | 'hold';
  approved_quantity: number;
  rejected_quantity: number;
  food_safety_checklist?: {
    temperature_check?: boolean;
    hygiene_check?: boolean;
    packaging_check?: boolean;
    label_check?: boolean;
  } | null;
  defects_notes?: string | null;
  rejection_reason?: string | null;
  report_notes?: string | null;
  productionOrder?: BatchRow;
  production_order?: BatchRow;
};

type QcSummary = {
  total_inspections: number;
  approved_batches: number;
  rejected_batches: number;
  hold_batches: number;
  approved_quantity: number;
  rejected_quantity: number;
};

type SuperAdminModalMode = 'apply' | 'restore' | 'unlock';
type WidgetVisibilityChange = { widget_key: string; is_visible: boolean };

const productionQcWidgetItems = [
  { id: 'production-qc-nav-bar', name: 'Production Quality Control Navigation Bar' },
  { id: 'production-qc-summary-cards', name: 'Production Quality Control Summary Cards' },
  { id: 'production-qc-content-panels', name: 'Production Quality Control Content Panels' },
];

export default function QualityControlPage() {
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  const [completedBatches, setCompletedBatches] = useState<BatchRow[]>([]);
  const [qcRows, setQcRows] = useState<QcInspection[]>([]);
  const [approvedBatchIds, setApprovedBatchIds] = useState<number[]>([]);
  const [statusDrafts, setStatusDrafts] = useState<Record<number, 'approved' | 'rejected' | 'hold'>>({});
  const [updatingStatusId, setUpdatingStatusId] = useState<number>(0);
  const [deletingInspectionId, setDeletingInspectionId] = useState<number>(0);
  const [summary, setSummary] = useState<QcSummary>({
    total_inspections: 0,
    approved_batches: 0,
    rejected_batches: 0,
    hold_batches: 0,
    approved_quantity: 0,
    rejected_quantity: 0,
  });

  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [statusFilter, setStatusFilter] = useState<'approved' | 'rejected' | 'hold' | ''>('');
  const [search, setSearch] = useState('');
  const [qcCurrentPage, setQcCurrentPage] = useState(1);
  const qcPageSize = 10;

  const [selectedBatchId, setSelectedBatchId] = useState<number>(0);
  const [inspectionDate, setInspectionDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [inspectorName, setInspectorName] = useState('');
  const [qualityStatus, setQualityStatus] = useState<'approved' | 'rejected' | 'hold'>('hold');
  const [approvedQty, setApprovedQty] = useState('0');
  const [rejectedQty, setRejectedQty] = useState('0');
  const [temperatureCheck, setTemperatureCheck] = useState(false);
  const [hygieneCheck, setHygieneCheck] = useState(false);
  const [packagingCheck, setPackagingCheck] = useState(false);
  const [labelCheck, setLabelCheck] = useState(false);
  const [defectsNotes, setDefectsNotes] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [reportNotes, setReportNotes] = useState('');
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
  const hiddenWidgetCount = productionQcWidgetItems.filter((item) => widgetVisibility[item.id] === false).length;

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

  const formatInspectionDate = (value?: string | null) => {
    if (!value) return '-';

    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return String(value);

    const hasTime = String(value).includes('T') || /\d{2}:\d{2}/.test(String(value));
    if (hasTime) {
      return parsed.toLocaleString(undefined, {
        year: 'numeric',
        month: 'short',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
    }

    return parsed.toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
    });
  };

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

      const [batchesRes, qcRes, approvedQcRes] = await Promise.all([
        axios.get(`${API_URL}/api/production/execution/batch-history`, {
          headers: authHeaders(authToken),
          params: { status: 'completed', per_page: 200 },
        }),
        axios.get(`${API_URL}/api/production/qc-inspections`, {
          headers: authHeaders(authToken),
          params: {
            from_date: fromDate || undefined,
            to_date: toDate || undefined,
            quality_status: statusFilter || undefined,
            search: search || undefined,
            per_page: 200,
          },
        }),
        axios.get(`${API_URL}/api/production/qc-inspections`, {
          headers: authHeaders(authToken),
          params: {
            quality_status: 'approved',
            per_page: 1000,
          },
        }),
      ]);

      setCompletedBatches(batchesRes.data?.data?.data || []);
      setQcRows(qcRes.data?.data?.data || []);
      const approvedRows: QcInspection[] = approvedQcRes.data?.data?.data || [];
      setApprovedBatchIds(
        Array.from(
          new Set(
            approvedRows
              .map((row) => Number(row?.production_order_id || 0))
              .filter((id) => id > 0)
          )
        )
      );
      setSummary(qcRes.data?.data?.summary || {
        total_inspections: 0,
        approved_batches: 0,
        rejected_batches: 0,
        hold_batches: 0,
        approved_quantity: 0,
        rejected_quantity: 0,
      });
    } catch (error: any) {
      console.error('Failed to load QC data:', error);
      if (error?.response?.status === 401) {
        localStorage.removeItem('token');
        router.push('/');
        return;
      }
      setMessage(error?.response?.data?.message || 'Failed to load QC data.');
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
    const hiddenKeys = productionQcWidgetItems.map((item) => item.id).filter((key) => widgetVisibility[key] === false);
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
    const fallbackWidgetKey = productionQcWidgetItems[0]?.id || 'production-qc-nav-bar';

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

  useEffect(() => {
    setStatusDrafts((prev) => {
      const next = { ...prev };
      qcRows.forEach((row) => {
        if (!next[row.id]) {
          next[row.id] = row.quality_status;
        }
      });
      return next;
    });
  }, [qcRows]);

  const qcTotalPages = Math.max(1, Math.ceil(qcRows.length / qcPageSize));
  const qcStartIndex = (qcCurrentPage - 1) * qcPageSize;
  const pagedQcRows = qcRows.slice(qcStartIndex, qcStartIndex + qcPageSize);

  useEffect(() => {
    setQcCurrentPage((prev) => Math.min(prev, qcTotalPages));
  }, [qcTotalPages]);

  const applyFilters = async () => {
    if (!token) return;
    setQcCurrentPage(1);
    await loadData(token);
  };

  const completedBatchesSorted = useMemo(() => {
    const approvedSet = new Set(approvedBatchIds);
    return [...completedBatches]
      .filter((batch) => !approvedSet.has(Number(batch.id || 0)))
      .sort((a, b) => Number(b.id || 0) - Number(a.id || 0));
  }, [completedBatches, approvedBatchIds]);

  useEffect(() => {
    if (!selectedBatchId) return;
    const stillAvailable = completedBatchesSorted.some((batch) => Number(batch.id) === Number(selectedBatchId));
    if (!stillAvailable) setSelectedBatchId(0);
  }, [selectedBatchId, completedBatchesSorted]);

  const saveInspection = async () => {
    if (!token) return;
    if (!selectedBatchId) {
      alert('Please select completed batch for inspection.');
      return;
    }

    try {
      setSaving(true);
      await axios.post(
        `${API_URL}/api/production/qc-inspections`,
        {
          production_order_id: selectedBatchId,
          inspection_date: inspectionDate,
          inspector_name: inspectorName || 'QC Inspector',
          quality_status: qualityStatus,
          approved_quantity: Number(approvedQty || 0),
          rejected_quantity: Number(rejectedQty || 0),
          food_safety_checklist: {
            temperature_check: temperatureCheck,
            hygiene_check: hygieneCheck,
            packaging_check: packagingCheck,
            label_check: labelCheck,
          },
          defects_notes: defectsNotes || null,
          rejection_reason: rejectionReason || null,
          report_notes: reportNotes || null,
        },
        { headers: authHeaders(token) }
      );

      setSelectedBatchId(0);
      setInspectorName('');
      setQualityStatus('hold');
      setApprovedQty('0');
      setRejectedQty('0');
      setTemperatureCheck(false);
      setHygieneCheck(false);
      setPackagingCheck(false);
      setLabelCheck(false);
      setDefectsNotes('');
      setRejectionReason('');
      setReportNotes('');
      setMessage('QC inspection saved successfully.');
      await loadData(token);
    } catch (error: any) {
      const apiMessage = error?.response?.data?.message || 'Failed to save QC inspection.';
      const firstError = Object.values(error?.response?.data?.errors || {})?.[0] as string[] | undefined;
      alert(firstError?.[0] || apiMessage);
    } finally {
      setSaving(false);
    }
  };

  const updateInspectionStatus = async (row: QcInspection) => {
    if (!token) return;

    const nextStatus = statusDrafts[row.id] || row.quality_status;
    if (nextStatus === row.quality_status) {
      setMessage('No status change to update.');
      return;
    }

    try {
      setUpdatingStatusId(row.id);
      setMessage('');
      await axios.put(
        `${API_URL}/api/production/qc-inspections/${row.id}`,
        { quality_status: nextStatus },
        { headers: authHeaders(token) }
      );

      setMessage(`QC status updated to ${nextStatus}.`);
      await loadData(token);
    } catch (error: any) {
      const apiMessage = error?.response?.data?.message || 'Failed to update QC status.';
      const firstError = Object.values(error?.response?.data?.errors || {})?.[0] as string[] | undefined;
      alert(firstError?.[0] || apiMessage);
    } finally {
      setUpdatingStatusId(0);
    }
  };

  const removeInspection = async (row: QcInspection) => {
    if (!token) return;

    const canDelete = window.confirm(`Remove QC inspection #${row.id}?`);
    if (!canDelete) return;

    try {
      setDeletingInspectionId(row.id);
      await axios.delete(`${API_URL}/api/production/qc-inspections/${row.id}`, {
        headers: authHeaders(token),
      });

      setMessage('QC inspection removed successfully.');
      await loadData(token);
    } catch (error: any) {
      const apiMessage = error?.response?.data?.message || 'Failed to remove QC inspection.';
      alert(apiMessage);
    } finally {
      setDeletingInspectionId(0);
    }
  };

  const exportQcCsv = () => {
    if (qcRows.length === 0) {
      alert('No QC rows available for export.');
      return;
    }

    const headers = [
      'Inspection ID',
      'Batch No',
      'Date',
      'Inspector',
      'Order Number',
      'Product Code',
      'Product Name',
      'Status',
      'Approved Qty',
      'Rejected Qty',
      'Temp Check',
      'Hygiene Check',
      'Packaging Check',
      'Label Check',
      'Defects',
      'Rejection Reason',
      'Notes',
    ];

    const rows = qcRows.map((row) => {
      const productionOrder = row.productionOrder || row.production_order;

      return [
        row.id,
        productionOrder?.batch_no || '',
        row.inspection_date,
        row.inspector_name,
        productionOrder?.plan?.order_number || '',
        productionOrder?.product?.code || '',
        productionOrder?.product?.name || '',
        row.quality_status,
        Number(row.approved_quantity || 0).toFixed(3),
        Number(row.rejected_quantity || 0).toFixed(3),
        row.food_safety_checklist?.temperature_check ? 'Yes' : 'No',
        row.food_safety_checklist?.hygiene_check ? 'Yes' : 'No',
        row.food_safety_checklist?.packaging_check ? 'Yes' : 'No',
        row.food_safety_checklist?.label_check ? 'Yes' : 'No',
        row.defects_notes || '',
        row.rejection_reason || '',
        row.report_notes || '',
      ];
    });

    const csv = [headers, ...rows]
      .map((line) => line.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `qc_report_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };


  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-stone-50">
        <PageSkeleton />
      </div>
    );
  }

  const qty = (v: number | string | null | undefined) => Number(v || 0).toLocaleString(undefined, { maximumFractionDigits: 3 });
  const checklist: { key: string; label: string; checked: boolean; set: (v: boolean) => void }[] = [
    { key: 'temperature', label: 'Temperature', checked: temperatureCheck, set: setTemperatureCheck },
    { key: 'hygiene', label: 'Hygiene', checked: hygieneCheck, set: setHygieneCheck },
    { key: 'packaging', label: 'Packaging', checked: packagingCheck, set: setPackagingCheck },
    { key: 'label', label: 'Label', checked: labelCheck, set: setLabelCheck },
  ];
  const selectedBatch = completedBatchesSorted.find((b) => Number(b.id) === Number(selectedBatchId));

  return (
    <div className={ui.page}>
      <main className={ui.main}>
        {isWidgetVisible('production-qc-nav-bar') && (
          <div className="relative">
            <PageHeader
              title="Quality control"
              description="Inspect finished batches, approve or reject them, and keep the food safety record."
              actions={
                <button type="button" onClick={exportQcCsv} className={ui.secondary}>
                  Download CSV
                </button>
              }
            />
            {!widgetControlsLocked && (
              <HideButton onClick={() => stageWidgetVisibilityChange('production-qc-nav-bar', false)} className="absolute right-0 top-0" />
            )}
          </div>
        )}

        {message && <Notice tone="info" onClose={() => setMessage('')}>{message}</Notice>}

        {isWidgetVisible('production-qc-summary-cards') && (
          <div className="relative">
            <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-stone-200 bg-stone-200 md:grid-cols-3 xl:grid-cols-6">
              <Stat label="Inspections" value={summary.total_inspections} />
              <Stat label="Approved batches" value={<span className="text-emerald-700">{summary.approved_batches}</span>} />
              <Stat label="Rejected batches" value={<span className="text-rose-700">{summary.rejected_batches}</span>} />
              <Stat label="On hold" value={<span className="text-amber-700">{summary.hold_batches}</span>} />
              <Stat label="Approved quantity" value={qty(summary.approved_quantity)} />
              <Stat label="Rejected quantity" value={qty(summary.rejected_quantity)} />
            </dl>
            {!widgetControlsLocked && (
              <HideButton onClick={() => stageWidgetVisibilityChange('production-qc-summary-cards', false)} className="absolute -right-2 -top-2" />
            )}
          </div>
        )}

        {isWidgetVisible('production-qc-content-panels') && (
          <>
            <section className={ui.panel}>
              <div className={ui.panelHead}>
                <div>
                  <h2 className={ui.panelTitle}>New inspection</h2>
                  <p className={ui.panelHint}>Only completed batches that have not been approved yet are listed.</p>
                </div>
              </div>
              <div className={`${ui.panelBody} grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]`}>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label htmlFor="qc-batch" className={ui.label}>
                      Batch <span className="text-rose-600">*</span>
                    </label>
                    <select id="qc-batch" value={selectedBatchId} onChange={(e) => setSelectedBatchId(Number(e.target.value))} className={ui.input}>
                      <option value={0}>
                        {completedBatchesSorted.length === 0 ? 'No completed batches waiting for QC' : 'Select a completed batch'}
                      </option>
                      {completedBatchesSorted.map((batch) => (
                        <option key={batch.id} value={batch.id}>
                          {batch.batch_no || `#${batch.id}`} · {batch.product?.code || '—'} {batch.product?.name || ''}
                          {batch.plan?.order_number ? ` · ${batch.plan.order_number}` : ''}
                        </option>
                      ))}
                    </select>
                    {selectedBatch && (
                      <p className="mt-1 text-xs text-stone-500">
                        Produced {qty(selectedBatch.produced_quantity)} {selectedBatch.product?.unit || ''}, wasted {qty(selectedBatch.wastage_quantity)}.
                      </p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="qc-date" className={ui.label}>
                      Inspection date
                    </label>
                    <input id="qc-date" type="date" value={inspectionDate} onChange={(e) => setInspectionDate(e.target.value)} className={ui.input} />
                  </div>
                  <div>
                    <label htmlFor="qc-inspector" className={ui.label}>
                      Inspector
                    </label>
                    <input id="qc-inspector" value={inspectorName} onChange={(e) => setInspectorName(e.target.value)} className={ui.input} placeholder="Name of the person checking" />
                  </div>
                  <div>
                    <label htmlFor="qc-approved" className={ui.label}>
                      Approved quantity
                    </label>
                    <input
                      id="qc-approved"
                      type="number"
                      min="0"
                      step="0.001"
                      value={approvedQty}
                      onChange={(e) => setApprovedQty(e.target.value)}
                      className={ui.input}
                    />
                  </div>
                  <div>
                    <label htmlFor="qc-rejected" className={ui.label}>
                      Rejected quantity
                    </label>
                    <input
                      id="qc-rejected"
                      type="number"
                      min="0"
                      step="0.001"
                      value={rejectedQty}
                      onChange={(e) => setRejectedQty(e.target.value)}
                      className={ui.input}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="qc-defects" className={ui.label}>
                      Defects found
                    </label>
                    <input id="qc-defects" value={defectsNotes} onChange={(e) => setDefectsNotes(e.target.value)} className={ui.input} placeholder="Optional" />
                  </div>
                  {qualityStatus === 'rejected' && (
                    <div className="sm:col-span-2">
                      <label htmlFor="qc-reason" className={ui.label}>
                        Why it was rejected
                      </label>
                      <input id="qc-reason" value={rejectionReason} onChange={(e) => setRejectionReason(e.target.value)} className={ui.input} />
                    </div>
                  )}
                  <div className="sm:col-span-2">
                    <label htmlFor="qc-notes" className={ui.label}>
                      Report notes
                    </label>
                    <input id="qc-notes" value={reportNotes} onChange={(e) => setReportNotes(e.target.value)} className={ui.input} placeholder="Optional" />
                  </div>
                </div>

                <div className="space-y-5">
                  <fieldset>
                    <legend className={ui.label}>Result</legend>
                    <div className="grid grid-cols-3 overflow-hidden rounded-md border border-stone-300 text-sm">
                      {(['approved', 'hold', 'rejected'] as const).map((s) => (
                        <label
                          key={s}
                          className={`cursor-pointer border-l border-stone-300 px-2 py-2 text-center capitalize first:border-l-0 ${
                            qualityStatus === s
                              ? s === 'approved'
                                ? 'bg-emerald-600 text-white'
                                : s === 'rejected'
                                  ? 'bg-rose-600 text-white'
                                  : 'bg-amber-500 text-white'
                              : 'bg-white text-stone-700 hover:bg-stone-50'
                          }`}
                        >
                          <input type="radio" name="qc-status" value={s} checked={qualityStatus === s} onChange={() => setQualityStatus(s)} className="sr-only" />
                          {s === 'hold' ? 'On hold' : s}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <fieldset>
                    <legend className={ui.label}>Food safety checks</legend>
                    <div className="divide-y divide-stone-100 rounded-md border border-stone-200">
                      {checklist.map((c) => (
                        <label key={c.key} className="flex cursor-pointer items-center justify-between gap-3 px-3 py-2 text-sm text-stone-700 hover:bg-stone-50">
                          {c.label}
                          <input type="checkbox" checked={c.checked} onChange={(e) => c.set(e.target.checked)} className="h-4 w-4 accent-stone-900" />
                        </label>
                      ))}
                    </div>
                  </fieldset>
                </div>
              </div>
              <div className="flex justify-end border-t border-stone-200 bg-stone-50 px-5 py-3">
                <button type="button" disabled={saving} onClick={saveInspection} className={ui.primary}>
                  {saving ? 'Saving…' : 'Save inspection'}
                </button>
              </div>
            </section>

            <section className={ui.panel}>
              <div className={ui.panelHead}>
                <div>
                  <h2 className={ui.panelTitle}>Inspection records</h2>
                  <p className={ui.panelHint}>{qcRows.length} records</p>
                </div>
              </div>
              <div className="grid gap-3 border-b border-stone-200 bg-stone-50 px-5 py-3 sm:grid-cols-[repeat(4,minmax(0,1fr))_auto] sm:items-end">
                <div>
                  <label htmlFor="qc-from" className={ui.label}>
                    From
                  </label>
                  <input id="qc-from" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className={ui.input} />
                </div>
                <div>
                  <label htmlFor="qc-to" className={ui.label}>
                    To
                  </label>
                  <input id="qc-to" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className={ui.input} />
                </div>
                <div>
                  <label htmlFor="qc-filter-status" className={ui.label}>
                    Result
                  </label>
                  <select
                    id="qc-filter-status"
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as 'approved' | 'rejected' | 'hold' | '')}
                    className={ui.input}
                  >
                    <option value="">Any result</option>
                    <option value="approved">Approved</option>
                    <option value="rejected">Rejected</option>
                    <option value="hold">On hold</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="qc-search" className={ui.label}>
                    Search
                  </label>
                  <input id="qc-search" value={search} onChange={(e) => setSearch(e.target.value)} className={ui.input} placeholder="Inspector, product or order" />
                </div>
                <button type="button" onClick={applyFilters} className={ui.primary}>
                  Filter
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="min-w-full">
                  <thead className={ui.tableHead}>
                    <tr>
                      <th className={ui.th}>Date</th>
                      <th className={ui.th}>Batch</th>
                      <th className={ui.th}>Product</th>
                      <th className={ui.th}>Inspector</th>
                      <th className={ui.thRight}>Approved</th>
                      <th className={ui.thRight}>Rejected</th>
                      <th className={ui.th}>Food safety</th>
                      <th className={ui.th}>Result</th>
                      <th className={ui.thRight}>
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className={ui.tableBody}>
                    {qcRows.length === 0 ? (
                      <tr>
                        <td colSpan={9}>
                          <Empty>No inspections found.</Empty>
                        </td>
                      </tr>
                    ) : (
                      pagedQcRows.map((row) => {
                        const productionOrder = row.productionOrder || row.production_order;
                        const checks = row.food_safety_checklist || {};
                        const passed = [checks.temperature_check, checks.hygiene_check, checks.packaging_check, checks.label_check].filter(Boolean).length;
                        const draft = statusDrafts[row.id] || row.quality_status;
                        return (
                          <tr key={row.id} className={ui.row}>
                            <td className={`${ui.td} whitespace-nowrap`} title={row.inspection_date}>
                              {formatInspectionDate(row.inspection_date)}
                            </td>
                            <td className={ui.td}>
                              <p className="font-medium text-stone-900">{productionOrder?.batch_no || '—'}</p>
                              {productionOrder?.plan?.order_number && <p className="text-xs text-stone-500">{productionOrder.plan.order_number}</p>}
                            </td>
                            <td className={ui.td}>
                              {productionOrder?.product?.code || '—'} · {productionOrder?.product?.name || '—'}
                            </td>
                            <td className={ui.td}>{row.inspector_name}</td>
                            <td className={ui.tdRight}>{qty(row.approved_quantity)}</td>
                            <td className={`${ui.tdRight} ${Number(row.rejected_quantity) > 0 ? 'text-rose-700' : ''}`}>{qty(row.rejected_quantity)}</td>
                            <td
                              className={ui.td}
                              title={`Temperature ${checks.temperature_check ? 'yes' : 'no'}, hygiene ${checks.hygiene_check ? 'yes' : 'no'}, packaging ${checks.packaging_check ? 'yes' : 'no'}, label ${checks.label_check ? 'yes' : 'no'}`}
                            >
                              <span className={passed === 4 ? 'text-emerald-700' : 'text-amber-700'}>{passed} of 4</span>
                            </td>
                            <td className={ui.td}>
                              <div className="flex items-center gap-1.5">
                                <select
                                  aria-label="Result"
                                  value={draft}
                                  onChange={(e) => setStatusDrafts((prev) => ({ ...prev, [row.id]: e.target.value as 'approved' | 'rejected' | 'hold' }))}
                                  className="rounded-md border border-stone-300 bg-white px-2 py-1 text-xs text-stone-800"
                                >
                                  <option value="hold">On hold</option>
                                  <option value="approved">Approved</option>
                                  <option value="rejected">Rejected</option>
                                </select>
                                {draft !== row.quality_status ? (
                                  <button type="button" disabled={updatingStatusId === row.id} onClick={() => updateInspectionStatus(row)} className={ui.smallDark}>
                                    {updatingStatusId === row.id ? 'Saving…' : 'Save'}
                                  </button>
                                ) : (
                                  <Badge tone={statusTone(row.quality_status)}>{row.quality_status === 'hold' ? 'on hold' : row.quality_status}</Badge>
                                )}
                              </div>
                            </td>
                            <td className={`${ui.td} text-right`}>
                              <button type="button" disabled={deletingInspectionId === row.id} onClick={() => removeInspection(row)} className={ui.danger}>
                                {deletingInspectionId === row.id ? 'Removing…' : 'Remove'}
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
              {qcRows.length > 0 && (
                <div className="flex items-center justify-between border-t border-stone-200 px-5 py-3 text-xs text-stone-500">
                  <p>
                    {qcStartIndex + 1}–{Math.min(qcStartIndex + qcPageSize, qcRows.length)} of {qcRows.length}
                  </p>
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => setQcCurrentPage((prev) => Math.max(1, prev - 1))} disabled={qcCurrentPage <= 1} className={ui.small}>
                      Previous
                    </button>
                    <span>
                      Page {qcCurrentPage} of {qcTotalPages}
                    </span>
                    <button
                      type="button"
                      onClick={() => setQcCurrentPage((prev) => Math.min(qcTotalPages, prev + 1))}
                      disabled={qcCurrentPage >= qcTotalPages}
                      className={ui.small}
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </section>

            {!widgetControlsLocked && (
              <div className="flex justify-end">
                <button type="button" onClick={() => stageWidgetVisibilityChange('production-qc-content-panels', false)} className="text-xs text-stone-400 hover:text-stone-700">
                  Hide QC panels
                </button>
              </div>
            )}
          </>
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
          hiddenItems={productionQcWidgetItems.filter((item) => widgetVisibility[item.id] === false)}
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
