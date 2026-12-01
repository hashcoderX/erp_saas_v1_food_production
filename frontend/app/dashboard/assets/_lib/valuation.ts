'use client';

export type LineStatus = 'ok' | 'partial' | 'unavailable' | 'not_allocated';
export type Group = 'current_asset' | 'non_current_asset' | 'current_liability' | 'non_current_liability';

export type ValuationLine = {
  key: string;
  group: Group;
  label: string;
  amount: number | null;
  status: LineStatus;
  sources: string[];
  notes: string[];
};

export type Totals = {
  current_assets: number;
  non_current_assets: number;
  total_assets: number;
  current_liabilities: number;
  non_current_liabilities: number;
  total_liabilities: number;
  net_asset_value: number;
  accumulated_depreciation?: number;
  accumulated_impairment?: number;
  fixed_asset_cost?: number;
};

export type Ratios = {
  current_ratio: number | null;
  debt_to_assets: number | null;
  debt_to_equity: number | null;
  working_capital: number;
  equity_ratio: number | null;
  equity: number;
  negative_equity: boolean;
};

export type Adjustment = {
  id: number;
  reference: string;
  company_id: number | null;
  side: 'asset' | 'liability';
  line_key: string;
  description: string;
  effective_date: string;
  book_amount: string;
  adjusted_amount: string;
  difference: number;
  basis: string;
  evidence_reference: string | null;
  notes?: string | null;
  status?: 'pending' | 'approved' | 'rejected' | 'withdrawn';
  created_by?: number | null;
  review_note?: string | null;
  reviewed_at?: string | null;
  created_at?: string;
  company?: { id: number; name: string } | null;
  creator?: { id: number; name: string } | null;
  reviewer?: { id: number; name: string } | null;
};

export type Valuation = {
  as_of: string;
  company_id: number | null;
  is_current_date: boolean;
  lines: ValuationLine[];
  totals: Totals;
  ratios: Ratios;
  adjustments?: Adjustment[];
  adjusted: Totals & { asset_adjustments: number; liability_adjustments: number; adjustments_total: number; ratios: Ratios };
  is_complete: boolean;
  warnings?: { level: 'info' | 'warning'; message: string }[];
  exclusions?: { label: string; amount: number; reason: string }[];
  reconciliation?: {
    label: string;
    used: { label: string; amount: number };
    check: { label: string; amount: number };
    difference: number;
    reconciled: boolean;
  }[];
  details_hidden?: boolean;
};

export type Permissions = { view: boolean; details: boolean; snapshot: boolean; adjust: boolean; approve: boolean; export: boolean };

export type Scope = { branch_locked: boolean; branch_id: number | null; companies: { id: number; name: string }[] };

export type Snapshot = {
  id: number;
  reference: string;
  company_id: number | null;
  valuation_date: string;
  method: 'book_value' | 'adjusted_nav';
  current_assets: string;
  non_current_assets: string;
  current_liabilities: string;
  non_current_liabilities: string;
  total_assets: string;
  total_liabilities: string;
  net_asset_value: string;
  adjustments_total: string;
  adjusted_net_asset_value: string;
  is_complete: boolean;
  notes: string | null;
  created_at: string;
  breakdown?: Valuation;
  company?: { id: number; name: string } | null;
  creator?: { id: number; name: string } | null;
};

export const GROUP_LABELS: Record<Group, string> = {
  current_asset: 'Current assets',
  non_current_asset: 'Non-current assets',
  current_liability: 'Current liabilities',
  non_current_liability: 'Non-current liabilities',
};

export const STATUS_INFO: Record<LineStatus, { label: string; className: string }> = {
  ok: { label: 'Complete', className: 'text-stone-500' },
  partial: { label: 'Partial', className: 'text-amber-700' },
  unavailable: { label: 'Unavailable', className: 'text-rose-700' },
  not_allocated: { label: 'Not by branch', className: 'text-stone-500' },
};

/** LKR, two decimals, with the minus sign kept for negatives. */
export const lkr = (value: number | string | null | undefined) => {
  if (value === null || value === undefined || value === '') return 'N/A';
  const n = Number(value);
  const formatted = Math.abs(n).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${n < 0 ? '−' : ''}LKR ${formatted}`;
};

export const compactLkr = (n: number) => {
  const abs = Math.abs(n);
  const sign = n < 0 ? '−' : '';
  if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(1)}bn`;
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1)}m`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(0)}k`;
  return `${sign}${abs.toFixed(0)}`;
};

export const ratioText = (value: number | null, suffix = '') => (value === null ? 'N/A' : `${value.toLocaleString('en-LK', { maximumFractionDigits: 2 })}${suffix}`);

/** Sri Lankan financial year: 1 April – 31 March. */
export const financialYears = (count = 5) => {
  const now = new Date();
  const startYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return Array.from({ length: count }, (_, i) => {
    const y = startYear - i;
    return { key: `${y}`, label: `FY ${y}/${String((y + 1) % 100).padStart(2, '0')}`, from: `${y}-04-01`, to: `${y + 1}-03-31` };
  });
};

/** Chart palette: reference categorical slots, assigned by identity in fixed order. */
export const SERIES = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948'];

/** Donut groupings: each slice keeps its own slot regardless of size or order. */
export const ASSET_SLICES: { key: string; label: string; lines: string[] }[] = [
  { key: 'cash', label: 'Cash, bank & cheques', lines: ['cash_in_hand', 'bank_balances', 'cheques_in_hand'] },
  { key: 'inventory', label: 'Inventory', lines: ['raw_materials', 'work_in_progress', 'finished_goods'] },
  { key: 'receivables', label: 'Receivables & advances', lines: ['receivables', 'advances_recoverable', 'other_current_assets'] },
  { key: 'property', label: 'Land & buildings', lines: ['land', 'buildings'] },
  { key: 'plant', label: 'Plant & machinery', lines: ['plant_machinery'] },
  { key: 'vehicles', label: 'Motor vehicles', lines: ['motor_vehicles'] },
  { key: 'other_fixed', label: 'Other fixed & intangible', lines: ['furniture_fixtures', 'it_equipment', 'tools_equipment', 'intangibles', 'other_non_current_assets'] },
];

export const LIABILITY_SLICES: { key: string; label: string; lines: string[] }[] = [
  { key: 'suppliers', label: 'Supplier & GRN payables', lines: ['supplier_payables', 'grn_payables'] },
  { key: 'salaries', label: 'Salaries payable', lines: ['salary_payable'] },
  { key: 'short_loans', label: 'Short-term & current loans', lines: ['short_term_loans', 'current_portion_long_term'] },
  { key: 'tax', label: 'Tax & utilities', lines: ['tax_payable', 'utility_payable'] },
  { key: 'advances', label: 'Customer advances & other', lines: ['customer_advances', 'other_current_liabilities'] },
  { key: 'long_loans', label: 'Long-term loans & finance', lines: ['long_term_bank_loans', 'vehicle_finance', 'machinery_finance'] },
  { key: 'other_long', label: 'Leases & other long-term', lines: ['lease_liabilities', 'director_loans', 'other_long_term'] },
];

export const sliceTotals = (lines: ValuationLine[], slices: typeof ASSET_SLICES) =>
  slices.map((s, i) => ({
    key: s.key,
    label: s.label,
    color: SERIES[i],
    value: lines.filter((l) => s.lines.includes(l.key)).reduce((sum, l) => sum + Number(l.amount || 0), 0),
  }));
