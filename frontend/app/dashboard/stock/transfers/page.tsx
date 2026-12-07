'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { escapeHtml } from '@/lib/escapeHtml';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import axios from '@/lib/http';
import { businessSummary, supplyPrice, type OutletBusiness } from '@/lib/outletBusiness';

interface InventoryItem {
  id: number;
  name: string;
  code: string;
  unit: string;
  current_stock: number;
  sell_price: number;
  unit_price: number;
}

interface Outlet extends OutletBusiness {
  id: number;
  name: string;
  code: string;
}

interface StockTransfer {
  id: number;
  transfer_reference?: string | null;
  quantity: number;
  /** Prices kept on the line when it was sent (null on transfers made before outlets had a business model). */
  sell_price?: string | number | null;
  discount_percent?: string | number | null;
  unit_price?: string | number | null;
  line_total?: string | number | null;
  /** Receiving at the outlet: pending until the outlet checks it in. */
  status?: 'pending' | 'accepted' | 'returned' | null;
  received_quantity?: string | number | null;
  receive_note?: string | null;
  notes: string | null;
  transferred_at: string;
  inventory_item: { name: string; code: string; unit: string };
  outlet: { name: string; code: string };
  transferred_by_user?: { name: string; email: string } | null;
}

interface TransferReport {
  total_lines: number;
  total_invoices: number;
  total_outlets: number;
  total_items: number;
  total_quantity: number;
  last_transfer_at: string | null;
}

interface TransferLine {
  inventory_item_id: number;
  item_name: string;
  item_code: string;
  unit: string;
  quantity: number;
  unit_price: number;
  sub_amount: number;
}

interface TransferDetails {
  transfer_reference: string;
  transferred_at: string;
  notes: string | null;
  outlet: { name: string; code: string } | null;
  transferred_by_user: { name: string; email: string } | null;
  total_lines: number;
  total_quantity: number;
  business_model?: 'company_owned' | 'franchise';
  discount_percent?: number;
  total_amount?: number;
  total_at_sell_price?: number;
  payment_terms?: 'on_delivery' | 'credit' | null;
  due_date?: string | null;
  lines: StockTransfer[];
}

type SuperAdminModalMode = 'apply' | 'restore' | 'unlock';
type WidgetVisibilityChange = { widget_key: string; is_visible: boolean };

const stockTransfersWidgetItems = [
  { id: 'stock-transfers-main-content', name: 'Stock Transfers Main Content' },
  { id: 'stock-transfers-back-button', name: 'Stock Transfers Back Button' },
  { id: 'stock-transfers-form-card', name: 'Stock Transfers Form Card' },
  { id: 'stock-transfers-history-card', name: 'Stock Transfers History Card' },
  { id: 'stock-transfers-table-headings', name: 'Stock Transfers Table Headings' },
  { id: 'stock-transfers-details-modal-pane', name: 'Stock Transfers Details Modal Pane' },
];

