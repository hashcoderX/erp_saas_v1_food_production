'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import http from '@/lib/http';

/** Untyped JSON returned by the Laravel API; each page narrows it to the types below. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type Named = { id: number; name: string };
export type EmployeeLite = { id: number; employee_code?: string; first_name: string; last_name?: string };

export type AssetStatus = 'active' | 'in_maintenance' | 'idle' | 'disposed' | 'sold' | 'lost';
export type AssetCondition = 'new' | 'good' | 'fair' | 'poor' | 'damaged';

export type Asset = {
  id: number;
  asset_code: string;
  name: string;
  category: string;
  company_id: number | null;
  department_id: number | null;
  supplier_id: number | null;
  responsible_employee_id: number | null;
  purchase_date: string;
  purchase_cost: string;
  serial_number: string | null;
  useful_life_years: string;
  depreciation_method: 'straight_line' | 'declining_balance';
  depreciation_rate: string | null;
  residual_value: string;
  current_market_value: string | null;
  book_value: string;
  accumulated_depreciation: string;
  accumulated_impairment?: string;
  depreciated_to: string | null;
  condition: AssetCondition;
  status: AssetStatus;
  last_verified_at: string | null;
  disposed_at: string | null;
  notes: string | null;
  company?: Named | null;
  department?: Named | null;
  supplier?: Named | null;
  responsible_employee?: EmployeeLite | null;
  attachments?: AssetAttachment[];
  attachments_count?: number;
};

export type AssetAttachment = {
  id: number;
  attachment_type: 'invoice' | 'warranty' | 'photo' | 'other';
  original_name: string;
  mime_type: string | null;
  file_size: number | null;
  created_at: string;
};

export type AssetEventType =
  | 'registered'
  | 'updated'
  | 'depreciation'
  | 'revaluation'
  | 'impairment'
  | 'transfer'
  | 'maintenance'
  | 'disposal'
  | 'verification';

export type AssetEventDetails = {
  changed_fields?: string[];
  method?: string;
  months?: number;
  period_from?: string;
  period_to?: string;
  result?: 'surplus' | 'deficit';
  from_employee_id?: number | null;
  to_employee_id?: number | null;
  maintenance_type?: string;
  vendor?: string | null;
  next_due_date?: string | null;
  status_after?: string | null;
  condition_after?: string | null;
  buyer?: string | null;
  gain_loss?: number;
  found?: boolean;
  location_matches?: boolean;
  condition?: string;
};

export type AssetEvent = {
  id: number;
  asset_id: number;
  event_type: AssetEventType;
  event_date: string;
  amount: string | null;
  book_value_before: string | null;
  book_value_after: string | null;
  details: AssetEventDetails | null;
  notes: string | null;
  created_at: string;
  asset?: { id: number; asset_code: string; name: string; category: string } | null;
  from_company?: Named | null;
  to_company?: Named | null;
  from_department?: Named | null;
  to_department?: Named | null;
  creator?: Named | null;
};

// ---------------------------------------------------------------------------
// Labels & formatting
// ---------------------------------------------------------------------------

export const STATUS_LABELS: Record<AssetStatus, string> = {
  active: 'Active',
  in_maintenance: 'In maintenance',
  idle: 'Idle',
  disposed: 'Disposed',
  sold: 'Sold',
  lost: 'Lost',
};

export const STATUS_STYLES: Record<AssetStatus, string> = {
  active: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  in_maintenance: 'bg-amber-50 text-amber-700 ring-amber-200',
  idle: 'bg-stone-100 text-stone-600 ring-stone-200',
  disposed: 'bg-stone-100 text-stone-500 ring-stone-200',
  sold: 'bg-sky-50 text-sky-700 ring-sky-200',
  lost: 'bg-rose-50 text-rose-700 ring-rose-200',
};

export const CONDITION_LABELS: Record<AssetCondition, string> = {
  new: 'New',
  good: 'Good',
  fair: 'Fair',
  poor: 'Poor',
  damaged: 'Damaged',
};

export const EVENT_LABELS: Record<AssetEventType, string> = {
  registered: 'Registered',
  updated: 'Details updated',
  depreciation: 'Depreciation',
  revaluation: 'Revaluation',
  impairment: 'Impairment',
  transfer: 'Transfer',
  maintenance: 'Maintenance',
  disposal: 'Disposal',
  verification: 'Verification',
};

export const MAINTENANCE_TYPES: Record<string, string> = {
  preventive: 'Preventive service',
  repair: 'Repair',
  inspection: 'Inspection',
  calibration: 'Calibration',
  other: 'Other',
};

export const DISPOSAL_METHODS: Record<string, string> = {
  sale: 'Sold',
  scrap: 'Scrapped',
  donation: 'Donated',
  write_off: 'Written off',
  lost: 'Lost / stolen',
};

export const CLOSED_STATUSES: AssetStatus[] = ['disposed', 'sold', 'lost'];
export const isClosed = (asset: Pick<Asset, 'status'>) => CLOSED_STATUSES.includes(asset.status);

export const money = (value: number | string | null | undefined) => {
  const n = Number(value || 0);
  return `Rs. ${n.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

export const formatDate = (value?: string | null) => {
  if (!value) return '—';
  const d = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
};

export const today = () => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export const employeeName = (e?: EmployeeLite | null) =>
  e ? `${e.first_name || ''} ${e.last_name || ''}`.trim() || e.employee_code || `#${e.id}` : '';

export const fileSize = (bytes?: number | null) => {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
};

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

const authHeaders = () => {
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') || '' : '';
  return { Authorization: `Bearer ${token}`, Accept: 'application/json' };
};

export const api = {
  get: <T = Json>(url: string, params?: Record<string, unknown>) =>
    http.get<T>(url, { params, headers: authHeaders() }).then((r) => r.data),
  post: <T = Json>(url: string, data?: unknown) =>
    http.post<T>(url, data, { headers: authHeaders(), timeout: 60000 }).then((r) => r.data),
  put: <T = Json>(url: string, data?: unknown) => http.put<T>(url, data, { headers: authHeaders() }).then((r) => r.data),
  delete: <T = Json>(url: string, options?: { data?: unknown }) =>
    http.delete<T>(url, { headers: authHeaders(), data: options?.data }).then((r) => r.data),
  download: async (url: string, fileName: string) => {
    const res = await http.get(url, { headers: authHeaders(), responseType: 'blob', timeout: 60000 });
    const blobUrl = URL.createObjectURL(res.data as Blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(blobUrl);
  },
};

export const errorMessage = (error: unknown, fallback = 'Something went wrong. Please try again.'): string => {
  const data = (error as { response?: { data?: { message?: string; errors?: Record<string, string[]> } } })?.response?.data;
  if (data?.errors && typeof data.errors === 'object') {
    const first = Object.values(data.errors).flat()[0];
    if (first) return String(first);
  }
  return data?.message || fallback;
};

/** Redirects to the login page when there is no token. Returns true once a token exists. */
const noopSubscribe = () => () => {};

