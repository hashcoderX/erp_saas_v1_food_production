'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import axios from '@/lib/http';

interface InventoryItem {
  id: number;
  inventory_item_id?: number;
  grn_item_id?: number | null;
  name: string;
  code: string;
  description: string;
  type: 'raw_material' | 'finished_good';
  category: string;
  unit: string;
  current_stock: number;
  minimum_stock: number;
  maximum_stock: number;
  unit_price: number;
  purchase_price?: number | null;
  sell_price?: number | null;
  batch_no?: string | null;
  batch_purchase_price?: number | null;
  batch_received_quantity?: number | null;
  batch_accepted_quantity?: number | null;
  batch_rejected_quantity?: number | null;
  batch_received_date?: string | null;
  batch_quality_status?: 'pending' | 'accepted' | 'rejected' | 'partial' | null;
  supplier_name: string | null;
  supplier_id: number | null;
  location: string;
  expiry_date: string | null;
  status: 'active' | 'inactive';
  additional_info?: {
    is_packaging_material?: boolean;
    isPackagingMaterial?: boolean;
    store_tag?: string;
    stock_source?: string;
    last_batch_no?: string;
    last_packaging_batch_id?: number;
    last_label_code?: string;
    last_barcode_value?: string;
    last_qr_value?: string;
    last_synced_at?: string;
    last_batch_unit_price?: number;
    last_batch_expiry_date?: string;
    lastPackagingBatchId?: number;
    lastBatchNo?: string;
    lastLabelCode?: string;
    lastBarcodeValue?: string;
    lastQrValue?: string;
    lastSyncedAt?: string;
  };
  supplier?: {
    id: number;
    name: string;
  };
  created_at: string;
  updated_at: string;
}

interface SupplierOption {
  id: number;
  name: string;
}

type SuperAdminModalMode = 'apply' | 'restore' | 'unlock';
type WidgetVisibilityChange = { widget_key: string; is_visible: boolean };

const stockInventoryWidgetItems = [
  { id: 'stock-inventory-hero-card', name: 'Stock Inventory Hero Card' },
  { id: 'stock-inventory-add-button', name: 'Stock Inventory Add Button' },
  { id: 'stock-inventory-tabs-card', name: 'Stock Inventory Tabs Card' },
  { id: 'stock-inventory-tab-raw-button', name: 'Stock Inventory Raw Tab Button' },
  { id: 'stock-inventory-tab-finished-button', name: 'Stock Inventory Finished Tab Button' },
  { id: 'stock-inventory-filter-reset-button', name: 'Stock Inventory Filter Reset Button' },
  { id: 'stock-inventory-empty-add-button', name: 'Stock Inventory Empty Add Button' },
  { id: 'stock-inventory-pagination-previous-button', name: 'Stock Inventory Pagination Previous Button' },
  { id: 'stock-inventory-pagination-next-button', name: 'Stock Inventory Pagination Next Button' },
  { id: 'stock-inventory-row-edit-button', name: 'Stock Inventory Row Edit Button' },
  { id: 'stock-inventory-row-delete-button', name: 'Stock Inventory Row Delete Button' },
  { id: 'stock-inventory-table-headings', name: 'Stock Inventory Table Headings' },
  { id: 'stock-inventory-column-item', name: 'Stock Inventory Item Column' },
  { id: 'stock-inventory-column-stock', name: 'Stock Inventory Stock Column' },
  { id: 'stock-inventory-column-batch', name: 'Stock Inventory Batch Column' },
  { id: 'stock-inventory-column-price', name: 'Stock Inventory Price Column' },
  { id: 'stock-inventory-column-status', name: 'Stock Inventory Status Column' },
  { id: 'stock-inventory-column-actions', name: 'Stock Inventory Actions Column' },
  { id: 'stock-inventory-item-details-modal-pane', name: 'Stock Inventory Item Details Modal Pane' },
  { id: 'stock-inventory-form-modal-pane', name: 'Stock Inventory Form Modal Pane' },
];

