'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { escapeHtml } from '@/lib/escapeHtml';
import { ReturnStockChip, type ReturnStockAction } from '@/lib/returnStock';
import { useState, useEffect, useMemo, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import axios from '@/lib/http';

interface Vehicle {
  id: number;
  registration_number: string;
  type: string;
  capacity_kg: number;
  status: string;
}

interface Driver {
  id: number;
  first_name: string;
  last_name: string;
  employee_code: string;
}

interface Route {
  id: number;
  name: string;
  origin: string;
  destination: string;
  distance_km?: number;
}

interface LoadRouteEntry {
  id: number;
  load_id: number;
  route_id: number;
  sequence_no: number;
  is_primary: boolean;
  route?: Route;
}

interface Load {
  id: number;
  load_number: string;
  vehicle_id: number;
  driver_id: number;
  sales_ref_id?: number | null;
  route_id: number;
  status: 'pending' | 'in_transit' | 'delivered' | 'cancelled';
  has_vehicle_balance?: boolean;
  load_date: string;
  delivery_date: string | null;
  total_weight: number;
  notes: string;
  load_routes?: LoadRouteEntry[];
  vehicle?: {
    id: number;
    registration_number: string;
    type: string;
  };
  driver?: {
    id: number;
    name: string;
    first_name?: string;
    last_name?: string;
    employee_code?: string;
    license_number: string;
  };
  sales_ref?: {
    id: number;
    name: string;
    employee_code: string;
    first_name: string;
    last_name: string;
  };
  route?: {
    id: number;
    name: string;
    origin: string;
    destination: string;
  };
}

interface LoadItem {
  id: number;
  load_id: number;
  product_code: string;
  name: string;
  type: string;
  out_price: number;
  sell_price: number;
  qty: number;
  loaded_qty?: number;
}

/** Matches LoadController::deliverySummary. All money figures are worked out on the backend. */
interface LoadDeliverySummary {
  load: {
    id: number;
    load_number: string;
    status: string;
    load_date: string;
    delivery_date: string | null;
  };
  period: {
    from: string;
    to: string;
  };
  invoices: {
    count: number;
    /** Total Sale: sum of invoice totals (sale invoices only). */
    total_amount: number;
    total_outstanding?: number;
    /** Goods sold after line and bill discounts (before returns). */
    goods_net?: number;
    bill_discount?: number;
    returns_deducted?: number;
    total_cost: number;
    total_profit: number;
    margin_pct?: number;
  };
  payments: {
    total_collected: number;
    by_method: Record<string, { total: number; count: number }>;
    cheques: Array<{
      id: number;
      payment_number: string;
      payment_date: string;
      amount: number;
      payment_method: string;
      reference_no: string | null;
      bank_name: string | null;
      status: string;
    }>;
  };
  items: Array<{
    item_code: string;
    item_name: string;
    unit: string | null;
    sold_qty: number;
    gross_value?: number;
    line_discount?: number;
    bill_discount?: number;
    sold_value: number;
    unit_cost?: number;
    cost_value: number;
    profit: number;
    return_qty: number;
    return_value: number;
    exchange_return_qty?: number;
    not_for_sale_qty?: number;
    to_load_qty?: number;
    damaged_return_qty?: number;
    exchange_given_qty?: number;
    net_qty: number;
    net_value: number;
  }>;
  returns?: LoadReturnRecord[];
  returns_summary?: {
    count: number;
    total_qty: number;
    total_value: number;
    to_load_qty: number;
    not_for_sale_qty: number;
    exchange_qty: number;
  };
  load_balance?: LoadBalanceRow[];
}

interface LoadReturnRecord {
  id: number;
  return_number: string;
  return_date: string | null;
  status: string;
  customer: { id: number; shop_name?: string; customer_code?: string } | null;
  invoice: { id: number; invoice_number?: string } | null;
  settlement_type: string;
  settlement_amount: number;
  total_quantity: number;
  total_amount: number;
  lines: Array<{
    item_code: string;
    item_name: string;
    quantity: number;
    unit_price: number;
    amount: number;
    is_damaged: boolean;
    is_exchange: boolean;
    stock_action: ReturnStockAction;
  }>;
}

interface ItemReturnRow {
  item_code: string;
  item_name: string;
  unit: string;
  return_qty: number;
  exchange_return_qty: number;
  not_for_sale_qty: number;
  return_value: number;
}

interface DistributionInvoiceListResponse {
  data?: {
    data?: DistributionInvoiceRecord[];
  };
}

interface DistributionInvoiceRecord {
  id: number;
  load_id?: number | null;
  invoice_number?: string;
  invoice_date?: string;
  customer_id?: number;
  total?: number;
  paid_amount?: number;
  due_amount?: number;
  balance_amount?: number;
  status?: string;
  discount?: number;
  is_dispatch_order?: boolean | number | null;
  customer?: {
    shop_name?: string;
    customer_code?: string;
  };
}

interface SoldItemProfitRow {
  item_code: string;
  item_name: string;
  sold_qty: number;
  avg_unit_price: number;
  gross_sales: number;
  discount_allocated: number;
  net_sales: number;
  out_price: number;
  cost_value: number;
  profit: number;
}

interface LoadBalanceRow {
  item_code: string;
  item_name: string;
  /** Original loaded qty only (load_items.loaded_qty); 0 for items that came on through returns. */
  loaded_qty: number;
  /** What is on the vehicle now (load_items.qty). */
  balance_qty: number;
  /** False for products here only because of a not-for-sale return. */
  sellable: boolean;
  sold_qty: number;
  return_qty: number;
  exchange_return_qty: number;
  not_for_sale_qty: number;
  to_load_qty: number;
  exchange_given_qty: number;
}

/**
 * Invoices that count as a sale: not a Dispatch Order (DO) and not cancelled/deleted. Same rule as
 * DistributionInvoice::countsAsSale on the backend, so every Total Sale figure matches.
 */
const isSaleInvoice = (invoice: DistributionInvoiceRecord): boolean => {
  const status = String(invoice.status || '').trim().toLowerCase();
  return status !== 'cancelled' && status !== 'deleted' && !invoice.is_dispatch_order;
};

interface DistributionPaymentListResponse {
  data?: {
    data?: DistributionPaymentRecord[];
  };
}

interface DistributionPaymentRecord {
  id: number;
  load_id?: number | null;
  distribution_invoice_id?: number | null;
  customer_id?: number;
  payment_number?: string;
  payment_date?: string;
  amount?: number;
  payment_method?: string;
  reference_no?: string | null;
  bank_name?: string | null;
  status?: string;
  notes?: string | null;
  customer?: {
    shop_name?: string;
    customer_code?: string;
  };
  invoice?: {
    invoice_number?: string;
  };
}

interface LoadOutstandingCollectionRow {
  id: number;
  payment_number: string;
  payment_date: string;
  customer_name: string;
  settled_invoice_number: string;
  payment_method: string;
  note: string;
  amount: number;
}

interface LoadCustomerBaseRow {
  customer_id: number;
  customer_name: string;
  customer_code: string;
  invoices_count: number;
  total_sale: number;
  collected: number;
  balance: number;
}

interface LoadOutstandingInvoiceRow {
  invoice_id: number;
  invoice_number: string;
  customer_name: string;
  customer_code: string;
  invoice_date: string;
  invoice_total: number;
  collected: number;
  outstanding: number;
  status: string;
}

interface DeliveryCashTransactionRecord {
  id: number | string;
  date: string;
  type: 'in' | 'out';
  amount: number;
  reference?: string | null;
  note?: string | null;
}

interface LoadExpenseRecord {
  id: number | string;
  load_id: number;
  expense_date: string;
  expense_type: string;
  amount: number;
  reference?: string | null;
  note?: string | null;
}

type SuperAdminModalMode = 'apply' | 'restore' | 'unlock';
type WidgetVisibilityChange = { widget_key: string; is_visible: boolean };
type AlertModalState = {
  open: boolean;
  title: string;
  message: string;
};

const PAGE_SIZE = 10;
const vehicleLoadingLoadsWidgetItems = [
  { id: 'vehicle-loading-loads-hero-card', name: 'Vehicle Loading Loads Hero Card' },
  { id: 'vehicle-loading-loads-filters-card', name: 'Vehicle Loading Loads Filters Card' },
  { id: 'vehicle-loading-loads-table-card', name: 'Vehicle Loading Loads Table Card' },
  { id: 'vehicle-loading-loads-table-headings', name: 'Vehicle Loading Loads Table Headings' },
  { id: 'vehicle-loading-loads-row-action-buttons', name: 'Vehicle Loading Loads Row Action Buttons' },
  { id: 'vehicle-loading-loads-summary-cards', name: 'Vehicle Loading Loads Summary Cards' },
  { id: 'vehicle-loading-loads-form-modal-pane', name: 'Vehicle Loading Loads Form Modal Pane' },
  { id: 'vehicle-loading-loads-details-modal-pane', name: 'Vehicle Loading Loads Details Modal Pane' },
];

export default function LoadsPage() {
  const [token, setToken] = useState('');
  const [loads, setLoads] = useState<Load[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [showAddRouteModal, setShowAddRouteModal] = useState(false);
  const [showDetailsModal, setShowDetailsModal] = useState(false);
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
  const [alertModal, setAlertModal] = useState<AlertModalState>({
    open: false,
    title: '',
    message: '',
  });
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsMode, setDetailsMode] = useState<'view' | 'complete'>('view');
  const [detailsCompleting, setDetailsCompleting] = useState(false);
  const [selectedLoadDetails, setSelectedLoadDetails] = useState<Load | null>(null);
  const [selectedLoadItems, setSelectedLoadItems] = useState<LoadItem[]>([]);
  const [loadInvoices, setLoadInvoices] = useState<DistributionInvoiceRecord[]>([]);
  const [loadPayments, setLoadPayments] = useState<DistributionPaymentRecord[]>([]);
  const [relatedOutstandingPayments, setRelatedOutstandingPayments] = useState<DistributionPaymentRecord[]>([]);
  const [editingLoad, setEditingLoad] = useState<Load | null>(null);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [salesRefs, setSalesRefs] = useState<Driver[]>([]);
  const [routes, setRoutes] = useState<Route[]>([]);
  const [confirmAction, setConfirmAction] = useState<{ type: 'delete'; load: Load } | null>(null);
  const [completeDecisionOpen, setCompleteDecisionOpen] = useState(false);
  const [cashTransferDecisionOpen, setCashTransferDecisionOpen] = useState(false);
  const [pendingStockAddDecision, setPendingStockAddDecision] = useState<boolean | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [routeAssigning, setRouteAssigning] = useState(false);
  const [routeRemovingId, setRouteRemovingId] = useState<number | null>(null);
  const [routeAssignError, setRouteAssignError] = useState('');
  const [routeAssignLoad, setRouteAssignLoad] = useState<Load | null>(null);
  const [additionalRouteId, setAdditionalRouteId] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | Load['status']>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [deliverySummary, setDeliverySummary] = useState<LoadDeliverySummary | null>(null);
  const [deliveryCashBalance, setDeliveryCashBalance] = useState(0);
  const [loadExpenses, setLoadExpenses] = useState<LoadExpenseRecord[]>([]);
  const [expenseSaving, setExpenseSaving] = useState(false);
  const [expenseError, setExpenseError] = useState('');
  const [expenseSuccess, setExpenseSuccess] = useState('');
  const [expenseForm, setExpenseForm] = useState({
    date: new Date().toISOString().split('T')[0],
    category: 'fuel',
    amount: '',
    note: ''
  });
  const [formData, setFormData] = useState({
    load_number: '',
    vehicle_id: '',
    driver_id: '',
    sales_ref_id: '',
    route_id: '',
    load_date: '',
    notes: ''
  });
  const router = useRouter();
  const isWidgetVisible = (widgetKey: string) => widgetVisibility[widgetKey] !== false;
  const hiddenWidgetCount = vehicleLoadingLoadsWidgetItems.filter((item) => widgetVisibility[item.id] === false).length;
  const showAlertModal = (title: string, message: string) => {
    setAlertModal({ open: true, title, message });
  };

  const isOutstandingCollectionNote = (note?: string | null) => {
    const text = String(note || '').toLowerCase();
    return text.includes('outstanding settlement') || text.includes('outstanding collection');
  };

  const toPaymentGroupKey = (paymentNumber?: string | null) => {
    const raw = String(paymentNumber || '').trim();
    if (!raw) return '';
    const parts = raw.split('-');
    // Group split payment ids like PAY-1794846418366-1 / PAY-1794846418366-2 under PAY-1794846418366.
    if (parts.length >= 3 && /^\d+$/.test(parts[parts.length - 1])) {
      return parts.slice(0, -1).join('-');
    }
    return raw;
  };

  const saleInvoices = useMemo(() => loadInvoices.filter(isSaleInvoice), [loadInvoices]);

  /**
   * Total Sale for the load: the sum of sale-invoice totals. The same number on every card (summary, owner
   * KPIs, customer-wise totals). Falls back to the backend figure (same rule) if the invoice list is missing.
   */
  const totalSale = useMemo(() => {
    if (loadInvoices.length === 0) return Number(deliverySummary?.invoices?.total_amount || 0);
    return saleInvoices.reduce((sum, inv) => sum + Number(inv.total || 0), 0);
  }, [loadInvoices.length, saleInvoices, deliverySummary]);

  // Sold items and profit come from the backend summary so the screen and the API always agree.
  const soldItemProfitRows = useMemo<SoldItemProfitRow[]>(() => {
    return (deliverySummary?.items || [])
      .filter((row) => Number(row.sold_qty || 0) > 0)
      .map((row) => {
        const soldQty = Number(row.sold_qty || 0);
        const gross = Number(row.gross_value || 0);
        return {
          item_code: String(row.item_code || ''),
          item_name: String(row.item_name || row.item_code || '-'),
          sold_qty: soldQty,
          avg_unit_price: soldQty > 0 ? gross / soldQty : 0,
          gross_sales: gross,
          discount_allocated: Number(row.line_discount || 0) + Number(row.bill_discount || 0),
          net_sales: Number(row.sold_value || 0),
          out_price: Number(row.unit_cost || 0),
          cost_value: Number(row.cost_value || 0),
          profit: Number(row.profit || 0),
        };
      })
      .sort((a, b) => b.net_sales - a.net_sales);
  }, [deliverySummary]);

  const loadSummaryPreview = useMemo(() => {
    const goodsNet = Number(deliverySummary?.invoices?.goods_net || 0);
    const cost = Number(deliverySummary?.invoices?.total_cost || 0);
    const profit = Number(deliverySummary?.invoices?.total_profit || 0);
    const collected = Number(deliverySummary?.payments?.total_collected || 0);

    return {
      sales: totalSale,
      goodsNet,
      cost,
      profit,
      collected,
      balance: totalSale - collected,
      // Margin is on goods sold (net of discounts), not on the invoice total (which is also net of returns).
      marginPct: goodsNet > 0 ? (profit / goodsNet) * 100 : 0,
    };
  }, [deliverySummary, totalSale]);

  const loadBalanceRows = useMemo<LoadBalanceRow[]>(() => deliverySummary?.load_balance || [], [deliverySummary]);

  const loadReturns = useMemo<LoadReturnRecord[]>(() => deliverySummary?.returns || [], [deliverySummary]);

  const itemReturnRows = useMemo<ItemReturnRow[]>(() => {
    const rows = deliverySummary?.items || [];

    return rows
      .filter((row) => Number(row.return_qty || 0) > 0 || Number(row.return_value || 0) > 0)
      .map((row) => ({
        item_code: String(row.item_code || '-'),
        item_name: String(row.item_name || '-'),
        unit: String(row.unit || ''),
        return_qty: Number(row.return_qty || 0),
        exchange_return_qty: Number(row.exchange_return_qty || 0),
        not_for_sale_qty: Number(row.not_for_sale_qty || 0),
        return_value: Number(row.return_value || 0),
      }))
      .sort((a, b) => b.return_value - a.return_value);
  }, [deliverySummary]);

  const customerBaseRows = useMemo<LoadCustomerBaseRow[]>(() => {
    const grouped = new Map<number, LoadCustomerBaseRow>();

    saleInvoices.forEach((inv) => {
      const customerId = Number(inv.customer_id || 0);
      if (!customerId) return;

      const existing = grouped.get(customerId) || {
        customer_id: customerId,
        customer_name: inv.customer?.shop_name || `Customer #${customerId}`,
        customer_code: inv.customer?.customer_code || '-',
        invoices_count: 0,
        total_sale: 0,
        collected: 0,
        balance: 0,
      };

      existing.invoices_count += 1;
      existing.total_sale += Number(inv.total || 0);
      grouped.set(customerId, existing);
    });

    loadPayments.forEach((pay) => {
      const customerId = Number(pay.customer_id || 0);
      if (!customerId) return;

      const paymentStatus = String(pay.status || '').trim().toLowerCase();
      if (paymentStatus === 'closed') return;

      const existing = grouped.get(customerId) || {
        customer_id: customerId,
        customer_name: pay.customer?.shop_name || `Customer #${customerId}`,
        customer_code: pay.customer?.customer_code || '-',
        invoices_count: 0,
        total_sale: 0,
        collected: 0,
        balance: 0,
      };

      existing.collected += Number(pay.amount || 0);
      grouped.set(customerId, existing);
    });

    return Array.from(grouped.values())
      .map((row) => ({
        ...row,
        balance: row.total_sale - row.collected,
      }))
      .sort((a, b) => b.total_sale - a.total_sale);
  }, [saleInvoices, loadPayments]);

  const loadOutstandingRows = useMemo<LoadOutstandingInvoiceRow[]>(() => {
    const collectedByInvoiceId = new Map<number, number>();

    loadPayments.forEach((pay) => {
      const invoiceId = Number(pay.distribution_invoice_id || 0);
      if (!invoiceId) return;

      const paymentStatus = String(pay.status || '').trim().toLowerCase();
      if (paymentStatus === 'closed') return;

      collectedByInvoiceId.set(
        invoiceId,
        Number(collectedByInvoiceId.get(invoiceId) || 0) + Number(pay.amount || 0)
      );
    });

    return saleInvoices
      .map((inv) => {
        const invoiceId = Number(inv.id || 0);
        const invoiceTotal = Number(inv.total || 0);
        const collected = Number(collectedByInvoiceId.get(invoiceId) || 0);
        const dueFromApi = Number(inv.due_amount ?? inv.balance_amount ?? 0);
        const outstanding = dueFromApi > 0 ? dueFromApi : Math.max(0, invoiceTotal - collected);

        return {
          invoice_id: invoiceId,
          invoice_number: String(inv.invoice_number || `INV-${invoiceId}`),
          customer_name: String(inv.customer?.shop_name || `Customer #${Number(inv.customer_id || 0)}`),
          customer_code: String(inv.customer?.customer_code || '-'),
          invoice_date: String(inv.invoice_date || ''),
          invoice_total: invoiceTotal,
          collected,
          outstanding,
          status: String(inv.status || ''),
        };
      })
      .filter((row) => row.outstanding > 0)
      .sort((a, b) => {
        if (b.outstanding !== a.outstanding) return b.outstanding - a.outstanding;
        return b.invoice_id - a.invoice_id;
      });
  }, [saleInvoices, loadPayments]);

  const mergedCollectedPayments = useMemo<DistributionPaymentRecord[]>(() => {
    return Array.from(
      [...loadPayments, ...relatedOutstandingPayments].reduce((map, pay) => {
        map.set(Number(pay.id || 0), pay);
        return map;
      }, new Map<number, DistributionPaymentRecord>()).values()
    ).sort((a, b) => {
      const aTime = a.payment_date ? new Date(a.payment_date).getTime() : 0;
      const bTime = b.payment_date ? new Date(b.payment_date).getTime() : 0;
      if (bTime !== aTime) return bTime - aTime;
      return Number(b.id || 0) - Number(a.id || 0);
    });
  }, [loadPayments, relatedOutstandingPayments]);

  const collectedLoadPaymentsTotal = useMemo(() => {
    return mergedCollectedPayments.reduce((sum, pay) => {
      const status = String(pay.status || '').trim().toLowerCase();
      if (status === 'closed') return sum;
      return sum + Number(pay.amount || 0);
    }, 0);
  }, [mergedCollectedPayments]);

  const collectedByMethodTotals = useMemo(() => {
    return mergedCollectedPayments.reduce(
      (acc, pay) => {
        const status = String(pay.status || '').trim().toLowerCase();
        if (status === 'closed') return acc;

        const amount = Number(pay.amount || 0);
        const method = String(pay.payment_method || '').trim().toLowerCase();
        if (method === 'cash') {
          acc.cash += amount;
        } else if (method === 'check') {
          acc.check += amount;
        } else if (method === 'bank_transfer') {
          acc.bank_transfer += amount;
        }
        return acc;
      },
      { cash: 0, check: 0, bank_transfer: 0 }
    );
  }, [mergedCollectedPayments]);

  const outstandingCollectionTotalForSnapshot = useMemo(() => {
    return mergedCollectedPayments.reduce((sum, pay) => {
      const status = String(pay.status || '').trim().toLowerCase();
      if (status === 'closed') return sum;
      if (!isOutstandingCollectionNote(pay.notes)) return sum;
      return sum + Number(pay.amount || 0);
    }, 0);
  }, [mergedCollectedPayments]);

  const businessOwnerSnapshot = useMemo(() => {
    const totalOutstanding = loadOutstandingRows.reduce((sum, row) => sum + Number(row.outstanding || 0), 0);
    const totalExpenses = loadExpenses.reduce((sum, row) => sum + Number(row.amount || 0), 0);
    const totalSales = Number(loadSummaryPreview.sales || 0);
    const totalCollected = Number(collectedLoadPaymentsTotal || 0);
    const collectionRate = totalSales > 0 ? (totalCollected / totalSales) * 100 : 0;
    const netCashAfterExpenses = totalCollected - totalExpenses;

    return {
      totalSales,
      totalCollected,
      cashCollection: Number(collectedByMethodTotals.cash || 0),
      bankCollection: Number(collectedByMethodTotals.bank_transfer || 0),
      checkCollection: Number(collectedByMethodTotals.check || 0),
      totalOutstanding,
      outstandingCollectionTotal: Number(outstandingCollectionTotalForSnapshot || 0),
      totalProfit: Number(loadSummaryPreview.profit || 0),
      marginPct: Number(loadSummaryPreview.marginPct || 0),
      totalExpenses,
      netCashAfterExpenses,
      collectionRate,
      deliveryCashBalance: Number(deliveryCashBalance || 0),
    };
  }, [
    loadOutstandingRows,
    loadExpenses,
    loadSummaryPreview,
    collectedLoadPaymentsTotal,
    collectedByMethodTotals,
    outstandingCollectionTotalForSnapshot,
    deliveryCashBalance,
  ]);

  const businessOwnerChartData = useMemo(() => {
    const totalCollected = Number(businessOwnerSnapshot.totalCollected || 0);
    const totalSales = Number(businessOwnerSnapshot.totalSales || 0);
    const totalOutstanding = Number(businessOwnerSnapshot.totalOutstanding || 0);
    const totalProfit = Number(businessOwnerSnapshot.totalProfit || 0);

    const toPct = (value: number, base: number) => {
      if (base <= 0) return 0;
      return Math.max(0, Math.min(100, (value / base) * 100));
    };

    return {
      mixCashPct: toPct(Number(businessOwnerSnapshot.cashCollection || 0), totalCollected),
      mixBankPct: toPct(Number(businessOwnerSnapshot.bankCollection || 0), totalCollected),
      mixCheckPct: toPct(Number(businessOwnerSnapshot.checkCollection || 0), totalCollected),
      collectedVsSalesPct: toPct(totalCollected, totalSales),
      outstandingVsSalesPct: toPct(totalOutstanding, totalSales),
      profitVsSalesPct: toPct(totalProfit, totalSales),
    };
  }, [businessOwnerSnapshot]);

  const outstandingCollectionRows = useMemo<LoadOutstandingCollectionRow[]>(() => {
    const merged = [...loadPayments, ...relatedOutstandingPayments];
    const uniqueRows = Array.from(
      merged.reduce((map, pay) => {
        map.set(Number(pay.id || 0), pay);
        return map;
      }, new Map<number, DistributionPaymentRecord>()).values()
    );

    return uniqueRows
      .filter((pay) => {
        const status = String(pay.status || '').trim().toLowerCase();
        if (status === 'closed') return false;

        return isOutstandingCollectionNote(pay.notes);
      })
      .map((pay) => ({
        id: Number(pay.id || 0),
        payment_number: String(pay.payment_number || `PAY-${pay.id}`),
        payment_date: String(pay.payment_date || ''),
        customer_name: String(pay.customer?.shop_name || (pay.customer_id ? `Customer #${pay.customer_id}` : '-')),
        settled_invoice_number: String(pay.invoice?.invoice_number || '-'),
        payment_method: String((pay.payment_method || '-').replace('_', ' ')),
        note: String(pay.notes || '-'),
        amount: Number(pay.amount || 0),
      }))
      .sort((a, b) => {
        const aTime = a.payment_date ? new Date(a.payment_date).getTime() : 0;
        const bTime = b.payment_date ? new Date(b.payment_date).getTime() : 0;
        if (bTime !== aTime) return bTime - aTime;
        return b.id - a.id;
      });
  }, [loadPayments, relatedOutstandingPayments]);

  const asRecord = useCallback((value: unknown): Record<string, unknown> | null => {
    if (!value || typeof value !== 'object') return null;
    return value as Record<string, unknown>;
  }, []);

  const toNullableString = useCallback((value: unknown): string | null => {
    if (value === null || value === undefined) return null;
    if (typeof value === 'string') return value;
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    return null;
  }, []);

  const toDeliveryCashRows = useCallback((payload: unknown): DeliveryCashTransactionRecord[] => {
    const payloadRecord = asRecord(payload);
    const nestedData = asRecord(payloadRecord?.data);
    const rows: unknown[] = Array.isArray(payload)
      ? payload
      : Array.isArray(nestedData?.data)
        ? nestedData.data
        : Array.isArray(payloadRecord?.data)
          ? payloadRecord.data
          : [];

    const mapped: DeliveryCashTransactionRecord[] = [];
    for (const row of rows) {
      const tx = asRecord(row);
      if (!tx) continue;
      mapped.push({
        id: (typeof tx.id === 'number' || typeof tx.id === 'string') ? tx.id : 0,
        date: String(tx.date || ''),
        type: tx.type === 'in' ? 'in' : 'out',
        amount: Number(tx.amount || 0),
        reference: toNullableString(tx.reference),
        note: toNullableString(tx.note),
      });
    }

    return mapped;
  }, [asRecord, toNullableString]);

  const toLoadExpenseRows = useCallback((payload: unknown): LoadExpenseRecord[] => {
    const payloadRecord = asRecord(payload);
    const rows: unknown[] = Array.isArray(payload)
      ? payload
      : Array.isArray(payloadRecord?.data)
        ? payloadRecord.data
        : [];

    const mapped: LoadExpenseRecord[] = [];
    for (const row of rows) {
      const expense = asRecord(row);
      if (!expense) continue;
      mapped.push({
        id: (typeof expense.id === 'number' || typeof expense.id === 'string') ? expense.id : 0,
        load_id: Number(expense.load_id || 0),
        expense_date: String(expense.expense_date || ''),
        expense_type: String(expense.expense_type || 'other'),
        amount: Number(expense.amount || 0),
        reference: toNullableString(expense.reference),
        note: toNullableString(expense.note),
      });
    }

    return mapped;
  }, [asRecord, toNullableString]);

  const calculateDeliveryCashBalance = useCallback((transactions: DeliveryCashTransactionRecord[]) => {
    return transactions.reduce((sum, tx) => {
      const amount = Number(tx.amount || 0);
      return tx.type === 'in' ? sum + amount : sum - amount;
    }, 0);
  }, []);

  const formatExpenseCategory = (value?: string | null) => {
    const raw = String(value || '').trim();
    if (!raw) return 'Other';
    return raw
      .split('_')
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ');
  };

  const extractApiErrorMessage = (error: unknown, fallback: string): string => {
    const errorRecord = error && typeof error === 'object' ? (error as Record<string, unknown>) : null;
    const response = errorRecord?.response && typeof errorRecord.response === 'object'
      ? (errorRecord.response as Record<string, unknown>)
      : null;
    const responseData = response?.data && typeof response.data === 'object'
      ? (response.data as Record<string, unknown>)
      : null;
    const apiMessage = typeof responseData?.message === 'string' ? responseData.message : fallback;
    const errorsObject = responseData?.errors && typeof responseData.errors === 'object'
      ? (responseData.errors as Record<string, unknown>)
      : null;
    const firstErrorEntry = errorsObject ? Object.values(errorsObject)[0] : null;
    if (Array.isArray(firstErrorEntry) && firstErrorEntry.length > 0 && typeof firstErrorEntry[0] === 'string') {
      return firstErrorEntry[0];
    }
    return apiMessage;
  };

  const refreshDeliveryCashForLoad = useCallback(async (loadId?: number) => {
    const response = await axios.get('/api/delivery-cash-transactions', {
      headers: {
        Authorization: `Bearer ${token}`,
      },
      params: { per_page: 1000 },
    });

    const allTransactions = toDeliveryCashRows(response.data);
    setDeliveryCashBalance(calculateDeliveryCashBalance(allTransactions));

    if (loadId) {
      const expensesRes = await axios.get(`/api/vehicle-loading/loads/${loadId}/expenses`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      setLoadExpenses(toLoadExpenseRows(expensesRes.data));
    }
  }, [calculateDeliveryCashBalance, toDeliveryCashRows, toLoadExpenseRows, token]);

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) {
      router.push('/');
    } else {
      setToken(storedToken);
    }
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
    const hiddenKeys = vehicleLoadingLoadsWidgetItems.map((item) => item.id).filter((key) => widgetVisibility[key] === false);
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
    const fallbackWidgetKey = vehicleLoadingLoadsWidgetItems[0]?.id || 'vehicle-loading-loads-hero-card';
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

  const fetchLoads = useCallback(async () => {
    try {
      setLoading(true);
      const response = await axios.get('/api/vehicle-loading/loads', {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      setLoads(response.data);
      setLoading(false);
    } catch (error) {
      console.error('Error fetching loads:', error);
      setLoading(false);
    }
  }, [token]);

  const fetchVehicles = useCallback(async () => {
    try {
      const response = await axios.get('/api/vehicle-loading/vehicles', {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      setVehicles(Array.isArray(response.data) ? response.data : (response.data.data || []));
    } catch (error) {
      console.error('Error fetching vehicles:', error);
      setVehicles([]);
    }
  }, [token]);

  const fetchDrivers = useCallback(async () => {
    try {
      const response = await axios.get('/api/hr/employees', {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const responseData = response.data && typeof response.data === 'object' ? response.data as Record<string, unknown> : null;
      const employeeRows = Array.isArray(response.data)
        ? response.data
        : (Array.isArray(responseData?.data) ? responseData.data : []);
      const normalizedEmployees = employeeRows
        .map((employee) => {
          const row = employee && typeof employee === 'object' ? employee as Record<string, unknown> : null;
          if (!row) return null;
          const designation = row.designation && typeof row.designation === 'object'
            ? row.designation as Record<string, unknown>
            : null;
          return {
            id: Number(row.id || 0),
            first_name: String(row.first_name || ''),
            last_name: String(row.last_name || ''),
            employee_code: String(row.employee_code || ''),
            designation_name: String(designation?.name || '').toLowerCase(),
          };
        })
        .filter((employee): employee is Driver & { designation_name: string } => Boolean(employee && employee.id > 0));

      setDrivers(normalizedEmployees.filter((employee) => employee.designation_name.includes('driver')));
      setSalesRefs(normalizedEmployees.filter((employee) => employee.designation_name.includes('sales')));
    } catch (error) {
      console.error('Error fetching drivers:', error);
      setDrivers([]);
      setSalesRefs([]);
    }
  }, [token]);

  const fetchRoutes = useCallback(async () => {
    try {
      const response = await axios.get('/api/vehicle-loading/routes', {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      setRoutes(Array.isArray(response.data) ? response.data : (response.data.data || []));
    } catch (error) {
      console.error('Error fetching routes:', error);
      setRoutes([]);
    }
  }, [token]);

  useEffect(() => {
    if (!token) return;

    fetchLoads();
    fetchVehicles();
    fetchDrivers();
    fetchRoutes();
    fetchWidgetVisibility(token);
    refreshDeliveryCashForLoad().catch((error) => {
      console.error('Error fetching delivery cash transactions:', error);
    });
  }, [token, fetchLoads, fetchVehicles, fetchDrivers, fetchRoutes, fetchWidgetVisibility, refreshDeliveryCashForLoad]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        load_number: formData.load_number,
        vehicle_id: parseInt(formData.vehicle_id),
        driver_id: parseInt(formData.driver_id),
        sales_ref_id: formData.sales_ref_id ? parseInt(formData.sales_ref_id) : null,
        route_id: parseInt(formData.route_id),
        load_date: formData.load_date,
        notes: formData.notes ?? ''
      };

      if (editingLoad) {
        await axios.put(`/api/vehicle-loading/loads/${editingLoad.id}`, payload, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });
      } else {
        await axios.post('/api/vehicle-loading/loads', payload, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });
      }

      setShowModal(false);
      setEditingLoad(null);
      resetForm();
      fetchLoads(); // Refresh the list
    } catch (error) {
      console.error('Error saving load:', error);
    }
  };

  const resetForm = () => {
    setFormData({
      load_number: '',
      vehicle_id: '',
      driver_id: '',
      sales_ref_id: '',
      route_id: '',
      load_date: '',
      notes: ''
    });
  };

  const generateLoadNumber = () => {
    const currentYear = new Date().getFullYear();
    const prefix = `VL-${currentYear}-`;
    
    // Find the highest number for the current year
    const currentYearLoads = loads.filter(load => load.load_number.startsWith(prefix));
    let nextNumber = 1;
    
    if (currentYearLoads.length > 0) {
      const numbers = currentYearLoads.map(load => {
        const parts = load.load_number.split('-');
        return parseInt(parts[2]) || 0;
      });
      nextNumber = Math.max(...numbers) + 1;
    }
    
    return `${prefix}${nextNumber.toString().padStart(3, '0')}`;
  };

  const handleEdit = (load: Load) => {
    setEditingLoad(load);
    setFormData({
      load_number: load.load_number,
      vehicle_id: load.vehicle_id.toString(),
      driver_id: load.driver_id.toString(),
      sales_ref_id: load.sales_ref_id ? load.sales_ref_id.toString() : '',
      route_id: load.route_id.toString(),
      load_date: load.load_date,
      notes: load.notes ?? ''
    });
    setShowModal(true);
  };

  const handleDelete = async (id: number) => {
    try {
      await axios.delete(`/api/vehicle-loading/loads/${id}`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      fetchLoads(); // Refresh the list
    } catch (error) {
      console.error('Error deleting load:', error);
      showAlertModal('Delete Load Failed', 'Failed to delete load.');
    }
  };

  const handleCompleteLoad = async (
    load: Load,
    addBalanceToMainStock: boolean,
    addCollectedCashToMainAccount: boolean
  ) => {
    await axios.post(`/api/vehicle-loading/loads/${load.id}/complete`, {
      add_balance_to_main_stock: addBalanceToMainStock,
      add_collected_cash_to_main_account: addCollectedCashToMainAccount,
    }, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    await fetchLoads();
  };

  const handleViewDetails = async (loadId: number, mode: 'view' | 'complete' = 'view') => {
    try {
      setDetailsMode(mode);
      setShowDetailsModal(true);
      setDetailsLoading(true);
      setDetailsCompleting(false);
      setSelectedLoadDetails(null);
      setSelectedLoadItems([]);
      setLoadInvoices([]);
      setLoadPayments([]);
      setRelatedOutstandingPayments([]);
      setLoadExpenses([]);
      setDeliverySummary(null);
      setExpenseError('');
      setExpenseSuccess('');
      setExpenseForm({
        date: new Date().toISOString().split('T')[0],
        category: 'fuel',
        amount: '',
        note: ''
      });

      const [loadRes, itemsRes, summaryRes, invoicesRes, paymentsRes] = await Promise.all([
        axios.get(`/api/vehicle-loading/loads/${loadId}`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
          timeout: 30000,
        }),
        axios.get('/api/vehicle-loading/load-items', {
          headers: {
            Authorization: `Bearer ${token}`,
          },
          params: { load_id: loadId },
          timeout: 30000,
        }),
        axios.get(`/api/vehicle-loading/loads/${loadId}/delivery-summary`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
          timeout: 30000,
        }).catch(() => null),
        axios.get<DistributionInvoiceListResponse>('/api/distribution/invoices', {
          headers: {
            Authorization: `Bearer ${token}`,
          },
          params: { load_id: loadId, per_page: 500, exclude_cancelled: 1 },
          timeout: 30000,
        }).catch(() => null),
        axios.get<DistributionPaymentListResponse>('/api/distribution/payments', {
          headers: {
            Authorization: `Bearer ${token}`,
          },
          params: { load_id: loadId, per_page: 500 },
          timeout: 30000,
        }).catch(() => null),
      ]);

      setSelectedLoadDetails(loadRes.data);
      const loadItems = Array.isArray(itemsRes.data) ? itemsRes.data : [];
      setSelectedLoadItems(loadItems);

      const loadInvoices = invoicesRes?.data?.data?.data || [];
      setLoadInvoices(loadInvoices);

      const loadPaymentRows = paymentsRes?.data?.data?.data || [];
      setLoadPayments(loadPaymentRows);

      const outstandingGroupKeys = new Set(
        (loadPaymentRows as DistributionPaymentRecord[])
          .filter((pay) => isOutstandingCollectionNote(pay.notes))
          .map((pay) => toPaymentGroupKey(pay.payment_number))
          .filter(Boolean)
      );

      if (outstandingGroupKeys.size > 0) {
        const allPaymentsRes = await axios.get<DistributionPaymentListResponse>('/api/distribution/payments', {
          headers: {
            Authorization: `Bearer ${token}`,
          },
          params: { per_page: 1000 },
          timeout: 30000,
        }).catch(() => null);

        const allPaymentRows = allPaymentsRes?.data?.data?.data || [];
        const loadPaymentIdSet = new Set((loadPaymentRows as DistributionPaymentRecord[]).map((pay) => Number(pay.id || 0)));
        const relatedRows = (allPaymentRows as DistributionPaymentRecord[]).filter((pay) => {
          const paymentId = Number(pay.id || 0);
          if (loadPaymentIdSet.has(paymentId)) return false;
          const groupKey = toPaymentGroupKey(pay.payment_number);
          return groupKey !== '' && outstandingGroupKeys.has(groupKey);
        });

        setRelatedOutstandingPayments(relatedRows);
      } else {
        setRelatedOutstandingPayments([]);
      }

      await refreshDeliveryCashForLoad(loadId);

      if (summaryRes && summaryRes.data && summaryRes.data.data) {
        setDeliverySummary(summaryRes.data.data as LoadDeliverySummary);
      }
    } catch (error) {
      console.error('Error fetching load details:', error);
      showAlertModal('Load Details Failed', 'Failed to load vehicle load details.');
      setShowDetailsModal(false);
    } finally {
      setDetailsLoading(false);
    }
  };

  const handleCompleteFromDetails = async () => {
    if (!selectedLoadDetails) return;
    setPendingStockAddDecision(null);
    setCashTransferDecisionOpen(false);
    setCompleteDecisionOpen(true);
  };

  const completeWithDecision = async (addBalanceToMainStock: boolean, addCollectedCashToMainAccount: boolean) => {
    if (!selectedLoadDetails) return;

    try {
      setDetailsCompleting(true);
      await handleCompleteLoad(selectedLoadDetails, addBalanceToMainStock, addCollectedCashToMainAccount);
      setCompleteDecisionOpen(false);
      setCashTransferDecisionOpen(false);
      setPendingStockAddDecision(null);
      setShowDetailsModal(false);
      setSelectedLoadDetails(null);
      setSelectedLoadItems([]);
      setLoadInvoices([]);
      setLoadPayments([]);
      setRelatedOutstandingPayments([]);
      setLoadExpenses([]);
      setExpenseError('');
      setExpenseSuccess('');
    } catch (error: unknown) {
      console.error('Error completing load:', error);
      showAlertModal('Complete Load Failed', extractApiErrorMessage(error, 'Failed to complete load'));
    } finally {
      setDetailsCompleting(false);
    }
  };

  const handleAddLoadExpense = async () => {
    if (!selectedLoadDetails) return;

    const amount = Number(expenseForm.amount || 0);
    if (!expenseForm.date || Number.isNaN(amount) || amount <= 0) {
      setExpenseError('Enter a valid date and expense amount.');
      setExpenseSuccess('');
      return;
    }

    if (amount > deliveryCashBalance) {
      setExpenseError('Insufficient delivery cash balance for this expense.');
      setExpenseSuccess('');
      return;
    }

    const trimmedNote = expenseForm.note.trim();
    const payloadNote = trimmedNote || `Payment for ${expenseForm.category.replace('_', ' ')}`;

    try {
      setExpenseSaving(true);
      setExpenseError('');
      setExpenseSuccess('');

      await axios.post(`/api/vehicle-loading/loads/${selectedLoadDetails.id}/expenses`, {
        expense_date: expenseForm.date,
        expense_type: expenseForm.category,
        amount,
        reference: `LDEX-${selectedLoadDetails.id}-${Date.now()}`,
        note: payloadNote,
      }, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      await refreshDeliveryCashForLoad(selectedLoadDetails.id);
      setExpenseForm((prev) => ({
        ...prev,
        amount: '',
        note: ''
      }));
      setExpenseSuccess('Load expense recorded and deducted from delivery cash account.');
    } catch (error) {
      console.error('Error adding load expense:', error);
      setExpenseError('Failed to record load expense.');
      setExpenseSuccess('');
    } finally {
      setExpenseSaving(false);
    }
  };

  const handlePrintDetails = () => {
    if (!selectedLoadDetails) return;

    const win = window.open('', '_blank', 'width=1000,height=800');
    if (!win) {
      showAlertModal('Print Failed', 'Unable to open print window. Please allow popups.');
      return;
    }

    const rows = selectedLoadItems
      .map((item) => `
        <tr>
          <td style="padding:8px;border:1px solid #ddd;">${escapeHtml(item.product_code)}</td>
          <td style="padding:8px;border:1px solid #ddd;">${escapeHtml(item.name)}</td>
          <td style="padding:8px;border:1px solid #ddd;">${escapeHtml(item.type)}</td>
          <td style="padding:8px;border:1px solid #ddd;text-align:right;">${escapeHtml(Number(item.qty).toFixed(2))}</td>
          <td style="padding:8px;border:1px solid #ddd;text-align:right;">${escapeHtml(Number(item.sell_price).toFixed(2))}</td>
        </tr>
      `)
      .join('');

    win.document.write(`
      <html>
        <head>
          <title>Load ${escapeHtml(selectedLoadDetails.load_number)}</title><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,100..1000;1,9..40,100..1000&display=swap" rel="stylesheet">
        </head>
        <body style="font-family: &quot;DM Sans&quot;, sans-serif; padding: 20px; color: #111;">
          <h2 style="margin-bottom: 6px;">Vehicle Load Details</h2>
          <p style="margin: 2px 0;"><strong>Load Number:</strong> ${escapeHtml(selectedLoadDetails.load_number)}</p>
          <p style="margin: 2px 0;"><strong>Status:</strong> ${escapeHtml(selectedLoadDetails.status.replace('_', ' '))}</p>
          <p style="margin: 2px 0;"><strong>Load Date:</strong> ${escapeHtml(new Date(selectedLoadDetails.load_date).toLocaleDateString())}</p>
          <p style="margin: 2px 0;"><strong>Delivery Date:</strong> ${escapeHtml(getDeliveryDateDisplay(selectedLoadDetails))}</p>
          <p style="margin: 2px 0;"><strong>Vehicle:</strong> ${escapeHtml(selectedLoadDetails.vehicle?.registration_number || '-')} (${escapeHtml(selectedLoadDetails.vehicle?.type || '-')})</p>
          <p style="margin: 2px 0;"><strong>Driver:</strong> ${escapeHtml(getDriverDisplayName(selectedLoadDetails))}</p>
          <p style="margin: 2px 0;"><strong>Sales Ref:</strong> ${escapeHtml(selectedLoadDetails.sales_ref?.name || `${selectedLoadDetails.sales_ref?.first_name || ''} ${selectedLoadDetails.sales_ref?.last_name || ''}`.trim() || '-')}</p>
          <p style="margin: 2px 0;"><strong>Route:</strong> ${escapeHtml(selectedLoadDetails.route?.name || '-')} (${escapeHtml(selectedLoadDetails.route?.origin || '-')} → ${escapeHtml(selectedLoadDetails.route?.destination || '-')})</p>
          <p style="margin: 2px 0;"><strong>Total Weight:</strong> ${escapeHtml(Number(selectedLoadDetails.total_weight).toFixed(2))} kg</p>
          <p style="margin: 2px 0;"><strong>Notes:</strong> ${escapeHtml(selectedLoadDetails.notes || '-')}</p>

          <h3 style="margin-top: 16px;">Load Items</h3>
          <table style="margin-top: 8px; width: 100%; border-collapse: collapse;">
            <thead>
              <tr>
                <th style="padding:8px;border:1px solid #ddd;text-align:left;">Product Code</th>
                <th style="padding:8px;border:1px solid #ddd;text-align:left;">Name</th>
                <th style="padding:8px;border:1px solid #ddd;text-align:left;">Type</th>
                <th style="padding:8px;border:1px solid #ddd;text-align:right;">Qty</th>
                <th style="padding:8px;border:1px solid #ddd;text-align:right;">Sell Price</th>
              </tr>
            </thead>
            <tbody>
              ${rows || '<tr><td colspan="5" style="padding:8px;border:1px solid #ddd;text-align:center;">No items found</td></tr>'}
            </tbody>
          </table>
        </body>
      </html>
    `);

    win.document.close();
    win.focus();
    win.print();
  };

  const handleDownloadDetails = () => {
    if (!selectedLoadDetails) return;

    const header = [
      'Load Number',
      'Status',
      'Load Date',
      'Delivery Date',
      'Vehicle',
      'Driver',
      'Sales Ref',
      'Route',
      'Total Weight (kg)',
      'Product Code',
      'Item Name',
      'Type',
      'Qty',
      'Sell Price',
      'Notes',
    ];

    const escapeCsv = (value: string) => `"${value.replace(/"/g, '""')}"`;
    const common = [
      selectedLoadDetails.load_number,
      selectedLoadDetails.status,
      selectedLoadDetails.load_date,
      getDeliveryDateDisplay(selectedLoadDetails),
      selectedLoadDetails.vehicle?.registration_number || '',
      getDriverDisplayName(selectedLoadDetails),
      selectedLoadDetails.sales_ref?.name || `${selectedLoadDetails.sales_ref?.first_name || ''} ${selectedLoadDetails.sales_ref?.last_name || ''}`.trim(),
      selectedLoadDetails.route?.name || '',
      Number(selectedLoadDetails.total_weight).toFixed(2),
    ];

    const rows = selectedLoadItems.length > 0
      ? selectedLoadItems.map((item) => [
          ...common,
          item.product_code,
          item.name,
          item.type,
          Number(item.qty).toFixed(2),
          Number(item.sell_price).toFixed(2),
          selectedLoadDetails.notes || '',
        ])
      : [[...common, '', '', '', '', '', selectedLoadDetails.notes || '']];

    const csvContent = [header, ...rows]
      .map((row) => row.map((cell) => escapeCsv(String(cell))).join(','))
      .join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `${selectedLoadDetails.load_number}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const getStatusColor = (load: Load) => {
    const status = load.status;
    if (status === 'delivered' && load.has_vehicle_balance) {
      return 'border border-stone-200 bg-stone-100 text-stone-800';
    }

    switch (status) {
      case 'pending': return 'border border-amber-200 bg-amber-100 text-amber-700';
      case 'in_transit': return 'border border-blue-200 bg-blue-100 text-blue-700';
      case 'delivered': return 'border border-emerald-200 bg-emerald-100 text-emerald-700';
      case 'cancelled': return 'border border-rose-200 bg-rose-100 text-rose-700';
      default: return 'border border-stone-200 bg-stone-100 text-stone-700';
    }
  };

  const getOrderedRoutesForLoad = (load: Load): LoadRouteEntry[] => {
    const routeRows = Array.isArray(load.load_routes) ? [...load.load_routes] : [];
    if (routeRows.length > 0) {
      return routeRows.sort((a, b) => Number(a.sequence_no || 0) - Number(b.sequence_no || 0));
    }

    if (load.route) {
      return [{
        id: 0,
        load_id: load.id,
        route_id: load.route_id,
        sequence_no: 1,
        is_primary: true,
        route: load.route,
      }];
    }

    return [];
  };

  const getRouteDisplayLabel = (load: Load) => {
    const ordered = getOrderedRoutesForLoad(load);
    if (ordered.length === 0) return '-';
    const first = ordered[0];
    const firstName = first.route?.name || load.route?.name || '-';
    if (ordered.length <= 1) return firstName;
    return `${firstName} (+${ordered.length - 1} more)`;
  };

  const getRouteTooltip = (load: Load) => {
    const ordered = getOrderedRoutesForLoad(load);
    if (ordered.length === 0) return 'No allocated routes';

    return ordered
      .map((entry, index) => {
        const route = entry.route;
        const routeName = route?.name || `Route ${index + 1}`;
        const path = [route?.origin, route?.destination].filter(Boolean).join(' to ');
        return `${index + 1}. ${routeName}${path ? ` (${path})` : ''}`;
      })
      .join('\n');
  };

  const getDriverDisplayName = (load: Load | null | undefined) => {
    const directName = String(load?.driver?.name || '').trim();
    if (directName) return directName;

    const firstName = String(load?.driver?.first_name || '').trim();
    const lastName = String(load?.driver?.last_name || '').trim();
    const fullName = `${firstName} ${lastName}`.trim();
    if (fullName) return fullName;

    const fallbackDriver = drivers.find((driver) => Number(driver.id) === Number(load?.driver_id || 0));
    if (fallbackDriver) {
      return `${fallbackDriver.employee_code} - ${fallbackDriver.first_name} ${fallbackDriver.last_name}`.trim();
    }

    return '-';
  };

  const getDeliveryDateDisplay = (load: Load | null | undefined) => {
    if (!load) return '-';
    if (load.delivery_date) return new Date(load.delivery_date).toLocaleDateString();
    if (load.status === 'delivered') return new Date(load.load_date).toLocaleDateString();
    return 'Pending completion';
  };

  const applyUpdatedLoadState = (updatedLoad: Load) => {
    if (!updatedLoad?.id) return;

    setLoads((prev) => prev.map((row) => (row.id === updatedLoad.id ? updatedLoad : row)));

    if (editingLoad && editingLoad.id === updatedLoad.id) {
      setEditingLoad(updatedLoad);
    }

    if (routeAssignLoad && routeAssignLoad.id === updatedLoad.id) {
      setRouteAssignLoad(updatedLoad);
    }

    if (selectedLoadDetails && selectedLoadDetails.id === updatedLoad.id) {
      setSelectedLoadDetails(updatedLoad);
    }
  };

  const openAddRouteModal = (load: Load) => {
    setRouteAssignLoad(load);
    setAdditionalRouteId('');
    setRouteAssignError('');
    setShowAddRouteModal(true);
  };

  const handleAssignAdditionalRoute = async () => {
    if (!routeAssignLoad) return;
    if (!additionalRouteId) {
      setRouteAssignError('Please select a route.');
      return;
    }

    try {
      setRouteAssigning(true);
      setRouteAssignError('');

      const response = await axios.post(`/api/vehicle-loading/loads/${routeAssignLoad.id}/routes`, {
        route_id: Number(additionalRouteId),
      }, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      const updatedLoad = (response?.data?.load || null) as Load | null;
      if (updatedLoad) {
        applyUpdatedLoadState(updatedLoad);
      } else {
        await fetchLoads();
      }

      setShowAddRouteModal(false);
      setRouteAssignLoad(null);
      setAdditionalRouteId('');
      setRouteAssignError('');
    } catch (error: unknown) {
      setRouteAssignError(extractApiErrorMessage(error, 'Failed to add additional route.'));
    } finally {
      setRouteAssigning(false);
    }
  };

  const handleRemoveAdditionalRoute = async (load: Load, routeEntry: LoadRouteEntry) => {
    if (!routeEntry?.id || routeEntry.is_primary) return;

    try {
      setRouteRemovingId(routeEntry.id);
      setRouteAssignError('');

      const response = await axios.delete(`/api/vehicle-loading/loads/${load.id}/routes/${routeEntry.id}`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      const updatedLoad = (response?.data?.load || null) as Load | null;
      if (updatedLoad) {
        applyUpdatedLoadState(updatedLoad);
      } else {
        await fetchLoads();
      }
    } catch (error: unknown) {
      setRouteAssignError(extractApiErrorMessage(error, 'Failed to remove route.'));
    } finally {
      setRouteRemovingId(null);
    }
  };

  const modalInputClass = 'w-full rounded-xl border border-emerald-200/80 bg-white px-3.5 py-2.5 text-sm text-stone-900 shadow-sm placeholder:text-stone-400 transition focus:border-emerald-400 focus:outline-none focus:ring-4 focus:ring-emerald-100';
  const modalInputReadonlyClass = 'w-full rounded-xl border border-stone-200 bg-stone-100 px-3.5 py-2.5 text-sm text-stone-600 shadow-sm cursor-not-allowed';
  const modalSectionClass = 'rounded-lg border border-stone-200 bg-white p-4 shadow-sm';
  const modalLabelClass = 'mb-1.5 block text-xs font-semibold text-stone-500';
  const detailsCardClass = 'rounded-xl border border-stone-200 bg-white p-3 shadow-sm';
  const detailsTableWrapClass = 'overflow-x-auto rounded-lg border border-stone-200 bg-white shadow-sm';

  const filteredLoads = useMemo(() => {
    return loads.filter((load) => {
      const haystack = `${load.load_number} ${load.vehicle?.registration_number || ''} ${load.driver?.name || ''} ${load.route?.name || ''} ${load.notes || ''}`.toLowerCase();
      const matchesSearch = haystack.includes(searchTerm.toLowerCase());
      const matchesStatus = statusFilter === 'all' || load.status === statusFilter;
      return matchesSearch && matchesStatus;
    });
  }, [loads, searchTerm, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredLoads.length / PAGE_SIZE));

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, statusFilter]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const paginatedLoads = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return filteredLoads.slice(start, start + PAGE_SIZE);
  }, [filteredLoads, currentPage]);

  const visiblePages = useMemo(() => {
    const maxVisible = 5;
    if (totalPages <= maxVisible) {
      return Array.from({ length: totalPages }, (_, index) => index + 1);
    }

    const half = Math.floor(maxVisible / 2);
    let start = Math.max(1, currentPage - half);
    const end = Math.min(totalPages, start + maxVisible - 1);
    start = Math.max(1, end - maxVisible + 1);

    return Array.from({ length: end - start + 1 }, (_, index) => start + index);
  }, [currentPage, totalPages]);

  const rowStart = filteredLoads.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1;
  const rowEnd = Math.min(currentPage * PAGE_SIZE, filteredLoads.length);
  const isLoadsTableHeadingsVisible = isWidgetVisible('vehicle-loading-loads-table-headings');
  const isLoadsTableActionsVisible = isWidgetVisible('vehicle-loading-loads-row-action-buttons');

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <PageSkeleton />
      </div>
    );
  }

  return (
    <div className="relative space-y-6">
      {isWidgetVisible('vehicle-loading-loads-hero-card') && <section className="page-enter">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-stone-900">Loads</h2>
            <p className="mt-1 text-sm text-stone-600">Plan, track, and review vehicle loads with delivery status visibility.</p>
          </div>
          <button
            onClick={() => {
              setEditingLoad(null);
              resetForm();
              setFormData((prev) => ({ ...prev, load_number: generateLoadNumber() }));
              setShowModal(true);
            }}
            className="rounded-xl bg-stone-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-stone-700"
          >
            Add New Load
          </button>
        </div>
        {!widgetControlsLocked && <div className="mt-3"><button type="button" onClick={() => stageWidgetVisibilityChange('vehicle-loading-loads-hero-card', false)} className="rounded-md px-1.5 py-0.5 text-sm text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Hide" title="Hide">×</button></div>}
      </section>}

      {isWidgetVisible('vehicle-loading-loads-filters-card') && <section className="rounded-lg border border-stone-200 bg-white p-5">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-[1fr_220px]">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-stone-500">Search Loads</label>
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search by load no, vehicle, driver, route or notes"
              className="w-full rounded-md border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 placeholder:text-stone-400 transition focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-stone-500">Status Filter</label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | Load['status'])}
              className="w-full rounded-md border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 transition focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
            >
              <option value="all">All Status</option>
              <option value="pending">Pending</option>
              <option value="in_transit">In Transit</option>
              <option value="delivered">Delivered</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
        </div>
        {!widgetControlsLocked && <div className="mt-3"><button type="button" onClick={() => stageWidgetVisibilityChange('vehicle-loading-loads-filters-card', false)} className="rounded-md px-1.5 py-0.5 text-sm text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Hide" title="Hide">×</button></div>}
      </section>}

      {isWidgetVisible('vehicle-loading-loads-table-card') && <section className="overflow-hidden rounded-lg border border-stone-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200/80 px-5 py-4">
          <h2 className="text-lg font-semibold text-stone-900">Load Preview Table</h2>
          <div className="text-sm text-stone-600">Showing {rowStart} to {rowEnd} of {filteredLoads.length}</div>
        </div>
        {!widgetControlsLocked && <div className="flex flex-wrap gap-2 border-b border-stone-200/70 px-5 py-3"><button type="button" onClick={() => stageWidgetVisibilityChange('vehicle-loading-loads-table-headings', false)} disabled={!isLoadsTableHeadingsVisible} className="rounded-md border border-stone-300 bg-white px-2 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-100 disabled:opacity-50">✕ Headings</button><button type="button" onClick={() => stageWidgetVisibilityChange('vehicle-loading-loads-row-action-buttons', false)} disabled={!isLoadsTableActionsVisible} className="rounded-md border border-stone-300 bg-white px-2 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-100 disabled:opacity-50">✕ Action Buttons</button></div>}

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-stone-200">
            {isLoadsTableHeadingsVisible && <thead className="bg-stone-100/80">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                  Load Number
                </th>
                <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                  Vehicle
                </th>
                <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                  Driver
                </th>
                <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                  Route
                </th>
                <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                  Status
                </th>
                <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                  Weight (kg)
                </th>
                {isLoadsTableActionsVisible && <th className="px-6 py-3 text-left text-xs font-semibold text-stone-500">
                  Actions
                </th>}
              </tr>
            </thead>}
            <tbody className="bg-white divide-y divide-stone-100">
              {paginatedLoads.map((load) => (
                <tr key={load.id} className="transition hover:bg-emerald-50/35">
                  <td className="px-6 py-4 whitespace-nowrap text-sm font-semibold text-stone-900">
                    {load.load_number}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-stone-700">
                    {load.vehicle?.registration_number || '-'}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-stone-700">
                    {getDriverDisplayName(load)}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-stone-700">
                    <span
                      title={getRouteTooltip(load)}
                      aria-label={`Allocated routes: ${getRouteTooltip(load).replace(/\n/g, ', ')}`}
                      className="inline-block max-w-xs cursor-help truncate border-b border-dashed border-stone-300"
                    >
                      {getRouteDisplayLabel(load)}
                    </span>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${getStatusColor(load)}`}>
                      {load.status === 'delivered' && load.has_vehicle_balance
                        ? 'delivered (balance in vehicle)'
                        : load.status.replace('_', ' ')}
                    </span>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-stone-700">
                    {load.total_weight.toLocaleString()}
                  </td>
                  {isLoadsTableActionsVisible && <td className="px-6 py-4 whitespace-nowrap text-sm font-medium">
                    <button
                      onClick={() => handleViewDetails(load.id)}
                      className="text-green-600 hover:text-green-900 mr-4"
                    >
                      View
                    </button>
                    <button
                      onClick={() => handleViewDetails(load.id)}
                      className="text-cyan-600 hover:text-cyan-900 mr-4"
                    >
                      Expense
                    </button>
                    {load.status !== 'delivered' && load.status !== 'cancelled' && (
                      <button
                        onClick={() => handleViewDetails(load.id, 'complete')}
                        className="text-emerald-600 hover:text-emerald-900 mr-4"
                      >
                        Complete
                      </button>
                    )}
                    <button
                      onClick={() => handleEdit(load)}
                      className="text-indigo-600 hover:text-indigo-900 mr-4"
                    >
                      Edit
                    </button>
                    <button
                      onClick={() => openAddRouteModal(load)}
                      className="text-violet-600 hover:text-violet-900 mr-4"
                    >
                      Add Route
                    </button>
                    <button
                      onClick={() => setConfirmAction({ type: 'delete', load })}
                      className="text-red-600 hover:text-red-900"
                    >
                      Delete
                    </button>
                  </td>}
                </tr>
              ))}

              {paginatedLoads.length === 0 && (
                <tr>
                  <td colSpan={isLoadsTableActionsVisible ? 7 : 6} className="px-6 py-10 text-center">
                    <div className="text-base font-medium text-stone-800">No Loads Found</div>
                    <p className="mt-1 text-sm text-stone-500">
                      {searchTerm || statusFilter !== 'all'
                        ? 'Try adjusting your search or filter criteria.'
                        : 'Add your first load to get started.'}
                    </p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-col gap-3 border-t border-stone-200/80 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-sm text-stone-600">Page {currentPage} of {totalPages}</div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCurrentPage((prev) => Math.max(prev - 1, 1))}
              disabled={currentPage === 1}
              className="rounded-lg border border-stone-200 px-3 py-1.5 text-sm text-stone-700 transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Previous
            </button>

            {visiblePages.map((pageNo) => (
              <button
                key={pageNo}
                type="button"
                onClick={() => setCurrentPage(pageNo)}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                  currentPage === pageNo
                    ? 'bg-emerald-600 text-white'
                    : 'border border-stone-200 text-stone-700 hover:bg-stone-50'
                }`}
              >
                {pageNo}
              </button>
            ))}

            <button
              type="button"
              onClick={() => setCurrentPage((prev) => Math.min(prev + 1, totalPages))}
              disabled={currentPage === totalPages}
              className="rounded-lg border border-stone-200 px-3 py-1.5 text-sm text-stone-700 transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Next
            </button>
          </div>
        </div>
        {!widgetControlsLocked && <div className="px-5 pb-4"><button type="button" onClick={() => stageWidgetVisibilityChange('vehicle-loading-loads-table-card', false)} className="rounded-md px-1.5 py-0.5 text-sm text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Hide" title="Hide">×</button></div>}
      </section>}

      {isWidgetVisible('vehicle-loading-loads-summary-cards') && <section className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-lg border border-stone-200 bg-white p-5 shadow-sm">
          <p className="text-xs text-stone-500">Pending Loads</p>
          <p className="mt-2 text-3xl font-bold text-stone-900">{loads.filter((load) => load.status === 'pending').length}</p>
        </div>

        <div className="rounded-lg border border-stone-200 bg-white p-5 shadow-sm">
          <p className="text-xs text-stone-500">In Transit</p>
          <p className="mt-2 text-3xl font-bold text-stone-900">{loads.filter((load) => load.status === 'in_transit').length}</p>
        </div>

        <div className="rounded-lg border border-stone-200 bg-white p-5 shadow-sm">
          <p className="text-xs text-stone-500">Delivered</p>
          <p className="mt-2 text-3xl font-bold text-stone-900">{loads.filter((load) => load.status === 'delivered').length}</p>
        </div>

        <div className="rounded-lg border border-stone-200 bg-white p-5 shadow-sm">
          <p className="text-xs text-stone-500">Total Weight</p>
          <p className="mt-2 text-3xl font-bold text-stone-900">
            {loads.reduce((sum, load) => sum + Number(load.total_weight || 0), 0).toFixed(2)} kg
          </p>
        </div>
        {!widgetControlsLocked && <div className="md:col-span-2 xl:col-span-4"><button type="button" onClick={() => stageWidgetVisibilityChange('vehicle-loading-loads-summary-cards', false)} className="rounded-md px-1.5 py-0.5 text-sm text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Hide" title="Hide">×</button></div>}
      </section>}

      {isWidgetVisible('vehicle-loading-loads-details-modal-pane') && showDetailsModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-stone-900/45 px-4 py-8">
          <div className="mx-auto w-full max-w-7xl">
            <div className="overflow-hidden rounded-lg border border-stone-200 bg-white">
            <div className="mt-0">
              <div className="flex items-start justify-between border-b border-stone-200 bg-stone-900 px-6 py-5 text-white">
                <div>
                  <p className="text-xs font-semibold text-emerald-100">Route Intelligence</p>
                  <h3 className="mt-1 text-2xl font-bold">Vehicle Load Details</h3>
                  <p className="mt-1 text-sm text-emerald-50/90">Review operational, payment, and profitability data in one consolidated view.</p>
                </div>
                <button
                  onClick={() => {
                    setShowDetailsModal(false);
                    setSelectedLoadDetails(null);
                    setSelectedLoadItems([]);
                    setLoadInvoices([]);
                    setLoadPayments([]);
                    setLoadExpenses([]);
                    setCompleteDecisionOpen(false);
                    setCashTransferDecisionOpen(false);
                    setPendingStockAddDecision(null);
                    setExpenseError('');
                    setExpenseSuccess('');
                  }}
                  className="rounded-full border border-stone-200 bg-white/20 px-3 py-1.5 text-sm font-semibold text-white transition hover:bg-white/30"
                >
                  Close
                </button>
              </div>

              {detailsLoading ? (
                <div className="py-12 text-center text-stone-600">Loading details...</div>
              ) : !selectedLoadDetails ? (
                <div className="py-12 text-center text-stone-600">No details found.</div>
              ) : (
                <div className="space-y-6 px-6 py-6">
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                    <div className={detailsCardClass}>
                      <p className="text-xs text-stone-500">Load Number</p>
                      <p className="text-sm font-semibold text-stone-900">{selectedLoadDetails.load_number}</p>
                    </div>
                    <div className={detailsCardClass}>
                      <p className="text-xs text-stone-500">Status</p>
                      <p className="text-sm font-semibold text-stone-900">{selectedLoadDetails.status.replace('_', ' ')}</p>
                    </div>
                    <div className={detailsCardClass}>
                      <p className="text-xs text-stone-500">Load Date</p>
                      <p className="text-sm font-semibold text-stone-900">{new Date(selectedLoadDetails.load_date).toLocaleDateString()}</p>
                    </div>
                    <div className={detailsCardClass}>
                      <p className="text-xs text-stone-500">Delivery Date</p>
                      <p className="text-sm font-semibold text-stone-900">
                        {getDeliveryDateDisplay(selectedLoadDetails)}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className={detailsCardClass}>
                      <p className="text-xs text-stone-500">Vehicle</p>
                      <p className="text-sm font-semibold text-stone-900">
                        {selectedLoadDetails.vehicle?.registration_number || '-'} ({selectedLoadDetails.vehicle?.type || '-'})
                      </p>
                    </div>
                    <div className={detailsCardClass}>
                      <p className="text-xs text-stone-500">Driver</p>
                      <p className="text-sm font-semibold text-stone-900">{getDriverDisplayName(selectedLoadDetails)}</p>
                    </div>
                    <div className={detailsCardClass}>
                      <p className="text-xs text-stone-500">Sales Ref</p>
                      <p className="text-sm font-semibold text-stone-900">
                        {selectedLoadDetails.sales_ref?.name || `${selectedLoadDetails.sales_ref?.first_name || ''} ${selectedLoadDetails.sales_ref?.last_name || ''}`.trim() || '-'}
                      </p>
                    </div>
                    <div className={detailsCardClass}>
                      <p className="text-xs text-stone-500">Route</p>
                      <p className="text-sm font-semibold text-stone-900">
                        {selectedLoadDetails.route?.name || '-'} ({selectedLoadDetails.route?.origin || '-'} → {selectedLoadDetails.route?.destination || '-'})
                      </p>
                      {getOrderedRoutesForLoad(selectedLoadDetails).length > 1 && (
                        <div className="mt-2 space-y-1 text-xs text-stone-600">
                          {getOrderedRoutesForLoad(selectedLoadDetails).map((entry) => (
                            <div key={`${selectedLoadDetails.id}-route-${entry.id || entry.sequence_no}`}>
                              Stop {entry.sequence_no}: {entry.route?.name || '-'} ({entry.route?.origin || '-'} → {entry.route?.destination || '-'})
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className={detailsCardClass}>
                      <p className="text-xs text-stone-500">Total Weight</p>
                      <p className="text-sm font-semibold text-stone-900">{Number(selectedLoadDetails.total_weight).toFixed(2)} kg</p>
                    </div>
                    <div className={detailsCardClass}>
                      <p className="text-xs text-stone-500">Total Items</p>
                      <p className="text-sm font-semibold text-stone-900">{selectedLoadItems.length}</p>
                    </div>
                  </div>

                  <div className="rounded-xl border border-stone-200 bg-white p-3">
                    <p className="text-xs text-stone-500 mb-1">Notes</p>
                    <p className="text-sm text-stone-700">{selectedLoadDetails.notes || '-'}</p>
                  </div>

                  <div className="rounded-lg border border-blue-100 bg-white/40 p-4 shadow-sm">
                    <div className="flex flex-col gap-2 border-b border-blue-100 pb-3 md:flex-row md:items-center md:justify-between">
                      <div>
                        <p className="text-xs font-semibold text-blue-600">Load Expenses</p>
                        <h4 className="text-base font-semibold text-blue-900">Fuel and Trip Expenses</h4>
                      </div>
                      <div
                        className="rounded-full border border-blue-200 bg-white px-3 py-1 text-xs font-semibold text-blue-700"
                        title="Company-wide delivery cash balance, not only this load"
                      >
                        Delivery Cash Balance (all loads): {deliveryCashBalance.toFixed(2)}
                      </div>
                    </div>

                    <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-5">
                      <div>
                        <label className="mb-1.5 block text-xs font-semibold text-blue-700">Date</label>
                        <input
                          type="date"
                          value={expenseForm.date}
                          onChange={(e) => setExpenseForm((prev) => ({ ...prev, date: e.target.value }))}
                          className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                        />
                      </div>
                      <div>
                        <label className="mb-1.5 block text-xs font-semibold text-blue-700">Category</label>
                        <select
                          value={expenseForm.category}
                          onChange={(e) => setExpenseForm((prev) => ({ ...prev, category: e.target.value }))}
                          className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                        >
                          <option value="fuel">Fuel</option>
                          <option value="toll">Toll</option>
                          <option value="driver_allowance">Driver Allowance</option>
                          <option value="maintenance">Maintenance</option>
                          <option value="other">Other</option>
                        </select>
                      </div>
                      <div>
                        <label className="mb-1.5 block text-xs font-semibold text-blue-700">Amount</label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={expenseForm.amount}
                          onChange={(e) => setExpenseForm((prev) => ({ ...prev, amount: e.target.value }))}
                          placeholder="0.00"
                          className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                        />
                      </div>
                      <div className="md:col-span-2">
                        <label className="mb-1.5 block text-xs font-semibold text-blue-700">Note</label>
                        <input
                          type="text"
                          value={expenseForm.note}
                          onChange={(e) => setExpenseForm((prev) => ({ ...prev, note: e.target.value }))}
                          placeholder="Fuel refill, toll gate, etc."
                          className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                        />
                      </div>
                    </div>

                    <div className="mt-3 flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                      <div className="text-xs text-blue-700">
                        Posting this expense creates an <span className="font-semibold">out</span> transaction in Delivery Cash.
                      </div>
                      <button
                        type="button"
                        onClick={handleAddLoadExpense}
                        disabled={expenseSaving}
                        className="rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white shadow-md transition hover:bg-stone-700 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {expenseSaving ? 'Saving...' : 'Add Expense'}
                      </button>
                    </div>

                    {expenseError && (
                      <div className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                        {expenseError}
                      </div>
                    )}
                    {expenseSuccess && (
                      <div className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700">
                        {expenseSuccess}
                      </div>
                    )}

                    <div className="mt-4 overflow-x-auto rounded-xl border border-blue-100 bg-white">
                      <table className="min-w-full divide-y divide-blue-100 text-xs">
                        <thead className="bg-blue-50">
                          <tr>
                            <th className="px-3 py-2 text-left font-medium text-blue-700">Date</th>
                            <th className="px-3 py-2 text-left font-medium text-blue-700">Category</th>
                            <th className="px-3 py-2 text-left font-medium text-blue-700">Reference</th>
                            <th className="px-3 py-2 text-left font-medium text-blue-700">Note</th>
                            <th className="px-3 py-2 text-right font-medium text-blue-700">Amount</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-blue-50 bg-white">
                          {loadExpenses.length === 0 ? (
                            <tr>
                              <td colSpan={5} className="px-3 py-6 text-center text-stone-500">
                                No expenses added for this load yet.
                              </td>
                            </tr>
                          ) : (
                            loadExpenses.map((expense) => (
                              <tr key={expense.id}>
                                <td className="px-3 py-2 text-stone-700">{new Date(expense.expense_date).toLocaleDateString()}</td>
                                <td className="px-3 py-2 text-stone-700">{formatExpenseCategory(expense.expense_type)}</td>
                                <td className="px-3 py-2 text-stone-700">{expense.reference || '-'}</td>
                                <td className="px-3 py-2 text-stone-700">{expense.note || '-'}</td>
                                <td className="px-3 py-2 text-right font-semibold text-rose-700">{Number(expense.amount || 0).toFixed(2)}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                        {loadExpenses.length > 0 && (
                          <tfoot className="bg-blue-50">
                            <tr>
                              <td colSpan={4} className="px-3 py-2 text-right font-semibold text-blue-800">Total Expenses</td>
                              <td className="px-3 py-2 text-right font-semibold text-blue-900">
                                {loadExpenses.reduce((sum, expense) => sum + Number(expense.amount || 0), 0).toFixed(2)}
                              </td>
                            </tr>
                          </tfoot>
                        )}
                      </table>
                    </div>
                  </div>

                  {deliverySummary && (
                    <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-4 space-y-3">
                      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2">
                        <h4 className="text-sm font-semibold text-emerald-900">Load Delivery Summary</h4>
                        <p className="text-xs text-emerald-800">
                          Period: {new Date(deliverySummary.period.from).toLocaleDateString()} – {new Date(deliverySummary.period.to).toLocaleDateString()}
                        </p>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
                        <div>
                          <p className="text-xs text-emerald-800">Total Sale (Invoices)</p>
                          <p className="text-base font-semibold text-emerald-900">
                                {Number(loadSummaryPreview.sales || 0).toFixed(2)}
                          </p>
                          <p className="text-xs text-emerald-700">
                            {loadInvoices.length > 0 ? saleInvoices.length : deliverySummary.invoices.count} invoice(s) · DOs and cancelled excluded
                          </p>
                        </div>
                        <div>
                          <p className="text-xs text-emerald-800">Total Collected</p>
                          <p className="text-base font-semibold text-emerald-900">
                            {Number(deliverySummary.payments.total_collected || 0).toFixed(2)}
                          </p>
                          <p className="text-xs text-emerald-700">
                            Cash: {Number(deliverySummary.payments.by_method?.cash?.total || 0).toFixed(2)} ·
                            {' '}Cheque: {Number(deliverySummary.payments.by_method?.check?.total || 0).toFixed(2)} ·
                            {' '}Bank: {Number(deliverySummary.payments.by_method?.bank_transfer?.total || 0).toFixed(2)}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs text-emerald-800">Balance (Approx)</p>
                          <p className="text-base font-semibold text-emerald-900">
                            {Number(loadSummaryPreview.balance || 0).toFixed(2)}
                          </p>
                          <p className="text-xs text-emerald-700">Total sale minus collected payments</p>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-sm mt-3 border-t border-emerald-100 pt-3">
                        <div>
                          <p className="text-xs text-emerald-800">Goods Sold (Net)</p>
                          <p className="text-base font-semibold text-emerald-900">
                            {Number(loadSummaryPreview.goodsNet || 0).toFixed(2)}
                          </p>
                          <p className="text-xs text-emerald-700">
                            After discounts (bill {Number(deliverySummary.invoices.bill_discount || 0).toFixed(2)}). Returns off bills: {Number(deliverySummary.invoices.returns_deducted || 0).toFixed(2)}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs text-emerald-800">Total Cost (Estimate)</p>
                          <p className="text-base font-semibold text-emerald-900">
                            {Number(loadSummaryPreview.cost || 0).toFixed(2)}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs text-emerald-800">Total Profit (Estimate)</p>
                          <p className="text-base font-semibold text-emerald-900">
                            {Number(loadSummaryPreview.profit || 0).toFixed(2)}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs text-emerald-800">Margin % (on goods sold)</p>
                          <p className="text-base font-semibold text-emerald-900">
                            {Number(loadSummaryPreview.marginPct || 0).toFixed(1)}
                            %
                          </p>
                        </div>
                      </div>

                      {deliverySummary.payments.cheques.length > 0 && (
                        <div className="mt-2">
                          <p className="text-xs text-emerald-800 mb-1">Cheque Details</p>
                          <div className="overflow-x-auto border border-emerald-100 rounded-md bg-white">
                            <table className="min-w-full divide-y divide-emerald-100 text-xs">
                              <thead className="bg-emerald-50">
                                <tr>
                                  <th className="px-3 py-2 text-left font-medium text-emerald-800">Number</th>
                                  <th className="px-3 py-2 text-left font-medium text-emerald-800">Date</th>
                                  <th className="px-3 py-2 text-right font-medium text-emerald-800">Amount</th>
                                  <th className="px-3 py-2 text-left font-medium text-emerald-800">Bank</th>
                                  <th className="px-3 py-2 text-left font-medium text-emerald-800">Reference</th>
                                  <th className="px-3 py-2 text-left font-medium text-emerald-800">Status</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-emerald-50">
                                {deliverySummary.payments.cheques.map((chq) => (
                                  <tr key={chq.id}>
                                    <td className="px-3 py-1 text-emerald-900">{chq.payment_number}</td>
                                    <td className="px-3 py-1 text-emerald-900">{new Date(chq.payment_date).toLocaleDateString()}</td>
                                    <td className="px-3 py-1 text-emerald-900 text-right">{Number(chq.amount).toFixed(2)}</td>
                                    <td className="px-3 py-1 text-emerald-900">{chq.bank_name || '-'}</td>
                                    <td className="px-3 py-1 text-emerald-900">{chq.reference_no || '-'}</td>
                                    <td className="px-3 py-1 text-emerald-900 capitalize">{chq.status}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  <div className={detailsTableWrapClass}>
                    <div className="px-4 pt-3 pb-1 border-b border-stone-200 bg-stone-50 flex items-center justify-between">
                      <span className="text-xs font-semibold text-stone-700">Collected Payment Details (By Load)</span>
                    </div>
                    <div className="px-4 py-2 border-b border-stone-100 bg-white flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700">
                        Cash Collection: {Number(collectedByMethodTotals.cash || 0).toFixed(2)}
                      </span>
                      <span className="inline-flex rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 font-semibold text-blue-700">
                        Check Collection: {Number(collectedByMethodTotals.check || 0).toFixed(2)}
                      </span>
                      <span className="inline-flex rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-700">
                        Bank Collection: {Number(collectedByMethodTotals.bank_transfer || 0).toFixed(2)}
                      </span>
                    </div>
                    <table className="min-w-full divide-y divide-stone-200 text-xs">
                      <thead className="bg-stone-50">
                        <tr>
                          <th className="px-4 py-2 text-left font-medium text-stone-500">Payment #</th>
                          <th className="px-4 py-2 text-left font-medium text-stone-500">Date</th>
                          <th className="px-4 py-2 text-left font-medium text-stone-500">Customer</th>
                          <th className="px-4 py-2 text-left font-medium text-stone-500">Invoice</th>
                          <th className="px-4 py-2 text-left font-medium text-stone-500">Method</th>
                          <th className="px-4 py-2 text-left font-medium text-stone-500">Reference</th>
                          <th className="px-4 py-2 text-left font-medium text-stone-500">Bank</th>
                          <th className="px-4 py-2 text-left font-medium text-stone-500">Status</th>
                          <th className="px-4 py-2 text-right font-medium text-stone-500">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="bg-white divide-y divide-stone-200">
                        {mergedCollectedPayments.length === 0 ? (
                          <tr>
                            <td colSpan={9} className="px-4 py-8 text-center text-sm text-stone-500">
                              No collected payments found for this load.
                            </td>
                          </tr>
                        ) : (
                          mergedCollectedPayments.map((pay) => (
                            <tr
                              key={pay.id}
                              className={String(pay.status || '').trim().toLowerCase() === 'closed' ? 'bg-red-50' : ''}
                            >
                              <td className="px-4 py-2 text-stone-700">{pay.payment_number || `PAY-${pay.id}`}</td>
                              <td className="px-4 py-2 text-stone-700">
                                {pay.payment_date ? new Date(pay.payment_date).toLocaleDateString() : '-'}
                              </td>
                              <td className="px-4 py-2 text-stone-700">
                                {pay.customer?.shop_name || (pay.customer_id ? `Customer #${pay.customer_id}` : '-')}
                              </td>
                              <td className="px-4 py-2 text-stone-700">{pay.invoice?.invoice_number || '-'}</td>
                              <td className="px-4 py-2 text-stone-700 capitalize">{(pay.payment_method || '-').replace('_', ' ')}</td>
                              <td className="px-4 py-2 text-stone-700">{pay.reference_no || '-'}</td>
                              <td className="px-4 py-2 text-stone-700">{pay.bank_name || '-'}</td>
                              <td className="px-4 py-2">
                                <span className={String(pay.status || '').trim().toLowerCase() === 'closed' ? 'inline-flex rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-700' : 'text-stone-700 capitalize'}>
                                  {pay.status || '-'}
                                </span>
                              </td>
                              <td className={`px-4 py-2 text-right ${String(pay.status || '').trim().toLowerCase() === 'closed' ? 'font-semibold text-red-700' : 'text-stone-700'}`}>
                                {Number(pay.amount || 0).toFixed(2)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                      {mergedCollectedPayments.length > 0 && (
                        <tfoot className="bg-stone-50 border-t border-stone-200">
                          <tr>
                            <td colSpan={8} className="px-4 py-2 text-right font-semibold text-stone-800">Total Collected (excluding closed)</td>
                            <td className="px-4 py-2 text-right font-semibold text-stone-900">
                              {collectedLoadPaymentsTotal.toFixed(2)}
                            </td>
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>

                  <div className={detailsTableWrapClass}>
                    <div className="px-4 pt-3 pb-1 border-b border-stone-200 bg-stone-50 flex items-center justify-between">
                      <span className="text-xs font-semibold text-stone-700">Outstanding Collections (By Load)</span>
                    </div>
                    <table className="min-w-full divide-y divide-stone-200 text-xs">
                      <thead className="bg-stone-50">
                        <tr>
                          <th className="px-4 py-2 text-left font-medium text-stone-500">Payment #</th>
                          <th className="px-4 py-2 text-left font-medium text-stone-500">Date</th>
                          <th className="px-4 py-2 text-left font-medium text-stone-500">Customer</th>
                          <th className="px-4 py-2 text-left font-medium text-stone-500">Settled Invoice</th>
                          <th className="px-4 py-2 text-left font-medium text-stone-500">Method</th>
                          <th className="px-4 py-2 text-left font-medium text-stone-500">Notes</th>
                          <th className="px-4 py-2 text-right font-medium text-stone-500">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="bg-white divide-y divide-stone-200">
                        {outstandingCollectionRows.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="px-4 py-8 text-center text-sm text-stone-500">
                              No outstanding collections found for this load.
                            </td>
                          </tr>
                        ) : (
                          outstandingCollectionRows.map((row) => (
                            <tr key={row.id}>
                              <td className="px-4 py-2 text-stone-700">{row.payment_number}</td>
                              <td className="px-4 py-2 text-stone-700">{row.payment_date ? new Date(row.payment_date).toLocaleDateString() : '-'}</td>
                              <td className="px-4 py-2 text-stone-700">{row.customer_name}</td>
                              <td className="px-4 py-2 text-stone-700">{row.settled_invoice_number}</td>
                              <td className="px-4 py-2 text-stone-700 capitalize">{row.payment_method}</td>
                              <td className="px-4 py-2 text-stone-700">{row.note}</td>
                              <td className="px-4 py-2 text-right font-semibold text-amber-700">{Number(row.amount || 0).toFixed(2)}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                      {outstandingCollectionRows.length > 0 && (
                        <tfoot className="bg-stone-50 border-t border-stone-200">
                          <tr>
                            <td colSpan={6} className="px-4 py-2 text-right font-semibold text-stone-800">Total Outstanding Collection</td>
                            <td className="px-4 py-2 text-right font-semibold text-amber-800">
                              {outstandingCollectionRows.reduce((sum, row) => sum + Number(row.amount || 0), 0).toFixed(2)}
                            </td>
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>

                  <div className={detailsTableWrapClass}>
                    <div className="px-4 pt-3 pb-1 border-b border-stone-200 bg-stone-50 flex items-center justify-between">
                      <span className="text-xs font-semibold text-stone-700">Item Returns Details (By Load)</span>
                    </div>
                    <table className="min-w-full divide-y divide-stone-200 text-xs">
                      <thead className="bg-stone-50">
                        <tr>
                          <th className="px-4 py-2 text-left font-medium text-stone-500">Item</th>
                          <th className="px-4 py-2 text-right font-medium text-stone-500">Return Qty</th>
                          <th className="px-4 py-2 text-right font-medium text-stone-500">Return Value</th>
                        </tr>
                      </thead>
                      <tbody className="bg-white divide-y divide-stone-200">
                        {itemReturnRows.length === 0 ? (
                          <tr>
                            <td colSpan={3} className="px-4 py-8 text-center text-sm text-stone-500">
                              No item return records found for this load.
                            </td>
                          </tr>
                        ) : (
                          itemReturnRows.map((row) => (
                            <tr key={`${row.item_code}-${row.item_name}`}>
                              <td className="px-4 py-2 text-stone-700">
                                <div className="flex flex-col">
                                  <span>{row.item_name}</span>
                                  <span className="text-[10px] text-stone-500">{row.item_code}</span>
                                </div>
                              </td>
                              <td className="px-4 py-2 text-right text-stone-700">
                                <div className="flex flex-col items-end gap-1">
                                  <span>{row.return_qty.toFixed(2)} {row.unit}</span>
                                  {row.exchange_return_qty > 0 && (
                                    <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                                      Exchange {row.exchange_return_qty.toFixed(2)}
                                    </span>
                                  )}
                                  {row.not_for_sale_qty > 0 && (
                                    <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                                      Not for sale {row.not_for_sale_qty.toFixed(2)}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="px-4 py-2 text-right font-semibold text-amber-700">
                                {row.return_value.toFixed(2)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                      {itemReturnRows.length > 0 && (
                        <tfoot className="bg-stone-50 border-t border-stone-200">
                          <tr>
                            <td className="px-4 py-2 font-semibold text-stone-800">Total</td>
                            <td className="px-4 py-2 text-right font-semibold text-stone-800">
                              {itemReturnRows.reduce((sum, row) => sum + Number(row.return_qty || 0), 0).toFixed(2)}
                            </td>
                            <td className="px-4 py-2 text-right font-semibold text-stone-900">
                              {itemReturnRows.reduce((sum, row) => sum + Number(row.return_value || 0), 0).toFixed(2)}
                            </td>
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>

                  <div className="rounded-lg border border-amber-200 bg-white p-4">
                    <div className="mb-3 flex flex-col gap-1 border-b border-amber-100 pb-2">
                      <span className="text-xs font-semibold text-amber-700">Returned Items</span>
                      <p className="text-xs text-stone-600">Returns on this load (rejected returns are not counted).</p>
                    </div>
                    <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3 lg:grid-cols-6">
                      <div className="rounded-xl border border-amber-100 px-3 py-2">
                        <p className="text-stone-500">Returns</p>
                        <p className="mt-1 text-sm font-semibold text-stone-900">{Number(deliverySummary?.returns_summary?.count || 0)}</p>
                      </div>
                      <div className="rounded-xl border border-amber-100 px-3 py-2">
                        <p className="text-stone-500">Returned Qty</p>
                        <p className="mt-1 text-sm font-semibold text-stone-900">{Number(deliverySummary?.returns_summary?.total_qty || 0).toFixed(2)}</p>
                      </div>
                      <div className="rounded-xl border border-amber-100 px-3 py-2">
                        <p className="text-stone-500">Return Value</p>
                        <p className="mt-1 text-sm font-semibold text-amber-700">{Number(deliverySummary?.returns_summary?.total_value || 0).toFixed(2)}</p>
                      </div>
                      <div className="rounded-xl border border-emerald-100 px-3 py-2">
                        <p className="text-stone-500">Back to Load (sell again)</p>
                        <p className="mt-1 text-sm font-semibold text-emerald-700">{Number(deliverySummary?.returns_summary?.to_load_qty || 0).toFixed(2)}</p>
                      </div>
                      <div className="rounded-xl border border-amber-100 px-3 py-2">
                        <p className="text-stone-500">Not for Sale</p>
                        <p className="mt-1 text-sm font-semibold text-amber-700">{Number(deliverySummary?.returns_summary?.not_for_sale_qty || 0).toFixed(2)}</p>
                      </div>
                      <div className="rounded-xl border border-indigo-100 px-3 py-2">
                        <p className="text-stone-500">Exchange Qty</p>
                        <p className="mt-1 text-sm font-semibold text-indigo-700">{Number(deliverySummary?.returns_summary?.exchange_qty || 0).toFixed(2)}</p>
                      </div>
                    </div>
                  </div>

                  <div className={detailsTableWrapClass}>
                    <div className="px-4 pt-3 pb-1 border-b border-stone-200 bg-stone-50 flex items-center justify-between">
                      <span className="text-xs font-semibold text-stone-700">Returns (By Load)</span>
                    </div>
                    <table className="min-w-full divide-y divide-stone-200 text-xs">
                      <thead className="bg-stone-50">
                        <tr>
                          <th className="px-4 py-2 text-left font-medium text-stone-500">Return #</th>
                          <th className="px-4 py-2 text-left font-medium text-stone-500">Date</th>
                          <th className="px-4 py-2 text-left font-medium text-stone-500">Customer</th>
                          <th className="px-4 py-2 text-left font-medium text-stone-500">Invoice</th>
                          <th className="px-4 py-2 text-left font-medium text-stone-500">Items</th>
                          <th className="px-4 py-2 text-left font-medium text-stone-500">Settlement</th>
                          <th className="px-4 py-2 text-right font-medium text-stone-500">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="bg-white divide-y divide-stone-200">
                        {loadReturns.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="px-4 py-8 text-center text-sm text-stone-500">
                              No returns found for this load.
                            </td>
                          </tr>
                        ) : (
                          loadReturns.map((ret) => (
                            <tr key={ret.id}>
                              <td className="px-4 py-2 font-medium text-stone-700">{ret.return_number}</td>
                              <td className="px-4 py-2 text-stone-700">{ret.return_date ? new Date(ret.return_date).toLocaleDateString() : '-'}</td>
                              <td className="px-4 py-2 text-stone-700">
                                <div className="flex flex-col">
                                  <span>{ret.customer?.shop_name || '-'}</span>
                                  <span className="text-[10px] text-stone-500">{ret.customer?.customer_code || ''}</span>
                                </div>
                              </td>
                              <td className="px-4 py-2 text-stone-700">{ret.invoice?.invoice_number || '-'}</td>
                              <td className="px-4 py-2 text-stone-700">
                                <div className="flex flex-col gap-1">
                                  {ret.lines.length === 0 ? (
                                    <span className="text-stone-500">{Number(ret.total_quantity || 0).toFixed(2)} item(s)</span>
                                  ) : (
                                    ret.lines.map((line, index) => (
                                      <div key={`${ret.id}-${index}`} className="flex flex-wrap items-center gap-1">
                                        <span>{Number(line.quantity).toFixed(2)} x {line.item_name}</span>
                                        {line.is_exchange && (
                                          <span className="rounded-full border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[9px] font-semibold text-indigo-700">Exchange</span>
                                        )}
                                        <ReturnStockChip value={line.stock_action} />
                                      </div>
                                    ))
                                  )}
                                </div>
                              </td>
                              <td className="px-4 py-2 text-stone-700">
                                {ret.settlement_type === 'bill_deduction'
                                  ? 'Bill deduction'
                                  : ret.settlement_type === 'cash_refund'
                                  ? 'Cash refund'
                                  : ret.settlement_type === 'item_exchange'
                                  ? 'Item exchange'
                                  : ret.settlement_type || '-'}
                              </td>
                              <td className="px-4 py-2 text-right font-semibold text-amber-700">{Number(ret.total_amount || 0).toFixed(2)}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                      {loadReturns.length > 0 && (
                        <tfoot className="bg-stone-50 border-t border-stone-200">
                          <tr>
                            <td colSpan={6} className="px-4 py-2 text-right font-semibold text-stone-800">Total</td>
                            <td className="px-4 py-2 text-right font-semibold text-stone-900">
                              {loadReturns.reduce((sum, ret) => sum + Number(ret.total_amount || 0), 0).toFixed(2)}
                            </td>
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>

                  <div className={detailsTableWrapClass}>
                    <div className="px-4 pt-3 pb-1 border-b border-stone-200 bg-stone-50 flex items-center justify-between">
                      <span className="text-xs font-semibold text-stone-700">Customer Base Summary (By Load)</span>
                    </div>
                    <table className="min-w-full divide-y divide-stone-200 text-xs">
                      <thead className="bg-stone-50">
                        <tr>
                          <th className="px-4 py-2 text-left font-medium text-stone-500">Customer</th>
                          <th className="px-4 py-2 text-right font-medium text-stone-500">Invoices</th>
                          <th className="px-4 py-2 text-right font-medium text-stone-500">Total Sale</th>
                          <th className="px-4 py-2 text-right font-medium text-stone-500">Collected</th>
                          <th className="px-4 py-2 text-right font-medium text-stone-500">Balance</th>
                        </tr>
                      </thead>
                      <tbody className="bg-white divide-y divide-stone-200">
                        {customerBaseRows.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-4 py-8 text-center text-sm text-stone-500">
                              No customer base data found for this load.
                            </td>
                          </tr>
                        ) : (
                          customerBaseRows.map((row) => (
                            <tr key={row.customer_id}>
                              <td className="px-4 py-2 text-stone-700">
                                <div className="flex flex-col">
                                  <span>{row.customer_name}</span>
                                  <span className="text-[10px] text-stone-500">{row.customer_code}</span>
                                </div>
                              </td>
                              <td className="px-4 py-2 text-right text-stone-700">{row.invoices_count}</td>
                              <td className="px-4 py-2 text-right text-stone-700">{Number(row.total_sale).toFixed(2)}</td>
                              <td className="px-4 py-2 text-right text-stone-700">{Number(row.collected).toFixed(2)}</td>
                              <td className="px-4 py-2 text-right font-semibold text-stone-800">{Number(row.balance).toFixed(2)}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                      {customerBaseRows.length > 0 && (
                        <tfoot className="bg-stone-50 border-t border-stone-200">
                          <tr>
                            <td className="px-4 py-2 font-semibold text-stone-800">Total</td>
                            <td className="px-4 py-2 text-right text-stone-700">
                              {customerBaseRows.reduce((sum, row) => sum + Number(row.invoices_count || 0), 0)}
                            </td>
                            <td className="px-4 py-2 text-right font-semibold text-stone-800">
                              {customerBaseRows.reduce((sum, row) => sum + Number(row.total_sale || 0), 0).toFixed(2)}
                            </td>
                            <td className="px-4 py-2 text-right font-semibold text-stone-800">
                              {customerBaseRows.reduce((sum, row) => sum + Number(row.collected || 0), 0).toFixed(2)}
                            </td>
                            <td className="px-4 py-2 text-right font-semibold text-stone-900">
                              {customerBaseRows.reduce((sum, row) => sum + Number(row.balance || 0), 0).toFixed(2)}
                            </td>
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>

                  <div className={detailsTableWrapClass}>
                    <div className="px-4 pt-3 pb-1 border-b border-stone-200 bg-stone-50 flex items-center justify-between">
                      <span className="text-xs font-semibold text-stone-700">Outstanding Details (By Load)</span>
                    </div>
                    <table className="min-w-full divide-y divide-stone-200 text-xs">
                      <thead className="bg-stone-50">
                        <tr>
                          <th className="px-4 py-2 text-left font-medium text-stone-500">Invoice</th>
                          <th className="px-4 py-2 text-left font-medium text-stone-500">Customer</th>
                          <th className="px-4 py-2 text-left font-medium text-stone-500">Date</th>
                          <th className="px-4 py-2 text-right font-medium text-stone-500">Invoice Total</th>
                          <th className="px-4 py-2 text-right font-medium text-stone-500">Collected</th>
                          <th className="px-4 py-2 text-right font-medium text-stone-500">Outstanding</th>
                        </tr>
                      </thead>
                      <tbody className="bg-white divide-y divide-stone-200">
                        {loadOutstandingRows.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="px-4 py-8 text-center text-sm text-stone-500">
                              No outstanding invoices found for this load.
                            </td>
                          </tr>
                        ) : (
                          loadOutstandingRows.map((row) => (
                            <tr key={row.invoice_id}>
                              <td className="px-4 py-2 text-stone-700 font-medium">{row.invoice_number}</td>
                              <td className="px-4 py-2 text-stone-700">
                                <div className="flex flex-col">
                                  <span>{row.customer_name}</span>
                                  <span className="text-[10px] text-stone-500">{row.customer_code}</span>
                                </div>
                              </td>
                              <td className="px-4 py-2 text-stone-700">{row.invoice_date ? new Date(row.invoice_date).toLocaleDateString() : '-'}</td>
                              <td className="px-4 py-2 text-right text-stone-700">{Number(row.invoice_total).toFixed(2)}</td>
                              <td className="px-4 py-2 text-right text-stone-700">{Number(row.collected).toFixed(2)}</td>
                              <td className="px-4 py-2 text-right font-semibold text-amber-700">{Number(row.outstanding).toFixed(2)}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                      {loadOutstandingRows.length > 0 && (
                        <tfoot className="bg-stone-50 border-t border-stone-200">
                          <tr>
                            <td colSpan={3} className="px-4 py-2 font-semibold text-stone-800">Total</td>
                            <td className="px-4 py-2 text-right font-semibold text-stone-800">
                              {loadOutstandingRows.reduce((sum, row) => sum + Number(row.invoice_total || 0), 0).toFixed(2)}
                            </td>
                            <td className="px-4 py-2 text-right font-semibold text-stone-800">
                              {loadOutstandingRows.reduce((sum, row) => sum + Number(row.collected || 0), 0).toFixed(2)}
                            </td>
                            <td className="px-4 py-2 text-right font-semibold text-amber-800">
                              {loadOutstandingRows.reduce((sum, row) => sum + Number(row.outstanding || 0), 0).toFixed(2)}
                            </td>
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>

                  {/* Loaded items table */}
                  <div className={detailsTableWrapClass}>
                    <div className="px-4 pt-3 pb-1 border-b border-stone-200 bg-stone-50 flex items-center justify-between">
                      <span className="text-xs font-semibold text-stone-700">Loaded Items (Truck)</span>
                    </div>
                    <table className="min-w-full divide-y divide-stone-200">
                      <thead className="bg-stone-50">
                        <tr>
                          <th className="px-4 py-2 text-left text-xs font-medium text-stone-500">Product Code</th>
                          <th className="px-4 py-2 text-left text-xs font-medium text-stone-500">Name</th>
                          <th className="px-4 py-2 text-left text-xs font-medium text-stone-500">Type</th>
                          <th className="px-4 py-2 text-right text-xs font-medium text-stone-500">Qty (Current)</th>
                          <th className="px-4 py-2 text-right text-xs font-medium text-stone-500">Sell Price</th>
                        </tr>
                      </thead>
                      <tbody className="bg-white divide-y divide-stone-200">
                        {selectedLoadItems.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-4 py-8 text-center text-sm text-stone-500">No load items found.</td>
                          </tr>
                        ) : (
                          selectedLoadItems.map((item) => (
                            <tr key={item.id}>
                              <td className="px-4 py-2 text-sm text-stone-700">{item.product_code}</td>
                              <td className="px-4 py-2 text-sm text-stone-700">{item.name}</td>
                              <td className="px-4 py-2 text-sm text-stone-700">{item.type.replace('_', ' ')}</td>
                              <td className="px-4 py-2 text-sm text-stone-700 text-right">{Number(item.qty).toFixed(2)}</td>
                              <td className="px-4 py-2 text-sm text-stone-700 text-right">{Number(item.sell_price).toFixed(2)}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  <div className={detailsTableWrapClass}>
                    <div className="px-4 pt-3 pb-1 border-b border-stone-200 bg-stone-50 flex items-center justify-between">
                      <span className="text-xs font-semibold text-stone-700">Sold Items & Profit (By Load)</span>
                    </div>
                    <table className="min-w-full divide-y divide-stone-200 text-xs">
                      <thead className="bg-stone-50">
                        <tr>
                          <th className="px-4 py-2 text-left font-medium text-stone-500">Item</th>
                          <th className="px-4 py-2 text-right font-medium text-stone-500">Sold Qty</th>
                          <th className="px-4 py-2 text-right font-medium text-stone-500">Avg Sell</th>
                          <th className="px-4 py-2 text-right font-medium text-stone-500">Gross</th>
                          <th className="px-4 py-2 text-right font-medium text-stone-500">Discount</th>
                          <th className="px-4 py-2 text-right font-medium text-stone-500">Net Sale</th>
                          <th className="px-4 py-2 text-right font-medium text-stone-500">Out Price</th>
                          <th className="px-4 py-2 text-right font-medium text-stone-500">Cost</th>
                          <th className="px-4 py-2 text-right font-medium text-stone-500">Profit</th>
                        </tr>
                      </thead>
                      <tbody className="bg-white divide-y divide-stone-200">
                        {soldItemProfitRows.length === 0 ? (
                          <tr>
                            <td colSpan={9} className="px-4 py-8 text-center text-sm text-stone-500">
                              No sold item data found for this load.
                            </td>
                          </tr>
                        ) : (
                          soldItemProfitRows.map((row) => (
                            <tr key={row.item_code}>
                              <td className="px-4 py-2 text-stone-700">
                                <div className="flex flex-col">
                                  <span>{row.item_name}</span>
                                  <span className="text-[10px] text-stone-500">{row.item_code}</span>
                                </div>
                              </td>
                              <td className="px-4 py-2 text-right text-stone-700">{Number(row.sold_qty).toFixed(2)}</td>
                              <td className="px-4 py-2 text-right text-stone-700">{Number(row.avg_unit_price).toFixed(2)}</td>
                              <td className="px-4 py-2 text-right text-stone-700">{Number(row.gross_sales).toFixed(2)}</td>
                              <td className="px-4 py-2 text-right text-stone-700">{Number(row.discount_allocated).toFixed(2)}</td>
                              <td className="px-4 py-2 text-right text-stone-700">{Number(row.net_sales).toFixed(2)}</td>
                              <td className="px-4 py-2 text-right text-stone-700">{Number(row.out_price).toFixed(2)}</td>
                              <td className="px-4 py-2 text-right text-stone-700">{Number(row.cost_value).toFixed(2)}</td>
                              <td className="px-4 py-2 text-right font-semibold text-stone-800">{Number(row.profit).toFixed(2)}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                      {soldItemProfitRows.length > 0 && (
                        <tfoot className="bg-stone-50 border-t border-stone-200">
                          <tr>
                            <td className="px-4 py-2 font-semibold text-stone-800">Total</td>
                            <td className="px-4 py-2 text-right text-stone-700">
                              {soldItemProfitRows.reduce((sum, row) => sum + Number(row.sold_qty || 0), 0).toFixed(2)}
                            </td>
                            <td className="px-4 py-2"></td>
                            <td className="px-4 py-2 text-right font-semibold text-stone-800">
                              {soldItemProfitRows.reduce((sum, row) => sum + Number(row.gross_sales || 0), 0).toFixed(2)}
                            </td>
                            <td className="px-4 py-2 text-right font-semibold text-stone-800">
                              {soldItemProfitRows.reduce((sum, row) => sum + Number(row.discount_allocated || 0), 0).toFixed(2)}
                            </td>
                            <td className="px-4 py-2 text-right font-semibold text-stone-800">
                              {soldItemProfitRows.reduce((sum, row) => sum + Number(row.net_sales || 0), 0).toFixed(2)}
                            </td>
                            <td className="px-4 py-2"></td>
                            <td className="px-4 py-2 text-right font-semibold text-stone-800">
                              {soldItemProfitRows.reduce((sum, row) => sum + Number(row.cost_value || 0), 0).toFixed(2)}
                            </td>
                            <td className="px-4 py-2 text-right font-semibold text-stone-900">
                              {soldItemProfitRows.reduce((sum, row) => sum + Number(row.profit || 0), 0).toFixed(2)}
                            </td>
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>

                  <div className={detailsTableWrapClass}>
                    <div className="px-4 pt-3 pb-1 border-b border-stone-200 bg-stone-50 flex items-center justify-between">
                      <span className="text-xs font-semibold text-stone-700">Load Balance (By Product)</span>
                      <span className="text-[10px] text-stone-500">Balance = qty on the vehicle now</span>
                    </div>
                    <table className="min-w-full divide-y divide-stone-200 text-xs">
                      <thead className="bg-stone-50">
                        <tr>
                          <th className="px-4 py-2 text-left font-medium text-stone-500">Item</th>
                          <th className="px-4 py-2 text-right font-medium text-stone-500">Loaded Qty</th>
                          <th className="px-4 py-2 text-right font-medium text-stone-500">Sold Qty</th>
                          <th className="px-4 py-2 text-right font-medium text-stone-500">Return Qty</th>
                          <th className="px-4 py-2 text-right font-medium text-stone-500">Balance Qty</th>
                        </tr>
                      </thead>
                      <tbody className="bg-white divide-y divide-stone-200">
                        {loadBalanceRows.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-4 py-8 text-center text-sm text-stone-500">
                              No load balance data found for this load.
                            </td>
                          </tr>
                        ) : (
                          loadBalanceRows.map((row) => (
                            <tr key={row.item_code || row.item_name} className={row.sellable ? '' : 'bg-amber-50/40'}>
                              <td className="px-4 py-2 text-stone-700">
                                <div className="flex flex-col">
                                  <span>{row.item_name}</span>
                                  <span className="text-[10px] text-stone-500">{row.item_code}</span>
                                  {!row.sellable && (
                                    <span className="mt-0.5 w-fit rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                                      Returned only, not for sale
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="px-4 py-2 text-right text-stone-700">{Number(row.loaded_qty).toFixed(2)}</td>
                              <td className="px-4 py-2 text-right text-stone-700">
                                <div className="flex flex-col items-end gap-0.5">
                                  <span>{Number(row.sold_qty).toFixed(2)}</span>
                                  {Number(row.exchange_given_qty || 0) > 0 && (
                                    <span className="text-[10px] text-indigo-700">+ {Number(row.exchange_given_qty).toFixed(2)} given in exchange</span>
                                  )}
                                </div>
                              </td>
                              <td className="px-4 py-2 text-right text-stone-700">
                                <div className="flex flex-col items-end gap-0.5">
                                  <span>{Number(row.return_qty || 0).toFixed(2)}</span>
                                  {Number(row.exchange_return_qty || 0) > 0 && (
                                    <span className="text-[10px] text-indigo-700">Exchange {Number(row.exchange_return_qty).toFixed(2)}</span>
                                  )}
                                  {Number(row.not_for_sale_qty || 0) > 0 && (
                                    <span className="text-[10px] text-amber-700">Not for sale {Number(row.not_for_sale_qty).toFixed(2)}</span>
                                  )}
                                </div>
                              </td>
                              <td className={`px-4 py-2 text-right font-semibold ${row.balance_qty < 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                                {Number(row.balance_qty).toFixed(2)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                      {loadBalanceRows.length > 0 && (
                        <tfoot className="bg-stone-50 border-t border-stone-200">
                          <tr>
                            <td className="px-4 py-2 font-semibold text-stone-800">Total</td>
                            <td className="px-4 py-2 text-right font-semibold text-stone-800">
                              {loadBalanceRows.reduce((sum, row) => sum + Number(row.loaded_qty || 0), 0).toFixed(2)}
                            </td>
                            <td className="px-4 py-2 text-right font-semibold text-stone-800">
                              {loadBalanceRows.reduce((sum, row) => sum + Number(row.sold_qty || 0), 0).toFixed(2)}
                            </td>
                            <td className="px-4 py-2 text-right font-semibold text-stone-800">
                              {loadBalanceRows.reduce((sum, row) => sum + Number(row.return_qty || 0), 0).toFixed(2)}
                            </td>
                            <td className="px-4 py-2 text-right font-semibold text-stone-900">
                              {loadBalanceRows.reduce((sum, row) => sum + Number(row.balance_qty || 0), 0).toFixed(2)}
                            </td>
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>

                  <div className="rounded-lg border border-emerald-200 bg-white p-4">
                    <div className="mb-3 flex flex-col gap-1 border-b border-emerald-100 pb-2">
                      <span className="text-xs font-semibold text-emerald-700">Business Owner Snapshot</span>
                      <p className="text-xs text-stone-600">Most important business KPIs for this load.</p>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
                      <div className="rounded-xl border border-emerald-100 bg-white px-3 py-2">
                        <p className="text-stone-500">Total Sales</p>
                        <p className="mt-1 text-sm font-semibold text-stone-900">{businessOwnerSnapshot.totalSales.toFixed(2)}</p>
                      </div>
                      <div className="rounded-xl border border-emerald-100 bg-white px-3 py-2">
                        <p className="text-stone-500">Total Collected</p>
                        <p className="mt-1 text-sm font-semibold text-emerald-700">{businessOwnerSnapshot.totalCollected.toFixed(2)}</p>
                      </div>
                      <div className="rounded-xl border border-emerald-100 bg-white px-3 py-2">
                        <p className="text-stone-500">Total Outstanding</p>
                        <p className="mt-1 text-sm font-semibold text-amber-700">{businessOwnerSnapshot.totalOutstanding.toFixed(2)}</p>
                      </div>
                      <div className="rounded-xl border border-emerald-100 bg-white px-3 py-2">
                        <p className="text-stone-500">Collection Rate</p>
                        <p className="mt-1 text-sm font-semibold text-stone-900">{businessOwnerSnapshot.collectionRate.toFixed(1)}%</p>
                      </div>
                      <div className="rounded-xl border border-amber-100 bg-white px-3 py-2">
                        <p className="text-stone-500">Outstanding Collection Amount</p>
                        <p className="mt-1 text-sm font-semibold text-amber-700">{businessOwnerSnapshot.outstandingCollectionTotal.toFixed(2)}</p>
                      </div>

                      <div className="rounded-xl border border-cyan-100 bg-white px-3 py-2">
                        <p className="text-stone-500">Cash Collection</p>
                        <p className="mt-1 text-sm font-semibold text-cyan-700">{businessOwnerSnapshot.cashCollection.toFixed(2)}</p>
                      </div>
                      <div className="rounded-xl border border-cyan-100 bg-white px-3 py-2">
                        <p className="text-stone-500">Bank Collection</p>
                        <p className="mt-1 text-sm font-semibold text-cyan-700">{businessOwnerSnapshot.bankCollection.toFixed(2)}</p>
                      </div>
                      <div className="rounded-xl border border-cyan-100 bg-white px-3 py-2">
                        <p className="text-stone-500">Check Collection</p>
                        <p className="mt-1 text-sm font-semibold text-cyan-700">{businessOwnerSnapshot.checkCollection.toFixed(2)}</p>
                      </div>
                      <div className="rounded-xl border border-cyan-100 bg-white px-3 py-2">
                        <p className="text-stone-500" title="Company-wide delivery cash balance, not only this load">Delivery Cash In Hand (all loads)</p>
                        <p className="mt-1 text-sm font-semibold text-stone-900">{businessOwnerSnapshot.deliveryCashBalance.toFixed(2)}</p>
                      </div>

                      <div className="rounded-xl border border-blue-100 bg-white px-3 py-2">
                        <p className="text-stone-500">Gross Profit</p>
                        <p className="mt-1 text-sm font-semibold text-blue-700">{businessOwnerSnapshot.totalProfit.toFixed(2)}</p>
                      </div>
                      <div className="rounded-xl border border-blue-100 bg-white px-3 py-2">
                        <p className="text-stone-500">Margin</p>
                        <p className="mt-1 text-sm font-semibold text-blue-700">{businessOwnerSnapshot.marginPct.toFixed(1)}%</p>
                      </div>
                      <div className="rounded-xl border border-rose-100 bg-white px-3 py-2">
                        <p className="text-stone-500">Trip Expenses</p>
                        <p className="mt-1 text-sm font-semibold text-rose-700">{businessOwnerSnapshot.totalExpenses.toFixed(2)}</p>
                      </div>
                      <div className="rounded-xl border border-emerald-100 bg-white px-3 py-2">
                        <p className="text-stone-500">Net Cash After Expenses</p>
                        <p className={`mt-1 text-sm font-semibold ${businessOwnerSnapshot.netCashAfterExpenses < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                          {businessOwnerSnapshot.netCashAfterExpenses.toFixed(2)}
                        </p>
                      </div>
                    </div>

                    <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
                      <div className="rounded-xl border border-stone-200 bg-white p-3">
                        <p className="text-[11px] font-semibold text-stone-600">Collection Mix Chart</p>
                        <div className="mt-3 h-4 w-full overflow-hidden rounded-full border border-stone-200 bg-stone-100">
                          <div className="flex h-full w-full">
                            <div
                              className="h-full bg-emerald-500"
                              style={{ width: `${businessOwnerChartData.mixCashPct}%` }}
                              title={`Cash ${businessOwnerChartData.mixCashPct.toFixed(1)}%`}
                            />
                            <div
                              className="h-full bg-cyan-500"
                              style={{ width: `${businessOwnerChartData.mixBankPct}%` }}
                              title={`Bank ${businessOwnerChartData.mixBankPct.toFixed(1)}%`}
                            />
                            <div
                              className="h-full bg-indigo-500"
                              style={{ width: `${businessOwnerChartData.mixCheckPct}%` }}
                              title={`Check ${businessOwnerChartData.mixCheckPct.toFixed(1)}%`}
                            />
                          </div>
                        </div>
                        <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-1 text-emerald-700">
                            <span className="h-2 w-2 rounded-full bg-emerald-500" />Cash {businessOwnerChartData.mixCashPct.toFixed(1)}%
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-full bg-cyan-50 px-2 py-1 text-cyan-700">
                            <span className="h-2 w-2 rounded-full bg-cyan-500" />Bank {businessOwnerChartData.mixBankPct.toFixed(1)}%
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-1 text-indigo-700">
                            <span className="h-2 w-2 rounded-full bg-indigo-500" />Check {businessOwnerChartData.mixCheckPct.toFixed(1)}%
                          </span>
                        </div>
                      </div>

                      <div className="rounded-xl border border-stone-200 bg-white p-3">
                        <p className="text-[11px] font-semibold text-stone-600">Performance Ratio Chart</p>
                        <div className="mt-3 space-y-2 text-[11px]">
                          <div>
                            <div className="mb-1 flex items-center justify-between text-stone-600">
                              <span>Collected vs Sales</span>
                              <span>{businessOwnerChartData.collectedVsSalesPct.toFixed(1)}%</span>
                            </div>
                            <div className="h-2 rounded-full bg-stone-100">
                              <div className="h-2 rounded-full bg-emerald-500" style={{ width: `${businessOwnerChartData.collectedVsSalesPct}%` }} />
                            </div>
                          </div>
                          <div>
                            <div className="mb-1 flex items-center justify-between text-stone-600">
                              <span>Outstanding vs Sales</span>
                              <span>{businessOwnerChartData.outstandingVsSalesPct.toFixed(1)}%</span>
                            </div>
                            <div className="h-2 rounded-full bg-stone-100">
                              <div className="h-2 rounded-full bg-amber-500" style={{ width: `${businessOwnerChartData.outstandingVsSalesPct}%` }} />
                            </div>
                          </div>
                          <div>
                            <div className="mb-1 flex items-center justify-between text-stone-600">
                              <span>Profit vs Sales</span>
                              <span>{businessOwnerChartData.profitVsSalesPct.toFixed(1)}%</span>
                            </div>
                            <div className="h-2 rounded-full bg-stone-100">
                              <div className="h-2 rounded-full bg-blue-500" style={{ width: `${businessOwnerChartData.profitVsSalesPct}%` }} />
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-end gap-3">
                    {detailsMode === 'complete' && selectedLoadDetails.status !== 'delivered' && selectedLoadDetails.status !== 'cancelled' && (
                      <button
                        type="button"
                        onClick={handleCompleteFromDetails}
                        disabled={detailsCompleting}
                        className="rounded-xl bg-stone-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-stone-700 disabled:opacity-50"
                      >
                        {detailsCompleting ? 'Completing...' : 'Confirm Complete Load'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handlePrintDetails}
                      className="rounded-xl bg-stone-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-stone-700"
                    >
                      Print
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadDetails}
                      className="rounded-xl bg-stone-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-stone-700"
                    >
                      Download CSV
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
          </div>
        </div>
      )}

      {alertModal.open && (
        <div className="fixed inset-0 z-[85] flex items-center justify-center bg-stone-900/55 p-4">
          <div className="w-full max-w-md rounded-lg border border-stone-200 bg-white p-6 shadow-xl">
            <h3 className="text-lg font-semibold text-stone-900">{alertModal.title}</h3>
            <p className="mt-3 text-sm text-stone-700">{alertModal.message}</p>
            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => setAlertModal({ open: false, title: '', message: '' })}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmAction && (
        <div className="fixed inset-0 bg-stone-600 bg-opacity-50 overflow-y-auto h-full w-full z-50 flex items-center justify-center">
          <div className="bg-white rounded-lg shadow-xl max-w-md w-11/12 p-6">
            <h3 className="text-lg font-semibold text-stone-900 mb-3">
              Delete Load
            </h3>
            <p className="text-sm text-stone-700 mb-4">
              {`Are you sure you want to delete load ${confirmAction.load.load_number}? This action cannot be undone.`}
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                disabled={confirming}
                onClick={() => {
                  if (confirming) return;
                  setConfirmAction(null);
                }}
                className="px-4 py-2 border border-stone-300 rounded-md text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={confirming}
                onClick={async () => {
                  if (!confirmAction) return;
                  setConfirming(true);
                  try {
                    await handleDelete(confirmAction.load.id);
                    setConfirmAction(null);
                  } finally {
                    setConfirming(false);
                  }
                }}
                className="px-4 py-2 rounded-md text-sm font-medium text-white bg-red-600 hover:bg-red-700 disabled:opacity-50"
              >
                {confirming ? 'Please wait...' : 'Yes, Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {completeDecisionOpen && selectedLoadDetails && (
        <div className="fixed inset-0 z-[60] bg-stone-900/55 flex items-center justify-center px-4">
          <div className="w-full max-w-lg rounded-lg border border-stone-200 bg-white p-6 shadow-xl">
            <h3 className="text-lg font-semibold text-stone-900">Complete Load Confirmation</h3>
            <p className="mt-3 text-sm text-stone-700">
              Would you like to add balance qty to main stock?
            </p>
            <p className="mt-2 text-xs text-stone-500">
              Load: {selectedLoadDetails.load_number}
            </p>

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                disabled={detailsCompleting}
                onClick={() => {
                  setCompleteDecisionOpen(false);
                  setPendingStockAddDecision(null);
                  setCashTransferDecisionOpen(false);
                }}
                className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={detailsCompleting}
                onClick={() => {
                  setPendingStockAddDecision(false);
                  setCompleteDecisionOpen(false);
                  setCashTransferDecisionOpen(true);
                }}
                className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700 disabled:opacity-50"
              >
                No, Complete Without Stock Add
              </button>
              <button
                type="button"
                disabled={detailsCompleting}
                onClick={() => {
                  setPendingStockAddDecision(true);
                  setCompleteDecisionOpen(false);
                  setCashTransferDecisionOpen(true);
                }}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                Yes, Add to Main Stock & Continue
              </button>
            </div>
          </div>
        </div>
      )}

      {cashTransferDecisionOpen && selectedLoadDetails && pendingStockAddDecision !== null && (
        <div className="fixed inset-0 z-[61] bg-stone-900/55 flex items-center justify-center px-4">
          <div className="w-full max-w-lg rounded-lg border border-stone-200 bg-white p-6 shadow-xl">
            <h3 className="text-lg font-semibold text-stone-900">Collected Cash Main-Account Approval</h3>
            <p className="mt-3 text-sm text-stone-700">
              Send collected cash to Main Account pending acceptance after completing this load?
            </p>
            <p className="mt-2 text-xs text-stone-500">
              Load: {selectedLoadDetails.load_number}
            </p>

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                disabled={detailsCompleting}
                onClick={() => {
                  setCashTransferDecisionOpen(false);
                  setCompleteDecisionOpen(true);
                }}
                className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50"
              >
                Back
              </button>
              <button
                type="button"
                disabled={detailsCompleting}
                onClick={() => completeWithDecision(pendingStockAddDecision, false)}
                className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700 disabled:opacity-50"
              >
                {detailsCompleting ? 'Please wait...' : 'No, Complete Without Pending Cash Transfer'}
              </button>
              <button
                type="button"
                disabled={detailsCompleting}
                onClick={() => completeWithDecision(pendingStockAddDecision, true)}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {detailsCompleting ? 'Please wait...' : 'Yes, Send to Main Account Pending Acceptance'}
              </button>
            </div>
          </div>
        </div>
      )}

      {isWidgetVisible('vehicle-loading-loads-form-modal-pane') && showModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-stone-900/45 px-4 py-8">
          <div className="mx-auto w-full max-w-5xl">
            <div className="overflow-hidden rounded-lg border border-stone-200 bg-white">
              <div className="flex items-start justify-between border-b border-stone-200 bg-stone-900 px-6 py-5 text-white">
                <div>
                  <p className="text-xs font-semibold text-emerald-100">Load Planner</p>
                  <h3 className="mt-1 text-2xl font-bold">
                    {editingLoad ? 'Edit Load' : 'Create New Load'}
                  </h3>
                  <p className="mt-1 text-sm text-emerald-50/90">Assign fleet and route details for dispatch operations.</p>
                </div>
                <button
                  onClick={() => {
                    setShowModal(false);
                    setEditingLoad(null);
                    resetForm();
                  }}
                  className="rounded-full border border-stone-200 bg-white/20 px-3 py-1.5 text-sm font-semibold text-white transition hover:bg-white/30"
                >
                  Close
                </button>
              </div>

              <form onSubmit={handleSubmit} className="max-h-[80vh] space-y-5 overflow-y-auto px-6 py-6">
                {/* Basic Information */}
                <div className={modalSectionClass}>
                  <h4 className="mb-4 text-base font-semibold text-stone-900">Basic Information</h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className={modalLabelClass}>Load Number</label>
                      <input
                        type="text"
                        value={formData.load_number}
                        readOnly
                        className={modalInputReadonlyClass}
                        placeholder="VL-2024-001"
                        required
                      />
                    </div>
                    <div>
                      <label className={modalLabelClass}>Load Date</label>
                      <input
                        type="date"
                        value={formData.load_date}
                        onChange={(e) => setFormData({ ...formData, load_date: e.target.value })}
                        className={modalInputClass}
                        required
                      />
                    </div>
                  </div>
                </div>

                {/* Assignment Information */}
                <div className={modalSectionClass}>
                  <h4 className="mb-4 text-base font-semibold text-stone-900">Assignment</h4>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <label className={modalLabelClass}>Vehicle</label>
                      <select
                        value={formData.vehicle_id}
                        onChange={(e) => setFormData({ ...formData, vehicle_id: e.target.value })}
                        className={modalInputClass}
                        required
                      >
                        <option value="">Select Vehicle</option>
                        {Array.isArray(vehicles) && vehicles.map((vehicle) => (
                          <option key={vehicle.id} value={vehicle.id.toString()}>
                            {vehicle.registration_number} - {vehicle.type}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className={modalLabelClass}>Driver</label>
                      <select
                        value={formData.driver_id}
                        onChange={(e) => setFormData({ ...formData, driver_id: e.target.value })}
                        className={modalInputClass}
                        required
                      >
                        <option value="">Select Driver</option>
                        {Array.isArray(drivers) && drivers.map((driver) => (
                          <option key={driver.id} value={driver.id.toString()}>
                            {driver.employee_code} - {driver.first_name} {driver.last_name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className={modalLabelClass}>Route</label>
                      <select
                        value={formData.route_id}
                        onChange={(e) => setFormData({ ...formData, route_id: e.target.value })}
                        className={modalInputClass}
                        required
                      >
                        <option value="">Select Route</option>
                        {Array.isArray(routes) && routes.map((route) => (
                          <option key={route.id} value={route.id.toString()}>
                            {route.name} - {route.origin} to {route.destination}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-4">
                    <div>
                      <label className={modalLabelClass}>Sales Ref</label>
                      <select
                        value={formData.sales_ref_id}
                        onChange={(e) => setFormData({ ...formData, sales_ref_id: e.target.value })}
                        className={modalInputClass}
                      >
                        <option value="">Select Sales Ref</option>
                        {Array.isArray(salesRefs) && salesRefs.map((salesRef) => (
                          <option key={salesRef.id} value={salesRef.id.toString()}>
                            {salesRef.employee_code} - {salesRef.first_name} {salesRef.last_name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {editingLoad && (
                    <div className="mt-5 rounded-xl border border-violet-100 bg-violet-50/60 p-4">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <p className="text-xs font-semibold text-violet-700">Assigned Route Sequence</p>
                          <p className="text-xs text-violet-700/90">Primary route is locked. You can remove only added routes.</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => openAddRouteModal(editingLoad)}
                          className="rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-700"
                        >
                          Add Next Route
                        </button>
                      </div>

                      <div className="mt-3 space-y-2">
                        {getOrderedRoutesForLoad(editingLoad).map((entry) => (
                          <div
                            key={`edit-load-route-${entry.id || entry.sequence_no}`}
                            className="flex flex-col gap-2 rounded-lg border border-violet-100 bg-white px-3 py-2 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="text-xs text-stone-700">
                              <span className="font-semibold text-violet-700">Stop {entry.sequence_no}:</span>{' '}
                              {entry.route?.name || '-'} ({entry.route?.origin || '-'} to {entry.route?.destination || '-'})
                              {entry.is_primary ? ' [Primary]' : ''}
                            </div>
                            {!entry.is_primary && Boolean(entry.id) && (
                              <button
                                type="button"
                                disabled={routeRemovingId === entry.id}
                                onClick={() => handleRemoveAdditionalRoute(editingLoad, entry)}
                                className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                              >
                                {routeRemovingId === entry.id ? 'Removing...' : 'Remove'}
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Additional Information */}
                <div className={modalSectionClass}>
                  <h4 className="mb-4 text-base font-semibold text-stone-900">Additional Information</h4>
                  <div>
                    <label className={modalLabelClass}>Notes</label>
                    <textarea
                      value={formData.notes ?? ''}
                      onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                      rows={4}
                      className={modalInputClass}
                      placeholder="Enter any additional notes about this load..."
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-3 border-t border-stone-200/80 pt-4">
                  <button
                    type="button"
                    onClick={() => {
                      setShowModal(false);
                      setEditingLoad(null);
                      resetForm();
                    }}
                    className="rounded-xl border border-stone-300 bg-white px-5 py-2.5 text-sm font-semibold text-stone-700 transition hover:bg-stone-100"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="rounded-xl bg-stone-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-stone-700"
                  >
                    {editingLoad ? 'Update Load' : 'Create Load'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {showAddRouteModal && routeAssignLoad && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-stone-900/45 px-4 py-8">
          <div className="mx-auto w-full max-w-lg">
            <div className="overflow-hidden rounded-lg border border-stone-200 bg-white">
              <div className="flex items-start justify-between border-b border-stone-200 bg-stone-900 px-6 py-5 text-white">
                <div>
                  <p className="text-xs font-semibold text-violet-100">Multi Route</p>
                  <h3 className="mt-1 text-xl font-bold">Add Additional Route</h3>
                  <p className="mt-1 text-sm text-violet-50/90">Load: {routeAssignLoad.load_number}</p>
                </div>
                <button
                  onClick={() => {
                    setShowAddRouteModal(false);
                    setRouteAssignLoad(null);
                    setAdditionalRouteId('');
                    setRouteAssignError('');
                  }}
                  className="rounded-full border border-stone-200 bg-white/20 px-3 py-1.5 text-sm font-semibold text-white transition hover:bg-white/30"
                >
                  Close
                </button>
              </div>

              <div className="space-y-4 p-6">
                <div>
                  <label className={modalLabelClass}>Select Next Route</label>
                  <select
                    value={additionalRouteId}
                    onChange={(e) => setAdditionalRouteId(e.target.value)}
                    className={modalInputClass}
                  >
                    <option value="">Select Route</option>
                    {routes
                      .filter((route) => !getOrderedRoutesForLoad(routeAssignLoad).some((assigned) => Number(assigned.route_id) === Number(route.id)))
                      .map((route) => (
                        <option key={route.id} value={route.id.toString()}>
                          {route.name} - {route.origin} to {route.destination}
                        </option>
                      ))}
                  </select>
                </div>

                <div className="rounded-xl border border-violet-100 bg-violet-50/70 p-3 text-xs text-violet-800">
                  Existing route sequence:
                  <div className="mt-1 space-y-1">
                    {getOrderedRoutesForLoad(routeAssignLoad).map((entry) => (
                      <div key={`assigned-${entry.id || entry.sequence_no}`}>
                        Stop {entry.sequence_no}: {entry.route?.name || '-'}
                      </div>
                    ))}
                  </div>
                </div>

                {routeAssignError && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                    {routeAssignError}
                  </div>
                )}

                <div className="flex justify-end gap-3 border-t border-stone-200/80 pt-4">
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddRouteModal(false);
                      setRouteAssignLoad(null);
                      setAdditionalRouteId('');
                      setRouteAssignError('');
                    }}
                    className="rounded-xl border border-stone-300 bg-white px-5 py-2.5 text-sm font-semibold text-stone-700 transition hover:bg-stone-100"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={routeAssigning}
                    onClick={handleAssignAdditionalRoute}
                    className="rounded-xl bg-stone-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-stone-700 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {routeAssigning ? 'Adding...' : 'Add Route'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      {showSuperAdminConfirmModal && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-stone-900/50 p-4"><div className="w-full max-w-lg rounded-xl bg-white shadow-xl"><div className="border-b border-stone-200 px-5 py-4"><h3 className="text-base font-semibold text-stone-900">{superAdminModalMode === 'unlock' ? 'Unlock Widget Controls' : superAdminModalMode === 'restore' ? 'Restore Hidden Widgets' : 'Fix Widget Visibility'}</h3></div><div className="space-y-4 px-5 py-4"><div className="grid gap-3 md:grid-cols-2"><input type="email" value={superAdminEmail} onChange={(e) => setSuperAdminEmail(e.target.value)} placeholder="Super Admin Email" className="rounded-lg border border-stone-300 p-2 text-sm text-stone-900" /><input type="password" value={superAdminPassword} onChange={(e) => setSuperAdminPassword(e.target.value)} placeholder="Super Admin Password" className="rounded-lg border border-stone-300 p-2 text-sm text-stone-900" /></div>{superAdminModalMode === 'restore' && restoreWidgetListVisible && <div className="max-h-48 space-y-2 overflow-y-auto rounded-lg border border-stone-200 p-3">{vehicleLoadingLoadsWidgetItems.filter((item) => widgetVisibility[item.id] === false).map((item) => <div key={item.id} className="flex items-center justify-between gap-2 rounded-md border border-stone-200 px-3 py-2"><span className="text-sm text-stone-700">{item.name}</span><button type="button" onClick={() => restoreHiddenWidgetOneByOne(item.id)} disabled={restoreWidgetLoadingKey === item.id} className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white disabled:opacity-60">{restoreWidgetLoadingKey === item.id ? 'Restoring...' : 'Restore'}</button></div>)}</div>}</div><div className="flex flex-wrap items-center justify-end gap-2 border-t border-stone-200 px-5 py-4"><button type="button" onClick={rollbackPendingWidgetChanges} className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50" disabled={superAdminConfirmLoading}>Cancel</button>{superAdminModalMode === 'restore' && <button type="button" onClick={showRestoreWidgetList} className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50" disabled={superAdminConfirmLoading}>Show Hidden Widgets</button>}<button type="button" onClick={superAdminModalMode === 'unlock' ? unlockWidgetControls : applyWidgetVisibilityChanges} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" disabled={superAdminConfirmLoading}>{superAdminConfirmLoading ? 'Processing...' : superAdminModalMode === 'unlock' ? 'Unlock Widgets' : superAdminModalMode === 'restore' ? 'Confirm Restore' : 'Confirm and Fix'}</button></div></div></div>}
    </div>
  );
}