export const useAuthGuard = () => {
  const router = useRouter();
  const hasToken = useSyncExternalStore(
    noopSubscribe,
    () => Boolean(localStorage.getItem('token')),
    () => false
  );
  useEffect(() => {
    if (!localStorage.getItem('token')) router.push('/');
  }, [router]);
  return hasToken;
};

export type Lookups = {
  companies: Named[];
  departments: Named[];
  employees: EmployeeLite[];
  suppliers: Named[];
  categories: string[];
  nextCode: string;
};

const asArray = (payload: Json): Json[] =>
  Array.isArray(payload) ? payload : Array.isArray(payload?.data) ? payload.data : Array.isArray(payload?.data?.data) ? payload.data.data : [];

const fetchLookups = async (): Promise<Lookups> => {
  const [companies, departments, employees, suppliers, meta] = await Promise.allSettled([
    api.get('/api/companies'),
    api.get('/api/hr/departments', { per_page: 1000 }),
    api.get('/api/hr/employees', { per_page: 1000 }),
    api.get('/api/stock/suppliers', { per_page: 1000 }),
    api.get('/api/assets/meta'),
  ]);
  const value = (r: PromiseSettledResult<Json>) => (r.status === 'fulfilled' ? r.value : null);
  return {
    companies: asArray(value(companies)),
    departments: asArray(value(departments)),
    employees: asArray(value(employees)),
    suppliers: asArray(value(suppliers)),
    categories: value(meta)?.data?.categories || [],
    nextCode: value(meta)?.data?.next_code || '',
  };
};

/** Branches, departments, employees, suppliers and categories for dropdowns. */
export const useLookups = (enabled = true) => {
  const [lookups, setLookups] = useState<Lookups>({
    companies: [],
    departments: [],
    employees: [],
    suppliers: [],
    categories: [],
    nextCode: '',
  });

  const reload = async () => setLookups(await fetchLookups());

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    fetchLookups().then((result) => {
      if (active) setLookups(result);
    });
    return () => {
      active = false;
    };
  }, [enabled]);

  return { lookups, reloadLookups: reload };
};

// ---------------------------------------------------------------------------
// Shared class names (stone design system used across the dashboard)
// ---------------------------------------------------------------------------

export const ui = {
  primaryButton:
    'inline-flex items-center justify-center gap-2 rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60',
  secondaryButton:
    'inline-flex items-center justify-center gap-2 rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 transition-colors hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60',
  dangerButton:
    'inline-flex items-center justify-center gap-2 rounded-md bg-rose-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-60',
  input:
    'w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder-stone-400 outline-none transition focus:border-stone-500 focus:ring-2 focus:ring-emerald-600/20 disabled:bg-stone-50 disabled:text-stone-500',
  label: 'mb-1 block text-sm font-medium text-stone-700',
  card: 'rounded-lg border border-stone-200 bg-white',
  th: 'px-4 py-2.5 text-left text-xs font-medium text-stone-500',
  td: 'px-4 py-3 text-sm text-stone-700',
};
