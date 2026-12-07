'use client';

import { useState, useEffect, useMemo } from 'react';
import axios, { isAxiosError } from '@/lib/http';
import { useRouter } from 'next/navigation';
import PurchaseOrderViewModal from '../_components/PurchaseOrderViewModal';
import PurchaseOrderEditModal from '../_components/PurchaseOrderEditModal';

type PaperSize = 'a4' | 'a5' | 'letter' | 'dotmatrix';
const PAPER_SIZES: { value: PaperSize; label: string }[] = [
  { value: 'a4', label: 'A4' },
  { value: 'a5', label: 'A5 (half sheet)' },
  { value: 'letter', label: 'Letter' },
  { value: 'dotmatrix', label: 'Dot matrix (9.5 × 11 in)' },
];
const PO_PAPER_KEY = 'po-paper-size';

/** What a purchase order buys. Finished products are bought in to sell as they are. */
type PurchaseType = 'raw_material' | 'finished_good';
const PURCHASE_TYPES: { key: PurchaseType; label: string; hint: string }[] = [
  { key: 'raw_material', label: 'Raw materials', hint: 'Ingredients and packing for production' },
  { key: 'finished_good', label: 'Finished products', hint: 'Ready-made goods bought in to sell' },
];

interface PurchaseOrder {
  id: number;
  order_number: string;
  purchase_type?: PurchaseType | null;
  supplier: {
    id: number;
    name: string;
    email: string;
    phone: string;
    address: string;
    contact_person: string;
  };
  order_date: string;
  created_at?: string;
  expected_delivery_date: string | null;
  status: 'pending' | 'approved' | 'received' | 'cancelled';
  total_amount: number;
  notes: string | null;
  items: PurchaseOrderItem[];
}

interface PurchaseOrderItem {
  id: number;
  inventory_item: { id: number; name: string; type: string; code?: string; unit?: string } | null;
  quantity: number;
  unit_price: number;
  total_price: number;
  received_quantity: number;
}

interface Supplier {
  id: number;
  name: string;
  email: string;
  phone: string;
  address: string;
  contact_person: string;
  status?: string;
}

interface InventoryItem {
  id: number;
  name: string;
  code: string;
  type: PurchaseType | 'office_asset';
  category: string;
  unit: string;
  current_stock: number;
  minimum_stock: number;
  unit_price: number;
  supplier_name: string;
}

interface OrderItem {
  inventory_item_id: number;
  item_name: string;
  item_code: string;
  item_unit: string;
  unit_price: number;
  quantity: number;
}

interface RawMaterialFormData {
  name: string;
  code: string;
  category: string;
  unit: string;
  description: string;
  current_stock: number;
  minimum_stock: number;
  maximum_stock: number;
  status: 'active' | 'inactive';
  unit_price: number;
  sell_price: string;
  supplier_id: string;
}

interface AlertModalState {
  open: boolean;
  title: string;
  message: string;
  tone: 'info' | 'success' | 'error';
}

interface ConfirmModalState {
  open: boolean;
  title: string;
  message: string;
}

type SuperAdminModalMode = 'apply' | 'restore' | 'unlock';
type WidgetVisibilityChange = { widget_key: string; is_visible: boolean };

const purchasingPurchaseOrdersWidgetItems = [
  { id: 'purchasing-po-hero-card', name: 'Purchasing Purchase Orders Hero Card' },
  { id: 'purchasing-po-registry-card', name: 'Purchasing Purchase Orders Registry Card' },
  { id: 'purchasing-po-form-modal-pane', name: 'Purchasing Purchase Orders Form Modal Pane' },
  { id: 'purchasing-po-raw-material-modal-pane', name: 'Purchasing Purchase Orders Raw Material Modal Pane' },
  { id: 'purchasing-po-details-modal-pane', name: 'Purchasing Purchase Orders Details Modal Pane' },
  { id: 'purchasing-po-print-modal-pane', name: 'Purchasing Purchase Orders Print Modal Pane' },
];

