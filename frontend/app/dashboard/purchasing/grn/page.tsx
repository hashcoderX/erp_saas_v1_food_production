'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useState, useEffect, useMemo } from 'react';
import axios, { isAxiosError } from '@/lib/http';
import GrnViewModal, { type GrnView } from './GrnViewModal';
import StockItemPicker, { type PickerStockItem } from './StockItemPicker';
import PurchaseOrderViewModal from '../_components/PurchaseOrderViewModal';
import PurchaseOrderEditModal from '../_components/PurchaseOrderEditModal';
import { useRouter } from 'next/navigation';

interface PurchaseOrderItem {
  id: number;
  inventory_item: { 
    id: number; 
    name: string; 
    type: string;
    purchase_price: number;
    sell_price: number;
    expiry_date: string;
  };
  quantity: number;
  unit_price: number;
  total_price: number;
  received_quantity: number;
  /** Direct GRN only: a stock item typed in new (created when the GRN is saved). */
  new_unit?: string;
}

interface DirectSupplier {
  id: number;
  name: string;
  status?: string;
  email?: string;
  phone?: string;
  address?: string;
  contact_person?: string;
  outstanding_balance?: number | string;
}

type PurchaseKind = 'raw_material' | 'finished_good';

interface GrnItemForm {
  purchase_order_item_id: number;
  received_quantity: number;
  accepted_quantity: number;
  rejected_quantity: number;
  purchase_price: number;
  sell_price: number;
  expiry_date: string;
  remarks: string;
  quality_status: 'pending' | 'accepted' | 'rejected' | 'partial';
}

interface PurchaseOrder {
  id: number;
  order_number: string;
  supplier: {
    id: number;
    name: string;
    email: string;
    phone: string;
    address: string;
    contact_person: string;
    outstanding_balance?: number;
  };
  order_date: string;
  created_at?: string;
  expected_delivery_date: string | null;
  status: 'pending' | 'approved' | 'received' | 'cancelled';
  total_amount: number;
  notes: string | null;
  items: PurchaseOrderItem[];
  purchase_type?: PurchaseKind | null;
  /** 'direct_grn' when the order was made for goods received without a purchase order. */
  source?: string | null;
}

interface GrnItem {
  id: number;
  received_quantity: number;
  accepted_quantity: number;
  rejected_quantity: number;
  purchase_price: number;
  sell_price: number;
  expiry_date: string | null;
  remarks: string;
  quality_status: 'pending' | 'accepted' | 'rejected' | 'partial';
  purchase_order_item: PurchaseOrderItem;
}

interface GRN {
  id: number;
  grn_number: string;
  purchase_order_id: number;
  received_date: string;
  notes: string | null;
  status: string;
  purchase_order: PurchaseOrder;
  grn_items: GrnItem[];
  total_amount?: number;
  discount_amount?: number;
  net_amount?: number;
  paid_amount?: number;
  payment_status?: 'unpaid' | 'partial' | 'paid';
  payment_timing?: 'post_payment' | 'on_time';
  payment_type?: string | null;
  payment_company_id?: number | null;
  payment_breakdown?: OnTimePaymentLine[] | null;
  payment_reference?: string | null;
  paid_at?: string | null;
  payment_note?: string | null;
  pending_payment_amount?: number | string | null;
  payments?: GrnPaymentEntry[];
  store_status?: 'pending' | 'accepted' | 'rejected';
  store_note?: string | null;
  store_action_at?: string | null;
  created_at: string;
  updated_at: string;
}

interface CompanyAccountSummary {
  id: number;
  name: string;
  current_cash_balance?: number;
  current_bank_balance?: number;
  current_cheque_balance?: number;
}

interface CompanyBankAccountOption {
  id: number;
  company_id: number;
  company_name: string;
  bank_name: string;
  account_no: string;
  current_balance: number;
}

interface CompanyBankAccountApi {
  id?: number | string;
  bank_name?: string;
  account_no?: string;
  current_balance?: number | string;
}

interface CompanyApiResponseItem {
  id?: number | string;
  name?: string;
  current_cash_balance?: number | string;
  current_bank_balance?: number | string;
  current_cheque_balance?: number | string;
  bank_accounts?: CompanyBankAccountApi[];
  bankAccounts?: CompanyBankAccountApi[];
}

interface OnTimePaymentLine {
  payment_type: 'cash' | 'bank_transfer' | 'cheque' | 'card';
  amount: number;
  company_id?: number | null;
  bank_account_id?: number | null;
  reference?: string | null;
}

type SuperAdminModalMode = 'apply' | 'restore' | 'unlock';
type WidgetVisibilityChange = { widget_key: string; is_visible: boolean };
type GrnPayload = Record<string, unknown>;

const purchasingGrnWidgetItems = [
  { id: 'purchasing-grn-hero-card', name: 'Purchasing GRN Hero Card' },
  { id: 'purchasing-grn-tab-navigation', name: 'Purchasing GRN Tab Navigation' },
  { id: 'purchasing-grn-po-view-card', name: 'Purchasing GRN Purchase Orders View Card' },
  { id: 'purchasing-grn-records-view-card', name: 'Purchasing GRN Records View Card' },
  { id: 'purchasing-grn-form-modal-pane', name: 'Purchasing GRN Form Modal Pane' },
  { id: 'purchasing-grn-po-edit-modal-pane', name: 'Purchasing GRN PO Edit Modal Pane' },
];

export type GrnPaymentEntry = {
  id: number;
  payment_number: string;
  source: 'on_time' | 'settlement';
  payment_type: string;
  amount: number | string;
  status: 'pending' | 'approved' | 'rejected';
  payment_date?: string | null;
  decision_note?: string | null;
  requester?: { name?: string } | null;
  decider?: { name?: string } | null;
  created_at?: string;
  decided_at?: string | null;
};

/** On-delivery payment raised with the GRN, whether approved yet or not (rejected ones don't count). */
const onTimeRaised = (grn: { payments?: GrnPaymentEntry[]; paid_amount?: number }) =>
  Array.isArray(grn.payments)
    ? grn.payments.filter((p) => p.source === 'on_time' && p.status !== 'rejected').reduce((sum, p) => sum + Number(p.amount || 0), 0)
    : Number(grn.paid_amount || 0);

