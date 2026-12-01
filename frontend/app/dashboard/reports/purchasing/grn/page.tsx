'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import axios from '@/lib/http';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

type Supplier = {
  id: number;
  name?: string;
};

type PurchaseOrder = {
  id: number;
  order_number?: string;
  supplier?: Supplier;
};

type GrnItem = {
  id: number;
  purchase_order_item_id?: number;
  received_quantity?: number;
  accepted_quantity?: number;
  rejected_quantity?: number;
  purchase_price?: number | null;
  sell_price?: number | null;
  expiry_date?: string | null;
  remarks?: string | null;
  quality_status?: 'pending' | 'accepted' | 'rejected' | 'partial';
  purchase_order_item?: {
    id?: number;
    unit_price?: number;
    inventory_item?: {
      id?: number;
      name?: string;
      code?: string;
      unit?: string;
    };
  };
  purchaseOrderItem?: {
    id?: number;
    unit_price?: number;
    inventory_item?: {
      id?: number;
      name?: string;
      code?: string;
      unit?: string;
    };
  };
};

type GrnRow = {
  id: number;
  grn_number?: string;
  received_date?: string;
  status?: 'draft' | 'received' | 'inspected' | 'approved' | 'rejected';
  notes?: string;
  purchase_order_id?: number;
  total_amount?: number;
  discount_amount?: number;
  net_amount?: number;
  paid_amount?: number;
  payment_status?: 'unpaid' | 'partial' | 'paid';
  payment_timing?: 'post_payment' | 'on_time';
  payment_type?: string | null;
  payment_reference?: string | null;
  payment_note?: string | null;
  paid_at?: string | null;
  payment_breakdown?: Array<{
    payment_type?: string;
    amount?: number;
    company_id?: number | null;
    bank_account_id?: number | null;
    reference?: string | null;
  }>;
  purchase_order?: PurchaseOrder;
  purchaseOrder?: PurchaseOrder;
  grn_items?: GrnItem[];
  grnItems?: GrnItem[];
};

type CompanyBrand = {
  id: number;
  name?: string;
  email?: string;
  phone?: string;
  address?: string;
  website?: string;
};