export default function PurchaseOrdersPage() {
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [showRawMaterialModal, setShowRawMaterialModal] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<PurchaseOrder | null>(null);
  const [showOrderDetails, setShowOrderDetails] = useState(false);
  const [editingOrder, setEditingOrder] = useState<PurchaseOrder | null>(null);
  const [poPaperSize, setPoPaperSize] = useState<PaperSize>(() => {
    try {
      const saved = typeof window !== 'undefined' ? localStorage.getItem(PO_PAPER_KEY) : null;
      return PAPER_SIZES.some((p) => p.value === saved) ? (saved as PaperSize) : 'a4';
    } catch {
      return 'a4';
    }
  });
  const choosePoPaper = (size: PaperSize) => {
    setPoPaperSize(size);
    try {
      localStorage.setItem(PO_PAPER_KEY, size);
    } catch {
      // Remembering the printer size is only a convenience.
    }
  };
  const [printingOrderId, setPrintingOrderId] = useState<number | null>(null);
  const [savingRawMaterial, setSavingRawMaterial] = useState(false);
  const [savingCategory, setSavingCategory] = useState(false);
  const [rawMaterialSkuManuallyEdited, setRawMaterialSkuManuallyEdited] = useState(false);
  const [customRawMaterialCategories, setCustomRawMaterialCategories] = useState<string[]>([]);
  const [dbRawMaterialCategories, setDbRawMaterialCategories] = useState<string[]>([]);
  const [alertModal, setAlertModal] = useState<AlertModalState>({
    open: false,
    title: '',
    message: '',
    tone: 'info',
  });
  const [confirmModal, setConfirmModal] = useState<ConfirmModalState>({
    open: false,
    title: '',
    message: '',
  });
  const [confirmAction, setConfirmAction] = useState<(() => Promise<void> | void) | null>(null);
  const [deletingOrderId, setDeletingOrderId] = useState<number | null>(null);
  const router = useRouter();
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
  const getApiErrorMessage = (error: unknown, fallbackMessage: string) => {
    if (isAxiosError(error)) {
      const message = error.response?.data?.message;
      if (typeof message === 'string' && message.trim().length > 0) {
        return message;
      }
    }
    if (error instanceof Error && error.message.trim().length > 0) {
      return error.message;
    }
    return fallbackMessage;
  };
  const [formData, setFormData] = useState({
    supplier_id: '',
    purchase_type: 'raw_material' as PurchaseType,
    order_date: new Date().toISOString().split('T')[0],
    expected_delivery_date: '',
    notes: '',
    items: [] as OrderItem[],
  });
  const [activeSuggestionRow, setActiveSuggestionRow] = useState<number | null>(null);
  const [highlightedSuggestionIndex, setHighlightedSuggestionIndex] = useState<number>(-1);
  const [rawMaterialFormData, setRawMaterialFormData] = useState<RawMaterialFormData>({
    name: '',
    code: '',
    category: '',
    unit: '',
    description: '',
    current_stock: 0,
    minimum_stock: 0,
    maximum_stock: 0,
    status: 'active',
    unit_price: 0,
    sell_price: '',
    supplier_id: '',
  });

  const suggestedRawMaterialCategories = useMemo(() => {
    const existing = inventoryItems
      .map((item) => String(item.category || '').trim())
      .filter((category) => category.length > 0);

    const merged = [...existing, ...dbRawMaterialCategories, ...customRawMaterialCategories];
    return Array.from(new Set(merged.map((value) => value.toLowerCase())))
      .map((lowerValue) => merged.find((value) => value.toLowerCase() === lowerValue) || lowerValue)
      .sort((a, b) => a.localeCompare(b));
  }, [inventoryItems, dbRawMaterialCategories, customRawMaterialCategories]);

  const isWidgetVisible = (widgetKey: string) => widgetVisibility[widgetKey] !== false;
  const hiddenWidgetCount = purchasingPurchaseOrdersWidgetItems.filter((item) => widgetVisibility[item.id] === false).length;

  const showAlertModal = (title: string, message: string, tone: 'info' | 'success' | 'error' = 'info') => {
    setAlertModal({ open: true, title, message, tone });
  };

  const openConfirmModal = (title: string, message: string, action: () => Promise<void> | void) => {
    setConfirmAction(() => action);
    setConfirmModal({ open: true, title, message });
  };

  const closeConfirmModal = () => {
    setConfirmModal({ open: false, title: '', message: '' });
    setConfirmAction(null);
  };

  const runConfirmAction = async () => {
    const action = confirmAction;
    closeConfirmModal();
    if (action) await action();
  };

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
      fetchPurchaseOrders();
      fetchSuppliers();
      fetchInventoryItems();
      fetchRawMaterialCategories();
      fetchWidgetVisibility(token);
    }
  }, [token]);

  async function fetchWidgetVisibility(authToken: string) {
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
  }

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
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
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
    const hiddenKeys = purchasingPurchaseOrdersWidgetItems.map((item) => item.id).filter((key) => widgetVisibility[key] === false);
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
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      setWidgetVisibility((prev) => ({ ...prev, [widgetKey]: true }));
    } finally {
      setRestoreWidgetLoadingKey(null);
    }
  };

  const openUnlockWidgetsAfterFix = () => openSuperAdminConfirmation([], 'unlock');

  const unlockWidgetControls = async () => {
    if (!token || !superAdminEmail.trim() || !superAdminPassword) return;
    const fallbackWidgetKey = purchasingPurchaseOrdersWidgetItems[0]?.id || 'purchasing-po-hero-card';
    try {
      setSuperAdminConfirmLoading(true);
      await axios.put('/api/dashboard/widgets/me', {
        widget_key: fallbackWidgetKey,
        is_visible: isWidgetVisible(fallbackWidgetKey),
        super_admin_email: superAdminEmail.trim(),
        super_admin_password: superAdminPassword,
        lock_widget_controls: false,
      }, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      setWidgetControlsLocked(false);
      setShowSuperAdminConfirmModal(false);
      setPendingWidgetChanges([]);
      setWidgetVisibilitySnapshot(null);
    } finally {
      setSuperAdminConfirmLoading(false);
    }
  };

  const fetchPurchaseOrders = async () => {
    try {
      const response = await axios.get('/api/purchasing/purchase-orders', {
        headers: { Authorization: `Bearer ${token}` }
      });
      setPurchaseOrders(response.data.data || response.data || []);
    } catch (error) {
      console.error('Error fetching purchase orders:', error);
      setPurchaseOrders([]);
    } finally {
      setLoading(false);
    }
  };

  const fetchSuppliers = async () => {
    try {
      const response = await axios.get('/api/stock/suppliers', {
        headers: { Authorization: `Bearer ${token}` },
        params: { per_page: 100 }
      });
      if (response.data.success) {
        const suppliersData = response.data.data.data || response.data.data || [];
        setSuppliers(suppliersData);
      } else {
        console.error('Failed to fetch suppliers:', response.data.message);
        setSuppliers([]);
      }
    } catch (error) {
      console.error('Error fetching suppliers:', error);
      setSuppliers([]);
    }
  };

  const fetchInventoryItems = async () => {
    try {
      const response = await axios.get('/api/stock/inventory', {
        headers: { Authorization: `Bearer ${token}` },
        params: { per_page: 1000 }
      });
      if (response.data.success) {
        const itemsData = response.data.data.data || [];
        setInventoryItems(itemsData);
      } else {
        console.error('Failed to fetch inventory items:', response.data.message);
        setInventoryItems([]);
      }
    } catch (error) {
      console.error('Error fetching inventory items:', error);
      setInventoryItems([]);
    }
  };

  const fetchRawMaterialCategories = async () => {
    try {
      const response = await axios.get('/api/stock/inventory-categories', {
        headers: { Authorization: `Bearer ${token}` },
        params: { type: 'raw_material', status: 'active' },
      });

      if (response.data?.success) {
        const list = Array.isArray(response.data.data) ? response.data.data : [];
        setDbRawMaterialCategories(
          list
            .map((category: { name?: string }) => String(category?.name || '').trim())
            .filter((name: string) => name.length > 0)
        );
      }
    } catch (error) {
      console.error('Error fetching inventory categories:', error);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (formData.items.length === 0) {
      showAlertModal('Validation', 'Please add at least one order item.', 'error');
      return;
    }

    const invalidIndex = formData.items.findIndex((item) => {
      const hasSelectedItem = Number(item.inventory_item_id) > 0;
      const hasTypedItem = item.item_name.trim().length > 0;
      return !hasSelectedItem && !hasTypedItem;
    });

    if (invalidIndex >= 0) {
      showAlertModal('Validation', `Item ${invalidIndex + 1}: select an available stock item or type a new item name.`, 'error');
      return;
    }

    try {
      await axios.post('/api/purchasing/purchase-orders', {
        ...formData,
        supplier_id: Number(formData.supplier_id),
        items: formData.items.map((item) => ({
          inventory_item_id: item.inventory_item_id || null,
          item_name: item.item_name.trim() || null,
          item_code: item.item_code.trim() || null,
          item_unit: item.item_unit.trim() || null,
          unit_price: Number(item.unit_price) || 0,
          quantity: Number(item.quantity) || 0,
        })),
      }, {
        headers: { Authorization: `Bearer ${token}` }
      });
      setShowForm(false);
      setFormData({
        supplier_id: '',
        purchase_type: 'raw_material',
        order_date: new Date().toISOString().split('T')[0],
        expected_delivery_date: '',
        notes: '',
        items: [],
      });
      fetchPurchaseOrders();
    } catch (error: unknown) {
      console.error('Error creating purchase order:', error);
      let firstErrorMessage = '';
      if (isAxiosError(error)) {
        const errorsObject = error.response?.data?.errors;
        if (errorsObject && typeof errorsObject === 'object' && !Array.isArray(errorsObject)) {
          const firstError = Object.values(errorsObject)[0];
          if (Array.isArray(firstError) && typeof firstError[0] === 'string') {
            firstErrorMessage = firstError[0];
          }
        }
      }
      showAlertModal('Create Purchase Order Failed', firstErrorMessage || getApiErrorMessage(error, 'Failed to create purchase order.'), 'error');
    }
  };

  const changePurchaseType = (next: PurchaseType) => {
    if (next === formData.purchase_type) return;
    const typeOf = (id: number) => inventoryItems.find((inv) => inv.id === id)?.type;
    const kept = formData.items.filter((it) => !it.inventory_item_id || typeOf(it.inventory_item_id) === next);
    const dropped = formData.items.length - kept.length;
    setFormData({ ...formData, purchase_type: next, items: kept });
    if (dropped > 0) {
      const label = PURCHASE_TYPES.find((t) => t.key === next)?.label.toLowerCase();
      showAlertModal('Items removed', `${dropped} ${dropped === 1 ? 'item was' : 'items were'} taken off the order because this order is now for ${label}. Put them on a separate order.`, 'info');
    }
  };

  const addItem = () => {
    setFormData({
      ...formData,
      items: [...formData.items, { inventory_item_id: 0, item_name: '', item_code: '', item_unit: 'pieces', unit_price: 0, quantity: 1 }],
    });
  };

  const updateItem = (index: number, field: keyof OrderItem, value: OrderItem[keyof OrderItem]) => {
    const sanitizeNumber = (raw: unknown) => {
      const parsed = typeof raw === 'number' ? raw : Number(raw);
      return Number.isFinite(parsed) ? parsed : 0;
    };

    const safeValue =
      field === 'quantity' || field === 'unit_price'
        ? sanitizeNumber(value)
        : value;

    const updatedItems = [...formData.items];
    updatedItems[index] = { ...updatedItems[index], [field]: safeValue };
    setFormData({ ...formData, items: updatedItems });
  };

  const removeItem = (index: number) => {
    const updatedItems = formData.items.filter((_, i) => i !== index);
    setFormData({ ...formData, items: updatedItems });
    if (activeSuggestionRow === index) {
      setActiveSuggestionRow(null);
      setHighlightedSuggestionIndex(-1);
    }
  };

  const getItemSuggestions = (query: string, currentItemId: number) => {
    const search = query.trim().toLowerCase();
    const ranked = inventoryItems
      .filter((invItem) => invItem.type === formData.purchase_type)
      .filter((invItem) => {
        if (!search) return true;
        const haystack = [
          invItem.name,
          invItem.code,
          invItem.category,
          invItem.unit,
          invItem.type,
          invItem.supplier_name,
        ]
          .map((value) => String(value || '').toLowerCase())
          .join(' ');
        return haystack.includes(search);
      })
      .sort((a, b) => {
        const aName = String(a.name || '').toLowerCase();
        const bName = String(b.name || '').toLowerCase();
        const aStarts = search ? aName.startsWith(search) : false;
        const bStarts = search ? bName.startsWith(search) : false;
        if (aStarts !== bStarts) return aStarts ? -1 : 1;
        if (a.id === currentItemId) return -1;
        if (b.id === currentItemId) return 1;
        return aName.localeCompare(bName);
      });

    return ranked.slice(0, 8);
  };

  const applyInventoryItemToRow = (index: number, selected: InventoryItem) => {
    const updatedItems = [...formData.items];
    updatedItems[index] = {
      ...updatedItems[index],
      inventory_item_id: selected.id,
      item_name: selected.name,
      item_code: selected.code,
      item_unit: selected.unit || 'pieces',
      unit_price: Number(selected.unit_price) || 0,
    };
    setFormData({ ...formData, items: updatedItems });
    setActiveSuggestionRow(null);
    setHighlightedSuggestionIndex(-1);
  };

  const handleInventorySelect = (index: number, rawValue: string) => {
    const inventoryItemId = parseInt(rawValue, 10) || 0;
    const selected = inventoryItems.find((inv) => inv.id === inventoryItemId);

    if (selected) {
      applyInventoryItemToRow(index, selected);
      return;
    }

    updateItem(index, 'inventory_item_id', 0);
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'pending': return 'bg-yellow-100 text-yellow-800';
      case 'approved': return 'bg-blue-100 text-blue-800';
      case 'received': return 'bg-green-100 text-green-800';
      case 'cancelled': return 'bg-red-100 text-red-800';
      default: return 'bg-stone-100 text-stone-800';
    }
  };

  const viewOrder = (order: PurchaseOrder) => {
    setSelectedOrder(order);
    setShowOrderDetails(true);
  };

  const printOrder = async (order: PurchaseOrder, size: PaperSize = poPaperSize) => {
    if (!token) return;
    // Open the tab during the click so pop-up blockers allow it, then load the PDF into it.
    const tab = window.open('', '_blank');
    try {
      setPrintingOrderId(order.id);
      const response = await axios.get(`/api/purchasing/purchase-orders/${order.id}/print`, {
        headers: { Authorization: `Bearer ${token}` },
        params: { size },
        responseType: 'blob',
        timeout: 60000,
      });
      const url = window.URL.createObjectURL(new Blob([response.data], { type: 'application/pdf' }));
      if (tab) {
        tab.location.href = url;
      } else {
        const link = document.createElement('a');
        link.href = url;
        link.download = `${order.order_number}_${size}.pdf`;
        document.body.appendChild(link);
        link.click();
        link.remove();
      }
      setTimeout(() => window.URL.revokeObjectURL(url), 60000);
    } catch (error) {
      tab?.close();
      console.error('Error printing purchase order:', error);
      showAlertModal('Could not print', 'The purchase order could not be prepared for printing. Please try again.', 'error');
    } finally {
      setPrintingOrderId(null);
    }
  };

  const resetRawMaterialForm = () => {
    setRawMaterialSkuManuallyEdited(false);
    setRawMaterialFormData({
      name: '',
      code: '',
      category: '',
      unit: '',
      description: '',
      current_stock: 0,
      minimum_stock: 0,
      maximum_stock: 0,
      status: 'active',
      unit_price: 0,
      sell_price: '',
      supplier_id: '',
    });
  };

  const generateRawMaterialSkuCode = (name: string) => {
    const prefix = 'RM';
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

    const nextSerial = inventoryItems
      .map((item) => {
        const match = String(item.code || '').toUpperCase().match(pattern);
        return match ? Number(match[1]) : 0;
      })
      .reduce((max, current) => Math.max(max, current), 0) + 1;

    return `${prefix}-${normalizedCore}-${String(nextSerial).padStart(3, '0')}`;
  };

  useEffect(() => {
    if (!showRawMaterialModal || rawMaterialSkuManuallyEdited) return;

    const autoCode = generateRawMaterialSkuCode(rawMaterialFormData.name);
    setRawMaterialFormData((prev) => {
      if (prev.code === autoCode) return prev;
      return { ...prev, code: autoCode };
    });
  }, [rawMaterialFormData.name, showRawMaterialModal, rawMaterialSkuManuallyEdited, inventoryItems]);

  const submitRawMaterial = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!rawMaterialFormData.name.trim() || !rawMaterialFormData.code.trim()) {
      showAlertModal('Validation', 'Item name and item code are required.', 'error');
      return;
    }

    try {
      setSavingRawMaterial(true);
      const payload = {
        name: rawMaterialFormData.name.trim(),
        code: rawMaterialFormData.code.trim().toUpperCase(),
        description: rawMaterialFormData.description.trim() || null,
        type: 'raw_material',
        category: rawMaterialFormData.category.trim(),
        unit: rawMaterialFormData.unit,
        current_stock: Number(rawMaterialFormData.current_stock) || 0,
        minimum_stock: Number(rawMaterialFormData.minimum_stock) || 0,
        maximum_stock: Number(rawMaterialFormData.maximum_stock) || 0,
        unit_price: Number(rawMaterialFormData.unit_price) || 0,
        sell_price: rawMaterialFormData.sell_price.trim() === '' ? null : Number(rawMaterialFormData.sell_price),
        supplier_id: rawMaterialFormData.supplier_id ? Number(rawMaterialFormData.supplier_id) : null,
        supplier_name: suppliers.find((supplier) => String(supplier.id) === rawMaterialFormData.supplier_id)?.name || '',
        location: '',
        expiry_date: null,
        status: rawMaterialFormData.status,
      };

      const response = await axios.post('/api/stock/inventory', payload, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!response.data?.success) {
        throw new Error(response.data?.message || 'Failed to create raw material item.');
      }

      await fetchInventoryItems();
      setShowRawMaterialModal(false);
      resetRawMaterialForm();
      showAlertModal('Raw Material Added', 'Raw material registered successfully. You can now select it in Order Items.', 'success');
    } catch (error: unknown) {
      console.error('Error creating raw material item:', error);
      let firstErrorMessage = '';
      if (isAxiosError(error)) {
        const errorsObject = error.response?.data?.errors;
        if (errorsObject && typeof errorsObject === 'object' && !Array.isArray(errorsObject)) {
          const firstError = Object.values(errorsObject)[0];
          if (Array.isArray(firstError) && typeof firstError[0] === 'string') {
            firstErrorMessage = firstError[0];
          }
        }
      }
      showAlertModal('Create Raw Material Failed', firstErrorMessage || getApiErrorMessage(error, 'Failed to create raw material item.'), 'error');
    } finally {
      setSavingRawMaterial(false);
    }
  };

  const addCategorySuggestion = async () => {
    const normalized = rawMaterialFormData.category.trim().replace(/\s+/g, ' ');

    if (!normalized) {
      showAlertModal('Validation', 'Type a category name first.', 'error');
      return;
    }

    try {
      setSavingCategory(true);
      const response = await axios.post('/api/stock/inventory-categories', {
        name: normalized,
        type: 'raw_material',
        status: 'active',
      }, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!response.data?.success) {
        throw new Error(response.data?.message || 'Failed to save category.');
      }

      const savedName = String(response.data?.data?.name || normalized).trim();

      setRawMaterialFormData((prev) => ({ ...prev, category: savedName }));
      setDbRawMaterialCategories((prev) => {
        if (prev.some((item) => item.toLowerCase() === savedName.toLowerCase())) {
          return prev;
        }
        return [...prev, savedName];
      });
      setCustomRawMaterialCategories((prev) => prev.filter((item) => item.toLowerCase() !== savedName.toLowerCase()));
      showAlertModal('Category Saved', 'Category saved to database successfully.', 'success');
    } catch (error: unknown) {
      console.error('Error saving category:', error);
      let firstErrorMessage = '';
      if (isAxiosError(error)) {
        const errorsObject = error.response?.data?.errors;
        if (errorsObject && typeof errorsObject === 'object' && !Array.isArray(errorsObject)) {
          const firstError = Object.values(errorsObject)[0];
          if (Array.isArray(firstError) && typeof firstError[0] === 'string') {
            firstErrorMessage = firstError[0];
          }
        }
      }
      showAlertModal('Save Category Failed', firstErrorMessage || getApiErrorMessage(error, 'Failed to save category.'), 'error');
    } finally {
      setSavingCategory(false);
    }
  };

  const isPurchaseOrderFormDirty =
    formData.supplier_id !== '' ||
    formData.expected_delivery_date !== '' ||
    formData.notes.trim() !== '' ||
    formData.items.length > 0;

  const isRawMaterialFormDirty =
    rawMaterialFormData.name.trim() !== '' ||
    rawMaterialFormData.code.trim() !== '' ||
    rawMaterialFormData.category.trim() !== '' ||
    rawMaterialFormData.unit !== '' ||
    rawMaterialFormData.description.trim() !== '' ||
    Number(rawMaterialFormData.current_stock) > 0 ||
    Number(rawMaterialFormData.minimum_stock) > 0 ||
    Number(rawMaterialFormData.maximum_stock) > 0 ||
    Number(rawMaterialFormData.unit_price) > 0 ||
    rawMaterialFormData.sell_price.trim() !== '' ||
    rawMaterialFormData.supplier_id !== '';

  const requestClosePurchaseOrderForm = () => {
    if (!isPurchaseOrderFormDirty) {
      setShowForm(false);
      return;
    }

    openConfirmModal(
      'Discard Purchase Order Draft?',
      'You have unsaved purchase order details. Do you want to close this form without saving?',
      () => setShowForm(false)
    );
  };

  const requestCloseRawMaterialForm = () => {
    if (!isRawMaterialFormDirty) {
      setShowRawMaterialModal(false);
      return;
    }

    openConfirmModal(
      'Discard Raw Material Draft?',
      'You have unsaved raw material details. Do you want to close this form without saving?',
      () => {
        setShowRawMaterialModal(false);
        resetRawMaterialForm();
      }
    );
  };

  const requestRemovePurchaseOrder = (order: PurchaseOrder) => {
    openConfirmModal(
      'Remove Purchase Order?',
      `This will permanently remove ${order.order_number}. Do you want to continue?`,
      async () => {
        setDeletingOrderId(order.id);
        try {
          await axios.delete(`/api/purchasing/purchase-orders/${order.id}`, {
            headers: { Authorization: `Bearer ${token}` },
          });

          setPurchaseOrders((prev) => prev.filter((po) => po.id !== order.id));

          if (selectedOrder?.id === order.id) {
            setSelectedOrder(null);
            setShowOrderDetails(false);
          }

          showAlertModal('Purchase Order Removed', `${order.order_number} was removed successfully.`, 'success');
        } catch (error: unknown) {
          console.error('Error removing purchase order:', error);
          let firstErrorMessage = '';
          if (isAxiosError(error)) {
            const errorsObject = error.response?.data?.errors;
            if (errorsObject && typeof errorsObject === 'object' && !Array.isArray(errorsObject)) {
              const firstError = Object.values(errorsObject)[0];
              if (Array.isArray(firstError) && typeof firstError[0] === 'string') {
                firstErrorMessage = firstError[0];
              }
            }
          }
          showAlertModal('Remove Purchase Order Failed', firstErrorMessage || getApiErrorMessage(error, 'Failed to remove purchase order.'), 'error');
        } finally {
          setDeletingOrderId(null);
        }
      }
    );
  };

  if (loading) {
    return <div className="text-center py-8">Loading...</div>;
  }

  const modalLabelClass = 'mb-1 block text-xs font-medium text-stone-600';
  const modalInputClass = 'block w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder-stone-400 outline-none transition focus:border-stone-500 focus:ring-2 focus:ring-emerald-600/20';
  const modalSelectClass = 'block w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 outline-none transition focus:border-stone-500 focus:ring-2 focus:ring-emerald-600/20';
  const totalOrders = purchaseOrders.length;
  const pendingOrders = purchaseOrders.filter((order) => order.status === 'pending').length;
  const approvedOrders = purchaseOrders.filter((order) => order.status === 'approved').length;
  const totalOrderValue = purchaseOrders.reduce((sum, order) => sum + Number(order.total_amount || 0), 0);
  const sortedPurchaseOrders = [...purchaseOrders].sort((a, b) => {
    const dateA = new Date(a.created_at || a.order_date).getTime();
    const dateB = new Date(b.created_at || b.order_date).getTime();
    if (dateA !== dateB) return dateB - dateA;
    return b.id - a.id;
  });

  return (
    <div>
      {isWidgetVisible('purchasing-po-hero-card') && <div className="page-enter mb-8 space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-stone-900">Purchase orders</h2>
            <p className="mt-0.5 max-w-2xl text-sm text-stone-500">Raw materials, finished products and office assets, from request to approval.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setShowForm(true)}
              className="rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
            >
              New purchase order
            </button>
            <button
              onClick={() => router.push('/dashboard/purchasing/grn')}
              className="rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 transition-colors hover:bg-stone-100"
            >
              Receive goods
            </button>
            {!widgetControlsLocked && <button type="button" onClick={() => stageWidgetVisibilityChange('purchasing-po-hero-card', false)} className="inline-flex h-7 w-7 items-center justify-center rounded-md text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700" aria-label="Hide header" title="Hide">×</button>}
          </div>
        </div>
        <dl className="grid grid-cols-1 divide-y divide-stone-100 rounded-lg border border-stone-200 bg-white sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <div className="px-5 py-4">
            <dt className="text-sm text-stone-500">Orders</dt>
            <dd className="mt-1 text-3xl font-semibold tabular-nums tracking-tight text-stone-900">{totalOrders}</dd>
            <dd className="mt-0.5 text-xs tabular-nums text-stone-500">LKR {totalOrderValue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} in total</dd>
          </div>
          <div className="px-5 py-4">
            <dt className="text-sm text-stone-500">Pending</dt>
            <dd className={`mt-1 text-3xl font-semibold tabular-nums tracking-tight ${pendingOrders > 0 ? 'text-amber-700' : 'text-stone-900'}`}>{pendingOrders}</dd>
            <dd className="mt-0.5 text-xs text-stone-500">Waiting for approval or delivery</dd>
          </div>
          <div className="px-5 py-4">
            <dt className="text-sm text-stone-500">Approved</dt>
            <dd className="mt-1 text-3xl font-semibold tabular-nums tracking-tight text-stone-900">{approvedOrders}</dd>
            <dd className="mt-0.5 text-xs text-stone-500">Ready to receive</dd>
          </div>
        </dl>
      </div>}

      {/* Add Purchase Order Modal */}
      {isWidgetVisible('purchasing-po-form-modal-pane') && showForm && (() => {
        const poLines = formData.items;
        const poTotal = poLines.reduce((sum, it) => sum + (Number(it.quantity) || 0) * (Number(it.unit_price) || 0), 0);
        const selectedSupplier = suppliers.find((s) => String(s.id) === String(formData.supplier_id));
        const fmt = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const cell = 'w-full rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-sm text-stone-900 outline-none transition focus:border-stone-500 focus:ring-2 focus:ring-emerald-600/20';
        // Typing a name unlinks the line from stock in one update (two separate updates overwrote each other).
        const setLineName = (index: number, value: string) =>
          setFormData((prev) => ({
            ...prev,
            items: prev.items.map((it, i) => (i === index ? { ...it, item_name: value, inventory_item_id: value.trim() && it.inventory_item_id ? 0 : it.inventory_item_id } : it)),
          }));

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/50 p-4" role="dialog" aria-modal="true" aria-labelledby="po-form-title">
            <form onSubmit={handleSubmit} className="flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-lg border border-stone-200 bg-white text-stone-900 shadow-xl">
              {/* Header */}
              <div className="flex items-start justify-between gap-4 border-b border-stone-200 px-6 py-4">
                <div>
                  <h3 id="po-form-title" className="text-lg font-semibold">
                    New purchase order
                  </h3>
                  <p className="text-sm text-stone-500">Choose the supplier, then add what you are ordering. Fields marked <span className="text-rose-600">*</span> are required.</p>
                </div>
                <button type="button" onClick={requestClosePurchaseOrderForm} className="rounded-md p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Close">
                  <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18 18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>

              <div className="flex-1 overflow-y-auto">
                {/* 1. Order details */}
                <section className="grid gap-4 border-b border-stone-200 px-6 py-5 md:grid-cols-[180px_minmax(0,1fr)] md:gap-8">
                  <div>
                    <h4 className="text-sm font-semibold">Order details</h4>
                    <p className="mt-1 text-xs text-stone-500">Who you are buying from and when it should arrive.</p>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <fieldset className="sm:col-span-2 lg:col-span-4">
                      <legend className={modalLabelClass}>
                        What are you buying? <span className="text-rose-600">*</span>
                      </legend>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {PURCHASE_TYPES.map((t) => {
                          const on = formData.purchase_type === t.key;
                          return (
                            <label
                              key={t.key}
                              className={`flex cursor-pointer items-start gap-3 rounded-md border px-3 py-2.5 transition ${on ? 'border-emerald-600 bg-emerald-50/60 ring-1 ring-emerald-600' : 'border-stone-300 hover:border-stone-400'}`}
                            >
                              <input
                                type="radio"
                                name="po-purchase-type"
                                value={t.key}
                                checked={on}
                                onChange={() => changePurchaseType(t.key)}
                                className="mt-1 accent-emerald-600"
                              />
                              <span>
                                <span className="block text-sm font-medium text-stone-900">{t.label}</span>
                                <span className="block text-xs text-stone-500">{t.hint}</span>
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </fieldset>
                    <div className="sm:col-span-2">
                      <label htmlFor="po-supplier" className={modalLabelClass}>
                        Supplier <span className="text-rose-600">*</span>
                      </label>
                      <select
                        id="po-supplier"
                        value={formData.supplier_id}
                        onChange={(e) => setFormData({ ...formData, supplier_id: e.target.value })}
                        className={modalSelectClass}
                        required
                      >
                        <option value="">{suppliers.length === 0 ? 'No suppliers yet' : 'Select supplier'}</option>
                        {/* Inactive suppliers are left out, unless already chosen on this order. */}
                        {suppliers
                          .filter((supplier) => supplier.status !== 'inactive' || String(supplier.id) === String(formData.supplier_id))
                          .map((supplier) => (
                          <option key={supplier.id} value={supplier.id}>
                            {supplier.name}
                          </option>
                        ))}
                      </select>
                      {selectedSupplier && (
                        <p className="mt-1 truncate text-xs text-stone-500">
                          {[selectedSupplier.contact_person, selectedSupplier.phone, selectedSupplier.email].filter(Boolean).join(' · ') || 'No contact details'}
                        </p>
                      )}
                    </div>
                    <div>
                      <label htmlFor="po-date" className={modalLabelClass}>
                        Order date <span className="text-rose-600">*</span>
                      </label>
                      <input
                        id="po-date"
                        type="date"
                        value={formData.order_date}
                        onChange={(e) => setFormData({ ...formData, order_date: e.target.value })}
                        className={modalInputClass}
                        required
                      />
                    </div>
                    <div>
                      <label htmlFor="po-delivery" className={modalLabelClass}>
                        Expected delivery
                      </label>
                      <input
                        id="po-delivery"
                        type="date"
                        value={formData.expected_delivery_date}
                        min={formData.order_date || undefined}
                        onChange={(e) => setFormData({ ...formData, expected_delivery_date: e.target.value })}
                        className={modalInputClass}
                      />
                    </div>
                    <div className="sm:col-span-2 lg:col-span-4">
                      <label htmlFor="po-notes" className={modalLabelClass}>
                        Notes for the supplier
                      </label>
                      <textarea
                        id="po-notes"
                        value={formData.notes}
                        onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                        className={modalInputClass}
                        rows={2}
                        placeholder="Optional, e.g. delivery instructions"
                      />
                    </div>
                  </div>
                </section>

                {/* 2. Items */}
                <section className="px-6 py-5">
                  <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
                    <div>
                      <h4 className="text-sm font-semibold">Items</h4>
                      <p className="mt-1 text-xs text-stone-500">
                        Type to search your {formData.purchase_type === 'finished_good' ? 'finished products' : 'raw materials'}. If an item is not found, keep typing its name and it is added to stock as a new{' '}
                        {formData.purchase_type === 'finished_good' ? 'finished product' : 'raw material'}.
                      </p>
                    </div>
                    {formData.purchase_type === 'raw_material' && (
                    <button
                      type="button"
                      onClick={() => {
                        resetRawMaterialForm();
                        setShowRawMaterialModal(true);
                      }}
                      className="text-xs font-medium text-stone-600 underline-offset-2 hover:text-stone-900 hover:underline"
                    >
                      Register a raw material with full details
                    </button>
                    )}
                  </div>

                  <div className="rounded-md border border-stone-200">
                    <table className="min-w-full">
                      <thead className="border-b border-stone-200 bg-stone-50 text-left text-xs font-medium text-stone-500">
                        <tr>
                          <th className="w-8 px-3 py-2">#</th>
                          <th className="px-3 py-2">
                            Item <span className="text-rose-600">*</span>
                          </th>
                          <th className="w-36 px-3 py-2">Unit</th>
                          <th className="w-28 px-3 py-2 text-right">
                            Quantity <span className="text-rose-600">*</span>
                          </th>
                          <th className="w-36 px-3 py-2 text-right">
                            Unit price (LKR) <span className="text-rose-600">*</span>
                          </th>
                          <th className="w-32 px-3 py-2 text-right">Amount</th>
                          <th className="w-10 px-2 py-2">
                            <span className="sr-only">Remove</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {poLines.length === 0 && (
                          <tr>
                            <td colSpan={7} className="px-3 py-8 text-center text-sm text-stone-500">
                              No items yet.{' '}
                              <button type="button" onClick={addItem} className="font-medium text-stone-900 underline underline-offset-2">
                                Add the first item
                              </button>
                            </td>
                          </tr>
                        )}
                        {poLines.map((item, index) => {
                          const suggestions = getItemSuggestions(item.item_name, item.inventory_item_id);
                          const showSuggestions = activeSuggestionRow === index && suggestions.length > 0;
                          const linked = inventoryItems.find((inv) => inv.id === item.inventory_item_id);
                          const amount = (Number(item.quantity) || 0) * (Number(item.unit_price) || 0);
                          return (
                            <tr key={index} className="align-top">
                              <td className="px-3 py-3 text-sm text-stone-400">{index + 1}</td>
                              <td className="px-3 py-2">
                                <div className="relative">
                                  <input
                                    type="text"
                                    aria-label={`Item ${index + 1}`}
                                    value={item.item_name}
                                    onFocus={() => {
                                      setActiveSuggestionRow(index);
                                      setHighlightedSuggestionIndex(0);
                                    }}
                                    onBlur={() => {
                                      setTimeout(() => {
                                        setActiveSuggestionRow((prev) => (prev === index ? null : prev));
                                        setHighlightedSuggestionIndex(-1);
                                      }, 120);
                                    }}
                                    onKeyDown={(e) => {
                                      if (!showSuggestions) return;
                                      if (e.key === 'ArrowDown') {
                                        e.preventDefault();
                                        setHighlightedSuggestionIndex((prev) => Math.min(prev + 1, suggestions.length - 1));
                                      }
                                      if (e.key === 'ArrowUp') {
                                        e.preventDefault();
                                        setHighlightedSuggestionIndex((prev) => Math.max(prev - 1, 0));
                                      }
                                      if (e.key === 'Enter' && highlightedSuggestionIndex >= 0 && highlightedSuggestionIndex < suggestions.length) {
                                        e.preventDefault();
                                        applyInventoryItemToRow(index, suggestions[highlightedSuggestionIndex]);
                                      }
                                      if (e.key === 'Escape') {
                                        setActiveSuggestionRow(null);
                                        setHighlightedSuggestionIndex(-1);
                                      }
                                    }}
                                    onChange={(e) => {
                                      setLineName(index, e.target.value);
                                      setActiveSuggestionRow(index);
                                      setHighlightedSuggestionIndex(0);
                                    }}
                                    className={cell}
                                    placeholder="Search by name, code or category"
                                    required
                                    autoComplete="off"
                                  />
                                  {showSuggestions && (
                                    <div className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-md border border-stone-200 bg-white py-1 shadow-lg">
                                      {suggestions.map((s, si) => (
                                        <button
                                          type="button"
                                          key={s.id}
                                          onMouseDown={(e) => {
                                            e.preventDefault();
                                            applyInventoryItemToRow(index, s);
                                          }}
                                          className={`block w-full px-3 py-1.5 text-left ${highlightedSuggestionIndex === si ? 'bg-stone-100' : 'hover:bg-stone-50'}`}
                                        >
                                          <span className="block text-sm text-stone-900">{s.name}</span>
                                          <span className="block text-xs text-stone-500">
                                            {s.code} · {Number(s.current_stock || 0).toLocaleString()} {s.unit || 'pieces'} in stock · last price LKR {fmt(Number(s.unit_price || 0))}
                                          </span>
                                        </button>
                                      ))}
                                    </div>
                                  )}
                                </div>
                                {linked ? (
                                  <p className="mt-1 text-xs text-stone-500">
                                    {linked.code} · {Number(linked.current_stock || 0).toLocaleString()} {linked.unit || ''} in stock
                                    {Number(linked.minimum_stock || 0) > 0 && Number(linked.current_stock || 0) <= Number(linked.minimum_stock || 0) && (
                                      <span className="ml-1 text-amber-700">· below minimum</span>
                                    )}
                                  </p>
                                ) : item.item_name.trim() ? (
                                  <div className="mt-1 flex items-center gap-2 text-xs">
                                    <span className="rounded bg-amber-50 px-1.5 py-0.5 font-medium text-amber-800">New item</span>
                                    <input
                                      type="text"
                                      aria-label={`Code for new item ${index + 1}`}
                                      value={item.item_code}
                                      onChange={(e) => updateItem(index, 'item_code', e.target.value.toUpperCase())}
                                      className="w-36 rounded border border-stone-300 px-2 py-0.5 text-xs outline-none focus:border-stone-500"
                                      placeholder="Code (auto if empty)"
                                    />
                                  </div>
                                ) : null}
                              </td>
                              <td className="px-3 py-2">
                                <select
                                  aria-label={`Unit ${index + 1}`}
                                  value={item.item_unit}
                                  onChange={(e) => updateItem(index, 'item_unit', e.target.value)}
                                  className={cell}
                                >
                                  <option value="pieces">Pieces</option>
                                  <option value="kg">Kilograms (kg)</option>
                                  <option value="g">Grams (g)</option>
                                  <option value="liters">Litres</option>
                                  <option value="ml">Millilitres (ml)</option>
                                  <option value="bags">Bags</option>
                                  <option value="boxes">Boxes</option>
                                  <option value="meters">Metres</option>
                                  <option value="feet">Feet</option>
                                  {!['pieces', 'kg', 'g', 'liters', 'ml', 'bags', 'boxes', 'meters', 'feet'].includes(item.item_unit) && item.item_unit && (
                                    <option value={item.item_unit}>{item.item_unit}</option>
                                  )}
                                </select>
                              </td>
                              <td className="px-3 py-2">
                                <input
                                  type="number"
                                  aria-label={`Quantity ${index + 1}`}
                                  value={Number.isFinite(Number(item.quantity)) ? item.quantity : 0}
                                  onChange={(e) => updateItem(index, 'quantity', parseFloat(e.target.value) || 0)}
                                  className={`${cell} text-right tabular-nums`}
                                  min="0.01"
                                  step="0.01"
                                  required
                                />
                              </td>
                              <td className="px-3 py-2">
                                <input
                                  type="number"
                                  aria-label={`Unit price ${index + 1}`}
                                  value={Number.isFinite(Number(item.unit_price)) ? item.unit_price : 0}
                                  onChange={(e) => updateItem(index, 'unit_price', parseFloat(e.target.value) || 0)}
                                  className={`${cell} text-right tabular-nums`}
                                  min="0"
                                  step="0.01"
                                  required
                                />
                              </td>
                              <td className="px-3 py-3 text-right text-sm tabular-nums text-stone-900">{fmt(amount)}</td>
                              <td className="px-2 py-2.5 text-right">
                                <button
                                  type="button"
                                  onClick={() => removeItem(index)}
                                  className="rounded p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                                  aria-label={`Remove item ${index + 1}`}
                                >
                                  <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18 18 6M6 6l12 12" />
                                  </svg>
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    <div className="flex items-center justify-between border-t border-stone-200 px-3 py-2">
                      <button type="button" onClick={addItem} className="text-sm font-medium text-stone-700 hover:text-stone-900">
                        + Add item
                      </button>
                      {poLines.length > 0 && (
                        <p className="text-sm text-stone-600">
                          Total <span className="ml-2 font-semibold tabular-nums text-stone-900">LKR {fmt(poTotal)}</span>
                        </p>
                      )}
                    </div>
                  </div>
                </section>
              </div>

              {/* Footer */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 bg-stone-50 px-6 py-3">
                <p className="text-sm text-stone-600">
                  {poLines.length} item{poLines.length === 1 ? '' : 's'} · <span className="font-semibold text-stone-900">LKR {fmt(poTotal)}</span>
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={requestClosePurchaseOrderForm}
                    className="inline-flex items-center justify-center rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={poLines.length === 0}
                    className="inline-flex items-center justify-center rounded-md bg-stone-900 px-5 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Create order
                  </button>
                </div>
              </div>
            </form>
          </div>
        );
      })()}

      {isWidgetVisible('purchasing-po-raw-material-modal-pane') && showRawMaterialModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-stone-950/65 p-4">
          <div className="relative w-full max-w-5xl overflow-hidden rounded-lg border border-stone-200 bg-white">
            <div className="absolute inset-x-0 top-0 h-44 bg-stone-900"></div>
            <div className="relative max-h-[90vh] overflow-y-auto">
              <div className="flex items-start justify-between gap-4 px-6 pb-6 pt-7 text-white sm:px-8">
                <div>
                  <div className="mb-4 inline-flex h-12 w-12 items-center justify-center rounded-lg border border-stone-200 bg-white/15 text-2xl">📦</div>
                  <h3 className="text-2xl font-semibold tracking-tight sm:text-3xl">Add Item to Raw Material Store</h3>
                  <p className="mt-2 max-w-2xl text-sm text-white/85 sm:text-base">
                    Capture stock identity, controls, and pricing in one polished workspace built for daily inventory operations.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={requestCloseRawMaterialForm}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-stone-200 bg-white/10 text-white transition hover:bg-white/20"
                >
                  <span className="text-2xl">&times;</span>
                </button>
              </div>

              <form onSubmit={submitRawMaterial} className="px-6 pb-6 sm:px-8 sm:pb-8">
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
                          value={rawMaterialFormData.name}
                          onChange={(e) => setRawMaterialFormData((prev) => ({ ...prev, name: e.target.value }))}
                          className={modalInputClass}
                          placeholder="Enter item name"
                        />
                      </div>

                      <div>
                        <label className={modalLabelClass}>Item Code/SKU *</label>
                        <input
                          type="text"
                          required
                          value={rawMaterialFormData.code}
                          onChange={(e) => {
                            setRawMaterialSkuManuallyEdited(true);
                            setRawMaterialFormData((prev) => ({ ...prev, code: e.target.value.toUpperCase() }));
                          }}
                          className={modalInputClass}
                          placeholder="Enter unique code"
                        />
                      </div>

                      <div>
                        <label className={modalLabelClass}>Category</label>
                        <input
                          type="text"
                          value={rawMaterialFormData.category}
                          onChange={(e) => setRawMaterialFormData((prev) => ({ ...prev, category: e.target.value }))}
                          className={modalInputClass}
                          placeholder="Enter category"
                          list="raw-material-category-suggestions"
                        />
                        <datalist id="raw-material-category-suggestions">
                          {suggestedRawMaterialCategories.map((category) => (
                            <option key={category} value={category} />
                          ))}
                        </datalist>
                        <button
                          type="button"
                          onClick={addCategorySuggestion}
                          disabled={savingCategory}
                          className="mt-2 inline-flex items-center rounded-lg border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-semibold text-stone-800 transition hover:bg-stone-100"
                        >
                          {savingCategory ? 'Saving...' : 'Add Category'}
                        </button>
                      </div>

                      <div>
                        <label className={modalLabelClass}>Unit *</label>
                        <select
                          required
                          value={rawMaterialFormData.unit}
                          onChange={(e) => setRawMaterialFormData((prev) => ({ ...prev, unit: e.target.value }))}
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
                          value={rawMaterialFormData.description}
                          onChange={(e) => setRawMaterialFormData((prev) => ({ ...prev, description: e.target.value }))}
                          className={`${modalInputClass} min-h-[110px]`}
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
                            value={rawMaterialFormData.current_stock}
                            onChange={(e) => setRawMaterialFormData((prev) => ({ ...prev, current_stock: Number(e.target.value) || 0 }))}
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
                            value={rawMaterialFormData.minimum_stock}
                            onChange={(e) => setRawMaterialFormData((prev) => ({ ...prev, minimum_stock: Number(e.target.value) || 0 }))}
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
                            value={rawMaterialFormData.maximum_stock}
                            onChange={(e) => setRawMaterialFormData((prev) => ({ ...prev, maximum_stock: Number(e.target.value) || 0 }))}
                            className={modalInputClass}
                            placeholder="0.00"
                          />
                        </div>
                        <div>
                          <label className={modalLabelClass}>Status</label>
                          <select
                            value={rawMaterialFormData.status}
                            onChange={(e) => setRawMaterialFormData((prev) => ({ ...prev, status: e.target.value as 'active' | 'inactive' }))}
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
                            value={rawMaterialFormData.unit_price}
                            onChange={(e) => setRawMaterialFormData((prev) => ({ ...prev, unit_price: Number(e.target.value) || 0 }))}
                            className={modalInputClass}
                            placeholder="0.00"
                          />
                        </div>
                        <div>
                          <label className={modalLabelClass}>Sell Price (LKR)</label>
                          <input
                            type="text"
                            value={rawMaterialFormData.sell_price}
                            onChange={(e) => setRawMaterialFormData((prev) => ({ ...prev, sell_price: e.target.value }))}
                            className={modalInputClass}
                            placeholder="0.00"
                          />
                        </div>
                        <div>
                          <label className={modalLabelClass}>Supplier</label>
                          <select
                            value={rawMaterialFormData.supplier_id}
                            onChange={(e) => setRawMaterialFormData((prev) => ({ ...prev, supplier_id: e.target.value }))}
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
                      </div>
                    </section>
                  </div>
                </div>

                <div className="sticky bottom-0 -mx-6 mt-6 flex justify-end gap-3 border-t border-stone-200 bg-white px-6 py-4 sm:-mx-8 sm:px-8">
                  <button
                    type="button"
                    onClick={requestCloseRawMaterialForm}
                    className="rounded-xl border border-stone-200 bg-stone-50 px-5 py-2.5 text-sm font-semibold text-stone-800 transition hover:bg-stone-100"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingRawMaterial}
                    className="rounded-xl bg-stone-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-stone-700 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {savingRawMaterial ? 'Saving...' : 'Save Raw Material'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {isWidgetVisible('purchasing-po-registry-card') && <div className="mt-8 flow-root">
        <div className="-mx-4 -my-2 overflow-x-auto sm:-mx-6 lg:-mx-8">
          <div className="inline-block min-w-full py-2 align-middle sm:px-6 lg:px-8">
            <div className="overflow-hidden rounded-lg border border-blue-100 bg-white">
              <div className="border-b border-stone-100 px-6 py-4">
                <h2 className="text-base font-semibold text-stone-900">Purchase Order Registry</h2>
                <p className="mt-1 text-sm text-stone-500">Track all purchase orders with supplier details, statuses and totals.</p>
                {!widgetControlsLocked && <div className="mt-4"><button type="button" onClick={() => stageWidgetVisibilityChange('purchasing-po-registry-card', false)} className="rounded-md px-1.5 py-0.5 text-sm text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Hide" title="Hide">×</button></div>}
              </div>
              <table className="min-w-full divide-y divide-stone-200">
                <thead className="bg-stone-100/80">
                  <tr>
                    <th className="px-3 py-3.5 text-left text-xs font-semibold text-stone-500">Order #</th>
                    <th className="px-3 py-3.5 text-left text-xs font-semibold text-stone-500">Supplier</th>
                    <th className="px-3 py-3.5 text-left text-xs font-semibold text-stone-500">Order Date</th>
                    <th className="px-3 py-3.5 text-left text-xs font-semibold text-stone-500">Status</th>
                    <th className="px-3 py-3.5 text-left text-xs font-semibold text-stone-500">Total Amount (LKR)</th>
                    <th className="px-3 py-3.5 text-left text-xs font-semibold text-stone-500">Items</th>
                    <th className="relative py-3.5 pl-3 pr-4 sm:pr-6">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-200 bg-white">
                  {sortedPurchaseOrders.map((order) => (
                    <tr key={order.id} className="transition hover:bg-blue-50/40">
                      <td className="whitespace-nowrap px-3 py-4 text-sm font-medium text-stone-900">
                        <span className="inline-flex items-center rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">{order.order_number}</span>
                        <span className="mt-1 block text-xs font-normal text-stone-500">{order.purchase_type === 'finished_good' ? 'Finished products' : 'Raw materials'}</span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-4 text-sm text-stone-600">
                        {order.supplier.name}
                      </td>
                      <td className="whitespace-nowrap px-3 py-4 text-sm text-stone-600">
                        {new Date(order.created_at || order.order_date).toLocaleString()}
                      </td>
                      <td className="whitespace-nowrap px-3 py-4 text-sm">
                        <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${getStatusColor(order.status)}`}>
                          {order.status}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-4 text-sm font-semibold text-stone-800">
                        LKR {parseFloat(order.total_amount.toString()).toFixed(2)}
                      </td>
                      <td className="px-3 py-4 text-sm text-stone-600">
                        <span className="inline-flex items-center rounded-full border border-stone-200 bg-stone-100 px-2.5 py-0.5 text-xs font-medium text-stone-700">{order.items.length} items</span>
                      </td>
                      <td className="relative whitespace-nowrap py-4 pl-3 pr-4 text-right text-sm font-medium sm:pr-6">
                        <button
                          onClick={() => viewOrder(order)}
                          className="mr-2 rounded-full border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-100"
                        >
                          View
                        </button>
                        <button
                          onClick={() => printOrder(order)}
                          disabled={printingOrderId === order.id}
                          className="mr-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-60"
                        >
                          {printingOrderId === order.id ? 'Preparing…' : 'Print'}
                        </button>
                        <button
                          onClick={() => requestRemovePurchaseOrder(order)}
                          disabled={deletingOrderId === order.id}
                          className="rounded-full border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {deletingOrderId === order.id ? 'Removing...' : 'Remove'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
      }

      {/* Order Details Modal */}
      {isWidgetVisible('purchasing-po-details-modal-pane') && showOrderDetails && selectedOrder && (
        <PurchaseOrderViewModal
          order={selectedOrder}
          token={token}
          onClose={() => setShowOrderDetails(false)}
          paperSize={poPaperSize}
          onPaperSizeChange={choosePoPaper}
          onPrintError={(message) => showAlertModal('Could not print', message, 'error')}
          leftActions={
            <>
            {selectedOrder.status !== 'received' && selectedOrder.status !== 'cancelled' && (
              <button
                type="button"
                onClick={() => {
                  setShowOrderDetails(false);
                  setEditingOrder(selectedOrder);
                }}
                className="inline-flex items-center justify-center rounded-md border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
              >
                Edit order
              </button>
            )}
            <button
              type="button"
              onClick={() => requestRemovePurchaseOrder(selectedOrder)}
              disabled={deletingOrderId === selectedOrder.id}
              className="inline-flex items-center justify-center rounded-md border border-rose-200 bg-white px-3 py-2 text-sm font-medium text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {deletingOrderId === selectedOrder.id ? 'Removing…' : 'Remove order'}
            </button>
            </>
          }
        />
      )}

      {editingOrder && (
        <PurchaseOrderEditModal
          order={editingOrder}
          token={token}
          onClose={() => setEditingOrder(null)}
          onSaved={(message) => {
            setEditingOrder(null);
            fetchPurchaseOrders();
            showAlertModal('Purchase order updated', message, 'success');
          }}
        />
      )}

      {confirmModal.open && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-stone-950/65 p-4">
          <div className="w-full max-w-md rounded-lg border border-amber-200 bg-white p-6 shadow-xl">
            <p className="text-xs font-semibold text-amber-600">Confirmation</p>
            <h3 className="mt-2 text-xl font-semibold text-stone-900">{confirmModal.title}</h3>
            <p className="mt-3 text-sm leading-6 text-stone-600">{confirmModal.message}</p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={closeConfirmModal}
                className="rounded-xl border border-stone-200 bg-white px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={runConfirmAction}
                className="rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-700"
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}

      {alertModal.open && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-stone-950/65 p-4">
          <div className="w-full max-w-md rounded-lg border border-stone-200 bg-white p-6 shadow-xl">
            <p className="text-xs font-semibold text-stone-500">
              {alertModal.tone === 'success' ? 'Success' : alertModal.tone === 'error' ? 'Error' : 'Notice'}
            </p>
            <h3 className="mt-2 text-xl font-semibold text-stone-900">{alertModal.title}</h3>
            <p className="mt-3 text-sm leading-6 text-stone-600">{alertModal.message}</p>
            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => setAlertModal({ open: false, title: '', message: '', tone: 'info' })}
                className="rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-700"
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}

      {showSuperAdminConfirmModal && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-stone-900/50 p-4"><div className="w-full max-w-lg rounded-xl bg-white shadow-xl"><div className="border-b border-stone-200 px-5 py-4"><h3 className="text-base font-semibold text-stone-900">{superAdminModalMode === 'unlock' ? 'Unlock Widget Controls' : superAdminModalMode === 'restore' ? 'Restore Hidden Widgets' : 'Fix Widget Visibility'}</h3></div><div className="space-y-4 px-5 py-4"><div className="grid gap-3 md:grid-cols-2"><input type="email" value={superAdminEmail} onChange={(e) => setSuperAdminEmail(e.target.value)} placeholder="Super Admin Email" className="rounded-lg border border-stone-300 p-2 text-sm text-stone-900" /><input type="password" value={superAdminPassword} onChange={(e) => setSuperAdminPassword(e.target.value)} placeholder="Super Admin Password" className="rounded-lg border border-stone-300 p-2 text-sm text-stone-900" /></div>{superAdminModalMode === 'restore' && restoreWidgetListVisible && <div className="max-h-48 space-y-2 overflow-y-auto rounded-lg border border-stone-200 p-3">{purchasingPurchaseOrdersWidgetItems.filter((item) => widgetVisibility[item.id] === false).map((item) => <div key={item.id} className="flex items-center justify-between gap-2 rounded-md border border-stone-200 px-3 py-2"><span className="text-sm text-stone-700">{item.name}</span><button type="button" onClick={() => restoreHiddenWidgetOneByOne(item.id)} disabled={restoreWidgetLoadingKey === item.id} className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white disabled:opacity-60">{restoreWidgetLoadingKey === item.id ? 'Restoring...' : 'Restore'}</button></div>)}</div>}</div><div className="flex flex-wrap items-center justify-end gap-2 border-t border-stone-200 px-5 py-4"><button type="button" onClick={rollbackPendingWidgetChanges} className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50" disabled={superAdminConfirmLoading}>Cancel</button>{superAdminModalMode === 'restore' && <button type="button" onClick={showRestoreWidgetList} className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50" disabled={superAdminConfirmLoading}>Show Hidden Widgets</button>}<button type="button" onClick={superAdminModalMode === 'unlock' ? unlockWidgetControls : applyWidgetVisibilityChanges} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" disabled={superAdminConfirmLoading}>{superAdminConfirmLoading ? 'Processing...' : superAdminModalMode === 'unlock' ? 'Unlock Widgets' : superAdminModalMode === 'restore' ? 'Confirm Restore' : 'Confirm and Fix'}</button></div></div></div>}
    </div>
  );
}