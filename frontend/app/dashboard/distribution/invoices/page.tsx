'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { askReason } from '@/lib/askReason';
import { useEffect, useMemo, useState, useRef, type CSSProperties } from 'react';
import { useRouter } from 'next/navigation';
import axios from '@/lib/http';

interface Customer { id: number; shop_name: string; customer_code: string; route_id?: number | null; }
interface Item { id: number; name: string; code: string; unit: string; sell_price: number; current_stock: number; }

interface CompanyProfile {
  name?: string;
  address?: string;
  phone?: string;
  email?: string;
  logo_url?: string;
  bank_accounts?: CompanyBankAccount[];
}

interface CompanyBankAccount {
  id: number;
  company_id?: number;
  bank_name?: string | null;
  branch?: string | null;
  account_no?: string | null;
  current_balance?: number | null;
}

interface LoadItemInfo {
  id: number;
  load_id: number;
  product_code: string;
  name: string;
  loaded_qty: number;
  qty: number;
  sell_price: number;
}

interface LoadItemSuggestion {
  load_item_id: number;
  inventory_item_id: number | null;
  item_code: string;
  item_name: string;
  unit: string;
  load_qty: number;
  load_available_qty: number;
  return_damaged_qty: number;
  sell_price: number;
  warehouse_stock: number;
}

interface InvoiceItem {
  id: number;
  inventory_item_id: number | null;
  source_load_item_id?: number | null;
  item_code: string;
  item_name: string;
  unit: string | null;
  quantity: number;
  unit_price: number;
  discount?: number;
}

interface GpsSnapshot {
  latitude: number;
  longitude: number;
  accuracy: number | null;
  captured_at: string;
}

interface InvoiceRecord {
  id: number;
  invoice_number: string;
  created_at?: string;
  customer_id: number;
  load_id?: number | null;
  customer?: { shop_name: string; customer_code?: string; route_id?: number | null };
  invoice_date: string;
  due_date?: string | null;
  subtotal?: number;
  discount?: number;
  total: number;
  paid_amount?: number;
  due_amount?: number;
  balance_amount?: number;
  status: string;
  is_dispatch_order?: boolean;
  dispatch_order_number?: string | null;
  items: InvoiceItem[];
  payments?: Array<{
    id: number;
    created_at?: string;
    payment_date?: string;
    cheque_date?: string | null;
    amount?: number;
    payment_method?: string;
    reference_no?: string | null;
    bank_name?: string | null;
    status?: string;
  }>;
  notes?: string | null;
  ref_latitude?: number | null;
  ref_longitude?: number | null;
  ref_gps_accuracy?: number | null;
  ref_gps_captured_at?: string | null;
  billing_latitude?: number | null;
  billing_longitude?: number | null;
  billing_gps_accuracy?: number | null;
  billing_gps_captured_at?: string | null;
}

interface PaymentEntry {
  amount: number;
  method: 'cash' | 'check' | 'bank_transfer' | 'bill_to_bill';
  date: string;
  cheque_date?: string | null;
  reference?: string | null;
  bank_name?: string | null;
  target_invoice_id?: number | null;
  is_outstanding_settlement?: boolean;
}

interface DeliveryOrderRecord {
  id: number | string;
  source: 'outlet_pos' | 'distribution_do';
  sale_number: string;
  do_number?: string | null;
  load_id?: number | null;
  sale_date: string;
  customer_name?: string | null;
  total_amount: number;
  status?: string | null;
  outlet?: {
    name?: string;
    code?: string;
  } | null;
  /** Order this DO was created from (distribution DOs only). */
  order_id?: number | null;
  order_number?: string | null;
  order_invoice_number?: string | null;
  /** Invoice already created from this DO (via its order or directly). */
  invoice_number_for_do?: string | null;
}

interface InvoiceLine {
  line_id: string;
  inventory_item_id: number | null;
  item_code: string;
  item_name: string;
  unit: string;
  quantity: number;
  unit_price: number;
  base_unit_price?: number;
  item_discount?: number;
  free_quantity?: number;
  paid_quantity?: number;
  source_load_item_id?: number | null;
}

interface ReturnLine {
  inventory_item_id: number;
  item_code: string;
  item_name: string;
  unit: string;
  quantity: number;
  unit_price: number;
  amount: number;
  is_damaged: boolean;
}

interface PendingOfflineInvoice {
  id: string;
  createdAt: string;
  payload: {
    load_id: number | null;
    invoice_number: string;
    customer_id: number;
    invoice_date: string;
    due_date: string | null;
    discount: number;
    notes: string;
    ref_latitude?: number | null;
    ref_longitude?: number | null;
    ref_gps_accuracy?: number | null;
    ref_gps_captured_at?: string | null;
    billing_latitude?: number | null;
    billing_longitude?: number | null;
    billing_gps_accuracy?: number | null;
    billing_gps_captured_at?: string | null;
    mark_as_dispatch_order?: boolean;
    items: {
      inventory_item_id: number | null;
      item_code: string;
      item_name: string;
      unit: string | null;
      quantity: number;
      unit_price: number;
      discount?: number;
    }[];
    payment?: PaymentEntry | null;
    payments?: PaymentEntry[];
    returnPayload?: {
      return_number: string;
      customer_id: number;
      return_date: string;
      total_quantity: number;
      total_amount: number;
      settlement_type: 'bill_deduction' | 'cash_refund' | 'item_exchange';
      settlement_amount: number;
      exchange_inventory_item_id: number | null;
      exchange_quantity: number;
      return_lines?: Array<{
        inventory_item_id: number | null;
        item_code: string;
        item_name: string;
        quantity: number;
        unit_price: number;
        amount: number;
        is_damaged: boolean;
      }>;
      reason?: string | null;
      status: string;
      notes?: string | null;
    } | null;
  };
}

interface LoadOption {
  id: number;
  load_number?: string;
  load_date?: string;
  status?: string;
}

interface LoadRouteEntry {
  route_id?: number | string | null;
}

interface LoadApiRecord {
  id?: number | string | null;
  load_number?: string | null;
  load_date?: string | null;
  created_at?: string | null;
  status?: string | null;
  route_id?: number | string | null;
  sales_ref_id?: number | string | null;
  load_routes?: LoadRouteEntry[] | null;
  loadRoutes?: LoadRouteEntry[] | null;
}

interface ApiErrorLike {
  code?: string;
  response?: {
    status?: number;
    data?: {
      message?: string;
    };
  };
}
type SuperAdminModalMode = 'apply' | 'restore' | 'unlock';
type WidgetVisibilityChange = { widget_key: string; is_visible: boolean };

const OFFLINE_INVOICE_STORAGE_KEY = 'distribution_offline_invoices';
const INVOICES_PAGE_CACHE_TTL_MS = 5 * 60 * 1000;
const DEFAULT_API_TIMEOUT_MS = 30000;
const LONG_API_TIMEOUT_MS = 45000;
const INVOICES_CACHE_MAX_RECORDS = 120;
const INVOICES_CACHE_RETRY_STEPS = [120, 80, 50, 30, 15];

type InvoicesPageCache = {
  savedAt: number;
  items: Item[];
  invoices: InvoiceRecord[];
};

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  cash: 'Cash',
  check: 'Cheque',
  cheque: 'Cheque',
  bank_transfer: 'Bank Transfer',
  bill_to_bill: 'Bill To Bill',
  credit: 'Credit',
};

const PAYMENT_METHOD_BADGE_STYLES: Record<string, string> = {
  Cash: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  Cheque: 'border-violet-200 bg-violet-50 text-violet-700',
  'Bank Transfer': 'border-sky-200 bg-sky-50 text-sky-700',
  'Bill To Bill': 'border-indigo-200 bg-indigo-50 text-indigo-700',
  Credit: 'border-amber-200 bg-amber-50 text-amber-800',
};

/**
 * Payment method(s) chosen for an invoice. The "Payment mode:" line written into the notes at
 * creation is the source of truth (Bill To Bill is stored as a cash payment row, Credit has no
 * row at all); payment rows added later are appended, e.g. "Credit" invoice later paid by cheque.
 */
const getInvoicePaymentMethods = (invoice: InvoiceRecord): string[] => {
  const methods: string[] = [];
  const add = (key: string) => {
    const label = PAYMENT_METHOD_LABELS[key] || key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    if (label && !methods.includes(label)) methods.push(label);
  };

  const modeMatch = String(invoice.notes || '').match(/Payment mode:\s*([A-Z_ ]+)/i);
  const noteMode = modeMatch ? modeMatch[1].trim().toLowerCase().replace(/\s+/g, '_') : '';
  if (noteMode) add(noteMode);

  for (const payment of invoice.payments || []) {
    const status = String(payment.status || '').toLowerCase();
    if (status === 'returned' || status === 'rejected' || status === 'bounced') continue;
    const method = String(payment.payment_method || '').toLowerCase();
    // Bill-to-bill settlements are saved as cash rows; don't show them as a separate "Cash".
    if (!method || (noteMode === 'bill_to_bill' && method === 'cash')) continue;
    add(method);
  }

  // A paid-later invoice is no longer purely credit.
  if (methods.length > 1 && methods.includes('Credit')) {
    methods.splice(methods.indexOf('Credit'), 1);
  }

  return methods.length ? methods : ['Credit'];
};

const compactInvoiceForCache = (invoice: InvoiceRecord): InvoiceRecord => {
  const compactItems = Array.isArray(invoice.items)
    ? invoice.items.slice(0, 40).map((item) => ({
        id: Number(item.id) || 0,
        inventory_item_id: item.inventory_item_id ?? null,
        source_load_item_id: item.source_load_item_id ?? null,
        item_code: String(item.item_code || ''),
        item_name: String(item.item_name || ''),
        unit: item.unit ?? null,
        quantity: Number(item.quantity) || 0,
        unit_price: Number(item.unit_price) || 0,
        discount: Number(item.discount || 0),
      }))
    : [];

  const compactPayments = Array.isArray(invoice.payments)
    ? invoice.payments.slice(0, 20).map((payment) => ({
        id: Number(payment.id) || 0,
        created_at: payment.created_at,
        payment_date: payment.payment_date,
        cheque_date: payment.cheque_date ?? null,
        amount: Number(payment.amount || 0),
        payment_method: payment.payment_method,
        reference_no: payment.reference_no ?? null,
        bank_name: payment.bank_name ?? null,
        status: payment.status,
      }))
    : undefined;

  return {
    ...invoice,
    items: compactItems,
    payments: compactPayments,
    notes: invoice.notes ? String(invoice.notes).slice(0, 500) : invoice.notes,
  };
};

