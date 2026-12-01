'use client';

import { GROUP_LABELS, ratioText, type Group, type Snapshot, type Valuation } from './valuation';

export type ReportType = 'company_valuation' | 'asset_valuation' | 'liability_summary' | 'nav' | 'depreciation' | 'balance_sheet' | 'comparison';

export type Section = { heading: string; columns: string[]; rows: (string | number)[][]; numeric?: number[]; totalRow?: (string | number)[] };
export type Report = { title: string; subtitle: string[]; sections: Section[]; footnotes: string[] };

type AssetRow = {
  asset_code: string;
  name: string;
  category: string;
  company?: { name: string } | null;
  purchase_date: string;
  purchase_cost: string;
  accumulated_depreciation: string;
  accumulated_impairment: string;
  book_value: string;
  depreciation_method: string;
  useful_life_years: string;
  depreciated_to: string | null;
};

type LiabilityRow = {
  liability_code: string;
  name: string;
  classification: 'current' | 'non_current';
  category: string;
  creditor: string;
  company?: { name: string } | null;
  original_amount: string;
  interest_rate: string;
  outstanding_balance: string;
  maturity_date: string | null;
};

export type ReportPayload = {
  type: ReportType;
  generated_at: string;
  generated_by: string;
  company: string;
  valuation: Valuation;
  assets?: AssetRow[];
  liabilities?: LiabilityRow[];
};

export const REPORT_TYPES: { key: ReportType; label: string; description: string }[] = [
  { key: 'company_valuation', label: 'Company valuation report', description: 'Totals, net asset value (book and adjusted), ratios and every source line.' },
  { key: 'asset_valuation', label: 'Asset valuation report', description: 'Every fixed asset with cost, depreciation, impairment and book value.' },
  { key: 'liability_summary', label: 'Liability summary report', description: 'Outstanding liabilities, current and non-current, by creditor.' },
  { key: 'nav', label: 'Net asset value report', description: 'Book and adjusted NAV, with the approved market adjustments behind them.' },
  { key: 'depreciation', label: 'Depreciation report', description: 'Accumulated depreciation and impairment per asset and category.' },
  { key: 'balance_sheet', label: 'Balance sheet', description: 'Statement of financial position from the valuation lines.' },
  { key: 'comparison', label: 'Historical valuation comparison', description: 'Two saved snapshots side by side.' },
];

