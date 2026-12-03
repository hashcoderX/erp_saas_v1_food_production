import { jsPDF } from 'jspdf';
import autoTable, { type RowInput } from 'jspdf-autotable';
import { createApiClient } from '@/lib/apiClient';

/**
 * Builds a proper report document (not a screenshot of the page): letterhead, title block,
 * tables with totals, notes, signature lines and "Page x of y" on every page.
 */

export type PdfCell = string | number | null | undefined;
export type PdfTable = {
  heading?: string;
  head: string[];
  body: PdfCell[][];
  foot?: PdfCell[];
  /** Column indexes that hold amounts (right-aligned). */
  numeric?: number[];
  empty?: string;
};
export type PdfCompany = {
  name?: string | null;
  address?: string | null;
  phone?: string | null;
  telephone?: string | null;
  email?: string | null;
  website?: string | null;
  tin?: string | null;
  vat_number?: string | null;
  /** PNG or JPEG data URL with its pixel size (see loadLetterhead). */
  logo?: { data: string; width: number; height: number } | null;
};
export type PdfReport = {
  fileName: string;
  title: string;
  company?: PdfCompany;
  /** Shown top right, e.g. [['Employer TIN', '1234'], ['Period', 'March 2027']]. */
  meta?: [string, string | null | undefined][];
  /** Short key figures shown in a band under the title. */
  summary?: [string, string][];
  tables: PdfTable[];
  notes?: string[];
  statement?: string;
  signatures?: string[];
  orientation?: 'portrait' | 'landscape';
};

const INK: [number, number, number] = [28, 25, 23];
const MUTED: [number, number, number] = [120, 113, 108];
const LINE: [number, number, number] = [214, 211, 209];
const WARN: [number, number, number] = [190, 18, 60];

const cell = (v: PdfCell) => (v === null || v === undefined ? '' : String(v));

