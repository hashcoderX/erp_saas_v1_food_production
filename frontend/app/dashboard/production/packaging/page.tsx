'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import axios from '@/lib/http';
import { Badge, Empty, HideButton, Notice, PageHeader, Stat, SuperAdminModal, ui } from '../_components/ui';

type ApprovedQcRow = {
  id: number;
  inspection_date: string;
  approved_quantity: number;
  packed_quantity_total?: number;
  balance_quantity?: number;
  productionOrder?: {
    id: number;
    batch_no?: string | null;
    produced_quantity: number;
    plan?: { order_number?: string | null; plan_date?: string | null; shift?: string | null } | null;
    product?: { code: string; name: string; unit: string } | null;
  };
  production_order?: {
    id: number;
    batch_no?: string | null;
    produced_quantity: number;
    plan?: { order_number?: string | null; plan_date?: string | null; shift?: string | null } | null;
    product?: { code: string; name: string; unit: string } | null;
  };
};

type PackagingRow = {
  id: number;
  qc_inspection_id: number;
  production_order_id: number;
  final_product_name?: string | null;
  materials?: Array<{
    id?: number;
    raw_material_id: number;
    inventory_item_id?: number;
    material_name?: string;
    material_code?: string;
    material_unit?: string;
    quantity_per_pack: number;
    consumed_quantity?: number;
  }>;
  packaging_material_name: string;
  packaging_material_quantity: number;
  packaging_material_unit: string;
  packed_quantity: number;
  batch_no?: string | null;
  unit_price?: number | null;
  selling_price?: number | null;
  expiry_date?: string | null;
  status: 'planned' | 'packed' | 'dispatched';
  label_code: string;
  barcode_value?: string | null;
  qr_value?: string | null;
  packed_at?: string | null;
  notes?: string | null;
  productionOrder?: {
    batch_no?: string | null;
    plan?: { order_number?: string | null; plan_date?: string | null } | null;
    product?: { code: string; name: string; unit: string } | null;
  };
  production_order?: {
    batch_no?: string | null;
    plan?: { order_number?: string | null; plan_date?: string | null } | null;
    product?: { code: string; name: string; unit: string } | null;
  };
};

type RawMaterialOption = {
  id: number;
  grnItem?: {
    purchaseOrderItem?: {
      unit_price?: number | null;
    };
  };
  grn_item?: {
    purchase_order_item?: {
      unit_price?: number | null;
    };
  };
  inventoryItem?: {
    id: number;
    code: string;
    name: string;
    unit: string;
    current_stock: number;
    unit_price?: number | null;
    purchase_price?: number | null;
    additional_info?: {
      is_packaging_material?: boolean;
      isPackagingMaterial?: boolean;
    };
  };
  inventory_item?: {
    id: number;
    code: string;
    name: string;
    unit: string;
    current_stock: number;
    unit_price?: number | null;
    purchase_price?: number | null;
    additional_info?: {
      is_packaging_material?: boolean;
      isPackagingMaterial?: boolean;
    };
  };
};

type PackagingMaterialLine = {
  raw_material_id: number;
  quantity_per_pack: string;
};

type PackagingCostEstimate = {
  unitCostPerPack: number;
  totalCost: number;
  pricedLineCount: number;
  missingPriceCount: number;
  overAllocatedQty: number;
};

type PackagingSummary = {
  total_batches: number;
  planned_batches: number;
  packed_batches: number;
  dispatched_batches: number;
  total_packed_quantity: number;
};

type AppModalState = {
  variant: 'alert' | 'confirm';
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm?: () => void | Promise<void>;
};

type SuperAdminModalMode = 'apply' | 'restore' | 'unlock';
type WidgetVisibilityChange = { widget_key: string; is_visible: boolean };

const productionPackagingWidgetItems = [
  { id: 'production-packaging-nav-bar', name: 'Production Packaging Navigation Bar' },
  { id: 'production-packaging-summary-cards', name: 'Production Packaging Summary Cards' },
  { id: 'production-packaging-content-panels', name: 'Production Packaging Content Panels' },
  { id: 'production-packaging-transfer-modal', name: 'Production Packaging Transfer Modal' },
];

