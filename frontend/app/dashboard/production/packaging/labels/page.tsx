'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import axios from '@/lib/http';
import { Badge, Empty, Notice, PageHeader, ui } from '../../_components/ui';

type PackagingRow = {
  id: number;
  packed_quantity: number;
  status: 'planned' | 'packed' | 'dispatched';
  label_code: string;
  barcode_value?: string | null;
  qr_value?: string | null;
  packed_at?: string | null;
  productionOrder?: {
    plan?: { order_number?: string | null; plan_date?: string | null } | null;
    product?: { code: string; name: string; unit: string } | null;
  };
};

export default function PackagingLabelsPage() {
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [rows, setRows] = useState<PackagingRow[]>([]);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  const [statusFilter, setStatusFilter] = useState<'packed' | 'dispatched' | ''>('');
  const [search, setSearch] = useState('');

  const router = useRouter();
  const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000';

  const authHeaders = (authToken: string) => ({ Authorization: `Bearer ${authToken}` });

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken || storedToken === 'undefined' || storedToken === 'null') {
      router.push('/');
      return;
    }
    setToken(storedToken);
  }, [router]);

  const loadRows = async (authToken: string) => {
    try {
      setLoading(true);
      setMessage('');

      const res = await axios.get(`${API_URL}/api/production/packaging/batches`, {
        headers: authHeaders(authToken),
        params: {
          status: statusFilter || undefined,
          search: search || undefined,
          per_page: 500,
        },
      });

      const data = res.data?.data?.data || [];
      setRows(data);

      setSelectedIds((prev) => prev.filter((id) => data.some((row: PackagingRow) => row.id === id)));
    } catch (error: any) {
      console.error('Failed to load packaging labels:', error);
      if (error?.response?.status === 401) {
        localStorage.removeItem('token');
        router.push('/');
        return;
      }
      setMessage(error?.response?.data?.message || 'Failed to load packaging labels.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!token) return;
    loadRows(token);
  }, [token]);

  const printableRows = useMemo(() => rows.filter((row) => selectedIds.includes(row.id)), [rows, selectedIds]);

  const allSelectableIds = useMemo(
    () => rows.filter((row) => row.status === 'packed' || row.status === 'dispatched').map((row) => row.id),
    [rows]
  );

  const toggleSelection = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const selectAll = () => {
    setSelectedIds(allSelectableIds);
  };

  const clearSelection = () => {
    setSelectedIds([]);
  };

  const escapeHtml = (value: string) =>
    String(value || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  const printLabels = (targetRows: PackagingRow[]) => {
    if (targetRows.length === 0) {
      alert('Select at least one packaging batch to print labels.');
      return;
    }

    const popup = window.open('', '_blank', 'width=1024,height=768');
    if (!popup) {
      alert('Unable to open print window. Please allow popups.');
      return;
    }

    const labelsHtml = targetRows
      .map((row) => {
        const productCode = row.productionOrder?.product?.code || '-';
        const productName = row.productionOrder?.product?.name || '-';
        const unit = row.productionOrder?.product?.unit || '';
        const orderNo = row.productionOrder?.plan?.order_number || '-';
        const packedQty = Number(row.packed_quantity || 0).toFixed(3);
        const barcode = row.barcode_value || '-';
        const qr = row.qr_value || '-';
        const packedDate = row.packed_at ? new Date(row.packed_at).toLocaleString() : '-';

        return `
          <div class="label">
            <div class="header">PACKAGING LABEL</div>
            <div class="line"><strong>Label:</strong> ${escapeHtml(row.label_code)}</div>
            <div class="line"><strong>Order:</strong> ${escapeHtml(orderNo)}</div>
            <div class="line"><strong>Product:</strong> ${escapeHtml(productCode)} - ${escapeHtml(productName)}</div>
            <div class="line"><strong>Packed Qty:</strong> ${escapeHtml(packedQty)} ${escapeHtml(unit)}</div>
            <div class="line"><strong>Status:</strong> ${escapeHtml(row.status.toUpperCase())}</div>
            <div class="line"><strong>Packed At:</strong> ${escapeHtml(packedDate)}</div>
            <div class="barcode">${escapeHtml(barcode)}</div>
            <div class="qr">${escapeHtml(qr)}</div>
          </div>
        `;
      })
      .join('');

    popup.document.write(`
      <html>
        <head>
          <title>Packaging Labels</title><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,100..1000;1,9..40,100..1000&display=swap" rel="stylesheet">
          <style>
            body { font-family: "DM Sans", sans-serif; margin: 12px; color: #111; }
            .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
            .label { border: 1px solid #333; border-radius: 8px; padding: 10px; page-break-inside: avoid; }
            .header { font-weight: 700; font-size: 13px; margin-bottom: 8px; letter-spacing: 0.4px; }
            .line { font-size: 11px; margin: 3px 0; }
            .barcode, .qr { margin-top: 8px; font-family: "DM Sans", sans-serif; font-size: 10px; border: 1px dashed #666; padding: 5px; }
            @media print { .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
          </style>
        </head>
        <body>
          <div class="grid">
            ${labelsHtml}
          </div>
        </body>
      </html>
    `);

    popup.document.close();
    popup.focus();
    popup.print();
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-stone-50">
        <PageSkeleton />
      </div>
    );
  }

  const allSelected = allSelectableIds.length > 0 && allSelectableIds.every((id) => selectedIds.includes(id));

  return (
    <div className={ui.page}>
      <main className={ui.main}>
        <PageHeader
          title="Print labels"
          description="Print labels for packed or dispatched batches, one at a time or several together."
          actions={
            <Link href="/dashboard/production/packaging" className={ui.secondary}>
              Back to packaging
            </Link>
          }
        />

        {message && <Notice tone="error" onClose={() => setMessage('')}>{message}</Notice>}

        <section className={ui.panel}>
          <div className="grid gap-3 border-b border-stone-200 bg-stone-50 px-5 py-3 sm:grid-cols-[200px_minmax(0,1fr)_auto] sm:items-end">
            <div>
              <label htmlFor="lbl-status" className={ui.label}>
                Status
              </label>
              <select id="lbl-status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as 'packed' | 'dispatched' | '')} className={ui.input}>
                <option value="">Any status</option>
                <option value="packed">Packed</option>
                <option value="dispatched">Dispatched</option>
              </select>
            </div>
            <div>
              <label htmlFor="lbl-search" className={ui.label}>
                Search
              </label>
              <input
                id="lbl-search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Label code, product or order"
                className={ui.input}
              />
            </div>
            <button type="button" onClick={() => token && loadRows(token)} className={ui.secondary}>
              Filter
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 px-5 py-3">
            <p className="text-sm text-stone-600">
              {selectedIds.length === 0 ? 'Nothing selected' : `${selectedIds.length} selected`}
              {selectedIds.length > 0 && (
                <button type="button" onClick={clearSelection} className="ml-3 text-xs text-stone-500 underline-offset-2 hover:text-stone-800 hover:underline">
                  Clear
                </button>
              )}
            </p>
            <button type="button" onClick={() => printLabels(printableRows)} disabled={selectedIds.length === 0} className={ui.primary}>
              Print {selectedIds.length > 0 ? `${selectedIds.length} label${selectedIds.length === 1 ? '' : 's'}` : 'selected'}
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full">
              <thead className={ui.tableHead}>
                <tr>
                  <th className={`${ui.th} w-10`}>
                    <input
                      type="checkbox"
                      aria-label="Select all printable labels"
                      checked={allSelected}
                      disabled={allSelectableIds.length === 0}
                      onChange={() => (allSelected ? clearSelection() : selectAll())}
                      className="h-4 w-4 accent-stone-900"
                    />
                  </th>
                  <th className={ui.th}>Label</th>
                  <th className={ui.th}>Product</th>
                  <th className={ui.th}>Order</th>
                  <th className={ui.thRight}>Packs</th>
                  <th className={ui.th}>Status</th>
                  <th className={ui.thRight}>
                    <span className="sr-only">Print</span>
                  </th>
                </tr>
              </thead>
              <tbody className={ui.tableBody}>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={7}>
                      <Empty>No labels found.</Empty>
                    </td>
                  </tr>
                ) : (
                  rows.map((row) => {
                    const printable = row.status === 'packed' || row.status === 'dispatched';
                    return (
                      <tr key={row.id} className={`${ui.row} ${selectedIds.includes(row.id) ? 'bg-stone-50' : ''}`}>
                        <td className={ui.td}>
                          <input
                            type="checkbox"
                            aria-label={`Select ${row.label_code}`}
                            disabled={!printable}
                            checked={selectedIds.includes(row.id)}
                            onChange={() => toggleSelection(row.id)}
                            className="h-4 w-4 accent-stone-900"
                          />
                        </td>
                        <td className={`${ui.td} font-medium text-stone-900`}>{row.label_code}</td>
                        <td className={ui.td}>
                          {row.productionOrder?.product?.code || '—'} · {row.productionOrder?.product?.name || '—'}
                        </td>
                        <td className={ui.td}>{row.productionOrder?.plan?.order_number || '—'}</td>
                        <td className={ui.tdRight}>{Number(row.packed_quantity || 0).toLocaleString(undefined, { maximumFractionDigits: 3 })}</td>
                        <td className={ui.td}>
                          <Badge tone={row.status === 'packed' ? 'green' : row.status === 'dispatched' ? 'blue' : 'neutral'}>{row.status}</Badge>
                        </td>
                        <td className={`${ui.td} text-right`}>
                          {printable ? (
                            <button type="button" onClick={() => printLabels([row])} className={ui.small}>
                              Print
                            </button>
                          ) : (
                            <span className="text-xs text-stone-400" title="Only packed or dispatched batches can be printed">
                              Not packed yet
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}