const n2 = (v: number | string | null | undefined) =>
  v === null || v === undefined || v === '' ? 'N/A' : Number(v).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const date = (v?: string | null) => (v ? new Date(v.length === 10 ? `${v}T00:00:00` : v).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');

const DISCLAIMER = 'Net asset value is a book measure of assets less liabilities. It is not a guaranteed market or selling price of the business.';

const header = (p: ReportPayload) => [
  `${p.company} · as of ${date(p.valuation.as_of)}`,
  `Generated ${new Date(p.generated_at).toLocaleString('en-GB')} by ${p.generated_by} · amounts in LKR`,
  ...(p.valuation.is_complete ? [] : ['Incomplete data: some source balances were unavailable and are excluded from totals.']),
];

const lineSections = (v: Valuation): Section[] =>
  (Object.keys(GROUP_LABELS) as Group[]).map((g) => {
    const rows = v.lines.filter((l) => l.group === g);
    return {
      heading: GROUP_LABELS[g],
      columns: ['Line', 'Source', 'Status', 'Amount (LKR)'],
      numeric: [3],
      rows: rows.map((l) => [l.label, l.sources.join('; '), l.status.replace('_', ' '), n2(l.amount)]),
      totalRow: ['Total', '', '', n2(rows.reduce((s, l) => s + Number(l.amount || 0), 0))],
    };
  });

const totalsSection = (v: Valuation): Section => ({
  heading: 'Summary',
  columns: ['', 'Book value', 'Adjusted'],
  numeric: [1, 2],
  rows: [
    ['Current assets', n2(v.totals.current_assets), n2(v.adjusted.current_assets)],
    ['Non-current assets', n2(v.totals.non_current_assets), n2(v.adjusted.non_current_assets)],
    ['Total assets', n2(v.totals.total_assets), n2(v.adjusted.total_assets)],
    ['Current liabilities', n2(v.totals.current_liabilities), n2(v.adjusted.current_liabilities)],
    ['Non-current liabilities', n2(v.totals.non_current_liabilities), n2(v.adjusted.non_current_liabilities)],
    ['Total liabilities', n2(v.totals.total_liabilities), n2(v.adjusted.total_liabilities)],
    ['Net asset value', n2(v.totals.net_asset_value), n2(v.adjusted.net_asset_value)],
    ['Accumulated depreciation', n2(v.totals.accumulated_depreciation), ''],
  ],
});

const ratioSection = (v: Valuation): Section => ({
  heading: 'Financial health',
  columns: ['Indicator', 'Book value', 'Adjusted'],
  numeric: [1, 2],
  rows: [
    ['Current ratio', ratioText(v.ratios.current_ratio, '×'), ratioText(v.adjusted.ratios.current_ratio, '×')],
    ['Debt to assets', ratioText(v.ratios.debt_to_assets, '%'), ratioText(v.adjusted.ratios.debt_to_assets, '%')],
    ['Debt to equity', ratioText(v.ratios.debt_to_equity, '×'), ratioText(v.adjusted.ratios.debt_to_equity, '×')],
    ['Working capital', n2(v.ratios.working_capital), n2(v.adjusted.ratios.working_capital)],
    ['Equity ratio', ratioText(v.ratios.equity_ratio, '%'), ratioText(v.adjusted.ratios.equity_ratio, '%')],
  ],
});

const adjustmentSection = (v: Valuation): Section => ({
  heading: 'Approved market-value adjustments',
  columns: ['Reference', 'Description', 'Basis', 'Book', 'Market', 'Difference'],
  numeric: [3, 4, 5],
  rows: (v.adjustments || []).map((a) => [a.reference, a.description, `${a.basis}${a.evidence_reference ? ` (${a.evidence_reference})` : ''}`, n2(a.book_amount), n2(a.adjusted_amount), n2(a.difference)]),
});

const notes = (v: Valuation) => [
  ...(v.warnings || []).map((w) => w.message),
  ...(v.exclusions || []).map((x) => `Excluded as duplicate: ${x.label} (${n2(x.amount)}). ${x.reason}`),
];

export function buildReport(p: ReportPayload): Report {
  const v = p.valuation;
  switch (p.type) {
    case 'company_valuation':
      return {
        title: 'Company valuation report',
        subtitle: header(p),
        sections: [totalsSection(v), ratioSection(v), ...(v.lines.length ? lineSections(v) : []), ...(v.adjustments?.length ? [adjustmentSection(v)] : [])],
        footnotes: [DISCLAIMER, ...notes(v)],
      };
    case 'nav':
      return {
        title: 'Net asset value report',
        subtitle: header(p),
        sections: [totalsSection(v), adjustmentSection(v), ratioSection(v)],
        footnotes: [DISCLAIMER, 'Market adjustments are shown separately and do not change the official accounting balances.'],
      };
    case 'balance_sheet': {
      const block = (g: Group) => v.lines.filter((l) => l.group === g && (l.amount === null || Number(l.amount) !== 0)).map((l) => [l.label, n2(l.amount)]);
      return {
        title: 'Balance sheet (statement of financial position)',
        subtitle: header(p),
        sections: [
          { heading: 'Non-current assets', columns: ['', 'LKR'], numeric: [1], rows: block('non_current_asset'), totalRow: ['Total non-current assets', n2(v.totals.non_current_assets)] },
          { heading: 'Current assets', columns: ['', 'LKR'], numeric: [1], rows: block('current_asset'), totalRow: ['Total current assets', n2(v.totals.current_assets)] },
          { heading: 'Total assets', columns: ['', 'LKR'], numeric: [1], rows: [], totalRow: ['Total assets', n2(v.totals.total_assets)] },
          { heading: 'Current liabilities', columns: ['', 'LKR'], numeric: [1], rows: block('current_liability'), totalRow: ['Total current liabilities', n2(v.totals.current_liabilities)] },
          { heading: 'Non-current liabilities', columns: ['', 'LKR'], numeric: [1], rows: block('non_current_liability'), totalRow: ['Total non-current liabilities', n2(v.totals.non_current_liabilities)] },
          { heading: 'Equity', columns: ['', 'LKR'], numeric: [1], rows: [], totalRow: ['Net assets (equity)', n2(v.totals.net_asset_value)] },
        ],
        footnotes: [
          'Prepared from module balances; the ERP has no general ledger, so equity is shown as net assets and is not split into capital and retained earnings.',
          ...notes(v),
        ],
      };
    }
    case 'asset_valuation':
    case 'depreciation': {
      const assets = p.assets || [];
      const sum = (k: keyof AssetRow) => n2(assets.reduce((s, a) => s + Number(a[k] || 0), 0));
      const isDep = p.type === 'depreciation';
      return {
        title: isDep ? 'Depreciation report' : 'Asset valuation report',
        subtitle: header(p),
        sections: [
          {
            heading: isDep ? 'Depreciation by asset' : 'Fixed assets held',
            columns: isDep
              ? ['Code', 'Asset', 'Category', 'Method', 'Life (yrs)', 'Depreciated to', 'Cost', 'Acc. depreciation', 'Impairment', 'Book value']
              : ['Code', 'Asset', 'Category', 'Branch', 'Purchased', 'Cost', 'Acc. depreciation', 'Impairment', 'Book value'],
            numeric: isDep ? [6, 7, 8, 9] : [5, 6, 7, 8],
            rows: assets.map((a) =>
              isDep
                ? [a.asset_code, a.name, a.category, a.depreciation_method.replace('_', ' '), Number(a.useful_life_years), date(a.depreciated_to), n2(a.purchase_cost), n2(a.accumulated_depreciation), n2(a.accumulated_impairment), n2(a.book_value)]
                : [a.asset_code, a.name, a.category, a.company?.name || '—', date(a.purchase_date), n2(a.purchase_cost), n2(a.accumulated_depreciation), n2(a.accumulated_impairment), n2(a.book_value)]
            ),
            totalRow: isDep
              ? ['Total', '', '', '', '', '', sum('purchase_cost'), sum('accumulated_depreciation'), sum('accumulated_impairment'), sum('book_value')]
              : ['Total', '', '', '', '', sum('purchase_cost'), sum('accumulated_depreciation'), sum('accumulated_impairment'), sum('book_value')],
          },
        ],
        footnotes: ['Net book value = cost (or revalued amount) − accumulated depreciation − accumulated impairment. Disposed assets are excluded.', ...(v.warnings || []).filter((w) => w.level === 'warning').map((w) => w.message)],
      };
    }
    case 'liability_summary': {
      const rows = p.liabilities || [];
      const block = (cls: 'current' | 'non_current'): Section => {
        const list = rows.filter((l) => l.classification === cls);
        return {
          heading: cls === 'current' ? 'Current liabilities' : 'Non-current liabilities',
          columns: ['Code', 'Liability', 'Category', 'Creditor', 'Interest', 'Maturity', 'Original', 'Outstanding'],
          numeric: [6, 7],
          rows: list.map((l) => [l.liability_code, l.name, l.category, l.creditor, Number(l.interest_rate) ? `${Number(l.interest_rate)}%` : '—', date(l.maturity_date), n2(l.original_amount), n2(l.outstanding_balance)]),
          totalRow: ['Total', '', '', '', '', '', n2(list.reduce((s, l) => s + Number(l.original_amount), 0)), n2(list.reduce((s, l) => s + Number(l.outstanding_balance), 0))],
        };
      };
      return {
        title: 'Liability summary report',
        subtitle: header(p),
        sections: [
          block('current'),
          block('non_current'),
          ...(v.lines.length ? [lineSections(v)[2], lineSections(v)[3]] : []),
        ],
        footnotes: [
          'Register entries are outstanding principal. The valuation totals below also include GRN payables, processed payroll and customer advances from their own modules, and move long-term principal due within 12 months into current liabilities.',
          ...(v.exclusions || []).map((x) => `Excluded as duplicate: ${x.label}. ${x.reason}`),
        ],
      };
    }
    default:
      return { title: 'Report', subtitle: header(p), sections: [], footnotes: [] };
  }
}

export function buildComparisonReport(a: Snapshot, b: Snapshot, totals: { key: string; a: number; b: number; change: number }[], labels: Record<string, string>): Report {
  return {
    title: 'Historical valuation comparison',
    subtitle: [`${a.reference} (${date(a.valuation_date)}) → ${b.reference} (${date(b.valuation_date)})`, `Scope: ${a.company?.name || 'Consolidated'} / ${b.company?.name || 'Consolidated'} · amounts in LKR`],
    sections: [
      {
        heading: 'Totals',
        columns: ['', date(a.valuation_date), date(b.valuation_date), 'Change'],
        numeric: [1, 2, 3],
        rows: totals.map((t) => [labels[t.key] || t.key, n2(t.a), n2(t.b), n2(t.change)]),
      },
    ],
    footnotes: ['Snapshots are frozen when saved; later balance changes do not affect them.', DISCLAIMER],
  };
}

// ---------------------------------------------------------------------------
// Renderers

export async function exportPdf(report: Report, fileName: string) {
  const jsPDF = (await import('jspdf')).default;
  const autoTable = (await import('jspdf-autotable')).default;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  doc.setFontSize(15);
  doc.text(report.title, 40, 40);
  doc.setFontSize(9);
  report.subtitle.forEach((line, i) => doc.text(line, 40, 58 + i * 12));
  let y = 58 + report.subtitle.length * 12 + 10;

  for (const s of report.sections) {
    autoTable(doc, {
      startY: y,
      head: [[{ content: s.heading, colSpan: s.columns.length, styles: { halign: 'left', fillColor: [41, 37, 36] } }], s.columns],
      body: [...s.rows, ...(s.totalRow ? [s.totalRow] : [])],
      theme: 'grid',
      styles: { fontSize: 8, cellPadding: 3 },
      headStyles: { fillColor: [87, 83, 78] },
      columnStyles: Object.fromEntries((s.numeric || []).map((c) => [c, { halign: 'right' }])),
      didParseCell: (data) => {
        if (s.totalRow && data.section === 'body' && data.row.index === s.rows.length) data.cell.styles.fontStyle = 'bold';
      },
      margin: { left: 40, right: 40 },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 14;
  }

  doc.setFontSize(8);
  report.footnotes.forEach((f) => {
    const lines = doc.splitTextToSize(f, doc.internal.pageSize.getWidth() - 80);
    if (y + lines.length * 10 > doc.internal.pageSize.getHeight() - 30) {
      doc.addPage();
      y = 40;
    }
    doc.text(lines, 40, y);
    y += lines.length * 10 + 4;
  });
  doc.save(`${fileName}.pdf`);
}

const xml = (v: string | number) => String(v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);

/** Excel 2003 XML workbook: opens natively in Excel without an extra library. */
export function exportExcel(report: Report, fileName: string) {
  const cell = (v: string | number, style = '') => {
    const numeric = typeof v === 'string' && /^-?[\d,]+\.\d{2}$/.test(v);
    return numeric
      ? `<Cell${style ? ` ss:StyleID="${style}"` : ' ss:StyleID="num"'}><Data ss:Type="Number">${v.replace(/,/g, '')}</Data></Cell>`
      : `<Cell${style ? ` ss:StyleID="${style}"` : ''}><Data ss:Type="String">${xml(v)}</Data></Cell>`;
  };
  const rows: string[] = [];
  rows.push(`<Row>${cell(report.title, 'title')}</Row>`);
  report.subtitle.forEach((s) => rows.push(`<Row>${cell(s)}</Row>`));
  for (const s of report.sections) {
    rows.push('<Row/>');
    rows.push(`<Row>${cell(s.heading, 'head')}</Row>`);
    rows.push(`<Row>${s.columns.map((c) => cell(c, 'head')).join('')}</Row>`);
    s.rows.forEach((r) => rows.push(`<Row>${r.map((v) => cell(v)).join('')}</Row>`));
    if (s.totalRow) rows.push(`<Row>${s.totalRow.map((v) => cell(v, typeof v === 'string' && /^-?[\d,]+\.\d{2}$/.test(v) ? 'totalnum' : 'total')).join('')}</Row>`);
  }
  rows.push('<Row/>');
  report.footnotes.forEach((f) => rows.push(`<Row>${cell(f)}</Row>`));

  const workbook = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<Styles>
<Style ss:ID="title"><Font ss:Bold="1" ss:Size="14"/></Style>
<Style ss:ID="head"><Font ss:Bold="1"/><Interior ss:Color="#E7E5E4" ss:Pattern="Solid"/></Style>
<Style ss:ID="num"><NumberFormat ss:Format="#,##0.00"/></Style>
<Style ss:ID="total"><Font ss:Bold="1"/></Style>
<Style ss:ID="totalnum"><Font ss:Bold="1"/><NumberFormat ss:Format="#,##0.00"/></Style>
</Styles>
<Worksheet ss:Name="${xml(report.title.slice(0, 31))}"><Table>${rows.join('\n')}</Table></Worksheet>
</Workbook>`;
  const url = URL.createObjectURL(new Blob([workbook], { type: 'application/vnd.ms-excel' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${fileName}.xls`;
  link.click();
  URL.revokeObjectURL(url);
}

export function printReport(report: Report) {
  const win = window.open('', '_blank', 'width=1000,height=800');
  if (!win) return;
  const table = (s: Section) => `
    <h2>${xml(s.heading)}</h2>
    <table><thead><tr>${s.columns.map((c, i) => `<th class="${s.numeric?.includes(i) ? 'r' : ''}">${xml(c)}</th>`).join('')}</tr></thead>
    <tbody>${s.rows.map((r) => `<tr>${r.map((v, i) => `<td class="${s.numeric?.includes(i) ? 'r' : ''}">${xml(v)}</td>`).join('')}</tr>`).join('')}
    ${s.totalRow ? `<tr class="t">${s.totalRow.map((v, i) => `<td class="${s.numeric?.includes(i) ? 'r' : ''}">${xml(v)}</td>`).join('')}</tr>` : ''}</tbody></table>`;
  win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${xml(report.title)}</title><style>
    @page { margin: 14mm; } body { font: 11px Arial, Helvetica, sans-serif; color: #1c1917; }
    h1 { font-size: 18px; margin: 0 0 4px; } h2 { font-size: 12px; margin: 18px 0 6px; } .sub { color: #57534e; margin: 0; }
    table { width: 100%; border-collapse: collapse; } th, td { border-bottom: 1px solid #e7e5e4; padding: 4px 6px; text-align: left; vertical-align: top; }
    th { background: #f5f5f4; font-weight: 600; } .r { text-align: right; font-variant-numeric: tabular-nums; } tr.t td { font-weight: 700; border-top: 1px solid #a8a29e; }
    .notes { margin-top: 18px; color: #57534e; font-size: 10px; } .notes p { margin: 3px 0; }
  </style></head><body>
    <h1>${xml(report.title)}</h1>${report.subtitle.map((s) => `<p class="sub">${xml(s)}</p>`).join('')}
    ${report.sections.map(table).join('')}
    <div class="notes">${report.footnotes.map((f) => `<p>${xml(f)}</p>`).join('')}</div>
    <script>window.onload = function () { window.focus(); window.print(); };</script>
  </body></html>`);
  win.document.close();
}