export default function DistributionInvoicesPage() {
  const [token, setToken] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);
  const [isSalesRefUser, setIsSalesRefUser] = useState(false);
  const [assignedRouteId, setAssignedRouteId] = useState('');
  const [assignedRouteIds, setAssignedRouteIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [createDocumentMode, setCreateDocumentMode] = useState<'invoice' | 'dispatch_order'>('invoice');
  const [customers, setCustomers] = useState<Customer[]>([]);
  // The customer actually chosen on the form. Search results are replaced on every keystroke or refresh,
  // so the selection is kept here to stop it dropping out of the route check.
  const [pickedCustomer, setPickedCustomer] = useState<Customer | null>(null);
  const [serverAllocatedRouteIds, setServerAllocatedRouteIds] = useState<string[] | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [deliveryOrders, setDeliveryOrders] = useState<DeliveryOrderRecord[]>([]);
  // Set while the Create Invoice modal is invoicing an existing DO (stock already issued by the DO).
  const [invoiceSourceDo, setInvoiceSourceDo] = useState<{ doId: number; doNumber: string; loadId: number | null } | null>(null);
  const [openingDoInvoiceId, setOpeningDoInvoiceId] = useState<number | null>(null);

  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(new Date().toISOString().split('T')[0]);
  const [dueDate, setDueDate] = useState('');
  const [discountType, setDiscountType] = useState<'amount' | 'percentage'>('amount');
  const [discountValue, setDiscountValue] = useState('0');
  const [notes, setNotes] = useState('');

  const [selectedItemId, setSelectedItemId] = useState('');
  const [selectedLoadItemId, setSelectedLoadItemId] = useState('');
  const [itemSearch, setItemSearch] = useState('');
  const [showItemDropdown, setShowItemDropdown] = useState(false);
  const [highlightedItemIndex, setHighlightedItemIndex] = useState(-1);
  const [lineQty, setLineQty] = useState('');
  const [lines, setLines] = useState<InvoiceLine[]>([]);

  const [showReturnModal, setShowReturnModal] = useState(false);
  const [returnSaving, setReturnSaving] = useState(false);
  const [returnInvoice, setReturnInvoice] = useState<InvoiceRecord | null>(null);
  const [returnLineId, setReturnLineId] = useState('');
  const [returnQty, setReturnQty] = useState('');
  const [settlementType, setSettlementType] = useState<'bill_deduction' | 'cash_refund' | 'item_exchange'>('bill_deduction');
  const [settlementAmount, setSettlementAmount] = useState('');
  const [exchangeItemId, setExchangeItemId] = useState('');
  const [exchangeQty, setExchangeQty] = useState('');
  const [returnReason, setReturnReason] = useState('');
  const [returnNotes, setReturnNotes] = useState('');
  const [returnSearch, setReturnSearch] = useState('');
  const [showReturnSuggestions, setShowReturnSuggestions] = useState(false);
  const [returnSelectedItemId, setReturnSelectedItemId] = useState('');
  const [returnQtyInput, setReturnQtyInput] = useState('');
  const [returnAmountInput, setReturnAmountInput] = useState('');
  const [returnDamageInput, setReturnDamageInput] = useState(false);
  const [returnLines, setReturnLines] = useState<ReturnLine[]>([]);
  const customerLookupRequestRef = useRef(0);
  const deliveryOrderRequestRef = useRef(0);
  const customerSearchDebounceTimerRef = useRef<number | null>(null);

  const [lineFreeQty, setLineFreeQty] = useState('');
  const [lineItemDiscountType, setLineItemDiscountType] = useState<'percentage' | 'amount'>('percentage');
  const [lineItemDiscount, setLineItemDiscount] = useState('');

  const [addPayment, setAddPayment] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'check' | 'bank_transfer' | 'bill_to_bill'>('cash');
  const [paymentAmount, setPaymentAmount] = useState('');
  const [outstandingPaymentAmount, setOutstandingPaymentAmount] = useState('');
  const [billToBillPaidAmount, setBillToBillPaidAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().split('T')[0]);
  const [paymentChequeDate, setPaymentChequeDate] = useState(new Date().toISOString().split('T')[0]);
  const [paymentReference, setPaymentReference] = useState('');
  const [paymentBankName, setPaymentBankName] = useState('');
  const [paymentCompanyBankAccounts, setPaymentCompanyBankAccounts] = useState<CompanyBankAccount[]>([]);
  const [paymentCompanyBankAccountId, setPaymentCompanyBankAccountId] = useState('');
  const [paymentCheques, setPaymentCheques] = useState<Array<{ amount: string; chequeDate: string; reference: string; bankName: string }>>([]);
  const [refGpsSnapshot, setRefGpsSnapshot] = useState<GpsSnapshot | null>(null);
  const [billingGpsSnapshot, setBillingGpsSnapshot] = useState<GpsSnapshot | null>(null);
  const [capturingGpsTarget, setCapturingGpsTarget] = useState<'ref' | 'billing' | null>(null);

  const [activeLoadId, setActiveLoadId] = useState('');
  const [availableLoads, setAvailableLoads] = useState<LoadOption[]>([]);
  const [selectedLoadFilter, setSelectedLoadFilter] = useState('');
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [invoiceDateFilter, setInvoiceDateFilter] = useState('');
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerPickerSearch, setCustomerPickerSearch] = useState('');
  const [showCustomerPicker, setShowCustomerPicker] = useState(false);
  const [highlightedCustomerIndex, setHighlightedCustomerIndex] = useState(-1);
  const [loadItems, setLoadItems] = useState<LoadItemInfo[]>([]);
  const [inlineReturnMode, setInlineReturnMode] = useState<'deduct' | 'exchange'>('deduct');

  const [qtyWarningOpen, setQtyWarningOpen] = useState(false);
  const [qtyWarningMessage, setQtyWarningMessage] = useState('');
  const [bypassRefGpsCheckOnce, setBypassRefGpsCheckOnce] = useState(false);
  const [deleteConfirmInvoice, setDeleteConfirmInvoice] = useState<InvoiceRecord | null>(null);

  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [editingReturnId, setEditingReturnId] = useState<number | null>(null);

  const customerPickerRef = useRef<HTMLDivElement | null>(null);

  const [pendingOfflineInvoices, setPendingOfflineInvoices] = useState<PendingOfflineInvoice[]>([]);
  const [syncingOfflineInvoices, setSyncingOfflineInvoices] = useState(false);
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

  const [viewInvoice, setViewInvoice] = useState<InvoiceRecord | null>(null);
  const [receiptPreviewInvoice, setReceiptPreviewInvoice] = useState<InvoiceRecord | null>(null);
  const [receiptPaperWidth, setReceiptPaperWidth] = useState<'54mm' | '80mm'>('80mm');
  const [receiptCompany, setReceiptCompany] = useState<CompanyProfile>({});
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 10;

  const [editingInvoiceId, setEditingInvoiceId] = useState<number | null>(null);
  const [creditConfirmOpen, setCreditConfirmOpen] = useState(false);
  const [originalLoadReservedByLoadItemId, setOriginalLoadReservedByLoadItemId] = useState<Record<number, number>>({});

  const router = useRouter();
  const selectedPaymentCompanyBankAccount = useMemo(
    () => paymentCompanyBankAccounts.find((account) => String(account.id) === paymentCompanyBankAccountId) || null,
    [paymentCompanyBankAccounts, paymentCompanyBankAccountId]
  );
  const selectedPaymentCompanyBankAccountLabel = useMemo(() => {
    if (!selectedPaymentCompanyBankAccount) return '';
    const name = String(selectedPaymentCompanyBankAccount.bank_name || 'Bank Account').trim();
    const branch = String(selectedPaymentCompanyBankAccount.branch || '').trim();
    const accountNo = String(selectedPaymentCompanyBankAccount.account_no || '').trim();
    const branchPart = branch ? ` - ${branch}` : '';
    const accountPart = accountNo ? ` (A/C: ${accountNo})` : '';
    return `${name}${branchPart}${accountPart}`.trim();
  }, [selectedPaymentCompanyBankAccount]);
  const createLineId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  const getInvoicesPageCacheKey = (authToken: string) => `distribution_invoices_page_cache_${authToken.slice(-16)}`;

  const hydrateInvoicesPageFromCache = (authToken?: string): boolean => {
    if (typeof window === 'undefined') return false;
    const tokenToUse = authToken || token;
    if (!tokenToUse) return false;

    try {
      const raw = window.localStorage.getItem(getInvoicesPageCacheKey(tokenToUse));
      if (!raw) return false;

      const parsed = JSON.parse(raw) as InvoicesPageCache | null;
      if (!parsed || !Array.isArray(parsed.items) || !Array.isArray(parsed.invoices)) return false;

      const age = Date.now() - Number(parsed.savedAt || 0);
      if (age > INVOICES_PAGE_CACHE_TTL_MS) return false;

      setItems(parsed.items);
      setInvoices(parsed.invoices);
      setInvoiceNumber(generateInvoiceNumber());
      setLoading(false);
      return true;
    } catch {
      return false;
    }
  };

  const saveInvoicesPageToCache = (nextItems: Item[], nextInvoices: InvoiceRecord[]) => {
    if (typeof window === 'undefined' || !token) return;

    const maxRecords = Math.max(1, INVOICES_CACHE_MAX_RECORDS);
    const compactInvoices = nextInvoices
      .slice(0, maxRecords)
      .map((invoice) => compactInvoiceForCache(invoice));

    const recordSteps = Array.from(new Set(INVOICES_CACHE_RETRY_STEPS.filter((step) => step > 0))).sort((a, b) => b - a);

    try {
      const cacheKey = getInvoicesPageCacheKey(token);
      let saved = false;

      for (const step of recordSteps) {
        const payload: InvoicesPageCache = {
          savedAt: Date.now(),
          items: nextItems,
          invoices: compactInvoices.slice(0, step),
        };

        try {
          window.localStorage.setItem(cacheKey, JSON.stringify(payload));
          saved = true;
          break;
        } catch {
          // Retry with a smaller payload size.
        }
      }

      if (!saved) {
        window.localStorage.removeItem(cacheKey);
      }
    } catch (error) {
      console.error('Failed to persist invoices page cache:', error);
    }
  };
  const invoiceWidgetItems = [
    { id: 'distribution-invoices-nav-back-button', name: 'Invoices Back Button' },
    { id: 'distribution-invoices-hero-card', name: 'Invoices Hero Card' },
    { id: 'distribution-invoices-hero-action-buttons', name: 'Invoices Hero Action Buttons' },
    { id: 'distribution-invoices-filters-card', name: 'Invoices Filters Card' },
    { id: 'distribution-invoices-delivery-orders-card', name: 'Invoices Delivery Orders Card' },
    { id: 'distribution-invoices-records-card', name: 'Invoices Records Card' },
    { id: 'distribution-invoices-records-table-headings', name: 'Invoices Records Table Headings' },
    { id: 'distribution-invoices-row-action-buttons', name: 'Invoices Row Action Buttons' },
    { id: 'distribution-invoices-create-modal-pane', name: 'Invoices Create Modal Pane' },
    { id: 'distribution-invoices-create-modal-heading', name: 'Invoices Create Modal Heading' },
    { id: 'distribution-invoices-create-modal-action-buttons', name: 'Invoices Create Modal Action Buttons' },
    { id: 'distribution-invoices-delete-modal-pane', name: 'Invoices Delete Modal Pane' },
    { id: 'distribution-invoices-delete-modal-heading', name: 'Invoices Delete Modal Heading' },
    { id: 'distribution-invoices-delete-modal-action-buttons', name: 'Invoices Delete Modal Action Buttons' },
  ];
  const isWidgetVisible = (widgetKey: string) => widgetVisibility[widgetKey] !== false;
  const hiddenWidgetCount = invoiceWidgetItems.filter((item) => widgetVisibility[item.id] === false).length;

  const fetchWidgetVisibility = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;
    try {
      const response = await axios.get('/api/dashboard/widgets/me', {
        headers: { Authorization: `Bearer ${tokenToUse}`, Accept: 'application/json' },
        timeout: DEFAULT_API_TIMEOUT_MS,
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

  const restoreHiddenWidgetsAfterFix = () => {
    const hiddenKeys = invoiceWidgetItems.map((item) => item.id).filter((key) => widgetVisibility[key] === false);
    if (!hiddenKeys.length) return;
    openSuperAdminConfirmation(hiddenKeys.map((key) => ({ widget_key: key, is_visible: true })), 'restore');
  };

  const showRestoreWidgetList = () => {
    if (!superAdminEmail.trim() || !superAdminPassword) return;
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
        lock_widget_controls: true,
      }, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
      setWidgetVisibility((prev) => ({ ...prev, [widgetKey]: true }));
    } finally {
      setRestoreWidgetLoadingKey(null);
    }
  };

  const openUnlockWidgetsAfterFix = () => openSuperAdminConfirmation([], 'unlock');

  const toApiErrorLike = (error: unknown): ApiErrorLike => {
    if (typeof error === 'object' && error !== null) {
      return error as ApiErrorLike;
    }
    return {};
  };

  const getApiErrorMessage = (error: unknown): string | undefined => {
    const apiError = toApiErrorLike(error);
    return apiError.response?.data?.message;
  };

  const isTimeoutError = (error: unknown) => {
    const apiError = toApiErrorLike(error);
    const code = String(apiError.code || '');
    const message = error instanceof Error ? error.message.toLowerCase() : '';
    return code === 'ECONNABORTED' || message.includes('timeout');
  };

  const unlockWidgetControls = async () => {
    if (!token || !superAdminEmail.trim() || !superAdminPassword) return;
    const fallbackWidgetKey = invoiceWidgetItems[0]?.id || 'distribution-invoices-nav-back-button';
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

  const getRouteIdsFromLoad = (load: LoadApiRecord | null | undefined): string[] => {
    const ids: string[] = [];

    if (load?.route_id) {
      ids.push(String(load.route_id));
    }

    if (Array.isArray(load?.load_routes)) {
      load.load_routes.forEach((entry: LoadRouteEntry) => {
        const routeId = String(entry?.route_id || '').trim();
        if (routeId) {
          ids.push(routeId);
        }
      });
    }

    if (Array.isArray(load?.loadRoutes)) {
      load.loadRoutes.forEach((entry: LoadRouteEntry) => {
        const routeId = String(entry?.route_id || '').trim();
        if (routeId) {
          ids.push(routeId);
        }
      });
    }

    return Array.from(new Set(ids));
  };

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) router.push('/');
    else setToken(storedToken);
  }, [router]);

  const fetchCompanyBankAccounts = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;

    try {
      const response = await axios.get('/api/companies', {
        headers: { Authorization: `Bearer ${tokenToUse}` },
        params: { per_page: 50 },
        timeout: DEFAULT_API_TIMEOUT_MS,
      });
      const rows = Array.isArray(response.data) ? response.data : (response.data?.data || []);
      const firstCompany = Array.isArray(rows) && rows[0] ? rows[0] as CompanyProfile : null;
      const bankAccounts = Array.isArray(firstCompany?.bank_accounts) ? firstCompany.bank_accounts : [];
      setPaymentCompanyBankAccounts(bankAccounts);
      setPaymentCompanyBankAccountId((prev) => prev || (bankAccounts[0]?.id ? String(bankAccounts[0].id) : ''));
    } catch (error) {
      if (isTimeoutError(error)) {
        console.warn('Company bank accounts request timed out.');
      } else {
        console.error('Error loading company bank accounts:', error);
      }
      setPaymentCompanyBankAccounts([]);
      setPaymentCompanyBankAccountId('');
    }
  };

  useEffect(() => {
    if (token) {
      hydrateInvoicesPageFromCache(token);
      resolveAssignedRoute();
      fetchWidgetVisibility(token);
      fetchCompanyBankAccounts(token);
    }
  }, [token]);

  useEffect(() => {
    if (!addPayment || paymentMethod !== 'bank_transfer') return;
    if (paymentCompanyBankAccountId) return;
    if (!paymentCompanyBankAccounts.length) return;
    setPaymentCompanyBankAccountId(String(paymentCompanyBankAccounts[0].id));
  }, [addPayment, paymentMethod, paymentCompanyBankAccountId, paymentCompanyBankAccounts]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const stored = window.localStorage.getItem(OFFLINE_INVOICE_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored) as PendingOfflineInvoice[];
        if (Array.isArray(parsed)) {
          setPendingOfflineInvoices(parsed);
        }
      }
    } catch (error) {
      console.error('Failed to load offline invoices from storage:', error);
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(
        OFFLINE_INVOICE_STORAGE_KEY,
        JSON.stringify(pendingOfflineInvoices)
      );
    } catch (error) {
      console.error('Failed to persist offline invoices to storage:', error);
    }
  }, [pendingOfflineInvoices]);

  const resolveAssignedRoute = async () => {
    const searchParams = typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search)
      : null;

    const routeFromQuery = searchParams?.get('route_id');
    const loadFromQuery = searchParams?.get('load_id');

    if (routeFromQuery) {
      setAssignedRouteId(routeFromQuery);
      localStorage.setItem('distribution_assigned_route_id', routeFromQuery);
    }

    if (loadFromQuery) {
      setActiveLoadId(loadFromQuery);
      localStorage.setItem('distribution_active_load_id', loadFromQuery);
    }

    const cachedRouteId = localStorage.getItem('distribution_assigned_route_id');
    const cachedRouteIdsRaw = localStorage.getItem('distribution_assigned_route_ids');
    const cachedLoadId = localStorage.getItem('distribution_active_load_id');
    if (cachedRouteIdsRaw) {
      try {
        const parsed = JSON.parse(cachedRouteIdsRaw) as string[];
        if (Array.isArray(parsed)) {
          const normalized = parsed.map((value) => String(value || '').trim()).filter(Boolean);
          if (normalized.length > 0) {
            setAssignedRouteIds(Array.from(new Set(normalized)));
          }
        }
      } catch {
        // Ignore malformed cached route list.
      }
    }
    if (cachedRouteId) {
      setAssignedRouteId(cachedRouteId);
    }
    if (cachedLoadId) {
      setActiveLoadId(cachedLoadId);
    }

    try {
      const userRes = await axios.get('/api/user', {
        headers: { Authorization: `Bearer ${token}` },
        timeout: DEFAULT_API_TIMEOUT_MS,
      });

      const employeeId = Number(userRes.data?.employee_id || userRes.data?.employee?.id || 0);
      const userData = userRes.data || {};
      const roleNames = [
        String(userData?.role || ''),
        ...(Array.isArray(userData?.roles) ? userData.roles.map((r: unknown) => {
          if (typeof r === 'object' && r !== null && 'name' in r) {
            return String((r as { name?: unknown }).name || '');
          }
          return String(r || '');
        }) : []),
      ].join(' ').toLowerCase();
      const adminUser = !employeeId || roleNames.includes('super admin') || roleNames.includes('admin');
      const salesRefUser =
        !adminUser &&
        employeeId > 0 &&
        (roleNames.includes('sales ref') || roleNames.includes('sales representative') || roleNames.includes('sales_ref'));
      setIsAdmin(adminUser);
      setIsSalesRefUser(salesRefUser);

      const loadsRes = await axios.get('/api/vehicle-loading/loads', {
        headers: { Authorization: `Bearer ${token}` },
        timeout: LONG_API_TIMEOUT_MS,
      });

      const loads: LoadApiRecord[] = Array.isArray(loadsRes.data)
        ? (loadsRes.data as LoadApiRecord[])
        : (Array.isArray(loadsRes.data?.data) ? (loadsRes.data.data as LoadApiRecord[]) : []);
      const mappedLoads: LoadOption[] = loads.map((load) => ({
        id: Number(load.id),
        load_number: String(load.load_number || ''),
        load_date: String(load.load_date || ''),
        status: String(load.status || ''),
      }));
      setAvailableLoads(mappedLoads);

      if (adminUser) {
        const cachedAdminLoadFilter = localStorage.getItem('distribution_admin_invoice_load_filter') || '';
        const adminLoad = loadFromQuery || cachedAdminLoadFilter;
        setAssignedRouteId('');
        setAssignedRouteIds([]);
        setActiveLoadId('');
        if (adminLoad) {
          setSelectedLoadFilter(adminLoad);
        }
        return;
      }

      if (loadFromQuery) {
        const matchedLoad = loads.find((load) => String(load?.id || '') === String(loadFromQuery));
        const routeIds = matchedLoad ? getRouteIdsFromLoad(matchedLoad) : [];

        setActiveLoadId(String(loadFromQuery));
        localStorage.setItem('distribution_active_load_id', String(loadFromQuery));

        if (routeIds.length > 0) {
          setAssignedRouteId(routeIds[0]);
          setAssignedRouteIds(routeIds);
          localStorage.setItem('distribution_assigned_route_id', routeIds[0]);
        } else if (routeFromQuery) {
          setAssignedRouteId(routeFromQuery);
          setAssignedRouteIds([routeFromQuery]);
          localStorage.setItem('distribution_assigned_route_id', routeFromQuery);
        } else {
          setAssignedRouteId('');
          setAssignedRouteIds([]);
          localStorage.removeItem('distribution_assigned_route_id');
        }
        return;
      }

      if (!employeeId) return;

      const activeAssignedLoads = loads
        .filter((load) => Number(load.sales_ref_id) === employeeId && ['pending', 'in_transit', 'delivered'].includes(String(load.status || '')))
        .sort((a, b) => new Date(b.load_date || b.created_at || 0).getTime() - new Date(a.load_date || a.created_at || 0).getTime());

      const assignedLoad = activeAssignedLoads[0];

      if (assignedLoad?.id) {
        const loadId = String(assignedLoad.id);
        setActiveLoadId(loadId);
        localStorage.setItem('distribution_active_load_id', loadId);
      } else if (!loadFromQuery) {
        setActiveLoadId('');
        localStorage.removeItem('distribution_active_load_id');
      }

      const assignedRouteIdsFromLoad: string[] = assignedLoad
        ? getRouteIdsFromLoad(assignedLoad)
        : [];

      const firstAssignedRouteId = assignedRouteIdsFromLoad[0];
      if (firstAssignedRouteId) {
        setAssignedRouteId(firstAssignedRouteId);
        setAssignedRouteIds(assignedRouteIdsFromLoad);
        localStorage.setItem('distribution_assigned_route_id', firstAssignedRouteId);
        localStorage.setItem('distribution_assigned_route_ids', JSON.stringify(assignedRouteIdsFromLoad));
      } else if (!routeFromQuery) {
        setAssignedRouteId('');
        setAssignedRouteIds([]);
        if (salesRefUser) {
          setActiveLoadId('');
          localStorage.removeItem('distribution_active_load_id');
        }
        localStorage.removeItem('distribution_assigned_route_id');
        localStorage.removeItem('distribution_assigned_route_ids');
      } else {
        setAssignedRouteIds([routeFromQuery]);
        localStorage.setItem('distribution_assigned_route_ids', JSON.stringify([routeFromQuery]));
      }
    } catch (error) {
      if (isTimeoutError(error)) {
        console.warn('Resolve assigned route request timed out; using cached/default route state.');
      } else {
        console.error('Error resolving assigned route on invoices page:', error);
      }
    }
  };

  useEffect(() => {
    if (!isAdmin) return;
    localStorage.setItem('distribution_admin_invoice_load_filter', selectedLoadFilter || '');
  }, [isAdmin, selectedLoadFilter]);

  const formatLoadDate = (value?: string) => {
    if (!value) return '';
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return value;
    return parsed.toLocaleDateString();
  };

  const formatDateTimeDisplay = (value?: string | null) => {
    if (!value) return '-';
    const raw = String(value).trim();
    if (!raw) return '-';

    // Date-only values should remain date-only without timezone-shifted times.
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      const [year, month, day] = raw.split('-').map(Number);
      const localDate = new Date(year, (month || 1) - 1, day || 1);
      return localDate.toLocaleDateString();
    }

    // Midnight UTC timestamps are commonly stored for date-only fields.
    if (/^\d{4}-\d{2}-\d{2}T00:00:00(?:\.\d+)?Z$/i.test(raw)) {
      const datePart = raw.slice(0, 10);
      const [year, month, day] = datePart.split('-').map(Number);
      const localDate = new Date(year, (month || 1) - 1, day || 1);
      return localDate.toLocaleDateString();
    }

    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) return raw;
    return parsed.toLocaleString();
  };

  const generateInvoiceNumber = () => `INV-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(Math.random() * 900 + 100)}`;
  const generatePaymentNumber = () => `PAY-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(Math.random() * 900 + 100)}`;
  const generateReturnNumber = () => `RET-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(Math.random() * 900 + 100)}`;

  const formatGpsSnapshot = (snapshot: GpsSnapshot | null) => {
    if (!snapshot) return 'Not captured';
    const accuracy = snapshot.accuracy === null ? 'n/a' : `${snapshot.accuracy.toFixed(1)}m`;
    const capturedAt = new Date(snapshot.captured_at).toLocaleString();
    return `${snapshot.latitude.toFixed(6)}, ${snapshot.longitude.toFixed(6)} (Acc: ${accuracy}) • ${capturedAt}`;
  };

  const captureGpsSnapshot = (target: 'ref' | 'billing') => {
    if (typeof window === 'undefined' || !('geolocation' in navigator)) {
      setQtyWarningMessage('GPS is not available on this device/browser.');
      setQtyWarningOpen(true);
      return;
    }

    setCapturingGpsTarget(target);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const snapshot: GpsSnapshot = {
          latitude: Number(position.coords.latitude),
          longitude: Number(position.coords.longitude),
          accuracy: Number.isFinite(position.coords.accuracy) ? Number(position.coords.accuracy) : null,
          captured_at: new Date().toISOString(),
        };

        if (target === 'ref') {
          setRefGpsSnapshot(snapshot);
        } else {
          setBillingGpsSnapshot(snapshot);
        }

        setCapturingGpsTarget(null);
      },
      (error) => {
        const errorMessage =
          error.code === 1
            ? 'GPS permission denied. Please allow location access.'
            : error.code === 2
              ? 'Unable to detect GPS position. Move to an open area and try again.'
              : 'GPS request timed out. Please try again.';
        setCapturingGpsTarget(null);
        setQtyWarningMessage(errorMessage);
        setQtyWarningOpen(true);
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0,
      }
    );
  };

  const getInvoiceDueBalance = (invoice: InvoiceRecord): number => {
    const explicitDue = Number(invoice?.due_amount ?? invoice?.balance_amount ?? 0);
    if (explicitDue > 0) return explicitDue;

    const total = Number(invoice?.total ?? 0);
    const paid = Number(invoice?.paid_amount ?? 0);
    const derived = total - paid;
    return derived > 0 ? derived : 0;
  };

  const getLastUnpaidInvoiceForCustomer = (targetCustomerId: number, excludeInvoiceId?: number | null) => {
    const candidates = invoices
      .filter((inv) => Number(inv.customer_id) === targetCustomerId)
      .filter((inv) => !excludeInvoiceId || Number(inv.id) !== Number(excludeInvoiceId))
      .filter((inv) => !['cancelled', 'paid'].includes(String(inv.status || '').toLowerCase()))
      .filter((inv) => getInvoiceDueBalance(inv) > 0)
      .sort((a, b) => {
        const aTime = new Date(a.invoice_date || 0).getTime();
        const bTime = new Date(b.invoice_date || 0).getTime();
        return bTime - aTime;
      });

    return candidates[0] || null;
  };

  const syncOfflineInvoices = async () => {
    if (!token || syncingOfflineInvoices || pendingOfflineInvoices.length === 0) return;
    setSyncingOfflineInvoices(true);
    try {
      const stillPending: PendingOfflineInvoice[] = [];
      let anySynced = false;

      for (const entry of pendingOfflineInvoices) {
        const inv = entry.payload;
        try {
          const createEndpoint = inv.mark_as_dispatch_order
            ? '/api/distribution/dos'
            : '/api/distribution/invoices';

          const invoiceRes = await axios.post(createEndpoint, {
            load_id: inv.load_id ?? (activeLoadId ? Number(activeLoadId) : (isAdmin && selectedLoadFilter ? Number(selectedLoadFilter) : null)),
            invoice_number: inv.invoice_number,
            customer_id: inv.customer_id,
            invoice_date: inv.invoice_date,
            due_date: inv.due_date,
            discount: inv.discount,
            notes: inv.notes,
            ref_latitude: inv.ref_latitude ?? null,
            ref_longitude: inv.ref_longitude ?? null,
            ref_gps_accuracy: inv.ref_gps_accuracy ?? null,
            ref_gps_captured_at: inv.ref_gps_captured_at ?? null,
            billing_latitude: inv.billing_latitude ?? null,
            billing_longitude: inv.billing_longitude ?? null,
            billing_gps_accuracy: inv.billing_gps_accuracy ?? null,
            billing_gps_captured_at: inv.billing_gps_captured_at ?? null,
            items: inv.items,
          }, { headers: { Authorization: `Bearer ${token}` } });

          const createdInvoice: InvoiceRecord | undefined = invoiceRes.data?.data as InvoiceRecord | undefined;

          const offlinePayments = inv.payments || (inv.payment ? [inv.payment] : []);
          if (offlinePayments.length > 0 && createdInvoice?.id) {
            try {
              const paymentRows = offlinePayments.map((payment) => ({
                payment_number: generatePaymentNumber(),
                distribution_invoice_id: Number(payment.target_invoice_id || createdInvoice.id || 0),
                load_id: createdInvoice.load_id ?? inv.load_id ?? (activeLoadId ? Number(activeLoadId) : (isAdmin && selectedLoadFilter ? Number(selectedLoadFilter) : null)),
                customer_id: createdInvoice.customer_id ?? inv.customer_id,
                payment_date: payment.date,
                cheque_date: payment.method === 'check' ? (payment.cheque_date || null) : null,
                amount: payment.amount,
                payment_method: payment.method === 'bill_to_bill' ? 'cash' : payment.method,
                reference_no: payment.reference || null,
                bank_name: payment.bank_name || null,
                status: payment.method === 'bank_transfer' ? 'pending' : 'received',
                notes: payment.is_outstanding_settlement
                  ? `Outstanding settlement from invoice ${createdInvoice.invoice_number} (offline sync)`
                  : `Auto payment from invoice ${createdInvoice.invoice_number} (offline sync)`,
              }));
              if (paymentRows.some((payment) => !payment.distribution_invoice_id)) throw new Error('Missing target invoice for offline payment sync.');
              await axios.post('/api/distribution/payments/bulk', { payments: paymentRows }, { headers: { Authorization: `Bearer ${token}` } });
            } catch (paymentError) {
              console.error('Failed to sync offline payment for invoice:', paymentError);
            }
          }

          if (entry.payload.returnPayload && createdInvoice?.id) {
            try {
              const rp = entry.payload.returnPayload;
              await axios.post('/api/distribution/returns', {
                return_number: rp.return_number,
                distribution_invoice_id: createdInvoice.id,
                customer_id: createdInvoice.customer_id ?? inv.customer_id,
                returned_inventory_item_id: null,
                return_date: rp.return_date,
                total_quantity: rp.total_quantity,
                total_amount: rp.total_amount,
                settlement_type: rp.settlement_type,
                settlement_amount: rp.settlement_amount,
                exchange_inventory_item_id: rp.exchange_inventory_item_id,
                exchange_quantity: rp.exchange_quantity,
                return_lines: rp.return_lines || [],
                reason: rp.reason,
                status: rp.status,
                notes: rp.notes,
              }, { headers: { Authorization: `Bearer ${token}` } });
            } catch (returnError) {
              console.error('Failed to sync offline return for invoice:', returnError);
            }
          }

          anySynced = true;
        } catch (error: unknown) {
          console.error('Failed to sync offline invoice entry, keeping in queue:', error);
          stillPending.push(entry);
        }
      }

      if (anySynced) {
        setPendingOfflineInvoices(stillPending);
        fetchData();
      }
    } finally {
      setSyncingOfflineInvoices(false);
    }
  };

  const fetchLoadItems = async (loadId: string) => {
    if (!loadId) return;
    try {
      const response = await axios.get('/api/vehicle-loading/load-items', {
        headers: { Authorization: `Bearer ${token}` },
        params: { load_id: loadId },
        timeout: DEFAULT_API_TIMEOUT_MS,
      });
      const raw = Array.isArray(response.data) ? response.data : (response.data?.data || []);
      const mapped: LoadItemInfo[] = raw.map((li: { id?: unknown; load_id?: unknown; product_code?: unknown; name?: unknown; loaded_qty?: unknown; qty?: unknown; sell_price?: unknown }) => ({
        id: Number(li.id),
        load_id: Number(li.load_id),
        product_code: String(li.product_code),
        name: String(li.name ?? ''),
        loaded_qty: Number(li.loaded_qty ?? li.qty) || 0,
        qty: Number(li.qty) || 0,
        sell_price: Number(li.sell_price) || 0,
      }));
      setLoadItems(mapped);
    } catch (error) {
      if (isTimeoutError(error)) {
        console.warn('Load items request timed out; showing empty load item suggestions.');
      } else {
        console.error('Error fetching active load items for invoices:', error);
      }
      setLoadItems([]);
    }
  };

  const fetchCustomerSuggestions = async (searchTerm: string) => {
    const term = searchTerm.trim();
    const requestId = customerLookupRequestRef.current + 1;
    customerLookupRequestRef.current = requestId;

    if (!term) {
      setCustomers([]);
      return;
    }

    if (!isAdmin && !activeLoadId) {
      setCustomers([]);
      setServerAllocatedRouteIds([]);
      return;
    }

    try {
      const response = await axios.get('/api/distribution/customers', {
        headers: { Authorization: `Bearer ${token}` },
        params: {
          search: term,
          per_page: 50,
          ...(activeLoadId ? { load_id: Number(activeLoadId) } : {}),
        },
        timeout: DEFAULT_API_TIMEOUT_MS,
      });

      if (requestId !== customerLookupRequestRef.current) return;

      const root = response.data;
      const payload = root?.data;
      const rows = Array.isArray(payload?.data)
        ? payload.data
        : Array.isArray(payload)
          ? payload
          : [];

      const allocatedRouteIds = Array.isArray(root?.allocated_route_ids)
        ? root.allocated_route_ids.map((routeId: unknown) => String(routeId)).filter(Boolean)
        : null;

      setServerAllocatedRouteIds(allocatedRouteIds);
      setCustomers(rows as Customer[]);
    } catch (error) {
      if (requestId !== customerLookupRequestRef.current) return;
      if (isTimeoutError(error)) {
        console.warn('Customer search request timed out; try a shorter search term.');
      } else {
        console.error('Error searching distribution customers:', error);
      }
      setCustomers([]);
      setServerAllocatedRouteIds(null);
    }
  };

  const fetchData = async () => {
    if (!token) return;

    const cacheHydrated = hydrateInvoicesPageFromCache(token);

    try {
      if (!cacheHydrated) {
        setLoading(true);
      }
      const [inventoryRes, invoicesRes] = await Promise.all([
        axios.get('/api/stock/inventory', {
          headers: { Authorization: `Bearer ${token}` },
          params: { per_page: 200 },
          timeout: 30000,
        }),
        axios.get('/api/distribution/invoices', {
          headers: { Authorization: `Bearer ${token}` },
          params: { per_page: 200, ...(activeLoadId ? { load_id: Number(activeLoadId) } : {}) },
          timeout: 30000,
        }),
      ]);

      setCustomers([]);

      const inventoryPayload = inventoryRes.data?.data;
      const inventoryRows = Array.isArray(inventoryPayload?.data)
        ? inventoryPayload.data
        : Array.isArray(inventoryPayload)
          ? inventoryPayload
          : [];

      const mappedItems: Item[] = inventoryRows
        .filter((item: { status?: unknown }) => item.status === 'active')
        .map((item: { id?: unknown; name?: unknown; code?: unknown; unit?: unknown; sell_price?: unknown; current_stock?: unknown }) => ({
          id: Number(item.id) || 0,
          name: String(item.name || ''),
          code: String(item.code || ''),
          unit: String(item.unit || ''),
          sell_price: Number(item.sell_price) || 0,
          current_stock: Number(item.current_stock) || 0,
        }));

      setItems(mappedItems);

      const invoicePayload = invoicesRes.data?.data;
      const invoiceRows = Array.isArray(invoicePayload?.data)
        ? invoicePayload.data
        : Array.isArray(invoicePayload)
          ? invoicePayload
          : [];
      const mappedInvoices = invoiceRows as InvoiceRecord[];
      setInvoices(mappedInvoices);
      setInvoiceNumber(generateInvoiceNumber());
      saveInvoicesPageToCache(mappedItems, mappedInvoices);
    } catch (error) {
      const errorCode = typeof error === 'object' && error !== null && 'code' in error
        ? String((error as Record<string, unknown>).code || '')
        : '';
      const errorMessage = error instanceof Error ? error.message : String(error || '');
      if (errorCode === 'ECONNABORTED' || errorMessage.toLowerCase().includes('timeout')) {
        setQtyWarningMessage('Data loading timed out. Try Refresh, or narrow by load to reduce fetch size.');
        setQtyWarningOpen(true);
        return;
      }

      console.error('Error loading invoices page data:', error);
      setCustomers([]);
      setItems([]);
      setInvoices([]);
      setDeliveryOrders([]);
    } finally {
      setLoading(false);
    }
  };

  const fetchDeliveryOrders = async (loadId?: string) => {
    if (!token) return;

    const requestId = deliveryOrderRequestRef.current + 1;
    deliveryOrderRequestRef.current = requestId;

    try {
      const extractDoNumberFromNotes = (notes: unknown): string | null => {
        const raw = String(notes || '');
        if (!raw) return null;
        const match = raw.match(/DO\s*Number:\s*([A-Za-z0-9-]+)/i);
        return match?.[1] ? String(match[1]).toUpperCase() : null;
      };

      const [outletDoRes, distributionDoRes] = await Promise.all([
        axios.get('/api/outlet-pos/sales', {
          headers: { Authorization: `Bearer ${token}` },
          params: {
            per_page: 200,
            do_only: 1,
            ...(loadId ? { load_id: Number(loadId) } : {}),
          },
          timeout: LONG_API_TIMEOUT_MS,
        }),
        axios.get('/api/distribution/dos', {
          headers: { Authorization: `Bearer ${token}` },
          params: {
            per_page: 200,
            ...(loadId ? { load_id: Number(loadId) } : {}),
          },
          timeout: LONG_API_TIMEOUT_MS,
        }),
      ]);

      const outletPayload = outletDoRes.data?.data;
      const outletRows = Array.isArray(outletPayload?.data)
        ? outletPayload.data
        : Array.isArray(outletPayload)
          ? outletPayload
          : [];

      const distributionPayload = distributionDoRes.data?.data;
      const distributionRows = Array.isArray(distributionPayload?.data)
        ? distributionPayload.data
        : Array.isArray(distributionPayload)
          ? distributionPayload
          : [];

          if (requestId !== deliveryOrderRequestRef.current) return;

      const mappedOutlet: DeliveryOrderRecord[] = outletRows.map((row: {
        id?: unknown;
        sale_number?: unknown;
        do_number?: unknown;
        load_id?: unknown;
        assigned_load?: { id?: unknown } | null;
        assignedLoad?: { id?: unknown } | null;
        sale_date?: unknown;
        customer_name?: unknown;
        total_amount?: unknown;
        status?: unknown;
        outlet?: { name?: string; code?: string } | null;
      }) => ({
        id: Number(row.id),
        source: 'outlet_pos',
        sale_number: String(row.sale_number || ''),
        do_number: row.do_number || null,
        load_id: row.load_id
          ? Number(row.load_id)
          : Number(row.assigned_load?.id || row.assignedLoad?.id || 0) || null,
        sale_date: String(row.sale_date || ''),
        customer_name: row.customer_name || null,
        total_amount: Number(row.total_amount || 0),
        status: row.status || null,
        outlet: row.outlet || null,
      }));

      const mappedDistribution: DeliveryOrderRecord[] = distributionRows.map((row: {
        id?: unknown;
        do_number?: unknown;
        invoice_number?: unknown;
        dispatch_order_number?: unknown;
        notes?: unknown;
        load_id?: unknown;
        do_date?: unknown;
        invoice_date?: unknown;
        total?: unknown;
        status?: unknown;
        customer?: { shop_name?: unknown; customer_code?: unknown } | null;
        order_id?: unknown;
        order_number?: unknown;
        order_invoice_number?: unknown;
        invoice_number_for_do?: unknown;
      }) => ({
        id: Number(row.id),
        source: 'distribution_do',
        sale_number: String(row.invoice_number || row.do_number || ''),
        do_number: row.do_number
          ? String(row.do_number)
          : row.dispatch_order_number
            ? String(row.dispatch_order_number)
          : extractDoNumberFromNotes(row.notes),
        load_id: row.load_id ? Number(row.load_id) : null,
        sale_date: String(row.do_date || row.invoice_date || ''),
        customer_name: row.customer?.shop_name ? String(row.customer.shop_name) : null,
        total_amount: Number(row.total || 0),
        status: row.status ? String(row.status) : null,
        outlet: null,
        order_id: Number(row.order_id || 0) || null,
        order_number: row.order_number ? String(row.order_number) : null,
        order_invoice_number: row.order_invoice_number ? String(row.order_invoice_number) : null,
        invoice_number_for_do: row.invoice_number_for_do ? String(row.invoice_number_for_do) : null,
      }));

      const merged = [...mappedOutlet, ...mappedDistribution]
        .filter((row) => !!row.do_number)
        .sort((a, b) => {
          const aTime = new Date(String(a.sale_date || 0)).getTime();
          const bTime = new Date(String(b.sale_date || 0)).getTime();
          if (aTime !== bTime) return bTime - aTime;
          return Number(b.id || 0) - Number(a.id || 0);
        });

      setDeliveryOrders(merged);
    } catch (error: unknown) {
      if (requestId !== deliveryOrderRequestRef.current) return;
      const status = toApiErrorLike(error).response?.status;
      if (status !== 401 && status !== 403) {
        if (isTimeoutError(error)) {
          console.warn('Delivery orders request timed out; keeping existing delivery order list.');
        } else {
          console.error('Error loading delivery orders for invoices page:', error);
        }
      }
      setDeliveryOrders([]);
    }
  };

  useEffect(() => {
    if (token && activeLoadId) {
      fetchLoadItems(activeLoadId);
    } else {
      setLoadItems([]);
    }
  }, [token, activeLoadId]);

  useEffect(() => {
    if (!token) return;

    const handleOnline = () => {
      syncOfflineInvoices();
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleOnline);
    }

    // Try an initial sync when token becomes available
    syncOfflineInvoices();

    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleOnline);
      }
    };
  }, [token, pendingOfflineInvoices.length]);

  const addLine = () => {
    const selectedInventory = items.find((item) => item.id === Number(selectedItemId));
    const selectedLoadEntry = selectedLoadItemId
      ? loadItems.find((li) => String(li.id) === String(selectedLoadItemId))
      : null;
    const selectedCode = selectedLoadEntry?.product_code || selectedInventory?.code || '';
    const inventoryByCode = selectedCode
      ? items.find((item) => item.code === selectedCode) || null
      : null;
    const selected = selectedLoadEntry
      ? {
          id: inventoryByCode?.id || selectedInventory?.id || 0,
          name: selectedLoadEntry.name || inventoryByCode?.name || selectedCode,
          code: selectedCode,
          unit: inventoryByCode?.unit || 'qty',
          sell_price: selectedLoadEntry.sell_price > 0
            ? selectedLoadEntry.sell_price
            : (inventoryByCode?.sell_price || selectedInventory?.sell_price || 0),
          current_stock: Number(selectedLoadEntry.qty) || Number(inventoryByCode?.current_stock || 0),
        }
      : selectedInventory;
    const paidQty = Number(lineQty);
    const freeQty = Number(lineFreeQty) || 0;
    if (!selected) {
      setQtyWarningMessage('Please select an item from the list.');
      setQtyWarningOpen(true);
      return;
    }
    if (!paidQty || paidQty <= 0) {
      setQtyWarningMessage('Please enter a valid quantity.');
      setQtyWarningOpen(true);
      return;
    }

    const totalUnits = paidQty + freeQty;
    if (totalUnits <= 0) {
      setQtyWarningMessage('Total quantity must be greater than zero.');
      setQtyWarningOpen(true);
      return;
    }

    const activeLoadNumeric = Number(activeLoadId) || undefined;
    const matchingLoad = selectedLoadEntry || loadItems.find(
      (li) =>
        li.product_code === selected.code &&
        (!activeLoadNumeric || li.load_id === activeLoadNumeric)
    );

    if (matchingLoad) {
      const alreadyOnInvoice = lines
        .filter((line) => line.source_load_item_id === matchingLoad.id)
        .reduce((sum, line) => sum + line.quantity, 0);

      const originalReserved = Number(originalLoadReservedByLoadItemId[matchingLoad.id] || 0);
      const remainingFromLoad = Number(matchingLoad.qty) + originalReserved - alreadyOnInvoice;

      if (remainingFromLoad <= 0) {
        setQtyWarningMessage(
          `No remaining quantity for this item in the current load. Loaded: ${Number(matchingLoad.qty).toFixed(2)} ${selected.unit}.`
        );
        setQtyWarningOpen(true);
        return;
      }

      if (totalUnits > remainingFromLoad + 1e-9) {
        setQtyWarningMessage(
          `You can only add up to ${remainingFromLoad.toFixed(2)} ${selected.unit} from this load (loaded: ${Number(
            matchingLoad.qty
          ).toFixed(2)}).`
        );
        setQtyWarningOpen(true);
        return;
      }
    }
    const basePrice = matchingLoad && matchingLoad.sell_price > 0
      ? matchingLoad.sell_price
      : selected.sell_price;
    const rawDiscount = Math.max(0, Number(lineItemDiscount) || 0);
    const discountPerUnit = basePrice > 0
      ? lineItemDiscountType === 'percentage'
        ? Math.round(((Math.min(100, rawDiscount) * basePrice) / 100) * 100) / 100
        : Math.min(basePrice, rawDiscount)
      : 0;
    const effectivePaidUnitPrice = Math.max(0, basePrice - discountPerUnit);

    setLines((prev) => {
      const existingIndex = prev.findIndex(
        (line) =>
          line.inventory_item_id === selected.id &&
          (line.source_load_item_id || null) === (matchingLoad?.id || null) &&
          (line.item_discount || 0) === discountPerUnit &&
          (line.base_unit_price || line.unit_price) === basePrice
      );

      if (existingIndex >= 0) {
        const copy = [...prev];
        const existing = copy[existingIndex];
        const existingFree = existing.free_quantity || 0;
        const existingPaid =
          typeof existing.paid_quantity === 'number'
            ? existing.paid_quantity
            : existing.quantity - existingFree;
        copy[existingIndex] = {
          ...existing,
          quantity: existing.quantity + totalUnits,
          free_quantity: existingFree + freeQty,
          paid_quantity: existingPaid + paidQty,
        };
        return copy;
      }

      return [
        ...prev,
        {
          line_id: createLineId(),
          inventory_item_id: selected.id > 0 ? selected.id : null,
          item_code: selected.code,
          item_name: selected.name,
          unit: selected.unit,
          quantity: totalUnits,
          unit_price: effectivePaidUnitPrice,
          base_unit_price: basePrice,
          item_discount: discountPerUnit,
          free_quantity: freeQty,
          paid_quantity: paidQty,
          source_load_item_id: matchingLoad?.id || null,
        },
      ];
    });

    setSelectedItemId('');
    setSelectedLoadItemId('');
    setItemSearch('');
    setShowItemDropdown(false);
    setHighlightedItemIndex(-1);
    setLineQty('');
    setLineFreeQty('');
    setLineItemDiscount('');
  };

  const removeLine = (lineId: string) => setLines((prev) => prev.filter((line) => line.line_id !== lineId));

  const subtotal = useMemo(
    () =>
      lines.reduce((sum, line) => {
        const freeQty = line.free_quantity || 0;
        const paidQty =
          typeof line.paid_quantity === 'number'
            ? line.paid_quantity
            : line.quantity - freeQty;
        return sum + paidQty * line.unit_price;
      }, 0),
    [lines]
  );

  const totalLineItemDiscount = useMemo(
    () =>
      lines.reduce((sum, line) => {
        const freeQty = line.free_quantity || 0;
        const paidQty =
          typeof line.paid_quantity === 'number'
            ? line.paid_quantity
            : line.quantity - freeQty;
        return sum + paidQty * Number(line.item_discount || 0);
      }, 0),
    [lines]
  );

  const updateLineQuantities = (lineId: string, newPaid: number, newFree: number) => {
    setLines((prev) => {
      const line = prev.find((l) => l.line_id === lineId);
      if (!line) return prev;

      const paidQty = newPaid;
      const freeQty = newFree;
      const totalUnits = paidQty + freeQty;

      if (totalUnits <= 0) {
        setQtyWarningMessage('Total quantity must be greater than zero.');
        setQtyWarningOpen(true);
        return prev;
      }

      const activeLoadNumeric = Number(activeLoadId) || undefined;
      const matchingLoad = line.source_load_item_id
        ? loadItems.find((li) => li.id === line.source_load_item_id)
        : loadItems.find(
            (li) =>
              li.product_code === line.item_code &&
              (!activeLoadNumeric || li.load_id === activeLoadNumeric)
          );

      if (matchingLoad) {
        const otherLinesTotal = prev
          .filter((l) => l.source_load_item_id === matchingLoad.id && l.line_id !== line.line_id)
          .reduce((sum, l) => sum + l.quantity, 0);

        const originalReserved = Number(originalLoadReservedByLoadItemId[matchingLoad.id] || 0);
        const remainingFromLoad = Number(matchingLoad.qty) + originalReserved - otherLinesTotal;

        if (remainingFromLoad <= 0) {
          setQtyWarningMessage(
            `No remaining quantity for this item in the current load. Loaded: ${Number(
              matchingLoad.qty
            ).toFixed(2)} ${line.unit}.`
          );
          setQtyWarningOpen(true);
          return prev;
        }

        if (totalUnits > remainingFromLoad + 1e-9) {
          setQtyWarningMessage(
            `You can only set up to ${remainingFromLoad.toFixed(2)} ${line.unit} from this load (loaded: ${Number(
              matchingLoad.qty
            ).toFixed(2)}).`
          );
          setQtyWarningOpen(true);
          return prev;
        }
      }

      return prev.map((l) => {
        if (l.line_id !== lineId) return l;
        return {
          ...l,
          quantity: paidQty + freeQty,
          paid_quantity: paidQty,
          free_quantity: freeQty,
        };
      });
    });
  };

  const getLineBasePrice = (line: InvoiceLine) =>
    typeof line.base_unit_price === 'number'
      ? line.base_unit_price
      : line.unit_price + (line.item_discount || 0);

  const getLineDiscountPercent = (line: InvoiceLine) => {
    const base = getLineBasePrice(line);
    const disc = line.item_discount || 0;
    if (base <= 0) return 0;
    return Math.round((disc / base) * 10000) / 100;
  };

  const updateLineDiscountPercent = (lineId: string, percent: number) => {
    setLines((prev) =>
      prev.map((line) => {
        if (line.line_id !== lineId) return line;
        const base = getLineBasePrice(line);
        const clampedPercent = Math.min(100, Math.max(0, percent));
        const newDiscount =
          base > 0 ? Math.round(((base * clampedPercent) / 100) * 100) / 100 : 0;
        const effectivePaidUnitPrice = Math.max(0, base - newDiscount);
        return {
          ...line,
          base_unit_price: base,
          item_discount: newDiscount,
          unit_price: effectivePaidUnitPrice,
        };
      })
    );
  };

  const updateLineUnitPrice = (lineId: string, newPrice: number) => {
    setLines((prev) =>
      prev.map((line) => {
        if (line.line_id !== lineId) return line;
        const price = Math.max(0, newPrice);
        const base =
          typeof line.base_unit_price === 'number'
            ? line.base_unit_price
            : price + (line.item_discount || 0);
        const discount = Math.max(0, base - price);
        return {
          ...line,
          base_unit_price: base,
          unit_price: price,
          item_discount: discount,
        };
      })
    );
  };

  const updateReturnLine = (
    itemId: number,
    updates: Partial<Pick<ReturnLine, 'quantity' | 'unit_price' | 'amount' | 'is_damaged'>>
  ) => {
    setReturnLines((prev) =>
      prev.map((line) => {
        if (line.inventory_item_id !== itemId) return line;

        const qty = updates.quantity !== undefined ? Math.max(0, Number(updates.quantity) || 0) : line.quantity;
        const price = updates.unit_price !== undefined ? Math.max(0, Number(updates.unit_price) || 0) : line.unit_price;
        const amount = updates.amount !== undefined ? Math.max(0, Number(updates.amount) || 0) : line.amount;
        const isDamaged = updates.is_damaged !== undefined ? Boolean(updates.is_damaged) : line.is_damaged;

        if (inlineReturnMode === 'exchange') {
          const activeLoadNumeric = Number(activeLoadId) || undefined;
          const matchingLoad = loadItems.find(
            (li) =>
              li.product_code === line.item_code &&
              (!activeLoadNumeric || li.load_id === activeLoadNumeric)
          );

          if (!matchingLoad) {
            setQtyWarningMessage(
              `No load stock entry found for ${line.item_code}. Select a load with this item before using exchange.`
            );
            setQtyWarningOpen(true);
            return line;
          }

          const reservedByOtherExchangeLines = prev
            .filter((entry) => entry.inventory_item_id !== itemId && entry.item_code === line.item_code)
            .reduce((sum, entry) => sum + Number(entry.quantity || 0), 0);

          const remainingFromLoad = Number(matchingLoad.qty) - reservedByOtherExchangeLines;
          if (qty > remainingFromLoad + 1e-9) {
            setQtyWarningMessage(
              `Exchange stock not enough for ${line.item_code}. Available from load: ${remainingFromLoad.toFixed(2)} ${line.unit}.`
            );
            setQtyWarningOpen(true);
            return line;
          }
        }

        return {
          ...line,
          quantity: qty,
          unit_price: price,
          amount,
          is_damaged: isDamaged,
        };
      })
    );
  };
  const customerPool = useMemo(
    () => (pickedCustomer && !customers.some((c) => c.id === pickedCustomer.id) ? [...customers, pickedCustomer] : customers),
    [customers, pickedCustomer]
  );

  const scopedCustomers = useMemo(() => {
    if (isAdmin) return customerPool;
    const routeIds = serverAllocatedRouteIds ?? assignedRouteIds;
    if (routeIds.length === 0) return [];

    const routeIdSet = new Set(routeIds);
    return customerPool.filter((customer) => routeIdSet.has(String(customer.route_id || '')));
  }, [customerPool, assignedRouteIds, isAdmin, serverAllocatedRouteIds]);

  const isSalesRefWithoutAllocatedRoute = isSalesRefUser && assignedRouteIds.length === 0;

  const selectedCustomer = useMemo(
    () => scopedCustomers.find((customer) => customer.id === Number(customerId)) || null,
    [scopedCustomers, customerId]
  );

  const customerSuggestions = useMemo(() => {
    const term = customerPickerSearch.trim().toLowerCase();
    const source = scopedCustomers;

    const filtered = !term
      ? source
      : source.filter((customer) => {
          const shopName = String(customer.shop_name || '').toLowerCase();
          const code = String(customer.customer_code || '').toLowerCase();
          return shopName.includes(term) || code.includes(term);
        });

    return filtered.slice(0, 12);
  }, [scopedCustomers, customerPickerSearch]);

  const scopedCustomerIdSet = useMemo(() => new Set(scopedCustomers.map((customer) => customer.id)), [scopedCustomers]);
  const customerNameById = useMemo(() => {
    const map = new Map<number, string>();
    customers.forEach((customer) => {
      map.set(customer.id, String(customer.shop_name || ''));
    });
    return map;
  }, [customers]);

  const scopedInvoices = useMemo(() => {
    if (isAdmin) return invoices;
    if (assignedRouteIds.length === 0) return [];

    const routeIdSet = new Set(assignedRouteIds);
    return invoices.filter((invoice) => {
      const belongsToActiveLoad = activeLoadId && String(invoice.load_id || '') === String(activeLoadId);
      const belongsToAllocatedRoute = routeIdSet.has(String(invoice.customer?.route_id || ''));
      return Boolean(belongsToActiveLoad || belongsToAllocatedRoute);
    });
  }, [invoices, assignedRouteIds, isAdmin, activeLoadId]);

  const customerOutstandingPreview = useMemo(() => {
    const selectedCustomerId = Number(customerId || 0);
    if (!selectedCustomerId) {
      return null;
    }

    const customerInvoiceRows = scopedInvoices.filter(
      (invoice) => Number(invoice.customer_id || 0) === selectedCustomerId
    );

    const dueRows = customerInvoiceRows.filter((invoice) => {
      const status = String(invoice?.status || '').toLowerCase();
      return status !== 'paid' && status !== 'cancelled' && getInvoiceDueBalance(invoice) > 0;
    });

    const totalDue = dueRows.reduce((sum, invoice) => sum + getInvoiceDueBalance(invoice), 0);
    const lastDueInvoice = [...dueRows].sort((a, b) => {
      const aDate = new Date(String(a?.invoice_date || a?.due_date || 0)).getTime();
      const bDate = new Date(String(b?.invoice_date || b?.due_date || 0)).getTime();
      if (aDate !== bDate) return bDate - aDate;
      return Number(b?.id || 0) - Number(a?.id || 0);
    })[0] || null;

    return {
      dueInvoices: dueRows.length,
      totalDue,
      lastDueInvoiceNo: lastDueInvoice?.invoice_number || null,
    };
  }, [customerId, scopedInvoices]);

  const effectiveLoadFilter = useMemo(
    () => (isAdmin ? selectedLoadFilter : activeLoadId),
    [isAdmin, selectedLoadFilter, activeLoadId]
  );

  useEffect(() => {
    if (!token) return;
    if (!isAdmin && !activeLoadId) {
      setDeliveryOrders([]);
      return;
    }
    void fetchDeliveryOrders(effectiveLoadFilter || undefined);
  }, [token, effectiveLoadFilter, isAdmin, activeLoadId]);

  useEffect(() => {
    if (token && (isAdmin || activeLoadId)) {
      void fetchData();
      return;
    }
    if (token && !isAdmin && !activeLoadId) {
      setInvoices([]);
    }
  }, [token, activeLoadId, isAdmin]);

  useEffect(() => {
    if (!showModal || !showCustomerPicker) return;

    const term = customerPickerSearch.trim();
    if (!term) {
      setCustomers([]);
      return;
    }

    if (customerSearchDebounceTimerRef.current !== null) {
      window.clearTimeout(customerSearchDebounceTimerRef.current);
    }

    customerSearchDebounceTimerRef.current = window.setTimeout(() => {
      void fetchCustomerSuggestions(term);
    }, 220);

    return () => {
      if (customerSearchDebounceTimerRef.current !== null) {
        window.clearTimeout(customerSearchDebounceTimerRef.current);
        customerSearchDebounceTimerRef.current = null;
      }
    };
  }, [showModal, showCustomerPicker, customerPickerSearch, token, activeLoadId, isAdmin]);

  const filteredInvoices = useMemo(() => {
    const searchTerm = invoiceSearch.trim().toLowerCase();
    const customerTerm = customerSearch.trim().toLowerCase();

    return scopedInvoices.filter((invoice) => {
      if (isAdmin && selectedLoadFilter && String(invoice.load_id || '') !== selectedLoadFilter) {
        return false;
      }

      if (invoiceDateFilter) {
        const invoiceDateValue = String(invoice.invoice_date || '').slice(0, 10);
        if (invoiceDateValue !== invoiceDateFilter) return false;
      }

      if (searchTerm) {
        const invoiceNumber = String(invoice.invoice_number || '').toLowerCase();
        const invoiceIdText = String(invoice.id || '').toLowerCase();
        if (!invoiceNumber.includes(searchTerm) && !invoiceIdText.includes(searchTerm)) {
          return false;
        }
      }

      if (customerTerm) {
        const customerName = String(
          invoice.customer?.shop_name || customerNameById.get(invoice.customer_id) || ''
        ).toLowerCase();
        if (!customerName.includes(customerTerm)) {
          return false;
        }
      }

      return true;
    });
  }, [
    scopedInvoices,
    isAdmin,
    selectedLoadFilter,
    invoiceDateFilter,
    invoiceSearch,
    customerSearch,
    customerNameById,
  ]);

  const filteredDeliveryOrders = useMemo(() => {
    const searchTerm = invoiceSearch.trim().toLowerCase();
    const customerTerm = customerSearch.trim().toLowerCase();

    return deliveryOrders.filter((record) => {
      if (effectiveLoadFilter && String(record.load_id || '') !== effectiveLoadFilter) {
        return false;
      }

      if (invoiceDateFilter) {
        const saleDateValue = String(record.sale_date || '').slice(0, 10);
        if (saleDateValue !== invoiceDateFilter) return false;
      }

      if (searchTerm) {
        const doNumber = String(record.do_number || '').toLowerCase();
        const saleNumber = String(record.sale_number || '').toLowerCase();
        const saleIdText = String(record.id || '').toLowerCase();
        if (!doNumber.includes(searchTerm) && !saleNumber.includes(searchTerm) && !saleIdText.includes(searchTerm)) {
          return false;
        }
      }

      if (customerTerm) {
        const customerName = String(record.customer_name || '').toLowerCase();
        if (!customerName.includes(customerTerm)) {
          return false;
        }
      }

      return true;
    });
  }, [deliveryOrders, effectiveLoadFilter, invoiceDateFilter, invoiceSearch, customerSearch]);

  const totalPages = useMemo(
    () => Math.max(1, Math.ceil(filteredInvoices.length / pageSize)),
    [filteredInvoices.length, pageSize]
  );

  const pagedInvoices = useMemo(
    () => {
      const start = (currentPage - 1) * pageSize;
      return filteredInvoices.slice(start, start + pageSize);
    },
    [filteredInvoices, currentPage, pageSize]
  );

  useEffect(() => {
    setCurrentPage(1);
  }, [filteredInvoices.length]);

  const filteredItems = useMemo(() => {
    const search = itemSearch.trim().toLowerCase();
    if (!search) return [] as LoadItemSuggestion[];

    const inventoryByCode = new Map(items.map((item) => [item.code, item] as const));
    const damagedReturnQtyByCode = inlineReturnMode === 'deduct'
      ? returnLines.reduce((map, line) => {
          if (!line.is_damaged) return map;
          const code = String(line.item_code || '').trim();
          if (!code) return map;
          map.set(code, (map.get(code) || 0) + Number(line.quantity || 0));
          return map;
        }, new Map<string, number>())
      : new Map<string, number>();
    const lineQtyByLoadItemId = lines.reduce((map, line) => {
      if (!line.source_load_item_id) return map;
      const previous = map.get(line.source_load_item_id) || 0;
      map.set(line.source_load_item_id, previous + Number(line.quantity || 0));
      return map;
    }, new Map<number, number>());

    return loadItems
      .filter((loadItem) => !activeLoadId || String(loadItem.load_id) === String(activeLoadId))
      .map((loadItem) => {
        const matchedInventory = inventoryByCode.get(loadItem.product_code);
        const loadQty = Number(loadItem.loaded_qty) || Number(loadItem.qty) || 0;
        const currentAvailableFromServer = Number(loadItem.qty) || 0;
        const usedQty = lineQtyByLoadItemId.get(loadItem.id) || 0;
        const originalReserved = Number(originalLoadReservedByLoadItemId[loadItem.id] || 0);

        return {
          load_item_id: loadItem.id,
          inventory_item_id: matchedInventory?.id || null,
          item_code: loadItem.product_code,
          item_name: loadItem.name || matchedInventory?.name || loadItem.product_code,
          unit: matchedInventory?.unit || 'qty',
          load_qty: loadQty,
          load_available_qty: Math.max(0, currentAvailableFromServer + originalReserved - usedQty),
          return_damaged_qty: Number(damagedReturnQtyByCode.get(loadItem.product_code) || 0),
          sell_price: loadItem.sell_price > 0 ? loadItem.sell_price : Number(matchedInventory?.sell_price || 0),
          warehouse_stock: Number(matchedInventory?.current_stock || 0),
        } as LoadItemSuggestion;
      })
      .filter((item) =>
        item.item_code.toLowerCase().includes(search) || item.item_name.toLowerCase().includes(search)
      )
      .slice(0, 8);
  }, [itemSearch, loadItems, items, activeLoadId, lines, originalLoadReservedByLoadItemId, returnLines, inlineReturnMode]);
  const selectedItem = useMemo(() => {
    if (selectedLoadItemId) {
      const selectedLoadRow = loadItems.find((li) => String(li.id) === String(selectedLoadItemId));
      if (selectedLoadRow) {
        const matchedInventory = items.find((item) => item.code === selectedLoadRow.product_code);
        const warehouseStock = Number(matchedInventory?.current_stock || 0);
        return {
          id: matchedInventory?.id || 0,
          name: selectedLoadRow.name || matchedInventory?.name || selectedLoadRow.product_code,
          code: selectedLoadRow.product_code,
          unit: matchedInventory?.unit || 'qty',
          sell_price: selectedLoadRow.sell_price > 0 ? selectedLoadRow.sell_price : Number(matchedInventory?.sell_price || 0),
          // Warehouse must reflect inventory stock, not current load qty.
          current_stock: warehouseStock,
        } as Item;
      }
    }

    return items.find((item) => item.id === Number(selectedItemId)) || null;
  }, [selectedLoadItemId, selectedItemId, loadItems, items]);
  const discountAmount = useMemo(() => {
    const value = Number(discountValue) || 0;
    if (discountType === 'percentage') {
      return Math.max(0, (subtotal * value) / 100);
    }
    return Math.max(0, value);
  }, [discountType, discountValue, subtotal]);
  const totalDiscountPreview = useMemo(
    () => totalLineItemDiscount + discountAmount,
    [totalLineItemDiscount, discountAmount]
  );
  const totalReturnValue = useMemo(
    () => returnLines.reduce((sum, line) => sum + Number(line.amount || 0), 0),
    [returnLines]
  );

  const payloadDiscount = useMemo(
    () => discountAmount + (inlineReturnMode === 'deduct' ? totalReturnValue : 0),
    [discountAmount, inlineReturnMode, totalReturnValue]
  );

  const invoiceTotalBeforeReturns = useMemo(
    () => Math.max(0, subtotal - discountAmount),
    [subtotal, discountAmount]
  );

  const invoiceFinalTotal = useMemo(
    () => Math.max(0, subtotal - payloadDiscount),
    [subtotal, payloadDiscount]
  );

  const exchangeLoadAvailableByCode = useMemo(() => {
    const reservedByCode = returnLines.reduce((map, line) => {
      const code = String(line.item_code || '').trim();
      if (!code) return map;
      map.set(code, (map.get(code) || 0) + Number(line.quantity || 0));
      return map;
    }, new Map<string, number>());

    return loadItems
      .filter((loadItem) => !activeLoadId || String(loadItem.load_id) === String(activeLoadId))
      .reduce((map, loadItem) => {
        const code = String(loadItem.product_code || '').trim();
        if (!code) return map;
        const availableFromLoad = Number(loadItem.qty || 0);
        const reservedQty = Number(reservedByCode.get(code) || 0);
        const remaining = Math.max(0, availableFromLoad - reservedQty);
        map.set(code, (map.get(code) || 0) + remaining);
        return map;
      }, new Map<string, number>());
  }, [loadItems, activeLoadId, returnLines]);

  const returnSuggestionItems = useMemo(() => {
    const term = returnSearch.trim().toLowerCase();
    if (!term) return [] as Item[];

    return items
      .filter((item) =>
        item.code.toLowerCase().includes(term) ||
        item.name.toLowerCase().includes(term)
      )
      .filter((item) => {
        if (inlineReturnMode !== 'exchange') return true;
        return Number(exchangeLoadAvailableByCode.get(item.code) || 0) > 0;
      })
      .slice(0, 8);
  }, [returnSearch, items, inlineReturnMode, exchangeLoadAvailableByCode]);
  const resetInvoiceForm = () => {
    setInvoiceSourceDo(null);
    setInvoiceNumber(generateInvoiceNumber());
    setCustomerId('');
    setPickedCustomer(null);
    setInvoiceDate(new Date().toISOString().split('T')[0]);
    setDueDate('');
    setDiscountType('amount');
    setDiscountValue('0');
    setNotes('');
    setCustomerPickerSearch('');
    setShowCustomerPicker(false);
    setHighlightedCustomerIndex(-1);
    setSelectedItemId('');
    setSelectedLoadItemId('');
    setItemSearch('');
    setShowItemDropdown(false);
    setHighlightedItemIndex(-1);
    setLineQty('');
    setLineFreeQty('');
    setLineItemDiscountType('percentage');
    setLineItemDiscount('');
    setLines([]);
    setReturnSearch('');
    setShowReturnSuggestions(false);
    setReturnSelectedItemId('');
    setReturnQtyInput('');
    setReturnAmountInput('');
    setReturnDamageInput(false);
    setReturnLines([]);
    setInlineReturnMode('deduct');
    setAddPayment(false);
    setPaymentMethod('cash');
    setPaymentAmount('');
    setOutstandingPaymentAmount('');
    setBillToBillPaidAmount('');
    setPaymentDate(new Date().toISOString().split( 'T')[0]);
    setPaymentChequeDate(new Date().toISOString().split('T')[0]);
    setPaymentReference('');
    setPaymentBankName('');
    setPaymentCompanyBankAccountId('');
    setPaymentCheques([]);
    setRefGpsSnapshot(null);
    setBillingGpsSnapshot(null);
    setCapturingGpsTarget(null);
    setOriginalLoadReservedByLoadItemId({});
  };

  const openViewInvoice = (invoice: InvoiceRecord) => {
    setViewInvoice(invoice);
  };

  // Opens the full Create Invoice modal pre-filled from a DO (customer, lines, discounts, notes, load).
  const openCreateFromDo = async (record: DeliveryOrderRecord) => {
    if (!token) return;
    const doId = Number(record.id);
    try {
      setOpeningDoInvoiceId(doId);
      const response = await axios.get(`/api/distribution/dos/${doId}`, {
        headers: { Authorization: `Bearer ${token}` },
        timeout: DEFAULT_API_TIMEOUT_MS,
      });
      const detail = response.data?.data as {
        customer_id?: number | string | null;
        load_id?: number | string | null;
        discount?: number | string | null;
        notes?: string | null;
        customer?: { shop_name?: string | null; customer_code?: string | null; route_id?: number | null } | null;
        items?: Array<{
          inventory_item_id?: number | string | null;
          item_code?: string | null;
          item_name?: string | null;
          unit?: string | null;
          quantity?: number | string | null;
          unit_price?: number | string | null;
          discount?: number | string | null;
        }>;
      } | null;
      if (!detail || !Array.isArray(detail.items) || detail.items.length === 0) {
        setQtyWarningMessage('This DO has no item lines to invoice.');
        setQtyWarningOpen(true);
        return;
      }

      openCreate('invoice');
      const loadId = Number(detail.load_id || 0) || null;
      if (isAdmin && loadId) setSelectedLoadFilter(String(loadId));

      setCustomerId(String(Number(detail.customer_id || 0) || ''));
      setPickedCustomer(
        detail.customer
          ? { id: Number(detail.customer_id || 0), shop_name: detail.customer.shop_name || '', customer_code: detail.customer.customer_code || '', route_id: detail.customer.route_id ?? null }
          : null
      );
      setCustomerPickerSearch(`${detail.customer?.shop_name || ''}${detail.customer?.customer_code ? ` (${detail.customer.customer_code})` : ''}`);
      setLines(detail.items.map((item, index) => {
        const quantity = Number(item.quantity || 0);
        const grossUnitPrice = Number(item.unit_price || 0);
        const perUnitDiscount = Math.min(Math.max(Number(item.discount || 0), 0), grossUnitPrice);
        return {
          line_id: `do-${doId}-${index}-${Date.now()}`,
          inventory_item_id: Number(item.inventory_item_id || 0) || null,
          item_code: String(item.item_code || ''),
          item_name: String(item.item_name || ''),
          unit: String(item.unit || ''),
          quantity,
          unit_price: Math.max(grossUnitPrice - perUnitDiscount, 0),
          base_unit_price: grossUnitPrice,
          item_discount: perUnitDiscount,
          free_quantity: 0,
          paid_quantity: quantity,
          source_load_item_id: null,
        };
      }));
      setDiscountType('amount');
      setDiscountValue(String(Number(detail.discount || 0)));
      const humanNotes = String(detail.notes || '')
        .split('\n')
        .filter((line) => !/^\s*(\[ORDER_ID:|Call Confirmed:|Delivery Date:)/i.test(line))
        .join('\n')
        .trim();
      setNotes(humanNotes);
      setInvoiceSourceDo({ doId, doNumber: String(record.do_number || record.sale_number), loadId });
    } catch (error) {
      console.error('Failed to open DO for invoicing:', error);
      setQtyWarningMessage('Could not load this DO for invoicing. Please try again.');
      setQtyWarningOpen(true);
    } finally {
      setOpeningDoInvoiceId(null);
    }
  };

  const renderDoInvoiceAction = (record: DeliveryOrderRecord) => {
    if (record.source !== 'distribution_do') {
      return <span className="text-xs text-gray-400">-</span>;
    }
    const invoicedAs = record.invoice_number_for_do || record.order_invoice_number;
    if (invoicedAs) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-2.5 py-1 text-[11px] font-semibold text-violet-700" title="Invoice already created">
          ✓ {invoicedAs}
        </span>
      );
    }
    const opening = openingDoInvoiceId === Number(record.id);
    return (
      <button
        type="button"
        onClick={() => void openCreateFromDo(record)}
        disabled={opening}
        className="inline-flex items-center gap-1.5 rounded-md bg-gradient-to-r from-emerald-600 to-teal-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:from-emerald-700 hover:to-teal-700 disabled:opacity-60"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6M12 12v6M9 15h6" /></svg>
        {opening ? 'Opening…' : 'Create Invoice'}
      </button>
    );
  };

  const openReceiptPreview = (invoice: InvoiceRecord) => {
    setReceiptPreviewInvoice(invoice);
    if (!token) return;
    void axios.get('/api/companies', {
      headers: { Authorization: `Bearer ${token}` },
      params: { per_page: 1 },
      timeout: DEFAULT_API_TIMEOUT_MS,
    }).then((response) => {
      const rows = Array.isArray(response.data) ? response.data : (response.data?.data || []);
      if (Array.isArray(rows) && rows[0]) setReceiptCompany(rows[0] as CompanyProfile);
    }).catch((error) => {
      if (isTimeoutError(error)) {
        console.warn('Company details request timed out for receipt preview.');
      } else {
        console.error('Error loading company details for POS receipt:', error);
      }
    });
  };

  const printReceiptPreview = () => {
    if (!receiptPreviewInvoice) return;
    document.documentElement.style.setProperty('--receipt-width', receiptPaperWidth);
    window.print();
  };

  const downloadInvoiceReceipt = async (invoice: InvoiceRecord) => {
    if (!token) return;

    try {
      const response = await axios.get(`/api/distribution/invoices/${invoice.id}/receipt`, {
        headers: { Authorization: `Bearer ${token}` },
        responseType: 'blob',
        timeout: LONG_API_TIMEOUT_MS,
      });
      const url = window.URL.createObjectURL(new Blob([response.data], { type: 'application/pdf' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `invoice-receipt-${invoice.invoice_number}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (error) {
      console.error('Error generating invoice receipt:', error);
      setQtyWarningMessage('Failed to generate invoice receipt. Please try again.');
      setQtyWarningOpen(true);
    }
  };

  const startEditInvoice = (invoice: InvoiceRecord) => {
    setCreateDocumentMode('invoice');
    setEditingInvoiceId(invoice.id);

    setInvoiceNumber(invoice.invoice_number);
    setCustomerId(String(invoice.customer_id));
    setPickedCustomer(
      invoice.customer
        ? { id: Number(invoice.customer_id), shop_name: invoice.customer.shop_name || '', customer_code: invoice.customer.customer_code || '', route_id: invoice.customer.route_id ?? null }
        : null
    );
    setSelectedLoadItemId('');
    const editShopName = String(invoice.customer?.shop_name || '').trim();
    const editShopCode = String(invoice.customer?.customer_code || '').trim();
    if (editShopName) {
      setCustomerPickerSearch(editShopCode ? `${editShopName} (${editShopCode})` : editShopName);
    } else {
      setCustomerPickerSearch('');
    }
    setShowCustomerPicker(false);
    setHighlightedCustomerIndex(-1);

    const rawInvoiceDate = invoice.invoice_date || '';
    setInvoiceDate(rawInvoiceDate.length >= 10 ? rawInvoiceDate.substring(0, 10) : rawInvoiceDate);

    const rawDueDate = invoice.due_date || '';
    setDueDate(rawDueDate && rawDueDate.length >= 10 ? rawDueDate.substring(0, 10) : '');

    setNotes(invoice.notes || '');

    // Stored discount = bill-level discount + line discounts (API sends money as strings).
    // Lines carry their own discount, so only the bill-level remainder goes in this field.
    const storedLineDiscount = (invoice.items || []).reduce(
      (sum, it) => sum + Number(it.quantity || 0) * Number(it.discount || 0),
      0
    );
    const existingDiscount = Math.max(
      0,
      Math.round((Number(invoice.discount || 0) - storedLineDiscount) * 100) / 100
    );
    setDiscountType('amount');
    setDiscountValue(existingDiscount.toString());

    setReturnSearch('');
    setShowReturnSuggestions(false);
    setReturnSelectedItemId('');
    setReturnQtyInput('');
    setReturnAmountInput('');
    setReturnDamageInput(false);
    setReturnLines([]);
    setInlineReturnMode('deduct');

    setAddPayment(false);
    setPaymentMethod('cash');
    setPaymentAmount('');
    setBillToBillPaidAmount('');
    setPaymentDate(new Date().toISOString().split('T')[0]);
    setPaymentChequeDate(new Date().toISOString().split('T')[0]);
    setPaymentReference('');
    setPaymentBankName('');
    setPaymentCompanyBankAccountId('');
    setPaymentCheques([]);

    const refLat = Number(invoice.ref_latitude);
    const refLng = Number(invoice.ref_longitude);
    setRefGpsSnapshot(
      Number.isFinite(refLat) && Number.isFinite(refLng)
        ? {
            latitude: refLat,
            longitude: refLng,
            accuracy: Number.isFinite(Number(invoice.ref_gps_accuracy))
              ? Number(invoice.ref_gps_accuracy)
              : null,
            captured_at: invoice.ref_gps_captured_at || new Date().toISOString(),
          }
        : null
    );

    const billingLat = Number(invoice.billing_latitude);
    const billingLng = Number(invoice.billing_longitude);
    setBillingGpsSnapshot(
      Number.isFinite(billingLat) && Number.isFinite(billingLng)
        ? {
            latitude: billingLat,
            longitude: billingLng,
            accuracy: Number.isFinite(Number(invoice.billing_gps_accuracy))
              ? Number(invoice.billing_gps_accuracy)
              : null,
            captured_at: invoice.billing_gps_captured_at || new Date().toISOString(),
          }
        : null
    );
    setCapturingGpsTarget(null);

    const activeLoadNumeric = Number(activeLoadId) || undefined;
    const mappedLines: InvoiceLine[] = (invoice.items || []).map((it, index) => {
      const qty = Number(it.quantity) || 0;
      const unitPrice = Number(it.unit_price) || 0;
      const itemDiscount = Number(it.discount) || 0;
      const sourceLoadItemFromApi = Number((it as InvoiceItem).source_load_item_id || 0) || null;
      const sourceLoadItemByCode = sourceLoadItemFromApi
        ? null
        : loadItems.find(
            (li) =>
              li.product_code === it.item_code &&
              (!activeLoadNumeric || li.load_id === activeLoadNumeric)
          ) || null;
      return {
        line_id: `${invoice.id}-${index}`,
        inventory_item_id: it.inventory_item_id ?? 0,
        item_code: it.item_code,
        item_name: it.item_name,
        unit: it.unit || '',
        quantity: qty,
        unit_price: unitPrice,
        base_unit_price: unitPrice + itemDiscount,
        item_discount: itemDiscount,
        free_quantity: 0,
        paid_quantity: qty,
        source_load_item_id: sourceLoadItemFromApi || sourceLoadItemByCode?.id || null,
      };
    });

    setLines(mappedLines);
    const baseline = mappedLines.reduce((map, line) => {
      if (!line.source_load_item_id) return map;
      const key = Number(line.source_load_item_id);
      map[key] = (map[key] || 0) + Number(line.quantity || 0);
      return map;
    }, {} as Record<number, number>);
    setOriginalLoadReservedByLoadItemId(baseline);

    setShowModal(true);
  };

  const handleDeleteInvoice = async (invoice: InvoiceRecord) => {
    if (!token) {
      setQtyWarningMessage('Missing authentication token. Please log in again.');
      setQtyWarningOpen(true);
      return;
    }

    setDeleteConfirmInvoice(invoice);
  };

  const confirmDeleteInvoice = async () => {
    if (!deleteConfirmInvoice) return;

    const reason = await askReason({
      title: `Delete invoice ${deleteConfirmInvoice.invoice_number || ''}?`.replace(' ?', '?'),
      message: 'Its stock is returned. Only an administrator can delete invoices.',
    });
    if (!reason) return;

    try {
      const restoreLoadId = Number(activeLoadId || 0);
      await axios.delete(`/api/distribution/invoices/${deleteConfirmInvoice.id}`, {
        headers: { Authorization: `Bearer ${token}` },
        params: restoreLoadId > 0 ? { restore_load_id: restoreLoadId } : undefined,
        data: { reason },
      });

      setDeleteConfirmInvoice(null);
      await fetchData();
    } catch (error: unknown) {
      setQtyWarningMessage(getApiErrorMessage(error) || 'Failed to delete invoice');
      setQtyWarningOpen(true);
    }
  };

  const openCreate = (mode: 'invoice' | 'dispatch_order' = 'invoice') => {
    setCreateDocumentMode(mode);
    setEditingInvoiceId(null);
    resetInvoiceForm();
    if (assignedRouteIds.length > 0 && scopedCustomers.length === 1) {
      setCustomerId(String(scopedCustomers[0].id));
      const onlyCustomer = scopedCustomers[0];
      setPickedCustomer(onlyCustomer);
      setCustomerPickerSearch(`${onlyCustomer.shop_name} (${onlyCustomer.customer_code})`);
    }
    setShowModal(true);
  };

  const billToBillTargetInvoice = useMemo(() => {
    if (!showModal || !addPayment || paymentMethod !== 'bill_to_bill') return null;
    const selectedCustomerId = Number(customerId || 0);
    if (!selectedCustomerId) return null;
    return getLastUnpaidInvoiceForCustomer(selectedCustomerId, editingInvoiceId);
  }, [showModal, addPayment, paymentMethod, customerId, invoices, editingInvoiceId]);

  const billToBillPreviousDue = useMemo(
    () => (billToBillTargetInvoice ? getInvoiceDueBalance(billToBillTargetInvoice) : 0),
    [billToBillTargetInvoice]
  );

  const billToBillPaidAmountValue = useMemo(
    () => Math.max(0, Number(billToBillPaidAmount || 0)),
    [billToBillPaidAmount]
  );

  const billToBillPreviousSettlementAmount = useMemo(
    () => Math.min(billToBillPaidAmountValue, billToBillPreviousDue),
    [billToBillPaidAmountValue, billToBillPreviousDue]
  );

  const billToBillCurrentInvoicePaidAmount = useMemo(
    () => Math.min(invoiceFinalTotal, Math.max(0, billToBillPaidAmountValue - billToBillPreviousSettlementAmount)),
    [invoiceFinalTotal, billToBillPaidAmountValue, billToBillPreviousSettlementAmount]
  );

  const billToBillCurrentInvoiceOutstanding = useMemo(
    () => Math.max(0, invoiceFinalTotal - billToBillCurrentInvoicePaidAmount),
    [invoiceFinalTotal, billToBillCurrentInvoicePaidAmount]
  );

  const billToBillOverPaymentAmount = useMemo(
    () => Math.max(0, billToBillPaidAmountValue - billToBillPreviousSettlementAmount - billToBillCurrentInvoicePaidAmount),
    [billToBillPaidAmountValue, billToBillPreviousSettlementAmount, billToBillCurrentInvoicePaidAmount]
  );

  const outstandingInvoiceCandidate = useMemo(() => {
    if (!showModal || !addPayment || paymentMethod === 'bill_to_bill') return null;
    const selectedCustomerId = Number(customerId || 0);
    if (!selectedCustomerId) return null;
    return getLastUnpaidInvoiceForCustomer(selectedCustomerId, editingInvoiceId);
  }, [showModal, addPayment, paymentMethod, customerId, invoices, editingInvoiceId]);

  const outstandingInvoiceDue = useMemo(
    () => (outstandingInvoiceCandidate ? getInvoiceDueBalance(outstandingInvoiceCandidate) : 0),
    [outstandingInvoiceCandidate]
  );

  useEffect(() => {
    if (paymentMethod === 'bill_to_bill') return;
    if (!outstandingInvoiceCandidate || outstandingInvoiceDue <= 0) {
      setOutstandingPaymentAmount('');
    }
  }, [paymentMethod, outstandingInvoiceCandidate, outstandingInvoiceDue]);

  useEffect(() => {
    if (!showModal) return;
    if (!customerId) return;
    if (customerPickerSearch.trim()) return;

    const selected = scopedCustomers.find((customer) => customer.id === Number(customerId));
    if (selected) {
      setCustomerPickerSearch(`${selected.shop_name} (${selected.customer_code})`);
    }
  }, [showModal, customerId, customerPickerSearch, scopedCustomers]);

  useEffect(() => {
    if (!showModal || !showCustomerPicker) return;

    const handleDocumentClick = (event: MouseEvent) => {
      if (!customerPickerRef.current) return;
      const target = event.target as Node;
      if (!customerPickerRef.current.contains(target)) {
        setShowCustomerPicker(false);
        setHighlightedCustomerIndex(-1);
      }
    };

    document.addEventListener('mousedown', handleDocumentClick);
    return () => document.removeEventListener('mousedown', handleDocumentClick);
  }, [showModal, showCustomerPicker]);

  useEffect(() => {
    const modalActive = showModal || showReturnModal;
    if (!modalActive) return;

    const html = document.documentElement;
    const body = document.body;
    const prevHtmlOverscroll = html.style.overscrollBehaviorY;
    const prevBodyOverscroll = body.style.overscrollBehaviorY;

    html.style.overscrollBehaviorY = 'none';
    body.style.overscrollBehaviorY = 'none';

    const preventPullToRefresh = (event: TouchEvent) => {
      if (event.touches.length !== 1) return;

      const target = event.target as HTMLElement | null;
      const insideAllowedScroll = target?.closest('.invoice-modal-scroll, .invoice-return-modal-scroll');
      if (insideAllowedScroll) return;

      event.preventDefault();
    };

    document.addEventListener('touchmove', preventPullToRefresh, { passive: false });

    return () => {
      html.style.overscrollBehaviorY = prevHtmlOverscroll;
      body.style.overscrollBehaviorY = prevBodyOverscroll;
      document.removeEventListener('touchmove', preventPullToRefresh);
    };
  }, [showModal, showReturnModal]);

  const submitInvoiceWithMode = async (markAsDispatchOrder: boolean) => {
    const isEditing = editingInvoiceId !== null;
    const selectedLoadId = activeLoadId || (isAdmin ? selectedLoadFilter : '');
    const effectiveLoadId = selectedLoadId ? Number(selectedLoadId) : null;
    const hasBillToBillSettlement = !markAsDispatchOrder && addPayment && paymentMethod === 'bill_to_bill' && billToBillPreviousSettlementAmount > 0;
    const hasBillToBillCurrentInvoicePayment = addPayment && paymentMethod === 'bill_to_bill' && billToBillCurrentInvoicePaidAmount > 0;
    const outstandingSettlementAmount = markAsDispatchOrder ? 0 : Number(outstandingPaymentAmount || 0);
    const hasOutstandingSettlement = !markAsDispatchOrder && addPayment && paymentMethod !== 'bill_to_bill' && outstandingSettlementAmount > 0;
    const chequeEntries = [
      { amount: paymentAmount, chequeDate: paymentChequeDate, reference: paymentReference, bankName: paymentBankName },
      ...paymentCheques,
    ];
    const resolvedPaymentBankName = paymentMethod === 'bank_transfer'
      ? selectedPaymentCompanyBankAccountLabel
      : paymentBankName.trim();
    const normalPaymentAmount = paymentMethod === 'check'
      ? chequeEntries.reduce((sum, entry) => sum + Number(entry.amount || 0), 0)
      : Number(paymentAmount || 0);
    const hasNormalPayment = !markAsDispatchOrder && addPayment && paymentMethod !== 'bill_to_bill' && normalPaymentAmount > 0;
    if (!customerId || lines.length === 0) {
      setQtyWarningMessage('Select customer and add at least one item line.');
      setQtyWarningOpen(true);
      return;
    }

    if (markAsDispatchOrder && addPayment) {
      setQtyWarningMessage('A Dispatch Order (DO) does not take payments. Record the payment when you create the invoice for this DO.');
      setQtyWarningOpen(true);
      return;
    }

    if (markAsDispatchOrder && returnLines.length > 0) {
      setQtyWarningMessage('A Dispatch Order (DO) cannot include item returns. Remove the return lines, then record them on the invoice.');
      setQtyWarningOpen(true);
      return;
    }

    if (inlineReturnMode === 'exchange' && returnLines.length > 0) {
      const activeLoadNumeric = Number(activeLoadId) || undefined;
      const exchangeQtyByCode = returnLines.reduce((map, line) => {
        const code = String(line.item_code || '');
        if (!code) return map;
        map.set(code, (map.get(code) || 0) + Number(line.quantity || 0));
        return map;
      }, new Map<string, number>());

      for (const [itemCode, requestedQty] of exchangeQtyByCode.entries()) {
        const matchingLoad = loadItems.find(
          (li) => li.product_code === itemCode && (!activeLoadNumeric || li.load_id === activeLoadNumeric)
        );

        if (!matchingLoad) {
          setQtyWarningMessage(`No load stock entry found for exchange item ${itemCode}.`);
          setQtyWarningOpen(true);
          return;
        }

        const availableQty = Number(matchingLoad.qty || 0);
        if (requestedQty > availableQty + 1e-9) {
          setQtyWarningMessage(
            `Exchange stock not enough for ${itemCode}. Requested ${requestedQty.toFixed(2)}, available ${availableQty.toFixed(2)}.`
          );
          setQtyWarningOpen(true);
          return;
        }
      }
    }

    if (!isEditing && !markAsDispatchOrder && !refGpsSnapshot && !bypassRefGpsCheckOnce) {
      setQtyWarningMessage('Capture Ref GPS before creating the invoice to enable location tracking.');
      setQtyWarningOpen(true);
      return;
    }
    if (bypassRefGpsCheckOnce) {
      setBypassRefGpsCheckOnce(false);
    }

    if (assignedRouteIds.length > 0 && !scopedCustomers.some((customer) => customer.id === Number(customerId))) {
      setQtyWarningMessage('Selected customer is not in your allocated route.');
      setQtyWarningOpen(true);
      return;
    }

    if (addPayment && paymentMethod !== 'bill_to_bill') {
      const amounts = paymentMethod === 'check'
        ? chequeEntries.map((entry) => Number(entry.amount))
        : [Number(paymentAmount)];

      if (!hasNormalPayment && !hasOutstandingSettlement) {
        setQtyWarningMessage('Enter payment amount or outstanding payment amount.');
        setQtyWarningOpen(true);
        return;
      }

      if (hasNormalPayment && amounts.some((amount) => !amount || amount <= 0)) {
        setQtyWarningMessage('Enter a valid payment amount.');
        setQtyWarningOpen(true);
        return;
      }

      if (paymentMethod === 'check' && hasNormalPayment && chequeEntries.some((entry) => !entry.chequeDate)) {
        setQtyWarningMessage('Select cheque date for cheque payments.');
        setQtyWarningOpen(true);
        return;
      }

      if (paymentMethod === 'bank_transfer' && (hasNormalPayment || hasOutstandingSettlement) && !selectedPaymentCompanyBankAccount) {
        setQtyWarningMessage('Select a company bank account for bank transfer payments.');
        setQtyWarningOpen(true);
        return;
      }
    }

    if (addPayment && paymentMethod === 'bill_to_bill') {
      if (markAsDispatchOrder) {
        setQtyWarningMessage('A Dispatch Order (DO) cannot settle previous bill balances. Please use Cash, Cheque or Bank Transfer for the current invoice only.');
        setQtyWarningOpen(true);
        return;
      }

      if (isEditing) {
        setQtyWarningMessage('Bill To Bill option is available for new invoices only.');
        setQtyWarningOpen(true);
        return;
      }

      const lastInvoice = billToBillTargetInvoice;
      if (!lastInvoice && billToBillPaidAmountValue > 0) {
        setQtyWarningMessage('No previous unpaid bill found for this customer.');
        setQtyWarningOpen(true);
        return;
      }

      if (lastInvoice && billToBillPreviousDue <= 0) {
        setQtyWarningMessage('Last bill has no due balance to settle.');
        setQtyWarningOpen(true);
        return;
      }

      if (billToBillOverPaymentAmount > 1e-9) {
        setQtyWarningMessage(`Paid amount exceeds previous due + current invoice total. Excess: ${billToBillOverPaymentAmount.toFixed(2)}.`);
        setQtyWarningOpen(true);
        return;
      }
    }

    const outstandingTargetInvoice = hasOutstandingSettlement
      ? getLastUnpaidInvoiceForCustomer(Number(customerId), editingInvoiceId)
      : null;

    if (hasOutstandingSettlement) {
      if (!outstandingTargetInvoice) {
        setQtyWarningMessage('No outstanding invoice found for this customer.');
        setQtyWarningOpen(true);
        return;
      }

      const due = getInvoiceDueBalance(outstandingTargetInvoice);
      if (due <= 0) {
        setQtyWarningMessage('Selected customer has no outstanding due to settle.');
        setQtyWarningOpen(true);
        return;
      }

      if (outstandingSettlementAmount > due + 1e-9) {
        setQtyWarningMessage(`Outstanding due is ${due.toFixed(2)}. Enter an amount up to due balance.`);
        setQtyWarningOpen(true);
        return;
      }
    }

    const composedNotes = (() => {
        const parts: string[] = [];
        if (markAsDispatchOrder) {
          parts.push('[DO (PROFORMA INVOICE)]');
          parts.push('Mode: Dispatch Order (DO)');
          parts.push('Outstanding policy: Previous bill balances are excluded from this DO invoice.');
        }
        if (notes.trim()) parts.push(notes.trim());

        if (lines.length > 0) {
          parts.push('[INVOICE LINES]');
          parts.push('Line breakdown:');
          lines.forEach((line) => {
            const freeQty = line.free_quantity || 0;
            const paidQty =
              typeof line.paid_quantity === 'number'
                ? line.paid_quantity
                : line.quantity - freeQty;
            const base =
              typeof line.base_unit_price === 'number'
                ? line.base_unit_price
                : line.unit_price + (line.item_discount || 0);
            const discountPercent = getLineDiscountPercent(line);
            const paidTotal = paidQty * line.unit_price;
            parts.push(
              `- ${paidQty.toFixed(2)} paid + ${freeQty.toFixed(2)} free x ${line.item_name} (${line.item_code}) @ base ${base.toFixed(2)}, disc ${discountPercent.toFixed(2)}%, effective ${line.unit_price.toFixed(2)} => paid total ${paidTotal.toFixed(2)}`
            );
          });
        }

        if (returnLines.length > 0) {
          parts.push('[ITEM RETURNS]');
          parts.push('Returned items:');
          returnLines.forEach((line) => {
            const lineValue = Number(line.amount || 0);
            parts.push(
              `- ${line.quantity.toFixed(2)} x ${line.item_name} (${line.item_code}) @ ${line.unit_price.toFixed(2)} => amount ${lineValue.toFixed(2)}${line.is_damaged ? ' [DAMAGED]' : ''}${inlineReturnMode === 'exchange' ? ' [EXCHANGE]' : ''}`
            );
          });
          parts.push(`Total return value: ${totalReturnValue.toFixed(2)}`);
          parts.push(
            inlineReturnMode === 'deduct'
              ? 'Return mode: DEDUCT FROM INVOICE'
              : 'Return mode: EXCHANGE ONLY (no deduction from invoice)'
          );
        }

        if (addPayment) {
          parts.push('[PAYMENT EVIDENCE]');

          if (paymentMethod === 'bill_to_bill') {
            if (billToBillPaidAmountValue > 0) {
              parts.push('Payment mode: BILL TO BILL');
              parts.push(`Total paid amount: ${billToBillPaidAmountValue.toFixed(2)}`);
              if (billToBillPreviousSettlementAmount > 0) {
                parts.push(`Applied to previous due: ${billToBillPreviousSettlementAmount.toFixed(2)}`);
                if (billToBillTargetInvoice?.invoice_number) {
                  parts.push(`Settled invoice: ${billToBillTargetInvoice.invoice_number}`);
                }
              }
              parts.push(`Applied to this invoice: ${billToBillCurrentInvoicePaidAmount.toFixed(2)}`);
              parts.push(`Remaining new invoice outstanding: ${billToBillCurrentInvoiceOutstanding.toFixed(2)}`);
              parts.push(`Payment date: ${paymentDate || invoiceDate}`);
              if (paymentReference.trim()) {
                parts.push(`Reference: ${paymentReference.trim()}`);
              }
            } else {
              parts.push('Payment mode: CREDIT');
              parts.push('No settlement amount entered. This invoice remains credit.');
            }
          } else {
            const normalAmount = paymentMethod === 'check'
              ? chequeEntries.reduce((sum, entry) => sum + Number(entry.amount || 0), 0)
              : Number(paymentAmount || 0);
            if (normalAmount > 0) {
              parts.push(`Payment mode: ${String(paymentMethod || '').toUpperCase()}`);
              parts.push(`Amount paid: ${normalAmount.toFixed(2)}`);
              parts.push(`Payment date: ${paymentDate || invoiceDate}`);
              if (paymentMethod === 'check' && paymentChequeDate) {
                parts.push(`Cheques: ${chequeEntries.length}`);
                chequeEntries.forEach((entry, index) => {
                  parts.push(`Cheque ${index + 1}: ${Number(entry.amount).toFixed(2)} on ${entry.chequeDate}${entry.reference ? ` (${entry.reference})` : ''}${entry.bankName ? ` - ${entry.bankName}` : ''}`);
                });
              }
              if (resolvedPaymentBankName) {
                parts.push(`Bank: ${resolvedPaymentBankName}`);
              }
              if (paymentReference.trim()) {
                parts.push(`Reference: ${paymentReference.trim()}`);
              }
            }

            const outstandingAmount = Number(outstandingPaymentAmount || 0);
            const targetOutstandingInvoice = outstandingAmount > 0
              ? getLastUnpaidInvoiceForCustomer(Number(customerId), editingInvoiceId)
              : null;

            if (outstandingAmount > 0 && targetOutstandingInvoice) {
              parts.push(`Outstanding payment: ${outstandingAmount.toFixed(2)}`);
              parts.push(`Outstanding settled invoice: ${targetOutstandingInvoice.invoice_number || `#${targetOutstandingInvoice.id}`}`);
            }
          }
        }

      return parts.join('\n');
    })();

    const itemsPayload = lines.flatMap((line) => {
        const freeQty = line.free_quantity || 0;
        const paidQty =
          typeof line.paid_quantity === 'number'
            ? line.paid_quantity
            : line.quantity - freeQty;

        const baseItem = {
          inventory_item_id: line.inventory_item_id,
          item_code: line.item_code,
          item_name: line.item_name,
          unit: line.unit,
        };

        const result: Array<{
          inventory_item_id: number | null;
          item_code: string;
          item_name: string;
          unit: string;
          quantity: number;
          unit_price: number;
          discount: number;
        }> = [];

        if (paidQty > 0) {
          result.push({
            ...baseItem,
            quantity: paidQty,
            unit_price: line.unit_price,
            discount: line.item_discount || 0,
          });
        }

        if (freeQty > 0) {
          result.push({
            ...baseItem,
            quantity: freeQty,
            unit_price: 0,
            discount: 0,
          });
        }
      return result;
    });

    const baseInvoicePayload = {
      load_id: effectiveLoadId,
      invoice_number: invoiceNumber,
      customer_id: Number(customerId),
      invoice_date: invoiceDate,
      due_date: dueDate || null,
      discount: payloadDiscount,
      notes: composedNotes,
      ref_latitude: refGpsSnapshot?.latitude ?? null,
      ref_longitude: refGpsSnapshot?.longitude ?? null,
      ref_gps_accuracy: refGpsSnapshot?.accuracy ?? null,
      ref_gps_captured_at: refGpsSnapshot?.captured_at ?? null,
      billing_latitude: billingGpsSnapshot?.latitude ?? null,
      billing_longitude: billingGpsSnapshot?.longitude ?? null,
      billing_gps_accuracy: billingGpsSnapshot?.accuracy ?? null,
      billing_gps_captured_at: billingGpsSnapshot?.captured_at ?? null,
      items: itemsPayload,
      ...(invoiceSourceDo && !isEditing && !markAsDispatchOrder
        ? { source_do_id: invoiceSourceDo.doId, load_id: invoiceSourceDo.loadId }
        : {}),
    };

    const paymentPayloads: PaymentEntry[] = [];

    if (addPayment) {
      if (paymentMethod === 'check' && hasNormalPayment) {
        paymentPayloads.push(
          ...chequeEntries.map((entry) => ({
            amount: Number(entry.amount),
            method: 'check' as const,
            date: paymentDate || invoiceDate,
            cheque_date: entry.chequeDate || null,
            reference: entry.reference || null,
            bank_name: entry.bankName || null,
            target_invoice_id: null,
            is_outstanding_settlement: false,
          }))
        );
      } else if (paymentMethod === 'bill_to_bill') {
        if (hasBillToBillCurrentInvoicePayment) {
          paymentPayloads.push({
            amount: billToBillCurrentInvoicePaidAmount,
            method: paymentMethod,
            date: paymentDate || invoiceDate,
            cheque_date: null,
            reference: paymentReference || null,
            bank_name: resolvedPaymentBankName || null,
            target_invoice_id: null,
            is_outstanding_settlement: false,
          });
        }

        if (hasBillToBillSettlement && billToBillTargetInvoice) {
          paymentPayloads.push({
            amount: billToBillPreviousSettlementAmount,
            method: paymentMethod,
            date: paymentDate || invoiceDate,
            cheque_date: null,
            reference: paymentReference || null,
            bank_name: resolvedPaymentBankName || null,
            target_invoice_id: Number(billToBillTargetInvoice.id || 0),
            is_outstanding_settlement: true,
          });
        }
      } else {
        if (hasNormalPayment) {
          paymentPayloads.push({
            amount: normalPaymentAmount,
            method: paymentMethod,
            date: paymentDate || invoiceDate,
            cheque_date: paymentMethod === 'check' ? (paymentChequeDate || null) : null,
            reference: paymentReference || null,
            bank_name: resolvedPaymentBankName || null,
            target_invoice_id: null,
            is_outstanding_settlement: false,
          });
        }

        if (hasOutstandingSettlement && outstandingTargetInvoice) {
          const outstandingMethod: 'cash' | 'check' | 'bank_transfer' = paymentMethod;
          paymentPayloads.push({
            amount: outstandingSettlementAmount,
            method: outstandingMethod,
            date: paymentDate || invoiceDate,
            cheque_date: paymentMethod === 'check' ? (paymentChequeDate || null) : null,
            reference: paymentReference || null,
            bank_name: resolvedPaymentBankName || null,
            target_invoice_id: Number(outstandingTargetInvoice.id || 0),
            is_outstanding_settlement: true,
          });
        }
      }
    }

    const paymentPayload: PaymentEntry | null = paymentPayloads.find((payment) => !payment.target_invoice_id) || null;

    const queueOfflineAndFinish = () => {
      const hasReturns = returnLines.length > 0;
      const hasDamagedReturns = returnLines.some((line) => line.is_damaged);
      const totalReturnQty = hasReturns
        ? returnLines.reduce((sum, line) => sum + Number(line.quantity || 0), 0)
        : 0;

      const returnPayload = hasReturns
        ? {
            return_number: generateReturnNumber(),
            customer_id: Number(customerId),
            return_date: invoiceDate,
            total_quantity: totalReturnQty,
            total_amount: totalReturnValue,
            settlement_type: inlineReturnMode === 'deduct' ? 'bill_deduction' : 'item_exchange',
            settlement_amount: inlineReturnMode === 'deduct' ? totalReturnValue : 0,
            exchange_inventory_item_id: null,
            exchange_quantity: 0,
            return_lines: returnLines.map((line) => ({
              inventory_item_id: Number(line.inventory_item_id || 0) || null,
              item_code: String(line.item_code || ''),
              item_name: String(line.item_name || ''),
              quantity: Number(line.quantity || 0),
              unit_price: Number(line.unit_price || 0),
              amount: Number(line.amount || 0),
              is_damaged: Boolean(line.is_damaged),
            })),
            reason: inlineReturnMode === 'deduct' && hasDamagedReturns ? 'damaged_items' : null,
            status: 'approved',
            notes: composedNotes,
          }
        : null;

      const offlineEntry = {
        id: `${invoiceNumber}-${Date.now()}`,
        createdAt: new Date().toISOString(),
        payload: {
          ...baseInvoicePayload,
          mark_as_dispatch_order: markAsDispatchOrder,
          payment: paymentPayload,
          payments: paymentPayloads,
          returnPayload,
        },
      } as PendingOfflineInvoice;

      setPendingOfflineInvoices((prev) => [...prev, offlineEntry]);

      const customer = customers.find((c) => c.id === Number(customerId));
      const subtotalLocal = subtotal;
      const discountLocal = payloadDiscount;
      const totalLocal = Math.max(0, subtotalLocal - discountLocal);

      const pseudoInvoice: InvoiceRecord = {
        id: Date.now(),
        invoice_number: invoiceNumber,
        customer_id: Number(customerId),
        customer: customer
          ? { shop_name: customer.shop_name, customer_code: customer.customer_code }
          : undefined,
        invoice_date: invoiceDate,
        subtotal: subtotalLocal,
        discount: discountLocal,
        total: totalLocal,
        status: 'pending',
        items: baseInvoicePayload.items.map((it, index) => ({
          id: index,
          inventory_item_id: it.inventory_item_id,
          item_code: it.item_code,
          item_name: it.item_name,
          unit: it.unit,
          quantity: it.quantity,
          unit_price: it.unit_price,
          discount: Number(it.discount || 0),
        })),
        paid_amount: paymentPayloads
          .filter((payment) => !payment.target_invoice_id)
          .reduce((sum, payment) => sum + Number(payment.amount || 0), 0),
        payments: paymentPayloads
          .filter((payment) => !payment.target_invoice_id)
          .map((payment, index) => ({
          id: -(index + 1),
          payment_date: payment.date,
          cheque_date: payment.cheque_date,
          amount: payment.amount,
          payment_method: payment.method === 'bill_to_bill' ? 'cash' : payment.method,
          reference_no: payment.reference,
          bank_name: payment.bank_name,
          status: payment.method === 'bank_transfer' ? 'pending' : 'received',
        })),
        notes: composedNotes,
      };

      setShowModal(false);
      resetInvoiceForm();
      openReceiptPreview(pseudoInvoice);

      setQtyWarningMessage('No internet connection. Invoice saved locally and will sync automatically when connection is available.');
      setQtyWarningOpen(true);
    };

    if (!isEditing && typeof navigator !== 'undefined' && !navigator.onLine) {
      queueOfflineAndFinish();
      return;
    }

    try {
      setSaving(true);

      let savedInvoice: InvoiceRecord | null = null;
      let savedPaymentEntries: PaymentEntry[] = [];

      if (isEditing) {
        const updateRes = await axios.put(
          `/api/distribution/invoices/${editingInvoiceId}`,
          {
            customer_id: Number(customerId),
            invoice_date: invoiceDate,
            due_date: dueDate || null,
            discount: payloadDiscount,
            status: undefined,
            mark_as_dispatch_order: markAsDispatchOrder,
            notes: composedNotes,
            ref_latitude: refGpsSnapshot?.latitude ?? null,
            ref_longitude: refGpsSnapshot?.longitude ?? null,
            ref_gps_accuracy: refGpsSnapshot?.accuracy ?? null,
            ref_gps_captured_at: refGpsSnapshot?.captured_at ?? null,
            billing_latitude: billingGpsSnapshot?.latitude ?? null,
            billing_longitude: billingGpsSnapshot?.longitude ?? null,
            billing_gps_accuracy: billingGpsSnapshot?.accuracy ?? null,
            billing_gps_captured_at: billingGpsSnapshot?.captured_at ?? null,
            items: itemsPayload,
          },
          { headers: { Authorization: `Bearer ${token}` } }
        );
        savedInvoice = updateRes.data?.data;
      } else {
        const createEndpoint = markAsDispatchOrder
          ? '/api/distribution/dos'
          : '/api/distribution/invoices';
        const invoiceRes = await axios.post(createEndpoint, {
          ...baseInvoicePayload,
        }, { headers: { Authorization: `Bearer ${token}` } });
        savedInvoice = invoiceRes.data?.data;
      }

      if (!markAsDispatchOrder && paymentPayloads.length > 0 && savedInvoice?.id) {
        try {
          const paymentRows = paymentPayloads.map((payment) => ({
            payment_number: generatePaymentNumber(),
            distribution_invoice_id: Number(payment.target_invoice_id || savedInvoice.id || 0),
            load_id: savedInvoice.load_id ?? effectiveLoadId,
            customer_id: savedInvoice.customer_id ?? Number(customerId),
            payment_date: payment.date,
            cheque_date: payment.method === 'check' ? (payment.cheque_date || null) : null,
            amount: payment.amount,
            payment_method: payment.method === 'bill_to_bill' ? 'cash' : payment.method,
            reference_no: payment.reference || null,
            bank_name: payment.bank_name || null,
            status: payment.method === 'bank_transfer' ? 'pending' : 'received',
            notes: payment.is_outstanding_settlement
              ? `Outstanding settlement from invoice ${savedInvoice.invoice_number}`
              : `Auto payment from invoice ${savedInvoice.invoice_number}`,
          }));
          if (paymentRows.some((payment) => !payment.distribution_invoice_id)) throw new Error('Missing target invoice for payment.');
          await axios.post('/api/distribution/payments/bulk', { payments: paymentRows }, { headers: { Authorization: `Bearer ${token}` } });
          savedPaymentEntries = paymentPayloads;
        } catch (paymentError: unknown) {
          console.error('Failed to record payment for invoice:', paymentError);
          setQtyWarningMessage(getApiErrorMessage(paymentError) || 'Invoice saved, but payment could not be recorded.');
          setQtyWarningOpen(true);
        }
      }

      if (!markAsDispatchOrder && returnLines.length > 0 && savedInvoice?.id) {
        try {
          const hasDamagedReturns = returnLines.some((line) => line.is_damaged);
          const totalReturnQty = returnLines.reduce((sum, line) => sum + Number(line.quantity || 0), 0);
          await axios.post('/api/distribution/returns', {
            return_number: generateReturnNumber(),
            distribution_invoice_id: savedInvoice.id,
            customer_id: savedInvoice.customer_id ?? Number(customerId),
            returned_inventory_item_id: null,
            return_date: invoiceDate,
            total_quantity: totalReturnQty,
            total_amount: totalReturnValue,
            settlement_type: inlineReturnMode === 'deduct' ? 'bill_deduction' : 'item_exchange',
            settlement_amount: inlineReturnMode === 'deduct' ? totalReturnValue : 0,
            exchange_inventory_item_id: null,
            exchange_quantity: 0,
            return_lines: returnLines.map((line) => ({
              inventory_item_id: Number(line.inventory_item_id || 0) || null,
              item_code: String(line.item_code || ''),
              item_name: String(line.item_name || ''),
              quantity: Number(line.quantity || 0),
              unit_price: Number(line.unit_price || 0),
              amount: Number(line.amount || 0),
              is_damaged: Boolean(line.is_damaged),
            })),
            reason: inlineReturnMode === 'deduct' && hasDamagedReturns ? 'damaged_items' : null,
            status: 'approved',
            notes: composedNotes,
          }, { headers: { Authorization: `Bearer ${token}` } });
        } catch (returnError: unknown) {
          console.error('Failed to record inline return for invoice:', returnError);
        }
      }

      setShowModal(false);
      setCreateDocumentMode('invoice');
      setEditingInvoiceId(null);
      resetInvoiceForm();

      void fetchDeliveryOrders(effectiveLoadFilter || undefined);
      await fetchData();
      if (activeLoadId) {
        await fetchLoadItems(activeLoadId);
      }

      if (!isEditing && savedInvoice) {
        const currentInvoicePayments = savedPaymentEntries.filter((payment) => !payment.target_invoice_id);
        const paidAmount = Number(savedInvoice.paid_amount || 0) + currentInvoicePayments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
        const receiptInvoice: InvoiceRecord = {
          ...savedInvoice,
          paid_amount: paidAmount,
          status: paidAmount >= Number(savedInvoice.total || 0) ? 'paid' : paidAmount > 0 ? 'partial' : savedInvoice.status,
          payments: currentInvoicePayments.map((payment, index) => ({
            id: -(index + 1),
            payment_date: payment.date,
            cheque_date: payment.cheque_date,
            amount: payment.amount,
            payment_method: payment.method === 'bill_to_bill' ? 'cash' : payment.method,
            reference_no: payment.reference,
            bank_name: payment.bank_name,
            status: payment.method === 'bank_transfer' ? 'pending' : 'received',
          })),
        } as InvoiceRecord;
        openReceiptPreview(receiptInvoice);
      }
    } catch (error: unknown) {
      if (!isEditing && !toApiErrorLike(error).response) {
        // Network / connectivity issue on create -> queue for offline sync
        queueOfflineAndFinish();
      } else {
        setQtyWarningMessage(getApiErrorMessage(error) || (isEditing ? 'Failed to update invoice' : 'Failed to create invoice'));
        setQtyWarningOpen(true);
      }
    } finally {
      setSaving(false);
    }
  };

  const submitInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    const markAsDispatchOrder = editingInvoiceId === null && createDocumentMode === 'dispatch_order';

    // New invoice without a payment: confirm it should be saved as a credit bill.
    const isNewRegularInvoice = editingInvoiceId === null && !markAsDispatchOrder;
    if (isNewRegularInvoice && !addPayment && customerId && lines.length > 0) {
      setCreditConfirmOpen(true);
      return;
    }

    await submitInvoiceWithMode(markAsDispatchOrder);
  };

  const confirmSaveAsCredit = async () => {
    setCreditConfirmOpen(false);
    await submitInvoiceWithMode(false);
  };

  const goBackToAddPayment = () => {
    setCreditConfirmOpen(false);
    setAddPayment(true);
  };
  const handleReturnSuggestionClick = (item: Item) => {
    setReturnSelectedItemId(String(item.id));
    setReturnSearch(`${item.code} - ${item.name}`);
    const qty = Number(returnQtyInput || 0);
    if (qty > 0) {
      setReturnAmountInput((qty * Number(item.sell_price || 0)).toFixed(2));
    }
    setShowReturnSuggestions(false);
  };

  const addReturnLine = () => {
    const selected = items.find((item) => item.id === Number(returnSelectedItemId));
    const qty = Number(returnQtyInput);
    const enteredAmount = Number(returnAmountInput);

    if (!selected) {
      setQtyWarningMessage('Please select a return item from the list.');
      setQtyWarningOpen(true);
      return;
    }

    if (!qty || qty <= 0) {
      setQtyWarningMessage('Please enter a valid return quantity.');
      setQtyWarningOpen(true);
      return;
    }

    if (inlineReturnMode === 'exchange') {
      const activeLoadNumeric = Number(activeLoadId) || undefined;
      const matchingLoad = loadItems.find(
        (li) =>
          li.product_code === selected.code &&
          (!activeLoadNumeric || li.load_id === activeLoadNumeric)
      );

      if (!matchingLoad) {
        setQtyWarningMessage(
          `No load stock entry found for ${selected.code}. Select a load with this item before using exchange.`
        );
        setQtyWarningOpen(true);
        return;
      }

      const alreadyReservedForExchange = returnLines
        .filter((line) => line.item_code === selected.code)
        .reduce((sum, line) => sum + Number(line.quantity || 0), 0);

      const remainingFromLoad = Number(matchingLoad.qty) - alreadyReservedForExchange;
      if (qty > remainingFromLoad + 1e-9) {
        setQtyWarningMessage(
          `Exchange stock not enough for ${selected.code}. Available from load: ${remainingFromLoad.toFixed(2)} ${selected.unit}.`
        );
        setQtyWarningOpen(true);
        return;
      }
    }

    const normalizedAmount = enteredAmount > 0
      ? enteredAmount
      : qty * Number(selected.sell_price || 0);

    if (!normalizedAmount || normalizedAmount <= 0) {
      setQtyWarningMessage('Please enter a valid return amount.');
      setQtyWarningOpen(true);
      return;
    }

    setReturnLines((prev) => {
      const exists = prev.find((line) => line.inventory_item_id === selected.id);
      if (exists) {
        return prev.map((line) =>
          line.inventory_item_id === selected.id
            ? {
                ...line,
                quantity: line.quantity + qty,
                amount: line.amount + normalizedAmount,
                is_damaged: inlineReturnMode === 'deduct' ? (line.is_damaged || returnDamageInput) : line.is_damaged,
              }
            : line
        );
      }

      return [
        ...prev,
        {
          inventory_item_id: selected.id,
          item_code: selected.code,
          item_name: selected.name,
          unit: selected.unit,
          quantity: qty,
          unit_price: selected.sell_price,
          amount: normalizedAmount,
          is_damaged: inlineReturnMode === 'deduct' ? returnDamageInput : false,
        },
      ];
    });

    setReturnSelectedItemId('');
    setReturnSearch('');
    setReturnQtyInput('');
    setReturnAmountInput('');
    setReturnDamageInput(false);
    setShowReturnSuggestions(false);
  };

  const removeReturnLine = (id: number) => {
    setReturnLines((prev) => prev.filter((line) => line.inventory_item_id !== id));
  };

  useEffect(() => {
    if (inlineReturnMode !== 'exchange') return;
    setReturnDamageInput(false);
    setReturnLines((prev) => prev.map((line) => ({ ...line, is_damaged: false })));
  }, [inlineReturnMode]);

  const openReturnModal = (invoice: InvoiceRecord) => {
    setReturnInvoice(invoice);
    setReturnLineId('');
    setReturnQty('');
    setSettlementType('bill_deduction');
    setSettlementAmount('');
    setExchangeItemId('');
    setExchangeQty('');
    setReturnReason('');
    setReturnNotes('');
    setShowReturnModal(true);
  };

  const selectedReturnLine = returnInvoice?.items?.find((line) => line.id === Number(returnLineId));
  const computedReturnAmount = selectedReturnLine
    ? (Number(returnQty || 0) * Number(selectedReturnLine.unit_price || 0))
    : 0;

  const submitReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!returnInvoice || !selectedReturnLine) {
      setQtyWarningMessage('Please select an invoice item to return.');
      setQtyWarningOpen(true);
      return;
    }

    const qty = Number(returnQty);
    if (!qty || qty <= 0) {
      setQtyWarningMessage('Please enter a valid return quantity.');
      setQtyWarningOpen(true);
      return;
    }

    if (qty > Number(selectedReturnLine.quantity)) {
      setQtyWarningMessage('Return quantity cannot exceed invoiced quantity.');
      setQtyWarningOpen(true);
      return;
    }

    if (settlementType === 'item_exchange' && (!exchangeItemId || Number(exchangeQty) <= 0)) {
      setQtyWarningMessage('Select exchange item and quantity.');
      setQtyWarningOpen(true);
      return;
    }

    try {
      setReturnSaving(true);
      await axios.post('/api/distribution/returns', {
        return_number: `RET-${Date.now()}`,
        distribution_invoice_id: returnInvoice.id,
        customer_id: returnInvoice.customer_id,
        returned_inventory_item_id: selectedReturnLine.inventory_item_id,
        return_date: new Date().toISOString().split('T')[0],
        total_quantity: qty,
        total_amount: computedReturnAmount,
        settlement_type: settlementType,
        settlement_amount: Number(settlementAmount || computedReturnAmount || 0),
        exchange_inventory_item_id: settlementType === 'item_exchange' ? Number(exchangeItemId) : null,
        exchange_quantity: settlementType === 'item_exchange' ? Number(exchangeQty || 0) : 0,
        reason: returnReason || null,
        notes: returnNotes || null,
      }, { headers: { Authorization: `Bearer ${token}` } });

      setShowReturnModal(false);
      setReturnInvoice(null);
      fetchData();
    } catch (error: unknown) {
      setQtyWarningMessage(getApiErrorMessage(error) || 'Failed to process return');
      setQtyWarningOpen(true);
    } finally {
      setReturnSaving(false);
    }
  };

  if (loading && items.length === 0 && invoices.length === 0) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-emerald-50 via-teal-50 to-cyan-50 flex items-center justify-center">
        <PageSkeleton />
      </div>
    );
  }

  if (isSalesRefWithoutAllocatedRoute) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-emerald-50 via-teal-50 to-cyan-50 flex items-center justify-center px-4">
        <div className="max-w-xl w-full rounded-2xl border border-amber-200 bg-white/90 p-6 shadow-lg">
          <h1 className="text-lg font-semibold text-slate-900">Invoices Hidden For Security</h1>
          <p className="mt-2 text-sm text-slate-700">
            No allocated route was found for this sales ref account, so invoice access is blocked. Please contact admin to assign a route.
          </p>
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={() => router.push('/dashboard/distribution')}
              className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Back to Distribution
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-emerald-50 via-teal-50 to-cyan-50 distribution-invoices-page relative overflow-hidden">
      <div className="absolute inset-0 opacity-40 pointer-events-none">
        <div className="absolute -top-10 -left-16 w-72 h-72 bg-emerald-200/60 rounded-full blur-3xl"></div>
        <div className="absolute top-24 right-0 w-80 h-80 bg-teal-200/50 rounded-full blur-3xl"></div>
        <div className="absolute bottom-0 left-1/3 w-80 h-80 bg-cyan-200/50 rounded-full blur-3xl"></div>
      </div>

      <nav className="relative z-10 bg-white/80 backdrop-blur-md shadow-sm border-b border-white/60">
        <div className="w-full px-3 sm:px-4 lg:px-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-3 h-auto">
            <div className="flex items-center justify-between sm:justify-start gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 bg-gradient-to-r from-green-500 to-teal-500 rounded-lg flex items-center justify-center text-white text-lg">
                  🧾
                </div>
                <div>
                  <h1 className="text-base sm:text-lg font-semibold text-gray-900">Distribution Invoices</h1>
                  <p className="text-xs text-gray-500">Create and manage customer invoices</p>
                </div>
              </div>
            </div>
            <div className="flex justify-start sm:justify-end gap-2">
              {isWidgetVisible('distribution-invoices-nav-back-button') && <button
                onClick={() => router.push('/dashboard')}
                className="px-4 py-2 border border-gray-300 rounded-md text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors"
              >
                Back to Dashboard
              </button>}
            </div>
          </div>
        </div>
      </nav>

      <div className="relative z-10 w-full py-8 px-3 sm:px-4 lg:px-6">

        {isWidgetVisible('distribution-invoices-hero-card') && <div className="mb-8 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl md:text-4xl font-bold text-gray-900">
              Invoices <span className="bg-gradient-to-r from-emerald-600 to-cyan-600 bg-clip-text text-transparent">Control Hub</span>
            </h1>
            <p className="mt-2 text-sm sm:text-base md:text-lg text-gray-600">
              Create and track distribution invoices.
            </p>
            {assignedRouteIds.length > 0 && (
              <p className="mt-1 text-sm text-green-700 font-medium">Auto route filter enabled from allocated load.</p>
            )}
          </div>
          {isWidgetVisible('distribution-invoices-hero-action-buttons') && <div className="flex flex-col sm:flex-row gap-2 w-full md:w-auto">
            <button
              onClick={() => router.back()}
              className="px-4 py-2 border border-gray-300 rounded-md text-sm font-medium text-gray-700 hover:bg-gray-50 w-full sm:w-auto transition-colors"
            >
              Back
            </button>
            <button
              onClick={() => router.push('/dashboard/distribution')}
              className="px-4 py-2 border border-gray-300 rounded-md text-sm font-medium text-gray-700 hover:bg-gray-50 w-full sm:w-auto transition-colors"
            >
              Distribution Home
            </button>
            <button
              onClick={() => openCreate('invoice')}
              className="px-4 py-2 bg-gradient-to-r from-emerald-600 to-teal-600 border border-transparent rounded-md text-sm font-semibold text-white hover:from-emerald-700 hover:to-teal-700 w-full sm:w-auto shadow-lg shadow-emerald-200/50 transition-all"
            >
              Add Invoice
            </button>
            <button
              onClick={() => openCreate('dispatch_order')}
              className="px-4 py-2 bg-gradient-to-r from-cyan-600 to-blue-600 border border-transparent rounded-md text-sm font-semibold text-white hover:from-cyan-700 hover:to-blue-700 w-full sm:w-auto shadow-lg shadow-cyan-200/50 transition-all"
            >
              Add DO
            </button>
          </div>}
        </div>}

        {isWidgetVisible('distribution-invoices-filters-card') && <div className="mb-4 rounded-xl border border-white/70 bg-white/85 backdrop-blur-lg shadow-lg p-3 sm:p-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-gray-800">Advanced Search</h3>
            <div className="flex items-center gap-2"><button
              type="button"
              onClick={() => {
                setInvoiceSearch('');
                setInvoiceDateFilter('');
                setCustomerSearch('');
                if (isAdmin) setSelectedLoadFilter('');
              }}
              className="text-xs text-gray-600 hover:text-gray-800 underline"
            >
              Clear Filters
            </button></div>
          </div>

          <div className={`grid grid-cols-1 gap-3 sm:gap-4 items-end ${isAdmin ? 'md:grid-cols-4' : 'md:grid-cols-3'}`}>
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">Invoice ID / Number</label>
              <input
                type="text"
                value={invoiceSearch}
                onChange={(e) => setInvoiceSearch(e.target.value)}
                placeholder="e.g. 1024 or INV-202603"
                className="w-full rounded-md border border-gray-300 text-sm text-black px-2 py-2"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">Invoice Date</label>
              <input
                type="date"
                value={invoiceDateFilter}
                onChange={(e) => setInvoiceDateFilter(e.target.value)}
                className="w-full rounded-md border border-gray-300 text-sm text-black px-2 py-2"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">Customer Name</label>
              <input
                type="text"
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
                placeholder="Type customer shop name"
                className="w-full rounded-md border border-gray-300 text-sm text-black px-2 py-2"
              />
            </div>

            {isAdmin && (
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Filter By Load</label>
                <select
                  value={selectedLoadFilter}
                  onChange={(e) => setSelectedLoadFilter(e.target.value)}
                  className="w-full rounded-md border border-gray-300 text-sm text-black px-2 py-2"
                >
                  <option value="">All Loads</option>
                  {availableLoads.map((load) => (
                    <option key={load.id} value={String(load.id)}>
                      {load.load_number || `Load #${load.id}`} {load.load_date ? `(${formatLoadDate(load.load_date)})` : ''} {load.status ? `- ${load.status}` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="mt-2 text-xs text-gray-500">
            Showing {filteredInvoices.length} invoice(s)
          </div>
        </div>}

        {isWidgetVisible('distribution-invoices-delivery-orders-card') && <div className="mb-4 rounded-xl border border-white/70 bg-white/90 backdrop-blur-lg shadow-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-100 bg-gradient-to-r from-cyan-50 to-emerald-50 flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-gray-800">Delivery Orders By Load</h3>
              <p className="text-xs text-gray-500 mt-0.5">Dispatch Orders (DO) from Outlet POS and Distribution.</p>
            </div>
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">DO #</th>
                  <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Sale #</th>
                  <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Load</th>
                  <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Customer</th>
                  <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Date</th>
                  <th className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Amount</th>
                  <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Outlet</th>
                  <th className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Invoice</th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-200">
                {filteredDeliveryOrders.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-6 text-center text-sm text-gray-500">
                      No DO records found for the current filters.
                    </td>
                  </tr>
                ) : (
                  filteredDeliveryOrders.map((record) => (
                    <tr key={`${record.source}-${record.id}`} className="hover:bg-cyan-50/40 transition-colors">
                      <td className="px-4 py-2 text-sm font-semibold text-cyan-700">{record.do_number || '-'}</td>
                      <td className="px-4 py-2 text-sm text-gray-700">{record.sale_number}</td>
                      <td className="px-4 py-2 text-sm text-gray-700">{record.load_id ? `Load #${record.load_id}` : '-'}</td>
                      <td className="px-4 py-2 text-sm text-gray-700">{record.customer_name || 'Walk-in Customer'}</td>
                      <td className="px-4 py-2 text-sm text-gray-700">{record.sale_date ? new Date(record.sale_date).toLocaleDateString() : '-'}</td>
                      <td className="px-4 py-2 text-sm text-gray-700 text-right">{Number(record.total_amount || 0).toFixed(2)}</td>
                      <td className="px-4 py-2 text-sm text-gray-700">
                        {record.source === 'distribution_do' ? 'Distribution' : (record.outlet?.name || '-')}
                        {record.outlet?.code ? ` (${record.outlet.code})` : ''}
                      </td>
                      <td className="px-4 py-2 text-right">{renderDoInvoiceAction(record)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="md:hidden divide-y divide-gray-200">
            {filteredDeliveryOrders.length === 0 ? (
              <div className="px-4 py-6 text-center text-sm text-gray-500">
                No DO records found for the current filters.
              </div>
            ) : (
              filteredDeliveryOrders.map((record) => (
                <div key={`${record.source}-${record.id}`} className="space-y-1.5 px-4 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-cyan-700">{record.do_number || '-'}</p>
                    <p className="text-xs text-gray-500">{record.sale_date ? new Date(record.sale_date).toLocaleDateString() : '-'}</p>
                  </div>
                  <p className="text-xs text-gray-500">Sale: {record.sale_number}</p>
                  <p className="text-sm text-gray-700">{record.customer_name || 'Walk-in Customer'}</p>
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="text-gray-600">{record.load_id ? `Load #${record.load_id}` : '-'}</span>
                    <span className="font-semibold text-gray-900">{Number(record.total_amount || 0).toFixed(2)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-gray-500">
                      {record.source === 'distribution_do' ? 'Distribution' : (record.outlet?.name || '-')}
                      {record.outlet?.code ? ` (${record.outlet.code})` : ''}
                    </p>
                    {renderDoInvoiceAction(record)}
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="px-4 py-2 border-t border-gray-100 text-xs text-gray-500">
            Showing {filteredDeliveryOrders.length} DO record(s)
          </div>
        </div>}

        {isWidgetVisible('distribution-invoices-records-card') && <div className="rounded-xl border border-white/70 bg-white/90 backdrop-blur-lg shadow-xl overflow-hidden">
          <div className="hidden md:block overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200">
              {isWidgetVisible('distribution-invoices-records-table-headings') && <thead className="bg-gradient-to-r from-emerald-50 to-cyan-50">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Invoice</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Customer</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Invoice Date</th>
                  <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Total</th>
                  <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Outstanding</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Payment Method</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Status</th>
                  <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Actions</th>
                </tr>
              </thead>}
              <tbody className="bg-white divide-y divide-gray-200">
                {filteredInvoices.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-6 py-10 text-center text-sm text-gray-500">No invoices yet.</td>
                  </tr>
                ) : (
                  pagedInvoices.map((invoice) => (
                    <tr key={invoice.id} className="hover:bg-emerald-50/50 transition-colors">
                      <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">
                        <div className="flex items-center gap-2">
                          <span>{invoice.invoice_number}</span>
                          {invoice.is_dispatch_order && (
                            <span className="inline-flex items-center rounded-full border border-cyan-200 bg-cyan-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-cyan-700">
                              {invoice.dispatch_order_number || 'DO'}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-700">{invoice.customer?.shop_name || '-'}</td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-700">{new Date(invoice.invoice_date).toLocaleDateString()}</td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-700 text-right">{Number(invoice.total).toFixed(2)}</td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm font-semibold text-right text-amber-700">{getInvoiceDueBalance(invoice).toFixed(2)}</td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm">
                        <div className="flex flex-wrap gap-1">
                          {getInvoicePaymentMethods(invoice).map((method) => (
                            <span
                              key={method}
                              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold ${PAYMENT_METHOD_BADGE_STYLES[method] || 'border-gray-200 bg-gray-50 text-gray-700'}`}
                            >
                              {method}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-700">{invoice.status}</td>
                      <td className="px-6 py-4 whitespace-nowrap text-right text-sm">
                        {isWidgetVisible('distribution-invoices-row-action-buttons') && (
                        <div className="flex justify-end gap-2">
                          <button
                            onClick={() => startEditInvoice(invoice)}
                            className="text-green-700 hover:text-green-900 bg-green-50 hover:bg-green-100 px-3 py-1 rounded-md text-sm font-medium border border-green-200"
                          >
                            Edit
                          </button>
                          <button
                            onClick={() => openViewInvoice(invoice)}
                            className="text-gray-700 hover:text-gray-900 bg-gray-50 hover:bg-gray-100 px-3 py-1 rounded-md text-sm font-medium border border-gray-200"
                          >
                            View
                          </button>
                          <button
                            onClick={() => openReceiptPreview(invoice)}
                            className="text-blue-700 hover:text-blue-900 bg-blue-50 hover:bg-blue-100 px-3 py-1 rounded-md text-sm font-medium border border-blue-200"
                          >
                            POS Preview
                          </button>
                          <button
                            onClick={() => handleDeleteInvoice(invoice)}
                            className="text-red-600 hover:text-red-900 bg-red-50 hover:bg-red-100 px-3 py-1 rounded-md text-sm font-medium border border-red-200"
                          >
                            Delete
                          </button>
                        </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="md:hidden divide-y divide-gray-200">
            {filteredInvoices.length === 0 ? (
              <div className="px-6 py-10 text-center text-sm text-gray-500">No invoices yet.</div>
            ) : pagedInvoices.map((invoice) => (
              <div key={invoice.id} className="p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-semibold text-gray-900">{invoice.invoice_number}</p>
                    {invoice.is_dispatch_order && (
                      <span className="inline-flex items-center rounded-full border border-cyan-200 bg-cyan-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-cyan-700">
                        {invoice.dispatch_order_number || 'DO'}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    {getInvoicePaymentMethods(invoice).map((method) => (
                      <span
                        key={method}
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${PAYMENT_METHOD_BADGE_STYLES[method] || 'border-gray-200 bg-gray-50 text-gray-700'}`}
                      >
                        {method}
                      </span>
                    ))}
                    <span className="text-xs text-gray-600">{invoice.status}</span>
                  </div>
                </div>
                <p className="text-sm text-gray-700">{invoice.customer?.shop_name || '-'}</p>
                <p className="text-xs text-gray-500">{new Date(invoice.invoice_date).toLocaleDateString()}</p>
                <p className="text-sm font-medium text-gray-900">Total: {Number(invoice.total).toFixed(2)}</p>
                <p className="text-sm font-semibold text-amber-700">Outstanding: {getInvoiceDueBalance(invoice).toFixed(2)}</p>
                {isWidgetVisible('distribution-invoices-row-action-buttons') && (
                <div className="pt-1 flex flex-col sm:flex-row gap-2">
                  <button
                    onClick={() => startEditInvoice(invoice)}
                    className="flex-1 text-green-700 hover:text-green-900 bg-green-50 hover:bg-green-100 px-3 py-2 rounded-md text-sm font-medium border border-green-200"
                  >
                    Edit
                  </button>
                  <button
                    onClick={() => openViewInvoice(invoice)}
                    className="flex-1 text-gray-700 hover:text-gray-900 bg-gray-50 hover:bg-gray-100 px-3 py-2 rounded-md text-sm font-medium border border-gray-200"
                  >
                    View
                  </button>
                  <button
                    onClick={() => openReceiptPreview(invoice)}
                    className="flex-1 text-blue-700 hover:text-blue-900 bg-blue-50 hover:bg-blue-100 px-3 py-2 rounded-md text-sm font-medium border border-blue-200"
                  >
                    POS Preview
                  </button>
                  <button
                    onClick={() => handleDeleteInvoice(invoice)}
                    className="flex-1 text-red-600 hover:text-red-900 bg-red-50 hover:bg-red-100 px-3 py-2 rounded-md text-sm font-medium border border-red-200"
                  >
                    Delete
                  </button>
                </div>
                )}
              </div>
            ))}
          </div>

          {filteredInvoices.length > 0 && (
            <div className="px-4 py-3 border-t border-gray-100 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-gray-600">
              <div>
                {(() => {
                  const start = (currentPage - 1) * pageSize + 1;
                  const end = Math.min(filteredInvoices.length, currentPage * pageSize);
                  return `Showing ${start}–${end} of ${filteredInvoices.length} invoices`;
                })()}
              </div>
              <div className="inline-flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                  className="px-2.5 py-1 rounded-md border border-gray-300 bg-white text-xs font-medium disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-50"
                >
                  Previous
                </button>
                <span className="text-[11px] text-gray-500">
                  Page {currentPage} of {totalPages}
                </span>
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage === totalPages}
                  className="px-2.5 py-1 rounded-md border border-gray-300 bg-white text-xs font-medium disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-50"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>}
      </div>

      {isWidgetVisible('distribution-invoices-create-modal-pane') && showModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 px-2 py-3 backdrop-blur-sm md:items-center md:px-4">
          <div className="relative mx-auto flex h-[94vh] w-full max-w-[1600px] flex-col overflow-hidden rounded-3xl border border-white/70 bg-white/92 shadow-[0_35px_120px_-45px_rgba(16,185,129,0.6)] md:h-auto md:max-h-[94vh] md:w-[96vw]">
            <div className="flex items-start justify-between border-b border-slate-200/80 bg-gradient-to-r from-emerald-50/80 via-white to-cyan-50/70 px-4 pb-3 pt-4 backdrop-blur-sm md:px-6">
              {isWidgetVisible('distribution-invoices-create-modal-heading') && <div>
                <h3 className="text-base font-bold tracking-tight text-slate-900 sm:text-lg md:text-xl">
                  {editingInvoiceId
                    ? 'Edit Invoice'
                    : createDocumentMode === 'dispatch_order'
                      ? 'Create Dispatch Order (DO)'
                      : 'Create Invoice'}
                </h3>
                <p className="mt-0.5 text-xs text-slate-600 sm:text-sm">
                  {editingInvoiceId
                    ? 'Adjust delivered quantities and update this invoice. Use Update as DO when final delivered quantity changed.'
                    : createDocumentMode === 'dispatch_order'
                      ? 'Issue goods to a shop now and create the invoice later.'
                      : 'Select shop, add items, and optionally record payment in one flow.'}
                </p>
                {invoiceSourceDo && !editingInvoiceId ? (
                  <p className="mt-2 inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-cyan-200 bg-cyan-50 px-2.5 py-1.5 text-xs text-cyan-800">
                    <span className="rounded bg-cyan-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">From DO</span>
                    <strong>{invoiceSourceDo.doNumber}</strong>
                    <span>· Lines, prices and discounts come from the DO. Stock was issued with the DO; changing a qty only moves the difference.</span>
                  </p>
                ) : null}
              </div>}
              <button
                type="button"
                onClick={() => {
                  setShowModal(false);
                  setCreateDocumentMode('invoice');
                  resetInvoiceForm();
                }}
                className="ml-3 inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-500 transition hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            <div className="invoice-modal-scroll flex-1 overflow-y-auto overscroll-contain px-4 md:px-6 pb-4 md:pb-6">
              <form onSubmit={submitInvoice} className="space-y-6 pt-4">
                <section className="rounded-2xl border border-emerald-100 bg-gradient-to-br from-emerald-50/80 via-white to-cyan-50/50 p-3 shadow-sm sm:p-4">
                  <div className="mb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-semibold text-slate-900">Invoice details</h4>
                      <p className="text-xs text-slate-500">Basic information for this bill.</p>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-slate-600">
                      <span className="inline-flex h-2 w-2 rounded-full bg-green-500"></span>
                      <span>{assignedRouteIds.length > 0 ? `Auto route filter active (${assignedRouteIds.length} route${assignedRouteIds.length > 1 ? 's' : ''})` : 'No route filter'}</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-5 gap-3 sm:gap-4">
                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">Invoice Number</label>
                      <input
                        value={invoiceNumber}
                        onChange={(e) => setInvoiceNumber(e.target.value)}
                        required
                        className="w-full rounded-xl border border-emerald-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm transition focus:border-emerald-400 focus:outline-none focus:ring-4 focus:ring-emerald-100"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-xs font-medium text-gray-700 mb-1">Shop</label>
                      <div ref={customerPickerRef} className="relative">
                        <input
                          type="text"
                          value={customerPickerSearch}
                          onChange={(e) => {
                            const value = e.target.value;
                            setCustomerPickerSearch(value);
                            setCustomerId('');
                            if (!value.trim()) {
                              setCustomers([]);
                            }
                            setShowCustomerPicker(true);
                            setHighlightedCustomerIndex(-1);
                          }}
                          onFocus={() => {
                            setShowCustomerPicker(true);
                            setHighlightedCustomerIndex(-1);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'ArrowDown') {
                              e.preventDefault();
                              if (!showCustomerPicker) {
                                setShowCustomerPicker(true);
                              }
                              if (customerSuggestions.length > 0) {
                                setHighlightedCustomerIndex((prev) =>
                                  prev < customerSuggestions.length - 1 ? prev + 1 : 0
                                );
                              }
                              return;
                            }

                            if (e.key === 'ArrowUp') {
                              e.preventDefault();
                              if (!showCustomerPicker) {
                                setShowCustomerPicker(true);
                              }
                              if (customerSuggestions.length > 0) {
                                setHighlightedCustomerIndex((prev) =>
                                  prev > 0 ? prev - 1 : customerSuggestions.length - 1
                                );
                              }
                              return;
                            }

                            if (e.key === 'Enter') {
                              if (showCustomerPicker && customerSuggestions.length > 0) {
                                e.preventDefault();
                                const pickedIndex = highlightedCustomerIndex >= 0 ? highlightedCustomerIndex : 0;
                                const picked = customerSuggestions[pickedIndex];
                                if (picked) {
                                  setCustomerId(String(picked.id));
                                  setPickedCustomer(picked);
                                  setCustomerPickerSearch(`${picked.shop_name} (${picked.customer_code})`);
                                  setShowCustomerPicker(false);
                                  setHighlightedCustomerIndex(-1);
                                }
                              }
                              return;
                            }

                            if (e.key === 'Escape') {
                              setShowCustomerPicker(false);
                              setHighlightedCustomerIndex(-1);
                            }
                          }}
                          placeholder="Type shop name or customer code"
                          className="w-full rounded-xl border border-emerald-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm transition focus:border-emerald-400 focus:outline-none focus:ring-4 focus:ring-emerald-100"
                        />

                        {showCustomerPicker && customerSuggestions.length > 0 && (
                          <div className="absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-xl border border-emerald-100 bg-white shadow-xl">
                            {customerSuggestions.map((customer, index) => {
                              const isHighlighted = index === highlightedCustomerIndex;
                              const isSelected = selectedCustomer?.id === customer.id;
                              return (
                                <button
                                  key={customer.id}
                                  type="button"
                                  onMouseDown={(e) => {
                                    e.preventDefault();
                                    setCustomerId(String(customer.id));
                                    setPickedCustomer(customer);
                                    setCustomerPickerSearch(`${customer.shop_name} (${customer.customer_code})`);
                                    setShowCustomerPicker(false);
                                    setHighlightedCustomerIndex(-1);
                                  }}
                                  className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm ${
                                    isHighlighted
                                      ? 'bg-emerald-100 text-emerald-900'
                                      : isSelected
                                        ? 'bg-emerald-50 text-emerald-800'
                                        : 'text-slate-800 hover:bg-slate-50'
                                  }`}
                                >
                                  <span className="font-medium">{customer.shop_name}</span>
                                  <span className="text-xs text-slate-500">{customer.customer_code}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {showCustomerPicker && customerSuggestions.length === 0 && customerPickerSearch.trim() && (
                          <div className="absolute z-20 mt-1 w-full rounded-xl border border-emerald-100 bg-white px-3 py-2 text-sm text-slate-500 shadow-xl">
                            No matching shop found.
                          </div>
                        )}
                      </div>
                      {selectedCustomer && (
                        <p className="mt-1 text-xs text-gray-500">
                          Selected: {selectedCustomer.shop_name} ({selectedCustomer.customer_code})
                        </p>
                      )}
                      {customerOutstandingPreview && (
                        <div className={`mt-2 rounded-lg border px-2.5 py-2 text-xs ${customerOutstandingPreview.totalDue > 0 ? 'border-amber-200 bg-amber-50/70 text-amber-900' : 'border-emerald-200 bg-emerald-50/70 text-emerald-900'}`}>
                          <p className="font-semibold">
                            Outstanding Balance: {customerOutstandingPreview.totalDue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </p>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className={`rounded-full border px-2 py-0.5 ${customerOutstandingPreview.totalDue > 0 ? 'border-amber-300 bg-white text-amber-800' : 'border-emerald-300 bg-white text-emerald-800'}`}>
                              Due invoices: {customerOutstandingPreview.dueInvoices}
                            </span>
                            {customerOutstandingPreview.lastDueInvoiceNo && (
                              <span className={`rounded-full border px-2 py-0.5 ${customerOutstandingPreview.totalDue > 0 ? 'border-amber-300 bg-white text-amber-800' : 'border-emerald-300 bg-white text-emerald-800'}`}>
                                Latest due: {customerOutstandingPreview.lastDueInvoiceNo}
                              </span>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">Invoice Date</label>
                      <input
                        type="date"
                        value={invoiceDate}
                        onChange={(e) => setInvoiceDate(e.target.value)}
                        className="w-full rounded-xl border border-emerald-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm transition focus:border-emerald-400 focus:outline-none focus:ring-4 focus:ring-emerald-100"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">Due Date</label>
                      <input
                        type="date"
                        value={dueDate}
                        onChange={(e) => setDueDate(e.target.value)}
                        className="w-full rounded-xl border border-emerald-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm transition focus:border-emerald-400 focus:outline-none focus:ring-4 focus:ring-emerald-100"
                      />
                    </div>
                  </div>
                </section>

                <section className="space-y-4 rounded-2xl border border-cyan-100 bg-gradient-to-br from-white via-cyan-50/50 to-slate-50/70 p-3 shadow-sm sm:p-4">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <div>
                      <h4 className="text-sm font-semibold text-slate-900">Items</h4>
                      <p className="text-xs text-slate-500">Search stock, add quantity, then review the lines.</p>
                    </div>
                    <div className="hidden md:flex flex-col items-end rounded-xl border border-cyan-100 bg-white/80 px-3 py-2 text-xs text-slate-600">
                      <span>Subtotal: <span className="font-semibold text-slate-900">{subtotal.toFixed(2)}</span></span>
                      <span>Bill total (before returns): <span className="font-semibold text-slate-900">{invoiceTotalBeforeReturns.toFixed(2)}</span></span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:gap-4 md:grid-cols-12 md:items-end">
                    <div className="md:col-span-5">
                      <label className="block text-xs font-medium text-gray-700 mb-1">Item</label>
                      <div className="relative">
                        <input
                          type="text"
                          value={itemSearch}
                          onChange={(e) => {
                            setItemSearch(e.target.value);
                            setSelectedItemId('');
                            setSelectedLoadItemId('');
                            setShowItemDropdown(true);
                            setHighlightedItemIndex(-1);
                          }}
                          onFocus={() => {
                            setShowItemDropdown(true);
                            setHighlightedItemIndex(-1);
                          }}
                          onKeyDown={(e) => {
                            if (!showItemDropdown || filteredItems.length === 0) return;

                            if (e.key === 'ArrowDown') {
                              e.preventDefault();
                              setHighlightedItemIndex((prev) => (prev < filteredItems.length - 1 ? prev + 1 : 0));
                            } else if (e.key === 'ArrowUp') {
                              e.preventDefault();
                              setHighlightedItemIndex((prev) => (prev > 0 ? prev - 1 : filteredItems.length - 1));
                            } else if (e.key === 'Enter') {
                              e.preventDefault();
                              const targetIndex = highlightedItemIndex >= 0 ? highlightedItemIndex : 0;
                              const picked = filteredItems[targetIndex];
                              if (picked) {
                                setSelectedItemId(String(picked.inventory_item_id));
                                setSelectedLoadItemId(String(picked.load_item_id));
                                setItemSearch(`${picked.item_code} - ${picked.item_name} | ${picked.sell_price.toFixed(2)}`);
                                setShowItemDropdown(false);
                                setHighlightedItemIndex(-1);
                              }
                            } else if (e.key === 'Escape') {
                              setShowItemDropdown(false);
                              setHighlightedItemIndex(-1);
                            }
                          }}
                          placeholder="Type item code or name (from selected load)"
                          className="w-full rounded-xl border border-cyan-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm transition focus:border-cyan-400 focus:outline-none focus:ring-4 focus:ring-cyan-100"
                        />
                        {showItemDropdown && filteredItems.length > 0 && (
                          <div className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-cyan-100 bg-white shadow-xl">
                            {filteredItems.map((item, index) => {
                              return (
                                <button
                                  key={item.load_item_id}
                                  type="button"
                                  onClick={() => {
                                    setSelectedItemId(String(item.inventory_item_id));
                                    setSelectedLoadItemId(String(item.load_item_id));
                                    setItemSearch(`${item.item_code} - ${item.item_name} | ${item.sell_price.toFixed(2)}`);
                                    setShowItemDropdown(false);
                                    setHighlightedItemIndex(-1);
                                  }}
                                  className={`w-full text-left px-3 py-2 border-b last:border-b-0 ${
                                    highlightedItemIndex === index ? 'bg-cyan-100' : 'hover:bg-cyan-50'
                                  }`}
                                >
                                  <div className="text-sm font-medium text-slate-900">{item.item_code} - {item.item_name}</div>
                                  <div className="text-xs text-slate-500">
                                    {item.return_damaged_qty > 0
                                      ? `Load: ${item.load_qty.toFixed(2)} ${item.unit} | Return Damaged: ${item.return_damaged_qty.toFixed(2)} ${item.unit} | Price: ${item.sell_price.toFixed(2)}`
                                      : `Load: ${item.load_qty.toFixed(2)} ${item.unit} | Load Available: ${item.load_available_qty.toFixed(2)} ${item.unit} | Price: ${item.sell_price.toFixed(2)}`}
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        )}
                        {showItemDropdown && itemSearch.trim() && filteredItems.length === 0 && (
                          <div className="absolute z-20 mt-1 w-full rounded-xl border border-cyan-100 bg-white px-3 py-2 text-sm text-slate-500 shadow-xl">
                            {activeLoadId
                              ? 'No matching items found in this load.'
                              : 'Select a load first to search load items.'}
                          </div>
                        )}
                      </div>
                      {selectedItem && (
                        (() => {
                          const matchingLoad = loadItems.find(
                            (li) => String(li.id) === String(selectedLoadItemId)
                          );
                          const reservedQty = matchingLoad
                            ? lines
                                .filter((line) => line.source_load_item_id === matchingLoad.id)
                                .reduce((sum, line) => sum + Number(line.quantity || 0), 0)
                            : 0;
                          const priceFromLoad = matchingLoad && matchingLoad.sell_price > 0
                            ? matchingLoad.sell_price
                            : selectedItem.sell_price;

                          return (
                            <p className="mt-1 text-xs text-green-700">
                              Selected: {selectedItem.name}
                              {matchingLoad
                                ? ` | Load: ${Number(matchingLoad.loaded_qty ?? matchingLoad.qty).toFixed(2)} ${selectedItem.unit} | Available: ${Math.max(0, Number(matchingLoad.qty) - reservedQty).toFixed(2)} ${selectedItem.unit}`
                                : ''}
                              {` | Warehouse: ${selectedItem.current_stock} ${selectedItem.unit}`}
                              {` | Price: ${priceFromLoad.toFixed(2)}`}
                            </p>
                          );
                        })()
                      )}
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-xs font-medium text-gray-700 mb-1">Qty (Paid)</label>
                      <input
                        type="number"
                        step="0.01"
                        value={lineQty}
                        onChange={(e) => setLineQty(e.target.value)}
                        className="w-full rounded-xl border border-cyan-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm transition focus:border-cyan-400 focus:outline-none focus:ring-4 focus:ring-cyan-100"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-xs font-medium text-gray-700 mb-1">Free Qty</label>
                      <input
                        type="number"
                        step="0.01"
                        value={lineFreeQty}
                        onChange={(e) => setLineFreeQty(e.target.value)}
                        className="w-full rounded-xl border border-cyan-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm transition focus:border-cyan-400 focus:outline-none focus:ring-4 focus:ring-cyan-100"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-xs font-medium text-gray-700 mb-1">Item Discount</label>
                      <div className="flex gap-2">
                        <select
                          value={lineItemDiscountType}
                          onChange={(e) => setLineItemDiscountType(e.target.value as 'percentage' | 'amount')}
                          className="w-1/2 rounded-xl border border-cyan-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm transition focus:border-cyan-400 focus:outline-none focus:ring-4 focus:ring-cyan-100"
                        >
                          <option value="percentage">%</option>
                          <option value="amount">Amount</option>
                        </select>
                        <input
                          type="number"
                          min={0}
                          max={lineItemDiscountType === 'percentage' ? 100 : undefined}
                          step="0.01"
                          placeholder="0"
                          value={lineItemDiscount}
                          onChange={(e) => setLineItemDiscount(e.target.value)}
                          className="w-1/2 rounded-xl border border-cyan-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm transition focus:border-cyan-400 focus:outline-none focus:ring-4 focus:ring-cyan-100"
                        />
                      </div>
                      <p className="mt-1 text-[11px] text-slate-500">
                        {lineItemDiscountType === 'percentage'
                          ? 'Percentage discount on base unit price (0-100).'
                          : 'Fixed discount amount per paid unit.'}
                      </p>
                    </div>
                    <div className="md:col-span-1">
                      <button
                        type="button"
                        onClick={addLine}
                        className="w-full rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 px-3 py-2 text-sm font-semibold text-white shadow-lg shadow-cyan-200/70 transition hover:from-cyan-700 hover:to-blue-700"
                      >
                        Add Line
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1">Notes</label>
                    <textarea
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      className="w-full rounded-xl border border-cyan-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm transition focus:border-cyan-400 focus:outline-none focus:ring-4 focus:ring-cyan-100"
                      rows={2}
                    />
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-semibold uppercase tracking-[0.12em] text-emerald-700">Ref GPS</label>
                        <button
                          type="button"
                          onClick={() => captureGpsSnapshot('ref')}
                          disabled={capturingGpsTarget !== null}
                          className="rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-60"
                        >
                          {capturingGpsTarget === 'ref' ? 'Capturing...' : (refGpsSnapshot ? 'Recapture' : 'Capture GPS')}
                        </button>
                      </div>
                      <p className="mt-2 text-[11px] text-emerald-800 break-words">{formatGpsSnapshot(refGpsSnapshot)}</p>
                    </div>

                    <div className="rounded-xl border border-cyan-200 bg-cyan-50/40 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-semibold uppercase tracking-[0.12em] text-cyan-700">Billing GPS</label>
                        <button
                          type="button"
                          onClick={() => captureGpsSnapshot('billing')}
                          disabled={capturingGpsTarget !== null}
                          className="rounded-lg border border-cyan-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-cyan-700 transition hover:bg-cyan-100 disabled:opacity-60"
                        >
                          {capturingGpsTarget === 'billing' ? 'Capturing...' : (billingGpsSnapshot ? 'Recapture' : 'Capture GPS')}
                        </button>
                      </div>
                      <p className="mt-2 text-[11px] text-cyan-800 break-words">{formatGpsSnapshot(billingGpsSnapshot)}</p>
                    </div>
                  </div>

                  <div className="hidden overflow-x-auto rounded-xl border border-slate-200 md:block">
                    <table className="min-w-full divide-y divide-slate-200">
                      <thead className="bg-slate-100/80">
                        <tr>
                          <th className="px-4 py-2 text-left text-xs text-gray-500 uppercase">Item</th>
                          <th className="px-4 py-2 text-right text-xs text-gray-500 uppercase">Qty (Paid)</th>
                          <th className="px-4 py-2 text-right text-xs text-gray-500 uppercase">Free Qty</th>
                          <th className="px-4 py-2 text-right text-xs text-gray-500 uppercase">Amount</th>
                          <th className="px-4 py-2 text-right text-xs text-gray-500 uppercase">Discount</th>
                          <th className="px-4 py-2 text-right text-xs text-gray-500 uppercase">After Disc (Unit)</th>
                          <th className="px-4 py-2 text-right text-xs text-gray-500 uppercase">Line Total</th>
                          <th className="px-4 py-2 text-right text-xs text-gray-500 uppercase">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {lines.length === 0 ? (
                          <tr>
                            <td
                              colSpan={7}
                              className="px-4 py-8 text-center text-slate-500"
                            >
                              No lines added.
                            </td>
                          </tr>
                        ) : (
                          lines.map((line) => {
                            const freeQty = line.free_quantity || 0;
                            const paidQty =
                              typeof line.paid_quantity === 'number'
                                ? line.paid_quantity
                                : line.quantity - freeQty;
                            const baseUnitPrice = getLineBasePrice(line);
                            const discountPerUnit = line.item_discount || 0;
                            const amountBeforeDiscount = paidQty * baseUnitPrice;
                            const lineDiscountAmount = paidQty * discountPerUnit;
                            const lineTotal = paidQty * line.unit_price;
                            const isEditing = editingLineId === line.line_id;
                            return (
                              <tr key={line.line_id}>
                                <td className="px-4 py-2 text-sm text-gray-700">
                                  {line.item_name} ({line.item_code})
                                </td>
                                <td className="px-4 py-1 text-sm text-gray-700 text-right align-middle">
                                  {isEditing ? (
                                    <input
                                      type="number"
                                      step="0.01"
                                      value={paidQty}
                                      onChange={(e) =>
                                        updateLineQuantities(
                                          line.line_id,
                                          Number(e.target.value) || 0,
                                          freeQty
                                        )
                                      }
                                      className="w-24 rounded-md border border-gray-300 text-right text-sm text-black px-2 py-1"
                                    />
                                  ) : (
                                    <span>{paidQty.toFixed(2)} {line.unit}</span>
                                  )}
                                </td>
                                <td className="px-4 py-1 text-sm text-gray-700 text-right align-middle">
                                  {isEditing ? (
                                    <input
                                      type="number"
                                      step="0.01"
                                      value={freeQty}
                                      onChange={(e) =>
                                        updateLineQuantities(
                                          line.line_id,
                                          paidQty,
                                          Number(e.target.value) || 0
                                        )
                                      }
                                      className="w-24 rounded-md border border-gray-300 text-right text-sm text-black px-2 py-1"
                                    />
                                  ) : (
                                    <span>{freeQty.toFixed(2)} {line.unit}</span>
                                  )}
                                </td>
                                <td className="px-4 py-1 text-sm text-gray-700 text-right align-middle">
                                  <span>{amountBeforeDiscount.toFixed(2)}</span>
                                </td>
                                <td className="px-4 py-1 text-sm text-gray-700 text-right align-middle">
                                  {isEditing ? (
                                    <input
                                      type="number"
                                      step="0.01"
                                      value={discountPerUnit}
                                      onChange={(e) =>
                                        updateLineUnitPrice(
                                          line.line_id,
                                          Math.max(0, baseUnitPrice - (Number(e.target.value) || 0))
                                        )
                                      }
                                      className="w-24 rounded-md border border-gray-300 text-right text-sm text-black px-2 py-1"
                                    />
                                  ) : (
                                    <span>{lineDiscountAmount.toFixed(2)}</span>
                                  )}
                                </td>
                                <td className="px-4 py-1 text-sm text-gray-700 text-right align-middle">
                                  {isEditing ? (
                                    <input
                                      type="number"
                                      step="0.01"
                                      value={line.unit_price}
                                      onChange={(e) =>
                                        updateLineUnitPrice(
                                          line.line_id,
                                          Number(e.target.value) || 0
                                        )
                                      }
                                      className="w-24 rounded-md border border-gray-300 text-right text-sm text-black px-2 py-1"
                                    />
                                  ) : (
                                    <span>{line.unit_price.toFixed(2)}</span>
                                  )}
                                </td>
                                <td className="px-4 py-2 text-sm text-gray-700 text-right">
                                  {lineTotal.toFixed(2)}
                                </td>
                                <td className="px-4 py-2 text-right">
                                  <div className="flex justify-end gap-2">
                                    {isEditing ? (
                                      <button
                                        type="button"
                                        onClick={() => setEditingLineId(null)}
                                        className="px-2 py-1 text-xs rounded-md border border-gray-300 text-gray-700 hover:bg-gray-50"
                                      >
                                        Done
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setEditingLineId(line.line_id)}
                                        className="px-2 py-1 text-xs rounded-md border border-gray-300 text-gray-700 hover:bg-gray-50"
                                      >
                                        Edit
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => removeLine(line.line_id)}
                                      className="px-2 py-1 text-xs rounded-md border border-red-200 text-red-600 hover:bg-red-50"
                                    >
                                      Remove
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                      <tfoot className="bg-gray-50">
                        <tr>
                          <td
                            colSpan={6}
                            className="px-4 py-2 text-right text-sm font-semibold text-gray-700"
                          >
                            Discount
                          </td>
                          <td className="px-4 py-2 text-right text-sm font-semibold text-gray-700">
                            {totalDiscountPreview.toFixed(2)}
                          </td>
                          <td></td>
                        </tr>
                        <tr>
                          <td
                            colSpan={6}
                            className="px-4 py-2 text-right text-sm font-semibold text-gray-700"
                          >
                            Bill total (before returns)
                          </td>
                          <td className="px-4 py-2 text-right text-sm font-bold text-gray-900">
                            {invoiceTotalBeforeReturns.toFixed(2)}
                          </td>
                          <td></td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>

                  <div className="mt-3 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white md:hidden">
                {lines.length === 0 ? (
                  <div className="px-4 py-4 text-center text-sm text-gray-500">No lines added.</div>
                ) : (
                  lines.map((line) => {
                    const freeQty = line.free_quantity || 0;
                    const paidQty =
                      typeof line.paid_quantity === 'number'
                        ? line.paid_quantity
                        : line.quantity - freeQty;
                    const isEditing = editingLineId === line.line_id;
                    return (
                      <div
                        key={line.line_id}
                        className="px-4 py-3 text-sm text-gray-700 flex justify-between gap-3"
                      >
                        <div>
                          <div className="font-medium">{line.item_name}</div>
                          <div className="text-xs text-gray-500">{line.item_code}</div>
                          <div className="text-xs text-gray-500 mt-1">
                            Qty: {line.quantity.toFixed(2)} {line.unit}
                          </div>
                          {(() => {
                            const baseUnitPrice = getLineBasePrice(line);
                            const discountPerUnit = line.item_discount || 0;
                            const amountBeforeDiscount = paidQty * baseUnitPrice;
                            const lineDiscountAmount = paidQty * discountPerUnit;
                            const lineTotal = paidQty * line.unit_price;
                            return (
                            <div className="text-[11px] text-gray-500 mt-0.5">
                              {freeQty > 0 && <span>Free: {freeQty.toFixed(2)} {line.unit}</span>}
                              {freeQty > 0 && <span className="mx-1">·</span>}
                              <span>Amount: {amountBeforeDiscount.toFixed(2)}</span>
                              <span className="mx-1">·</span>
                              <span>Discount: {lineDiscountAmount.toFixed(2)}</span>
                              <span className="mx-1">·</span>
                              <span>After Disc: {line.unit_price.toFixed(2)}</span>
                              <span className="mx-1">·</span>
                              <span>Total: {lineTotal.toFixed(2)}</span>
                            </div>
                            );
                          })()}
                          {isEditing && (
                            <div className="mt-2 space-y-1 text-[11px] text-gray-700">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-gray-500">Qty (Paid)</span>
                                <input
                                  type="number"
                                  step="0.01"
                                  value={paidQty}
                                  onChange={(e) =>
                                    updateLineQuantities(
                                      line.line_id,
                                      Number(e.target.value) || 0,
                                      freeQty
                                    )
                                  }
                                  className="w-20 rounded-md border border-gray-300 text-right text-[11px] text-black px-1 py-0.5"
                                />
                              </div>
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-gray-500">Free Qty</span>
                                <input
                                  type="number"
                                  step="0.01"
                                  value={freeQty}
                                  onChange={(e) =>
                                    updateLineQuantities(
                                      line.line_id,
                                      paidQty,
                                      Number(e.target.value) || 0
                                    )
                                  }
                                  className="w-20 rounded-md border border-gray-300 text-right text-[11px] text-black px-1 py-0.5"
                                />
                              </div>
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-gray-500">Disc / Unit</span>
                                <input
                                  type="number"
                                  step="0.01"
                                  value={line.item_discount || 0}
                                  onChange={(e) =>
                                    updateLineUnitPrice(
                                      line.line_id,
                                      Math.max(0, getLineBasePrice(line) - (Number(e.target.value) || 0))
                                    )
                                  }
                                  className="w-20 rounded-md border border-gray-300 text-right text-[11px] text-black px-1 py-0.5"
                                />
                              </div>
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-gray-500">Unit Price</span>
                                <input
                                  type="number"
                                  step="0.01"
                                  value={line.unit_price}
                                  onChange={(e) =>
                                    updateLineUnitPrice(
                                      line.line_id,
                                      Number(e.target.value) || 0
                                    )
                                  }
                                  className="w-20 rounded-md border border-gray-300 text-right text-[11px] text-black px-1 py-0.5"
                                />
                              </div>
                            </div>
                          )}
                        </div>
                        <div className="text-right">
                          <div className="text-xs text-gray-500">Unit</div>
                          <div className="text-sm font-medium">{line.unit_price.toFixed(2)}</div>
                          <div className="text-xs text-gray-500 mt-1">Total</div>
                          <div className="text-sm font-semibold">
                            {(paidQty * line.unit_price).toFixed(2)}
                          </div>
                          <div className="mt-2 flex justify-end gap-2">
                            {isEditing ? (
                              <button
                                type="button"
                                onClick={() => setEditingLineId(null)}
                                className="px-2 py-1 text-[11px] rounded-md border border-gray-300 text-gray-700 hover:bg-gray-50"
                              >
                                Done
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setEditingLineId(line.line_id)}
                                className="px-2 py-1 text-[11px] rounded-md border border-gray-300 text-gray-700 hover:bg-gray-50"
                              >
                                Edit
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => removeLine(line.line_id)}
                              className="px-2 py-1 text-[11px] rounded-md border border-red-200 text-red-600 hover:bg-red-50"
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div className="px-4 py-2 bg-gray-50 flex justify-between text-sm font-semibold text-gray-700">
                  <span>Discount</span>
                  <span>{totalDiscountPreview.toFixed(2)}</span>
                </div>
                <div className="px-4 py-2 bg-gray-100 flex justify-between text-sm font-bold text-gray-900 rounded-b-lg">
                  <span>Bill total (before returns)</span>
                  <span>{invoiceTotalBeforeReturns.toFixed(2)}</span>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3 border-t border-dashed border-slate-300 pt-3 text-sm sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-gray-700 mb-1">Discount</label>
                  <div className="flex gap-2">
                    <select
                      value={discountType}
                      onChange={(e) => setDiscountType(e.target.value as 'amount' | 'percentage')}
                      className="w-1/2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm"
                    >
                      <option value="amount">Amount</option>
                      <option value="percentage">%</option>
                    </select>
                    <input
                      type="number"
                      step="0.01"
                      value={discountValue}
                      onChange={(e) => setDiscountValue(e.target.value)}
                      className="w-1/2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm"
                    />
                  </div>
                </div>
                <div className="flex sm:items-end justify-between sm:justify-end">
                  <div className="text-xs text-gray-600 text-right">
                    <div>
                      Discount value: <span className="font-semibold text-gray-900">{totalDiscountPreview.toFixed(2)}</span>
                    </div>
                    <div>
                      Bill total (before returns): <span className="font-semibold text-gray-900">{invoiceTotalBeforeReturns.toFixed(2)}</span>
                    </div>
                  </div>
                </div>
              </div>

            </section>

            {selectedCustomer && customerOutstandingPreview && (
              <section className="rounded-xl border border-amber-100 bg-gradient-to-r from-amber-50/70 to-white p-3 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
                  <div>
                    <p className="font-semibold text-slate-800">Customer Outstanding Preview</p>
                    <p className="text-slate-600">
                      {selectedCustomer.shop_name} ({selectedCustomer.customer_code})
                    </p>
                  </div>
                  <div className={`rounded-lg border px-3 py-2 ${customerOutstandingPreview.totalDue > 0 ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
                    <p>Outstanding: <span className="font-semibold">{customerOutstandingPreview.totalDue.toFixed(2)}</span></p>
                    <p>Due invoices: <span className="font-semibold">{customerOutstandingPreview.dueInvoices}</span></p>
                    {customerOutstandingPreview.lastDueInvoiceNo && (
                      <p>Latest due: <span className="font-semibold">{customerOutstandingPreview.lastDueInvoiceNo}</span></p>
                    )}
                  </div>
                </div>
              </section>
            )}

            {editingInvoiceId === null && createDocumentMode === 'dispatch_order' ? (
              <section className="mt-3 flex items-start gap-3 rounded-2xl border border-sky-200 bg-sky-50/80 p-4 text-sm text-sky-900 sm:mt-4">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-sky-600 text-xs font-bold text-white">i</span>
                <div>
                  <p className="font-semibold">Item returns and payments are recorded on the invoice</p>
                  <p className="mt-0.5 text-sky-800">
                    A Dispatch Order only issues the goods. Record returns and payments when you create the invoice for this DO.
                  </p>
                </div>
              </section>
            ) : null}

            {/* Returns + payments apply to invoices only; hidden while creating a Dispatch Order. */}
            <section className={`mt-3 rounded-2xl border border-amber-100 bg-gradient-to-br from-amber-50/70 via-white to-emerald-50/45 p-4 shadow-sm sm:mt-4 sm:p-5 ${editingInvoiceId === null && createDocumentMode === 'dispatch_order' ? 'hidden' : ''}`}>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-5">
                <div className="rounded-xl border border-amber-100 bg-white/90 p-4 shadow-sm sm:p-5">
                  <div className="mb-3 flex items-center justify-between">
                    <h4 className="text-sm font-semibold text-gray-800">Item Returns (Expired / Damaged)</h4>
                    <span className="text-xs text-gray-500">Optional</span>
                  </div>
                  <p className="mb-4 text-xs leading-relaxed text-gray-500">
                    Search products, enter return quantity, and we will calculate the value of expired or damaged items returned on this visit.
                  </p>

                  <div className="space-y-3">
                    <div className="mb-2 flex flex-col gap-3 text-[11px] text-gray-600 sm:flex-row sm:items-center sm:justify-between">
                      <div className="inline-flex rounded-full border border-amber-200 bg-white p-1.5">
                        <button
                          type="button"
                          onClick={() => setInlineReturnMode('deduct')}
                          className={`rounded-full border px-3.5 py-1.5 text-xs font-medium ${
                            inlineReturnMode === 'deduct'
                              ? 'border-green-600 bg-green-600 text-white'
                              : 'bg-transparent text-gray-700 border-transparent'
                          }`}
                        >
                          Deduct from invoice
                        </button>
                        <button
                          type="button"
                          onClick={() => setInlineReturnMode('exchange')}
                          className={`ml-1 rounded-full border px-3.5 py-1.5 text-xs font-medium ${
                            inlineReturnMode === 'exchange'
                              ? 'border-green-200 bg-emerald-50 text-green-700'
                              : 'bg-transparent text-gray-700 border-transparent'
                          }`}
                        >
                          Exchange only
                        </button>
                      </div>
                      <div className="text-right">
                        <span className="block">Return total: <span className="font-semibold text-gray-900">{totalReturnValue.toFixed(2)}</span></span>
                        <span className="block text-[10px] text-gray-500">
                          {inlineReturnMode === 'deduct'
                            ? 'Will reduce this invoice amount (amount field based).'
                            : 'For exchange only, invoice amount unchanged.'}
                        </span>
                      </div>
                    </div>
                    <div className={`grid grid-cols-1 gap-3 ${inlineReturnMode === 'deduct' ? 'sm:grid-cols-5' : 'sm:grid-cols-3'}`}>
                      <div className="sm:col-span-2">
                        <label className="mb-1.5 block h-4 whitespace-nowrap text-xs font-medium leading-4 text-gray-700">Return Item</label>
                        <div className="relative">
                          <input
                            type="text"
                            value={returnSearch}
                            onChange={(e) => {
                              const value = e.target.value;
                              setReturnSearch(value);
                              setReturnSelectedItemId('');
                              setShowReturnSuggestions(!!value.trim());
                            }}
                            onFocus={() => {
                              if (returnSearch.trim()) {
                                setShowReturnSuggestions(true);
                              }
                            }}
                            placeholder="Type item code or name"
                            className="w-full rounded-xl border border-amber-200 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm"
                          />
                          {showReturnSuggestions && returnSuggestionItems.length > 0 && (
                            <div className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-amber-100 bg-white shadow-xl">
                              {returnSuggestionItems.map((item) => (
                                <button
                                  key={item.id}
                                  type="button"
                                  onClick={() => handleReturnSuggestionClick(item)}
                                  className="w-full text-left px-3 py-2 border-b last:border-b-0 hover:bg-green-50"
                                >
                                  <div className="text-xs font-medium text-gray-900">{item.code} - {item.name}</div>
                                  <div className="text-[11px] text-gray-500">
                                    {inlineReturnMode === 'exchange'
                                      ? `Load Available: ${Number(exchangeLoadAvailableByCode.get(item.code) || 0).toFixed(2)} ${item.unit}`
                                      : `Stock: ${item.current_stock} ${item.unit}`}
                                  </div>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                      <div>
                        <label className="mb-1.5 block h-4 whitespace-nowrap text-xs font-medium leading-4 text-gray-700">Return Qty</label>
                        <input
                          type="number"
                          step="0.01"
                          value={returnQtyInput}
                          onChange={(e) => {
                            const value = e.target.value;
                            setReturnQtyInput(value);
                            const selected = items.find((item) => item.id === Number(returnSelectedItemId));
                            if (selected) {
                              const qty = Number(value || 0);
                              setReturnAmountInput(qty > 0 ? (qty * Number(selected.sell_price || 0)).toFixed(2) : '');
                            }
                          }}
                            className="w-full rounded-xl border border-amber-200 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm"
                          placeholder="0.00"
                        />
                      </div>
                      {inlineReturnMode === 'deduct' && (
                        <div>
                          <label className="mb-1.5 block h-4 whitespace-nowrap text-xs font-medium leading-4 text-gray-700">Amount</label>
                          <input
                            type="number"
                            step="0.01"
                            value={returnAmountInput}
                            onChange={(e) => setReturnAmountInput(e.target.value)}
                            className="w-full rounded-xl border border-amber-200 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm"
                            placeholder="0.00"
                          />
                        </div>
                      )}
                      {inlineReturnMode === 'deduct' && (
                        <div>
                          <label className="mb-1.5 block h-4 whitespace-nowrap text-xs font-medium leading-4 text-gray-700">Damage</label>
                          <div className="flex h-[44px] w-full items-center rounded-xl border border-amber-200 bg-white px-3.5 py-2.5 text-sm text-slate-800 shadow-sm">
                            <input
                              type="checkbox"
                              aria-label="Damage mark"
                              className="h-4 w-4 rounded border-amber-300 text-amber-600 focus:ring-2 focus:ring-amber-300"
                              checked={returnDamageInput}
                              onChange={(e) => setReturnDamageInput(e.target.checked)}
                            />
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        onClick={addReturnLine}
                        className="rounded-lg bg-gradient-to-r from-amber-500 to-orange-600 px-4 py-2 text-sm font-semibold text-white shadow-md shadow-amber-200/70 transition hover:from-amber-600 hover:to-orange-700"
                      >
                        Add Return
                      </button>
                    </div>

                    {returnLines.length > 0 && (
                      <div className="mt-3">
                        <div className="hidden overflow-hidden rounded-xl border border-slate-200 bg-white md:block">
                          <table className="min-w-full divide-y divide-slate-200">
                            <thead className="bg-slate-100/80">
                              <tr>
                                <th className="px-3 py-1 text-left text-[11px] font-medium text-gray-500 uppercase">Item</th>
                                <th className="px-3 py-1 text-right text-[11px] font-medium text-gray-500 uppercase">Qty</th>
                                <th className="px-3 py-1 text-right text-[11px] font-medium text-gray-500 uppercase">Rate</th>
                                <th className="px-3 py-1 text-right text-[11px] font-medium text-gray-500 uppercase">Amount</th>
                                {inlineReturnMode === 'deduct' && (
                                  <th className="px-3 py-1 text-center text-[11px] font-medium text-gray-500 uppercase">Damage</th>
                                )}
                                <th className="px-3 py-1 text-right text-[11px] font-medium text-gray-500 uppercase">Action</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 bg-white">
                              {returnLines.map((line) => {
                                const isEditing = editingReturnId === line.inventory_item_id;
                                return (
                                  <tr key={line.inventory_item_id}>
                                    <td className="px-3 py-1 text-[11px] text-gray-700">
                                      {line.item_name} ({line.item_code})
                                      {inlineReturnMode === 'exchange' && (
                                        <span className="ml-1 inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-emerald-700">
                                          Exchange
                                        </span>
                                      )}
                                    </td>
                                    <td className="px-3 py-1 text-[11px] text-gray-700 text-right align-middle">
                                      {isEditing ? (
                                        <input
                                          type="number"
                                          step="0.01"
                                          value={line.quantity}
                                          onChange={(e) =>
                                            updateReturnLine(
                                              line.inventory_item_id,
                                              { quantity: Number(e.target.value) || 0 }
                                            )
                                          }
                                          className="w-20 rounded-md border border-gray-300 text-right text-[11px] text-black px-1 py-0.5"
                                        />
                                      ) : (
                                        <span>{line.quantity.toFixed(2)}</span>
                                      )}
                                    </td>
                                    <td className="px-3 py-1 text-[11px] text-gray-700 text-right align-middle">
                                      {isEditing ? (
                                        <input
                                          type="number"
                                          step="0.01"
                                          value={line.unit_price}
                                          onChange={(e) =>
                                            updateReturnLine(
                                              line.inventory_item_id,
                                              { unit_price: Number(e.target.value) || 0 }
                                            )
                                          }
                                          className="w-20 rounded-md border border-gray-300 text-right text-[11px] text-black px-1 py-0.5"
                                        />
                                      ) : (
                                        <span>{line.unit_price.toFixed(2)}</span>
                                      )}
                                    </td>
                                    <td className="px-3 py-1 text-[11px] text-gray-700 text-right align-middle">
                                      {isEditing ? (
                                        <input
                                          type="number"
                                          step="0.01"
                                          value={line.amount}
                                          onChange={(e) =>
                                            updateReturnLine(
                                              line.inventory_item_id,
                                              { amount: Number(e.target.value) || 0 }
                                            )
                                          }
                                          className="w-20 rounded-md border border-gray-300 text-right text-[11px] text-black px-1 py-0.5"
                                        />
                                      ) : (
                                        <span>{line.amount.toFixed(2)}</span>
                                      )}
                                    </td>
                                    {inlineReturnMode === 'deduct' && (
                                      <td className="px-3 py-1 text-center align-middle">
                                        {isEditing ? (
                                          <input
                                            type="checkbox"
                                            checked={line.is_damaged}
                                            onChange={(e) =>
                                              updateReturnLine(
                                                line.inventory_item_id,
                                                { is_damaged: e.target.checked }
                                              )
                                            }
                                          />
                                        ) : (
                                          <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${line.is_damaged ? 'bg-red-100 text-red-700' : 'bg-slate-100 text-slate-600'}`}>
                                            {line.is_damaged ? 'Damaged' : 'Normal'}
                                          </span>
                                        )}
                                      </td>
                                    )}
                                    <td className="px-3 py-1 text-right">
                                      <div className="flex justify-end gap-1">
                                        {isEditing ? (
                                          <button
                                            type="button"
                                            onClick={() => setEditingReturnId(null)}
                                            className="px-2 py-0.5 text-[10px] rounded-md border border-gray-300 text-gray-700 hover:bg-gray-50"
                                          >
                                            Done
                                          </button>
                                        ) : (
                                          <button
                                            type="button"
                                            onClick={() => setEditingReturnId(line.inventory_item_id)}
                                            className="px-2 py-0.5 text-[10px] rounded-md border border-gray-300 text-gray-700 hover:bg-gray-50"
                                          >
                                            Edit
                                          </button>
                                        )}
                                        <button
                                          type="button"
                                          onClick={() => removeReturnLine(line.inventory_item_id)}
                                          className="px-2 py-0.5 text-[10px] rounded-md border border-red-200 text-red-600 hover:bg-red-50"
                                        >
                                          Remove
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                            <tfoot className="bg-gray-50">
                              <tr>
                                <td colSpan={inlineReturnMode === 'deduct' ? 4 : 3} className="px-3 py-1 text-right text-xs font-semibold text-gray-700">Total Return Value</td>
                                <td className="px-3 py-1 text-right text-xs font-bold text-gray-900">{totalReturnValue.toFixed(2)}</td>
                                <td></td>
                              </tr>
                            </tfoot>
                          </table>
                        </div>

                        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white md:hidden">
                          {returnLines.map((line) => {
                            const isEditing = editingReturnId === line.inventory_item_id;
                            return (
                              <div
                                key={line.inventory_item_id}
                                className="px-3 py-2 text-xs text-gray-700 flex justify-between gap-3"
                              >
                                <div className="flex-1">
                                  <div className="font-medium text-[11px]">
                                    {line.item_name}
                                    {inlineReturnMode === 'exchange' && (
                                      <span className="ml-1 inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-emerald-700">
                                        Exchange
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[10px] text-gray-500">{line.item_code}</div>
                                  {isEditing ? (
                                    <div className="mt-1">
                                      <label className="block text-[10px] text-gray-500 mb-0.5">Qty</label>
                                      <input
                                        type="number"
                                        step="0.01"
                                        value={line.quantity}
                                        onChange={(e) =>
                                          updateReturnLine(
                                            line.inventory_item_id,
                                            { quantity: Number(e.target.value) || 0 }
                                          )
                                        }
                                        className="w-full rounded-md border border-gray-300 text-right text-[11px] text-black px-2 py-1"
                                      />
                                    </div>
                                  ) : (
                                    <div className="text-[10px] text-gray-500 mt-1">
                                      Qty: <span className="font-medium text-gray-700">{line.quantity.toFixed(2)}</span>
                                    </div>
                                  )}
                                </div>
                                <div className="text-right">
                                  <div className="text-[10px] text-gray-500">Unit</div>
                                  {isEditing ? (
                                    <input
                                      type="number"
                                      step="0.01"
                                      value={line.unit_price}
                                      onChange={(e) =>
                                        updateReturnLine(
                                          line.inventory_item_id,
                                          { unit_price: Number(e.target.value) || 0 }
                                        )
                                      }
                                      className="w-20 rounded-md border border-gray-300 text-right text-[11px] text-black px-1 py-0.5"
                                    />
                                  ) : (
                                    <div className="text-[11px] font-medium">{line.unit_price.toFixed(2)}</div>
                                  )}
                                  <div className="text-[10px] text-gray-500 mt-1">Amount</div>
                                  {isEditing ? (
                                    <input
                                      type="number"
                                      step="0.01"
                                      value={line.amount}
                                      onChange={(e) =>
                                        updateReturnLine(
                                          line.inventory_item_id,
                                          { amount: Number(e.target.value) || 0 }
                                        )
                                      }
                                      className="w-20 rounded-md border border-gray-300 text-right text-[11px] text-black px-1 py-0.5"
                                    />
                                  ) : (
                                    <div className="text-[11px] font-semibold">{line.amount.toFixed(2)}</div>
                                  )}
                                  {inlineReturnMode === 'deduct' && (
                                    <div className="mt-1">
                                      {isEditing ? (
                                        <div className="inline-flex items-center">
                                          <input
                                            type="checkbox"
                                            aria-label="Mark return as damaged"
                                            className="h-4 w-4"
                                            checked={line.is_damaged}
                                            onChange={(e) =>
                                              updateReturnLine(
                                                line.inventory_item_id,
                                                { is_damaged: e.target.checked }
                                              )
                                            }
                                          />
                                        </div>
                                      ) : (
                                        <div className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${line.is_damaged ? 'bg-red-100 text-red-700' : 'bg-slate-100 text-slate-600'}`}>
                                          {line.is_damaged ? 'Damaged' : 'Normal'}
                                        </div>
                                      )}
                                    </div>
                                  )}
                                  <div className="text-[10px] text-gray-500 mt-1">Value</div>
                                  <div className="text-[11px] font-semibold">{line.amount.toFixed(2)}</div>
                                  <div className="mt-1 flex justify-end gap-1">
                                    {isEditing ? (
                                      <button
                                        type="button"
                                        onClick={() => setEditingReturnId(null)}
                                        className="px-2 py-0.5 text-[10px] rounded-md border border-gray-300 text-gray-700 hover:bg-gray-50"
                                      >
                                        Done
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setEditingReturnId(line.inventory_item_id)}
                                        className="px-2 py-0.5 text-[10px] rounded-md border border-gray-300 text-gray-700 hover:bg-gray-50"
                                      >
                                        Edit
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => removeReturnLine(line.inventory_item_id)}
                                      className="px-2 py-0.5 text-[10px] rounded-md border border-red-200 text-red-600 hover:bg-red-50"
                                    >
                                      Remove
                                    </button>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                          <div className="px-3 py-2 bg-gray-50 flex justify-between text-xs font-semibold text-gray-700 rounded-b-md">
                            <span>Total Return Value</span>
                            <span>{totalReturnValue.toFixed(2)}</span>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-emerald-100 bg-white/90 p-4">
                  <div className="flex items-center justify-between mb-2">
                    <h4 className="text-sm font-semibold text-gray-800">Payment Details</h4>
                    <label className="inline-flex items-center text-xs text-gray-600">
                      <input
                        type="checkbox"
                        className="mr-2 rounded border-gray-300"
                        checked={addPayment}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setAddPayment(checked);
                          if (checked) {
                            if (paymentMethod !== 'bill_to_bill') {
                              setPaymentAmount(invoiceFinalTotal.toFixed(2));
                              setOutstandingPaymentAmount('');
                            }
                            setPaymentDate(invoiceDate);
                            setPaymentChequeDate(invoiceDate);
                          }
                        }}
                      />
                      Add payment now
                    </label>
                  </div>
                  <p className="text-xs text-gray-500 mb-2">
                    Record cheque, cash, or bank transfer details together with this invoice.
                  </p>

                  {addPayment && (
                    <div className="space-y-2">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="block text-xs font-medium text-gray-700 mb-1">Method</label>
                          <select
                            value={paymentMethod}
                            onChange={(e) => {
                              const nextMethod = e.target.value as 'cash' | 'check' | 'bank_transfer' | 'bill_to_bill';
                              setPaymentMethod(nextMethod);
                              if (nextMethod === 'bill_to_bill') {
                                setPaymentAmount('');
                                setBillToBillPaidAmount('');
                                setOutstandingPaymentAmount('');
                              } else if (addPayment) {
                                setPaymentAmount(invoiceFinalTotal.toFixed(2));
                              }
                              if (nextMethod === 'bank_transfer') {
                                if (!paymentCompanyBankAccountId && paymentCompanyBankAccounts.length > 0) {
                                  setPaymentCompanyBankAccountId(String(paymentCompanyBankAccounts[0].id));
                                }
                              } else {
                                setPaymentCompanyBankAccountId('');
                              }
                              if (nextMethod !== 'check') {
                                setPaymentChequeDate('');
                              } else if (!paymentChequeDate) {
                                setPaymentChequeDate(paymentDate || invoiceDate);
                              }
                            }}
                            className="w-full rounded-xl border border-emerald-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm"
                          >
                            <option value="cash">Cash</option>
                            <option value="check">Cheque</option>
                            <option value="bank_transfer">Bank Transfer</option>
                            <option value="bill_to_bill">Bill To Bill</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-gray-700 mb-1">Payment Date</label>
                          <input
                            type="date"
                            value={paymentDate}
                            onChange={(e) => setPaymentDate(e.target.value)}
                            className="w-full rounded-xl border border-emerald-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm"
                            required={addPayment}
                          />
                        </div>
                        {paymentMethod === 'check' && (
                          <div>
                            <label className="block text-xs font-medium text-gray-700 mb-1">Cheque Date</label>
                            <input
                              type="date"
                              value={paymentChequeDate}
                              onChange={(e) => setPaymentChequeDate(e.target.value)}
                              className="w-full rounded-xl border border-emerald-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm"
                              required={addPayment}
                            />
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {paymentMethod === 'bill_to_bill' ? (
                          <div>
                            <label className="block text-xs font-medium text-gray-700 mb-1">Paid Amount</label>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={billToBillPaidAmount}
                              onChange={(e) => setBillToBillPaidAmount(e.target.value)}
                              className="w-full rounded-xl border border-emerald-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm"
                              placeholder="0.00"
                            />
                            <p className="mt-1 text-[11px] text-emerald-700">
                              Enter total paid now. It is auto-applied to previous due first, then this invoice.
                            </p>
                            <div className="mt-2 rounded-lg border border-emerald-100 bg-emerald-50/60 p-2 text-[11px] text-emerald-900">
                              <p>
                                Previous due ({billToBillTargetInvoice?.invoice_number || 'No due invoice'}):
                                <span className="font-semibold"> {billToBillPreviousDue.toFixed(2)}</span>
                              </p>
                              <p>
                                Applied to previous due:
                                <span className="font-semibold"> {billToBillPreviousSettlementAmount.toFixed(2)}</span>
                              </p>
                              <p>
                                Applied to this invoice:
                                <span className="font-semibold"> {billToBillCurrentInvoicePaidAmount.toFixed(2)}</span>
                              </p>
                              <p>
                                New invoice outstanding:
                                <span className="font-semibold"> {billToBillCurrentInvoiceOutstanding.toFixed(2)}</span>
                              </p>
                              {billToBillOverPaymentAmount > 0 && (
                                <p className="font-semibold text-amber-700">Excess entered: {billToBillOverPaymentAmount.toFixed(2)}</p>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div>
                            <label className="block text-xs font-medium text-gray-700 mb-1">Amount</label>
                            <input
                              type="number"
                              step="0.01"
                              value={paymentAmount}
                              onChange={(e) => setPaymentAmount(e.target.value)}
                              className="w-full rounded-xl border border-emerald-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm"
                              required={addPayment}
                            />
                          </div>
                        )}
                        <div>
                          <label className="block text-xs font-medium text-gray-700 mb-1">Reference / Cheque No.</label>
                          <input
                            type="text"
                            value={paymentReference}
                            onChange={(e) => setPaymentReference(e.target.value)}
                            className="w-full rounded-xl border border-emerald-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm"
                            placeholder={
                              paymentMethod === 'check'
                                ? 'Cheque number'
                                : paymentMethod === 'bill_to_bill'
                                  ? 'Adjustment reference'
                                  : 'Bank reference no.'
                            }
                          />
                        </div>
                      </div>

                      {paymentMethod !== 'bill_to_bill' && outstandingInvoiceCandidate && outstandingInvoiceDue > 0 && (
                        <div>
                          <label className="block text-xs font-medium text-gray-700 mb-1">Outstanding Payment (optional)</label>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={outstandingPaymentAmount}
                            onChange={(e) => setOutstandingPaymentAmount(e.target.value)}
                            className="w-full rounded-xl border border-emerald-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm"
                            placeholder="0.00"
                          />
                          <p className="mt-1 text-[11px] text-emerald-700">
                            {`Settles outstanding invoice ${outstandingInvoiceCandidate.invoice_number || `#${outstandingInvoiceCandidate.id}`} (due ${outstandingInvoiceDue.toFixed(2)}).`}
                          </p>
                        </div>
                      )}

                      {paymentMethod === 'bank_transfer' ? (
                        <div>
                          <label className="block text-xs font-medium text-gray-700 mb-1">Company Bank Account</label>
                          <select
                            value={paymentCompanyBankAccountId}
                            onChange={(e) => setPaymentCompanyBankAccountId(e.target.value)}
                            className="w-full rounded-xl border border-emerald-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm"
                          >
                            <option value="">Select bank account</option>
                            {paymentCompanyBankAccounts.map((account) => {
                              const bankName = String(account.bank_name || 'Bank Account').trim();
                              const branch = String(account.branch || '').trim();
                              const accountNo = String(account.account_no || '').trim();
                              return (
                                <option key={account.id} value={String(account.id)}>
                                  {bankName}{branch ? ` - ${branch}` : ''}{accountNo ? ` (A/C: ${accountNo})` : ''}
                                </option>
                              );
                            })}
                          </select>
                          {paymentCompanyBankAccounts.length === 0 && (
                            <p className="mt-1 text-[11px] text-amber-700">No company bank accounts found. Please add one in Main Account.</p>
                          )}
                        </div>
                      ) : (
                        <div>
                          <label className="block text-xs font-medium text-gray-700 mb-1">Bank Name (optional)</label>
                          <input
                            type="text"
                            value={paymentBankName}
                            onChange={(e) => setPaymentBankName(e.target.value)}
                            className="w-full rounded-xl border border-emerald-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm"
                            placeholder="Bank / Branch"
                          />
                        </div>
                      )}

                      {paymentMethod === 'check' && (
                        <div className="rounded-lg border border-cyan-100 bg-cyan-50/40 p-3 space-y-2">
                          <div className="flex items-center justify-between">
                            <p className="text-xs font-semibold text-cyan-800">
                              Cheque 1{paymentCheques.length > 0 ? ` + ${paymentCheques.length} additional` : ''}
                            </p>
                            <button
                              type="button"
                              onClick={() => setPaymentCheques((prev) => [
                                ...prev,
                                {
                                  amount: '',
                                  chequeDate: paymentChequeDate || paymentDate || invoiceDate,
                                  reference: '',
                                  bankName: '',
                                },
                              ])}
                              className="rounded-md border border-cyan-300 bg-white px-2.5 py-1 text-xs font-semibold text-cyan-700 hover:bg-cyan-50"
                            >
                              + Add another cheque
                            </button>
                          </div>
                          {paymentCheques.map((cheque, index) => (
                            <div key={`cheque-${index}`} className="grid grid-cols-1 gap-2 sm:grid-cols-5">
                              <input
                                type="number"
                                min="0.01"
                                step="0.01"
                                value={cheque.amount}
                                onChange={(e) => setPaymentCheques((prev) => prev.map((row, rowIndex) => rowIndex === index ? { ...row, amount: e.target.value } : row))}
                                placeholder={`Cheque ${index + 2} amount`}
                                className="rounded-xl border border-emerald-200 bg-white px-3 py-2 text-sm text-slate-900"
                              />
                              <input
                                type="date"
                                value={cheque.chequeDate}
                                onChange={(e) => setPaymentCheques((prev) => prev.map((row, rowIndex) => rowIndex === index ? { ...row, chequeDate: e.target.value } : row))}
                                className="rounded-xl border border-emerald-200 bg-white px-3 py-2 text-sm text-slate-900"
                              />
                              <input
                                type="text"
                                value={cheque.reference}
                                onChange={(e) => setPaymentCheques((prev) => prev.map((row, rowIndex) => rowIndex === index ? { ...row, reference: e.target.value } : row))}
                                placeholder="Cheque number"
                                className="rounded-xl border border-emerald-200 bg-white px-3 py-2 text-sm text-slate-900"
                              />
                              <input
                                type="text"
                                value={cheque.bankName}
                                onChange={(e) => setPaymentCheques((prev) => prev.map((row, rowIndex) => rowIndex === index ? { ...row, bankName: e.target.value } : row))}
                                placeholder="Bank / Branch"
                                className="rounded-xl border border-emerald-200 bg-white px-3 py-2 text-sm text-slate-900"
                              />
                              <button
                                type="button"
                                onClick={() => setPaymentCheques((prev) => prev.filter((_, rowIndex) => rowIndex !== index))}
                                className="rounded-xl border border-rose-200 bg-white px-3 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50"
                              >
                                Remove
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </section>

                <div className="sticky bottom-0 left-0 right-0 mt-1 border-t border-slate-200 bg-white/95 pt-3 backdrop-blur">
                  <div className="mb-3 flex items-center justify-between gap-3 rounded-2xl border border-emerald-100 bg-gradient-to-r from-emerald-50/85 via-white to-cyan-50/70 px-4 py-3 text-sm shadow-[0_14px_40px_-28px_rgba(16,185,129,0.55)]">
                    <div className="flex flex-col">
                      <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Grand Total</span>
                      <span className="text-xl font-extrabold tracking-tight text-slate-900">{invoiceFinalTotal.toFixed(2)}</span>
                    </div>
                    <div className="hidden items-center gap-2 sm:flex">
                      <span className="inline-flex items-center rounded-full border border-cyan-200 bg-cyan-50 px-3 py-1 text-xs font-semibold text-cyan-700">
                        Lines: {lines.length}
                      </span>
                      <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700">
                        Returns: {totalReturnValue.toFixed(2)}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-col sm:flex-row justify-end gap-2 pb-2">
                    <button
                      type="button"
                      onClick={() => {
                        setShowModal(false);
                        setCreateDocumentMode('invoice');
                        resetInvoiceForm();
                      }}
                      className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 sm:w-auto"
                    >
                      Cancel
                    </button>
                    <button
                      id="create-invoice-submit-button"
                      type="submit"
                      disabled={saving}
                      className="w-full rounded-xl border border-transparent bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-emerald-200/70 transition hover:from-emerald-700 hover:to-teal-700 disabled:opacity-50 sm:w-auto"
                    >
                      {saving
                        ? 'Saving…'
                        : editingInvoiceId !== null
                          ? 'Update Invoice'
                          : createDocumentMode === 'dispatch_order'
                            ? 'Create DO'
                            : 'Create Invoice'}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {qtyWarningOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-lg shadow-xl max-w-sm w-11/12 p-4 border border-red-100">
            <h4 className="text-sm font-semibold text-red-700 mb-2">Notice</h4>
            <p className="text-sm text-gray-700 whitespace-pre-line">{qtyWarningMessage}</p>
            <div className="mt-4 flex justify-end gap-2">
              {qtyWarningMessage === 'Capture Ref GPS before creating the invoice to enable location tracking.' && (
                <button
                  type="button"
                  onClick={() => {
                    setBypassRefGpsCheckOnce(true);
                    setQtyWarningOpen(false);
                    setTimeout(() => {
                      const submitButton = document.getElementById('create-invoice-submit-button');
                      if (submitButton instanceof HTMLButtonElement) {
                        submitButton.click();
                      }
                    }, 0);
                  }}
                  className="px-4 py-2 text-sm font-medium rounded-md bg-emerald-600 text-white hover:bg-emerald-700"
                >
                  Continue
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setBypassRefGpsCheckOnce(false);
                  setQtyWarningOpen(false);
                }}
                className="px-4 py-2 text-sm font-medium rounded-md bg-red-600 text-white hover:bg-red-700"
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}

      {creditConfirmOpen && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/50 px-3"
          role="dialog"
          aria-modal="true"
          aria-labelledby="credit-confirm-title"
          onKeyDown={(e) => {
            if (e.key === 'Escape') setCreditConfirmOpen(false);
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-amber-100 bg-white p-6 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-lg font-bold text-amber-700">
                !
              </div>
              <div>
                <h4 id="credit-confirm-title" className="text-base font-semibold text-slate-900">
                  Save as a credit bill?
                </h4>
                <p className="mt-1 text-sm text-slate-600">
                  No payment has been added to this invoice. If you continue, the full amount will be recorded as
                  outstanding for the customer and can be collected later.
                </p>
              </div>
            </div>

            <div className="mt-4 space-y-1 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm">
              <div className="flex justify-between gap-3 text-slate-700">
                <span>Customer</span>
                <span className="text-right font-semibold text-slate-900">
                  {customers.find((c) => c.id === Number(customerId))?.shop_name || '-'}
                </span>
              </div>
              <div className="flex justify-between gap-3 text-slate-700">
                <span>Invoice</span>
                <span className="font-semibold text-slate-900">{invoiceNumber}</span>
              </div>
              <div className="flex justify-between gap-3 border-t border-dashed border-amber-200 pt-1 text-slate-700">
                <span>Credit amount (outstanding)</span>
                <span className="font-bold text-amber-800">{invoiceFinalTotal.toFixed(2)}</span>
              </div>
            </div>

            <p className="mt-4 text-sm font-medium text-slate-800">Do you agree to save this invoice as a credit bill?</p>

            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={goBackToAddPayment}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
              >
                No, add payment
              </button>
              <button
                type="button"
                autoFocus
                onClick={confirmSaveAsCredit}
                disabled={saving}
                className="rounded-xl border border-transparent bg-gradient-to-r from-amber-500 to-orange-600 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-amber-200/70 hover:from-amber-600 hover:to-orange-700 disabled:opacity-50"
              >
                Yes, save as credit bill
              </button>
            </div>
          </div>
        </div>
      )}

      {isWidgetVisible('distribution-invoices-delete-modal-pane') && deleteConfirmInvoice && (
        <div className="fixed inset-0 z-[65] flex items-center justify-center bg-black/40 px-3">
          <div className="w-full max-w-md rounded-2xl border border-rose-100 bg-white p-5 shadow-2xl">
            {isWidgetVisible('distribution-invoices-delete-modal-heading') && <><h4 className="text-base font-semibold text-slate-900">Confirm Delete</h4>
            <p className="mt-2 text-sm text-slate-600">
              Delete invoice {deleteConfirmInvoice.invoice_number}? This action cannot be undone.
            </p></>}
            {isWidgetVisible('distribution-invoices-delete-modal-action-buttons') && <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmInvoice(null)}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteInvoice}
                className="rounded-xl border border-transparent bg-gradient-to-r from-rose-600 to-red-600 px-4 py-2 text-sm font-semibold text-white hover:from-rose-700 hover:to-red-700"
              >
                Delete Invoice
              </button>
            </div>}
          </div>
        </div>
      )}

      {showReturnModal && returnInvoice && (
        <div className="fixed inset-0 bg-gray-600 bg-opacity-50 overflow-y-auto h-full w-full z-50">
          <div className="relative top-10 mx-auto p-5 border w-11/12 max-w-3xl shadow-lg rounded-md bg-white">
            <h3 className="text-lg font-medium text-gray-900 mb-4">Return Item - {returnInvoice.invoice_number}</h3>

            <form onSubmit={submitReturn} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Invoice Item</label>
                  <select
                    value={returnLineId}
                    onChange={(e) => {
                      setReturnLineId(e.target.value);
                      setReturnQty('');
                      setSettlementAmount('');
                    }}
                    className="w-full rounded-md border border-gray-300 text-black"
                    required
                  >
                    <option value="">Select Item</option>
                    {(returnInvoice.items || []).map((line) => (
                      <option key={line.id} value={line.id}>{line.item_code} - {line.item_name} ({Number(line.quantity).toFixed(2)} {line.unit || ''})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Return Qty</label>
                  <input
                    type="number"
                    step="0.01"
                    value={returnQty}
                    onChange={(e) => {
                      setReturnQty(e.target.value);
                      if (selectedReturnLine) {
                        const amount = Number(e.target.value || 0) * Number(selectedReturnLine.unit_price || 0);
                        setSettlementAmount(amount > 0 ? amount.toFixed(2) : '');
                      }
                    }}
                    className="w-full rounded-md border border-gray-300 text-black"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Settlement Type</label>
                  <select
                    value={settlementType}
                    onChange={(e) => setSettlementType(e.target.value as 'bill_deduction' | 'cash_refund' | 'item_exchange')}
                    className="w-full rounded-md border border-gray-300 text-black"
                  >
                    <option value="bill_deduction">Deduct Bill Amount</option>
                    <option value="cash_refund">Return Cash</option>
                    <option value="item_exchange">Give Items (Exchange)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Settlement Amount</label>
                  <input
                    type="number"
                    step="0.01"
                    value={settlementAmount}
                    onChange={(e) => setSettlementAmount(e.target.value)}
                    className="w-full rounded-md border border-gray-300 text-black"
                  />
                </div>
              </div>

              {settlementType === 'item_exchange' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Exchange Item</label>
                    <select
                      value={exchangeItemId}
                      onChange={(e) => setExchangeItemId(e.target.value)}
                      className="w-full rounded-md border-gray-300 text-black"
                      required
                    >
                      <option value="">Select Exchange Item</option>
                      {items.map((item) => (
                        <option key={item.id} value={item.id}>{item.code} - {item.name} ({item.current_stock} {item.unit})</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Exchange Qty</label>
                    <input
                      type="number"
                      step="0.01"
                      value={exchangeQty}
                      onChange={(e) => setExchangeQty(e.target.value)}
                      className="w-full rounded-md border-gray-300 text-black"
                      required
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Reason</label>
                  <input
                    type="text"
                    value={returnReason}
                    onChange={(e) => setReturnReason(e.target.value)}
                    className="w-full rounded-md border border-gray-300 text-black"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Notes</label>
                  <input
                    type="text"
                    value={returnNotes}
                    onChange={(e) => setReturnNotes(e.target.value)}
                    className="w-full rounded-md border border-gray-300 text-black"
                  />
                </div>
              </div>

              <div className="bg-gray-50 rounded-md p-3 text-sm text-gray-700">
                Return Amount: <span className="font-semibold">{computedReturnAmount.toFixed(2)}</span>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowReturnModal(false);
                    setReturnInvoice(null);
                  }}
                  className="px-4 py-2 border border-gray-300 rounded-md text-sm font-medium text-gray-700 hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={returnSaving}
                  className="px-4 py-2 bg-green-600 border border-transparent rounded-md text-sm font-medium text-white hover:bg-green-700 disabled:opacity-50"
                >
                  {returnSaving ? 'Processing...' : 'Process Return'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {viewInvoice && (
        <div className="fixed inset-0 z-[55] flex items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="bg-white/95 rounded-2xl shadow-2xl max-w-2xl w-11/12 md:w-[680px] max-h-[90vh] overflow-hidden flex flex-col border border-white/70">
            <div className="flex items-start justify-between px-4 py-3 border-b border-gray-100 bg-gradient-to-r from-emerald-50 to-cyan-50">
              <div>
                <h3 className="text-base font-semibold text-gray-900">Invoice {viewInvoice.invoice_number}</h3>
                <p className="text-xs text-gray-500">
                  {viewInvoice.customer?.shop_name || 'Unknown customer'}
                  {viewInvoice.customer?.customer_code ? ` (${viewInvoice.customer.customer_code})` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewInvoice(null)}
                className="ml-3 inline-flex h-7 w-7 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-500 hover:text-gray-700 hover:bg-gray-50"
              >
                ✕
              </button>
            </div>

            <div className="invoice-return-modal-scroll flex-1 overflow-y-auto overscroll-contain p-4 space-y-3 text-sm text-gray-700">
              <div className="grid grid-cols-2 gap-2 text-xs sm:text-sm">
                <div>
                  <div className="text-gray-500">Invoice Date & Time</div>
                  <div className="font-medium">{formatDateTimeDisplay(viewInvoice.created_at || viewInvoice.invoice_date)}</div>
                </div>
                <div className="text-right">
                  <div className="text-gray-500">Status</div>
                  <div className="inline-flex px-2 py-0.5 rounded-full bg-gray-100 text-[11px] font-medium text-gray-700">
                    {viewInvoice.status}
                  </div>
                </div>
              </div>

              <div className="border border-gray-200 rounded-xl overflow-hidden mt-1 bg-white shadow-sm">
                <div className="bg-gradient-to-r from-emerald-50 to-cyan-50 px-3 py-2 text-xs font-semibold text-gray-700 flex items-center justify-between">
                  <span>Invoice Items Preview</span>
                  <span className="inline-flex items-center rounded-full bg-white border border-emerald-200 px-2 py-0.5 text-[11px] text-emerald-700">
                    {viewInvoice.items.length} item(s)
                  </span>
                </div>

                {viewInvoice.items.length === 0 ? (
                  <div className="px-3 py-3 text-xs text-gray-500">No items recorded on this invoice.</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="min-w-full text-xs sm:text-sm">
                      <thead className="bg-gray-50 text-gray-600">
                        <tr>
                          <th className="px-3 py-2 text-left font-semibold">Item</th>
                          <th className="px-3 py-2 text-left font-semibold">Code</th>
                          <th className="px-3 py-2 text-right font-semibold">Qty</th>
                          <th className="px-3 py-2 text-right font-semibold">Price</th>
                          <th className="px-3 py-2 text-right font-semibold">Discount</th>
                          <th className="px-3 py-2 text-right font-semibold">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {viewInvoice.items.map((item, index) => {
                          const qty = Number(item.quantity) || 0;
                          const unitPrice = Number(item.unit_price) || 0;
                          const lineDiscount = qty * Number(item.discount || 0);
                          const lineTotal = qty * unitPrice;

                          return (
                            <tr key={item.id} className={index % 2 === 0 ? 'bg-white' : 'bg-gray-50/40'}>
                              <td className="px-3 py-2 font-medium text-gray-800">{item.item_name}</td>
                              <td className="px-3 py-2 text-gray-600">{item.item_code}</td>
                              <td className="px-3 py-2 text-right text-gray-700">{qty.toFixed(2)}</td>
                              <td className="px-3 py-2 text-right text-gray-700">{unitPrice.toFixed(2)}</td>
                              <td className="px-3 py-2 text-right text-gray-700">{lineDiscount.toFixed(2)}</td>
                              <td className="px-3 py-2 text-right font-semibold text-gray-900">{lineTotal.toFixed(2)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {(() => {
                const netSubtotalFromItems = viewInvoice.items.reduce(
                  (sum, it) => sum + Number(it.quantity || 0) * Number(it.unit_price || 0),
                  0
                );
                const itemDiscountTotalFromItems = viewInvoice.items.reduce(
                  (sum, it) => sum + Number(it.quantity || 0) * Number(it.discount || 0),
                  0
                );
                const grossSubtotalFromItems = netSubtotalFromItems + itemDiscountTotalFromItems;
                // API returns decimals as strings ("5100.00"), so parse instead of checking typeof.
                const parsedSubtotal = Number(viewInvoice.subtotal);
                const storedSubtotal = viewInvoice.subtotal != null && Number.isFinite(parsedSubtotal)
                  ? parsedSubtotal
                  : netSubtotalFromItems;

                const notesText = String(viewInvoice.notes || '');
                let rawReturnAmount = 0;
                let deductsFromInvoice = false;
                if (notesText.includes('[ITEM RETURNS]')) {
                  const rawLines = notesText.split('\n');
                  for (const raw of rawLines) {
                    const t = raw.trim();
                    if (t.startsWith('Total return value:')) {
                      const numStr = t.split('Total return value:')[1]?.trim() || '';
                      const parsed = parseFloat(numStr.replace(/[^0-9.\-]/g, ''));
                      if (!Number.isNaN(parsed)) rawReturnAmount = parsed;
                    }
                    if (t.includes('Return mode: DEDUCT FROM INVOICE')) {
                      deductsFromInvoice = true;
                    }
                    if (t.includes('Return mode: EXCHANGE ONLY')) {
                      deductsFromInvoice = false;
                    }
                  }
                }

                const effectiveReturnAmount = deductsFromInvoice ? Math.max(0, rawReturnAmount) : 0;
                const rawDiscount = Number(viewInvoice.discount ?? 0);
                const storedNonReturnDiscount = Math.max(0, rawDiscount - effectiveReturnAmount);
                const subtotalLooksLegacyNet = Math.abs(storedSubtotal - netSubtotalFromItems) < 0.01
                  && Math.abs(storedSubtotal - grossSubtotalFromItems) >= 0.01;
                const subtotalVal = subtotalLooksLegacyNet ? grossSubtotalFromItems : storedSubtotal;
                const discountVal = subtotalLooksLegacyNet
                  ? storedNonReturnDiscount + itemDiscountTotalFromItems
                  : storedNonReturnDiscount;
                const totalVal = Math.max(0, subtotalVal - discountVal - effectiveReturnAmount);

                return (
                  <div className="mt-1 space-y-1 text-xs sm:text-sm">
                    <div className="flex justify-between text-gray-700">
                      <span>Subtotal</span>
                      <span>{subtotalVal.toFixed(2)}</span>
                    </div>
                    {discountVal > 0 && (
                      <div className="flex justify-between text-gray-700">
                        <span>Discount</span>
                        <span>-{discountVal.toFixed(2)}</span>
                      </div>
                    )}
                    {effectiveReturnAmount > 0 && (
                      <div className="flex justify-between text-gray-700">
                        <span>Returns</span>
                        <span>-{effectiveReturnAmount.toFixed(2)}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-gray-900 font-semibold border-t border-dashed border-gray-200 pt-1 mt-1">
                      <span>Total</span>
                      <span>{totalVal.toFixed(2)}</span>
                    </div>
                  </div>
                );
              })()}

              <div className="rounded-lg border border-emerald-100 bg-emerald-50/40 p-3 text-xs text-slate-700 space-y-2">
                <div className="font-semibold text-emerald-800">Payment Details</div>
                {(viewInvoice.payments || []).length === 0 ? (
                  <p className="text-slate-500">No payments recorded.</p>
                ) : (
                  <div className="space-y-2">
                    {viewInvoice.payments?.map((payment, index) => (
                      <div key={payment.id} className="rounded-md border border-emerald-100 bg-white px-2 py-2">
                        <div className="flex justify-between gap-2 font-medium">
                          <span>#{index + 1} {String(payment.payment_method || '').toUpperCase()}</span>
                          <span>{Number(payment.amount || 0).toFixed(2)}</span>
                        </div>
                        <div>Date: {formatDateTimeDisplay(payment.created_at || payment.payment_date)}</div>
                        {payment.cheque_date && <div>Cheque date: {formatDateTimeDisplay(payment.cheque_date)}</div>}
                        {payment.reference_no && <div>Cheque / Reference: {payment.reference_no}</div>}
                        {payment.bank_name && <div>Bank: {payment.bank_name}</div>}
                        {payment.status && <div>Status: {payment.status}</div>}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {((viewInvoice.ref_latitude != null && viewInvoice.ref_longitude != null) ||
                (viewInvoice.billing_latitude != null && viewInvoice.billing_longitude != null)) && (
                <div className="rounded-lg border border-cyan-100 bg-cyan-50/50 p-3 text-xs text-slate-700 space-y-2">
                  <div className="font-semibold text-cyan-800">GPS Tracking</div>
                  {viewInvoice.ref_latitude != null && viewInvoice.ref_longitude != null && (
                    <div>
                      <span className="font-medium">Ref:</span>{' '}
                      {Number(viewInvoice.ref_latitude).toFixed(6)}, {Number(viewInvoice.ref_longitude).toFixed(6)}
                      {viewInvoice.ref_gps_accuracy != null ? ` (Acc: ${Number(viewInvoice.ref_gps_accuracy).toFixed(1)}m)` : ''}
                    </div>
                  )}
                  {viewInvoice.billing_latitude != null && viewInvoice.billing_longitude != null && (
                    <div>
                      <span className="font-medium">Billing:</span>{' '}
                      {Number(viewInvoice.billing_latitude).toFixed(6)}, {Number(viewInvoice.billing_longitude).toFixed(6)}
                      {viewInvoice.billing_gps_accuracy != null ? ` (Acc: ${Number(viewInvoice.billing_gps_accuracy).toFixed(1)}m)` : ''}
                    </div>
                  )}
                </div>
              )}

              {viewInvoice.notes && (
                <div className="mt-2">
                  <div className="text-xs font-semibold text-gray-600 mb-1">Notes</div>
                  <pre className="text-[11px] sm:text-xs text-gray-700 bg-gray-50 border border-gray-200 rounded-md p-2 whitespace-pre-wrap max-h-40 overflow-y-auto">
                    {viewInvoice.notes}
                  </pre>
                </div>
              )}
            </div>

            <div className="px-4 py-3 border-t border-gray-100 bg-gray-50 flex items-center justify-between">
              <div className="text-[11px] text-gray-500">
                Invoice ID: {viewInvoice.id}
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setViewInvoice(null)}
                  className="px-3 py-1.5 text-xs rounded-md border border-gray-300 text-gray-700 hover:bg-gray-100"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setViewInvoice(null);
                    openReceiptPreview(viewInvoice);
                  }}
                  className="px-3 py-1.5 text-xs rounded-md bg-blue-600 text-white hover:bg-blue-700"
                >
                  POS Preview
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {receiptPreviewInvoice && (() => {
        const invoice = receiptPreviewInvoice;
        const notes = String(invoice.notes || '');
        const noteLines = notes.split('\n');

        const paymentEvidenceHeaderIndex = noteLines.findIndex((line) => line.trim() === '[PAYMENT EVIDENCE]');
        const paymentEvidenceLines: string[] = [];
        if (paymentEvidenceHeaderIndex >= 0) {
          for (let i = paymentEvidenceHeaderIndex + 1; i < noteLines.length; i += 1) {
            const line = noteLines[i];
            if (line.trim().startsWith('[')) break;
            paymentEvidenceLines.push(line.trim());
          }
        }
        const parsePaymentEvidenceAmount = (prefix: string): number => {
          const line = paymentEvidenceLines.find((entry) => entry.startsWith(prefix));
          if (!line) return 0;
          const amountPart = line.slice(prefix.length).trim();
          const parsed = Number.parseFloat(amountPart.replace(/[^0-9.\-]/g, ''));
          return Number.isFinite(parsed) ? parsed : 0;
        };
        const billToBillTotalPaid = parsePaymentEvidenceAmount('Total paid amount:');
        const billToBillAppliedPrevious = parsePaymentEvidenceAmount('Applied to previous due:');
        const billToBillAppliedCurrent = parsePaymentEvidenceAmount('Applied to this invoice:');
        const billToBillRemaining = parsePaymentEvidenceAmount('Remaining new invoice outstanding:');
        const billToBillSettledInvoice = paymentEvidenceLines
          .find((line) => line.startsWith('Settled invoice:'))
          ?.replace('Settled invoice:', '')
          .trim();
        const hasBillToBillEvidence =
          billToBillTotalPaid > 0 ||
          billToBillAppliedPrevious > 0 ||
          billToBillAppliedCurrent > 0 ||
          Boolean(billToBillSettledInvoice);

        const itemReturnsHeaderIndex = noteLines.findIndex((line) => line.trim() === '[ITEM RETURNS]');
        const itemReturnsLines: string[] = [];
        if (itemReturnsHeaderIndex >= 0) {
          for (let i = itemReturnsHeaderIndex + 1; i < noteLines.length; i += 1) {
            const line = noteLines[i];
            if (line.trim().startsWith('[')) break;
            itemReturnsLines.push(line);
          }
        }
        const returnLines = itemReturnsLines.filter((line) => line.trim().startsWith('- '));
        const returnTotalLine = itemReturnsLines.find((line) => line.trim().startsWith('Total return value:'));
        const returnModeLine = itemReturnsLines.find((line) => line.trim().startsWith('Return mode:'));
        const hasReturnSection = returnLines.length > 0 || Boolean(returnTotalLine) || Boolean(returnModeLine);

        const parseAmountFromLine = (line?: string): number => {
          if (!line) return 0;
          const parsed = Number.parseFloat(line.replace(/[^0-9.\-]/g, ''));
          return Number.isFinite(parsed) ? parsed : 0;
        };
        const rawReturnAmount = parseAmountFromLine(returnTotalLine);
        const deductsFromInvoice = returnModeLine?.includes('DEDUCT FROM INVOICE') ?? false;
        const effectiveReturnAmount = deductsFromInvoice ? Math.max(0, rawReturnAmount) : 0;

        const netSubtotalFromItems = invoice.items.reduce((sum, item) => sum + Number(item.quantity || 0) * Number(item.unit_price || 0), 0);
        const itemDiscountTotalFromItems = invoice.items.reduce((sum, item) => sum + Number(item.quantity || 0) * Number(item.discount || 0), 0);
        const grossSubtotalFromItems = netSubtotalFromItems + itemDiscountTotalFromItems;
        // API returns decimals as strings ("5100.00"), so parse instead of checking typeof.
        const parsedSubtotal = Number(invoice.subtotal);
        const storedSubtotal = invoice.subtotal != null && Number.isFinite(parsedSubtotal)
          ? parsedSubtotal
          : netSubtotalFromItems;
        const rawDiscount = Number(invoice.discount || 0);
        const storedNonReturnDiscount = Math.max(0, rawDiscount - effectiveReturnAmount);
        const subtotalLooksLegacyNet = Math.abs(storedSubtotal - netSubtotalFromItems) < 0.01
          && Math.abs(storedSubtotal - grossSubtotalFromItems) >= 0.01;
        const subtotal = subtotalLooksLegacyNet ? grossSubtotalFromItems : storedSubtotal;
        const discountAmount = subtotalLooksLegacyNet
          ? storedNonReturnDiscount + itemDiscountTotalFromItems
          : storedNonReturnDiscount;
        const paid = Number(invoice.paid_amount || 0);
        const effectivePaid = Math.max(paid, billToBillAppliedCurrent);
        const total = Math.max(0, subtotal - discountAmount - effectiveReturnAmount);
        const outstanding = Math.max(0, total - effectivePaid);

        return (
          <div className="receipt-preview-modal fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/70 p-3 sm:p-6">
            <div className="receipt-preview-shell flex max-h-[96vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-slate-100 shadow-2xl">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900">POS Receipt Preview</h3>
                  <p className="text-xs text-slate-500">Choose the paper roll width before sending to the paired POS printer.</p>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={receiptPaperWidth}
                    onChange={(event) => setReceiptPaperWidth(event.target.value as '54mm' | '80mm')}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    <option value="54mm">54mm roll</option>
                    <option value="80mm">80mm roll</option>
                  </select>
                  <button type="button" onClick={() => setReceiptPreviewInvoice(null)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700">Close</button>
                  <button type="button" onClick={printReceiptPreview} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700">Print</button>
                </div>
              </div>

              <div className="receipt-preview-stage flex-1 overflow-auto p-5">
                <article
                  className={`pos-receipt pos-receipt--${receiptPaperWidth === '54mm' ? '54' : '80'} mx-auto bg-white text-slate-900 shadow-lg`}
                  style={{ '--receipt-width': receiptPaperWidth } as CSSProperties}
                >
                  <header className="receipt-header text-center">
                    {receiptCompany.logo_url && <img src={receiptCompany.logo_url} alt="Company logo" className="mx-auto mb-2 max-h-16 max-w-[80%] object-contain" />}
                    <h1 className="text-lg font-extrabold">{receiptCompany.name || 'Company'}</h1>
                    {receiptCompany.address && <p>{receiptCompany.address}</p>}
                    {receiptCompany.phone && <p>Tel: {receiptCompany.phone}</p>}
                    {receiptCompany.email && <p>{receiptCompany.email}</p>}
                  </header>

                  <div className="receipt-divider" />
                  <section className="receipt-meta">
                    <p><strong>Invoice:</strong> {invoice.invoice_number}</p>
                    <p><strong>Date:</strong> {formatDateTimeDisplay(invoice.created_at || invoice.invoice_date)}</p>
                    <p><strong>Customer:</strong> {invoice.customer?.shop_name || '-'}</p>
                    {invoice.customer?.customer_code && <p><strong>Code:</strong> {invoice.customer.customer_code}</p>}
                  </section>

                  <div className="receipt-divider" />
                  <section>
                    <h2>Billing Item Details</h2>
                    {invoice.items.map((item) => {
                      const qty = Number(item.quantity || 0);
                      const unitPrice = Number(item.unit_price || 0);
                      const discountPerUnit = Number(item.discount || 0);
                      const lineDiscount = qty * discountPerUnit;
                      const lineTotal = qty * unitPrice;

                      return (
                        <div key={item.id} className="receipt-item">
                          <div className="flex justify-between gap-2"><span>{item.item_name}</span><strong>{lineTotal.toFixed(2)}</strong></div>
                          <div>{qty.toFixed(2)} x {unitPrice.toFixed(2)} {item.unit ? ` / ${item.unit}` : ''}</div>
                          {lineDiscount > 0 && (
                            <div>Discount: {lineDiscount.toFixed(2)} ({discountPerUnit.toFixed(2)} / unit)</div>
                          )}
                        </div>
                      );
                    })}
                  </section>

                  {hasReturnSection && (
                    <section>
                      <h2>Returns / Exchange</h2>
                      {returnLines.map((line, index) => <p key={`return-${index}`}>{line.replace(/^-\s*/, '')}</p>)}
                      {returnTotalLine && <p>{returnTotalLine}</p>}
                      {returnModeLine && <p>{returnModeLine}</p>}
                    </section>
                  )}

                  <section>
                    <h2>Payment Details</h2>
                    {(invoice.payments || []).length === 0 && !hasBillToBillEvidence ? <p>No payments recorded.</p> : (
                      <>
                        {invoice.payments?.map((payment) => (
                          <div key={payment.id} className="receipt-item">
                            <div className="flex justify-between gap-2"><span>{String(payment.payment_method || '').toUpperCase()} {payment.reference_no ? `(${payment.reference_no})` : ''}</span><strong>{Number(payment.amount || 0).toFixed(2)}</strong></div>
                            <div>Date: {formatDateTimeDisplay(payment.created_at || payment.payment_date)}{payment.cheque_date ? ` | Cheque date: ${formatDateTimeDisplay(payment.cheque_date)}` : ''}</div>
                            {payment.bank_name && <div>Bank: {payment.bank_name}</div>}
                          </div>
                        ))}
                        {hasBillToBillEvidence && (
                          <div className="receipt-item">
                            <div className="flex justify-between gap-2">
                              <span>BILL TO BILL {billToBillSettledInvoice ? `(${billToBillSettledInvoice})` : ''}</span>
                              <strong>{billToBillTotalPaid.toFixed(2)}</strong>
                            </div>
                            <div>Last bill payment: {billToBillAppliedPrevious.toFixed(2)}</div>
                            <div>Paid on this bill: {billToBillAppliedCurrent.toFixed(2)}</div>
                            <div>Outstanding on this bill: {billToBillRemaining.toFixed(2)}</div>
                          </div>
                        )}
                      </>
                    )}
                  </section>

                  <div className="receipt-divider" />
                  <section className="receipt-summary">
                    <p><span>Subtotal</span><strong>{subtotal.toFixed(2)}</strong></p>
                    {discountAmount > 0 && <p><span>Discount</span><strong>-{discountAmount.toFixed(2)}</strong></p>}
                    {effectiveReturnAmount > 0 && <p><span>Return deductions</span><strong>-{effectiveReturnAmount.toFixed(2)}</strong></p>}
                    <p className="receipt-total"><span>Total</span><strong>{total.toFixed(2)}</strong></p>
                    {hasBillToBillEvidence && <p><span>Last Bill Payment</span><strong>{billToBillAppliedPrevious.toFixed(2)}</strong></p>}
                    <p><span>Paid</span><strong>{effectivePaid.toFixed(2)}</strong></p>
                    <p><span>Outstanding</span><strong>{outstanding.toFixed(2)}</strong></p>
                  </section>
                  {outstanding > 0 && (
                    <section className="receipt-signature">
                      <p className="receipt-signature__title">Customer Signature</p>
                      <div className="receipt-signature__box">
                        <div className="receipt-signature__line" />
                      </div>
                    </section>
                  )}
                  <footer className="receipt-footer">
                    <p>Thank you</p>
                    <p className="receipt-software-credit">Software By Softcodelk(PVT)Ltd - 0702932000</p>
                  </footer>
                </article>
              </div>
            </div>
          </div>
        );
      })()}

      {showSuperAdminConfirmModal && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/50 p-4"><div className="w-full max-w-lg rounded-xl bg-white shadow-2xl"><div className="border-b border-slate-200 px-5 py-4"><h3 className="text-base font-semibold text-slate-900">{superAdminModalMode === 'unlock' ? 'Unlock Widget Controls' : superAdminModalMode === 'restore' ? 'Restore Hidden Widgets' : 'Fix Widget Visibility'}</h3></div><div className="space-y-4 px-5 py-4"><div className="grid gap-3 md:grid-cols-2"><input type="email" value={superAdminEmail} onChange={(e) => setSuperAdminEmail(e.target.value)} placeholder="Super Admin Email" className="rounded-lg border border-slate-300 p-2 text-sm text-slate-900" /><input type="password" value={superAdminPassword} onChange={(e) => setSuperAdminPassword(e.target.value)} placeholder="Super Admin Password" className="rounded-lg border border-slate-300 p-2 text-sm text-slate-900" /></div>{superAdminModalMode === 'restore' && restoreWidgetListVisible && <div className="max-h-48 space-y-2 overflow-y-auto rounded-lg border border-slate-200 p-3">{invoiceWidgetItems.filter((item) => widgetVisibility[item.id] === false).map((item) => <div key={item.id} className="flex items-center justify-between gap-2 rounded-md border border-slate-200 px-3 py-2"><span className="text-sm text-slate-700">{item.name}</span><button type="button" onClick={() => restoreHiddenWidgetOneByOne(item.id)} disabled={restoreWidgetLoadingKey === item.id} className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white disabled:opacity-60">{restoreWidgetLoadingKey === item.id ? 'Restoring...' : 'Restore'}</button></div>)}</div>}</div><div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-5 py-4"><button type="button" onClick={rollbackPendingWidgetChanges} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50" disabled={superAdminConfirmLoading}>Cancel</button>{superAdminModalMode === 'restore' && <button type="button" onClick={showRestoreWidgetList} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50" disabled={superAdminConfirmLoading}>Show Hidden Widgets</button>}<button type="button" onClick={superAdminModalMode === 'unlock' ? unlockWidgetControls : applyWidgetVisibilityChanges} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" disabled={superAdminConfirmLoading}>{superAdminConfirmLoading ? 'Processing...' : superAdminModalMode === 'unlock' ? 'Unlock Widgets' : superAdminModalMode === 'restore' ? 'Confirm Restore' : 'Confirm and Fix'}</button></div></div></div>}

      <style jsx global>{`
        .pos-receipt {
          width: var(--receipt-width);
          min-height: 140mm;
          padding: 5mm 4mm;
          font-family: var(--font-dm-sans), "DM Sans", sans-serif;
          font-size: 12px;
          line-height: 1.45;
        }

        /* Thermal POS readability presets */
        .pos-receipt.pos-receipt--54 {
          font-size: 11px;
          line-height: 1.4;
        }

        .pos-receipt.pos-receipt--80 {
          font-size: 13px;
          line-height: 1.5;
        }

        .receipt-header p, .receipt-meta p, .pos-receipt section p { margin: 2px 0; }
        .receipt-divider { border-top: 1px dashed #475569; margin: 8px 0; }
        .pos-receipt h2 { margin: 7px 0 5px; border-left: 3px solid #059669; padding-left: 5px; font-size: 13px; font-weight: 800; text-transform: uppercase; }
        .receipt-item { border-bottom: 1px dotted #cbd5e1; padding: 4px 0; }
        .receipt-item > div:last-child { color: #64748b; font-size: 11px; }
        .receipt-summary p { display: flex; justify-content: space-between; margin: 4px 0; }
        .receipt-summary .receipt-total { border-top: 1px solid #0f766e; padding-top: 6px; font-size: 16px; }
        .receipt-signature { margin-top: 12px; }
        .receipt-signature__title { text-align: center; font-weight: 600; margin-bottom: 8px; }
        .receipt-signature__box {
          border: 1px solid #334155;
          border-radius: 4px;
          min-height: 52px;
          padding: 8px 10px;
          display: flex;
          align-items: flex-end;
          justify-content: center;
        }
        .receipt-signature__line { border-top: 1px solid #1f2937; width: 78%; }
        .receipt-footer { border-top: 1px dashed #475569; margin-top: 9px; padding-top: 7px; text-align: center; font-weight: 700; }
        .receipt-footer p { margin: 2px 0; }
        .receipt-software-credit { font-size: 11px; font-weight: 600; color: #475569; }
        @media print {
          @page { margin: 0; }
          html, body { width: var(--receipt-width); margin: 0 !important; padding: 0 !important; background: #fff !important; }
          body * { visibility: hidden !important; }
          .pos-receipt, .pos-receipt * { visibility: visible !important; }
          .receipt-preview-modal { display: block !important; position: static !important; width: var(--receipt-width) !important; min-height: 0 !important; padding: 0 !important; background: #fff !important; }
          .receipt-preview-shell, .receipt-preview-stage { display: contents !important; }
          .pos-receipt { display: block !important; position: absolute; left: 0; top: 0; width: var(--receipt-width); min-height: 0; margin: 0; box-shadow: none; page-break-after: avoid; break-after: avoid; }
        }
      `}</style>

    </div>
  );
}
