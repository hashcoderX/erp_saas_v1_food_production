'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import axios from '@/lib/http';
import ProductDetailsModal, { type ProductDetails } from './ProductDetailsModal';
import { Empty, HideButton, PageHeader, ResultModal, Stat, StatRow, SuperAdminModal, ui } from '../_components/ui';

type Product = {
  id: number;
  name: string;
  code: string;
  unit: string;
  standard_batch_size: number;
  status: string;
  can_delete?: boolean;
  delete_block_reason?: string | null;
  description?: string | null;
  created_at?: string | null;
  usage?: ProductDetails['usage'];
};

type InventoryItem = {
  id: number;
  inventory_item_id?: number;
  grn_item_id?: number | null;
  batch_no?: string | null;
  batch_purchase_price?: number | null;
  batch_accepted_quantity?: number | null;
  batch_received_quantity?: number | null;
  batch_received_date?: string | null;
  batch_quality_status?: string | null;
  name: string;
  code: string;
  unit: string;
  current_stock: number;
  type: string;
};

type GrnSummary = {
  id: number;
  grn_number?: string;
  received_date?: string;
};

type GrnItemSummary = {
  id: number;
  accepted_quantity?: number;
  purchase_price?: number;
  grn?: GrnSummary;
};

type RawMaterial = {
  id: number;
  inventory_item_id: number;
  grn_item_id?: number | null;
  status: string;
  grn_item?: GrnItemSummary;
  grnItem?: GrnItemSummary;
  inventory_item?: InventoryItem;
  inventoryItem?: InventoryItem;
};

type BomItem = {
  id: number;
  material_id: number;
  quantity: number;
  unit: string;
  material?: RawMaterial;
};

type BomHeader = {
  id: number;
  product_id: number;
  version: string;
  batch_size: number;
  notes?: string | null;
  product?: Product;
  items: BomItem[];
  production_orders_count?: number;
  plans_count?: number;
};

type RequirementRow = {
  material_id: number;
  material_name: string;
  material_code: string;
  inventory_item_id: number;
  unit: string;
  required_quantity: number;
  available_stock: number;
  shortage: number;
};

type CalculationResult = {
  bom_id: number;
  batch_size: number;
  production_quantity: number;
  multiplier: number;
  requirements: RequirementRow[];
};

type StepKey = 'step1' | 'step2' | 'step3' | 'step4' | 'step5';
type SuperAdminModalMode = 'apply' | 'restore' | 'unlock';
type WidgetVisibilityChange = { widget_key: string; is_visible: boolean };

const productionBomWidgetItems = [
  { id: 'production-bom-nav-bar', name: 'Production BOM Navigation Bar' },
  { id: 'production-bom-workflow-card', name: 'Production BOM Workflow Card' },
  { id: 'production-bom-summary-cards', name: 'Production BOM Summary Cards' },
  { id: 'production-bom-step-panels', name: 'Production BOM Step Panels' },
  { id: 'production-bom-delete-modal', name: 'Production BOM Delete Modal' },
];

const toNumber = (value: string, fallback = 0): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const extractList = (payload: any): any[] => {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.data?.data)) return payload.data.data;
  return [];
};