export default function Inventory() {
  const [token, setToken] = useState('');
  const [activeTab, setActiveTab] = useState<'raw_material' | 'finished_good'>('raw_material');
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [suppliers, setSuppliers] = useState<SupplierOption[]>([]);
  const [formData, setFormData] = useState({
    name: '',
    code: '',
    description: '',
    type: 'raw_material' as 'raw_material' | 'finished_good',
    category: '',
    unit: '',
    current_stock: 0,
    minimum_stock: 0,
    maximum_stock: 0,
    unit_price: 0,
    sell_price: '',
    supplier_name: '',
    supplier_id: '',
    location: '',
    expiry_date: '',
    status: 'active' as 'active' | 'inactive'
  });
  const [skuManuallyEdited, setSkuManuallyEdited] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<number | null>(null);
  const [selectedItemDetails, setSelectedItemDetails] = useState<InventoryItem | null>(null);
  const [showItemDetailsModal, setShowItemDetailsModal] = useState(false);
  const [itemFilterQuery, setItemFilterQuery] = useState('');
  const [stockFilter, setStockFilter] = useState<'all' | 'in_stock' | 'low_stock' | 'out_stock'>('all');
  const [recordStatusFilter, setRecordStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [rawQualityFilter, setRawQualityFilter] = useState<'all' | 'pending' | 'accepted' | 'rejected' | 'partial'>('all');
  const [rawPackagingFilter, setRawPackagingFilter] = useState<'all' | 'packaging' | 'non_packaging'>('all');
  const [tablePage, setTablePage] = useState(1);
  const [tablePageSize, setTablePageSize] = useState(10);
  const [dbCategorySuggestions, setDbCategorySuggestions] = useState<string[]>([]);
  const [savingCategory, setSavingCategory] = useState(false);
  const [packagingMarkingId, setPackagingMarkingId] = useState<number | null>(null);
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
  const hiddenWidgetCount = stockInventoryWidgetItems.filter((item) => widgetVisibility[item.id] === false).length;

  const toSafeNumber = (value: unknown): number => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  };

  const resolveItemPrice = (item: Partial<InventoryItem> | null | undefined): number => {
    if (!item) return 0;
    const unitPrice = toSafeNumber(item.unit_price);
    const purchasePrice = toSafeNumber(item.purchase_price);
    const sellPrice = toSafeNumber(item.sell_price);

    if (unitPrice > 0) return unitPrice;
    if (purchasePrice > 0) return purchasePrice;
    if (sellPrice > 0) return sellPrice;
    return unitPrice || purchasePrice || sellPrice || 0;
  };

  const suggestedCategories = useMemo(() => {
    const fromItems = items
      .map((item) => String(item.category || '').trim())
      .filter((category) => category.length > 0);

    const merged = [...fromItems, ...dbCategorySuggestions];
    return Array.from(new Set(merged.map((value) => value.toLowerCase())))
      .map((lowerValue) => merged.find((value) => value.toLowerCase() === lowerValue) || lowerValue)
      .sort((a, b) => a.localeCompare(b));
  }, [items, dbCategorySuggestions]);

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
      fetchItems();
      fetchCategorySuggestions();
      fetchWidgetVisibility(token);
    }
  }, [token, activeTab]);

  useEffect(() => {
    setItemFilterQuery('');
    setStockFilter('all');
    setRecordStatusFilter('all');
    setRawQualityFilter('all');
    setRawPackagingFilter('all');
    setTablePage(1);
  }, [activeTab]);

  const fetchSuppliers = async () => {
    try {
      const response = await axios.get('/api/stock/suppliers', {
        headers: { Authorization: `Bearer ${token}` },
        params: { per_page: 1000 }
      });

      if (response.data.success) {
        setSuppliers(response.data.data.data || []);
      }
    } catch (error) {
      console.error('Error fetching suppliers:', error);
    }
  };

  const fetchItems = async () => {
    try {
      setLoading(true);
      const response = await axios.get('/api/stock/inventory', {
        headers: { Authorization: `Bearer ${token}` },
        params: { type: activeTab, per_page: 100, batch_view: activeTab === 'raw_material' }
      });

      if (response.data.success) {
        const itemsData = response.data.data.data || [];
        const formattedItems = itemsData.map((item: Record<string, unknown>) => ({
          ...item,
          current_stock: toSafeNumber(item.current_stock),
          minimum_stock: toSafeNumber(item.minimum_stock),
          maximum_stock: toSafeNumber(item.maximum_stock),
          purchase_price: toSafeNumber(item.purchase_price),
          sell_price: toSafeNumber(item.sell_price),
          batch_purchase_price: item.batch_purchase_price !== undefined && item.batch_purchase_price !== null
            ? toSafeNumber(item.batch_purchase_price)
            : null,
          batch_received_quantity: item.batch_received_quantity !== undefined && item.batch_received_quantity !== null
            ? toSafeNumber(item.batch_received_quantity)
            : null,
          batch_accepted_quantity: item.batch_accepted_quantity !== undefined && item.batch_accepted_quantity !== null
            ? toSafeNumber(item.batch_accepted_quantity)
            : null,
          batch_rejected_quantity: item.batch_rejected_quantity !== undefined && item.batch_rejected_quantity !== null
            ? toSafeNumber(item.batch_rejected_quantity)
            : null,
          unit_price: resolveItemPrice(item),
        }));
        setItems(formattedItems);
      } else {
        setItems([]);
      }
    } catch (error) {
      console.error('Error fetching inventory items:', error);
      // Mock data for development
      const mockItems: InventoryItem[] = activeTab === 'raw_material' ? [
        {
          id: 1,
          name: 'Steel Rods',
          code: 'STL-001',
          description: 'High-quality steel rods for construction',
          type: 'raw_material',
          category: 'Metals',
          unit: 'kg',
          current_stock: 500,
          minimum_stock: 100,
          maximum_stock: 1000,
          unit_price: 250.00,
          supplier_name: 'ABC Supplies Ltd',
          supplier_id: 1,
          location: 'Warehouse A - Section 1',
          expiry_date: null,
          status: 'active',
          created_at: '2024-01-15T10:00:00Z',
          updated_at: '2024-01-15T10:00:00Z'
        },
        {
          id: 2,
          name: 'Cement Bags',
          code: 'CMT-001',
          description: 'Portland cement 50kg bags',
          type: 'raw_material',
          category: 'Construction Materials',
          unit: 'bags',
          current_stock: 200,
          minimum_stock: 50,
          maximum_stock: 500,
          unit_price: 850.00,
          supplier_name: 'Global Traders Inc',
          supplier_id: 2,
          location: 'Warehouse B - Section 2',
          expiry_date: null,
          status: 'active',
          created_at: '2024-01-20T14:30:00Z',
          updated_at: '2024-01-20T14:30:00Z'
        }
      ] : [
        {
          id: 3,
          name: 'Steel Door Frame',
          code: 'SDF-001',
          description: 'Pre-fabricated steel door frame',
          type: 'finished_good',
          category: 'Door Systems',
          unit: 'pieces',
          current_stock: 25,
          minimum_stock: 10,
          maximum_stock: 100,
          unit_price: 2500.00,
          supplier_name: null,
          supplier_id: null,
          location: 'Finished Goods Warehouse - Section A',
          expiry_date: null,
          status: 'active',
          created_at: '2024-01-25T09:00:00Z',
          updated_at: '2024-01-25T09:00:00Z'
        }
      ];
      setItems(mockItems);
    } finally {
      setLoading(false);
    }
  };

  const fetchCategorySuggestions = async () => {
    try {
      const response = await axios.get('/api/stock/inventory-categories', {
        headers: { Authorization: `Bearer ${token}` },
        params: { type: activeTab, status: 'active' },
      });

      if (response.data?.success) {
        const categories = Array.isArray(response.data.data) ? response.data.data : [];
        setDbCategorySuggestions(
          categories
            .map((category: { name?: string }) => String(category?.name || '').trim())
            .filter((name: string) => name.length > 0)
        );
      }
    } catch (error) {
      console.error('Error fetching inventory categories:', error);
    }
  };

  const addCategorySuggestion = async () => {
    const normalized = formData.category.trim().replace(/\s+/g, ' ');

    if (!normalized) {
      alert('Type a category name first.');
      return;
    }

    try {
      setSavingCategory(true);
      const response = await axios.post('/api/stock/inventory-categories', {
        name: normalized,
        type: activeTab,
        status: 'active',
      }, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!response.data?.success) {
        throw new Error(response.data?.message || 'Failed to save category.');
      }

      const savedName = String(response.data?.data?.name || normalized).trim();
      setFormData((prev) => ({ ...prev, category: savedName }));
      setDbCategorySuggestions((prev) => {
        if (prev.some((item) => item.toLowerCase() === savedName.toLowerCase())) return prev;
        return [...prev, savedName];
      });
      alert('Category saved successfully.');
    } catch (error: unknown) {
      console.error('Error saving category:', error);
      const apiError = error as { response?: { data?: { errors?: Record<string, string[]>; message?: string } }; message?: string };
      const firstError = Object.values(apiError.response?.data?.errors || {})?.[0] as string[] | undefined;
      alert(firstError?.[0] || apiError.response?.data?.message || apiError.message || 'Failed to save category.');
    } finally {
      setSavingCategory(false);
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
    const hiddenKeys = stockInventoryWidgetItems.map((item) => item.id).filter((key) => widgetVisibility[key] === false);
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
    const fallbackWidgetKey = stockInventoryWidgetItems[0]?.id || 'stock-inventory-hero-card';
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
    if (!formData.name.trim() || !formData.code.trim()) return;

    try {
      setSaving(true);
      const submitData = {
        ...formData,
        type: activeTab,
        supplier_id: formData.supplier_id ? Number(formData.supplier_id) : null,
        sell_price: formData.sell_price.trim() === '' ? null : Number(formData.sell_price)
      };

      if (editingItem) {
        const response = await axios.put(`/api/stock/inventory/${editingItem.id}`, submitData, {
          headers: { Authorization: `Bearer ${token}` }
        });

        if (response.data.success) {
          setItems(prev => prev.map(item =>
            item.id === editingItem.id
              ? {
                  ...response.data.data,
                  current_stock: toSafeNumber(response.data.data.current_stock),
                  minimum_stock: toSafeNumber(response.data.data.minimum_stock),
                  maximum_stock: toSafeNumber(response.data.data.maximum_stock),
                  purchase_price: toSafeNumber(response.data.data.purchase_price),
                  sell_price: toSafeNumber(response.data.data.sell_price),
                  unit_price: resolveItemPrice(response.data.data),
                }
              : item
          ));
        } else {
          throw new Error(response.data.message || 'Failed to update item');
        }
      } else {
        const response = await axios.post('/api/stock/inventory', submitData, {
          headers: { Authorization: `Bearer ${token}` }
        });

        if (response.data.success) {
          setItems(prev => [
            ...prev,
            {
              ...response.data.data,
              current_stock: toSafeNumber(response.data.data.current_stock),
              minimum_stock: toSafeNumber(response.data.data.minimum_stock),
              maximum_stock: toSafeNumber(response.data.data.maximum_stock),
              purchase_price: toSafeNumber(response.data.data.purchase_price),
              sell_price: toSafeNumber(response.data.data.sell_price),
              unit_price: resolveItemPrice(response.data.data),
            },
          ]);
        } else {
          throw new Error(response.data.message || 'Failed to create item');
        }
      }

      setShowModal(false);
      setEditingItem(null);
      resetForm();
    } catch (error: unknown) {
      console.error('Error saving item:', error);
      const apiError = error as { response?: { data?: { message?: string } }; message?: string };
      alert(apiError.response?.data?.message || apiError.message || 'Failed to save item');
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (item: InventoryItem) => {
    setEditingItem(item);
    setFormData({
      name: item.name,
      code: item.code,
      description: item.description || '',
      type: item.type,
      category: item.category || '',
      unit: item.unit,
      current_stock: item.current_stock,
      minimum_stock: item.minimum_stock,
      maximum_stock: item.maximum_stock || 0,
      unit_price: item.unit_price,
      sell_price: item.sell_price === null || item.sell_price === undefined ? '' : String(item.sell_price),
      supplier_name: item.supplier_name || '',
      supplier_id: item.supplier_id?.toString() || '',
      location: item.location || '',
      expiry_date: item.expiry_date ? item.expiry_date.split('T')[0] : '',
      status: item.status
    });
    setShowModal(true);
  };

  const openItemDetails = (item: InventoryItem) => {
    setSelectedItemDetails(item);
    setShowItemDetailsModal(true);
  };

  const handleDelete = async (id: number) => {
    try {
      const response = await axios.delete(`/api/stock/inventory/${id}`, {
        headers: { Authorization: `Bearer ${token}` }
      });

      if (response.data.success) {
        setItems(prev => prev.filter(item => item.id !== id));
        setDeleteConfirm(null);
      } else {
        throw new Error(response.data.message || 'Failed to delete item');
      }
    } catch (error: unknown) {
      console.error('Error deleting item:', error);
      const apiError = error as { response?: { data?: { message?: string } }; message?: string };
      alert(apiError.response?.data?.message || apiError.message || 'Failed to delete item');
    }
  };

  const resetForm = () => {
    setSkuManuallyEdited(false);
    setFormData({
      name: '',
      code: '',
      description: '',
      type: activeTab,
      category: '',
      unit: '',
      current_stock: 0,
      minimum_stock: 0,
      maximum_stock: 0,
      unit_price: 0,
      sell_price: '',
      supplier_name: '',
      supplier_id: '',
      location: '',
      expiry_date: '',
      status: 'active'
    });
  };

  const openAddModal = () => {
    setEditingItem(null);
    setSkuManuallyEdited(false);
    resetForm();
    setShowModal(true);
  };

  const generateSkuCode = (name: string, type: 'raw_material' | 'finished_good') => {
    const prefix = type === 'raw_material' ? 'RM' : 'FG';
    const cleanedName = String(name || '').toUpperCase().replace(/[^A-Z0-9 ]+/g, ' ').trim();
    const words = cleanedName.split(/\s+/).filter(Boolean);
    const core = cleanedName
      ? words.length > 1
        ? words.slice(0, 3).map((word) => word.slice(0, 2)).join('')
        : cleanedName.replace(/\s+/g, '').slice(0, 6)
      : 'ITEM';

    const normalizedCore = core.replace(/[^A-Z0-9]/g, '') || 'ITEM';
    const escapedCore = normalizedCore.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(`^${prefix}-${escapedCore}-(\\d{3})$`);

    const nextSerial = (items || [])
      .map((item) => {
        const match = String(item.code || '').toUpperCase().match(pattern);
        return match ? Number(match[1]) : 0;
      })
      .reduce((max, current) => Math.max(max, current), 0) + 1;

    const paddedSerial = String(nextSerial).padStart(3, '0');
    return `${prefix}-${normalizedCore}-${paddedSerial}`;
  };

  useEffect(() => {
    if (!showModal || editingItem || skuManuallyEdited) return;

    const autoCode = generateSkuCode(formData.name, activeTab);
    setFormData((prev) => {
      if (prev.code === autoCode) return prev;
      return { ...prev, code: autoCode };
    });
  }, [formData.name, activeTab, showModal, editingItem, skuManuallyEdited, items]);

  const getStockStatus = (item: InventoryItem) => {
    if (item.current_stock <= 0) return { status: 'Out of Stock', color: 'bg-red-100 text-red-800' };
    if (item.current_stock <= item.minimum_stock) return { status: 'Low Stock', color: 'bg-yellow-100 text-yellow-800' };
    if (item.maximum_stock && item.current_stock > item.maximum_stock) return { status: 'Overstocked', color: 'bg-blue-100 text-blue-800' };
    return { status: 'In Stock', color: 'bg-green-100 text-green-800' };
  };

  const resolveAdditionalInfo = (item: InventoryItem): Record<string, unknown> => {
    const info = item.additional_info;
    if (!info) return {};

    if (typeof info === 'string') {
      try {
        return JSON.parse(info);
      } catch {
        return {};
      }
    }

    return info as Record<string, unknown>;
  };

  const isPackagingMaterialItem = (item: InventoryItem): boolean => {
    if (item.type !== 'raw_material') return false;
    const info = resolveAdditionalInfo(item);
    const marker = info.is_packaging_material ?? info.isPackagingMaterial;
    if (typeof marker === 'boolean') return marker;
    return String(item.category || '').toLowerCase().includes('packaging');
  };

  const togglePackagingMaterial = async (item: InventoryItem, markAsPackaging: boolean) => {
    if (!token || item.type !== 'raw_material') return;

    const baseItemId = Number(item.inventory_item_id || item.id || 0);
    if (!baseItemId) return;

    try {
      setPackagingMarkingId(baseItemId);
      const info = resolveAdditionalInfo(item);
      const nextAdditionalInfo = {
        ...info,
        is_packaging_material: markAsPackaging,
      };

      await axios.put(`/api/stock/inventory/${baseItemId}`, {
        name: item.name,
        code: item.code,
        description: item.description || '',
        type: 'raw_material',
        category: item.category || '',
        unit: item.unit,
        current_stock: toSafeNumber(item.current_stock),
        minimum_stock: toSafeNumber(item.minimum_stock),
        maximum_stock: toSafeNumber(item.maximum_stock),
        unit_price: resolveItemPrice(item),
        sell_price: item.sell_price ?? null,
        supplier_name: item.supplier_name || '',
        supplier_id: item.supplier_id ?? null,
        location: item.location || '',
        expiry_date: item.expiry_date || null,
        status: item.status || 'active',
        additional_info: nextAdditionalInfo,
      }, {
        headers: { Authorization: `Bearer ${token}` }
      });

      await fetchItems();
    } catch (error) {
      console.error('Error updating packaging material marker:', error);
      alert('Failed to update packaging marker for this item.');
    } finally {
      setPackagingMarkingId(null);
    }
  };

  const modalLabelClass = 'block text-xs font-semibold text-stone-600';
  const modalInputClass = 'mt-1.5 block w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2.5 text-sm text-stone-900 shadow-sm transition-all duration-200 placeholder:text-stone-400 focus:border-stone-500 focus:ring-4 focus:ring-emerald-600/20 focus:outline-none';
  const modalSelectClass = 'mt-1.5 block w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2.5 text-sm text-stone-900 shadow-sm transition-all duration-200 focus:border-stone-500 focus:ring-4 focus:ring-emerald-600/20 focus:outline-none';
  const modalTextareaClass = 'mt-1.5 block w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2.5 text-sm text-stone-900 shadow-sm transition-all duration-200 placeholder:text-stone-400 focus:border-stone-500 focus:ring-4 focus:ring-emerald-600/20 focus:outline-none';
  const uniqueStockItems = activeTab === 'raw_material'
    ? Array.from(new Map(items.map((item) => [item.inventory_item_id || item.id, item])).values())
    : items;
  const visibleItems = items.filter((item) => {
    if (activeTab === 'raw_material') {
      const batchQty = toSafeNumber(item.batch_accepted_quantity ?? item.batch_received_quantity ?? 0);
      return batchQty > 0;
    }

    return toSafeNumber(item.current_stock) > 0;
  });
  const filteredVisibleItems = useMemo(() => {
    const query = itemFilterQuery.trim().toLowerCase();

    return visibleItems.filter((item) => {
      if (query) {
        const inName = String(item.name || '').toLowerCase().includes(query);
        const inCode = String(item.code || '').toLowerCase().includes(query);
        const inCategory = String(item.category || '').toLowerCase().includes(query);
        if (!inName && !inCode && !inCategory) return false;
      }

      if (recordStatusFilter !== 'all' && item.status !== recordStatusFilter) {
        return false;
      }

      const stockStatus = getStockStatus(item).status;
      if (stockFilter === 'in_stock' && stockStatus !== 'In Stock') return false;
      if (stockFilter === 'low_stock' && stockStatus !== 'Low Stock') return false;
      if (stockFilter === 'out_stock' && stockStatus !== 'Out of Stock') return false;

      if (activeTab === 'raw_material' && rawQualityFilter !== 'all') {
        if ((item.batch_quality_status || 'pending') !== rawQualityFilter) {
          return false;
        }
      }

      if (activeTab === 'raw_material' && rawPackagingFilter !== 'all') {
        const isPackaging = isPackagingMaterialItem(item);
        if (rawPackagingFilter === 'packaging' && !isPackaging) return false;
        if (rawPackagingFilter === 'non_packaging' && isPackaging) return false;
      }

      return true;
    });
  }, [visibleItems, itemFilterQuery, recordStatusFilter, stockFilter, activeTab, rawQualityFilter, rawPackagingFilter]);
  const totalTablePages = Math.max(1, Math.ceil(filteredVisibleItems.length / tablePageSize));
  const safeTablePage = Math.min(tablePage, totalTablePages);
  const tableStartIndex = (safeTablePage - 1) * tablePageSize;
  const tableEndIndex = Math.min(tableStartIndex + tablePageSize, filteredVisibleItems.length);
  const paginatedVisibleItems = useMemo(
    () => filteredVisibleItems.slice(tableStartIndex, tableEndIndex),
    [filteredVisibleItems, tableStartIndex, tableEndIndex]
  );
  const totalStockValue = items.reduce((sum, item) => sum + (item.current_stock * resolveItemPrice(item)), 0);
  const lowStockItems = uniqueStockItems.filter(item => item.current_stock <= item.minimum_stock).length;
  const inStockItems = uniqueStockItems.filter(item => item.current_stock > item.minimum_stock).length;

  useEffect(() => {
    setTablePage(1);
  }, [itemFilterQuery, stockFilter, recordStatusFilter, rawQualityFilter, rawPackagingFilter]);

  useEffect(() => {
    if (tablePage > totalTablePages) {
      setTablePage(totalTablePages);
    }
  }, [tablePage, totalTablePages]);

  if (!token) {
    return (
      <div className="min-h-screen bg-stone-50 flex items-center justify-center">
        <PageSkeleton />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      {isWidgetVisible('stock-inventory-hero-card') && <div className="page-enter space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-stone-900">Inventory Management</h2>
            <p className="mt-0.5 max-w-2xl text-sm text-stone-500">Manage raw materials and finished goods with richer visibility, cleaner records, and faster item-level decisions.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isWidgetVisible('stock-inventory-add-button') && <button
              onClick={openAddModal}
              className="inline-flex items-center rounded-md bg-stone-900 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-stone-700"
            >
              <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
              Add Item
            </button>}
            {!widgetControlsLocked && isWidgetVisible('stock-inventory-add-button') && <button type="button" onClick={() => stageWidgetVisibilityChange('stock-inventory-add-button', false)} className="rounded-md border border-stone-300 bg-white px-2 py-1 text-xs font-medium text-stone-700 hover:bg-stone-100">✕</button>}
            {!widgetControlsLocked && <button type="button" onClick={() => stageWidgetVisibilityChange('stock-inventory-hero-card', false)} className="inline-flex h-7 w-7 items-center justify-center rounded-md text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700" aria-label="Hide header" title="Hide">×</button>}
          </div>
        </div>
        <dl className="grid grid-cols-1 divide-y divide-stone-100 rounded-lg border border-stone-200 bg-white sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <div className="px-5 py-4">
            <dt className="text-sm text-stone-500">Total Items</dt>
            <dd className="mt-1 text-3xl font-semibold tabular-nums tracking-tight text-stone-900">{uniqueStockItems.length}</dd>
            <dd className="mt-0.5 text-xs text-stone-500">LKR {totalStockValue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} inventory value</dd>
          </div>
          <div className="px-5 py-4">
            <dt className="text-sm text-stone-500">Low Stock</dt>
            <dd className="mt-1 text-3xl font-semibold tabular-nums tracking-tight text-stone-900">{lowStockItems}</dd>
            <dd className="mt-0.5 text-xs text-stone-500">Need replenishment attention</dd>
          </div>
          <div className="px-5 py-4">
            <dt className="text-sm text-stone-500">Healthy Stock</dt>
            <dd className="mt-1 text-3xl font-semibold tabular-nums tracking-tight text-stone-900">{inStockItems}</dd>
            <dd className="mt-0.5 text-xs text-stone-500">Above minimum stock threshold</dd>
          </div>
        </dl>
      </div>}

      {/* Store Tabs */}
      {isWidgetVisible('stock-inventory-tabs-card') && <div className="overflow-hidden rounded-lg border border-stone-200 bg-white">
        <div className="border-b border-stone-200 bg-white">
          <nav className="-mb-px flex space-x-8 px-6" aria-label="Tabs">
            {isWidgetVisible('stock-inventory-tab-raw-button') && <>
              <button
                onClick={() => setActiveTab('raw_material')}
                className={`py-4 px-1 border-b-2 font-medium text-sm ${
                  activeTab === 'raw_material'
                    ? 'border-stone-900 text-stone-900'
                    : 'border-transparent text-stone-500 hover:text-stone-700 hover:border-stone-200'
                }`}
              >
                Raw Material Store
              </button>
              {!widgetControlsLocked && <button type="button" onClick={() => stageWidgetVisibilityChange('stock-inventory-tab-raw-button', false)} className="my-3 rounded-md px-1.5 py-0.5 text-sm text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Hide" title="Hide">×</button>}
            </>}
            {isWidgetVisible('stock-inventory-tab-finished-button') && <>
              <button
                onClick={() => setActiveTab('finished_good')}
                className={`py-4 px-1 border-b-2 font-medium text-sm ${
                  activeTab === 'finished_good'
                    ? 'border-stone-900 text-stone-900'
                    : 'border-transparent text-stone-500 hover:text-stone-700 hover:border-stone-200'
                }`}
              >
                Finished Goods Store
              </button>
              {!widgetControlsLocked && <button type="button" onClick={() => stageWidgetVisibilityChange('stock-inventory-tab-finished-button', false)} className="my-3 rounded-md px-1.5 py-0.5 text-sm text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Hide" title="Hide">×</button>}
            </>}
          </nav>
        </div>

        <div className="p-6">
          {/* Stats Cards */}
          <div className="mb-2 flex items-center justify-between rounded-lg border border-stone-200 bg-stone-50 px-4 py-2.5">
            <p className="text-xs font-semibold text-stone-700">Inventory Snapshot</p>
            <p className="text-xs text-stone-800">Tip: click any row to view full item details</p>
          </div>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4 mb-6">
            <div className="overflow-hidden rounded-lg border border-stone-200 bg-white">
              <div className="p-5">
                <div className="flex items-center">
                  <div className="w-0 flex-1">
                    <dl>
                      <dt className="text-sm font-medium text-stone-500 truncate">
                        Total Items
                      </dt>
                      <dd className="text-lg font-medium text-stone-900">
                        {uniqueStockItems.length}
                      </dd>
                    </dl>
                  </div>
                </div>
              </div>
            </div>

            <div className="overflow-hidden rounded-lg border border-stone-200 bg-white">
              <div className="p-5">
                <div className="flex items-center">
                  <div className="w-0 flex-1">
                    <dl>
                      <dt className="text-sm font-medium text-stone-500 truncate">
                        Low Stock Items
                      </dt>
                      <dd className="text-lg font-medium text-stone-900">
                        {lowStockItems}
                      </dd>
                    </dl>
                  </div>
                </div>
              </div>
            </div>

            <div className="overflow-hidden rounded-lg border border-stone-200 bg-white">
              <div className="p-5">
                <div className="flex items-center">
                  <div className="w-0 flex-1">
                    <dl>
                      <dt className="text-sm font-medium text-stone-500 truncate">
                        In Stock Items
                      </dt>
                      <dd className="text-lg font-medium text-stone-900">
                        {inStockItems}
                      </dd>
                    </dl>
                  </div>
                </div>
              </div>
            </div>

            <div className="overflow-hidden rounded-lg border border-stone-200 bg-white">
              <div className="p-5">
                <div className="flex items-center">
                  <div className="w-0 flex-1">
                    <dl>
                      <dt className="text-sm font-medium text-stone-500 truncate">
                        Total Value
                      </dt>
                      <dd className="text-lg font-medium text-stone-900">
                        LKR {totalStockValue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </dd>
                    </dl>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="mb-4 rounded-lg border border-stone-200 bg-white p-4 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-xs font-semibold text-stone-700">Filter Items</p>
              {isWidgetVisible('stock-inventory-filter-reset-button') && <button
                type="button"
                onClick={() => {
                  setItemFilterQuery('');
                  setStockFilter('all');
                  setRecordStatusFilter('all');
                  setRawQualityFilter('all');
                  setRawPackagingFilter('all');
                }}
                className="text-xs font-semibold text-stone-600 underline hover:text-stone-800"
              >
                Reset Filters
              </button>}
              {!widgetControlsLocked && isWidgetVisible('stock-inventory-filter-reset-button') && <button type="button" onClick={() => stageWidgetVisibilityChange('stock-inventory-filter-reset-button', false)} className="rounded-md px-1.5 py-0.5 text-sm text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Hide" title="Hide">×</button>}
            </div>
            <div className={`grid grid-cols-1 gap-3 ${activeTab === 'raw_material' ? 'md:grid-cols-5' : 'md:grid-cols-3'}`}>
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-600">Search</label>
                <input
                  type="text"
                  value={itemFilterQuery}
                  onChange={(e) => setItemFilterQuery(e.target.value)}
                  placeholder="Name, code, or category"
                  className="w-full rounded-md border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-stone-600">Stock Status</label>
                <select
                  value={stockFilter}
                  onChange={(e) => setStockFilter(e.target.value as 'all' | 'in_stock' | 'low_stock' | 'out_stock')}
                  className="w-full rounded-md border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                >
                  <option value="all">All</option>
                  <option value="in_stock">In Stock</option>
                  <option value="low_stock">Low Stock</option>
                  <option value="out_stock">Out of Stock</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-stone-600">Record Status</label>
                <select
                  value={recordStatusFilter}
                  onChange={(e) => setRecordStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
                  className="w-full rounded-md border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                >
                  <option value="all">All</option>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>

              {activeTab === 'raw_material' && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-stone-600">Batch Quality</label>
                  <select
                    value={rawQualityFilter}
                    onChange={(e) => setRawQualityFilter(e.target.value as 'all' | 'pending' | 'accepted' | 'rejected' | 'partial')}
                    className="w-full rounded-md border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                  >
                    <option value="all">All</option>
                    <option value="accepted">Accepted</option>
                    <option value="pending">Pending</option>
                    <option value="partial">Partial</option>
                    <option value="rejected">Rejected</option>
                  </select>
                </div>
              )}

              {activeTab === 'raw_material' && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-stone-600">Packaging Use</label>
                  <select
                    value={rawPackagingFilter}
                    onChange={(e) => setRawPackagingFilter(e.target.value as 'all' | 'packaging' | 'non_packaging')}
                    className="w-full rounded-md border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                  >
                    <option value="all">All</option>
                    <option value="packaging">Packaging Materials</option>
                    <option value="non_packaging">Non Packaging</option>
                  </select>
                </div>
              )}
            </div>
            <p className="mt-3 text-xs text-stone-500">
              Showing {filteredVisibleItems.length === 0 ? 0 : tableStartIndex + 1} to {tableEndIndex} of {filteredVisibleItems.length} filtered item(s) • {visibleItems.length} total visible item(s)
            </p>
          </div>

          {/* Items Table */}
          {loading ? (
            <div className="flex justify-center py-8">
              <PageSkeleton compact />
            </div>
          ) : filteredVisibleItems.length === 0 ? (
            <div className="text-center py-8">
              <div className="text-stone-400 text-sm">No items found in this store</div>
              {isWidgetVisible('stock-inventory-empty-add-button') && <button
                onClick={openAddModal}
                className="mt-4 bg-stone-900 hover:bg-stone-900 text-white px-4 py-2 rounded-md text-sm font-medium transition-colors duration-200"
              >
                Add First Item
              </button>}
              {!widgetControlsLocked && isWidgetVisible('stock-inventory-empty-add-button') && <div className="mt-2"><button type="button" onClick={() => stageWidgetVisibilityChange('stock-inventory-empty-add-button', false)} className="rounded-md px-1.5 py-0.5 text-sm text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Hide" title="Hide">×</button></div>}
            </div>
          ) : (
            <div className="overflow-hidden rounded-lg border border-stone-200 bg-white">
              <div className="border-b border-stone-100 px-5 py-3.5">
                <h4 className="text-base font-semibold text-stone-900">
                  {activeTab === 'raw_material' ? 'Raw Material Inventory (Batch View)' : 'Finished Goods Inventory'}
                </h4>
              </div>
              <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-stone-200">
                {isWidgetVisible('stock-inventory-table-headings') && <thead className="bg-stone-100/80">
                  <tr>
                    {isWidgetVisible('stock-inventory-column-item') && <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                      <div className="flex items-center gap-2">
                        <span>Item</span>
                        {!widgetControlsLocked && <button type="button" onClick={() => stageWidgetVisibilityChange('stock-inventory-column-item', false)} className="rounded border border-stone-300 bg-white px-1 py-0 text-[10px] font-semibold text-stone-700 hover:bg-stone-100">✕</button>}
                      </div>
                    </th>}
                    {isWidgetVisible('stock-inventory-column-stock') && <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                      <div className="flex items-center gap-2">
                        <span>{activeTab === 'raw_material' ? 'Batch Qty' : 'Stock Info'}</span>
                        {!widgetControlsLocked && <button type="button" onClick={() => stageWidgetVisibilityChange('stock-inventory-column-stock', false)} className="rounded border border-stone-300 bg-white px-1 py-0 text-[10px] font-semibold text-stone-700 hover:bg-stone-100">✕</button>}
                      </div>
                    </th>}
                    {isWidgetVisible('stock-inventory-column-batch') && <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                      <div className="flex items-center gap-2">
                        <span>Batch</span>
                        {!widgetControlsLocked && <button type="button" onClick={() => stageWidgetVisibilityChange('stock-inventory-column-batch', false)} className="rounded border border-stone-300 bg-white px-1 py-0 text-[10px] font-semibold text-stone-700 hover:bg-stone-100">✕</button>}
                      </div>
                    </th>}
                    {isWidgetVisible('stock-inventory-column-price') && <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                      <div className="flex items-center gap-2">
                        <span>{activeTab === 'raw_material' ? 'Price' : 'Sell price / cost'}</span>
                        {!widgetControlsLocked && <button type="button" onClick={() => stageWidgetVisibilityChange('stock-inventory-column-price', false)} className="rounded border border-stone-300 bg-white px-1 py-0 text-[10px] font-semibold text-stone-700 hover:bg-stone-100">✕</button>}
                      </div>
                    </th>}
                    {isWidgetVisible('stock-inventory-column-status') && <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                      <div className="flex items-center gap-2">
                        <span>Status</span>
                        {!widgetControlsLocked && <button type="button" onClick={() => stageWidgetVisibilityChange('stock-inventory-column-status', false)} className="rounded border border-stone-300 bg-white px-1 py-0 text-[10px] font-semibold text-stone-700 hover:bg-stone-100">✕</button>}
                      </div>
                    </th>}
                    {isWidgetVisible('stock-inventory-column-actions') && <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                      <div className="flex items-center gap-2">
                        <span>Actions</span>
                        {!widgetControlsLocked && <button type="button" onClick={() => stageWidgetVisibilityChange('stock-inventory-column-actions', false)} className="rounded border border-stone-300 bg-white px-1 py-0 text-[10px] font-semibold text-stone-700 hover:bg-stone-100">✕</button>}
                        {!widgetControlsLocked && isWidgetVisible('stock-inventory-row-edit-button') && <button type="button" onClick={() => stageWidgetVisibilityChange('stock-inventory-row-edit-button', false)} className="rounded border border-indigo-300 bg-white px-1 py-0 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-50">✕</button>}
                        {!widgetControlsLocked && isWidgetVisible('stock-inventory-row-delete-button') && <button type="button" onClick={() => stageWidgetVisibilityChange('stock-inventory-row-delete-button', false)} className="rounded border border-red-300 bg-white px-1 py-0 text-[10px] font-semibold text-red-700 hover:bg-red-50">✕</button>}
                      </div>
                    </th>}
                  </tr>
                </thead>}
                <tbody className="bg-white divide-y divide-stone-200">
                  {paginatedVisibleItems.map((item) => {
                    const stockStatus = getStockStatus(item);
                    const resolvedPrice = resolveItemPrice(item);
                    const info = resolveAdditionalInfo(item);
                    const batchNoRaw = info.last_batch_no ?? info.lastBatchNo;
                    const batchNo = typeof batchNoRaw === 'string' ? batchNoRaw : item.batch_no || '';
                    const labelCodeRaw = info.last_label_code ?? info.lastLabelCode;
                    const labelCode = typeof labelCodeRaw === 'string' ? labelCodeRaw : '';
                    const storeTagRaw = info.store_tag ?? info.storeTag;
                    const storeTag = typeof storeTagRaw === 'string' ? storeTagRaw : '';
                    const stockSourceRaw = info.stock_source ?? info.stockSource;
                    const stockSource = typeof stockSourceRaw === 'string' ? stockSourceRaw : '';
                    const packagingBatchIdRaw = info.last_packaging_batch_id ?? info.lastPackagingBatchId;
                    const packagingBatchId = typeof packagingBatchIdRaw === 'number' || typeof packagingBatchIdRaw === 'string'
                      ? packagingBatchIdRaw
                      : null;
                    const baseItemId = item.inventory_item_id || item.id;
                    const displayPrice = activeTab === 'raw_material'
                      ? toSafeNumber(item.batch_purchase_price ?? item.purchase_price ?? item.unit_price)
                      : resolvedPrice;
                    return (
                      <tr
                        key={`${baseItemId}-${item.grn_item_id ?? item.id}`}
                        onClick={() => openItemDetails(item)}
                        className="cursor-pointer transition hover:bg-stone-50"
                      >
                        {isWidgetVisible('stock-inventory-column-item') && <td className="px-6 py-4 whitespace-nowrap">
                          <div className="flex items-center">
                            <div className="flex-shrink-0 h-10 w-10">
                              <div className="h-10 w-10 rounded-full bg-stone-100 flex items-center justify-center">
                                <span className="text-stone-700 font-medium text-sm">
                                  {item.name.charAt(0).toUpperCase()}
                                </span>
                              </div>
                            </div>
                            <div className="ml-4">
                              <div className="text-sm font-medium text-stone-900">
                                {item.name}
                              </div>
                              <div className="text-sm text-stone-500">
                                {item.code} • {item.category || 'Uncategorized'}
                              </div>
                            </div>
                          </div>
                        </td>}
                        {isWidgetVisible('stock-inventory-column-stock') && <td className="px-6 py-4 whitespace-nowrap">
                          {activeTab === 'raw_material' ? (
                            <>
                              <div className="text-sm font-semibold text-stone-900">
                                {toSafeNumber(item.batch_accepted_quantity ?? item.batch_received_quantity ?? 0).toFixed(2)} {item.unit}
                              </div>
                              <div className="text-sm text-stone-500">
                                Total Item Stock: {toSafeNumber(item.current_stock).toFixed(2)} {item.unit}
                              </div>
                              {isPackagingMaterialItem(item) && (
                                <div className="mt-1">
                                  <span className="inline-flex rounded-full bg-fuchsia-100 px-2 py-0.5 text-[11px] font-semibold text-fuchsia-800">
                                    Packaging Material
                                  </span>
                                </div>
                              )}
                              <div className="text-xs text-stone-500">
                                Min: {toSafeNumber(item.minimum_stock).toFixed(2)} {item.unit}
                              </div>
                            </>
                          ) : (
                            <>
                              <div className="text-sm text-stone-900">
                                {item.current_stock} {item.unit}
                              </div>
                              <div className="text-sm text-stone-500">
                                Min: {item.minimum_stock} {item.unit}
                              </div>
                            </>
                          )}
                          {item.location && (
                            <div className="text-xs text-stone-400">
                              {item.location}
                            </div>
                          )}
                        </td>}
                        {isWidgetVisible('stock-inventory-column-batch') && <td className="px-6 py-4 whitespace-nowrap">
                          <div className="text-sm text-stone-900">
                            {batchNo || labelCode || (packagingBatchId ? `Batch #${packagingBatchId}` : '-')}
                          </div>
                          {activeTab === 'raw_material' && item.batch_received_date && (
                            <div className="text-xs text-stone-500 mt-1">
                              Received: {new Date(item.batch_received_date).toLocaleDateString()}
                            </div>
                          )}
                          {activeTab === 'raw_material' && (
                            <div className="text-xs text-stone-600 mt-1">
                              Qty: {toSafeNumber(item.batch_accepted_quantity ?? item.batch_received_quantity ?? 0).toFixed(2)} {item.unit}
                            </div>
                          )}
                          <div className="mt-1 flex items-center gap-2">
                            {storeTag && (
                              <span className="inline-flex px-2 py-0.5 text-xs font-medium rounded-full bg-blue-100 text-blue-800">
                                {String(storeTag).replace('_', ' ').toUpperCase()}
                              </span>
                            )}
                            {stockSource && (
                              <span className="inline-flex px-2 py-0.5 text-xs font-medium rounded-full bg-purple-100 text-purple-800">
                                {String(stockSource).toUpperCase()}
                              </span>
                            )}
                            {activeTab === 'raw_material' && item.batch_quality_status && (
                              <span className="inline-flex px-2 py-0.5 text-xs font-medium rounded-full bg-amber-100 text-amber-800">
                                {item.batch_quality_status.toUpperCase()}
                              </span>
                            )}
                          </div>
                          {packagingBatchId && (
                            <div className="text-xs text-stone-500 mt-1">
                              Batch #{packagingBatchId}
                            </div>
                          )}
                          {activeTab === 'finished_good' && !labelCode && !packagingBatchId && (
                            <div className="text-xs text-amber-600 mt-1">Not synced from packaging yet</div>
                          )}
                        </td>}
                        {isWidgetVisible('stock-inventory-column-price') && (activeTab === 'raw_material' ? (
                          <td className="px-6 py-4 whitespace-nowrap text-sm font-semibold text-stone-800">
                            LKR {displayPrice.toFixed(2)}
                          </td>
                        ) : (() => {
                          // Finished goods: the selling price (what outlets and the POS charge) and the cost under it.
                          const sell = toSafeNumber(item.sell_price);
                          const cost = toSafeNumber(item.purchase_price) || toSafeNumber(item.unit_price);
                          const margin = sell > 0 && cost > 0 ? ((sell - cost) / sell) * 100 : null;
                          return (
                            <td className="px-6 py-4 whitespace-nowrap">
                              {sell > 0 ? (
                                <div className="text-sm font-semibold text-stone-900">
                                  <span className="mr-1 text-xs font-medium text-stone-500">Sell</span>LKR {sell.toFixed(2)}
                                </div>
                              ) : (
                                <div className="text-sm font-semibold text-amber-700" title="Outlets can't sell this item until it has a selling price">
                                  No sell price
                                </div>
                              )}
                              <div className="text-xs text-stone-500">
                                Cost LKR {cost.toFixed(2)}
                                {margin !== null && (
                                  <span className={margin < 0 ? 'ml-1 text-rose-700' : 'ml-1 text-emerald-700'}>
                                    · {margin < 0 ? 'below cost' : `${margin.toFixed(1)}% margin`}
                                  </span>
                                )}
                              </div>
                            </td>
                          );
                        })())}
                        {isWidgetVisible('stock-inventory-column-status') && <td className="px-6 py-4 whitespace-nowrap">
                          <span className={`inline-flex px-2 py-1 text-xs font-semibold rounded-full ${stockStatus.color}`}>
                            {stockStatus.status}
                          </span>
                        </td>}
                        {isWidgetVisible('stock-inventory-column-actions') && <td className="px-6 py-4 whitespace-nowrap text-sm font-medium">
                          {activeTab === 'raw_material' && <button
                            onClick={(e) => {
                              e.stopPropagation();
                              void togglePackagingMaterial(item, !isPackagingMaterialItem(item));
                            }}
                            disabled={packagingMarkingId === baseItemId}
                            className={`mr-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${
                              isPackagingMaterialItem(item)
                                ? 'border-fuchsia-200 bg-fuchsia-50 text-fuchsia-700 hover:bg-fuchsia-100'
                                : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'
                            }`}
                          >
                            {packagingMarkingId === baseItemId
                              ? 'Saving...'
                              : isPackagingMaterialItem(item)
                                ? 'Unmark Packaging'
                                : 'Mark Packaging'}
                          </button>}
                          {isWidgetVisible('stock-inventory-row-edit-button') && <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleEdit({ ...item, id: baseItemId });
                            }}
                            className="mr-2 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
                          >
                            Edit
                          </button>}
                          {isWidgetVisible('stock-inventory-row-delete-button') && <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setDeleteConfirm(baseItemId);
                            }}
                            className="rounded-full border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 transition hover:bg-red-100"
                          >
                            Delete
                          </button>}
                        </td>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-col gap-3 border-t border-stone-200 bg-stone-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <label className="text-xs font-semibold text-stone-500">Rows</label>
                <select
                  value={tablePageSize}
                  onChange={(e) => {
                    setTablePageSize(Number(e.target.value));
                    setTablePage(1);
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
                {isWidgetVisible('stock-inventory-pagination-previous-button') && <button
                  onClick={() => setTablePage((prev) => Math.max(1, prev - 1))}
                  disabled={safeTablePage <= 1}
                  className="rounded-full border border-stone-200 bg-white px-3.5 py-1.5 text-sm font-semibold text-stone-800 transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Previous
                </button>}
                {!widgetControlsLocked && isWidgetVisible('stock-inventory-pagination-previous-button') && <button type="button" onClick={() => stageWidgetVisibilityChange('stock-inventory-pagination-previous-button', false)} className="rounded border border-stone-300 bg-white px-1.5 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-100">✕</button>}
                <span className="text-sm font-semibold text-stone-700">
                  Page {safeTablePage} of {totalTablePages}
                </span>
                {isWidgetVisible('stock-inventory-pagination-next-button') && <button
                  onClick={() => setTablePage((prev) => Math.min(totalTablePages, prev + 1))}
                  disabled={safeTablePage >= totalTablePages}
                  className="rounded-full border border-stone-200 bg-white px-3.5 py-1.5 text-sm font-semibold text-stone-800 transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Next
                </button>}
                {!widgetControlsLocked && isWidgetVisible('stock-inventory-pagination-next-button') && <button type="button" onClick={() => stageWidgetVisibilityChange('stock-inventory-pagination-next-button', false)} className="rounded border border-stone-300 bg-white px-1.5 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-100">✕</button>}
              </div>
            </div>
            </div>
          )}
          {!widgetControlsLocked && <div className="mt-3"><button type="button" onClick={() => stageWidgetVisibilityChange('stock-inventory-tabs-card', false)} className="rounded-md px-1.5 py-0.5 text-sm text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Hide" title="Hide">×</button></div>}
        </div>
      </div>}

      {/* Item Details Modal */}
      {isWidgetVisible('stock-inventory-item-details-modal-pane') && showItemDetailsModal && selectedItemDetails && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 p-4">
          <div className="relative w-full max-w-5xl overflow-hidden rounded-lg border border-stone-200 bg-white">
            <div className="absolute inset-x-0 top-0 h-40 bg-stone-900"></div>
            <div className="relative max-h-[90vh] overflow-y-auto">
              <div className="flex items-start justify-between gap-4 px-6 pb-6 pt-7 text-white sm:px-8">
                <div>
                  <div className="mb-4 inline-flex h-12 w-12 items-center justify-center rounded-lg border border-stone-200 bg-white/15 text-2xl">
                    🔎
                  </div>
                  <h3 className="text-2xl font-semibold tracking-tight sm:text-3xl">Item Details</h3>
                  <p className="mt-2 text-sm text-white/85 sm:text-base">
                    {selectedItemDetails.name} • {selectedItemDetails.code}
                  </p>
                </div>
                <button
                  onClick={() => setShowItemDetailsModal(false)}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-stone-200 bg-white/10 text-white transition hover:bg-white/20"
                >
                  <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>

              <div className="space-y-5 px-6 pb-6 sm:px-8 sm:pb-8">
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <section className="rounded-lg border border-stone-200 bg-white p-5 shadow-sm">
                    <p className="text-xs font-semibold text-stone-600">Identity</p>
                    <div className="mt-3 space-y-2 text-sm text-stone-700">
                      <p><span className="font-semibold text-stone-900">Name:</span> {selectedItemDetails.name}</p>
                      <p><span className="font-semibold text-stone-900">Code:</span> {selectedItemDetails.code}</p>
                      <p><span className="font-semibold text-stone-900">Category:</span> {selectedItemDetails.category || 'Uncategorized'}</p>
                      <p><span className="font-semibold text-stone-900">Type:</span> {selectedItemDetails.type === 'raw_material' ? 'Raw Material' : 'Finished Good'}</p>
                      <p><span className="font-semibold text-stone-900">Unit:</span> {selectedItemDetails.unit}</p>
                    </div>
                  </section>

                  <section className="rounded-lg border border-stone-200 bg-white p-5 shadow-sm">
                    <p className="text-xs font-semibold text-stone-600">Stock and Commercial</p>
                    <div className="mt-3 space-y-2 text-sm text-stone-700">
                      <p><span className="font-semibold text-stone-900">Current Stock:</span> {selectedItemDetails.current_stock} {selectedItemDetails.unit}</p>
                      <p><span className="font-semibold text-stone-900">Minimum Stock:</span> {selectedItemDetails.minimum_stock} {selectedItemDetails.unit}</p>
                      <p><span className="font-semibold text-stone-900">Maximum Stock:</span> {selectedItemDetails.maximum_stock || 0} {selectedItemDetails.unit}</p>
                      <p><span className="font-semibold text-stone-900">Unit Price:</span> LKR {resolveItemPrice(selectedItemDetails).toFixed(2)}</p>
                      {selectedItemDetails.purchase_price !== undefined && (
                        <p><span className="font-semibold text-stone-900">Purchase Price:</span> LKR {toSafeNumber(selectedItemDetails.purchase_price).toFixed(2)}</p>
                      )}
                      {selectedItemDetails.sell_price !== undefined && (
                        <p><span className="font-semibold text-stone-900">Sell Price:</span> LKR {toSafeNumber(selectedItemDetails.sell_price).toFixed(2)}</p>
                      )}
                    </div>
                  </section>
                </div>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.2fr_0.8fr]">
                  <section className="rounded-lg border border-stone-200 bg-white p-5 shadow-sm">
                    <p className="text-xs font-semibold text-stone-600">Supplier and Location</p>
                    <div className="mt-3 space-y-2 text-sm text-stone-700">
                      <p><span className="font-semibold text-stone-900">Supplier:</span> {selectedItemDetails.supplier_name || selectedItemDetails.supplier?.name || 'Not assigned'}</p>
                      <p><span className="font-semibold text-stone-900">Location:</span> {selectedItemDetails.location || 'Not set'}</p>
                      <p><span className="font-semibold text-stone-900">Expiry Date:</span> {selectedItemDetails.expiry_date ? new Date(selectedItemDetails.expiry_date).toLocaleDateString() : 'Not specified'}</p>
                      <p><span className="font-semibold text-stone-900">Status:</span> {selectedItemDetails.status}</p>
                    </div>
                  </section>

                  <section className="rounded-lg border border-amber-200 bg-white p-5 shadow-sm">
                    <p className="text-xs font-semibold text-stone-700">Description</p>
                    <p className="mt-3 text-sm leading-6 text-stone-700">
                      {selectedItemDetails.description || 'No description provided for this item.'}
                    </p>
                  </section>
                </div>

                <div className="sticky bottom-0 -mx-6 border-t border-stone-200 bg-white px-6 py-4 text-right sm:-mx-8 sm:px-8">
                  <button
                    onClick={() => setShowItemDetailsModal(false)}
                    className="rounded-full border border-stone-200 bg-stone-50 px-5 py-2.5 text-sm font-semibold text-stone-800 transition hover:bg-stone-100"
                  >
                    Close Details
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add/Edit Modal */}
      {isWidgetVisible('stock-inventory-form-modal-pane') && showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 p-4">
          <div className="relative w-full max-w-5xl overflow-hidden rounded-lg border border-stone-200 bg-white">
            <div className="absolute inset-x-0 top-0 h-44 bg-stone-900"></div>
            <div className="relative max-h-[90vh] overflow-y-auto">
              <div className="flex items-start justify-between gap-4 px-6 pb-6 pt-7 text-white sm:px-8">
                <div>
                  <div className="mb-4 inline-flex h-12 w-12 items-center justify-center rounded-lg border border-stone-200 bg-white/15 text-2xl">
                    {editingItem ? '✎' : '📦'}
                  </div>
                  <h3 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                    {editingItem ? 'Update Inventory Item' : `Add Item to ${activeTab === 'raw_material' ? 'Raw Material Store' : 'Finished Goods Store'}`}
                  </h3>
                  <p className="mt-2 max-w-2xl text-sm text-white/85 sm:text-base">
                    Capture stock identity, controls, and pricing in one polished workspace built for daily inventory operations.
                  </p>
                </div>
                <button
                  onClick={() => setShowModal(false)}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-stone-200 bg-white/10 text-white transition hover:bg-white/20"
                >
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>

              <form onSubmit={handleSubmit} className="px-6 pb-6 sm:px-8 sm:pb-8">
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.1fr_0.9fr]">
                  <section className="rounded-lg border border-stone-200 bg-white p-5 shadow-sm">
                    <p className="text-xs font-semibold text-stone-600">Item Identity</p>
                    <h4 className="mt-2 text-lg font-semibold text-stone-900">Core information</h4>
                    <p className="mt-1 text-sm text-stone-500">Define item identity and classification for better store-level visibility.</p>

                    <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
                      <div>
                        <label className={modalLabelClass}>Item Name *</label>
                        <input
                          type="text"
                          required
                          value={formData.name}
                          onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                          className={modalInputClass}
                          placeholder="Enter item name"
                        />
                      </div>

                      <div>
                        <label className={modalLabelClass}>Item Code/SKU *</label>
                        <input
                          type="text"
                          required
                          value={formData.code}
                          onChange={(e) => {
                            setSkuManuallyEdited(true);
                            setFormData({ ...formData, code: e.target.value.toUpperCase() });
                          }}
                          className={modalInputClass}
                          placeholder="Enter unique code"
                        />
                      </div>

                      <div>
                        <label className={modalLabelClass}>Category</label>
                        <input
                          type="text"
                          value={formData.category}
                          onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                          className={modalInputClass}
                          placeholder="Enter category"
                          list="inventory-category-suggestions"
                        />
                        <datalist id="inventory-category-suggestions">
                          {suggestedCategories.map((category) => (
                            <option key={category} value={category} />
                          ))}
                        </datalist>
                        {activeTab === 'raw_material' && (
                          <button
                            type="button"
                            onClick={addCategorySuggestion}
                            disabled={savingCategory}
                            className="mt-2 inline-flex items-center rounded-lg border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-semibold text-stone-800 transition hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {savingCategory ? 'Saving...' : 'Add Category'}
                          </button>
                        )}
                      </div>

                      <div>
                        <label className={modalLabelClass}>Unit *</label>
                        <select
                          required
                          value={formData.unit}
                          onChange={(e) => setFormData({ ...formData, unit: e.target.value })}
                          className={modalSelectClass}
                        >
                          <option value="">Select unit</option>
                          <option value="pieces">Pieces</option>
                          <option value="kg">Kilograms (kg)</option>
                          <option value="g">Grams (g)</option>
                          <option value="liters">Liters</option>
                          <option value="ml">Milliliters (ml)</option>
                          <option value="bags">Bags</option>
                          <option value="boxes">Boxes</option>
                          <option value="meters">Meters</option>
                          <option value="feet">Feet</option>
                        </select>
                      </div>

                      <div className="md:col-span-2">
                        <label className={modalLabelClass}>Description</label>
                        <textarea
                          rows={4}
                          value={formData.description}
                          onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                          className={modalTextareaClass}
                          placeholder="Enter item description"
                        />
                      </div>
                    </div>
                  </section>

                  <div className="space-y-6">
                    <section className="rounded-lg border border-stone-200 bg-white p-5 shadow-sm">
                      <p className="text-xs font-semibold text-stone-600">Stock Controls</p>
                      <h4 className="mt-2 text-lg font-semibold text-stone-900">Quantities and status</h4>
                      <div className="mt-5 grid grid-cols-1 gap-4">
                        <div>
                          <label className={modalLabelClass}>Current Stock *</label>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            required
                            value={formData.current_stock}
                            onChange={(e) => setFormData({ ...formData, current_stock: Number(e.target.value) || 0 })}
                            className={modalInputClass}
                            placeholder="0.00"
                          />
                        </div>
                        <div>
                          <label className={modalLabelClass}>Minimum Stock *</label>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            required
                            value={formData.minimum_stock}
                            onChange={(e) => setFormData({ ...formData, minimum_stock: Number(e.target.value) || 0 })}
                            className={modalInputClass}
                            placeholder="0.00"
                          />
                        </div>
                        <div>
                          <label className={modalLabelClass}>Maximum Stock</label>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={formData.maximum_stock}
                            onChange={(e) => setFormData({ ...formData, maximum_stock: Number(e.target.value) || 0 })}
                            className={modalInputClass}
                            placeholder="0.00"
                          />
                        </div>
                        <div>
                          <label className={modalLabelClass}>Status</label>
                          <select
                            value={formData.status}
                            onChange={(e) => setFormData({ ...formData, status: e.target.value as 'active' | 'inactive' })}
                            className={modalSelectClass}
                          >
                            <option value="active">Active</option>
                            <option value="inactive">Inactive</option>
                          </select>
                        </div>
                      </div>
                    </section>

                    <section className="rounded-lg border border-stone-200 bg-white p-5 shadow-sm">
                      <p className="text-xs font-semibold text-stone-600">Commercial Details</p>
                      <h4 className="mt-2 text-lg font-semibold text-stone-900">Pricing and supply</h4>
                      <div className="mt-5 grid grid-cols-1 gap-4">
                        <div>
                          <label className={modalLabelClass}>Unit Price (LKR) *</label>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            required
                            value={formData.unit_price}
                            onChange={(e) => setFormData({ ...formData, unit_price: Number(e.target.value) || 0 })}
                            className={modalInputClass}
                            placeholder="0.00"
                          />
                        </div>
                        <div>
                          <label className={modalLabelClass}>Sell Price (LKR)</label>
                          <input
                            type="text"
                            value={formData.sell_price}
                            onChange={(e) => setFormData({ ...formData, sell_price: e.target.value })}
                            className={modalInputClass}
                            placeholder="0.00"
                          />
                        </div>
                        <div>
                          <label className={modalLabelClass}>Supplier</label>
                          <select
                            value={formData.supplier_id}
                            onChange={(e) => {
                              const selectedSupplier = suppliers.find(s => s.id.toString() === e.target.value);
                              setFormData({
                                ...formData,
                                supplier_id: e.target.value,
                                supplier_name: selectedSupplier ? selectedSupplier.name : ''
                              });
                            }}
                            className={modalSelectClass}
                          >
                            <option value="">Select supplier</option>
                            {suppliers.map((supplier) => (
                              <option key={supplier.id} value={supplier.id}>
                                {supplier.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className={modalLabelClass}>Location</label>
                          <input
                            type="text"
                            value={formData.location}
                            onChange={(e) => setFormData({ ...formData, location: e.target.value })}
                            className={modalInputClass}
                            placeholder="Warehouse location"
                          />
                        </div>
                        <div>
                          <label className={modalLabelClass}>Expiry Date</label>
                          <input
                            type="date"
                            value={formData.expiry_date}
                            onChange={(e) => setFormData({ ...formData, expiry_date: e.target.value })}
                            className={modalInputClass}
                          />
                        </div>
                      </div>
                    </section>
                  </div>
                </div>

                <div className="sticky bottom-0 -mx-6 mt-6 flex justify-end space-x-3 border-t border-stone-200 bg-white px-6 py-4 sm:-mx-8 sm:px-8">
                  <button
                    type="button"
                    onClick={() => setShowModal(false)}
                    className="rounded-full border border-stone-200 bg-white px-5 py-2.5 text-sm font-semibold text-stone-700 transition hover:bg-stone-50 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:ring-offset-2"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="rounded-full bg-stone-900 px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-stone-700 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {saving ? 'Saving...' : (editingItem ? 'Update Item' : 'Add Item')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteConfirm && (
        <div className="fixed inset-0 bg-stone-600 bg-opacity-50 overflow-y-auto h-full w-full z-50">
          <div className="relative top-20 mx-auto p-5 border w-96 shadow-lg rounded-md bg-white">
            <div className="mt-3 text-center">
              <div className="mx-auto flex items-center justify-center h-12 w-12 rounded-full bg-red-100">
                <svg className="h-6 w-6 text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L3.732 16.5c-.77.833.192 2.5 1.732 2.5z" />
                </svg>
              </div>
              <h3 className="text-lg font-medium text-stone-900 mt-4">
                Delete Item
              </h3>
              <p className="text-sm text-stone-500 mt-2">
                Are you sure you want to delete this item? This action cannot be undone.
              </p>
              <div className="flex justify-center space-x-3 mt-6">
                <button
                  onClick={() => setDeleteConfirm(null)}
                  className="bg-white py-2 px-4 border border-stone-300 rounded-md shadow-sm text-sm font-medium text-stone-700 hover:bg-stone-50"
                >
                  Cancel
                </button>
                <button
                  onClick={() => handleDelete(deleteConfirm)}
                  className="bg-red-600 py-2 px-4 border border-transparent rounded-md shadow-sm text-sm font-medium text-white hover:bg-red-700"
                >
                  Delete
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showSuperAdminConfirmModal && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-stone-900/50 p-4"><div className="w-full max-w-lg rounded-xl bg-white shadow-xl"><div className="border-b border-stone-200 px-5 py-4"><h3 className="text-base font-semibold text-stone-900">{superAdminModalMode === 'unlock' ? 'Unlock Widget Controls' : superAdminModalMode === 'restore' ? 'Restore Hidden Widgets' : 'Fix Widget Visibility'}</h3></div><div className="space-y-4 px-5 py-4"><div className="grid gap-3 md:grid-cols-2"><input type="email" value={superAdminEmail} onChange={(e) => setSuperAdminEmail(e.target.value)} placeholder="Super Admin Email" className="rounded-lg border border-stone-300 p-2 text-sm text-stone-900" /><input type="password" value={superAdminPassword} onChange={(e) => setSuperAdminPassword(e.target.value)} placeholder="Super Admin Password" className="rounded-lg border border-stone-300 p-2 text-sm text-stone-900" /></div>{superAdminModalMode === 'restore' && restoreWidgetListVisible && <div className="max-h-48 space-y-2 overflow-y-auto rounded-lg border border-stone-200 p-3">{stockInventoryWidgetItems.filter((item) => widgetVisibility[item.id] === false).map((item) => <div key={item.id} className="flex items-center justify-between gap-2 rounded-md border border-stone-200 px-3 py-2"><span className="text-sm text-stone-700">{item.name}</span><button type="button" onClick={() => restoreHiddenWidgetOneByOne(item.id)} disabled={restoreWidgetLoadingKey === item.id} className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white disabled:opacity-60">{restoreWidgetLoadingKey === item.id ? 'Restoring...' : 'Restore'}</button></div>)}</div>}</div><div className="flex flex-wrap items-center justify-end gap-2 border-t border-stone-200 px-5 py-4"><button type="button" onClick={rollbackPendingWidgetChanges} className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50" disabled={superAdminConfirmLoading}>Cancel</button>{superAdminModalMode === 'restore' && <button type="button" onClick={showRestoreWidgetList} className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50" disabled={superAdminConfirmLoading}>Show Hidden Widgets</button>}<button type="button" onClick={superAdminModalMode === 'unlock' ? unlockWidgetControls : applyWidgetVisibilityChanges} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" disabled={superAdminConfirmLoading}>{superAdminConfirmLoading ? 'Processing...' : superAdminModalMode === 'unlock' ? 'Unlock Widgets' : superAdminModalMode === 'restore' ? 'Confirm Restore' : 'Confirm and Fix'}</button></div></div></div>}
    </div>
  );
}