export function buildReportPdf(r: PdfReport): jsPDF {
  const doc = new jsPDF({ orientation: r.orientation || 'portrait', unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 40;
  let y = M;

  // Letterhead: logo, name, address and contact details on the left; report details on the right.
  const c = r.company || {};
  let textX = M;
  let logoBottom = y;
  if (c.logo?.data) {
    const maxW = 70;
    const maxH = 52;
    const scale = Math.min(maxW / c.logo.width, maxH / c.logo.height);
    const lw = c.logo.width * scale;
    const lh = c.logo.height * scale;
    try {
      doc.addImage(c.logo.data, c.logo.data.startsWith('data:image/png') ? 'PNG' : 'JPEG', M, y - 6, lw, lh);
      textX = M + lw + 12;
      logoBottom = y - 6 + lh;
    } catch {
      /* an unreadable logo never stops the report */
    }
  }
  const textW = W / 2 - textX + M / 2;
  doc.setTextColor(...INK);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(c.name || 'Company', textX, y + 4);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...MUTED);
  let ly = y + 17;
  const contactLines = [
    c.address,
    [c.phone && `Tel: ${c.phone}`, c.telephone && c.telephone !== c.phone && c.telephone].filter(Boolean).join(' / '),
    [c.email, c.website].filter(Boolean).join('  ·  '),
    [c.tin && `TIN: ${c.tin}`, c.vat_number && `VAT Reg. No: ${c.vat_number}`].filter(Boolean).join('  ·  '),
  ].filter((l): l is string => Boolean(l));
  for (const line of contactLines) {
    const wrapped = doc.splitTextToSize(line, textW);
    doc.text(wrapped, textX, ly);
    ly += wrapped.length * 10.5;
  }
  const leftBottom = Math.max(ly - 6, logoBottom);

  // Meta, top right
  let my = y;
  doc.setFontSize(8.5);
  for (const [label, value] of r.meta || []) {
    doc.setTextColor(...MUTED);
    doc.text(label, W - M, my, { align: 'right' });
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...(value ? INK : WARN));
    doc.text(value || 'Not set', W - M, my + 11, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    my += 25;
  }
  y = Math.max(y + 40, my, leftBottom + 8) + 4;

  doc.setDrawColor(...INK);
  doc.setLineWidth(1.2);
  doc.line(M, y, W - M, y);
  y += 22;
  doc.setTextColor(...INK);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(r.title, M, y);
  y += 14;

  // Key figures band
  if (r.summary?.length) {
    y += 6;
    const colW = (W - 2 * M) / r.summary.length;
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.6);
    doc.rect(M, y, W - 2 * M, 36);
    r.summary.forEach(([label, value], i) => {
      const x = M + i * colW + 8;
      if (i > 0) doc.line(M + i * colW, y, M + i * colW, y + 36);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(...MUTED);
      doc.text(label, x, y + 13);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(...INK);
      doc.text(value, x, y + 27);
    });
    y += 36;
  }

  // Tables
  for (const t of r.tables) {
    y += 14;
    if (t.heading) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(...INK);
      doc.text(t.heading, M, y);
      y += 6;
    }
    const numeric = new Set(t.numeric || []);
    const columnStyles: Record<number, { halign: 'right' }> = {};
    numeric.forEach((i) => (columnStyles[i] = { halign: 'right' }));
    const body: RowInput[] = t.body.length
      ? t.body.map((row) => row.map(cell))
      : [[{ content: t.empty || 'Nothing to show for this period.', colSpan: t.head.length, styles: { halign: 'center', textColor: MUTED, fontStyle: 'italic' } }]];

    autoTable(doc, {
      startY: y,
      margin: { left: M, right: M, top: M, bottom: 40 },
      head: [t.head],
      body,
      foot: t.foot ? [t.foot.map(cell)] : undefined,
      showFoot: 'lastPage',
      theme: 'plain',
      styles: { font: 'helvetica', fontSize: 8.5, textColor: INK, cellPadding: { top: 4, bottom: 4, left: 4, right: 4 }, lineColor: LINE, overflow: 'linebreak' },
      headStyles: { fontStyle: 'bold', fontSize: 8, textColor: MUTED, lineWidth: { bottom: 0.8 }, lineColor: INK },
      bodyStyles: { lineWidth: { bottom: 0.4 } },
      footStyles: { fontStyle: 'bold', lineWidth: { top: 1.2 }, lineColor: INK },
      columnStyles,
      didParseCell: (d) => {
        if ((d.section === 'head' || d.section === 'foot') && numeric.has(d.column.index)) d.cell.styles.halign = 'right';
      },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  }

  const ensure = (need: number) => {
    if (y + need > H - 50) {
      doc.addPage();
      y = M;
    }
  };

  // Notes and certification
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  if (r.notes?.length) {
    y += 14;
    for (const n of r.notes) {
      const lines = doc.splitTextToSize(`• ${n}`, W - 2 * M);
      ensure(lines.length * 10 + 2);
      doc.setTextColor(...MUTED);
      doc.text(lines, M, y);
      y += lines.length * 10 + 2;
    }
  }
  if (r.statement) {
    const lines = doc.splitTextToSize(r.statement, W - 2 * M);
    ensure(lines.length * 11 + 14);
    y += 12;
    doc.setTextColor(...INK);
    doc.setFontSize(9);
    doc.text(lines, M, y);
    y += lines.length * 11;
  }

  // Signature lines
  const sigs = r.signatures || [];
  if (sigs.length) {
    ensure(70);
    y += 50;
    const gap = 24;
    const w = (W - 2 * M - gap * (sigs.length - 1)) / sigs.length;
    doc.setDrawColor(...MUTED);
    doc.setLineWidth(0.6);
    doc.setFontSize(7.5);
    doc.setTextColor(...MUTED);
    sigs.forEach((s, i) => {
      const x = M + i * (w + gap);
      doc.line(x, y, x + w, y);
      doc.text(doc.splitTextToSize(s, w), x, y + 10);
    });
  }

  // Footer on every page
  const pages = doc.getNumberOfPages();
  const stamp = new Date().toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...MUTED);
    doc.text(`${r.title} · generated ${stamp} · Ceylone ERP`, M, H - 20);
    doc.text(`Page ${p} of ${pages}`, W - M, H - 20, { align: 'right' });
  }

  return doc;
}

let letterhead: Promise<PdfCompany | null> | null = null;

/** Turns any image data URL (PNG, JPEG, WebP) into PNG with its size, which jsPDF can always place. */
function toPng(dataUrl: string): Promise<PdfCompany['logo']> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        canvas.getContext('2d')?.drawImage(img, 0, 0);
        resolve({ data: canvas.toDataURL('image/png'), width: img.naturalWidth, height: img.naturalHeight });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

/** Company name, address, contacts, tax numbers and logo for report letterheads (loaded once per page visit). */
export function loadLetterhead(): Promise<PdfCompany | null> {
  if (!letterhead) {
    letterhead = (async () => {
      try {
        const token = localStorage.getItem('token') || '';
        const res = await createApiClient(token).get('/company-letterhead');
        const d = res.data?.data;
        if (!d) return null;
        return { ...d, logo: d.logo ? await toPng(d.logo) : null } as PdfCompany;
      } catch {
        letterhead = null; // try again next time
        return null;
      }
    })();
  }
  return letterhead;
}

/** Builds and downloads the PDF, with the company letterhead filled in from Company settings. */
export async function downloadReportPdf(r: PdfReport) {
  const head = await loadLetterhead();
  const company: PdfCompany = { ...(r.company || {}), ...Object.fromEntries(Object.entries(head || {}).filter(([, v]) => v !== null && v !== '')) };
  buildReportPdf({ ...r, company }).save(r.fileName.endsWith('.pdf') ? r.fileName : `${r.fileName}.pdf`);
}

/** Plain number for a PDF cell, with 2 decimals and thousand separators. */
export const pdfMoney = (v: number | null | undefined) => Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