export default function GrnReportPage() {
  const [token, setToken] = useState('');
  const [accessReady, setAccessReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<GrnRow[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'draft' | 'received' | 'inspected' | 'approved' | 'rejected'>('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [errorMessage, setErrorMessage] = useState('');
  const [selectedGrn, setSelectedGrn] = useState<GrnRow | null>(null);
  const [companyBrand, setCompanyBrand] = useState<CompanyBrand | null>(null);

  const router = useRouter();
  const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000';

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) {
      router.push('/');
      return;
    }
    setToken(storedToken);
  }, [router]);

  useEffect(() => {
    if (!token) return;

    const verifyAccess = async () => {
      try {
        const userRes = await axios.get('/api/user', {
          headers: { Authorization: `Bearer ${token}` },
        });

        const userData = userRes.data || {};
        const employeeId = Number(userData?.employee_id || userData?.employee?.id || 0);
        const roleNames = [
          String(userData?.role || ''),
          ...(Array.isArray(userData?.roles) ? userData.roles.map((role: any) => String(role?.name || role || '')) : []),
        ]
          .map((role) => role.trim().toLowerCase())
          .filter(Boolean);

        const permissionNames = Array.isArray(userData?.roles)
          ? userData.roles.flatMap((role: any) =>
              Array.isArray(role?.permissions)
                ? role.permissions.map((permission: any) => String(permission?.name || '').trim().toLowerCase())
                : []
            )
          : [];

        const roleBlob = roleNames.join(' ');
        const isAdminUser = !employeeId || roleBlob.includes('super admin') || roleBlob.includes('superadmin') || roleBlob.includes('administrator') || roleBlob.includes('admin');
        const hasReportPermission = permissionNames.some((permission: string) => permission.includes('report'));

        if (!isAdminUser && !hasReportPermission) {
          router.push('/dashboard');
          return;
        }

        await Promise.all([fetchRows(token), fetchCompanyBrand(token)]);
      } catch (error) {
        console.error('Error checking GRN report access:', error);
        router.push('/dashboard');
      } finally {
        setAccessReady(true);
      }
    };

    verifyAccess();
  }, [token, router]);

  const fetchRows = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;

    try {
      setLoading(true);
      setErrorMessage('');
      const response = await axios.get(`${API_URL}/api/purchasing/grn`, {
        headers: { Authorization: `Bearer ${tokenToUse}`, Accept: 'application/json' },
      });
      const dataRows = Array.isArray(response.data) ? response.data : [];
      setRows(dataRows);
    } catch (error) {
      console.error('Error loading GRN report:', error);
      setRows([]);
      setErrorMessage('Failed to load GRN report data.');
    } finally {
      setLoading(false);
    }
  };

  const fetchCompanyBrand = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;

    try {
      const companyRes = await axios.get(`${API_URL}/api/companies`, {
        headers: { Authorization: `Bearer ${tokenToUse}`, Accept: 'application/json' },
      });

      const companyRows = Array.isArray(companyRes.data)
        ? companyRes.data
        : Array.isArray(companyRes.data?.data)
          ? companyRes.data.data
          : [];

      setCompanyBrand(companyRows.length > 0 ? companyRows[0] : null);
    } catch {
      setCompanyBrand(null);
    }
  };

  const normalizedRows = useMemo(() => {
    return rows.map((row) => ({
      ...row,
      purchaseOrder: row.purchaseOrder || row.purchase_order,
      grnItems: row.grnItems || row.grn_items || [],
    }));
  }, [rows]);

  const filteredRows = useMemo(() => {
    const term = search.trim().toLowerCase();

    return normalizedRows.filter((row) => {
      if (statusFilter !== 'all' && row.status !== statusFilter) return false;

      if (startDate || endDate) {
        const d = row.received_date ? new Date(`${row.received_date}T00:00:00`) : null;
        if (!d || Number.isNaN(d.getTime())) return false;
        if (startDate && d < new Date(`${startDate}T00:00:00`)) return false;
        if (endDate && d > new Date(`${endDate}T23:59:59`)) return false;
      }

      if (!term) return true;

      const grnNo = String(row.grn_number || '').toLowerCase();
      const poNo = String(row.purchaseOrder?.order_number || '').toLowerCase();
      const supplier = String(row.purchaseOrder?.supplier?.name || '').toLowerCase();
      const notes = String(row.notes || '').toLowerCase();

      return grnNo.includes(term) || poNo.includes(term) || supplier.includes(term) || notes.includes(term);
    });
  }, [normalizedRows, search, statusFilter, startDate, endDate]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / rowsPerPage));
  const pageStart = (currentPage - 1) * rowsPerPage;
  const pageEnd = pageStart + rowsPerPage;
  const pagedRows = filteredRows.slice(pageStart, pageEnd);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, statusFilter, startDate, endDate, rowsPerPage]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const summary = useMemo(() => {
    const total = filteredRows.length;
    const received = filteredRows.filter((r) => r.status === 'received').length;
    const approved = filteredRows.filter((r) => r.status === 'approved').length;
    const rejected = filteredRows.filter((r) => r.status === 'rejected').length;

    let totalReceivedQty = 0;
    let totalAcceptedQty = 0;
    let totalRejectedQty = 0;

    filteredRows.forEach((row) => {
      const items = Array.isArray(row.grnItems) ? row.grnItems : [];
      items.forEach((item) => {
        totalReceivedQty += Number(item.received_quantity || 0);
        totalAcceptedQty += Number(item.accepted_quantity || 0);
        totalRejectedQty += Number(item.rejected_quantity || 0);
      });
    });

    return { total, received, approved, rejected, totalReceivedQty, totalAcceptedQty, totalRejectedQty };
  }, [filteredRows]);

  const toDateLabel = (value?: string) => {
    if (!value) return '-';
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString();
  };

  const toMoney = (value?: number | null) =>
    Number(value || 0).toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  const getStatusPillClass = (status?: string) => {
    switch (status) {
      case 'approved':
        return 'bg-emerald-100 text-emerald-700';
      case 'received':
        return 'bg-sky-100 text-sky-700';
      case 'rejected':
        return 'bg-rose-100 text-rose-700';
      case 'inspected':
        return 'bg-violet-100 text-violet-700';
      case 'draft':
        return 'bg-amber-100 text-amber-700';
      default:
        return 'bg-stone-100 text-stone-700';
    }
  };

  const rowToExport = (row: any) => {
    const items = Array.isArray(row.grnItems) ? row.grnItems : [];
    const receivedQty = items.reduce((sum: number, item: GrnItem) => sum + Number(item.received_quantity || 0), 0);
    const acceptedQty = items.reduce((sum: number, item: GrnItem) => sum + Number(item.accepted_quantity || 0), 0);
    const rejectedQty = items.reduce((sum: number, item: GrnItem) => sum + Number(item.rejected_quantity || 0), 0);

    return [
      row.grn_number || '-',
      toDateLabel(row.received_date),
      row.purchaseOrder?.order_number || '-',
      row.purchaseOrder?.supplier?.name || '-',
      row.status ? row.status.toUpperCase() : '-',
      String(items.length),
      String(receivedQty),
      String(acceptedQty),
      String(rejectedQty),
    ];
  };

  const exportCsv = () => {
    const headers = ['GRN Number', 'Received Date', 'PO Number', 'Supplier', 'Status', 'Item Count', 'Received Qty', 'Accepted Qty', 'Rejected Qty'];
    const csvContent = [headers, ...filteredRows.map(rowToExport)]
      .map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');

    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `grn-report-${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const buildPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    doc.setFontSize(16);
    doc.text('GRN Report', 40, 40);
    doc.setFontSize(10);
    doc.text(`Generated: ${new Date().toLocaleString()}`, 40, 58);
    doc.text(`Date Range: ${startDate || '-'} to ${endDate || '-'}`, 40, 72);

    autoTable(doc, {
      startY: 88,
      head: [['GRN Number', 'Received Date', 'PO Number', 'Supplier', 'Status', 'Item Count', 'Received Qty', 'Accepted Qty', 'Rejected Qty']],
      body: filteredRows.map(rowToExport),
      theme: 'grid',
      styles: { fontSize: 8, cellPadding: 4 },
      headStyles: { fillColor: [22, 163, 74] },
      margin: { left: 20, right: 20 },
      didDrawPage: () => {
        doc.setFontSize(9);
        doc.text(
          `Summary - Total: ${summary.total}, Received: ${summary.received}, Approved: ${summary.approved}, Rejected: ${summary.rejected}, Qty Rec/Acc/Rej: ${summary.totalReceivedQty}/${summary.totalAcceptedQty}/${summary.totalRejectedQty}`,
          20,
          doc.internal.pageSize.getHeight() - 20
        );
      },
    });

    return doc;
  };

  const buildSingleGrnPdf = (grn: GrnRow) => {
    const normalized = {
      ...grn,
      purchaseOrder: grn.purchaseOrder || grn.purchase_order,
      grnItems: grn.grnItems || grn.grn_items || [],
    };

    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });

    const items = Array.isArray(normalized.grnItems) ? normalized.grnItems : [];
    const recQty = items.reduce((sum, i) => sum + Number(i.received_quantity || 0), 0);
    const accQty = items.reduce((sum, i) => sum + Number(i.accepted_quantity || 0), 0);
    const rejQty = items.reduce((sum, i) => sum + Number(i.rejected_quantity || 0), 0);

    const companyName = companyBrand?.name?.trim() || 'Company';
    const companyMeta = [companyBrand?.address, companyBrand?.phone, companyBrand?.email, companyBrand?.website]
      .filter(Boolean)
      .join(' | ');
    const footerText = 'System By Softcodelk(PVT) Ltd www.softcodelk.com';

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text(companyName, 40, 24);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    if (companyMeta) {
      doc.text(companyMeta, 40, 38);
    }
    doc.setDrawColor(180);
    doc.line(40, 46, doc.internal.pageSize.getWidth() - 40, 46);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.text(`GRN Details - ${normalized.grn_number || '-'}`, 40, 64);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.text(`Generated: ${new Date().toLocaleString()}`, 40, 80);
    doc.text(`Received Date: ${toDateLabel(normalized.received_date)}`, 40, 94);
    doc.text(`PO Number: ${normalized.purchaseOrder?.order_number || '-'}`, 40, 108);
    doc.text(`Supplier: ${normalized.purchaseOrder?.supplier?.name || '-'}`, 40, 122);
    doc.text(`Status: ${normalized.status ? normalized.status.toUpperCase() : '-'}`, 40, 136);

    doc.text(`Total Amount: LKR ${toMoney(normalized.total_amount)}`, 420, 80);
    doc.text(`Discount: LKR ${toMoney(normalized.discount_amount)}`, 420, 94);
    doc.text(`Net Amount: LKR ${toMoney(normalized.net_amount)}`, 420, 108);
    doc.text(`Paid Amount: LKR ${toMoney(normalized.paid_amount)}`, 420, 122);
    doc.text(`Payment Ref: ${normalized.payment_reference || '-'}`, 420, 136);

    autoTable(doc, {
      startY: 154,
      head: [['Item', 'Code', 'Rec Qty', 'Acc Qty', 'Rej Qty', 'Purchase Price', 'Quality']],
      body: items.map((item, index) => {
        const poItem = item.purchaseOrderItem || item.purchase_order_item;
        const inv = poItem?.inventory_item;
        const fallbackPrice = Number(poItem?.unit_price || 0);
        const purchasePrice = Number(item.purchase_price ?? fallbackPrice);

        return [
          inv?.name || `Item #${item.purchase_order_item_id || index + 1}`,
          inv?.code || '-',
          String(Number(item.received_quantity || 0)),
          String(Number(item.accepted_quantity || 0)),
          String(Number(item.rejected_quantity || 0)),
          `LKR ${toMoney(purchasePrice)}`,
          item.quality_status || '-',
        ];
      }),
      theme: 'grid',
      styles: { fontSize: 8, cellPadding: 4 },
      headStyles: { fillColor: [16, 185, 129] },
      margin: { left: 20, right: 20, bottom: 42 },
      didDrawPage: () => {
        doc.setFontSize(9);
        doc.text(
          `Summary - Items: ${items.length}, Rec Qty: ${recQty}, Acc Qty: ${accQty}, Rej Qty: ${rejQty}`,
          20,
          doc.internal.pageSize.getHeight() - 26
        );
      },
    });

    if (normalized.notes) {
      const finalY = (doc as any).lastAutoTable?.finalY || 140;
      doc.setFontSize(10);
      doc.text('Notes:', 20, finalY + 18);
      const splitNotes = doc.splitTextToSize(String(normalized.notes), doc.internal.pageSize.getWidth() - 60);
      doc.text(splitNotes, 20, finalY + 34);
    }

    const pageCount = doc.getNumberOfPages();
    for (let page = 1; page <= pageCount; page++) {
      doc.setPage(page);
      doc.setFontSize(8);
      doc.setTextColor(80);
      doc.text(footerText, doc.internal.pageSize.getWidth() / 2, doc.internal.pageSize.getHeight() - 10, { align: 'center' });
      doc.setTextColor(0);
    }

    return doc;
  };

  const viewPdf = () => window.open(buildPdf().output('bloburl'), '_blank');
  const downloadPdf = () => buildPdf().save(`grn-report-${new Date().toISOString().split('T')[0]}.pdf`);

  if (!token || !accessReady) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <PageSkeleton />
      </div>
    );
  }

  return (
    <div className="text-stone-900">

      <main className="w-full">
        <div className="mb-6 border-b border-stone-200 pb-5">
          <h2 className="text-xl font-semibold tracking-tight text-stone-900">GRN <span>Report</span></h2>
          <p className="mt-0.5 text-sm text-stone-500">Goods received notes overview with quantity and quality status analytics.</p>
        </div>

        {errorMessage && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{errorMessage}</div>}

        <section className="rounded-lg border border-stone-200 bg-white p-4 md:p-5 mb-6">
          <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-stone-700 mb-1">Search</label>
              <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="GRN number, PO number, supplier" className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2" />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">Status</label>
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as any)} className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2">
                <option value="all">All</option>
                <option value="draft">Draft</option>
                <option value="received">Received</option>
                <option value="inspected">Inspected</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">From Date</label>
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2" />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">To Date</label>
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2" />
            </div>
            <div className="md:col-span-2 flex items-end">
              <button type="button" onClick={() => fetchRows()} disabled={loading} className="w-full px-4 py-2 bg-stone-900 border border-transparent rounded-md text-sm font-semibold text-white disabled:opacity-60">{loading ? 'Loading...' : 'Refresh Data'}</button>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <button onClick={viewPdf} className="px-4 py-2 rounded-md text-sm font-medium border border-stone-300 bg-white text-stone-700 hover:bg-stone-50">View PDF</button>
            <button onClick={downloadPdf} className="px-4 py-2 rounded-md text-sm font-medium border border-stone-300 bg-white text-stone-700 hover:bg-stone-50">Download PDF</button>
            <button onClick={exportCsv} className="px-4 py-2 rounded-md text-sm font-medium border border-stone-300 bg-white text-stone-700 hover:bg-stone-50">Download CSV (Excel)</button>
          </div>
        </section>

        <section className="rounded-lg border border-stone-200 bg-white overflow-hidden">
          <div className="px-4 py-3 border-b border-stone-100 bg-stone-50 flex flex-wrap gap-3 text-sm text-stone-900">
            <span>Total: <strong>{summary.total}</strong></span>
            <span>Received: <strong>{summary.received}</strong></span>
            <span>Approved: <strong>{summary.approved}</strong></span>
            <span>Rejected: <strong>{summary.rejected}</strong></span>
            <span>Qty Rec/Acc/Rej: <strong>{summary.totalReceivedQty}/{summary.totalAcceptedQty}/{summary.totalRejectedQty}</strong></span>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-stone-200">
              <thead className="bg-stone-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">GRN Number</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Received Date</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">PO Number</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Supplier</th>
                  <th className="px-4 py-3 text-right text-xs font-medium text-stone-600">Items</th>
                  <th className="px-4 py-3 text-right text-xs font-medium text-stone-600">Rec Qty</th>
                  <th className="px-4 py-3 text-right text-xs font-medium text-stone-600">Acc Qty</th>
                  <th className="px-4 py-3 text-right text-xs font-medium text-stone-600">Rej Qty</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Status</th>
                  <th className="px-4 py-3 text-right text-xs font-medium text-stone-600">Action</th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-stone-100">
                {filteredRows.length === 0 ? (
                  <tr><td colSpan={10} className="px-4 py-10 text-center text-sm text-stone-500">No GRN records found.</td></tr>
                ) : (
                  pagedRows.map((row, idx) => {
                    const items = Array.isArray(row.grnItems) ? row.grnItems : [];
                    const recQty = items.reduce((sum, i) => sum + Number(i.received_quantity || 0), 0);
                    const accQty = items.reduce((sum, i) => sum + Number(i.accepted_quantity || 0), 0);
                    const rejQty = items.reduce((sum, i) => sum + Number(i.rejected_quantity || 0), 0);

                    return (
                      <tr key={row.id} className={idx % 2 === 0 ? 'bg-white' : 'bg-stone-50/40'}>
                        <td className="px-4 py-3 text-sm text-stone-700">{row.grn_number || '-'}</td>
                        <td className="px-4 py-3 text-sm text-stone-700">{toDateLabel(row.received_date)}</td>
                        <td className="px-4 py-3 text-sm text-stone-700">{row.purchaseOrder?.order_number || '-'}</td>
                        <td className="px-4 py-3 text-sm text-stone-900 font-medium">{row.purchaseOrder?.supplier?.name || '-'}</td>
                        <td className="px-4 py-3 text-sm text-stone-700 text-right">{items.length}</td>
                        <td className="px-4 py-3 text-sm text-stone-700 text-right">{recQty}</td>
                        <td className="px-4 py-3 text-sm text-stone-700 text-right">{accQty}</td>
                        <td className="px-4 py-3 text-sm text-stone-700 text-right">{rejQty}</td>
                        <td className="px-4 py-3 text-sm"><span className={`inline-flex px-2 py-1 rounded-full text-xs font-semibold ${getStatusPillClass(row.status)}`}>{row.status ? row.status.toUpperCase() : '-'}</span></td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedGrn(row)}
                            className="inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100"
                          >
                            View
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col gap-3 border-t border-stone-100 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-sm text-stone-600">
              Showing {filteredRows.length === 0 ? 0 : pageStart + 1} to {Math.min(pageEnd, filteredRows.length)} of {filteredRows.length} records
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="text-sm text-stone-600">Rows:</label>
              <select
                value={rowsPerPage}
                onChange={(e) => setRowsPerPage(Number(e.target.value))}
                className="rounded-md border border-stone-300 px-2 py-1 text-sm text-stone-900"
              >
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>

              <button
                type="button"
                onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                disabled={currentPage === 1}
                className="rounded-md border border-stone-300 px-3 py-1 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Prev
              </button>
              <span className="text-sm text-stone-700">Page {currentPage} of {totalPages}</span>
              <button
                type="button"
                onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                disabled={currentPage === totalPages}
                className="rounded-md border border-stone-300 px-3 py-1 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Next
              </button>
            </div>
          </div>
        </section>

        {selectedGrn && (
          <div className="fixed inset-0 z-[120] flex items-end justify-center bg-stone-950/60 p-0 sm:items-center sm:p-4">
            <div className="flex h-[100dvh] w-full flex-col overflow-hidden rounded-none border border-stone-200 bg-white sm:h-auto sm:max-h-[90dvh] sm:max-w-5xl sm:rounded-lg">
              <div className="sticky top-0 z-10 border-b border-emerald-100 bg-stone-50 px-4 py-3 sm:px-6 sm:py-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold tracking-[0.2em] text-emerald-700">GRN Full Details</p>
                    <h3 className="mt-1 text-lg sm:text-xl font-semibold text-stone-900">{selectedGrn.grn_number || '-'}</h3>
                    <p className="mt-1 text-xs sm:text-sm text-stone-600">Received: {toDateLabel(selectedGrn.received_date)} • PO: {selectedGrn.purchaseOrder?.order_number || '-'}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => buildSingleGrnPdf(selectedGrn).save(`${selectedGrn.grn_number || 'grn'}-full-report.pdf`)}
                      className="inline-flex items-center rounded-lg border border-emerald-200 bg-emerald-100 px-3 py-2 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-200"
                    >
                      Generate PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedGrn(null)}
                      className="inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-lg border border-stone-200 bg-white text-lg sm:text-xl text-stone-600 transition hover:bg-stone-50"
                    >
                      &times;
                    </button>
                  </div>
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-6 space-y-4 sm:space-y-6">
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                  <div className="rounded-lg border border-stone-200 bg-stone-50 p-4">
                    <p className="text-xs font-semibold tracking-[0.15em] text-stone-500">Supplier</p>
                    <p className="mt-2 text-sm font-semibold text-stone-900">{selectedGrn.purchaseOrder?.supplier?.name || '-'}</p>
                  </div>
                  <div className="rounded-lg border border-stone-200 bg-stone-50 p-4">
                    <p className="text-xs font-semibold tracking-[0.15em] text-stone-500">Status</p>
                    <p className="mt-2">
                      <span className={`inline-flex px-2 py-1 rounded-full text-xs font-semibold ${getStatusPillClass(selectedGrn.status)}`}>
                        {selectedGrn.status ? selectedGrn.status.toUpperCase() : '-'}
                      </span>
                    </p>
                  </div>
                  <div className="rounded-lg border border-stone-200 bg-stone-50 p-4">
                    <p className="text-xs font-semibold tracking-[0.15em] text-stone-500">Payment</p>
                    <p className="mt-2 text-sm text-stone-800">
                      {(selectedGrn.payment_timing || 'post_payment') === 'on_time'
                        ? `On-time (${selectedGrn.payment_type || '-'})`
                        : 'Post payment'}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4">
                    <p className="text-xs font-semibold tracking-[0.15em] text-emerald-700">Total Amount</p>
                    <p className="mt-2 text-lg font-bold text-emerald-900">LKR {toMoney(selectedGrn.total_amount)}</p>
                  </div>
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
                    <p className="text-xs font-semibold tracking-[0.15em] text-amber-700">Discount</p>
                    <p className="mt-2 text-lg font-bold text-amber-900">LKR {toMoney(selectedGrn.discount_amount)}</p>
                  </div>
                  <div className="rounded-lg border border-cyan-200 bg-cyan-50 p-4">
                    <p className="text-xs font-semibold tracking-[0.15em] text-cyan-700">Net Amount</p>
                    <p className="mt-2 text-lg font-bold text-cyan-900">LKR {toMoney(selectedGrn.net_amount)}</p>
                  </div>
                  <div className="rounded-lg border border-violet-200 bg-violet-50 p-4">
                    <p className="text-xs font-semibold tracking-[0.15em] text-violet-700">Paid Amount</p>
                    <p className="mt-2 text-lg font-bold text-violet-900">LKR {toMoney(selectedGrn.paid_amount)}</p>
                  </div>
                </div>

                <div className="rounded-lg border border-stone-200 bg-white p-4">
                  <p className="text-xs font-semibold tracking-[0.15em] text-stone-500">Payment Reference</p>
                  <p className="mt-1 text-sm text-stone-800">{selectedGrn.payment_reference || '-'}</p>
                  {selectedGrn.payment_note ? (
                    <>
                      <p className="mt-3 text-xs font-semibold tracking-[0.15em] text-stone-500">Payment Note</p>
                      <p className="mt-1 whitespace-pre-wrap text-sm text-stone-800">{selectedGrn.payment_note}</p>
                    </>
                  ) : null}
                </div>

                {Array.isArray(selectedGrn.payment_breakdown) && selectedGrn.payment_breakdown.length > 0 ? (
                  <div className="rounded-lg border border-stone-200 bg-white p-4">
                    <p className="mb-3 text-xs font-semibold tracking-[0.15em] text-stone-500">Payment Breakdown</p>
                    <div className="hidden md:block overflow-x-auto">
                      <table className="min-w-full divide-y divide-stone-200">
                        <thead className="bg-stone-50">
                          <tr>
                            <th className="px-3 py-2 text-left text-xs font-semibold tracking-[0.12em] text-stone-500">Type</th>
                            <th className="px-3 py-2 text-right text-xs font-semibold tracking-[0.12em] text-stone-500">Amount</th>
                            <th className="px-3 py-2 text-left text-xs font-semibold tracking-[0.12em] text-stone-500">Reference</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100 bg-white">
                          {selectedGrn.payment_breakdown.map((line, index) => (
                            <tr key={`pay-line-${index}`}>
                              <td className="px-3 py-2 text-sm text-stone-700">{String(line.payment_type || '-').replace('_', ' ')}</td>
                              <td className="px-3 py-2 text-sm text-right font-semibold text-stone-900">LKR {toMoney(line.amount)}</td>
                              <td className="px-3 py-2 text-sm text-stone-700">{line.reference || '-'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="space-y-2 md:hidden">
                      {selectedGrn.payment_breakdown.map((line, index) => (
                        <div key={`pay-line-mobile-${index}`} className="rounded-lg border border-stone-200 bg-stone-50 p-3">
                          <p className="text-xs font-semibold tracking-[0.12em] text-stone-500">{String(line.payment_type || '-').replace('_', ' ')}</p>
                          <p className="mt-1 text-sm font-semibold text-stone-900">LKR {toMoney(line.amount)}</p>
                          <p className="mt-1 text-xs text-stone-600">Ref: {line.reference || '-'}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                <div className="rounded-lg border border-stone-200 bg-white p-4">
                  <p className="mb-3 text-xs font-semibold tracking-[0.15em] text-stone-500">GRN Items</p>
                  <div className="hidden lg:block overflow-x-auto">
                    <table className="min-w-full divide-y divide-stone-200">
                      <thead className="bg-stone-50">
                        <tr>
                          <th className="px-3 py-2 text-left text-xs font-semibold tracking-[0.12em] text-stone-500">Item</th>
                          <th className="px-3 py-2 text-left text-xs font-semibold tracking-[0.12em] text-stone-500">Code</th>
                          <th className="px-3 py-2 text-right text-xs font-semibold tracking-[0.12em] text-stone-500">Rec Qty</th>
                          <th className="px-3 py-2 text-right text-xs font-semibold tracking-[0.12em] text-stone-500">Acc Qty</th>
                          <th className="px-3 py-2 text-right text-xs font-semibold tracking-[0.12em] text-stone-500">Rej Qty</th>
                          <th className="px-3 py-2 text-right text-xs font-semibold tracking-[0.12em] text-stone-500">Purchase Price</th>
                          <th className="px-3 py-2 text-left text-xs font-semibold tracking-[0.12em] text-stone-500">Quality</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100 bg-white">
                        {(selectedGrn.grnItems || []).map((item, index) => {
                          const poItem = item.purchaseOrderItem || item.purchase_order_item;
                          const inv = poItem?.inventory_item;
                          const fallbackPrice = Number(poItem?.unit_price || 0);
                          const purchasePrice = Number(item.purchase_price ?? fallbackPrice);

                          return (
                            <tr key={item.id || index}>
                              <td className="px-3 py-2 text-sm font-medium text-stone-900">{inv?.name || `Item #${item.purchase_order_item_id || index + 1}`}</td>
                              <td className="px-3 py-2 text-sm text-stone-700">{inv?.code || '-'}</td>
                              <td className="px-3 py-2 text-sm text-right text-stone-700">{Number(item.received_quantity || 0)}</td>
                              <td className="px-3 py-2 text-sm text-right text-stone-700">{Number(item.accepted_quantity || 0)}</td>
                              <td className="px-3 py-2 text-sm text-right text-stone-700">{Number(item.rejected_quantity || 0)}</td>
                              <td className="px-3 py-2 text-sm text-right text-stone-700">LKR {toMoney(purchasePrice)}</td>
                              <td className="px-3 py-2 text-sm text-stone-700">{item.quality_status || '-'}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="space-y-3 lg:hidden">
                    {(selectedGrn.grnItems || []).map((item, index) => {
                      const poItem = item.purchaseOrderItem || item.purchase_order_item;
                      const inv = poItem?.inventory_item;
                      const fallbackPrice = Number(poItem?.unit_price || 0);
                      const purchasePrice = Number(item.purchase_price ?? fallbackPrice);

                      return (
                        <div key={`grn-item-mobile-${item.id || index}`} className="rounded-lg border border-stone-200 bg-stone-50 p-3">
                          <p className="text-sm font-semibold text-stone-900">{inv?.name || `Item #${item.purchase_order_item_id || index + 1}`}</p>
                          <p className="mt-0.5 text-xs text-stone-600">{inv?.code || '-'}</p>
                          <div className="mt-2 grid grid-cols-2 gap-2 text-xs text-stone-700">
                            <p>Rec Qty: <span className="font-semibold text-stone-900">{Number(item.received_quantity || 0)}</span></p>
                            <p>Acc Qty: <span className="font-semibold text-stone-900">{Number(item.accepted_quantity || 0)}</span></p>
                            <p>Rej Qty: <span className="font-semibold text-stone-900">{Number(item.rejected_quantity || 0)}</span></p>
                            <p>Quality: <span className="font-semibold text-stone-900">{item.quality_status || '-'}</span></p>
                          </div>
                          <p className="mt-2 text-xs text-stone-700">Purchase Price: <span className="font-semibold text-stone-900">LKR {toMoney(purchasePrice)}</span></p>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-lg border border-stone-200 bg-white p-4">
                  <p className="text-xs font-semibold tracking-[0.15em] text-stone-500">Notes</p>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-stone-800">{selectedGrn.notes || '-'}</p>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