const toCodeBase = (value: string): string => {
  const cleaned = String(value || '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return 'PRD';

  const compact = cleaned.replace(/\s+/g, '-');
  return compact.slice(0, 16) || 'PRD';
};

const buildUniqueProductCode = (name: string, existingCodes: string[]): string => {
  const base = toCodeBase(name);
  const used = new Set(existingCodes.map((code) => String(code || '').toUpperCase()));

  if (!used.has(base)) return base;

  let index = 1;
  while (index <= 9999) {
    const candidate = `${base}-${String(index).padStart(3, '0')}`;
    if (!used.has(candidate)) return candidate;
    index += 1;
  }

  return `${base}-${Date.now().toString().slice(-5)}`;
};

export default function BomPage() {
  const router = useRouter();
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  const [products, setProducts] = useState<Product[]>([]);
  const [inventoryRawItems, setInventoryRawItems] = useState<InventoryItem[]>([]);
  const [rawMaterials, setRawMaterials] = useState<RawMaterial[]>([]);
  const [boms, setBoms] = useState<BomHeader[]>([]);

  const [newProductName, setNewProductName] = useState('');
  const [newProductCode, setNewProductCode] = useState('');
  const [productCodeAutoMode, setProductCodeAutoMode] = useState(true);
  const [newProductUnit, setNewProductUnit] = useState('pcs');
  const [newProductBatchSize, setNewProductBatchSize] = useState('1');
  const [newProductDescription, setNewProductDescription] = useState('');


  const [bomProductId, setBomProductId] = useState<number>(0);
  const [bomVersion, setBomVersion] = useState('v1');
  const [bomBatchSize, setBomBatchSize] = useState('1');
  const [bomNotes, setBomNotes] = useState('');
  const [bomLines, setBomLines] = useState<Array<{ material_id: number; quantity: string; unit: string }>>([
    { material_id: 0, quantity: '1', unit: '' },
  ]);

  const [selectedBomId, setSelectedBomId] = useState<number>(0);
  const [productionQty, setProductionQty] = useState('1');
  const [calculation, setCalculation] = useState<CalculationResult | null>(null);
  const [startingProduction, setStartingProduction] = useState(false);
  const [activeStep, setActiveStep] = useState<StepKey>('step1');
  const [deletingProductId, setDeletingProductId] = useState<number | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [productPendingDelete, setProductPendingDelete] = useState<Product | null>(null);
  const [viewingProduct, setViewingProduct] = useState<Product | null>(null);
  const [recipeToDelete, setRecipeToDelete] = useState<BomHeader | null>(null);
  const [deletingRecipeId, setDeletingRecipeId] = useState<number | null>(null);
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
  const isWidgetVisible = (widgetKey: string) => widgetVisibility[widgetKey] !== false;
  const hiddenWidgetCount = productionBomWidgetItems.filter((item) => widgetVisibility[item.id] === false).length;


  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken || storedToken === 'undefined' || storedToken === 'null') {
      router.push('/');
      return;
    }
    setToken(storedToken);
  }, [router]);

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

  const loadData = async (authToken: string) => {
    try {
      setLoading(true);
      setMessage('');
      setErrorMessage('');

      const [productsRes, rawRes, bomsRes, stockRes] = await Promise.all([
        axios.get(`${API_URL}/api/production/products`, { headers: authHeaders(authToken) }),
        axios.get(`${API_URL}/api/production/raw-materials`, { headers: authHeaders(authToken) }),
        axios.get(`${API_URL}/api/production/boms`, { headers: authHeaders(authToken) }),
        axios.get(`${API_URL}/api/stock/inventory`, {
          headers: authHeaders(authToken),
          params: { type: 'raw_material', per_page: 500, batch_view: true },
        }),
      ]);

      setProducts(extractList(productsRes.data));
      setRawMaterials(extractList(rawRes.data));
      setBoms(extractList(bomsRes.data));
      setInventoryRawItems(extractList(stockRes.data));
    } catch (error: any) {
      console.error('Failed to load BOM setup data:', error);
      if (error?.response?.status === 401) {
        localStorage.removeItem('token');
        router.push('/');
        return;
      }
      setErrorMessage(error?.response?.data?.message || 'Failed to load BOM data.');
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
    const hiddenKeys = productionBomWidgetItems.map((item) => item.id).filter((key) => widgetVisibility[key] === false);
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
    const fallbackWidgetKey = productionBomWidgetItems[0]?.id || 'production-bom-nav-bar';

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

  const selectedBom = useMemo(() => boms.find((bom) => bom.id === selectedBomId) || null, [boms, selectedBomId]);
  const selectedProductForBom = useMemo(
    () => products.find((product) => product.id === bomProductId) || null,
    [products, bomProductId]
  );
  const selectedBomItems = useMemo(() => {
    const items = (selectedBom as any)?.items;
    return Array.isArray(items) ? items : [];
  }, [selectedBom]);
  const bomSelectableMaterials = useMemo(() => {
    const inventoryIdsWithBatch = new Set(
      rawMaterials
        .filter((material) => Boolean(material.grn_item_id))
        .map((material) => Number(material.inventory_item_id))
    );

    return rawMaterials.filter((material) => {
      const inv = material.inventoryItem || material.inventory_item;
      const grnItem = material.grnItem || material.grn_item;
      const availableQty = material.grn_item_id
        ? Number(grnItem?.accepted_quantity || 0)
        : Number(inv?.current_stock || 0);

      if (availableQty <= 0) return false;
      if (material.grn_item_id) return true;
      return !inventoryIdsWithBatch.has(Number(material.inventory_item_id));
    });
  }, [rawMaterials]);

  useEffect(() => {
    if (!selectedProductForBom) return;
    const standardBatchSize = Number(selectedProductForBom.standard_batch_size || 0);
    if (standardBatchSize > 0) {
      setBomBatchSize(String(standardBatchSize));
    }
  }, [selectedProductForBom]);
  const hasShortage = useMemo(
    () => Boolean(calculation?.requirements?.some((row) => Number(row.shortage) > 0)),
    [calculation]
  );

  const stepTabs: Array<{ key: StepKey; label: string }> = [
    { key: 'step1', label: 'Base product' },
    { key: 'step2', label: 'Check stock' },
    { key: 'step3', label: 'Recipe' },
    { key: 'step4', label: 'Review' },
    { key: 'step5', label: 'Calculator' },
  ];

  useEffect(() => {
    if (!productCodeAutoMode) return;

    const generated = buildUniqueProductCode(
      newProductName,
      products.map((product) => product.code)
    );

    setNewProductCode(generated);
  }, [newProductName, products, productCodeAutoMode]);

  const addBomLine = () => {
    setBomLines((prev) => [...prev, { material_id: 0, quantity: '1', unit: '' }]);
  };

  const removeBomLine = (index: number) => {
    setBomLines((prev) => prev.filter((_, i) => i !== index));
  };

  const updateBomLine = (index: number, patch: Partial<{ material_id: number; quantity: string; unit: string }>) => {
    setBomLines((prev) => prev.map((line, i) => (i === index ? { ...line, ...patch } : line)));
  };

  const handleCreateProduct = async () => {
    if (!token) return;
    if (!newProductName.trim() || !newProductCode.trim()) {
      setErrorMessage('Product name and code are required.');
      return;
    }

    try {
      setSaving(true);
      setErrorMessage('');
      await axios.post(
        `${API_URL}/api/production/products`,
        {
          name: newProductName.trim(),
          code: newProductCode.trim(),
          unit: newProductUnit.trim() || 'pcs',
          standard_batch_size: toNumber(newProductBatchSize, 1),
          description: newProductDescription.trim() || null,
        },
        { headers: authHeaders(token) }
      );

      setNewProductName('');
      setNewProductCode('');
      setProductCodeAutoMode(true);
      setNewProductUnit('pcs');
      setNewProductBatchSize('1');
      setNewProductDescription('');
      setMessage('Base production product created successfully. Create sellable pack variants in Packaging.');
      setErrorMessage('');
      await loadData(token);
    } catch (error: any) {
      const apiMessage = error?.response?.data?.message || 'Failed to create product.';
      const firstError = Object.values(error?.response?.data?.errors || {})?.[0] as string[] | undefined;
      setErrorMessage(firstError?.[0] || apiMessage);
    } finally {
      setSaving(false);
    }
  };

  const openDeleteProductConfirm = (product: Product) => {
    setProductPendingDelete(product);
    setConfirmDeleteOpen(true);
  };

  const closeDeleteProductConfirm = () => {
    setConfirmDeleteOpen(false);
    setProductPendingDelete(null);
  };

  const handleDeleteRecipe = async (recipe: BomHeader) => {
    if (!token) return;
    try {
      setDeletingRecipeId(recipe.id);
      setErrorMessage('');
      const res = await axios.delete(`${API_URL}/api/production/boms/${recipe.id}`, { headers: authHeaders(token) });
      setRecipeToDelete(null);
      if (selectedBomId === recipe.id) {
        setSelectedBomId(0);
        setCalculation(null);
      }
      setMessage(res.data?.message || 'Recipe deleted.');
      await loadData(token);
    } catch (error) {
      setRecipeToDelete(null);
      setErrorMessage((error as { response?: { data?: { message?: string } } })?.response?.data?.message || 'Could not delete the recipe.');
    } finally {
      setDeletingRecipeId(null);
    }
  };

  const handleDeleteProduct = async () => {
    if (!token || !productPendingDelete) return;

    try {
      setDeletingProductId(productPendingDelete.id);
      setErrorMessage('');
      await axios.delete(`${API_URL}/api/production/products/${productPendingDelete.id}`, {
        headers: authHeaders(token),
      });

      if (bomProductId === productPendingDelete.id) {
        setBomProductId(0);
      }

      setMessage(`Base product ${productPendingDelete.code} - ${productPendingDelete.name} removed successfully.`);
      closeDeleteProductConfirm();
      await loadData(token);
    } catch (error: any) {
      const apiMessage = error?.response?.data?.message || 'Failed to remove base product.';
      const firstError = Object.values(error?.response?.data?.errors || {})?.[0] as string[] | undefined;
      setErrorMessage(firstError?.[0] || apiMessage);
    } finally {
      setDeletingProductId(null);
    }
  };


  const handleCreateBom = async () => {
    if (!token) return;
    if (!bomProductId) {
      setErrorMessage('Please select a base production product before creating BOM.');
      return;
    }

    const payloadLines = bomLines
      .filter((line) => line.material_id > 0 && toNumber(line.quantity, 0) > 0)
      .map((line) => ({
        material_id: line.material_id,
        quantity: toNumber(line.quantity, 0),
        unit: line.unit || null,
      }));

    if (payloadLines.length === 0) {
      setErrorMessage('Add at least one BOM material line with quantity.');
      return;
    }

    try {
      setSaving(true);
      setErrorMessage('');
      await axios.post(
        `${API_URL}/api/production/boms`,
        {
          product_id: bomProductId,
          version: bomVersion.trim() || 'v1',
          batch_size: toNumber(bomBatchSize, 1),
          notes: bomNotes.trim() || null,
          items: payloadLines,
        },
        { headers: authHeaders(token) }
      );

      setBomVersion('v1');
      setBomBatchSize('1');
      setBomNotes('');
      setBomLines([{ material_id: 0, quantity: '1', unit: '' }]);
      setMessage('BOM recipe created successfully.');
      setErrorMessage('');
      await loadData(token);
    } catch (error: any) {
      const apiMessage = error?.response?.data?.message || 'Failed to create BOM.';
      const firstError = Object.values(error?.response?.data?.errors || {})?.[0] as string[] | undefined;
      setErrorMessage(firstError?.[0] || apiMessage);
    } finally {
      setSaving(false);
    }
  };

  const handleCalculateRequirements = async () => {
    if (!token || !selectedBomId) {
      setErrorMessage('Select a BOM first, then calculate requirements.');
      return;
    }

    try {
      setErrorMessage('');
      const res = await axios.post(
        `${API_URL}/api/production/boms/calculate-materials`,
        {
          bom_id: selectedBomId,
          production_quantity: toNumber(productionQty, 0),
        },
        { headers: authHeaders(token) }
      );

      setCalculation(res.data?.data || null);
    } catch (error: any) {
      const apiMessage = error?.response?.data?.message || 'Failed to calculate requirements.';
      const firstError = Object.values(error?.response?.data?.errors || {})?.[0] as string[] | undefined;
      setErrorMessage(firstError?.[0] || apiMessage);
    }
  };

  const handleStartProduction = async () => {
    if (!token || !selectedBomId) {
      setErrorMessage('Select a BOM first.');
      return;
    }

    if (!calculation) {
      setErrorMessage('Calculate material requirements before starting production.');
      return;
    }

    if (hasShortage) {
      setErrorMessage('Cannot start production while shortages exist. Resolve shortages first.');
      return;
    }

    try {
      setStartingProduction(true);
      setErrorMessage('');
      await axios.post(
        `${API_URL}/api/production/orders/start`,
        {
          bom_id: selectedBomId,
          production_quantity: toNumber(productionQty, 0),
          notes: 'Started from BOM Formula Management screen',
        },
        { headers: authHeaders(token) }
      );
      setMessage('Production started and materials deducted from raw material inventory.');
      setErrorMessage('');
      setCalculation(null);
      await loadData(token);
    } catch (error: any) {
      const apiMessage = error?.response?.data?.message || 'Failed to start production.';
      const firstError = Object.values(error?.response?.data?.errors || {})?.[0] as string[] | undefined;
      setErrorMessage(firstError?.[0] || apiMessage);
    } finally {
      setStartingProduction(false);
    }
  };


  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-stone-50">
        <PageSkeleton />
      </div>
    );
  }

  const qty = (v: number | string | null | undefined, digits = 3) => Number(v || 0).toLocaleString(undefined, { maximumFractionDigits: digits });
  const materialLabel = (mat: RawMaterial) => {
    const inv = mat.inventoryItem || mat.inventory_item;
    const grnItem = mat.grnItem || mat.grn_item;
    const batch = grnItem?.grn?.grn_number ? `${grnItem.grn.grn_number}-I${grnItem.id}` : mat.grn_item_id ? `GRN item #${mat.grn_item_id}` : 'General stock';
    const available = mat.grn_item_id ? Number(grnItem?.accepted_quantity || 0) : Number(inv?.current_stock || 0);
    return { inv, batch, available };
  };
  const stepHint: Record<StepKey, string> = {
    step1: 'The item you manufacture, such as Milk Toffee, and its usual batch size. Sellable pack sizes are added later in Packaging.',
    step2: 'Check what raw material is in stock before writing a recipe. Only the right-hand list can be used in a recipe.',
    step3: 'Ingredients and quantities for one batch of the product.',
    step4: 'Check a saved recipe before using it.',
    step5: 'Work out the materials for a quantity, then start production when nothing is short.',
  };

  return (
    <div className={ui.page}>
      <main className={ui.main}>
        {isWidgetVisible('production-bom-nav-bar') && (
          <div className="relative">
            <PageHeader
              title="Recipes (BOM)"
              description="Base products, their ingredients per batch, and a calculator for how much material a production run needs."
            />
            {!widgetControlsLocked && (
              <HideButton onClick={() => stageWidgetVisibilityChange('production-bom-nav-bar', false)} className="absolute right-0 top-0" />
            )}
          </div>
        )}

        {isWidgetVisible('production-bom-summary-cards') && (
          <StatRow onHide={!widgetControlsLocked ? () => stageWidgetVisibilityChange('production-bom-summary-cards', false) : undefined}>
            <Stat label="Base products" value={products.length} />
            <Stat label="Recipes" value={boms.length} />
            <Stat label="Materials usable in recipes" value={bomSelectableMaterials.length} hint={`${rawMaterials.length} raw material records`} />
            <Stat label="Raw material batches in stock" value={inventoryRawItems.length} />
          </StatRow>
        )}


        {isWidgetVisible('production-bom-step-panels') && (
          <section className={ui.panel}>
            <div className="border-b border-stone-200">
              <nav className="grid grid-cols-2 sm:grid-cols-5" aria-label="Steps">
                {stepTabs.map((tab, i) => {
                  const active = activeStep === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setActiveStep(tab.key)}
                      aria-current={active ? 'step' : undefined}
                      className={`flex items-center gap-2.5 border-b-2 px-4 py-3 text-left text-sm transition-colors ${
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
                      <span className="truncate font-medium">{tab.label}</span>
                    </button>
                  );
                })}
              </nav>
              {isWidgetVisible('production-bom-workflow-card') && (
                <p className="border-t border-stone-100 bg-stone-50 px-5 py-2 text-xs text-stone-500">
                  {stepHint[activeStep]}
                  {!widgetControlsLocked && (
                    <button
                      type="button"
                      onClick={() => stageWidgetVisibilityChange('production-bom-workflow-card', false)}
                      className="ml-2 text-stone-400 underline-offset-2 hover:text-stone-700 hover:underline"
                    >
                      Hide tips
                    </button>
                  )}
                </p>
              )}
            </div>

            {/* Step 1: base products */}
            {activeStep === 'step1' && (
              <div>
                <div className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="lg:col-span-2">
                    <label htmlFor="bom-p-name" className={ui.label}>
                      Name <span className="text-rose-600">*</span>
                    </label>
                    <input id="bom-p-name" value={newProductName} onChange={(e) => setNewProductName(e.target.value)} className={ui.input} placeholder="e.g. Milk Toffee" />
                  </div>
                  <div className="lg:col-span-2">
                    <label htmlFor="bom-p-code" className={ui.label}>
                      Code <span className="text-rose-600">*</span>
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="bom-p-code"
                        value={newProductCode}
                        onChange={(e) => {
                          setNewProductCode(e.target.value.toUpperCase());
                          setProductCodeAutoMode(false);
                        }}
                        className={ui.input}
                        placeholder="Made from the name"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setProductCodeAutoMode(true);
                          setNewProductCode(buildUniqueProductCode(newProductName, products.map((product) => product.code)));
                        }}
                        className={ui.secondary}
                        title="Make the code from the name again"
                      >
                        Auto
                      </button>
                    </div>
                    <p className="mt-1 text-xs text-stone-500">{productCodeAutoMode ? 'Made from the name as you type.' : 'Typed by hand. Click Auto to make it from the name.'}</p>
                  </div>
                  <div>
                    <label htmlFor="bom-p-unit" className={ui.label}>
                      Unit
                    </label>
                    <input id="bom-p-unit" value={newProductUnit} onChange={(e) => setNewProductUnit(e.target.value)} className={ui.input} placeholder="pcs, kg" />
                  </div>
                  <div>
                    <label htmlFor="bom-p-batch" className={ui.label}>
                      Usual batch size
                    </label>
                    <input
                      id="bom-p-batch"
                      type="number"
                      min="0"
                      step="0.001"
                      value={newProductBatchSize}
                      onChange={(e) => setNewProductBatchSize(e.target.value)}
                      className={ui.input}
                      placeholder="e.g. 100"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="bom-p-desc" className={ui.label}>
                      Description
                    </label>
                    <input id="bom-p-desc" value={newProductDescription} onChange={(e) => setNewProductDescription(e.target.value)} className={ui.input} placeholder="Optional" />
                  </div>
                </div>
                <div className="flex justify-end border-y border-stone-200 bg-stone-50 px-5 py-3">
                  <button type="button" disabled={saving} onClick={handleCreateProduct} className={ui.primary}>
                    {saving ? 'Saving…' : 'Add base product'}
                  </button>
                </div>

                <div className="flex items-center justify-between px-5 pb-2 pt-4">
                  <h3 className={ui.panelTitle}>Base products</h3>
                  <span className="text-xs text-stone-500">{products.length} total</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="min-w-full">
                    <thead className={ui.tableHead}>
                      <tr>
                        <th className={ui.th}>Code</th>
                        <th className={ui.th}>Name</th>
                        <th className={ui.th}>Unit</th>
                        <th className={ui.thRight}>Batch size</th>
                        <th className={ui.thRight}>
                          <span className="sr-only">Action</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody className={ui.tableBody}>
                      {products.length === 0 ? (
                        <tr>
                          <td colSpan={5}>
                            <Empty>No base products yet. Add the first one above.</Empty>
                          </td>
                        </tr>
                      ) : (
                        products.map((product) => (
                          <tr
                            key={product.id}
                            onClick={() => setViewingProduct(product)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') setViewingProduct(product);
                            }}
                            tabIndex={0}
                            title="View product"
                            className={`${ui.row} cursor-pointer focus:bg-stone-50 focus:outline-none`}
                          >
                            <td className={`${ui.td} font-medium text-stone-900`}>{product.code}</td>
                            <td className={ui.td}>{product.name}</td>
                            <td className={ui.td}>{product.unit}</td>
                            <td className={ui.tdRight}>{qty(product.standard_batch_size)}</td>
                            <td className={`${ui.td} text-right`} onClick={(e) => e.stopPropagation()}>
                              {product.can_delete === false ? (
                                <span className="text-xs text-stone-400" title={product.delete_block_reason || 'Used by a recipe, plan or production order.'}>
                                  In use
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => openDeleteProductConfirm(product)}
                                  disabled={deletingProductId === product.id}
                                  className={ui.danger}
                                >
                                  {deletingProductId === product.id ? 'Removing…' : 'Remove'}
                                </button>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
                <p className="px-5 py-3 text-xs text-stone-500">Products used by a recipe, plan or production order can&apos;t be removed.</p>
              </div>
            )}

            {/* Step 2: stock review */}
            {activeStep === 'step2' && (
              <div className="grid gap-px bg-stone-200 lg:grid-cols-2">
                <div className="bg-white">
                  <div className="px-5 pb-2 pt-4">
                    <h3 className={ui.panelTitle}>All raw material in stock</h3>
                    <p className={ui.panelHint}>For reference. Every batch and quantity currently in inventory.</p>
                  </div>
                  <div className="max-h-80 overflow-y-auto">
                    <table className="min-w-full">
                      <thead className={`${ui.tableHead} sticky top-0`}>
                        <tr>
                          <th className={ui.th}>Material</th>
                          <th className={ui.th}>Batch</th>
                          <th className={ui.thRight}>Quantity</th>
                        </tr>
                      </thead>
                      <tbody className={ui.tableBody}>
                        {inventoryRawItems.length === 0 ? (
                          <tr>
                            <td colSpan={3}>
                              <Empty>No raw material in stock.</Empty>
                            </td>
                          </tr>
                        ) : (
                          inventoryRawItems.map((item) => (
                            <tr key={`${item.inventory_item_id || item.id}-${item.grn_item_id || 'general'}`}>
                              <td className={ui.td}>
                                {item.code} · {item.name}
                              </td>
                              <td className={`${ui.td} text-stone-500`}>{item.batch_no || (item.grn_item_id ? `GRN item #${item.grn_item_id}` : 'General')}</td>
                              <td className={ui.tdRight}>
                                {qty(item.batch_accepted_quantity ?? item.batch_received_quantity ?? item.current_stock, 2)} {item.unit}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
                <div className="bg-white">
                  <div className="px-5 pb-2 pt-4">
                    <h3 className={ui.panelTitle}>Usable in recipes</h3>
                    <p className={ui.panelHint}>These appear in the ingredient list in step 3.</p>
                  </div>
                  <div className="max-h-80 overflow-y-auto">
                    <table className="min-w-full">
                      <thead className={`${ui.tableHead} sticky top-0`}>
                        <tr>
                          <th className={ui.th}>Material</th>
                          <th className={ui.th}>Batch</th>
                          <th className={ui.thRight}>Available</th>
                        </tr>
                      </thead>
                      <tbody className={ui.tableBody}>
                        {bomSelectableMaterials.length === 0 ? (
                          <tr>
                            <td colSpan={3}>
                              <Empty>No raw materials with stock yet.</Empty>
                            </td>
                          </tr>
                        ) : (
                          bomSelectableMaterials.map((mat) => {
                            const { inv, batch, available } = materialLabel(mat);
                            return (
                              <tr key={mat.id}>
                                <td className={ui.td}>
                                  {inv?.code || '—'} · {inv?.name || '—'}
                                </td>
                                <td className={`${ui.td} text-stone-500`}>{batch}</td>
                                <td className={ui.tdRight}>
                                  {qty(available, 2)} {inv?.unit || ''}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* Step 3: recipe */}
            {activeStep === 'step3' && (
              <div>
                <div className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="sm:col-span-2">
                    <label htmlFor="bom-product" className={ui.label}>
                      Base product <span className="text-rose-600">*</span>
                    </label>
                    <select id="bom-product" value={bomProductId} onChange={(e) => setBomProductId(Number(e.target.value))} className={ui.input}>
                      <option value={0}>Select a base product</option>
                      {products.map((product) => (
                        <option key={product.id} value={product.id}>
                          {product.code} · {product.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="bom-version" className={ui.label}>
                      Version
                    </label>
                    <input id="bom-version" value={bomVersion} onChange={(e) => setBomVersion(e.target.value)} className={ui.input} placeholder="v1" />
                  </div>
                  <div>
                    <label htmlFor="bom-batch" className={ui.label}>
                      Batch size
                    </label>
                    <input
                      id="bom-batch"
                      type="number"
                      min="0"
                      step="0.001"
                      value={bomBatchSize}
                      onChange={(e) => setBomBatchSize(e.target.value)}
                      className={ui.input}
                    />
                  </div>
                  <div className="sm:col-span-2 lg:col-span-4">
                    <label htmlFor="bom-notes" className={ui.label}>
                      Notes
                    </label>
                    <input id="bom-notes" value={bomNotes} onChange={(e) => setBomNotes(e.target.value)} className={ui.input} placeholder="Optional" />
                  </div>
                </div>

                <div className="border-t border-stone-200">
                  <div className="flex items-center justify-between px-5 pb-2 pt-4">
                    <h3 className={ui.panelTitle}>Ingredients for one batch</h3>
                    <button type="button" onClick={addBomLine} className={ui.small}>
                      + Add ingredient
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="min-w-full">
                      <thead className={ui.tableHead}>
                        <tr>
                          <th className={`${ui.th} w-8`}>#</th>
                          <th className={ui.th}>Ingredient</th>
                          <th className={`${ui.th} w-40`}>Quantity</th>
                          <th className={`${ui.th} w-28`}>Unit</th>
                          <th className={`${ui.thRight} w-24`}>
                            <span className="sr-only">Remove</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody className={ui.tableBody}>
                        {bomLines.map((line, idx) => (
                          <tr key={idx}>
                            <td className={`${ui.td} text-stone-400`}>{idx + 1}</td>
                            <td className="px-4 py-2">
                              <select
                                aria-label={`Ingredient ${idx + 1}`}
                                value={line.material_id}
                                onChange={(e) => {
                                  const materialId = Number(e.target.value);
                                  const material = bomSelectableMaterials.find((m) => m.id === materialId);
                                  const unit = material?.inventoryItem?.unit || material?.inventory_item?.unit || line.unit;
                                  updateBomLine(idx, { material_id: materialId, unit });
                                }}
                                className={ui.input}
                              >
                                <option value={0}>Select ingredient</option>
                                {bomSelectableMaterials.map((mat) => {
                                  const { inv, batch, available } = materialLabel(mat);
                                  return (
                                    <option key={mat.id} value={mat.id}>
                                      {inv?.code || '—'} · {inv?.name || '—'} ({batch}, {qty(available, 2)} {inv?.unit || ''} available)
                                    </option>
                                  );
                                })}
                              </select>
                            </td>
                            <td className="px-4 py-2">
                              <input
                                aria-label={`Quantity ${idx + 1}`}
                                type="number"
                                min="0"
                                step="0.0001"
                                value={line.quantity}
                                onChange={(e) => updateBomLine(idx, { quantity: e.target.value })}
                                className={ui.input}
                              />
                            </td>
                            <td className="px-4 py-2">
                              <input
                                aria-label={`Unit ${idx + 1}`}
                                value={line.unit}
                                onChange={(e) => updateBomLine(idx, { unit: e.target.value })}
                                className={ui.input}
                                placeholder="kg"
                              />
                            </td>
                            <td className="px-4 py-2 text-right">
                              <button type="button" disabled={bomLines.length === 1} onClick={() => removeBomLine(idx)} className={ui.danger}>
                                Remove
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
                <div className="flex justify-end border-t border-stone-200 bg-stone-50 px-5 py-3">
                  <button type="button" disabled={saving} onClick={handleCreateBom} className={ui.primary}>
                    {saving ? 'Saving…' : 'Save recipe'}
                  </button>
                </div>

                {/* Saved recipes */}
                <div className="border-t border-stone-200">
                  <div className="flex items-center justify-between px-5 py-3">
                    <h3 className={ui.panelTitle}>Saved recipes</h3>
                    <span className="text-xs text-stone-500">{boms.length} total</span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="min-w-full">
                      <thead className={ui.tableHead}>
                        <tr>
                          <th className={ui.th}>Product</th>
                          <th className={ui.th}>Version</th>
                          <th className={ui.thRight}>Batch size</th>
                          <th className={ui.thRight}>Ingredients</th>
                          <th className={ui.th}>Used</th>
                          <th className={ui.thRight}>
                            <span className="sr-only">Actions</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody className={ui.tableBody}>
                        {boms.length === 0 ? (
                          <tr>
                            <td colSpan={6}>
                              <Empty>No recipes saved yet.</Empty>
                            </td>
                          </tr>
                        ) : (
                          boms.map((bom) => {
                            const runs = Number(bom.production_orders_count || 0);
                            const plans = Number(bom.plans_count || 0);
                            return (
                              <tr key={bom.id} className={ui.row}>
                                <td className={ui.td}>
                                  <span className="font-medium text-stone-900">{bom.product?.name || '—'}</span>
                                  <span className="ml-2 text-xs text-stone-400">{bom.product?.code}</span>
                                </td>
                                <td className={ui.td}>{bom.version}</td>
                                <td className={ui.tdRight}>
                                  {qty(bom.batch_size)} {bom.product?.unit || ''}
                                </td>
                                <td className={ui.tdRight}>{bom.items?.length || 0}</td>
                                <td className={`${ui.td} text-xs text-stone-500`}>
                                  {runs > 0 ? `${runs} production run${runs === 1 ? '' : 's'}` : plans > 0 ? `${plans} plan${plans === 1 ? '' : 's'}` : 'Not yet'}
                                </td>
                                <td className={`${ui.td} whitespace-nowrap text-right`}>
                                  <div className="inline-flex gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSelectedBomId(bom.id);
                                        setCalculation(null);
                                        setActiveStep('step4');
                                      }}
                                      className={ui.small}
                                    >
                                      View
                                    </button>
                                    <button type="button" onClick={() => setRecipeToDelete(bom)} disabled={deletingRecipeId === bom.id} className={ui.danger}>
                                      {deletingRecipeId === bom.id ? 'Deleting…' : 'Delete'}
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
                </div>
              </div>
            )}

            {/* Step 4 and 5 share the recipe picker */}
            {(activeStep === 'step4' || activeStep === 'step5') && (
              <div className="border-b border-stone-200 p-5">
                <label htmlFor="bom-select" className={ui.label}>
                  Recipe
                </label>
                <select
                  id="bom-select"
                  value={selectedBomId}
                  onChange={(e) => {
                    setSelectedBomId(Number(e.target.value));
                    setCalculation(null);
                  }}
                  className={`${ui.input} max-w-xl`}
                >
                  <option value={0}>{boms.length === 0 ? 'No recipes yet' : 'Select a recipe'}</option>
                  {boms.map((bom) => (
                    <option key={bom.id} value={bom.id}>
                      {bom.product?.code || '—'} · {bom.product?.name || '—'} · {bom.version} (batch {qty(bom.batch_size)})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Step 4: review */}
            {activeStep === 'step4' && (
              <div className="overflow-x-auto">
                <table className="min-w-full">
                  <thead className={ui.tableHead}>
                    <tr>
                      <th className={ui.th}>Ingredient</th>
                      <th className={ui.thRight}>Quantity per batch</th>
                    </tr>
                  </thead>
                  <tbody className={ui.tableBody}>
                    {!selectedBom ? (
                      <tr>
                        <td colSpan={2}>
                          <Empty>Select a recipe to see its ingredients.</Empty>
                        </td>
                      </tr>
                    ) : selectedBomItems.length === 0 ? (
                      <tr>
                        <td colSpan={2}>
                          <Empty>This recipe has no ingredients.</Empty>
                        </td>
                      </tr>
                    ) : (
                      selectedBomItems.map((item) => {
                        const material = item.material || rawMaterials.find((mat) => mat.id === Number(item.material_id));
                        const inv = material?.inventoryItem || material?.inventory_item;
                        return (
                          <tr key={item.id}>
                            <td className={ui.td}>
                              {inv?.code || `MAT-${item.material_id}`} · {inv?.name || 'Unknown material'}
                            </td>
                            <td className={ui.tdRight}>
                              {qty(item.quantity, 4)} {item.unit || inv?.unit || ''}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
                {selectedBom?.notes && <p className="px-5 py-3 text-xs text-stone-500">Notes: {selectedBom.notes}</p>}
                {selectedBom && (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 bg-stone-50 px-5 py-3">
                    <p className="text-xs text-stone-500">
                      {Number(selectedBom.production_orders_count || 0) > 0
                        ? `Used for ${selectedBom.production_orders_count} production run${selectedBom.production_orders_count === 1 ? '' : 's'}.`
                        : Number(selectedBom.plans_count || 0) > 0
                          ? `Named on ${selectedBom.plans_count} plan${selectedBom.plans_count === 1 ? '' : 's'}.`
                          : 'Not used in production yet.'}
                    </p>
                    <button type="button" onClick={() => setRecipeToDelete(selectedBom)} className={ui.danger}>
                      Delete recipe
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Step 5: calculator */}
            {activeStep === 'step5' && (
              <div>
                <div className="flex flex-wrap items-end gap-3 p-5">
                  <div className="w-full max-w-xs">
                    <label htmlFor="bom-qty" className={ui.label}>
                      Quantity to produce
                    </label>
                    <input id="bom-qty" type="number" min="0" step="0.001" value={productionQty} onChange={(e) => {
                        setProductionQty(e.target.value);
                        setCalculation(null);
                      }}
                      className={ui.input}
                    />
                  </div>
                  <button type="button" onClick={handleCalculateRequirements} className={ui.secondary}>
                    Calculate materials
                  </button>
                </div>

                {calculation && (
                  <>
                    <div className="flex flex-wrap items-center gap-x-6 gap-y-1 border-t border-stone-200 bg-stone-50 px-5 py-2 text-xs text-stone-600">
                      <span>
                        For <span className="font-medium tabular-nums text-stone-900">{qty(calculation.production_quantity)}</span> units
                      </span>
                      <span>
                        Batch size <span className="font-medium tabular-nums text-stone-900">{qty(calculation.batch_size)}</span>
                      </span>
                      <span>
                        Batches needed <span className="font-medium tabular-nums text-stone-900">{qty(calculation.multiplier, 4)}</span>
                      </span>
                      <span className={hasShortage ? 'font-medium text-rose-700' : 'font-medium text-emerald-700'}>
                        {hasShortage ? 'Some materials are short' : 'Enough material for this run'}
                      </span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="min-w-full">
                        <thead className={ui.tableHead}>
                          <tr>
                            <th className={ui.th}>Material</th>
                            <th className={ui.thRight}>Needed</th>
                            <th className={ui.thRight}>In stock</th>
                            <th className={ui.thRight}>Short by</th>
                          </tr>
                        </thead>
                        <tbody className={ui.tableBody}>
                          {calculation.requirements.map((row) => {
                            const short = Number(row.shortage) > 0;
                            return (
                              <tr key={row.material_id} className={short ? 'bg-rose-50/50' : ''}>
                                <td className={ui.td}>
                                  {row.material_code} · {row.material_name}
                                </td>
                                <td className={ui.tdRight}>
                                  {qty(row.required_quantity, 4)} {row.unit}
                                </td>
                                <td className={ui.tdRight}>
                                  {qty(row.available_stock, 2)} {row.unit}
                                </td>
                                <td className={`${ui.tdRight} ${short ? 'font-medium text-rose-700' : 'text-stone-400'}`}>
                                  {short ? `${qty(row.shortage, 4)} ${row.unit}` : '—'}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 bg-stone-50 px-5 py-3">
                      <p className="text-xs text-stone-500">Starting takes these materials out of stock.</p>
                      <button type="button" disabled={startingProduction || hasShortage} onClick={handleStartProduction} className={ui.primary}>
                        {startingProduction ? 'Starting…' : hasShortage ? 'Short of materials' : 'Start production'}
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            {!widgetControlsLocked && (
              <div className="flex justify-end border-t border-stone-200 px-5 py-2">
                <button type="button" onClick={() => stageWidgetVisibilityChange('production-bom-step-panels', false)} className="text-xs text-stone-400 hover:text-stone-700">
                  Hide this panel
                </button>
              </div>
            )}
          </section>
        )}
      </main>

      {isWidgetVisible('production-bom-delete-modal') && confirmDeleteOpen && productPendingDelete && (
        <div className={ui.overlay} role="alertdialog" aria-modal="true" aria-labelledby="bom-delete-title">
          <div className={`${ui.modal} max-w-md`}>
            <div className="px-5 py-5">
              <h3 id="bom-delete-title" className="text-base font-semibold">
                Remove {productPendingDelete.name}?
              </h3>
              <p className="mt-2 text-sm text-stone-600">
                The base product {productPendingDelete.code} will be deleted. This can&apos;t be undone.
              </p>
            </div>
            <div className={ui.modalFoot}>
              <button type="button" onClick={closeDeleteProductConfirm} className={ui.secondary}>
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteProduct}
                disabled={deletingProductId === productPendingDelete.id}
                className="inline-flex items-center justify-center rounded-md bg-rose-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-rose-800 disabled:opacity-50"
              >
                {deletingProductId === productPendingDelete.id ? 'Removing…' : 'Remove product'}
              </button>
            </div>
          </div>
        </div>
      )}

      {viewingProduct && (
        <ProductDetailsModal
          product={viewingProduct}
          recipes={boms}
          materials={rawMaterials}
          onClose={() => setViewingProduct(null)}
          onNewRecipe={() => {
            setBomProductId(viewingProduct.id);
            setActiveStep('step3');
            setViewingProduct(null);
          }}
          onCalculate={(recipeId) => {
            setSelectedBomId(recipeId);
            setCalculation(null);
            setActiveStep('step5');
            setViewingProduct(null);
          }}
          onRemove={() => {
            const p = viewingProduct;
            setViewingProduct(null);
            openDeleteProductConfirm(p);
          }}
          onDeleteRecipe={(id) => {
            const r = boms.find((b) => b.id === id);
            if (r) setRecipeToDelete(r);
          }}
        />
      )}

      {recipeToDelete && (
        <div className={`${ui.overlay} z-[70]`} role="alertdialog" aria-modal="true" aria-labelledby="recipe-delete-title">
          <div className={`${ui.modal} max-w-md`}>
            <div className="px-5 py-5">
              <h3 id="recipe-delete-title" className="text-base font-semibold">
                Delete {recipeToDelete.product?.name || 'this product'} version {recipeToDelete.version}?
              </h3>
              {Number(recipeToDelete.production_orders_count || 0) > 0 ? (
                <p className="mt-2 text-sm text-stone-600">
                  It will be removed from your recipes and can&apos;t be picked for new plans. It was used for {recipeToDelete.production_orders_count} production run
                  {recipeToDelete.production_orders_count === 1 ? '' : 's'}, so those records keep showing the ingredients they were made with.
                </p>
              ) : (
                <p className="mt-2 text-sm text-stone-600">
                  The recipe and its {recipeToDelete.items?.length || 0} ingredient{(recipeToDelete.items?.length || 0) === 1 ? '' : 's'} will be deleted. This can&apos;t be undone.
                </p>
              )}
              {Number(recipeToDelete.plans_count || 0) > 0 && Number(recipeToDelete.production_orders_count || 0) === 0 && (
                <p className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  {recipeToDelete.plans_count} plan{recipeToDelete.plans_count === 1 ? ' names' : 's name'} this recipe. {recipeToDelete.plans_count === 1 ? 'It' : 'They'} will use the newest recipe for the product instead.
                </p>
              )}
            </div>
            <div className={ui.modalFoot}>
              <button type="button" onClick={() => setRecipeToDelete(null)} disabled={deletingRecipeId !== null} className={ui.secondary}>
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleDeleteRecipe(recipeToDelete)}
                disabled={deletingRecipeId !== null}
                className="inline-flex items-center justify-center rounded-md bg-rose-700 px-4 py-2 text-sm font-medium text-white hover:bg-rose-800 disabled:opacity-50"
              >
                {deletingRecipeId === recipeToDelete.id ? 'Deleting…' : 'Delete recipe'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ResultModal
        success={message}
        error={errorMessage}
        onClose={() => {
          setMessage('');
          setErrorMessage('');
        }}
      />

      {showSuperAdminConfirmModal && (
        <SuperAdminModal
          mode={superAdminModalMode}
          email={superAdminEmail}
          password={superAdminPassword}
          onEmail={setSuperAdminEmail}
          onPassword={setSuperAdminPassword}
          loading={superAdminConfirmLoading}
          hiddenItems={productionBomWidgetItems.filter((item) => widgetVisibility[item.id] === false)}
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