export default function PackagingManagementPage() {
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingBatchId, setDeletingBatchId] = useState(0);
  const [message, setMessage] = useState('');
  const [modal, setModal] = useState<AppModalState | null>(null);
  const [packTab, setPackTab] = useState<'create' | 'update'>('create');

  const [approvedQc, setApprovedQc] = useState<ApprovedQcRow[]>([]);
  const [rawMaterialOptions, setRawMaterialOptions] = useState<RawMaterialOption[]>([]);
  const [rows, setRows] = useState<PackagingRow[]>([]);
  const [summary, setSummary] = useState<PackagingSummary>({
    total_batches: 0,
    planned_batches: 0,
    packed_batches: 0,
    dispatched_batches: 0,
    total_packed_quantity: 0,
  });

  const [selectedQcId, setSelectedQcId] = useState<number>(0);
  const [finalProductName, setFinalProductName] = useState('');
  const [materialQty, setMaterialQty] = useState('100');
  const [materialUnit, setMaterialUnit] = useState('pcs');
  const [packedQty, setPackedQty] = useState('0');
  const [costingPrice, setCostingPrice] = useState('0');
  const [sellingPrice, setSellingPrice] = useState('0');
  const [expiryDate, setExpiryDate] = useState('');
  const [packStatus, setPackStatus] = useState<'planned' | 'packed' | 'dispatched'>('planned');
  const [packNotes, setPackNotes] = useState('');
  const [createMaterialLines, setCreateMaterialLines] = useState<PackagingMaterialLine[]>([
    { raw_material_id: 0, quantity_per_pack: '1' },
  ]);
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [transferTargetQcId, setTransferTargetQcId] = useState<number>(0);
  const [transferQuantity, setTransferQuantity] = useState('0');
  const [transferSaving, setTransferSaving] = useState(false);

  const [updateRowId, setUpdateRowId] = useState<number>(0);
  const [updateFinalProductName, setUpdateFinalProductName] = useState('');
  const [updateStatus, setUpdateStatus] = useState<'planned' | 'packed' | 'dispatched'>('planned');
  const [updatePackedQty, setUpdatePackedQty] = useState('0');
  const [updateCostingPrice, setUpdateCostingPrice] = useState('0');
  const [updateSellingPrice, setUpdateSellingPrice] = useState('0');
  const [updateExpiryDate, setUpdateExpiryDate] = useState('');
  const [updateMaterialLines, setUpdateMaterialLines] = useState<PackagingMaterialLine[]>([
    { raw_material_id: 0, quantity_per_pack: '1' },
  ]);

  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [statusFilter, setStatusFilter] = useState<'planned' | 'packed' | 'dispatched' | ''>('');
  const [search, setSearch] = useState('');
  const [packagingCurrentPage, setPackagingCurrentPage] = useState(1);
  const packagingPageSize = 10;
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
  const hiddenWidgetCount = productionPackagingWidgetItems.filter((item) => widgetVisibility[item.id] === false).length;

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

  const resolveOrder = (row: { productionOrder?: any; production_order?: any }) => row.productionOrder || row.production_order;
  const extractList = (payload: any) => {
    if (Array.isArray(payload?.data?.data)) return payload.data.data;
    if (Array.isArray(payload?.data)) return payload.data;
    if (Array.isArray(payload)) return payload;
    return [];
  };
  const showAlertModal = (text: string, title = 'Alert') => {
    setModal({ variant: 'alert', title, message: text, confirmLabel: 'OK' });
  };
  const showConfirmModal = (text: string, onConfirm: () => void | Promise<void>, title = 'Confirm Action') => {
    setModal({
      variant: 'confirm',
      title,
      message: text,
      confirmLabel: 'Yes',
      cancelLabel: 'Cancel',
      onConfirm,
    });
  };
  const closeModal = () => setModal(null);
  const handleModalConfirm = async () => {
    const action = modal?.onConfirm;
    setModal(null);
    if (action) {
      await action();
    }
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

      const [approvedRes, batchRes, rawRes] = await Promise.all([
        axios.get(`${API_URL}/api/production/packaging/approved-qc-batches`, {
          headers: authHeaders(authToken),
          params: { per_page: 200 },
        }),
        axios.get(`${API_URL}/api/production/packaging/batches`, {
          headers: authHeaders(authToken),
          params: {
            from_date: fromDate || undefined,
            to_date: toDate || undefined,
            status: statusFilter || undefined,
            search: search || undefined,
            per_page: 300,
          },
        }),
        axios.get(`${API_URL}/api/production/raw-materials`, {
          headers: authHeaders(authToken),
        }),
      ]);

      setApprovedQc(extractList(approvedRes.data));
      setRows(extractList(batchRes.data));
      setRawMaterialOptions(extractList(rawRes.data));
      setSummary(batchRes.data?.data?.summary || {
        total_batches: 0,
        planned_batches: 0,
        packed_batches: 0,
        dispatched_batches: 0,
        total_packed_quantity: 0,
      });
    } catch (error: any) {
      console.error('Failed to load packaging data:', error);
      if (error?.response?.status === 401) {
        localStorage.removeItem('token');
        router.push('/');
        return;
      }
      setMessage(error?.response?.data?.message || 'Failed to load packaging data.');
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
    const hiddenKeys = productionPackagingWidgetItems.map((item) => item.id).filter((key) => widgetVisibility[key] === false);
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
    const fallbackWidgetKey = productionPackagingWidgetItems[0]?.id || 'production-packaging-nav-bar';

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

  const resolveRawInventory = (raw: RawMaterialOption) => raw.inventoryItem || raw.inventory_item;

  const toSafeNumber = (value: unknown): number => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  };

  const resolveRawUnitPrice = (raw: RawMaterialOption): number => {
    const inventory = resolveRawInventory(raw);
    const candidates = [
      raw?.grnItem?.purchaseOrderItem?.unit_price,
      raw?.grn_item?.purchase_order_item?.unit_price,
      inventory?.purchase_price,
      inventory?.unit_price,
    ];

    for (const candidate of candidates) {
      const price = toSafeNumber(candidate);
      if (price > 0) return price;
    }

    return 0;
  };

  const estimatePackagingCost = (
    lines: PackagingMaterialLine[],
    packedQtyValue: string,
    allocatedQtyValue?: number
  ): PackagingCostEstimate => {
    let unitCostPerPack = 0;
    let pricedLineCount = 0;
    let missingPriceCount = 0;

    for (const line of lines) {
      const rawMaterialId = Number(line.raw_material_id || 0);
      const qtyPerPack = toSafeNumber(line.quantity_per_pack);
      if (rawMaterialId <= 0 || qtyPerPack <= 0) continue;

      const raw = uniqueRawMaterialOptions.find((option) => Number(option.id) === rawMaterialId);
      if (!raw) continue;

      const unitPrice = resolveRawUnitPrice(raw);
      if (unitPrice <= 0) {
        missingPriceCount += 1;
        continue;
      }

      unitCostPerPack += qtyPerPack * unitPrice;
      pricedLineCount += 1;
    }

    const packedQtyNumber = Math.max(0, toSafeNumber(packedQtyValue));
    const allocatedQty = Math.max(0, toSafeNumber(allocatedQtyValue));
    const effectiveQty = allocatedQty > 0 ? Math.min(packedQtyNumber, allocatedQty) : packedQtyNumber;
    const overAllocatedQty = allocatedQty > 0 ? Math.max(0, packedQtyNumber - allocatedQty) : 0;

    return {
      unitCostPerPack,
      totalCost: unitCostPerPack * effectiveQty,
      pricedLineCount,
      missingPriceCount,
      overAllocatedQty,
    };
  };

  const isPackagingMaterialOption = (raw: RawMaterialOption) => {
    const info = resolveRawInventory(raw)?.additional_info;
    return Boolean(info?.is_packaging_material || info?.isPackagingMaterial);
  };

  const uniqueRawMaterialOptions = useMemo(() => {
    const seen = new Set<string>();
    const unique: RawMaterialOption[] = [];

    for (const raw of rawMaterialOptions) {
      if (!isPackagingMaterialOption(raw)) continue;

      const inv = resolveRawInventory(raw);
      const codeKey = String(inv?.code || '').trim().toLowerCase();
      const nameKey = String(inv?.name || '').trim().toLowerCase();
      const unitKey = String(inv?.unit || '').trim().toLowerCase();
      const inventoryIdKey = Number(inv?.id || 0) > 0 ? `inv:${inv?.id}` : '';
      // Dedupe by actual inventory identity so mirrored raw-material rows don't repeat in UI.
      const key = inventoryIdKey || (codeKey ? `code:${codeKey}` : `name:${nameKey}|unit:${unitKey}`);

      if (!key || seen.has(key)) continue;
      seen.add(key);
      unique.push(raw);
    }

    return unique;
  }, [rawMaterialOptions]);

  const selectedQc = approvedQc.find((qc) => qc.id === selectedQcId) || null;
  const selectedQcBalance = Number(selectedQc?.balance_quantity ?? selectedQc?.approved_quantity ?? 0);

  const createCostEstimate = useMemo(
    () => estimatePackagingCost(createMaterialLines, packedQty, selectedQcBalance),
    [createMaterialLines, packedQty, selectedQcBalance, uniqueRawMaterialOptions]
  );

  const updateCostEstimate = useMemo(
    () => estimatePackagingCost(updateMaterialLines, updatePackedQty),
    [updateMaterialLines, updatePackedQty, uniqueRawMaterialOptions]
  );

  const normalizeMaterialLines = (lines: PackagingMaterialLine[]) => {
    return lines
      .map((line) => ({
        raw_material_id: Number(line.raw_material_id || 0),
        quantity_per_pack: Number(line.quantity_per_pack || 0),
      }))
      .filter((line) => line.raw_material_id > 0 && line.quantity_per_pack > 0);
  };

  const addCreateMaterialLine = () => {
    setCreateMaterialLines((prev) => [...prev, { raw_material_id: 0, quantity_per_pack: '1' }]);
  };

  const removeCreateMaterialLine = (idx: number) => {
    setCreateMaterialLines((prev) => prev.filter((_, i) => i !== idx));
  };

  const updateCreateMaterialLine = (idx: number, patch: Partial<PackagingMaterialLine>) => {
    setCreateMaterialLines((prev) => prev.map((line, i) => (i === idx ? { ...line, ...patch } : line)));
  };

  const addUpdateMaterialLine = () => {
    setUpdateMaterialLines((prev) => [...prev, { raw_material_id: 0, quantity_per_pack: '1' }]);
  };

  const removeUpdateMaterialLine = (idx: number) => {
    setUpdateMaterialLines((prev) => prev.filter((_, i) => i !== idx));
  };

  const updateUpdateMaterialLine = (idx: number, patch: Partial<PackagingMaterialLine>) => {
    setUpdateMaterialLines((prev) => prev.map((line, i) => (i === idx ? { ...line, ...patch } : line)));
  };

  useEffect(() => {
    if (!selectedQcId) return;
    if (finalProductName.trim()) return;

    const selectedQc = approvedQc.find((qc) => qc.id === selectedQcId);
    const order = selectedQc ? resolveOrder(selectedQc) : null;
    const baseName = String(order?.product?.name || '').trim();
    if (baseName) {
      setFinalProductName(baseName);
    }
  }, [selectedQcId, approvedQc, finalProductName]);

  const transferTargetOptions = approvedQc.filter((qc) => qc.id !== selectedQcId);

  const openTransferModal = () => {
    if (!selectedQcId) {
      showAlertModal('Select approved QC batch first.');
      return;
    }

    if (selectedQcBalance <= 0) {
      showAlertModal('Selected QC batch has no transferable balance.');
      return;
    }

    if (transferTargetOptions.length === 0) {
      showAlertModal('No target QC batch available for transfer.');
      return;
    }

    setTransferTargetQcId(transferTargetOptions[0].id);
    setTransferQuantity(selectedQcBalance.toFixed(3));
    setShowTransferModal(true);
  };

  const closeTransferModal = () => {
    setShowTransferModal(false);
    setTransferTargetQcId(0);
    setTransferQuantity('0');
    setTransferSaving(false);
  };

  const submitTransferBalance = async () => {
    if (!token) return;
    if (!selectedQcId) {
      showAlertModal('Select approved QC batch first.');
      return;
    }
    if (!transferTargetQcId) {
      showAlertModal('Select target QC batch.');
      return;
    }

    const qty = Number(transferQuantity || 0);
    if (qty <= 0) {
      showAlertModal('Transfer quantity must be greater than zero.');
      return;
    }

    try {
      setTransferSaving(true);
      await axios.post(
        `${API_URL}/api/production/packaging/transfer-qc-balance`,
        {
          source_qc_inspection_id: selectedQcId,
          target_qc_inspection_id: transferTargetQcId,
          transfer_quantity: qty,
        },
        { headers: authHeaders(token) }
      );

      closeTransferModal();
      setMessage('QC balance transferred successfully.');
      await loadData(token);
    } catch (error: any) {
      const apiMessage = error?.response?.data?.message || 'Failed to transfer QC balance.';
      const firstError = Object.values(error?.response?.data?.errors || {})?.[0] as string[] | undefined;
      showAlertModal(firstError?.[0] || apiMessage);
    } finally {
      setTransferSaving(false);
    }
  };

  const applyFilters = async () => {
    if (!token) return;
    setPackagingCurrentPage(1);
    await loadData(token);
  };

  const sortedPackagingRows = useMemo(
    () => [...rows].sort((a, b) => Number(b.id || 0) - Number(a.id || 0)),
    [rows]
  );

  const packagingTotalPages = Math.max(1, Math.ceil(sortedPackagingRows.length / packagingPageSize));
  const packagingStartIndex = (packagingCurrentPage - 1) * packagingPageSize;
  const pagedPackagingRows = sortedPackagingRows.slice(packagingStartIndex, packagingStartIndex + packagingPageSize);

  useEffect(() => {
    setPackagingCurrentPage((prev) => Math.min(prev, packagingTotalPages));
  }, [packagingTotalPages]);

  const createBatch = async () => {
    if (!token) return;
    if (!selectedQcId) {
      showAlertModal('Select approved QC batch first.');
      return;
    }
    if (!finalProductName.trim()) {
      showAlertModal('Enter final finished product name (e.g. Sesame Ball 100).');
      return;
    }

    const materialsPayload = normalizeMaterialLines(createMaterialLines);
    if (materialsPayload.length === 0) {
      showAlertModal('Add at least one packaging raw material from raw material store.');
      return;
    }

    try {
      setSaving(true);
      await axios.post(
        `${API_URL}/api/production/packaging/batches`,
        {
          qc_inspection_id: selectedQcId,
          final_product_name: finalProductName,
          materials: materialsPayload,
          packaging_material_quantity: Number(materialQty || 0),
          packaging_material_unit: materialUnit,
          packed_quantity: Number(packedQty || 0),
          unit_price: Number(costingPrice || 0),
          selling_price: Number(sellingPrice || 0),
          expiry_date: expiryDate || null,
          status: packStatus,
          notes: packNotes || null,
        },
        { headers: authHeaders(token) }
      );

      setSelectedQcId(0);
      setFinalProductName('');
      setMaterialQty('100');
      setMaterialUnit('pcs');
      setPackedQty('0');
      setCostingPrice('0');
      setSellingPrice('0');
      setExpiryDate('');
      setPackStatus('planned');
      setPackNotes('');
      setCreateMaterialLines([{ raw_material_id: 0, quantity_per_pack: '1' }]);
      setMessage('Packaging batch created successfully. Label, barcode and QR generated.');
      await loadData(token);
    } catch (error: any) {
      const apiMessage = error?.response?.data?.message || 'Failed to create packaging batch.';
      const firstError = Object.values(error?.response?.data?.errors || {})?.[0] as string[] | undefined;
      showAlertModal(firstError?.[0] || apiMessage);
    } finally {
      setSaving(false);
    }
  };

  const updateBatch = async () => {
    if (!token) return;
    if (!updateRowId) {
      showAlertModal('Select a packaging batch first.');
      return;
    }
    if (!updateFinalProductName.trim()) {
      showAlertModal('Enter final finished product name.');
      return;
    }

    const materialsPayload = normalizeMaterialLines(updateMaterialLines);
    if (materialsPayload.length === 0) {
      showAlertModal('Add at least one packaging raw material from raw material store.');
      return;
    }

    try {
      setSaving(true);
      await axios.put(
        `${API_URL}/api/production/packaging/batches/${updateRowId}`,
        {
          final_product_name: updateFinalProductName,
          materials: materialsPayload,
          status: updateStatus,
          packed_quantity: Number(updatePackedQty || 0),
          unit_price: Number(updateCostingPrice || 0),
          selling_price: Number(updateSellingPrice || 0),
          expiry_date: updateExpiryDate || null,
        },
        { headers: authHeaders(token) }
      );

      setMessage('Packaging batch updated successfully.');
      await loadData(token);
    } catch (error: any) {
      const apiMessage = error?.response?.data?.message || 'Failed to update packaging batch.';
      const firstError = Object.values(error?.response?.data?.errors || {})?.[0] as string[] | undefined;
      showAlertModal(firstError?.[0] || apiMessage);
    } finally {
      setSaving(false);
    }
  };

  const executeBatchRemoval = async (row: PackagingRow) => {
    if (!token) return;

    try {
      setDeletingBatchId(row.id);
      await axios.delete(`${API_URL}/api/production/packaging/batches/${row.id}`, {
        headers: authHeaders(token),
      });

      if (updateRowId === row.id) {
        setUpdateRowId(0);
        setUpdateFinalProductName('');
        setUpdateStatus('planned');
        setUpdatePackedQty('0');
        setUpdateCostingPrice('0');
        setUpdateSellingPrice('0');
        setUpdateExpiryDate('');
        setUpdateMaterialLines([{ raw_material_id: 0, quantity_per_pack: '1' }]);
      }

      setMessage('Packaging batch removed successfully. Quantities were rolled back.');
      await loadData(token);
    } catch (error: any) {
      const apiMessage = error?.response?.data?.message || 'Failed to remove packaging batch.';
      showAlertModal(apiMessage);
    } finally {
      setDeletingBatchId(0);
    }
  };

  const removeBatch = async (row: PackagingRow) => {
    if (!token) return;

    showConfirmModal(
      `Remove packaging batch #${row.id}? This will rollback packed stock/material deductions for this batch.`,
      async () => {
        await executeBatchRemoval(row);
      },
      'Remove Packaging Batch'
    );
  };

  const exportCsv = () => {
    if (rows.length === 0) {
      showAlertModal('No packaging rows to export.');
      return;
    }

    const headers = [
      'Batch ID',
      'Batch No',
      'Order Number',
      'Product Code',
      'Product Name',
      'Final Product Name',
      'Packaging Material',
      'Material Qty',
      'Packed Qty',
      'Costing Price',
      'Selling Price',
      'Expiry Date',
      'Status',
      'Label Code',
      'Barcode',
      'QR',
      'Packed At',
      'Notes',
    ];

    const data = rows.map((row) => {
      const order = resolveOrder(row);
      return [
        row.id,
        row.batch_no || order?.batch_no || '',
        order?.plan?.order_number || '',
        order?.product?.code || '',
        order?.product?.name || '',
        row.final_product_name || '',
        row.packaging_material_name,
        `${Number(row.packaging_material_quantity || 0).toFixed(3)} ${row.packaging_material_unit || ''}`,
        Number(row.packed_quantity || 0).toFixed(3),
        Number(row.unit_price || 0).toFixed(2),
        Number(row.selling_price || 0).toFixed(2),
        row.expiry_date || '',
        row.status,
        row.label_code || '',
        row.barcode_value || '',
        row.qr_value || '',
        row.packed_at || '',
        row.notes || '',
      ];
    });

    const csv = [headers, ...data]
      .map((line) => line.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `packaging_report_${new Date().toISOString().slice(0, 10)}.csv`;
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

  const qty = (v: number | string | null | undefined, digits = 3) => Number(v || 0).toLocaleString(undefined, { maximumFractionDigits: digits });
  const money = (v: number | string | null | undefined) =>
    Number(v || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const selectUpdateRow = (id: number) => {
    setUpdateRowId(id);
    const row = rows.find((x) => x.id === id);
    if (!row) return;
    setUpdateFinalProductName(row.final_product_name || '');
    setUpdateStatus(row.status);
    setUpdatePackedQty(String(row.packed_quantity ?? 0));
    setUpdateCostingPrice(String(row.unit_price ?? 0));
    setUpdateSellingPrice(String(row.selling_price ?? 0));
    setUpdateExpiryDate(row.expiry_date ? String(row.expiry_date).slice(0, 10) : '');
    if (Array.isArray(row.materials) && row.materials.length > 0) {
      setUpdateMaterialLines(
        row.materials.map((mat) => ({
          raw_material_id: Number(mat.raw_material_id || 0),
          quantity_per_pack: String(Number(mat.quantity_per_pack || 0)),
        }))
      );
    } else {
      setUpdateMaterialLines([{ raw_material_id: 0, quantity_per_pack: '1' }]);
    }
  };

  const renderMaterialLines = (
    lines: PackagingMaterialLine[],
    onAdd: () => void,
    onChange: (idx: number, patch: Partial<PackagingMaterialLine>) => void,
    onRemove: (idx: number) => void,
    prefix: string
  ) => (
    <div className="rounded-md border border-stone-200">
      <div className="flex items-center justify-between border-b border-stone-200 bg-stone-50 px-3 py-2">
        <p className="text-xs font-medium text-stone-600">Packing materials for one pack</p>
        <button type="button" onClick={onAdd} className={ui.small}>
          + Add material
        </button>
      </div>
      <ul className="divide-y divide-stone-100">
        {lines.map((line, idx) => (
          <li key={`${prefix}-${idx}`} className="grid grid-cols-[minmax(0,1fr)_110px_auto] items-center gap-2 px-3 py-2">
            <select
              aria-label={`Material ${idx + 1}`}
              value={line.raw_material_id}
              onChange={(e) => onChange(idx, { raw_material_id: Number(e.target.value) })}
              className={ui.input}
            >
              <option value={0}>Select material</option>
              {uniqueRawMaterialOptions.map((raw) => {
                const inv = resolveRawInventory(raw);
                return (
                  <option key={raw.id} value={raw.id}>
                    {inv?.code || '—'} · {inv?.name || `Material #${raw.id}`} ({qty(inv?.current_stock, 2)} {inv?.unit || ''} in stock)
                  </option>
                );
              })}
            </select>
            <input
              aria-label={`Quantity per pack ${idx + 1}`}
              type="number"
              min="0"
              step="0.0001"
              value={line.quantity_per_pack}
              onChange={(e) => onChange(idx, { quantity_per_pack: e.target.value })}
              className={ui.input}
              placeholder="Per pack"
            />
            <button
              type="button"
              disabled={lines.length === 1}
              onClick={() => onRemove(idx)}
              className="rounded p-1.5 text-stone-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
              aria-label={`Remove material ${idx + 1}`}
            >
              <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18 18 6M6 6l12 12" />
              </svg>
            </button>
          </li>
        ))}
      </ul>
      <p className="border-t border-stone-100 px-3 py-2 text-xs text-stone-500">For example: 1 polythene bag and 1 label per packet.</p>
    </div>
  );

  const statusSelect = (id: string, value: 'planned' | 'packed' | 'dispatched', onChange: (v: 'planned' | 'packed' | 'dispatched') => void) => (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value as 'planned' | 'packed' | 'dispatched')} className={ui.input}>
      <option value="planned">Planned</option>
      <option value="packed">Packed</option>
      <option value="dispatched">Dispatched</option>
    </select>
  );

  return (
    <div className={ui.page}>
      <main className={ui.main}>
        {isWidgetVisible('production-packaging-nav-bar') && (
          <div className="relative">
            <PageHeader
              title="Packaging"
              description="Pack approved batches into sellable products, track packing material, and print labels with barcodes."
              actions={
                <>
                  <Link href="/dashboard/production/packaging/labels" className={ui.secondary}>
                    Print labels
                  </Link>
                  <button type="button" onClick={exportCsv} className={ui.secondary}>
                    Download CSV
                  </button>
                </>
              }
            />
            {!widgetControlsLocked && (
              <HideButton onClick={() => stageWidgetVisibilityChange('production-packaging-nav-bar', false)} className="absolute right-0 top-0" />
            )}
          </div>
        )}

        {message && <Notice tone="success" onClose={() => setMessage('')}>{message}</Notice>}

        {isWidgetVisible('production-packaging-summary-cards') && (
          <div className="relative">
            <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-stone-200 bg-stone-200 md:grid-cols-5">
              <Stat label="Packing batches" value={summary.total_batches} />
              <Stat label="Planned" value={summary.planned_batches} />
              <Stat label="Packed" value={summary.packed_batches} />
              <Stat label="Dispatched" value={summary.dispatched_batches} />
              <Stat label="Packs made" value={qty(summary.total_packed_quantity)} />
            </dl>
            {!widgetControlsLocked && (
              <HideButton onClick={() => stageWidgetVisibilityChange('production-packaging-summary-cards', false)} className="absolute -right-2 -top-2" />
            )}
          </div>
        )}

        {isWidgetVisible('production-packaging-content-panels') && (
          <>
            <section className={ui.panel}>
              <div className="flex border-b border-stone-200" role="tablist" aria-label="Packing">
                {(
                  [
                    { k: 'create', l: 'New packing batch' },
                    { k: 'update', l: 'Update a batch' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.k}
                    type="button"
                    role="tab"
                    aria-selected={packTab === t.k}
                    onClick={() => setPackTab(t.k)}
                    className={`border-b-2 px-5 py-3 text-sm font-medium transition-colors ${
                      packTab === t.k ? 'border-stone-900 text-stone-900' : 'border-transparent text-stone-500 hover:text-stone-800'
                    }`}
                  >
                    {t.l}
                  </button>
                ))}
              </div>

              {packTab === 'create' && (
                <div>
                  <div className="grid gap-6 p-5 lg:grid-cols-2">
                    <div className="space-y-4">
                      <div>
                        <label htmlFor="pk-qc" className={ui.label}>
                          Approved batch <span className="text-rose-600">*</span>
                        </label>
                        <select id="pk-qc" value={selectedQcId} onChange={(e) => setSelectedQcId(Number(e.target.value))} className={ui.input}>
                          <option value={0}>{approvedQc.length === 0 ? 'No QC-approved batches to pack' : 'Select a QC-approved batch'}</option>
                          {approvedQc.map((qc) => {
                            const order = resolveOrder(qc);
                            return (
                              <option key={qc.id} value={qc.id}>
                                {order?.batch_no || `QC #${qc.id}`} · {order?.product?.code || '—'} {order?.product?.name || ''} · {qty(qc.balance_quantity ?? qc.approved_quantity)} left
                              </option>
                            );
                          })}
                        </select>
                        {selectedQc && (
                          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-stone-200 bg-stone-50 px-3 py-2 text-xs text-stone-600">
                            <span>
                              Left to pack: <span className="font-medium tabular-nums text-stone-900">{qty(selectedQcBalance)}</span> of {qty(selectedQc.approved_quantity)} approved
                            </span>
                            <button type="button" onClick={openTransferModal} className={ui.small}>
                              Move balance to another batch
                            </button>
                          </div>
                        )}
                      </div>
                      <div>
                        <label htmlFor="pk-name" className={ui.label}>
                          Sellable product name <span className="text-rose-600">*</span>
                        </label>
                        <input id="pk-name" value={finalProductName} onChange={(e) => setFinalProductName(e.target.value)} className={ui.input} placeholder="e.g. Sesame Ball 100g" />
                        <p className="mt-1 text-xs text-stone-500">Saved to finished goods stock under this name.</p>
                      </div>
                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label htmlFor="pk-size" className={ui.label}>
                            Pack size
                          </label>
                          <input id="pk-size" type="number" min="0" step="0.001" value={materialQty} onChange={(e) => setMaterialQty(e.target.value)} className={ui.input} />
                        </div>
                        <div>
                          <label htmlFor="pk-unit" className={ui.label}>
                            Pack size unit
                          </label>
                          <input id="pk-unit" value={materialUnit} onChange={(e) => setMaterialUnit(e.target.value)} className={ui.input} placeholder="g, ml, packet" />
                        </div>
                        <div>
                          <label htmlFor="pk-packed" className={ui.label}>
                            Packs made
                          </label>
                          <input id="pk-packed" type="number" min="0" step="0.001" value={packedQty} onChange={(e) => setPackedQty(e.target.value)} className={ui.input} />
                        </div>
                        <div>
                          <label htmlFor="pk-status" className={ui.label}>
                            Status
                          </label>
                          {statusSelect('pk-status', packStatus, setPackStatus)}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-4">
                      {renderMaterialLines(createMaterialLines, addCreateMaterialLine, updateCreateMaterialLine, removeCreateMaterialLine, 'create')}
                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label htmlFor="pk-cost" className={ui.label}>
                            Cost per pack (LKR)
                          </label>
                          <input id="pk-cost" type="number" min="0" step="0.01" value={costingPrice} onChange={(e) => setCostingPrice(e.target.value)} className={ui.input} />
                          <p className="mt-1 text-xs text-stone-500">
                            Estimated {money(createCostEstimate.unitCostPerPack)} per pack, {money(createCostEstimate.totalCost)} in total.
                            {createCostEstimate.missingPriceCount > 0 && ` ${createCostEstimate.missingPriceCount} material(s) have no price.`}
                            {createCostEstimate.overAllocatedQty > 0 && (
                              <span className="text-rose-700"> Short by {qty(createCostEstimate.overAllocatedQty)} units.</span>
                            )}
                          </p>
                        </div>
                        <div>
                          <label htmlFor="pk-sell" className={ui.label}>
                            Selling price (LKR)
                          </label>
                          <input id="pk-sell" type="number" min="0" step="0.01" value={sellingPrice} onChange={(e) => setSellingPrice(e.target.value)} className={ui.input} />
                        </div>
                        <div>
                          <label htmlFor="pk-expiry" className={ui.label}>
                            Expiry date
                          </label>
                          <input id="pk-expiry" type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} className={ui.input} />
                        </div>
                        <div>
                          <label htmlFor="pk-notes" className={ui.label}>
                            Notes
                          </label>
                          <input id="pk-notes" value={packNotes} onChange={(e) => setPackNotes(e.target.value)} className={ui.input} placeholder="Optional" />
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 bg-stone-50 px-5 py-3">
                    <p className="text-xs text-stone-500">A label code, barcode and QR code are created when you save.</p>
                    <button type="button" disabled={saving} onClick={createBatch} className={ui.primary}>
                      {saving ? 'Saving…' : 'Save packing batch'}
                    </button>
                  </div>
                </div>
              )}

              {packTab === 'update' && (
                <div>
                  <div className="grid gap-6 p-5 lg:grid-cols-2">
                    <div className="space-y-4">
                      <div>
                        <label htmlFor="pku-row" className={ui.label}>
                          Packing batch <span className="text-rose-600">*</span>
                        </label>
                        <select id="pku-row" value={updateRowId} onChange={(e) => selectUpdateRow(Number(e.target.value))} className={ui.input}>
                          <option value={0}>{rows.length === 0 ? 'No packing batches yet' : 'Select a packing batch'}</option>
                          {rows.map((row) => {
                            const order = resolveOrder(row);
                            return (
                              <option key={row.id} value={row.id}>
                                {row.label_code} · {row.final_product_name || order?.product?.name || '—'} · {row.batch_no || order?.batch_no || '—'}
                              </option>
                            );
                          })}
                        </select>
                        <p className="mt-1 text-xs text-stone-500">Or click Edit on a row in the list below.</p>
                      </div>
                      <div>
                        <label htmlFor="pku-name" className={ui.label}>
                          Sellable product name <span className="text-rose-600">*</span>
                        </label>
                        <input id="pku-name" value={updateFinalProductName} onChange={(e) => setUpdateFinalProductName(e.target.value)} className={ui.input} />
                      </div>
                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label htmlFor="pku-packed" className={ui.label}>
                            Packs made
                          </label>
                          <input
                            id="pku-packed"
                            type="number"
                            min="0"
                            step="0.001"
                            value={updatePackedQty}
                            onChange={(e) => setUpdatePackedQty(e.target.value)}
                            className={ui.input}
                          />
                        </div>
                        <div>
                          <label htmlFor="pku-status" className={ui.label}>
                            Status
                          </label>
                          {statusSelect('pku-status', updateStatus, setUpdateStatus)}
                        </div>
                        <div>
                          <label htmlFor="pku-expiry" className={ui.label}>
                            Expiry date
                          </label>
                          <input id="pku-expiry" type="date" value={updateExpiryDate} onChange={(e) => setUpdateExpiryDate(e.target.value)} className={ui.input} />
                        </div>
                      </div>
                    </div>
                    <div className="space-y-4">
                      {renderMaterialLines(updateMaterialLines, addUpdateMaterialLine, updateUpdateMaterialLine, removeUpdateMaterialLine, 'update')}
                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label htmlFor="pku-cost" className={ui.label}>
                            Cost per pack (LKR)
                          </label>
                          <input
                            id="pku-cost"
                            type="number"
                            min="0"
                            step="0.01"
                            value={updateCostingPrice}
                            onChange={(e) => setUpdateCostingPrice(e.target.value)}
                            className={ui.input}
                          />
                          <p className="mt-1 text-xs text-stone-500">
                            Estimated {money(updateCostEstimate.unitCostPerPack)} per pack, {money(updateCostEstimate.totalCost)} in total.
                            {updateCostEstimate.missingPriceCount > 0 && ` ${updateCostEstimate.missingPriceCount} material(s) have no price.`}
                          </p>
                        </div>
                        <div>
                          <label htmlFor="pku-sell" className={ui.label}>
                            Selling price (LKR)
                          </label>
                          <input
                            id="pku-sell"
                            type="number"
                            min="0"
                            step="0.01"
                            value={updateSellingPrice}
                            onChange={(e) => setUpdateSellingPrice(e.target.value)}
                            className={ui.input}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="flex justify-end border-t border-stone-200 bg-stone-50 px-5 py-3">
                    <button type="button" disabled={saving || !updateRowId} onClick={updateBatch} className={ui.primary}>
                      {saving ? 'Saving…' : 'Save changes'}
                    </button>
                  </div>
                </div>
              )}
            </section>

            <section className={ui.panel}>
              <div className={ui.panelHead}>
                <div>
                  <h2 className={ui.panelTitle}>Packing batches</h2>
                  <p className={ui.panelHint}>Newest first.</p>
                </div>
              </div>
              <div className="grid gap-3 border-b border-stone-200 bg-stone-50 px-5 py-3 sm:grid-cols-[repeat(4,minmax(0,1fr))_auto] sm:items-end">
                <div>
                  <label htmlFor="pkf-from" className={ui.label}>
                    From
                  </label>
                  <input id="pkf-from" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className={ui.input} />
                </div>
                <div>
                  <label htmlFor="pkf-to" className={ui.label}>
                    To
                  </label>
                  <input id="pkf-to" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className={ui.input} />
                </div>
                <div>
                  <label htmlFor="pkf-status" className={ui.label}>
                    Status
                  </label>
                  <select
                    id="pkf-status"
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as 'planned' | 'packed' | 'dispatched' | '')}
                    className={ui.input}
                  >
                    <option value="">Any status</option>
                    <option value="planned">Planned</option>
                    <option value="packed">Packed</option>
                    <option value="dispatched">Dispatched</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="pkf-search" className={ui.label}>
                    Search
                  </label>
                  <input id="pkf-search" value={search} onChange={(e) => setSearch(e.target.value)} className={ui.input} placeholder="Label, product or barcode" />
                </div>
                <button type="button" onClick={applyFilters} className={ui.primary}>
                  Filter
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="min-w-full">
                  <thead className={ui.tableHead}>
                    <tr>
                      <th className={ui.th}>Label</th>
                      <th className={ui.th}>Product</th>
                      <th className={ui.th}>Production batch</th>
                      <th className={ui.th}>Material per pack</th>
                      <th className={ui.thRight}>Packs</th>
                      <th className={ui.thRight}>Cost / sell (LKR)</th>
                      <th className={ui.th}>Expiry</th>
                      <th className={ui.th}>Status</th>
                      <th className={ui.thRight}>
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className={ui.tableBody}>
                    {rows.length === 0 ? (
                      <tr>
                        <td colSpan={9}>
                          <Empty>No packing batches found.</Empty>
                        </td>
                      </tr>
                    ) : (
                      pagedPackagingRows.map((row) => {
                        const order = resolveOrder(row);
                        return (
                          <tr key={row.id} className={`${ui.row} ${updateRowId === row.id && packTab === 'update' ? 'bg-stone-50' : ''}`}>
                            <td className={ui.td}>
                              <p className="font-medium text-stone-900">{row.label_code}</p>
                              <p className="font-mono text-[11px] text-stone-400" title={`QR: ${row.qr_value || '—'}`}>
                                {row.barcode_value || '—'}
                              </p>
                            </td>
                            <td className={ui.td}>
                              <p className="font-medium text-stone-900">{row.final_product_name || '—'}</p>
                              <p className="text-xs text-stone-500">
                                {order?.product?.code || '—'} · {order?.product?.name || '—'}
                              </p>
                            </td>
                            <td className={ui.td}>
                              <p>{row.batch_no || order?.batch_no || '—'}</p>
                              {order?.plan?.order_number && <p className="text-xs text-stone-500">{order.plan.order_number}</p>}
                            </td>
                            <td className={ui.td}>
                              <p>{row.packaging_material_name}</p>
                              <p className="text-xs text-stone-500">
                                {qty(row.packaging_material_quantity)} {row.packaging_material_unit}
                              </p>
                            </td>
                            <td className={`${ui.tdRight} font-medium text-stone-900`}>{qty(row.packed_quantity)}</td>
                            <td className={`${ui.tdRight} whitespace-nowrap`}>
                              {money(row.unit_price)} / {money(row.selling_price)}
                            </td>
                            <td className={`${ui.td} whitespace-nowrap`}>{row.expiry_date ? String(row.expiry_date).slice(0, 10) : '—'}</td>
                            <td className={ui.td}>
                              <Badge tone={row.status === 'planned' ? 'neutral' : row.status === 'packed' ? 'green' : 'blue'}>{row.status}</Badge>
                            </td>
                            <td className={`${ui.td} whitespace-nowrap text-right`}>
                              <div className="inline-flex gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    selectUpdateRow(row.id);
                                    setPackTab('update');
                                    window.scrollTo({ top: 0, behavior: 'smooth' });
                                  }}
                                  className={ui.small}
                                >
                                  Edit
                                </button>
                                <button type="button" onClick={() => removeBatch(row)} disabled={deletingBatchId === row.id} className={ui.danger}>
                                  {deletingBatchId === row.id ? 'Removing…' : 'Remove'}
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
              {rows.length > 0 && (
                <div className="flex items-center justify-between border-t border-stone-200 px-5 py-3 text-xs text-stone-500">
                  <p>
                    {packagingStartIndex + 1}–{Math.min(packagingStartIndex + packagingPageSize, sortedPackagingRows.length)} of {sortedPackagingRows.length}
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPackagingCurrentPage((prev) => Math.max(1, prev - 1))}
                      disabled={packagingCurrentPage <= 1}
                      className={ui.small}
                    >
                      Previous
                    </button>
                    <span>
                      Page {packagingCurrentPage} of {packagingTotalPages}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPackagingCurrentPage((prev) => Math.min(packagingTotalPages, prev + 1))}
                      disabled={packagingCurrentPage >= packagingTotalPages}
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
                <button type="button" onClick={() => stageWidgetVisibilityChange('production-packaging-content-panels', false)} className="text-xs text-stone-400 hover:text-stone-700">
                  Hide packing panels
                </button>
              </div>
            )}
          </>
        )}
      </main>

      {modal && (
        <div className={ui.overlay} role={modal.variant === 'confirm' ? 'alertdialog' : 'dialog'} aria-modal="true" aria-labelledby="pk-modal-title">
          <div className={`${ui.modal} max-w-md`}>
            <div className="px-5 py-5">
              <h3 id="pk-modal-title" className="text-base font-semibold">
                {modal.title}
              </h3>
              <p className="mt-2 text-sm text-stone-600">{modal.message}</p>
            </div>
            <div className={ui.modalFoot}>
              {modal.variant === 'confirm' && (
                <button type="button" onClick={closeModal} className={ui.secondary}>
                  {modal.cancelLabel || 'Cancel'}
                </button>
              )}
              <button
                type="button"
                onClick={handleModalConfirm}
                className={
                  modal.variant === 'confirm'
                    ? 'inline-flex items-center justify-center rounded-md bg-rose-700 px-4 py-2 text-sm font-medium text-white hover:bg-rose-800'
                    : ui.primary
                }
              >
                {modal.confirmLabel || 'OK'}
              </button>
            </div>
          </div>
        </div>
      )}

      {isWidgetVisible('production-packaging-transfer-modal') && showTransferModal && (
        <div className={ui.overlay} role="dialog" aria-modal="true" aria-labelledby="pk-transfer-title">
          <div className={`${ui.modal} max-w-lg`}>
            <div className={ui.modalHead}>
              <div>
                <h3 id="pk-transfer-title" className="text-base font-semibold">
                  Move unpacked balance
                </h3>
                <p className="text-xs text-stone-500">Move leftover approved quantity from this batch to another approved batch.</p>
              </div>
            </div>
            <div className="grid gap-4 px-5 py-4 sm:grid-cols-2">
              <div>
                <p className={ui.label}>From</p>
                <p className="text-sm text-stone-900">{selectedQc ? resolveOrder(selectedQc)?.batch_no || `QC #${selectedQc.id}` : '—'}</p>
              </div>
              <div>
                <p className={ui.label}>Available to move</p>
                <p className="text-sm font-medium tabular-nums text-stone-900">{qty(selectedQcBalance)}</p>
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="pk-transfer-target" className={ui.label}>
                  To batch
                </label>
                <select id="pk-transfer-target" value={transferTargetQcId} onChange={(e) => setTransferTargetQcId(Number(e.target.value))} className={ui.input}>
                  <option value={0}>Select a batch</option>
                  {transferTargetOptions.map((qc) => {
                    const order = resolveOrder(qc);
                    return (
                      <option key={qc.id} value={qc.id}>
                        {order?.batch_no || `QC #${qc.id}`} · {order?.product?.code || '—'} {order?.product?.name || ''}
                      </option>
                    );
                  })}
                </select>
              </div>
              <div>
                <label htmlFor="pk-transfer-qty" className={ui.label}>
                  Quantity to move
                </label>
                <input
                  id="pk-transfer-qty"
                  type="number"
                  min="0"
                  step="0.001"
                  value={transferQuantity}
                  onChange={(e) => setTransferQuantity(e.target.value)}
                  className={ui.input}
                />
              </div>
            </div>
            <div className={ui.modalFoot}>
              <button type="button" onClick={closeTransferModal} className={ui.secondary}>
                Cancel
              </button>
              <button type="button" onClick={submitTransferBalance} disabled={transferSaving} className={ui.primary}>
                {transferSaving ? 'Moving…' : 'Move balance'}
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
          hiddenItems={productionPackagingWidgetItems.filter((item) => widgetVisibility[item.id] === false)}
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