export default function StockTransfersPage() {
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [outlets, setOutlets] = useState<Outlet[]>([]);
  const [transfers, setTransfers] = useState<StockTransfer[]>([]);
  const [report, setReport] = useState<TransferReport>({
    total_lines: 0,
    total_invoices: 0,
    total_outlets: 0,
    total_items: 0,
    total_quantity: 0,
    last_transfer_at: null,
  });
  const [currentPage, setCurrentPage] = useState(1);
  const [lastPage, setLastPage] = useState(1);
  const [totalTransfers, setTotalTransfers] = useState(0);
  const [perPage] = useState(10);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [showDetailsModal, setShowDetailsModal] = useState(false);
  const [selectedTransferDetails, setSelectedTransferDetails] = useState<TransferDetails | null>(null);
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

  const [outletId, setOutletId] = useState('');
  const [notes, setNotes] = useState('');

  const [itemSearch, setItemSearch] = useState('');
  const [selectedItem, setSelectedItem] = useState<InventoryItem | null>(null);
  const [lineQuantity, setLineQuantity] = useState('');
  const [transferLines, setTransferLines] = useState<TransferLine[]>([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const inputBaseClass =
    'w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2.5 text-sm text-stone-800 shadow-sm placeholder:text-stone-400 transition-all duration-200 focus:border-stone-500 focus:ring-4 focus:ring-emerald-600/20 focus:outline-none';

  const router = useRouter();
  const isWidgetVisible = (widgetKey: string) => widgetVisibility[widgetKey] !== false;
  const hiddenWidgetCount = stockTransfersWidgetItems.filter((item) => widgetVisibility[item.id] === false).length;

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
    const hiddenKeys = stockTransfersWidgetItems.map((item) => item.id).filter((key) => widgetVisibility[key] === false);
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
    const fallbackWidgetKey = stockTransfersWidgetItems[0]?.id || 'stock-transfers-main-content';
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
      fetchData(currentPage);
      fetchWidgetVisibility(token);
    }
  }, [token, currentPage]);

  const fetchData = async (page = 1) => {
    try {
      setLoading(true);

      const [itemsRes, outletsRes, transfersRes] = await Promise.all([
        axios.get('/api/stock/inventory', {
          headers: { Authorization: `Bearer ${token}` },
          params: { per_page: 1000, type: 'finished_good', status: 'active' }
        }),
        axios.get('/api/outlets', {
          headers: { Authorization: `Bearer ${token}` },
          params: { per_page: 1000 }
        }),
        axios.get('/api/stock/transfers', {
          headers: { Authorization: `Bearer ${token}` },
          params: { per_page: perPage, page }
        }),
      ]);

      const inventoryItems = itemsRes.data?.success ? (itemsRes.data?.data?.data || itemsRes.data?.data || []) : [];
      const mappedItems: InventoryItem[] = inventoryItems
        .filter((item: Record<string, unknown>) => Number(item.current_stock) > 0)
        .map((item: Record<string, unknown>) => ({
        id: item.id,
        name: item.name,
        code: item.code,
        unit: item.unit,
        current_stock: Number(item.current_stock) || 0,
        sell_price: Number(item.sell_price) || 0,
        unit_price: Number(item.unit_price) || 0,
      }));

      const outletList = outletsRes.data?.success ? (outletsRes.data?.data?.data || outletsRes.data?.data || []) : [];
      const activeOutlets: Outlet[] = outletList
        .filter((outlet: Record<string, unknown>) => String(outlet.status || '') === 'active')
        .map((outlet: Record<string, unknown>) => ({
          id: Number(outlet.id),
          name: String(outlet.name || ''),
          code: String(outlet.code || ''),
          business_model: outlet.business_model === 'franchise' ? 'franchise' : 'company_owned',
          franchise_discount: outlet.franchise_discount == null ? null : Number(outlet.franchise_discount),
          payment_terms: (outlet.payment_terms as OutletBusiness['payment_terms']) || null,
          credit_days: outlet.credit_days == null ? null : Number(outlet.credit_days),
        }));

      const transferList = transfersRes.data?.success ? (transfersRes.data?.data?.data || transfersRes.data?.data || []) : [];
      const reportData = transfersRes.data?.report || {};

      setItems(mappedItems);
      setOutlets(activeOutlets);
      setTransfers(transferList);
      setReport({
        total_lines: Number(reportData.total_lines) || 0,
        total_invoices: Number(reportData.total_invoices) || 0,
        total_outlets: Number(reportData.total_outlets) || 0,
        total_items: Number(reportData.total_items) || 0,
        total_quantity: Number(reportData.total_quantity) || 0,
        last_transfer_at: reportData.last_transfer_at || null,
      });
      setLastPage(Number(transfersRes.data?.data?.last_page) || 1);
      setTotalTransfers(Number(transfersRes.data?.data?.total) || 0);
    } catch (error) {
      console.error('Error loading stock transfer data:', error);
      setItems([]);
      setOutlets([]);
      setTransfers([]);
      setReport({
        total_lines: 0,
        total_invoices: 0,
        total_outlets: 0,
        total_items: 0,
        total_quantity: 0,
        last_transfer_at: null,
      });
      setLastPage(1);
      setTotalTransfers(0);
    } finally {
      setLoading(false);
    }
  };

  const filteredItems = useMemo(() => {
    const search = itemSearch.trim().toLowerCase();
    if (!search) return [];

    return items
      .filter((item) =>
        item.code.toLowerCase().includes(search) ||
        item.name.toLowerCase().includes(search)
      )
      .slice(0, 8);
  }, [itemSearch, items]);

  const getExistingLineQty = (itemId: number) => {
    const line = transferLines.find((lineItem) => lineItem.inventory_item_id === itemId);
    return line ? line.quantity : 0;
  };

  const handleSelectItem = (item: InventoryItem) => {
    setSelectedItem(item);
    setItemSearch(`${item.code} - ${item.name}`);
    setShowDropdown(false);
    setHighlightedIndex(-1);
  };

  const addLineItem = () => {
    if (!selectedItem) {
      alert('Please select an item from suggestions.');
      return;
    }

    const qty = Number(lineQuantity);
    if (!qty || qty <= 0) {
      alert('Please enter a valid quantity.');
      return;
    }

    const existingQty = getExistingLineQty(selectedItem.id);
    const totalRequested = existingQty + qty;

    if (totalRequested > selectedItem.current_stock) {
      alert(`Requested quantity exceeds available stock for ${selectedItem.name}.`);
      return;
    }

    const unitPrice = selectedItem.sell_price > 0 ? selectedItem.sell_price : selectedItem.unit_price;

    setTransferLines((prev) => {
      const exists = prev.find((line) => line.inventory_item_id === selectedItem.id);

      if (exists) {
        return prev.map((line) =>
          line.inventory_item_id === selectedItem.id
            ? {
                ...line,
                quantity: line.quantity + qty,
                sub_amount: (line.quantity + qty) * line.unit_price,
              }
            : line
        );
      }

      return [
        ...prev,
        {
          inventory_item_id: selectedItem.id,
          item_name: selectedItem.name,
          item_code: selectedItem.code,
          unit: selectedItem.unit,
          quantity: qty,
          unit_price: unitPrice,
          sub_amount: qty * unitPrice,
        },
      ];
    });

    setSelectedItem(null);
    setItemSearch('');
    setLineQuantity('');
    setShowDropdown(false);
    setHighlightedIndex(-1);
  };

  const removeLineItem = (itemId: number) => {
    setTransferLines((prev) => prev.filter((line) => line.inventory_item_id !== itemId));
  };

  // A franchise outlet is charged the selling price less its discount; a company-owned outlet only gets the stock.
  const selectedOutlet = outlets.find((outlet) => String(outlet.id) === outletId) || null;
  const isFranchise = selectedOutlet?.business_model === 'franchise';
  const outletDiscount = isFranchise ? Number(selectedOutlet?.franchise_discount || 0) : 0;
  const outletPrice = (line: TransferLine) => supplyPrice(line.unit_price, outletDiscount);
  const invoiceTotal = transferLines.reduce((sum, line) => sum + (isFranchise ? outletPrice(line) * line.quantity : line.sub_amount), 0);

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!outletId) {
      alert('Please select an outlet.');
      return;
    }

    if (transferLines.length === 0) {
      alert('Please add at least one item line.');
      return;
    }

    try {
      setSaving(true);
      await axios.post('/api/stock/transfers', {
        outlet_id: Number(outletId),
        notes,
        items: transferLines.map((line) => ({
          inventory_item_id: line.inventory_item_id,
          quantity: line.quantity,
        })),
      }, {
        headers: { Authorization: `Bearer ${token}` },
      });

      setOutletId('');
      setNotes('');
      setTransferLines([]);
      setSelectedItem(null);
      setItemSearch('');
      setLineQuantity('');
      setCurrentPage(1);
      fetchData(1);
    } catch (error: unknown) {
      console.error('Error transferring stock:', error);
      const apiError = error as { response?: { data?: { message?: string; errors?: Record<string, string[]> } } };
      const apiMessage = apiError?.response?.data?.message;
      const errorsObject = (apiError?.response?.data?.errors || {}) as Record<string, string[]>;
      const firstErrorGroup = Object.values(errorsObject)[0] || [];
      const quantityError = apiError?.response?.data?.errors?.quantity?.[0] || firstErrorGroup[0];
      alert(quantityError || apiMessage || 'Failed to transfer stock');
    } finally {
      setSaving(false);
    }
  };

  const handleViewDetails = async (transfer: StockTransfer) => {
    if (!transfer.transfer_reference) {
      alert('No transfer reference found for this record.');
      return;
    }

    try {
      setShowDetailsModal(true);
      setDetailsLoading(true);
      setSelectedTransferDetails(null);

      const response = await axios.get(
        `/api/stock/transfers/reference/${encodeURIComponent(transfer.transfer_reference)}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      const details = response.data?.success ? response.data?.data : null;
      setSelectedTransferDetails(details);
    } catch (error: unknown) {
      console.error('Error loading transfer details:', error);
      const apiError = error as { response?: { data?: { message?: string } } };
      alert(apiError?.response?.data?.message || 'Failed to load transfer details');
      setShowDetailsModal(false);
    } finally {
      setDetailsLoading(false);
    }
  };

  // Transfers made before outlets had a business model have no prices on their lines.
  const detailsPriced = Boolean(selectedTransferDetails?.lines.some((line) => line.unit_price != null));
  const detailsFranchise = detailsPriced && selectedTransferDetails?.business_model === 'franchise';

  const handlePrintDetails = () => {
    if (!selectedTransferDetails) return;

    const win = window.open('', '_blank', 'width=1000,height=800');
    if (!win) {
      alert('Unable to open print window. Please allow popups.');
      return;
    }

    const rows = selectedTransferDetails.lines
      .map((line) => {
        const itemName = line.inventory_item?.name || '-';
        const itemCode = line.inventory_item?.code || '-';
        const unit = line.inventory_item?.unit || '';
        return `<tr>
          <td style="padding:8px;border:1px solid #ddd;">${escapeHtml(itemName)}</td>
          <td style="padding:8px;border:1px solid #ddd;">${escapeHtml(itemCode)}</td>
          <td style="padding:8px;border:1px solid #ddd;text-align:right;">${escapeHtml(Number(line.quantity).toFixed(2))} ${escapeHtml(unit)}</td>
          ${detailsPriced ? `<td style="padding:8px;border:1px solid #ddd;text-align:right;">${escapeHtml(Number(line.sell_price || 0).toFixed(2))}</td>` : ''}
          ${detailsFranchise ? `<td style="padding:8px;border:1px solid #ddd;text-align:right;">${escapeHtml(Number(line.unit_price || 0).toFixed(2))}</td>` : ''}
          ${detailsPriced ? `<td style="padding:8px;border:1px solid #ddd;text-align:right;">${escapeHtml(Number(line.line_total || 0).toFixed(2))}</td>` : ''}
        </tr>`;
      })
      .join('');

    win.document.write(`
      <html>
        <head>
          <title>Transfer ${escapeHtml(selectedTransferDetails.transfer_reference)}</title><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,100..1000;1,9..40,100..1000&display=swap" rel="stylesheet">
        </head>
        <body style="font-family: &quot;DM Sans&quot;, sans-serif; padding: 20px; color: #111;">
          <h2 style="margin-bottom: 4px;">Transfer Details</h2>
          <p style="margin: 2px 0;"><strong>Reference:</strong> ${escapeHtml(selectedTransferDetails.transfer_reference)}</p>
          <p style="margin: 2px 0;"><strong>Date:</strong> ${escapeHtml(new Date(selectedTransferDetails.transferred_at).toLocaleString())}</p>
          <p style="margin: 2px 0;"><strong>Outlet:</strong> ${escapeHtml(selectedTransferDetails.outlet?.name || '-')} (${escapeHtml(selectedTransferDetails.outlet?.code || '-')})</p>
          <p style="margin: 2px 0;"><strong>Transferred By:</strong> ${escapeHtml(selectedTransferDetails.transferred_by_user?.name || '-')}</p>
          <p style="margin: 2px 0;"><strong>Notes:</strong> ${escapeHtml(selectedTransferDetails.notes || '-')}</p>
          <table style="margin-top: 16px; width: 100%; border-collapse: collapse;">
            <thead>
              <tr>
                <th style="padding:8px;border:1px solid #ddd;text-align:left;">Item</th>
                <th style="padding:8px;border:1px solid #ddd;text-align:left;">Code</th>
                <th style="padding:8px;border:1px solid #ddd;text-align:right;">Quantity</th>
                ${detailsPriced ? '<th style="padding:8px;border:1px solid #ddd;text-align:right;">Selling Price</th>' : ''}
                ${detailsFranchise ? '<th style="padding:8px;border:1px solid #ddd;text-align:right;">Outlet Price</th>' : ''}
                ${detailsPriced ? '<th style="padding:8px;border:1px solid #ddd;text-align:right;">Amount</th>' : ''}
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
          <p style="margin-top: 10px;"><strong>Total Lines:</strong> ${escapeHtml(selectedTransferDetails.total_lines)}</p>
          <p><strong>Total Quantity:</strong> ${escapeHtml(Number(selectedTransferDetails.total_quantity).toFixed(2))}</p>
          ${detailsPriced ? `<p><strong>${detailsFranchise ? `Outlet pays (${escapeHtml(Number(selectedTransferDetails.discount_percent || 0))}% off selling price)` : 'Value at selling price'}:</strong> ${escapeHtml(Number(selectedTransferDetails.total_amount || 0).toFixed(2))}</p>` : ''}
          ${detailsFranchise ? `<p><strong>Payment:</strong> ${selectedTransferDetails.due_date ? `due by ${escapeHtml(new Date(selectedTransferDetails.due_date).toLocaleDateString())}` : 'on delivery'}</p>` : ''}
        </body>
      </html>
    `);

    win.document.close();
    win.focus();
    win.print();
  };

  const handleDownloadDetails = () => {
    if (!selectedTransferDetails) return;

    const header = [
      'Reference',
      'Date',
      'Outlet',
      'Outlet Code',
      'Item',
      'Item Code',
      'Unit',
      'Quantity',
      'Selling Price',
      'Discount %',
      'Outlet Price',
      'Amount',
      'Transferred By',
      'Notes',
    ];

    const escapeCsv = (value: string) => `"${value.replace(/"/g, '""')}"`;

    const rows = selectedTransferDetails.lines.map((line) => [
      selectedTransferDetails.transfer_reference,
      new Date(selectedTransferDetails.transferred_at).toLocaleString(),
      selectedTransferDetails.outlet?.name || '',
      selectedTransferDetails.outlet?.code || '',
      line.inventory_item?.name || '',
      line.inventory_item?.code || '',
      line.inventory_item?.unit || '',
      Number(line.quantity).toFixed(2),
      line.sell_price != null ? Number(line.sell_price).toFixed(2) : '',
      line.discount_percent != null ? Number(line.discount_percent).toFixed(2) : '',
      line.unit_price != null ? Number(line.unit_price).toFixed(2) : '',
      line.line_total != null ? Number(line.line_total).toFixed(2) : '',
      selectedTransferDetails.transferred_by_user?.name || '',
      selectedTransferDetails.notes || '',
    ]);

    const csvContent = [header, ...rows]
      .map((row) => row.map((cell) => escapeCsv(String(cell))).join(','))
      .join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `${selectedTransferDetails.transfer_reference}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  if (!token || loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <PageSkeleton />
      </div>
    );
  }

  return (
    <div>
      <div className="w-full space-y-6">
        {isWidgetVisible('stock-transfers-main-content') && <>
        <div className="page-enter">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-lg font-semibold text-stone-900">Transfer stock to outlets</h2>
              <p className="mt-0.5 max-w-2xl text-sm text-stone-500">
                Build transfer invoices with quick item search and move inventory from central stock to active outlets.
              </p>
            </div>
            {isWidgetVisible('stock-transfers-back-button') && <button
              onClick={() => router.push('/dashboard/stock')}
              className="rounded-md px-3 py-1.5 text-sm text-stone-600 transition-colors hover:bg-stone-100 hover:text-stone-900"
            >
              ← Stock overview
            </button>}
            {!widgetControlsLocked && <button type="button" onClick={() => stageWidgetVisibilityChange('stock-transfers-main-content', false)} className="rounded-md px-1.5 py-0.5 text-sm text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Hide" title="Hide">×</button>}
          </div>
        </div>

        <dl className="grid grid-cols-2 rounded-lg border border-stone-200 bg-white sm:grid-cols-3 lg:grid-cols-5 [&>div]:border-stone-100 max-lg:[&>div]:border-b lg:[&>div:not(:last-child)]:border-r">
          <div className="px-5 py-4">
            <dt className="text-sm text-stone-500">Invoices</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums tracking-tight text-stone-900">{report.total_invoices}</dd>
          </div>
          <div className="px-5 py-4">
            <dt className="text-sm text-stone-500">Transfer Lines</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums tracking-tight text-stone-900">{report.total_lines}</dd>
          </div>
          <div className="px-5 py-4">
            <dt className="text-sm text-stone-500">Total Quantity</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums tracking-tight text-stone-900">{report.total_quantity.toFixed(2)}</dd>
          </div>
          <div className="px-5 py-4">
            <dt className="text-sm text-stone-500">Outlets</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums tracking-tight text-stone-900">{report.total_outlets}</dd>
          </div>
          <div className="px-5 py-4">
            <dt className="text-sm text-stone-500">Last Transfer</dt>
            <dd className="mt-1 text-sm font-medium text-stone-900">
              {report.last_transfer_at ? new Date(report.last_transfer_at).toLocaleString() : '-'}
            </dd>
          </div>
        </dl>

        {isWidgetVisible('stock-transfers-form-card') && <div className="rounded-lg border border-stone-200 bg-white">
          <div className="px-5 py-6 sm:px-6">
            <h4 className="text-lg font-semibold text-stone-900 mb-4">New Transfer Invoice</h4>
            <form onSubmit={handleTransfer} className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">Inventory Item</label>
                <div className="relative">
                  <input
                    type="text"
                    value={itemSearch}
                    onChange={(e) => {
                      setItemSearch(e.target.value);
                      setSelectedItem(null);
                      setShowDropdown(true);
                      setHighlightedIndex(-1);
                    }}
                    onFocus={() => {
                      setShowDropdown(true);
                      setHighlightedIndex(-1);
                    }}
                    onKeyDown={(e) => {
                      if (!showDropdown || filteredItems.length === 0) {
                        return;
                      }

                      if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        setHighlightedIndex((prev) => (prev < filteredItems.length - 1 ? prev + 1 : 0));
                      } else if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        setHighlightedIndex((prev) => (prev > 0 ? prev - 1 : filteredItems.length - 1));
                      } else if (e.key === 'Enter') {
                        e.preventDefault();
                        const targetIndex = highlightedIndex >= 0 ? highlightedIndex : 0;
                        const picked = filteredItems[targetIndex];
                        if (picked) {
                          handleSelectItem(picked);
                        }
                      } else if (e.key === 'Escape') {
                        setShowDropdown(false);
                        setHighlightedIndex(-1);
                      }
                    }}
                    placeholder="Scan barcode or type item code/name"
                    className={inputBaseClass}
                  />
                  {showDropdown && filteredItems.length > 0 && (
                    <div className="absolute z-20 mt-2 w-full bg-white border border-stone-200 rounded-xl shadow-xl max-h-56 overflow-y-auto">
                      {filteredItems.map((item, index) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleSelectItem(item)}
                          className={`w-full text-left px-3 py-2 border-b last:border-b-0 ${
                            highlightedIndex === index ? 'bg-stone-100' : 'hover:bg-stone-50'
                          }`}
                        >
                          <div className="text-sm font-medium text-stone-900">{item.code} - {item.name}</div>
                          <div className="text-xs text-stone-600">Stock: {item.current_stock} {item.unit}</div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {selectedItem && (
                  <p className="mt-1 text-xs text-green-700">
                    Selected: {selectedItem.name} | Available: {selectedItem.current_stock} {selectedItem.unit}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-sm font-medium text-stone-700 mb-1">Outlet</label>
                <select
                  value={outletId}
                  onChange={(e) => setOutletId(e.target.value)}
                  className={inputBaseClass}
                  required
                >
                  <option value="">Select outlet</option>
                  {outlets.map((outlet) => (
                    <option key={outlet.id} value={outlet.id}>
                      {outlet.name} ({outlet.code})
                    </option>
                  ))}
                </select>
                {selectedOutlet && (
                  <p className="mt-1 text-xs text-stone-500">
                    {businessSummary(selectedOutlet)}.{' '}
                    {isFranchise
                      ? `Billed at the selling price less ${outletDiscount}%.`
                      : 'Stock is moved at no charge; the amount shown is its value at selling price.'}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-medium text-stone-700 mb-1">Quantity</label>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={lineQuantity}
                  onChange={(e) => setLineQuantity(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addLineItem();
                    }
                  }}
                  className={inputBaseClass}
                  placeholder="Type qty and press Enter"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-stone-700 mb-1">Notes</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className={inputBaseClass}
                  placeholder="Optional invoice note"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={addLineItem}
                className="px-4 py-2 bg-stone-900 border border-transparent rounded-lg text-sm font-medium text-white hover:bg-stone-700"
              >
                Add Item Line
              </button>
            </div>

            <div className="overflow-x-auto border border-stone-200 rounded-xl bg-white">
              <table className="min-w-full divide-y divide-stone-200">
                {isWidgetVisible('stock-transfers-table-headings') && <thead className="bg-stone-50">
                  <tr>
                    <th className="px-4 py-2 text-left text-xs font-medium text-stone-500">Item</th>
                    <th className="px-4 py-2 text-left text-xs font-medium text-stone-500">Code</th>
                    <th className="px-4 py-2 text-right text-xs font-medium text-stone-500">Qty</th>
                    <th className="px-4 py-2 text-right text-xs font-medium text-stone-500">Selling Price</th>
                    {isFranchise && <th className="px-4 py-2 text-right text-xs font-medium text-stone-500">Outlet Price ({outletDiscount}% off)</th>}
                    <th className="px-4 py-2 text-right text-xs font-medium text-stone-500">Amount</th>
                    <th className="px-4 py-2 text-right text-xs font-medium text-stone-500">Action</th>
                  </tr>
                </thead>}
                <tbody className="bg-white divide-y divide-stone-100">
                  {transferLines.length === 0 ? (
                    <tr>
                      <td colSpan={isFranchise ? 7 : 6} className="px-4 py-6 text-center text-sm text-stone-500">No line items added.</td>
                    </tr>
                  ) : (
                    transferLines.map((line) => (
                      <tr key={line.inventory_item_id}>
                        <td className="px-4 py-2 text-sm text-stone-700">{line.item_name}</td>
                        <td className="px-4 py-2 text-sm text-stone-700">{line.item_code}</td>
                        <td className="px-4 py-2 text-sm text-stone-700 text-right">{line.quantity.toFixed(2)} {line.unit}</td>
                        <td className="px-4 py-2 text-sm text-stone-700 text-right">{line.unit_price.toFixed(2)}</td>
                        {isFranchise && <td className="px-4 py-2 text-sm text-stone-700 text-right">{outletPrice(line).toFixed(2)}</td>}
                        <td className="px-4 py-2 text-sm font-medium text-stone-900 text-right">
                          {(isFranchise ? outletPrice(line) * line.quantity : line.sub_amount).toFixed(2)}
                        </td>
                        <td className="px-4 py-2 text-right">
                          <button
                            type="button"
                            onClick={() => removeLineItem(line.inventory_item_id)}
                            className="text-red-600 hover:text-red-800 text-sm"
                          >
                            Remove
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot className="bg-stone-50">
                  <tr>
                    <td colSpan={isFranchise ? 5 : 4} className="px-4 py-2 text-right text-sm font-semibold text-stone-700">
                      {isFranchise ? 'Outlet pays' : 'Value at selling price'}
                    </td>
                    <td className="px-4 py-2 text-right text-sm font-bold text-stone-900">{invoiceTotal.toFixed(2)}</td>
                    <td></td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 bg-stone-900 border border-transparent rounded-lg text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-50"
              >
                {saving ? 'Transferring...' : 'Submit Transfer Invoice'}
              </button>
            </div>
          </form>
          </div>
          {!widgetControlsLocked && <div className="px-5 pb-4 sm:px-6"><button type="button" onClick={() => stageWidgetVisibilityChange('stock-transfers-form-card', false)} className="rounded-md px-1.5 py-0.5 text-sm text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Hide" title="Hide">×</button></div>}
        </div>}

        {isWidgetVisible('stock-transfers-history-card') && <div className="rounded-lg border border-stone-200 bg-white">
          <div className="px-5 py-6 sm:px-6">
          <div className="flex items-center justify-between mb-4">
            <h4 className="text-lg font-semibold text-stone-900">Recent Transfers</h4>
            <p className="text-sm text-stone-500">Total Records: {totalTransfers}</p>
            {!widgetControlsLocked && <div className="px-5 pb-4 sm:px-6"><button type="button" onClick={() => stageWidgetVisibilityChange('stock-transfers-history-card', false)} className="rounded-md px-1.5 py-0.5 text-sm text-stone-400 hover:bg-stone-100 hover:text-stone-700" aria-label="Hide" title="Hide">×</button></div>}
          </div>
          <div className="overflow-x-auto rounded-xl border border-stone-200">
            <table className="min-w-full divide-y divide-stone-200">
              {isWidgetVisible('stock-transfers-table-headings') && <thead className="bg-stone-50">
                <tr>
                  <th className="px-4 py-2 text-left text-xs font-medium text-stone-500">Ref</th>
                  <th className="px-4 py-2 text-left text-xs font-medium text-stone-500">Date</th>
                  <th className="px-4 py-2 text-left text-xs font-medium text-stone-500">Item</th>
                  <th className="px-4 py-2 text-left text-xs font-medium text-stone-500">Outlet</th>
                  <th className="px-4 py-2 text-left text-xs font-medium text-stone-500">Qty</th>
                  <th className="px-4 py-2 text-left text-xs font-medium text-stone-500">At the outlet</th>
                  <th className="px-4 py-2 text-left text-xs font-medium text-stone-500">By</th>
                  <th className="px-4 py-2 text-left text-xs font-medium text-stone-500">Action</th>
                </tr>
              </thead>}
              <tbody className="bg-white divide-y divide-stone-100">
                {transfers.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-sm text-stone-500">No transfers recorded yet.</td>
                  </tr>
                ) : (
                  transfers.map((transfer) => (
                    <tr key={transfer.id}>
                      <td className="px-4 py-2 text-sm text-stone-700">{transfer.transfer_reference || '-'}</td>
                      <td className="px-4 py-2 text-sm text-stone-700">{new Date(transfer.transferred_at).toLocaleString()}</td>
                      <td className="px-4 py-2 text-sm text-stone-700">{transfer.inventory_item?.name} ({transfer.inventory_item?.code})</td>
                      <td className="px-4 py-2 text-sm text-stone-700">{transfer.outlet?.name} ({transfer.outlet?.code})</td>
                      <td className="px-4 py-2 text-sm text-stone-700">{Number(transfer.quantity).toFixed(2)} {transfer.inventory_item?.unit}</td>
                      <td className="px-4 py-2 text-sm">
                        <ReceivingStatus transfer={transfer} />
                      </td>
                      <td className="px-4 py-2 text-sm text-stone-700">{transfer.transferred_by_user?.name || '-'}</td>
                      <td className="px-4 py-2 text-sm text-stone-700">
                        <button
                          type="button"
                          onClick={() => handleViewDetails(transfer)}
                          className="px-3 py-1 bg-stone-900 text-white rounded-md text-xs hover:bg-stone-700"
                        >
                          View Details
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="mt-4 flex items-center justify-between">
            <button
              type="button"
              onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
              disabled={currentPage === 1}
              className="px-3 py-2 border border-stone-300 rounded-lg text-sm text-stone-700 hover:bg-stone-50 disabled:opacity-50"
            >
              Previous
            </button>
            <span className="text-sm text-stone-600">Page {currentPage} of {lastPage}</span>
            <button
              type="button"
              onClick={() => setCurrentPage((prev) => Math.min(lastPage, prev + 1))}
              disabled={currentPage === lastPage}
              className="px-3 py-2 border border-stone-300 rounded-lg text-sm text-stone-700 hover:bg-stone-50 disabled:opacity-50"
            >
              Next
            </button>
          </div>
          </div>
        </div>}

        </>}

        {isWidgetVisible('stock-transfers-details-modal-pane') && showDetailsModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="bg-white rounded-lg shadow-xl w-full max-w-5xl max-h-[90vh] overflow-y-auto border border-stone-200">
            <div className="px-6 py-4 border-b border-stone-200 flex items-center justify-between bg-stone-50">
              <h3 className="text-lg font-semibold text-stone-900">Transfer Details</h3>
              <button
                type="button"
                onClick={() => {
                  setShowDetailsModal(false);
                  setSelectedTransferDetails(null);
                }}
                className="text-stone-600 hover:text-stone-800"
              >
                Close
              </button>
            </div>

            <div className="p-6">
              {detailsLoading ? (
                <div className="text-center py-10 text-stone-600">Loading transfer details...</div>
              ) : !selectedTransferDetails ? (
                <div className="text-center py-10 text-stone-600">No details found.</div>
              ) : (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="bg-stone-50 border border-stone-200 rounded-lg p-3">
                      <p className="text-xs text-stone-500">Reference</p>
                      <p className="text-sm font-semibold text-stone-900">{selectedTransferDetails.transfer_reference}</p>
                    </div>
                    <div className="bg-stone-50 border border-stone-200 rounded-lg p-3">
                      <p className="text-xs text-stone-500">Date</p>
                      <p className="text-sm font-semibold text-stone-900">{new Date(selectedTransferDetails.transferred_at).toLocaleString()}</p>
                    </div>
                    <div className="bg-stone-50 border border-stone-200 rounded-lg p-3">
                      <p className="text-xs text-stone-500">Transferred By</p>
                      <p className="text-sm font-semibold text-stone-900">{selectedTransferDetails.transferred_by_user?.name || '-'}</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="bg-amber-50/70 border border-amber-100 rounded-lg p-3">
                      <p className="text-xs text-stone-500">Outlet</p>
                      <p className="text-sm font-semibold text-stone-900">
                        {selectedTransferDetails.outlet?.name || '-'} ({selectedTransferDetails.outlet?.code || '-'})
                      </p>
                    </div>
                    <div className="bg-amber-50/70 border border-amber-100 rounded-lg p-3">
                      <p className="text-xs text-stone-500">Total Lines</p>
                      <p className="text-sm font-semibold text-stone-900">{selectedTransferDetails.total_lines}</p>
                    </div>
                    <div className="bg-amber-50/70 border border-amber-100 rounded-lg p-3">
                      <p className="text-xs text-stone-500">Total Quantity</p>
                      <p className="text-sm font-semibold text-stone-900">{Number(selectedTransferDetails.total_quantity).toFixed(2)}</p>
                    </div>
                  </div>

                  <div>
                    <p className="text-xs text-stone-500">Notes</p>
                    <p className="text-sm text-stone-800">{selectedTransferDetails.notes || '-'}</p>
                  </div>

                  <div className="overflow-x-auto border border-stone-200 rounded-xl">
                    <table className="min-w-full divide-y divide-stone-200">
                      {isWidgetVisible('stock-transfers-table-headings') && <thead className="bg-stone-50">
                        <tr>
                          <th className="px-4 py-2 text-left text-xs font-medium text-stone-500">Item</th>
                          <th className="px-4 py-2 text-left text-xs font-medium text-stone-500">Code</th>
                          <th className="px-4 py-2 text-left text-xs font-medium text-stone-500">Unit</th>
                          <th className="px-4 py-2 text-right text-xs font-medium text-stone-500">Qty</th>
                          {detailsPriced && <th className="px-4 py-2 text-right text-xs font-medium text-stone-500">Selling Price</th>}
                          {detailsFranchise && <th className="px-4 py-2 text-right text-xs font-medium text-stone-500">Outlet Price</th>}
                          {detailsPriced && <th className="px-4 py-2 text-right text-xs font-medium text-stone-500">Amount</th>}
                        </tr>
                      </thead>}
                      <tbody className="bg-white divide-y divide-stone-200">
                        {selectedTransferDetails.lines.map((line) => (
                          <tr key={line.id}>
                            <td className="px-4 py-2 text-sm text-stone-700">{line.inventory_item?.name || '-'}</td>
                            <td className="px-4 py-2 text-sm text-stone-700">{line.inventory_item?.code || '-'}</td>
                            <td className="px-4 py-2 text-sm text-stone-700">{line.inventory_item?.unit || '-'}</td>
                            <td className="px-4 py-2 text-sm text-stone-700 text-right">{Number(line.quantity).toFixed(2)}</td>
                            {detailsPriced && <td className="px-4 py-2 text-sm text-stone-700 text-right">{Number(line.sell_price || 0).toFixed(2)}</td>}
                            {detailsFranchise && <td className="px-4 py-2 text-sm text-stone-700 text-right">{Number(line.unit_price || 0).toFixed(2)}</td>}
                            {detailsPriced && <td className="px-4 py-2 text-sm font-medium text-stone-900 text-right">{Number(line.line_total || 0).toFixed(2)}</td>}
                          </tr>
                        ))}
                      </tbody>
                      {detailsPriced && (
                        <tfoot className="bg-stone-50">
                          <tr>
                            <td colSpan={detailsFranchise ? 6 : 5} className="px-4 py-2 text-right text-sm font-semibold text-stone-700">
                              {detailsFranchise ? `Outlet pays (${Number(selectedTransferDetails.discount_percent || 0)}% off selling price)` : 'Value at selling price'}
                            </td>
                            <td className="px-4 py-2 text-right text-sm font-bold text-stone-900">{Number(selectedTransferDetails.total_amount || 0).toFixed(2)}</td>
                          </tr>
                          {detailsFranchise && (
                            <tr>
                              <td colSpan={7} className="px-4 pb-2 text-right text-xs text-stone-500">
                                {selectedTransferDetails.due_date
                                  ? `Due by ${new Date(selectedTransferDetails.due_date).toLocaleDateString()}`
                                  : 'Paid on delivery'}
                              </td>
                            </tr>
                          )}
                        </tfoot>
                      )}
                    </table>
                  </div>

                  <div className="flex items-center justify-end gap-3">
                    <button
                      type="button"
                      onClick={handlePrintDetails}
                      className="px-4 py-2 bg-stone-900 text-white rounded-lg text-sm hover:bg-stone-700"
                    >
                      Print
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadDetails}
                      className="px-4 py-2 bg-stone-900 text-white rounded-lg text-sm hover:bg-stone-700"
                    >
                      Download CSV
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
          </div>
        )}

        {showSuperAdminConfirmModal && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-stone-900/50 p-4"><div className="w-full max-w-lg rounded-xl bg-white shadow-xl"><div className="border-b border-stone-200 px-5 py-4"><h3 className="text-base font-semibold text-stone-900">{superAdminModalMode === 'unlock' ? 'Unlock Widget Controls' : superAdminModalMode === 'restore' ? 'Restore Hidden Widgets' : 'Fix Widget Visibility'}</h3></div><div className="space-y-4 px-5 py-4"><div className="grid gap-3 md:grid-cols-2"><input type="email" value={superAdminEmail} onChange={(e) => setSuperAdminEmail(e.target.value)} placeholder="Super Admin Email" className="rounded-lg border border-stone-300 p-2 text-sm text-stone-900" /><input type="password" value={superAdminPassword} onChange={(e) => setSuperAdminPassword(e.target.value)} placeholder="Super Admin Password" className="rounded-lg border border-stone-300 p-2 text-sm text-stone-900" /></div>{superAdminModalMode === 'restore' && restoreWidgetListVisible && <div className="max-h-48 space-y-2 overflow-y-auto rounded-lg border border-stone-200 p-3">{stockTransfersWidgetItems.filter((item) => widgetVisibility[item.id] === false).map((item) => <div key={item.id} className="flex items-center justify-between gap-2 rounded-md border border-stone-200 px-3 py-2"><span className="text-sm text-stone-700">{item.name}</span><button type="button" onClick={() => restoreHiddenWidgetOneByOne(item.id)} disabled={restoreWidgetLoadingKey === item.id} className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white disabled:opacity-60">{restoreWidgetLoadingKey === item.id ? 'Restoring...' : 'Restore'}</button></div>)}</div>}</div><div className="flex flex-wrap items-center justify-end gap-2 border-t border-stone-200 px-5 py-4"><button type="button" onClick={rollbackPendingWidgetChanges} className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50" disabled={superAdminConfirmLoading}>Cancel</button>{superAdminModalMode === 'restore' && <button type="button" onClick={showRestoreWidgetList} className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50" disabled={superAdminConfirmLoading}>Show Hidden Widgets</button>}<button type="button" onClick={superAdminModalMode === 'unlock' ? unlockWidgetControls : applyWidgetVisibilityChanges} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" disabled={superAdminConfirmLoading}>{superAdminConfirmLoading ? 'Processing...' : superAdminModalMode === 'unlock' ? 'Unlock Widgets' : superAdminModalMode === 'restore' ? 'Confirm Restore' : 'Confirm and Fix'}</button></div></div></div>}
      </div>
    </div>
  );
}

/** Where a transfer line stands at the outlet: on the way, received (maybe short), or sent back. */
function ReceivingStatus({ transfer }: { transfer: StockTransfer }) {
  const note = transfer.receive_note ? <span className="block text-xs text-stone-500">{transfer.receive_note}</span> : null;
  if (transfer.status === 'pending') {
    return <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700">On the way</span>;
  }
  if (transfer.status === 'returned') {
    return (
      <span className="text-xs font-semibold text-rose-700">
        Sent back{note}
      </span>
    );
  }
  const sent = Number(transfer.quantity) || 0;
  const got = transfer.received_quantity == null ? sent : Number(transfer.received_quantity);
  if (got + 0.004 < sent) {
    return (
      <span className="text-xs font-semibold text-amber-700">
        Short by {(sent - got).toFixed(2)}
        {note}
      </span>
    );
  }
  return <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">Received</span>;
}