export default function GRNPage() {
  type NoticeTone = 'success' | 'error' | 'info';

  const [viewingOrder, setViewingOrder] = useState<PurchaseOrder | null>(null);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [grns, setGrns] = useState<GRN[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentView, setCurrentView] = useState<'po' | 'grn'>('po');
  const router = useRouter();
  const [token, setToken] = useState('');
  const [selectedOrder, setSelectedOrder] = useState<PurchaseOrder | null>(null);
  // Receiving goods without a purchase order.
  const [directMode, setDirectMode] = useState(false);
  const [directSupplierId, setDirectSupplierId] = useState('');
  const [directType, setDirectType] = useState<PurchaseKind>('raw_material');
  const [directSuppliers, setDirectSuppliers] = useState<DirectSupplier[]>([]);
  const [directStock, setDirectStock] = useState<PickerStockItem[]>([]);
  const [directStockLoading, setDirectStockLoading] = useState(false);
  const [selectedGrn, setSelectedGrn] = useState<GRN | null>(null);
  const [showGrnForm, setShowGrnForm] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [showPoEditModal, setShowPoEditModal] = useState(false);
  const [editingPurchaseOrder, setEditingPurchaseOrder] = useState<PurchaseOrder | null>(null);
  const [grnFormData, setGrnFormData] = useState({
    received_date: new Date().toISOString().split('T')[0],
    notes: '',
    discount_amount: 0,
    payment_timing: 'post_payment' as 'post_payment' | 'on_time',
    payment_type: 'cash',
    paid_amount: 0,
    payment_reference: '',
    items: [] as GrnItemForm[],
  });
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize] = useState(10);
  const [poSearch, setPoSearch] = useState('');
  const [poStatusFilter, setPoStatusFilter] = useState('all');
  const [poSupplierFilter, setPoSupplierFilter] = useState('all');
  const [poFromDate, setPoFromDate] = useState('');
  const [poToDate, setPoToDate] = useState('');
  const [grnCurrentPage, setGrnCurrentPage] = useState(1);
  const [grnPageSize] = useState(10);
  const [grnSearch, setGrnSearch] = useState('');
  const [grnStatusFilter, setGrnStatusFilter] = useState('all');
  const [grnSupplierFilter, setGrnSupplierFilter] = useState('all');
  const [grnFromDate, setGrnFromDate] = useState('');
  const [grnToDate, setGrnToDate] = useState('');
  const [noticeModal, setNoticeModal] = useState<{ title: string; message: string; tone: NoticeTone } | null>(null);
  const [confirmModal, setConfirmModal] = useState<{ title: string; message: string } | null>(null);
  const [confirmAction, setConfirmAction] = useState<(() => Promise<void> | void) | null>(null);
  const [companyAccounts, setCompanyAccounts] = useState<CompanyAccountSummary[]>([]);
  const [companyBankAccounts, setCompanyBankAccounts] = useState<CompanyBankAccountOption[]>([]);
  const [paymentCompanyId, setPaymentCompanyId] = useState('');
  const [useMultiplePayments, setUseMultiplePayments] = useState(false);
  const [grnOpenRows, setGrnOpenRows] = useState<number[]>([]);
  const [viewingGrn, setViewingGrn] = useState<GRN | null>(null);
  const [paymentLines, setPaymentLines] = useState<OnTimePaymentLine[]>([
    { payment_type: 'cash', amount: 0, company_id: null, bank_account_id: null, reference: '' }
  ]);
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

  const isWidgetVisible = (widgetKey: string) => widgetVisibility[widgetKey] !== false;
  const hiddenWidgetCount = purchasingGrnWidgetItems.filter((item) => widgetVisibility[item.id] === false).length;
  const getApiErrorMessage = (error: unknown, fallbackMessage: string) => {
    if (isAxiosError(error)) {
      const message = error.response?.data?.message;
      if (typeof message === 'string' && message.trim().length > 0) {
        return message;
      }
    }
    return fallbackMessage;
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
      fetchGRNs();
      fetchCompanyAccounts();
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
    const hiddenKeys = purchasingGrnWidgetItems.map((item) => item.id).filter((key) => widgetVisibility[key] === false);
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
    const fallbackWidgetKey = purchasingGrnWidgetItems[0]?.id || 'purchasing-grn-hero-card';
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

  const showNotice = (title: string, message: string, tone: NoticeTone = 'info') => {
    setNoticeModal({ title, message, tone });
  };

  const openConfirm = (title: string, message: string, onConfirm: () => Promise<void> | void) => {
    setConfirmModal({ title, message });
    setConfirmAction(() => onConfirm);
  };

  const fetchPurchaseOrders = async () => {
    try {
      const response = await axios.get('/api/purchasing/purchase-orders', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const orders = response.data.data || response.data || [];
      // Filter to show only approved or pending orders that can receive goods
      const receivableOrders = orders.filter((order: PurchaseOrder) =>
        order.status === 'approved' || order.status === 'pending'
      );
      // Sort by order_date descending (latest first)
      receivableOrders.sort((a: PurchaseOrder, b: PurchaseOrder) => new Date(b.order_date).getTime() - new Date(a.order_date).getTime());
      setPurchaseOrders(receivableOrders);
    } catch (error) {
      console.error('Error fetching purchase orders:', error);
      setPurchaseOrders([]);
    } finally {
      setLoading(false);
    }
  };

  const fetchGRNs = async () => {
    try {
      const response = await axios.get('/api/purchasing/grn', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const grnData = response.data || [];
      setGrns(grnData);
    } catch (error) {
      console.error('Error fetching GRNs:', error);
      setGrns([]);
    }
  };

  const fetchCompanyAccounts = async () => {
    try {
      const response = await axios.get('/api/companies', {
        headers: { Authorization: `Bearer ${token}` }
      });

      const companyData = Array.isArray(response.data)
        ? response.data
        : (response.data?.data || []);

      const normalized = (Array.isArray(companyData) ? companyData : []).map((company: CompanyApiResponseItem) => ({
        id: Number(company.id),
        name: String(company.name || 'Company'),
        current_cash_balance: Number(company.current_cash_balance || 0),
        current_bank_balance: Number(company.current_bank_balance || 0),
        current_cheque_balance: Number(company.current_cheque_balance || 0),
      }));

      const normalizedBankAccounts = (Array.isArray(companyData) ? companyData : []).flatMap((company: CompanyApiResponseItem) => {
        const companyId = Number(company.id || 0);
        const companyName = String(company.name || 'Company');
        const accounts = Array.isArray(company.bank_accounts)
          ? company.bank_accounts
          : (Array.isArray(company.bankAccounts) ? company.bankAccounts : []);

        return accounts.map((account: CompanyBankAccountApi) => ({
          id: Number(account.id || 0),
          company_id: companyId,
          company_name: companyName,
          bank_name: String(account.bank_name || ''),
          account_no: String(account.account_no || ''),
          current_balance: Number(account.current_balance || 0),
        }));
      }).filter((account: CompanyBankAccountOption) => account.id > 0);

      setCompanyAccounts(normalized);
      setCompanyBankAccounts(normalizedBankAccounts);

      setPaymentCompanyId((prev) => {
        if (prev) return prev;
        return normalized.length > 0 ? String(normalized[0].id) : '';
      });
    } catch (error) {
      console.error('Error fetching company accounts:', error);
      setCompanyAccounts([]);
      setCompanyBankAccounts([]);
    }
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

  const getStatusLabel = (status: string) => {
    if (status === 'received') return 'complete';
    return status;
  };

  const hasGrnForOrder = (orderId: number) => {
    return grns.some(grn => grn.purchase_order_id === orderId);
  };

  const getPriceRange = (order: PurchaseOrder, priceType: 'purchase' | 'sell') => {
    const prices = order.items
      .map(item => {
        const price = priceType === 'purchase' ? item.inventory_item.purchase_price : item.inventory_item.sell_price;
        return typeof price === 'number' && !isNaN(price) ? price : 0;
      })
      .filter(price => price > 0);

    if (prices.length === 0) return 'N/A';

    const minPrice = Math.min(...prices);
    const maxPrice = Math.max(...prices);

    if (minPrice === maxPrice) {
      return `LKR ${minPrice.toFixed(2)}`;
    } else {
      return `LKR ${minPrice.toFixed(2)} - ${maxPrice.toFixed(2)}`;
    }
  };

  const createGRN = (order: PurchaseOrder) => {
    setSelectedOrder(order);
    // Initialize GRN form with items from the purchase order
    const grnItems: GrnItemForm[] = order.items.map(item => ({
      purchase_order_item_id: item.id,
      received_quantity: item.quantity, // Set PO quantity as default received quantity
      accepted_quantity: item.quantity, // Set PO quantity as default accepted quantity
      rejected_quantity: 0,
      purchase_price: item.inventory_item.purchase_price || 0,
      sell_price: item.inventory_item.sell_price || 0,
      expiry_date: item.inventory_item.expiry_date ? new Date(item.inventory_item.expiry_date).toISOString().split('T')[0] : '',
      remarks: '',
      quality_status: 'pending' as const,
    }));
    setGrnFormData({
      received_date: new Date().toISOString().split('T')[0],
      notes: '',
      discount_amount: 0,
      payment_timing: 'post_payment',
      payment_type: 'cash',
      paid_amount: 0,
      payment_reference: '',
      items: grnItems,
    });
    setUseMultiplePayments(false);
    setPaymentLines([
      { payment_type: 'cash', amount: 0, company_id: Number(paymentCompanyId || 0) || null, bank_account_id: null, reference: '' }
    ]);
    setShowGrnForm(true);
  };

  const today = () => new Date().toISOString().split('T')[0];

  const loadDirectStock = async () => {
    setDirectStockLoading(true);
    try {
      const r = await axios.get('/api/stock/inventory', { headers: { Authorization: `Bearer ${token}` }, params: { per_page: 5000 } });
      const list: PickerStockItem[] = r.data?.data?.data || r.data?.data || [];
      setDirectStock(list.filter((i) => i.status !== 'inactive').sort((a, b) => a.name.localeCompare(b.name)));
    } catch (error) {
      console.error('Error loading stock items:', error);
      setDirectStock([]);
    } finally {
      setDirectStockLoading(false);
    }
  };

  const directSupplierOf = (supplierId: string): PurchaseOrder['supplier'] => {
    const s = directSuppliers.find((x) => String(x.id) === supplierId);
    return {
      id: Number(s?.id || 0),
      name: s?.name || '',
      email: s?.email || '',
      phone: s?.phone || '',
      address: s?.address || '',
      contact_person: s?.contact_person || '',
      outstanding_balance: Number(s?.outstanding_balance || 0),
    };
  };

  /** Receive goods that came without a purchase order. */
  const openDirectGrn = async () => {
    setDirectMode(true);
    setDirectSupplierId('');
    setDirectType('raw_material');
    setSelectedOrder({
      id: 0,
      order_number: 'Direct purchase',
      supplier: directSupplierOf(''),
      order_date: today(),
      expected_delivery_date: null,
      status: 'pending',
      total_amount: 0,
      notes: null,
      items: [],
      purchase_type: 'raw_material',
      source: 'direct_grn',
    });
    setGrnFormData({
      received_date: today(),
      notes: '',
      discount_amount: 0,
      payment_timing: 'post_payment',
      payment_type: 'cash',
      paid_amount: 0,
      payment_reference: '',
      items: [],
    });
    setUseMultiplePayments(false);
    setPaymentLines([{ payment_type: 'cash', amount: 0, company_id: Number(paymentCompanyId || 0) || null, bank_account_id: null, reference: '' }]);
    setGrnOpenRows([]);
    setShowGrnForm(true);
    loadDirectStock();
    try {
      const r = await axios.get('/api/stock/suppliers', { headers: { Authorization: `Bearer ${token}` }, params: { per_page: 500 } });
      const list: DirectSupplier[] = r.data?.data?.data || r.data?.data || [];
      setDirectSuppliers(list.filter((x) => x.status !== 'inactive').sort((a, b) => a.name.localeCompare(b.name)));
    } catch (error) {
      console.error('Error loading suppliers:', error);
      setDirectSuppliers([]);
    }
  };

  const pickDirectSupplier = (supplierId: string) => {
    setDirectSupplierId(supplierId);
    setSelectedOrder((prev) => (prev ? { ...prev, supplier: directSupplierOf(supplierId) } : prev));
  };

  /** Raw materials and finished products go on separate GRNs, so changing the kind clears the lines. */
  const changeDirectType = (type: PurchaseKind) => {
    if (type === directType) return;
    setDirectType(type);
    setSelectedOrder((prev) => (prev ? { ...prev, purchase_type: type, items: [] } : prev));
    setGrnFormData((prev) => ({ ...prev, items: [] }));
    setGrnOpenRows([]);
  };

  const askChangeDirectType = (type: PurchaseKind) => {
    if (type === directType) return;
    if (grnFormData.items.length > 0) {
      openConfirm('Change the kind of goods?', 'Raw materials and finished products go on separate GRNs, so the items added so far will be cleared.', () => changeDirectType(type));
    } else {
      changeDirectType(type);
    }
  };

  const addDirectLine = (stockItem: PickerStockItem | null, typedName = '') => {
    if (!selectedOrder) return;
    const name = stockItem?.name ?? typedName.trim();
    if (!name) return;
    const taken = selectedOrder.items.some((line) =>
      stockItem ? line.inventory_item.id === stockItem.id : line.inventory_item.id === 0 && line.inventory_item.name.toLowerCase() === name.toLowerCase()
    );
    if (taken) {
      showNotice('Already added', `${name} is already on this GRN. Change its quantity instead.`, 'info');
      return;
    }
    const buy = Number(stockItem?.purchase_price || stockItem?.unit_price || 0);
    const sell = Number(stockItem?.sell_price || 0);
    const id = Math.min(0, ...selectedOrder.items.map((line) => line.id)) - 1;
    const line: PurchaseOrderItem = {
      id,
      inventory_item: {
        id: stockItem?.id ?? 0,
        name,
        type: directType,
        purchase_price: buy,
        sell_price: sell,
        expiry_date: stockItem?.expiry_date || '',
      },
      quantity: 0,
      unit_price: buy,
      total_price: 0,
      received_quantity: 0,
      new_unit: stockItem ? undefined : 'pieces',
    };
    setSelectedOrder({ ...selectedOrder, items: [...selectedOrder.items, line] });
    setGrnFormData((prev) => ({
      ...prev,
      items: [
        ...prev.items,
        {
          purchase_order_item_id: id,
          received_quantity: 1,
          accepted_quantity: 1,
          rejected_quantity: 0,
          purchase_price: buy,
          sell_price: sell,
          expiry_date: stockItem?.expiry_date ? String(stockItem.expiry_date).slice(0, 10) : '',
          remarks: '',
          quality_status: 'pending',
        },
      ],
    }));
  };

  const setDirectNewUnit = (index: number, unit: string) => {
    setSelectedOrder((prev) => (prev ? { ...prev, items: prev.items.map((line, i) => (i === index ? { ...line, new_unit: unit } : line)) } : prev));
  };

  const removeDirectLine = (index: number) => {
    setSelectedOrder((prev) => (prev ? { ...prev, items: prev.items.filter((_, i) => i !== index) } : prev));
    setGrnFormData((prev) => ({ ...prev, items: prev.items.filter((_, i) => i !== index) }));
    setGrnOpenRows([]);
  };

  const openEditPurchaseOrder = (order: PurchaseOrder) => {
    setEditingPurchaseOrder(order);
    setShowPoEditModal(true);
  };

  const removePurchaseOrder = async (order: PurchaseOrder) => {
    if (hasGrnForOrder(order.id)) {
      showNotice('Cannot Delete', 'Cannot delete a purchase order that already has a GRN.', 'info');
      return;
    }

    openConfirm('Delete Purchase Order', `Delete purchase order ${order.order_number}?`, async () => {
      try {
        await axios.delete(`/api/purchasing/purchase-orders/${order.id}`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        fetchPurchaseOrders();
        fetchGRNs();
        showNotice('Deleted', 'Purchase order deleted successfully.', 'success');
      } catch (error: unknown) {
        console.error('Error deleting purchase order:', error);
        showNotice('Delete Failed', getApiErrorMessage(error, 'Failed to delete purchase order.'), 'error');
      }
    });
  };

  const editGRN = (grn: GRN) => {
    setSelectedGrn(grn);
    // The GRN's order may come without its lines: use the full order if it's loaded, otherwise
    // rebuild the lines from the GRN's own lines (each carries its order line).
    const fullOrder = purchaseOrders.find((o) => o.id === grn.purchase_order?.id);
    const orderLines: PurchaseOrderItem[] =
      fullOrder?.items ??
      grn.purchase_order?.items ??
      grn.grn_items.map((g) => g.purchase_order_item).filter((line): line is PurchaseOrderItem => !!line);
    setSelectedOrder({ ...(fullOrder ?? grn.purchase_order), items: orderLines });
    setIsEditing(true);

    // Initialize GRN form with existing data
    const grnItems: GrnItemForm[] = grn.grn_items.map(item => ({
      purchase_order_item_id: item.purchase_order_item.id,
      received_quantity: item.received_quantity,
      accepted_quantity: item.accepted_quantity,
      rejected_quantity: item.rejected_quantity,
      purchase_price: item.purchase_price,
      sell_price: item.sell_price,
      expiry_date: item.expiry_date ? new Date(item.expiry_date).toISOString().split('T')[0] : '',
      remarks: item.remarks,
      quality_status: item.quality_status,
    }));

    setGrnFormData({
      received_date: new Date(grn.received_date).toISOString().split('T')[0],
      notes: grn.notes || '',
      discount_amount: Number(grn.discount_amount || 0),
      payment_timing: grn.payment_timing || 'post_payment',
      payment_type: grn.payment_type || 'cash',
      paid_amount: onTimeRaised(grn),
      payment_reference: grn.payment_reference || '',
      items: grnItems,
    });
    setPaymentCompanyId(grn.payment_company_id ? String(grn.payment_company_id) : '');
    if (Array.isArray(grn.payment_breakdown) && grn.payment_breakdown.length > 0) {
      const normalizedLines: OnTimePaymentLine[] = grn.payment_breakdown.map((line: OnTimePaymentLine) => ({
        payment_type: ['cash', 'bank_transfer', 'cheque', 'card'].includes(String(line?.payment_type || ''))
          ? line.payment_type
          : 'cash',
        amount: Number(line?.amount || 0),
        company_id: line?.company_id ? Number(line.company_id) : null,
        bank_account_id: line?.bank_account_id ? Number(line.bank_account_id) : null,
        reference: line?.reference ? String(line.reference) : '',
      }));
      setUseMultiplePayments(normalizedLines.length > 1);
      setPaymentLines(normalizedLines);
    } else {
      setUseMultiplePayments(false);
      setPaymentLines([
        {
          payment_type: (['cash', 'bank_transfer', 'cheque', 'card'].includes(String(grn.payment_type || ''))
            ? (grn.payment_type as 'cash' | 'bank_transfer' | 'cheque' | 'card')
            : 'cash'),
          amount: onTimeRaised(grn),
          company_id: grn.payment_company_id ? Number(grn.payment_company_id) : null,
          bank_account_id: null,
          reference: grn.payment_reference || '',
        }
      ]);
    }
    setShowGrnForm(true);
  };

  const submitGRN = async (grnData: GrnPayload, url = '/api/purchasing/grn') => {
    try {
      const response = await axios.post(url, grnData, {
        headers: { Authorization: `Bearer ${token}` }
      });

      const raised = Number(response.data?.pending_payment_amount || 0);
      showNotice(
        'GRN created',
        'The GRN is saved and sent to the store. Stock goes up when the store keeper accepts it in Stock › Goods in.' +
          (raised > 0
            ? ` The payment of LKR ${raised.toFixed(2)} was sent to Accounts › Main accounts for approval. Money leaves the company account only when it is approved.`
            : ''),
        'success'
      );
      setShowGrnForm(false);
      setSelectedOrder(null);
      setIsEditing(false);
      setDirectMode(false);
      setCurrentPage(1); // Reset to first page
      // Refresh both lists
      fetchPurchaseOrders();
      fetchGRNs();
      return response.data;
    } catch (error: unknown) {
      console.error('Error creating GRN:', error);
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
      showNotice('Create Failed', firstErrorMessage || getApiErrorMessage(error, 'Failed to create GRN. Please try again.'), 'error');
      throw error;
    }
  };

  const updateGRN = async (grnData: GrnPayload) => {
    try {
      const response = await axios.put(`/api/purchasing/grn/${selectedGrn?.id}`, grnData, {
        headers: { Authorization: `Bearer ${token}` }
      });

      showNotice('GRN Updated', 'GRN updated successfully!', 'success');
      setShowGrnForm(false);
      setSelectedGrn(null);
      setSelectedOrder(null);
      setIsEditing(false);
      setCurrentPage(1); // Reset to first page
      // Refresh both lists
      fetchPurchaseOrders();
      fetchGRNs();
      return response.data;
    } catch (error: unknown) {
      console.error('Error updating GRN:', error);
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
      showNotice('Update Failed', firstErrorMessage || getApiErrorMessage(error, 'Failed to update GRN. Please try again.'), 'error');
      throw error;
    }
  };

  const deleteGRN = async (grnId: number) => {
    openConfirm(
      'Delete GRN',
      'Are you sure you want to delete this GRN? This will reverse the inventory stock adjustments.',
      async () => {
        try {
          await axios.delete(`/api/purchasing/grn/${grnId}`, {
            headers: { Authorization: `Bearer ${token}` }
          });

          showNotice('GRN Deleted', 'GRN deleted successfully!', 'success');
          setCurrentPage(1); // Reset to first page
          fetchGRNs();
          fetchPurchaseOrders();
        } catch (error) {
          console.error('Error deleting GRN:', error);
          showNotice('Delete Failed', 'Failed to delete GRN. Please try again.', 'error');
        }
      }
    );
  };
  const updateGrnItem = (index: number, field: keyof GrnItemForm, value: GrnItemForm[keyof GrnItemForm]) => {
    const updatedItems = [...grnFormData.items];
    updatedItems[index] = { ...updatedItems[index], [field]: value };
    setGrnFormData({ ...grnFormData, items: updatedItems });
  };

  const updateRejectedQuantity = (index: number, rejectedValue: number) => {
    const updatedItems = [...grnFormData.items];
    const receivedQuantity = updatedItems[index]?.received_quantity || 0;
    const acceptedQuantity = Math.max(0, receivedQuantity - rejectedValue); // Ensure accepted quantity is not negative

    updatedItems[index] = {
      ...updatedItems[index],
      rejected_quantity: rejectedValue,
      accepted_quantity: acceptedQuantity
    };
    setGrnFormData({ ...grnFormData, items: updatedItems });
  };

  const updateReceivedQuantity = (index: number, receivedValue: number) => {
    const updatedItems = [...grnFormData.items];
    const rejectedQuantity = updatedItems[index]?.rejected_quantity || 0;
    const acceptedQuantity = Math.max(0, receivedValue - rejectedQuantity); // Ensure accepted quantity is not negative

    updatedItems[index] = {
      ...updatedItems[index],
      received_quantity: receivedValue,
      accepted_quantity: acceptedQuantity
    };
    setGrnFormData({ ...grnFormData, items: updatedItems });
  };

  const grnTotalAmount = useMemo(() => {
    if (!selectedOrder) return 0;

    return grnFormData.items.reduce((sum, item) => {
      const acceptedQty = Number(item.accepted_quantity || 0);
      if (acceptedQty <= 0) return sum;

      const fallbackPrice = Number(
        (selectedOrder.items ?? []).find((orderItem) => orderItem.id === item.purchase_order_item_id)?.unit_price || 0
      );
      const purchasePrice = Number(item.purchase_price ?? fallbackPrice);
      return sum + acceptedQty * Math.max(purchasePrice, 0);
    }, 0);
  }, [grnFormData.items, selectedOrder]);

  const grnDiscountAmount = Math.min(
    Math.max(Number(grnFormData.discount_amount || 0), 0),
    Number(grnTotalAmount || 0)
  );
  const grnNetAmount = Math.max(Number(grnTotalAmount || 0) - grnDiscountAmount, 0);
  const totalPaymentLinesAmount = useMemo(() => {
    return paymentLines.reduce((sum, line) => sum + Math.max(Number(line.amount || 0), 0), 0);
  }, [paymentLines]);

  const onTimePaidPreview = useMultiplePayments
    ? Math.min(Math.max(Number(totalPaymentLinesAmount || 0), 0), Number(grnNetAmount || 0))
    : Math.min(Math.max(Number(grnFormData.paid_amount || 0), 0), Number(grnNetAmount || 0));
  const grnPendingAmount = grnFormData.payment_timing === 'on_time'
    ? Math.max(Number(grnNetAmount || 0) - onTimePaidPreview, 0)
    : Number(grnNetAmount || 0);
  const currentSupplierOutstanding = Number(selectedOrder?.supplier?.outstanding_balance || 0);
  const projectedSupplierOutstanding = Math.max(currentSupplierOutstanding + grnPendingAmount, 0);
  const selectedPaymentCompany = useMemo(
    () => companyAccounts.find((company) => String(company.id) === paymentCompanyId) || null,
    [companyAccounts, paymentCompanyId]
  );

  const onTimeAvailableBalance = useMemo(() => {
    if (!selectedPaymentCompany) return 0;

    switch (grnFormData.payment_type) {
      case 'cash':
        return Number(selectedPaymentCompany.current_cash_balance || 0);
      case 'bank_transfer':
      case 'card':
        return Number(selectedPaymentCompany.current_bank_balance || 0);
      case 'cheque':
        return Number(selectedPaymentCompany.current_cheque_balance || 0);
      default:
        return 0;
    }
  }, [selectedPaymentCompany, grnFormData.payment_type]);

  const addPaymentLine = () => {
    setPaymentLines((prev) => ([
      ...prev,
      {
        payment_type: 'cash',
        amount: 0,
        company_id: Number(paymentCompanyId || 0) || null,
        bank_account_id: null,
        reference: '',
      }
    ]));
  };

  const removePaymentLine = (index: number) => {
    setPaymentLines((prev) => {
      if (prev.length <= 1) return prev;
      return prev.filter((_, lineIndex) => lineIndex !== index);
    });
  };

  const updatePaymentLine = (index: number, patch: Partial<OnTimePaymentLine>) => {
    setPaymentLines((prev) => prev.map((line, lineIndex) => {
      if (lineIndex !== index) return line;
      return { ...line, ...patch };
    }));
  };

  const handleGrnSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrder) return;

    if (directMode) {
      if (!directSupplierId) {
        showNotice('Validation', 'Choose the supplier the goods came from.', 'info');
        return;
      }
      if (grnFormData.items.length === 0) {
        showNotice('Validation', 'Add at least one item that was received.', 'info');
        return;
      }
      const bad = grnFormData.items.findIndex((it) => Number(it.received_quantity || 0) <= 0);
      if (bad >= 0) {
        showNotice('Validation', `${selectedOrder.items[bad]?.inventory_item.name || 'An item'}: enter how many were received.`, 'info');
        return;
      }
    }

    const singleOnTimePaidAmount = Math.min(Math.max(Number(grnFormData.paid_amount || 0), 0), Number(grnNetAmount || 0));
    const normalizedLineTotal = Math.min(Math.max(Number(totalPaymentLinesAmount || 0), 0), Number(grnNetAmount || 0));
    const onTimePaidAmount = useMultiplePayments ? normalizedLineTotal : singleOnTimePaidAmount;

    if (grnFormData.payment_timing === 'on_time') {
      if (onTimePaidAmount <= 0) {
        showNotice('Validation', 'Enter paid amount for on-time payment.', 'info');
        return;
      }
      if (useMultiplePayments) {
        if (paymentLines.length === 0) {
          showNotice('Validation', 'Add at least one payment method.', 'info');
          return;
        }

        for (let i = 0; i < paymentLines.length; i += 1) {
          const line = paymentLines[i];
          const lineAmount = Number(line.amount || 0);
          if (lineAmount <= 0) {
            showNotice('Validation', `Payment row ${i + 1}: amount must be greater than zero.`, 'info');
            return;
          }

          if (!String(line.reference || '').trim()) {
            showNotice('Validation', `Payment row ${i + 1}: reference is required.`, 'info');
            return;
          }

          if (line.payment_type === 'bank_transfer') {
            const selectedBankAccount = companyBankAccounts.find((account) => account.id === Number(line.bank_account_id || 0));
            if (!selectedBankAccount) {
              showNotice('Validation', `Payment row ${i + 1}: select a company bank account.`, 'info');
              return;
            }
            if (lineAmount > Number(selectedBankAccount.current_balance || 0)) {
              showNotice(
                'Insufficient Fund',
                `Payment row ${i + 1}: selected bank account has only LKR ${Number(selectedBankAccount.current_balance || 0).toFixed(2)} available.`,
                'error'
              );
              return;
            }
          } else {
            const selectedCompany = companyAccounts.find((company) => company.id === Number(line.company_id || 0));
            if (!selectedCompany) {
              showNotice('Validation', `Payment row ${i + 1}: select a company account.`, 'info');
              return;
            }

            const available = line.payment_type === 'cash'
              ? Number(selectedCompany.current_cash_balance || 0)
              : (line.payment_type === 'card'
                ? Number(selectedCompany.current_bank_balance || 0)
                : Number(selectedCompany.current_cheque_balance || 0));

            if (lineAmount > available) {
              showNotice(
                'Insufficient Fund',
                `Payment row ${i + 1}: ${selectedCompany.name} has only LKR ${available.toFixed(2)} available for ${line.payment_type.replace('_', ' ')} payments.`,
                'error'
              );
              return;
            }
          }
        }
      } else {
        if (!grnFormData.payment_type) {
          showNotice('Validation', 'Select a payment type for on-time payment.', 'info');
          return;
        }
        if (!selectedPaymentCompany) {
          showNotice('Validation', 'Select a company account for on-time payment validation.', 'info');
          return;
        }
        if (!String(grnFormData.payment_reference || '').trim()) {
          showNotice('Validation', 'Enter payment reference for on-time payment.', 'info');
          return;
        }

        if (onTimePaidAmount > onTimeAvailableBalance) {
          showNotice(
            'Insufficient Fund',
            `${selectedPaymentCompany.name} has only LKR ${onTimeAvailableBalance.toFixed(2)} available for ${grnFormData.payment_type.replace('_', ' ')} payments.`,
            'error'
          );
          return;
        }
      }

      if (onTimePaidAmount > Number(grnNetAmount || 0)) {
        showNotice('Validation', 'Total paid amount cannot exceed GRN net amount.', 'info');
        return;
      }
    }

    // Prepare data for submission, converting empty strings to null
    const breakdownPayload = grnFormData.payment_timing === 'on_time'
      ? (useMultiplePayments
        ? paymentLines.map((line) => ({
            payment_type: line.payment_type,
            amount: Number(line.amount || 0),
            company_id: line.payment_type === 'bank_transfer' ? null : Number(line.company_id || 0) || null,
            bank_account_id: line.payment_type === 'bank_transfer' ? Number(line.bank_account_id || 0) || null : null,
            reference: String(line.reference || '').trim() || null,
          }))
        : [{
            payment_type: grnFormData.payment_type as 'cash' | 'bank_transfer' | 'cheque' | 'card',
            amount: Number(onTimePaidAmount.toFixed(2)),
            company_id: grnFormData.payment_type === 'bank_transfer' ? null : Number(paymentCompanyId || 0) || null,
            bank_account_id: null,
            reference: String(grnFormData.payment_reference || '').trim() || null,
          }])
      : [];

    const submitData = {
      purchase_order_id: selectedOrder.id,
      received_date: grnFormData.received_date,
      notes: grnFormData.notes,
      discount_amount: Number(grnDiscountAmount.toFixed(2)),
      payment_timing: grnFormData.payment_timing,
      payment_type: grnFormData.payment_timing === 'on_time'
        ? (useMultiplePayments ? 'mixed' : grnFormData.payment_type)
        : null,
      payment_company_id: grnFormData.payment_timing === 'on_time' && !useMultiplePayments
        ? Number(paymentCompanyId || 0) || null
        : null,
      paid_amount: grnFormData.payment_timing === 'on_time' ? Number(onTimePaidAmount.toFixed(2)) : 0,
      payment_reference: grnFormData.payment_timing === 'on_time'
        ? (useMultiplePayments ? 'Multiple payment methods' : String(grnFormData.payment_reference || '').trim())
        : null,
      payment_breakdown: breakdownPayload,
      items: grnFormData.items.map(item => ({
        ...item,
        expiry_date: item.expiry_date || null, // Convert empty string to null
      })),
    };

    if (directMode) {
      const header: GrnPayload = { ...submitData };
      delete header.purchase_order_id;
      await submitGRN(
        {
          ...header,
          supplier_id: Number(directSupplierId),
          purchase_type: directType,
          items: grnFormData.items.map((item, index) => {
            const line = selectedOrder.items[index];
            const known = Number(line?.inventory_item.id || 0) > 0;
            return {
              ...(known
                ? { inventory_item_id: line.inventory_item.id }
                : { item_name: line?.inventory_item.name, item_unit: line?.new_unit?.trim() || 'pieces' }),
              received_quantity: item.received_quantity,
              rejected_quantity: item.rejected_quantity,
              purchase_price: Number(item.purchase_price || 0),
              sell_price: item.sell_price,
              expiry_date: item.expiry_date || null,
              remarks: item.remarks,
              quality_status: item.quality_status,
            };
          }),
        },
        '/api/purchasing/grn/direct'
      );
    } else if (isEditing) {
      await updateGRN(submitData);
    } else {
      await submitGRN(submitData);
    }
  };

  const poSuppliers = useMemo(() => {
    const names = Array.from(
      new Set(
        purchaseOrders
          .map((order) => String(order.supplier?.name || '').trim())
          .filter((name) => name.length > 0)
      )
    );

    return names.sort((a, b) => a.localeCompare(b));
  }, [purchaseOrders]);

  const filteredPurchaseOrders = useMemo(() => {
    const term = poSearch.trim().toLowerCase();

    const filtered = purchaseOrders.filter((order) => {
      const orderDate = String(order.order_date || '').slice(0, 10);
      const supplierName = String(order.supplier?.name || '');

      const matchesSearch = !term || [
        order.order_number,
        supplierName,
        order.supplier?.email,
        order.supplier?.phone,
      ]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term));

      const matchesStatus = poStatusFilter === 'all' || String(order.status || '').toLowerCase() === poStatusFilter;
      const matchesSupplier = poSupplierFilter === 'all' || supplierName === poSupplierFilter;
      const matchesFromDate = !poFromDate || orderDate >= poFromDate;
      const matchesToDate = !poToDate || orderDate <= poToDate;

      return matchesSearch && matchesStatus && matchesSupplier && matchesFromDate && matchesToDate;
    });

    return filtered.sort((a, b) => {
      const dateA = new Date(a.created_at || a.order_date).getTime();
      const dateB = new Date(b.created_at || b.order_date).getTime();
      if (dateA !== dateB) return dateB - dateA;
      return b.id - a.id;
    });
  }, [purchaseOrders, poSearch, poStatusFilter, poSupplierFilter, poFromDate, poToDate]);

  useEffect(() => {
    setCurrentPage(1);
  }, [poSearch, poStatusFilter, poSupplierFilter, poFromDate, poToDate]);

  // Pagination logic
  const totalPages = Math.ceil(filteredPurchaseOrders.length / pageSize);
  const startIndex = (currentPage - 1) * pageSize;
  const endIndex = startIndex + pageSize;
  const paginatedOrders = filteredPurchaseOrders.slice(startIndex, endIndex);

  const handlePageChange = (page: number) => {
    setCurrentPage(page);
  };

  const grnSuppliers = useMemo(() => {
    const names = Array.from(
      new Set(
        grns
          .map((grn) => String(grn.purchase_order?.supplier?.name || '').trim())
          .filter((name) => name.length > 0)
      )
    );

    return names.sort((a, b) => a.localeCompare(b));
  }, [grns]);

  const filteredGrns = useMemo(() => {
    const term = grnSearch.trim().toLowerCase();

    return grns.filter((grn) => {
      const receivedDate = String(grn.received_date || '').slice(0, 10);
      const supplierName = String(grn.purchase_order?.supplier?.name || '');

      const matchesSearch = !term || [
        grn.grn_number,
        grn.purchase_order?.order_number,
        supplierName,
      ]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term));

      const matchesStatus = grnStatusFilter === 'all' || String(grn.status || '').toLowerCase() === grnStatusFilter;
      const matchesSupplier = grnSupplierFilter === 'all' || supplierName === grnSupplierFilter;
      const matchesFromDate = !grnFromDate || receivedDate >= grnFromDate;
      const matchesToDate = !grnToDate || receivedDate <= grnToDate;

      return matchesSearch && matchesStatus && matchesSupplier && matchesFromDate && matchesToDate;
    });
  }, [grns, grnSearch, grnStatusFilter, grnSupplierFilter, grnFromDate, grnToDate]);

  const grnTotalPages = Math.max(1, Math.ceil(filteredGrns.length / grnPageSize));
  const grnStartIndex = (grnCurrentPage - 1) * grnPageSize;
  const grnEndIndex = grnStartIndex + grnPageSize;
  const paginatedGrns = filteredGrns.slice(grnStartIndex, grnEndIndex);

  useEffect(() => {
    setGrnCurrentPage(1);
  }, [grnSearch, grnStatusFilter, grnSupplierFilter, grnFromDate, grnToDate]);

  useEffect(() => {
    if (grnCurrentPage > grnTotalPages) {
      setGrnCurrentPage(grnTotalPages);
    }
  }, [grnCurrentPage, grnTotalPages]);

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <div className="text-center">
          <PageSkeleton />
          <p className="text-stone-600">Loading Purchase Orders...</p>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="w-full">
        {isWidgetVisible('purchasing-grn-hero-card') && <div className="page-enter mb-6">
          <div className="flex justify-between items-center">
            <div>
              <h2 className="text-lg font-semibold text-stone-900">Goods received</h2>
              <p className="mt-0.5 text-sm text-stone-500">
                Receive deliveries against purchase orders, or without one, and review past GRNs.
              </p>
            </div>
            <button
              type="button"
              onClick={openDirectGrn}
              title="For goods bought without a purchase order, such as a cash buy or an urgent top-up"
              className="inline-flex items-center gap-1.5 rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-stone-700"
            >
              <span aria-hidden="true">+</span> Receive without PO
            </button>
          </div>
          {!widgetControlsLocked && <div className="mt-3"><button type="button" onClick={() => stageWidgetVisibilityChange('purchasing-grn-hero-card', false)} className="rounded-md px-1.5 py-0.5 text-sm text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Hide" title="Hide">×</button></div>}
        </div>}

        {/* Tab Navigation */}
        {isWidgetVisible('purchasing-grn-tab-navigation') && <div className="mb-6">
          <div className="border-b border-stone-200">
            <nav className="-mb-px flex space-x-8">
              <button
                onClick={() => setCurrentView('po')}
                className={`py-2 px-1 border-b-2 font-medium text-sm ${
                  currentView === 'po'
                    ? 'border-stone-900 text-stone-900'
                    : 'border-transparent text-stone-500 hover:text-stone-700 hover:border-stone-300'
                }`}
              >
                Purchase Orders
              </button>
              <button
                onClick={() => setCurrentView('grn')}
                className={`py-2 px-1 border-b-2 font-medium text-sm ${
                  currentView === 'grn'
                    ? 'border-stone-900 text-stone-900'
                    : 'border-transparent text-stone-500 hover:text-stone-700 hover:border-stone-300'
                }`}
              >
                GRN Records ({filteredGrns.length})
              </button>
            </nav>
          </div>
          {!widgetControlsLocked && <div className="mt-3"><button type="button" onClick={() => stageWidgetVisibilityChange('purchasing-grn-tab-navigation', false)} className="rounded-md px-1.5 py-0.5 text-sm text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Hide" title="Hide">×</button></div>}
        </div>}

        {/* Purchase Orders View */}
        {isWidgetVisible('purchasing-grn-po-view-card') && currentView === 'po' && (
          <>
          <div className="overflow-hidden rounded-lg border border-blue-100 bg-white">
            <div className="border-b border-stone-100 px-6 py-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-base font-semibold text-stone-900">Available Purchase Orders</h2>
                  <p className="mt-1 text-sm text-stone-500">
                    Purchase orders that are approved or pending and can receive goods.
                  </p>
                </div>
                <div className="inline-flex items-center gap-2 inline-flex items-center gap-2 text-sm text-stone-500">
                  <span className="h-2 w-2 rounded-full bg-emerald-400"></span>
                  {filteredPurchaseOrders.length} of {purchaseOrders.length} receivable orders
                </div>
              </div>
            </div>

            {purchaseOrders.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <h3 className="mb-2 text-lg font-medium text-stone-900">No Purchase Orders Available</h3>
                <p className="mb-4 text-stone-600">
                  There are no approved or pending purchase orders that can receive goods.
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  <button
                    onClick={() => router.push('/dashboard/purchasing/purchase-orders')}
                    className="inline-flex items-center rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-stone-700"
                  >
                    Create Purchase Order
                  </button>
                  <button
                    type="button"
                    onClick={openDirectGrn}
                    className="inline-flex items-center rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 transition-colors hover:bg-stone-50"
                  >
                    Receive without PO
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="border-b border-blue-100 bg-stone-50 px-6 py-4">
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-6">
                    <div className="lg:col-span-2">
                      <label className="mb-1 block text-xs font-semibold text-stone-500">Search</label>
                      <input
                        type="text"
                        value={poSearch}
                        onChange={(e) => setPoSearch(e.target.value)}
                        placeholder="PO #, supplier, email, phone"
                        className="w-full rounded-md border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-black focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold text-stone-500">Status</label>
                      <select
                        value={poStatusFilter}
                        onChange={(e) => setPoStatusFilter(e.target.value)}
                        className="w-full rounded-md border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-black focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                      >
                        <option value="all">All</option>
                        <option value="pending">Pending</option>
                        <option value="approved">Approved</option>
                        <option value="received">Received</option>
                        <option value="cancelled">Cancelled</option>
                      </select>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold text-stone-500">Supplier</label>
                      <select
                        value={poSupplierFilter}
                        onChange={(e) => setPoSupplierFilter(e.target.value)}
                        className="w-full rounded-md border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-black focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                      >
                        <option value="all">All Suppliers</option>
                        {poSuppliers.map((supplierName) => (
                          <option key={supplierName} value={supplierName}>{supplierName}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold text-stone-500">From Date</label>
                      <input
                        type="date"
                        value={poFromDate}
                        onChange={(e) => setPoFromDate(e.target.value)}
                        className="w-full rounded-md border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-black focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold text-stone-500">To Date</label>
                      <input
                        type="date"
                        value={poToDate}
                        onChange={(e) => setPoToDate(e.target.value)}
                        className="w-full rounded-md border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-black focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                      />
                    </div>
                  </div>
                </div>

                <div className="overflow-x-auto bg-white">
                  <table className="min-w-full divide-y divide-stone-200/80">
                    <thead className="bg-stone-100/80">
                      <tr>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                          Order #
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                          Supplier
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                          Order Date
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                          Expected Delivery
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                          Status
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                          Purchase Price
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                          Sell Price
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                          Total Amount
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                          Items
                        </th>
                        <th className="relative px-6 py-3">
                          <span className="sr-only">Actions</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-200/70 bg-white">
                      {paginatedOrders.length === 0 ? (
                        <tr>
                          <td colSpan={10} className="px-6 py-8 text-center text-sm text-stone-500">
                            No purchase orders found for selected filters.
                          </td>
                        </tr>
                      ) : (
                      paginatedOrders.map((order) => (
                        <tr
                          key={order.id}
                          onClick={() => setViewingOrder(order)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') setViewingOrder(order);
                          }}
                          tabIndex={0}
                          title="View purchase order"
                          className="cursor-pointer transition hover:bg-stone-50 focus:bg-stone-50 focus:outline-none"
                        >
                          <td className="whitespace-nowrap px-6 py-4 text-sm font-medium text-stone-900">
                            <span className="inline-flex items-center rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">
                              {order.order_number}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-6 py-4 text-sm text-stone-900">
                            <div className="flex items-center gap-3">
                              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-stone-900 text-xs font-bold text-white">
                                {order.supplier.name.charAt(0).toUpperCase()}
                              </div>
                              <span className="font-medium text-stone-800">{order.supplier.name}</span>
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-6 py-4 text-sm text-stone-600">
                            {new Date(order.created_at || order.order_date).toLocaleString()}
                          </td>
                          <td className="whitespace-nowrap px-6 py-4 text-sm text-stone-600">
                            {order.expected_delivery_date
                              ? new Date(order.expected_delivery_date).toLocaleDateString()
                              : 'Not specified'
                            }
                          </td>
                          <td className="whitespace-nowrap px-6 py-4">
                            <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${getStatusColor(order.status)}`}>
                              {getStatusLabel(order.status)}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-6 py-4 text-sm text-stone-600">
                            {getPriceRange(order, 'purchase')}
                          </td>
                          <td className="whitespace-nowrap px-6 py-4 text-sm text-stone-600">
                            {getPriceRange(order, 'sell')}
                          </td>
                          <td className="whitespace-nowrap px-6 py-4 text-sm font-semibold text-stone-800">
                            LKR {parseFloat(order.total_amount.toString()).toFixed(2)}
                          </td>
                          <td className="whitespace-nowrap px-6 py-4 text-sm text-stone-600">
                            <span className="inline-flex items-center rounded-full border border-stone-200 bg-stone-100 px-2.5 py-0.5 text-xs font-medium text-stone-700">
                              {order.items.length} items
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-6 py-4 text-right text-sm font-medium" onClick={(e) => e.stopPropagation()}>
                            <div className="flex justify-end gap-2">
                              <button
                                onClick={() => openEditPurchaseOrder(order)}
                                className="rounded-full border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-100"
                              >
                                Edit PO
                              </button>
                              <button
                                onClick={() => removePurchaseOrder(order)}
                                disabled={hasGrnForOrder(order.id)}
                                className="rounded-full border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                Delete PO
                              </button>
                              {hasGrnForOrder(order.id) ? (
                                <span className="inline-flex items-center rounded-full border border-stone-200 bg-stone-100 px-3 py-1 text-xs font-semibold text-stone-600">
                                  GRN Created
                                </span>
                              ) : (
                                <button
                                  onClick={() => createGRN(order)}
                                  className="rounded-full bg-stone-900 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-stone-700"
                                >
                                  Create GRN
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      )))}
                    </tbody>
                  </table>
                </div>

                {/* Pagination */}
                {filteredPurchaseOrders.length > 0 && totalPages > 1 && (
                  <div className="flex items-center justify-between border-t border-stone-200 bg-white px-4 py-3 sm:px-6">
                    <div className="flex flex-1 justify-between sm:hidden">
                      <button
                        onClick={() => handlePageChange(currentPage - 1)}
                        disabled={currentPage === 1}
                        className="relative inline-flex items-center rounded-full border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Previous
                      </button>
                      <button
                        onClick={() => handlePageChange(currentPage + 1)}
                        disabled={currentPage === totalPages}
                        className="relative ml-3 inline-flex items-center rounded-full border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Next
                      </button>
                    </div>
                    <div className="hidden sm:flex sm:flex-1 sm:items-center sm:justify-between">
                      <div>
                        <p className="text-sm text-stone-700">
                          Showing <span className="font-medium">{startIndex + 1}</span> to{' '}
                          <span className="font-medium">{Math.min(endIndex, filteredPurchaseOrders.length)}</span> of{' '}
                          <span className="font-medium">{filteredPurchaseOrders.length}</span> results
                        </p>
                      </div>
                      <div>
                        <nav className="relative z-0 inline-flex -space-x-px overflow-hidden rounded-xl border border-stone-200 shadow-sm" aria-label="Pagination">
                          <button
                            onClick={() => handlePageChange(currentPage - 1)}
                            disabled={currentPage === 1}
                            className="relative inline-flex items-center border-r border-stone-200 bg-white px-3 py-2 text-sm font-medium text-stone-500 transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <span className="sr-only">Previous</span>
                            <svg className="h-5 w-5" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor">
                              <path fillRule="evenodd" d="M12.707 5.293a1 1 0 010 1.414L9.414 10l3.293 3.293a1 1 0 01-1.414 1.414l-4-4a1 1 0 010-1.414l4-4a1 1 0 011.414 0z" clipRule="evenodd" />
                            </svg>
                          </button>
                          {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => (
                            <button
                              key={page}
                              onClick={() => handlePageChange(page)}
                              className={`relative inline-flex items-center border-r border-stone-200 px-4 py-2 text-sm font-medium ${
                                page === currentPage
                                  ? 'z-10 bg-stone-900 text-white'
                                  : 'bg-white text-stone-600 hover:bg-stone-50'
                              }`}
                            >
                              {page}
                            </button>
                          ))}
                          <button
                            onClick={() => handlePageChange(currentPage + 1)}
                            disabled={currentPage === totalPages}
                            className="relative inline-flex items-center bg-white px-3 py-2 text-sm font-medium text-stone-500 transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <span className="sr-only">Next</span>
                            <svg className="h-5 w-5" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor">
                              <path fillRule="evenodd" d="M7.293 14.707a1 1 0 010-1.414L10.586 10 7.293 6.707a1 1 0 011.414-1.414l4 4a1 1 0 010 1.414l-4 4a1 1 0 01-1.414 0z" clipRule="evenodd" />
                            </svg>
                          </button>
                        </nav>
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
          {!widgetControlsLocked && <div className="mt-3"><button type="button" onClick={() => stageWidgetVisibilityChange('purchasing-grn-po-view-card', false)} className="rounded-md px-1.5 py-0.5 text-sm text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Hide" title="Hide">×</button></div>}
          </>
        )}

        {/* GRN Records View */}
        {isWidgetVisible('purchasing-grn-records-view-card') && currentView === 'grn' && (
          <>
          <div className="overflow-hidden rounded-lg border border-blue-100 bg-white">
            <div className="border-b border-stone-100 px-6 py-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-base font-semibold text-stone-900">GRN Records</h2>
                  <p className="mt-1 text-sm text-stone-500">
                    View and manage existing Goods Received Notes.
                  </p>
                </div>
                <div className="inline-flex items-center gap-2 inline-flex items-center gap-2 text-sm text-stone-500">
                  <span className="h-2 w-2 rounded-full bg-cyan-300"></span>
                  {filteredGrns.length} filtered records
                </div>
              </div>
            </div>

            {grns.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <div className="mb-4 text-6xl text-stone-400">📋</div>
                <h3 className="mb-2 text-lg font-medium text-stone-900">No GRN Records</h3>
                <p className="mb-4 text-stone-600">
                View and manage existing Goods Received Notes.
                </p>
                <button
                  onClick={() => setCurrentView('po')}
                  className="inline-flex items-center rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-stone-700"
                >
                  Create First GRN
                </button>
              </div>
            ) : (
              <>
                <div className="border-b border-blue-100 bg-stone-50 px-6 py-4">
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-6">
                    <div className="lg:col-span-2">
                      <label className="mb-1 block text-xs font-semibold text-stone-500">Search</label>
                      <input
                        type="text"
                        value={grnSearch}
                        onChange={(e) => setGrnSearch(e.target.value)}
                        placeholder="GRN #, PO #, supplier"
                        className="w-full rounded-md border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-black focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold text-stone-500">Status</label>
                      <select
                        value={grnStatusFilter}
                        onChange={(e) => setGrnStatusFilter(e.target.value)}
                        className="w-full rounded-md border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-black focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                      >
                        <option value="all">All</option>
                        <option value="pending">Pending</option>
                        <option value="approved">Approved</option>
                        <option value="received">Received</option>
                        <option value="cancelled">Cancelled</option>
                      </select>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold text-stone-500">Supplier</label>
                      <select
                        value={grnSupplierFilter}
                        onChange={(e) => setGrnSupplierFilter(e.target.value)}
                        className="w-full rounded-md border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-black focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                      >
                        <option value="all">All Suppliers</option>
                        {grnSuppliers.map((supplierName) => (
                          <option key={supplierName} value={supplierName}>{supplierName}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold text-stone-500">From Date</label>
                      <input
                        type="date"
                        value={grnFromDate}
                        onChange={(e) => setGrnFromDate(e.target.value)}
                        className="w-full rounded-md border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-black focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold text-stone-500">To Date</label>
                      <input
                        type="date"
                        value={grnToDate}
                        onChange={(e) => setGrnToDate(e.target.value)}
                        className="w-full rounded-md border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-black focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                      />
                    </div>
                  </div>
                </div>

                <div className="overflow-x-auto bg-white">
                <table className="min-w-full divide-y divide-stone-200/80">
                  <thead className="bg-stone-100/80">
                    <tr>
                      <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                        GRN #
                      </th>
                      <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                        PO #
                      </th>
                      <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                        Supplier
                      </th>
                      <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                        Received Date
                      </th>
                      <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                        Status
                      </th>
                      <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                        Net Amount
                      </th>
                      <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                        Payment
                      </th>
                      <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                        Payment Option
                      </th>
                      <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                        Items
                      </th>
                      <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                        Total Accepted
                      </th>
                      <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                        Store
                      </th>
                      <th className="relative px-6 py-3">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-200/70 bg-white">
                    {paginatedGrns.length === 0 ? (
                      <tr>
                        <td colSpan={12} className="px-6 py-8 text-center text-sm text-stone-500">
                          No GRN records found for selected filters.
                        </td>
                      </tr>
                    ) : (
                      paginatedGrns.map((grn) => (
                        <tr
                          key={grn.id}
                          onClick={() => setViewingGrn(grn)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') setViewingGrn(grn);
                          }}
                          tabIndex={0}
                          title="View GRN"
                          className="cursor-pointer transition hover:bg-stone-50 focus:bg-stone-50 focus:outline-none"
                        >
                          <td className="whitespace-nowrap px-6 py-4 text-sm font-medium text-stone-900">
                            <span className="inline-flex items-center rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">
                              {grn.grn_number}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-6 py-4 text-sm text-stone-900">
                            {grn.purchase_order.source === 'direct_grn' ? (
                              <span title={`Received without a purchase order (${grn.purchase_order.order_number})`}>
                                <span className="mr-1.5 rounded bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-200">Direct</span>
                                <span className="text-stone-500">{grn.purchase_order.order_number}</span>
                              </span>
                            ) : (
                              grn.purchase_order.order_number
                            )}
                          </td>
                          <td className="whitespace-nowrap px-6 py-4 text-sm text-stone-900">
                            {grn.purchase_order.supplier.name}
                          </td>
                          <td className="whitespace-nowrap px-6 py-4 text-sm text-stone-600">
                            {new Date(grn.received_date).toLocaleDateString()}
                          </td>
                          <td className="whitespace-nowrap px-6 py-4">
                            <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${getStatusColor(grn.status)}`}>
                              {grn.status}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-6 py-4 text-sm font-semibold text-stone-800">
                            LKR {Number(grn.net_amount || 0).toFixed(2)}
                          </td>
                          <td className="whitespace-nowrap px-6 py-4 text-sm">
                            <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${
                              grn.payment_status === 'paid'
                                ? 'bg-emerald-100 text-emerald-700'
                                : grn.payment_status === 'partial'
                                ? 'bg-amber-100 text-amber-700'
                                : 'bg-rose-100 text-rose-700'
                            }`}>
                              {grn.payment_status || 'unpaid'}
                            </span>
                            {Number(grn.pending_payment_amount || 0) > 0 && (
                              <span className="mt-1 block text-xs text-amber-700">LKR {Number(grn.pending_payment_amount || 0).toFixed(2)} awaiting approval</span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-6 py-4 text-sm text-stone-700">
                            <div className="space-y-1">
                              <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${
                                grn.payment_timing === 'on_time'
                                  ? 'bg-cyan-100 text-cyan-700'
                                  : 'bg-stone-100 text-stone-700'
                              }`}>
                                {grn.payment_timing === 'on_time' ? 'On-time' : 'Post'}
                              </span>
                              {grn.payment_timing === 'on_time' && (
                                <p className="text-xs text-stone-500">
                                  {grn.payment_type || '-'} • {grn.payment_reference || '-'}
                                </p>
                              )}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-6 py-4 text-sm text-stone-600">
                            <span className="inline-flex items-center rounded-full border border-stone-200 bg-stone-100 px-2.5 py-0.5 text-xs font-medium text-stone-700">
                              {grn.grn_items.length} items
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-6 py-4 text-sm font-semibold text-stone-800">
                            {Number(grn.grn_items.reduce((sum, item) => sum + (Number(item.accepted_quantity) || 0), 0)).toFixed(2)}
                          </td>
                          <td className="whitespace-nowrap px-6 py-4 text-sm" title={grn.store_status === 'rejected' ? grn.store_note || '' : undefined}>
                            <span
                              className={`inline-flex items-center rounded px-1.5 py-0.5 text-xs font-medium ${
                                grn.store_status === 'accepted'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : grn.store_status === 'rejected'
                                    ? 'bg-rose-50 text-rose-700'
                                    : 'bg-amber-50 text-amber-800'
                              }`}
                            >
                              {grn.store_status === 'accepted' ? 'In stock' : grn.store_status === 'rejected' ? 'Sent back' : 'Waiting for store'}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-6 py-4 text-right text-sm font-medium" onClick={(e) => e.stopPropagation()}>
                            <div className="flex space-x-2">
                              <button
                                onClick={() => editGRN(grn)}
                                className="rounded-full border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-100"
                              >
                                Edit
                              </button>
                              <button
                                onClick={() => deleteGRN(grn.id)}
                                className="rounded-full border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 transition hover:bg-red-100"
                              >
                                Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
                </div>

                {filteredGrns.length > 0 && (
                  <div className="flex items-center justify-between border-t border-stone-200 bg-white px-4 py-3 sm:px-6">
                    <div className="flex flex-1 justify-between sm:hidden">
                      <button
                        onClick={() => setGrnCurrentPage((prev) => Math.max(1, prev - 1))}
                        disabled={grnCurrentPage === 1}
                        className="relative inline-flex items-center rounded-full border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Previous
                      </button>
                      <button
                        onClick={() => setGrnCurrentPage((prev) => Math.min(grnTotalPages, prev + 1))}
                        disabled={grnCurrentPage === grnTotalPages}
                        className="relative ml-3 inline-flex items-center rounded-full border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Next
                      </button>
                    </div>

                    <div className="hidden sm:flex sm:flex-1 sm:items-center sm:justify-between">
                      <p className="text-sm text-stone-700">
                        Showing <span className="font-medium">{grnStartIndex + 1}</span> to{' '}
                        <span className="font-medium">{Math.min(grnEndIndex, filteredGrns.length)}</span> of{' '}
                        <span className="font-medium">{filteredGrns.length}</span> GRN records
                      </p>

                      <nav className="relative z-0 inline-flex -space-x-px overflow-hidden rounded-xl border border-stone-200 shadow-sm" aria-label="GRN Pagination">
                        <button
                          onClick={() => setGrnCurrentPage((prev) => Math.max(1, prev - 1))}
                          disabled={grnCurrentPage === 1}
                          className="relative inline-flex items-center border-r border-stone-200 bg-white px-3 py-2 text-sm font-medium text-stone-500 transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <span className="sr-only">Previous</span>
                          <svg className="h-5 w-5" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor">
                            <path fillRule="evenodd" d="M12.707 5.293a1 1 0 010 1.414L9.414 10l3.293 3.293a1 1 0 01-1.414 1.414l-4-4a1 1 0 010-1.414l4-4a1 1 0 011.414 0z" clipRule="evenodd" />
                          </svg>
                        </button>

                        {Array.from({ length: grnTotalPages }, (_, i) => i + 1).map((page) => (
                          <button
                            key={page}
                            onClick={() => setGrnCurrentPage(page)}
                            className={`relative inline-flex items-center border-r border-stone-200 px-4 py-2 text-sm font-medium ${
                              page === grnCurrentPage
                                ? 'z-10 bg-stone-900 text-white'
                                : 'bg-white text-stone-600 hover:bg-stone-50'
                            }`}
                          >
                            {page}
                          </button>
                        ))}

                        <button
                          onClick={() => setGrnCurrentPage((prev) => Math.min(grnTotalPages, prev + 1))}
                          disabled={grnCurrentPage === grnTotalPages}
                          className="relative inline-flex items-center bg-white px-3 py-2 text-sm font-medium text-stone-500 transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <span className="sr-only">Next</span>
                          <svg className="h-5 w-5" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor">
                            <path fillRule="evenodd" d="M7.293 14.707a1 1 0 010-1.414L10.586 10 7.293 6.707a1 1 0 011.414-1.414l4 4a1 1 0 010 1.414l-4 4a1 1 0 01-1.414 0z" clipRule="evenodd" />
                          </svg>
                        </button>
                      </nav>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
          {!widgetControlsLocked && <div className="mt-3"><button type="button" onClick={() => stageWidgetVisibilityChange('purchasing-grn-records-view-card', false)} className="rounded-md px-1.5 py-0.5 text-sm text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Hide" title="Hide">×</button></div>}
          </>
        )}
      </div>

      {/* Purchase Order Edit Modal */}
      {isWidgetVisible('purchasing-grn-po-edit-modal-pane') && showPoEditModal && editingPurchaseOrder && (
        <PurchaseOrderEditModal
          order={editingPurchaseOrder}
          token={token}
          onClose={() => {
            setShowPoEditModal(false);
            setEditingPurchaseOrder(null);
          }}
          onSaved={(message) => {
            setShowPoEditModal(false);
            setEditingPurchaseOrder(null);
            fetchPurchaseOrders();
            fetchGRNs();
            showNotice('Purchase order updated', message, 'success');
          }}
        />
      )}

      {/* Notice Modal */}
      {noticeModal && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-stone-950/55 p-4">
          <div className="w-full max-w-md rounded-lg border border-stone-200 bg-white p-5 shadow-xl">
            <div className="mb-3 flex items-center gap-3">
              <div className={`flex h-10 w-10 items-center justify-center rounded-full text-white ${
                noticeModal.tone === 'success'
                  ? 'bg-emerald-500'
                  : noticeModal.tone === 'error'
                  ? 'bg-red-500'
                  : 'bg-blue-500'
              }`}>
                {noticeModal.tone === 'success' ? '✓' : noticeModal.tone === 'error' ? '!' : 'i'}
              </div>
              <h4 className="text-lg font-semibold text-stone-900">{noticeModal.title}</h4>
            </div>
            <p className="text-sm text-stone-600">{noticeModal.message}</p>
            <div className="mt-5 flex justify-end">
              <button
                onClick={() => setNoticeModal(null)}
                className="rounded-full bg-stone-900 px-5 py-2 text-sm font-medium text-white transition hover:bg-stone-700"
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal */}
      {confirmModal && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-stone-950/55 p-4">
          <div className="w-full max-w-md rounded-lg border border-stone-200 bg-white p-5 shadow-xl">
            <div className="mb-3 flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-amber-500 text-white">?</div>
              <h4 className="text-lg font-semibold text-stone-900">{confirmModal.title}</h4>
            </div>
            <p className="text-sm text-stone-600">{confirmModal.message}</p>
            <div className="mt-5 flex justify-end gap-3">
              <button
                onClick={() => {
                  setConfirmModal(null);
                  setConfirmAction(null);
                }}
                className="rounded-full border border-stone-300 bg-white px-5 py-2 text-sm font-medium text-stone-700 transition hover:bg-stone-50"
              >
                Cancel
              </button>
              <button
                onClick={async () => {
                  if (confirmAction) {
                    await confirmAction();
                  }
                  setConfirmModal(null);
                  setConfirmAction(null);
                }}
                className="rounded-full bg-stone-900 px-5 py-2 text-sm font-medium text-white transition hover:bg-stone-700"
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}

      {showSuperAdminConfirmModal && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-stone-900/50 p-4"><div className="w-full max-w-lg rounded-xl bg-white shadow-xl"><div className="border-b border-stone-200 px-5 py-4"><h3 className="text-base font-semibold text-stone-900">{superAdminModalMode === 'unlock' ? 'Unlock Widget Controls' : superAdminModalMode === 'restore' ? 'Restore Hidden Widgets' : 'Fix Widget Visibility'}</h3></div><div className="space-y-4 px-5 py-4"><div className="grid gap-3 md:grid-cols-2"><input type="email" value={superAdminEmail} onChange={(e) => setSuperAdminEmail(e.target.value)} placeholder="Super Admin Email" className="rounded-lg border border-stone-300 p-2 text-sm text-stone-900" /><input type="password" value={superAdminPassword} onChange={(e) => setSuperAdminPassword(e.target.value)} placeholder="Super Admin Password" className="rounded-lg border border-stone-300 p-2 text-sm text-stone-900" /></div>{superAdminModalMode === 'restore' && restoreWidgetListVisible && <div className="max-h-48 space-y-2 overflow-y-auto rounded-lg border border-stone-200 p-3">{purchasingGrnWidgetItems.filter((item) => widgetVisibility[item.id] === false).map((item) => <div key={item.id} className="flex items-center justify-between gap-2 rounded-md border border-stone-200 px-3 py-2"><span className="text-sm text-stone-700">{item.name}</span><button type="button" onClick={() => restoreHiddenWidgetOneByOne(item.id)} disabled={restoreWidgetLoadingKey === item.id} className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white disabled:opacity-60">{restoreWidgetLoadingKey === item.id ? 'Restoring...' : 'Restore'}</button></div>)}</div>}</div><div className="flex flex-wrap items-center justify-end gap-2 border-t border-stone-200 px-5 py-4"><button type="button" onClick={rollbackPendingWidgetChanges} className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50" disabled={superAdminConfirmLoading}>Cancel</button>{superAdminModalMode === 'restore' && <button type="button" onClick={showRestoreWidgetList} className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50" disabled={superAdminConfirmLoading}>Show Hidden Widgets</button>}<button type="button" onClick={superAdminModalMode === 'unlock' ? unlockWidgetControls : applyWidgetVisibilityChanges} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" disabled={superAdminConfirmLoading}>{superAdminConfirmLoading ? 'Processing...' : superAdminModalMode === 'unlock' ? 'Unlock Widgets' : superAdminModalMode === 'restore' ? 'Confirm Restore' : 'Confirm and Fix'}</button></div></div></div>}

      {viewingOrder && (
        <PurchaseOrderViewModal
          order={viewingOrder}
          token={token}
          onClose={() => setViewingOrder(null)}
          onPrintError={(message) => showNotice('Could not print', message, 'error')}
          leftActions={
            <>
              <button
                type="button"
                onClick={() => {
                  const o = viewingOrder;
                  setViewingOrder(null);
                  openEditPurchaseOrder(o);
                }}
                className="inline-flex items-center justify-center rounded-md border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
              >
                Edit order
              </button>
              {!hasGrnForOrder(viewingOrder.id) && (
                <button
                  type="button"
                  onClick={() => {
                    const o = viewingOrder;
                    setViewingOrder(null);
                    removePurchaseOrder(o);
                  }}
                  className="inline-flex items-center justify-center rounded-md border border-rose-200 bg-white px-3 py-2 text-sm font-medium text-rose-700 hover:bg-rose-50"
                >
                  Delete order
                </button>
              )}
            </>
          }
          primaryAction={
            hasGrnForOrder(viewingOrder.id) ? (
              <span className="inline-flex items-center rounded-md border border-stone-200 bg-stone-100 px-3 py-2 text-sm text-stone-600">GRN already created</span>
            ) : (
              <button
                type="button"
                onClick={() => {
                  const o = viewingOrder;
                  setViewingOrder(null);
                  createGRN(o);
                }}
                className="inline-flex items-center justify-center rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-700"
              >
                Create GRN
              </button>
            )
          }
        />
      )}

      {viewingGrn && (
        <GrnViewModal
          grn={viewingGrn as unknown as GrnView}
          onClose={() => setViewingGrn(null)}
          onEdit={() => {
            const g = viewingGrn;
            setViewingGrn(null);
            editGRN(g);
          }}
          onDelete={() => {
            const id = viewingGrn.id;
            setViewingGrn(null);
            deleteGRN(id);
          }}
        />
      )}

      {/* GRN Form Modal */}
      {isWidgetVisible('purchasing-grn-form-modal-pane') && showGrnForm && selectedOrder && (() => {
        const closeGrn = () => {
          setShowGrnForm(false);
          setIsEditing(false);
          setSelectedGrn(null);
          setSelectedOrder(null);
          setGrnOpenRows([]);
          setDirectMode(false);
        };
        const direct = directMode || selectedOrder.source === 'direct_grn';
        const fmt = (n: unknown) => Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const q = (n: unknown) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 3 });
        const day = (v?: string | null) =>
          v ? new Date(String(v).slice(0, 10) + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
        const label = 'mb-1 block text-xs font-medium text-stone-600';
        const field =
          'w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder-stone-400 outline-none transition focus:border-stone-500 focus:ring-2 focus:ring-emerald-600/20';
        const cell =
          'w-full rounded-md border border-stone-300 bg-white px-2 py-1.5 text-sm text-stone-900 outline-none transition focus:border-stone-500 focus:ring-2 focus:ring-emerald-600/20';
        const totals = grnFormData.items.reduce(
          (t, it) => ({
            received: t.received + Number(it.received_quantity || 0),
            accepted: t.accepted + Number(it.accepted_quantity || 0),
            rejected: t.rejected + Number(it.rejected_quantity || 0),
          }),
          { received: 0, accepted: 0, rejected: 0 }
        );
        const ordered = (selectedOrder.items ?? []).reduce((s, row) => s + Number(row.quantity || 0), 0);
        const noPrice = grnFormData.items.filter((it) => Number(it.accepted_quantity || 0) > 0 && Number(it.purchase_price || 0) <= 0).length;
        const toggleRow = (i: number) => setGrnOpenRows((prev) => (prev.includes(i) ? prev.filter((x) => x !== i) : [...prev, i]));
        const qualityTone: Record<string, string> = {
          accepted: 'text-emerald-700',
          rejected: 'text-rose-700',
          partial: 'text-amber-700',
          pending: 'text-stone-600',
        };

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/50 p-4" role="dialog" aria-modal="true" aria-labelledby="grn-form-title">
            <form onSubmit={handleGrnSubmit} className="flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-lg border border-stone-200 bg-white text-stone-900 shadow-xl">
              {/* Header */}
              <div className="flex items-start justify-between gap-4 border-b border-stone-200 px-6 py-4">
                <div className="min-w-0">
                  <h3 id="grn-form-title" className="text-lg font-semibold">
                    {isEditing ? 'Edit goods received note' : directMode ? 'Receive goods without a purchase order' : 'Receive goods'}
                  </h3>
                  {directMode ? (
                    <p className="text-sm text-stone-500">
                      For goods bought without an order, such as a cash buy or an urgent top-up. A direct-purchase order is recorded with the GRN.
                    </p>
                  ) : direct ? (
                    <p className="text-sm text-stone-500">
                      <span className="mr-1.5 rounded bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-200">Direct purchase</span>
                      {selectedOrder.supplier?.name || 'Supplier'} · {selectedOrder.order_number}
                    </p>
                  ) : (
                    <p className="text-sm text-stone-500">
                      <span className="font-medium text-stone-800">{selectedOrder.order_number}</span> · {selectedOrder.supplier?.name || 'Supplier'} · ordered{' '}
                      {day(selectedOrder.order_date)}
                      {selectedOrder.expected_delivery_date ? ` · due ${day(selectedOrder.expected_delivery_date)}` : ''}
                    </p>
                  )}
                </div>
                <button type="button" onClick={closeGrn} className="rounded-md p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Close">
                  <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18 18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>

              <div className="flex-1 overflow-y-auto">
                {/* 1. Delivery */}
                <section className="grid gap-4 border-b border-stone-200 px-6 py-5 md:grid-cols-[170px_minmax(0,1fr)] md:gap-8">
                  <div>
                    <h4 className="text-sm font-semibold">1. Delivery</h4>
                    <p className="mt-1 text-xs text-stone-500">{directMode ? 'Who delivered, what kind of goods, and when.' : 'When the goods arrived.'}</p>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-[200px_minmax(0,1fr)]">
                    {directMode && (
                      <div className="grid gap-4 sm:col-span-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                        <div>
                          <label htmlFor="grn-direct-supplier" className={label}>
                            Supplier <span className="text-rose-600">*</span>
                          </label>
                          <select id="grn-direct-supplier" value={directSupplierId} onChange={(e) => pickDirectSupplier(e.target.value)} className={field} required>
                            <option value="">Choose the supplier…</option>
                            {directSuppliers.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                          {directSupplierId && Number(selectedOrder.supplier?.outstanding_balance || 0) > 0 && (
                            <p className="mt-1 text-xs text-stone-500">Currently owed: LKR {fmt(selectedOrder.supplier?.outstanding_balance)}</p>
                          )}
                        </div>
                        <div>
                          <span className={label}>Goods</span>
                          <div className="inline-flex rounded-md border border-stone-300 p-0.5" role="radiogroup" aria-label="Kind of goods">
                            {(
                              [
                                ['raw_material', 'Raw materials'],
                                ['finished_good', 'Finished products'],
                              ] as const
                            ).map(([v, t]) => (
                              <button
                                key={v}
                                type="button"
                                role="radio"
                                aria-checked={directType === v}
                                onClick={() => askChangeDirectType(v)}
                                className={`rounded px-3 py-1.5 text-sm ${directType === v ? 'bg-stone-900 text-white' : 'text-stone-600 hover:bg-stone-100'}`}
                              >
                                {t}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                    <div>
                      <label htmlFor="grn-date" className={label}>
                        Received on <span className="text-rose-600">*</span>
                      </label>
                      <input
                        id="grn-date"
                        type="date"
                        value={grnFormData.received_date}
                        onChange={(e) => setGrnFormData({ ...grnFormData, received_date: e.target.value })}
                        className={field}
                        required
                      />
                    </div>
                    <div>
                      <label htmlFor="grn-notes" className={label}>
                        Notes
                      </label>
                      <input
                        id="grn-notes"
                        value={grnFormData.notes}
                        onChange={(e) => setGrnFormData({ ...grnFormData, notes: e.target.value })}
                        className={field}
                        placeholder="Optional, e.g. delivery note number, vehicle"
                      />
                    </div>
                  </div>
                </section>

                {/* 2. Items */}
                <section className="border-b border-stone-200 px-6 py-5">
                  <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
                    <div>
                      <h4 className="text-sm font-semibold">{directMode ? '2. What was received' : '2. Check the items'}</h4>
                      <p className="mt-1 text-xs text-stone-500">
                        {directMode ? (
                          <>Add each item from the supplier&apos;s invoice with its quantity and buy price. Enter <b>Rejected</b> for anything you send back. Accepted goods go into stock when the store accepts the GRN.</>
                        ) : direct ? (
                          <>Change <b>Received</b> or <b>Rejected</b> to correct the GRN. Accepted goods go into stock.</>
                        ) : (
                          <>Quantities start as ordered. Change <b>Received</b> if less arrived, and enter <b>Rejected</b> for anything you send back. Accepted goods go into stock.</>
                        )}
                      </p>
                    </div>
                    <p className="text-xs text-stone-600">
                      {!direct && (
                        <>
                          Ordered <b className="tabular-nums">{q(ordered)}</b> ·{' '}
                        </>
                      )}
                      received <b className="tabular-nums">{q(totals.received)}</b> · accepted{' '}
                      <b className="tabular-nums text-emerald-700">{q(totals.accepted)}</b>
                      {totals.rejected > 0 && (
                        <>
                          {' '}
                          · rejected <b className="tabular-nums text-rose-700">{q(totals.rejected)}</b>
                        </>
                      )}
                    </p>
                  </div>

                  <div className="overflow-x-auto rounded-md border border-stone-200">
                    <table className="w-full min-w-[1040px] text-sm">
                      <thead className="border-b border-stone-200 bg-stone-50 text-left text-xs font-medium text-stone-500">
                        <tr>
                          <th className="px-3 py-2">Item</th>
                          <th className="w-24 px-3 py-2 text-right">Received</th>
                          <th className="w-24 px-3 py-2 text-right">Rejected</th>
                          <th className="w-24 px-3 py-2 text-right">Accepted</th>
                          <th className="w-32 px-3 py-2 text-right" title="What you pay the supplier for one">
                            Buy price (LKR)
                          </th>
                          <th className="w-32 px-3 py-2 text-right" title="What the outlets and POS charge for one. Saving the GRN updates the item's selling price.">
                            Sell price (LKR)
                          </th>
                          <th className="w-36 px-3 py-2">Expiry</th>
                          <th className="w-28 px-3 py-2 text-right">Amount</th>
                          <th className="w-10 px-2 py-2">
                            <span className="sr-only">More</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {(selectedOrder.items ?? []).map((orderItem, index) => {
                          const row = grnFormData.items[index];
                          const open = grnOpenRows.includes(index);
                          const accepted = Number(row?.accepted_quantity || 0);
                          const price = Number(row?.purchase_price || 0);
                          const sell = Number(row?.sell_price || 0);
                          const margin = sell > 0 && price > 0 ? ((sell - price) / sell) * 100 : null;
                          const status = row?.quality_status || 'pending';
                          const short = Number(row?.received_quantity || 0) < Number(orderItem.quantity || 0);
                          return [
                            <tr key={`r-${orderItem.id}`} className="align-top">
                              <td className="px-3 py-2.5">
                                <div className="flex items-start justify-between gap-2">
                                  <p className="font-medium text-stone-900">{orderItem.inventory_item?.name || 'Removed item'}</p>
                                  {directMode && (
                                    <button
                                      type="button"
                                      onClick={() => removeDirectLine(index)}
                                      className="rounded px-1 text-stone-400 hover:bg-rose-50 hover:text-rose-700"
                                      aria-label={`Remove ${orderItem.inventory_item?.name}`}
                                      title="Remove this item"
                                    >
                                      ×
                                    </button>
                                  )}
                                </div>
                                <p className="text-xs text-stone-500">
                                  {direct ? (
                                    orderItem.new_unit !== undefined ? (
                                      directMode ? (
                                        <span className="mt-1 inline-flex items-center gap-1.5">
                                          <span className="text-emerald-700">New item · unit</span>
                                          <input
                                            value={orderItem.new_unit}
                                            onChange={(e) => setDirectNewUnit(index, e.target.value)}
                                            aria-label={`Unit for ${orderItem.inventory_item?.name}`}
                                            placeholder="kg, packs…"
                                            className="w-24 rounded border border-stone-300 px-1.5 py-0.5 text-xs text-stone-900"
                                          />
                                        </span>
                                      ) : (
                                        <span className="text-emerald-700">New item · {orderItem.new_unit}</span>
                                      )
                                    ) : null
                                  ) : (
                                    <>
                                      Ordered {q(orderItem.quantity)}
                                      {short && <span className="ml-1 text-amber-700">· short {q(Number(orderItem.quantity || 0) - Number(row?.received_quantity || 0))}</span>}
                                    </>
                                  )}
                                  {status !== 'pending' && <span className={`ml-1 capitalize ${qualityTone[status]}`}>· {status}</span>}
                                </p>
                              </td>
                              <td className="px-3 py-2">
                                <input
                                  type="number"
                                  aria-label={`Received, ${orderItem.inventory_item?.name}`}
                                  value={row?.received_quantity || 0}
                                  onChange={(e) => updateReceivedQuantity(index, parseFloat(e.target.value) || 0)}
                                  className={`${cell} text-right tabular-nums`}
                                  min="0"
                                  step="0.01"
                                  required
                                />
                              </td>
                              <td className="px-3 py-2">
                                <input
                                  type="number"
                                  aria-label={`Rejected, ${orderItem.inventory_item?.name}`}
                                  value={row?.rejected_quantity || 0}
                                  onChange={(e) => updateRejectedQuantity(index, parseFloat(e.target.value) || 0)}
                                  className={`${cell} text-right tabular-nums ${Number(row?.rejected_quantity || 0) > 0 ? 'border-rose-300 text-rose-700' : ''}`}
                                  min="0"
                                  step="0.01"
                                />
                              </td>
                              <td className="px-3 py-2.5 text-right font-medium tabular-nums text-emerald-700" title="Received minus rejected">
                                {q(accepted)}
                              </td>
                              <td className="px-3 py-2">
                                <input
                                  type="number"
                                  aria-label={`Buy price, ${orderItem.inventory_item?.name}`}
                                  value={row?.purchase_price || 0}
                                  onChange={(e) => updateGrnItem(index, 'purchase_price', parseFloat(e.target.value) || 0)}
                                  className={`${cell} text-right tabular-nums ${accepted > 0 && price <= 0 ? 'border-amber-300 bg-amber-50' : ''}`}
                                  min="0"
                                  step="0.01"
                                />
                              </td>
                              <td className="px-3 py-2">
                                <input
                                  type="number"
                                  aria-label={`Sell price, ${orderItem.inventory_item?.name}`}
                                  value={row?.sell_price || 0}
                                  onChange={(e) => updateGrnItem(index, 'sell_price', parseFloat(e.target.value) || 0)}
                                  className={`${cell} text-right tabular-nums ${sell > 0 && price > 0 && sell < price ? 'border-rose-300 text-rose-700' : ''}`}
                                  min="0"
                                  step="0.01"
                                />
                                <p
                                  className={`mt-1 text-right text-[11px] tabular-nums ${
                                    sell <= 0 ? 'text-stone-400' : margin !== null && margin < 0 ? 'text-rose-700' : 'text-stone-500'
                                  }`}
                                >
                                  {sell <= 0
                                    ? 'Keeps current price'
                                    : margin === null
                                      ? ' '
                                      : margin < 0
                                        ? `Below cost by ${fmt(price - sell)}`
                                        : `Margin ${margin.toFixed(1)}% · +${fmt(sell - price)}`}
                                </p>
                              </td>
                              <td className="px-3 py-2">
                                <input
                                  type="date"
                                  aria-label={`Expiry, ${orderItem.inventory_item?.name}`}
                                  value={row?.expiry_date || ''}
                                  onChange={(e) => updateGrnItem(index, 'expiry_date', e.target.value)}
                                  className={cell}
                                />
                              </td>
                              <td className="px-3 py-2.5 text-right tabular-nums">{price > 0 ? fmt(accepted * price) : <span className="text-stone-400">—</span>}</td>
                              <td className="px-2 py-2">
                                <button
                                  type="button"
                                  onClick={() => toggleRow(index)}
                                  aria-expanded={open}
                                  aria-label={open ? 'Hide more details' : 'More details: quality check and remarks'}
                                  title="Quality check and remarks"
                                  className={`rounded p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700 ${
                                    row?.remarks || status !== 'pending' ? 'text-stone-700' : ''
                                  }`}
                                >
                                  <svg className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="m6 9 6 6 6-6" />
                                  </svg>
                                </button>
                              </td>
                            </tr>,
                            open && (
                              <tr key={`d-${orderItem.id}`} className="bg-stone-50">
                                <td colSpan={9} className="px-3 py-3">
                                  <div className="grid gap-3 sm:grid-cols-[180px_minmax(0,1fr)]">
                                    <div>
                                      <label className={label}>Quality check</label>
                                      <select value={status} onChange={(e) => updateGrnItem(index, 'quality_status', e.target.value)} className={cell}>
                                        <option value="pending">Not checked yet</option>
                                        <option value="accepted">Passed</option>
                                        <option value="partial">Partly passed</option>
                                        <option value="rejected">Failed</option>
                                      </select>
                                    </div>
                                    <div>
                                      <label className={label}>Remarks</label>
                                      <input
                                        type="text"
                                        value={row?.remarks || ''}
                                        onChange={(e) => updateGrnItem(index, 'remarks', e.target.value)}
                                        className={cell}
                                        placeholder="e.g. damaged bags, reason for rejection"
                                      />
                                    </div>
                                  </div>
                                </td>
                              </tr>
                            ),
                          ];
                        })}
                        {directMode && (selectedOrder.items ?? []).length === 0 && (
                          <tr>
                            <td colSpan={9} className="px-3 py-6 text-center text-sm text-stone-500">
                              No items yet. Search for what was received below.
                            </td>
                          </tr>
                        )}
                      </tbody>
                      <tfoot className="border-t border-stone-200 bg-stone-50">
                        <tr>
                          <td colSpan={7} className="px-3 py-2.5 text-right text-sm text-stone-600">
                            Value of accepted goods (at buy price)
                          </td>
                          <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{fmt(grnTotalAmount)}</td>
                          <td />
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                  {directMode && (
                    <div className="mt-3">
                      <span className="mb-1 block text-xs font-medium text-stone-600">Add an item</span>
                      <StockItemPicker
                        items={directStock}
                        loading={directStockLoading}
                        kind={directType}
                        supplierId={Number(directSupplierId || 0)}
                        supplierName={selectedOrder.supplier?.name || ''}
                        takenIds={(selectedOrder.items ?? []).map((line) => line.inventory_item.id).filter((id) => id > 0)}
                        onPick={(item) => addDirectLine(item)}
                        onCreate={(name) => addDirectLine(null, name)}
                        onSwitchKind={askChangeDirectType}
                      />
                    </div>
                  )}
                  {noPrice > 0 && (
                    <p className="mt-2 text-xs text-amber-800">
                      {noPrice} accepted item{noPrice === 1 ? ' has' : 's have'} no buy price yet, so {noPrice === 1 ? 'its' : 'their'} value is 0. Enter the buy price from the supplier&apos;s invoice.
                    </p>
                  )}
                </section>

                {/* 3. Payment */}
                <section className="grid gap-4 px-6 py-5 md:grid-cols-[170px_minmax(0,1fr)] md:gap-8">
                  <div>
                    <h4 className="text-sm font-semibold">3. Payment</h4>
                    <p className="mt-1 text-xs text-stone-500">Pay the supplier now, or later from Accounts.</p>
                  </div>
                  <div className="space-y-4">
                    <div className="grid gap-2 sm:grid-cols-2">
                      {(
                        [
                          { v: 'post_payment', t: 'Pay later', d: 'Added to what you owe this supplier. Pay from Accounts › GRN payments.' },
                          { v: 'on_time', t: 'Pay now', d: 'Record the payment with this GRN (cash, bank transfer, cheque or card).' },
                        ] as const
                      ).map((o) => (
                        <label
                          key={o.v}
                          className={`flex cursor-pointer gap-2.5 rounded-md border px-3 py-2.5 ${
                            grnFormData.payment_timing === o.v ? 'border-stone-900 bg-stone-50' : 'border-stone-200 hover:border-stone-300'
                          }`}
                        >
                          <input
                            type="radio"
                            name="grn-pay-timing"
                            checked={grnFormData.payment_timing === o.v}
                            onChange={() =>
                              setGrnFormData({
                                ...grnFormData,
                                payment_timing: o.v,
                                paid_amount: o.v === 'on_time' ? grnFormData.paid_amount : 0,
                                payment_reference: o.v === 'on_time' ? grnFormData.payment_reference : '',
                              })
                            }
                            className="mt-0.5 h-4 w-4 accent-stone-900"
                          />
                          <span>
                            <span className="block text-sm font-medium">{o.t}</span>
                            <span className="block text-xs text-stone-500">{o.d}</span>
                          </span>
                        </label>
                      ))}
                    </div>

                    <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-md border border-stone-200 bg-stone-200 text-sm">
                      <div className="bg-white px-3 py-2">
                        <dt className="text-xs text-stone-500">Goods value</dt>
                        <dd className="mt-0.5 font-medium tabular-nums">LKR {fmt(grnTotalAmount)}</dd>
                      </div>
                      <div className="bg-white px-3 py-2">
                        <dt>
                          <label htmlFor="grn-discount" className="text-xs text-stone-500">
                            Discount (LKR)
                          </label>
                        </dt>
                        <dd>
                          <input
                            id="grn-discount"
                            type="number"
                            value={grnFormData.discount_amount}
                            onChange={(e) => setGrnFormData({ ...grnFormData, discount_amount: parseFloat(e.target.value) || 0 })}
                            className="mt-0.5 w-full rounded border border-stone-300 px-2 py-1 text-right text-sm tabular-nums outline-none focus:border-stone-500"
                            min="0"
                            max={Number(grnTotalAmount || 0)}
                            step="0.01"
                          />
                        </dd>
                      </div>
                      <div className="bg-white px-3 py-2">
                        <dt className="text-xs text-stone-500">To pay</dt>
                        <dd className="mt-0.5 text-base font-semibold tabular-nums">LKR {fmt(grnNetAmount)}</dd>
                      </div>
                    </dl>

                    {grnFormData.payment_timing === 'on_time' && (
                      <div className="space-y-3 rounded-md border border-stone-200 p-3">
                        <label className="flex cursor-pointer items-center gap-2 text-sm text-stone-700">
                          <input
                            type="checkbox"
                            checked={useMultiplePayments}
                            onChange={(e) => setUseMultiplePayments(e.target.checked)}
                            className="h-4 w-4 accent-stone-900"
                          />
                          Split across more than one payment method
                        </label>

                        {!useMultiplePayments ? (
                          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                            <div>
                              <label htmlFor="grn-pay-co" className={label}>
                                Pay from
                              </label>
                              <select id="grn-pay-co" value={paymentCompanyId} onChange={(e) => setPaymentCompanyId(e.target.value)} className={field}>
                                <option value="">Select account</option>
                                {companyAccounts.map((company) => (
                                  <option key={company.id} value={String(company.id)}>
                                    {company.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label htmlFor="grn-pay-type" className={label}>
                                Method
                              </label>
                              <select
                                id="grn-pay-type"
                                value={grnFormData.payment_type}
                                onChange={(e) => setGrnFormData({ ...grnFormData, payment_type: e.target.value })}
                                className={field}
                              >
                                <option value="cash">Cash</option>
                                <option value="bank_transfer">Bank transfer</option>
                                <option value="cheque">Cheque</option>
                                <option value="card">Card</option>
                              </select>
                            </div>
                            <div>
                              <label htmlFor="grn-pay-amount" className={label}>
                                Amount (LKR)
                              </label>
                              <input
                                id="grn-pay-amount"
                                type="number"
                                value={grnFormData.paid_amount}
                                onChange={(e) => setGrnFormData({ ...grnFormData, paid_amount: parseFloat(e.target.value) || 0 })}
                                className={`${field} text-right tabular-nums`}
                                min="0"
                                max={Number(grnNetAmount || 0)}
                                step="0.01"
                              />
                              <p className="mt-1 text-xs text-stone-500">
                                Available LKR {fmt(onTimeAvailableBalance)}
                                {Number(grnFormData.paid_amount || 0) !== Number(grnNetAmount || 0) && grnNetAmount > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => setGrnFormData({ ...grnFormData, paid_amount: Number(grnNetAmount || 0) })}
                                    className="ml-2 font-medium text-stone-700 underline underline-offset-2"
                                  >
                                    Pay in full
                                  </button>
                                )}
                              </p>
                            </div>
                            <div>
                              <label htmlFor="grn-pay-ref" className={label}>
                                Reference
                              </label>
                              <input
                                id="grn-pay-ref"
                                type="text"
                                value={grnFormData.payment_reference}
                                onChange={(e) => setGrnFormData({ ...grnFormData, payment_reference: e.target.value })}
                                className={field}
                                placeholder="Transfer ID, cheque no."
                              />
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {paymentLines.map((line, index) => (
                              <div key={`payment-line-${index}`} className="grid gap-2 sm:grid-cols-[140px_130px_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
                                <div>
                                  <label className={label}>Method</label>
                                  <select
                                    value={line.payment_type}
                                    onChange={(e) =>
                                      updatePaymentLine(index, {
                                        payment_type: e.target.value as 'cash' | 'bank_transfer' | 'cheque' | 'card',
                                        company_id: e.target.value === 'bank_transfer' ? null : line.company_id || Number(paymentCompanyId || 0) || null,
                                        bank_account_id: e.target.value === 'bank_transfer' ? line.bank_account_id : null,
                                      })
                                    }
                                    className={field}
                                  >
                                    <option value="cash">Cash</option>
                                    <option value="bank_transfer">Bank transfer</option>
                                    <option value="cheque">Cheque</option>
                                    <option value="card">Card</option>
                                  </select>
                                </div>
                                <div>
                                  <label className={label}>Amount (LKR)</label>
                                  <input
                                    type="number"
                                    value={line.amount}
                                    onChange={(e) => updatePaymentLine(index, { amount: parseFloat(e.target.value) || 0 })}
                                    min="0"
                                    step="0.01"
                                    className={`${field} text-right tabular-nums`}
                                  />
                                </div>
                                {line.payment_type === 'bank_transfer' ? (
                                  <div>
                                    <label className={label}>Bank account</label>
                                    <select
                                      value={String(line.bank_account_id || '')}
                                      onChange={(e) => updatePaymentLine(index, { bank_account_id: Number(e.target.value || 0) || null })}
                                      className={field}
                                    >
                                      <option value="">Select bank account</option>
                                      {companyBankAccounts.map((account) => (
                                        <option key={account.id} value={String(account.id)}>
                                          {account.bank_name} ({account.account_no})
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                ) : (
                                  <div>
                                    <label className={label}>Pay from</label>
                                    <select
                                      value={String(line.company_id || '')}
                                      onChange={(e) => updatePaymentLine(index, { company_id: Number(e.target.value || 0) || null })}
                                      className={field}
                                    >
                                      <option value="">Select account</option>
                                      {companyAccounts.map((company) => (
                                        <option key={company.id} value={String(company.id)}>
                                          {company.name}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                )}
                                <div>
                                  <label className={label}>Reference</label>
                                  <input
                                    type="text"
                                    value={String(line.reference || '')}
                                    onChange={(e) => updatePaymentLine(index, { reference: e.target.value })}
                                    placeholder="Transfer ID, cheque no."
                                    className={field}
                                  />
                                </div>
                                <button
                                  type="button"
                                  onClick={() => removePaymentLine(index)}
                                  disabled={paymentLines.length <= 1}
                                  className="mb-0.5 rounded p-2 text-stone-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
                                  aria-label="Remove payment"
                                >
                                  <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18 18 6M6 6l12 12" />
                                  </svg>
                                </button>
                              </div>
                            ))}
                            <div className="flex items-center justify-between border-t border-stone-100 pt-2 text-sm">
                              <button type="button" onClick={addPaymentLine} className="font-medium text-stone-700 hover:text-stone-900">
                                + Add payment method
                              </button>
                              <span className="text-stone-600">
                                Total paid <b className="tabular-nums text-stone-900">LKR {fmt(totalPaymentLinesAmount)}</b>
                              </span>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    <p className="text-xs text-stone-600">
                      You owe {selectedOrder.supplier?.name || 'this supplier'} <b className="tabular-nums">LKR {fmt(currentSupplierOutstanding)}</b> now.
                      {grnPendingAmount > 0 ? (
                        <>
                          {' '}
                          This GRN adds <b className="tabular-nums">LKR {fmt(grnPendingAmount)}</b>, making it <b className="tabular-nums">LKR {fmt(projectedSupplierOutstanding)}</b>.
                        </>
                      ) : (
                        ' This GRN is fully paid, so the amount owed does not change.'
                      )}
                    </p>
                  </div>
                </section>
              </div>

              {/* Footer */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 bg-stone-50 px-6 py-3">
                <p className="text-sm text-stone-600">
                  {q(totals.accepted)} accepted into stock · <span className="font-semibold text-stone-900">LKR {fmt(grnNetAmount)}</span>
                  {grnFormData.payment_timing === 'post_payment' ? ' to pay later' : ''}
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={closeGrn}
                    className="inline-flex items-center justify-center rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
                  >
                    Cancel
                  </button>
                  <button type="submit" className="inline-flex items-center justify-center rounded-md bg-stone-900 px-5 py-2 text-sm font-medium text-white hover:bg-stone-700">
                    {isEditing ? 'Save GRN' : 'Create GRN'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        );
      })()}
    </div>
  );
}