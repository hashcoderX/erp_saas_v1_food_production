'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import axios from '@/lib/http';
import MonthPicker from './_components/MonthPicker';

type AdjustmentItem = { id: number; name: string; amount: number; amount_type: 'fixed' | 'percentage'; raw_amount: number };

type CalculationDetails = {
  pay_type?: 'monthly' | 'daily_wage';
  basis?: string;
  has_working_time?: boolean;
  scheduled_days?: number;
  scheduled_days_in_month?: number;
  days_worked?: number;
  extra_days_worked?: number;
  day_rate?: number;
  sunday_days_paid?: number;
  sunday_payment_amount?: number;
  poya_days_paid?: number;
  poya_payment_amount?: number;
  late_grace_minutes?: number;
};

interface Payroll {
  id: number;
  branch_id?: number;
  employee_id: number;
  month_year: string;
  basic_salary: number;
  earned_basic_salary?: number;
  allowances: number;
  deductions: number;
  commission_amount?: number;
  attendance_deduction_amount?: number;
  late_hours?: number;
  late_deduction_amount?: number;
  epf_employee_amount?: number;
  epf_employer_amount?: number;
  etf_employee_amount?: number;
  etf_employer_amount?: number;
  gross_salary?: number;
  apit_tax_amount?: number;
  net_salary: number;
  working_days: number;
  present_days: number;
  absent_days: number;
  overtime_hours: number;
  overtime_amount: number;
  calculation_details?: CalculationDetails | null;
  salary_breakdown?: {
    custom_allowance_items?: AdjustmentItem[];
    custom_deduction_items?: AdjustmentItem[];
    custom_allowances_total?: number;
    custom_deductions_total?: number;
    calculation_details?: CalculationDetails | null;
    [key: string]: unknown;
  };
  status: 'pending' | 'processed' | 'paid';
  processed_at?: string;
  employee: {
    id: number;
    employee_code: string;
    first_name: string;
    last_name: string;
    email: string;
    employee_type?: string | null;
    work_arrangement?: string | null;
    department?: { id: number; name: string } | null;
    designation?: { id: number; name: string } | null;
  };
}

interface Employee {
  id: number;
  first_name: string;
  last_name: string;
  employee_code: string;
  status?: string;
  branch_id?: number;
  branch?: { id: number } | null;
  work_arrangement?: string | null;
}

interface Branch {
  id: number;
  name: string;
  currency?: string;
}

interface PayrollSettings {
  standardWorkingDays: string;
  prorateByAttendance: boolean;
  lateGraceMinutes: string;
  enableSundayPayment: boolean;
  sundayRate: string;
  enablePoyaPayment: boolean;
  poyaRate: string;
}

const defaultSettings: PayrollSettings = {
  standardWorkingDays: '30',
  prorateByAttendance: true,
  lateGraceMinutes: '0',
  enableSundayPayment: false,
  sundayRate: '',
  enablePoyaPayment: false,
  poyaRate: '',
};

// Shared look (same as the other HRM and production pages).
const panel = 'rounded-lg border border-stone-200 bg-white';
const label = 'mb-1 block text-xs font-medium text-stone-600';
const input =
  'w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder-stone-400 outline-none transition focus:border-stone-500 focus:ring-2 focus:ring-emerald-600/20 disabled:cursor-not-allowed disabled:bg-stone-100';
const primary =
  'inline-flex items-center justify-center rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-stone-700 disabled:cursor-not-allowed disabled:opacity-50';
const secondary =
  'inline-flex items-center justify-center rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 transition-colors hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50';
const small =
  'inline-flex items-center justify-center rounded-md border border-stone-300 bg-white px-2.5 py-1 text-xs font-medium text-stone-700 transition-colors hover:bg-stone-50';
const smallDark = 'inline-flex items-center justify-center rounded-md bg-stone-900 px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-stone-700';
const th = 'px-4 py-2.5 text-left text-xs font-medium text-stone-500';
const thR = 'px-4 py-2.5 text-right text-xs font-medium text-stone-500';
const td = 'px-4 py-3 text-sm text-stone-700';
const tdR = 'px-4 py-3 text-right text-sm tabular-nums text-stone-700';

const statusBadge: Record<Payroll['status'], string> = {
  pending: 'bg-amber-50 text-amber-800',
  processed: 'bg-sky-50 text-sky-800',
  paid: 'bg-emerald-50 text-emerald-700',
};

type PaperSize = 'a4' | 'a5' | 'letter' | 'dotmatrix';
const PAPER_SIZES: { value: PaperSize; label: string }[] = [
  { value: 'a4', label: 'A4' },
  { value: 'a5', label: 'A5 (half sheet)' },
  { value: 'letter', label: 'Letter' },
  { value: 'dotmatrix', label: 'Dot matrix (9.5 × 11 in)' },
];
const PAPER_KEY = 'payslip-paper-size';

const PAGE_SIZE = 15;

const monthLabel = (ym: string) => {
  if (!ym) return '';
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, (m || 1) - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
};
const num = (v: unknown, digits = 2) => Number(v || 0).toLocaleString(undefined, { maximumFractionDigits: digits });

export default function PayrollPage() {
  const router = useRouter();
  const [token, setToken] = useState('');
  const [payrolls, setPayrolls] = useState<Payroll[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(false);

  const [showGenerateModal, setShowGenerateModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [selectedPayroll, setSelectedPayroll] = useState<Payroll | null>(null);

  const [selectedBranch, setSelectedBranch] = useState('');
  const [selectedMonth, setSelectedMonth] = useState('');
  const [generateLoading, setGenerateLoading] = useState(false);
  const [recalculateLoading, setRecalculateLoading] = useState(false);
  const [bulkProcessLoading, setBulkProcessLoading] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [payrollSettings, setPayrollSettings] = useState<PayrollSettings>(defaultSettings);
  const [settingsDraft, setSettingsDraft] = useState<PayrollSettings>(defaultSettings);

  const [filterMonth, setFilterMonth] = useState('');
  const [filterBranch, setFilterBranch] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [checkedIds, setCheckedIds] = useState<number[]>([]);
  const [bulkPrinting, setBulkPrinting] = useState(false);

  const [paperSize, setPaperSize] = useState<PaperSize>(() => {
    try {
      const saved = typeof window !== 'undefined' ? localStorage.getItem(PAPER_KEY) : null;
      return PAPER_SIZES.some((p) => p.value === saved) ? (saved as PaperSize) : 'a4';
    } catch {
      return 'a4';
    }
  });
  const choosePaper = (size: PaperSize) => {
    setPaperSize(size);
    try {
      localStorage.setItem(PAPER_KEY, size);
    } catch {
      // Remembering the printer size is only a convenience.
    }
  };
  const [confirm, setConfirm] = useState<{ title: string; message: string; action: () => Promise<void> | void } | null>(null);
  const [notice, setNotice] = useState<{ title: string; message: string; type: 'success' | 'error' | 'warning' | 'info' } | null>(null);

  const authHeaders = (t: string) => ({ Authorization: `Bearer ${t}` });

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) {
      router.push('/');
      return;
    }
    // Load once on entry; later loads come from the filter and action buttons.
    Promise.resolve().then(() => {
      setToken(storedToken);
      fetchPayrolls(storedToken);
      fetchEmployees(storedToken);
      fetchBranches(storedToken);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  // Settings belong to a branch: follow the branch being looked at.
  const settingsBranch = filterBranch || selectedBranch || (branches.length === 1 ? String(branches[0].id) : '');
  useEffect(() => {
    if (!token) return;
    fetchPayrollSettings(token, settingsBranch || undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, settingsBranch]);

  const fetchPayrolls = async (authToken: string, month = filterMonth, branch = filterBranch) => {
    try {
      setLoading(true);
      const response = await axios.get('/api/hr/payrolls', {
        headers: authHeaders(authToken),
        params: { month_year: month || undefined, branch_id: branch || undefined, per_page: 1000 },
      });
      const rows = response.data?.data || response.data;
      setPayrolls(Array.isArray(rows) ? rows : []);
    } catch (error) {
      console.error('Error fetching payrolls:', error);
      setPayrolls([]);
    } finally {
      setLoading(false);
    }
  };

  const fetchEmployees = async (authToken: string) => {
    try {
      const response = await axios.get('/api/hr/employees', { headers: authHeaders(authToken), params: { per_page: 1000 } });
      const rows = response.data?.data || response.data;
      setEmployees(Array.isArray(rows) ? rows : []);
    } catch {
      setEmployees([]);
    }
  };

  const fetchBranches = async (authToken: string) => {
    try {
      const response = await axios.get('/api/companies', { headers: authHeaders(authToken), params: { per_page: 1000 } });
      const rows = response.data?.data || response.data;
      setBranches(Array.isArray(rows) ? rows : []);
    } catch {
      setBranches([]);
    }
  };

  const fetchPayrollSettings = async (authToken: string, branchId?: string) => {
    try {
      const response = await axios.get('/api/hr/payroll-settings', {
        headers: authHeaders(authToken),
        params: branchId ? { branch_id: Number(branchId) } : undefined,
      });
      const s = response.data?.settings || {};
      setPayrollSettings({
        standardWorkingDays: String(s.standard_working_days ?? 30),
        prorateByAttendance: s.prorate_by_attendance !== false,
        lateGraceMinutes: String(s.late_grace_minutes ?? 0),
        enableSundayPayment: Boolean(s.sunday_payment_enabled),
        sundayRate: s.sunday_payment_rate != null ? String(s.sunday_payment_rate) : '',
        enablePoyaPayment: Boolean(s.poya_payment_enabled),
        poyaRate: s.poya_payment_rate != null ? String(s.poya_payment_rate) : '',
      });
    } catch (error) {
      console.error('Error fetching payroll settings:', error);
    }
  };

  const showNotice = (title: string, message: string, type: 'success' | 'error' | 'warning' | 'info') => setNotice({ title, message, type });
  const openConfirm = (title: string, message: string, action: () => Promise<void> | void) => setConfirm({ title, message, action });

  const apiError = (error: unknown, fallback: string) => {
    const data = (error as { response?: { data?: { message?: string; errors?: Record<string, string[]> } } })?.response?.data;
    return (data?.errors && Object.values(data.errors).flat()[0]) || data?.message || fallback;
  };

  // ---------------- Settings ----------------
  const openSettings = () => {
    setSettingsDraft(payrollSettings);
    setShowSettingsModal(true);
  };

  const settingsProblem = (s: PayrollSettings) => {
    const days = Number(s.standardWorkingDays || 0);
    if (!Number.isFinite(days) || days < 1 || days > 31) return 'Working days a month must be between 1 and 31.';
    const grace = Number(s.lateGraceMinutes || 0);
    if (!Number.isFinite(grace) || grace < 0 || grace > 120) return 'Grace period must be between 0 and 120 minutes.';
    if (s.enableSundayPayment && !(Number(s.sundayRate) > 0)) return 'Enter the amount paid for a Sunday worked.';
    if (s.enablePoyaPayment && !(Number(s.poyaRate) > 0)) return 'Enter the amount paid for a Poya day worked.';
    return '';
  };

  const saveSettings = async () => {
    const problem = settingsProblem(settingsDraft);
    if (problem || !token) return;
    try {
      setSettingsSaving(true);
      await axios.put(
        '/api/hr/payroll-settings',
        {
          branch_id: settingsBranch ? Number(settingsBranch) : null,
          standard_working_days: Number(settingsDraft.standardWorkingDays),
          prorate_by_attendance: settingsDraft.prorateByAttendance,
          late_grace_minutes: Number(settingsDraft.lateGraceMinutes || 0),
          sunday_payment_enabled: settingsDraft.enableSundayPayment,
          sunday_payment_rate: settingsDraft.enableSundayPayment ? Number(settingsDraft.sundayRate) : null,
          poya_payment_enabled: settingsDraft.enablePoyaPayment,
          poya_payment_rate: settingsDraft.enablePoyaPayment ? Number(settingsDraft.poyaRate) : null,
        },
        { headers: authHeaders(token) }
      );
      setPayrollSettings(settingsDraft);
      setShowSettingsModal(false);
      showNotice('Settings saved', 'New payrolls will use these rules. Recalculate a month to apply them to payrolls already made.', 'success');
    } catch (error) {
      showNotice('Could not save settings', apiError(error, 'Failed to save payroll settings.'), 'error');
    } finally {
      setSettingsSaving(false);
    }
  };

  // ---------------- Generate / recalculate ----------------
  const employeesInBranch = (branchId: string) =>
    employees.filter(
      (e) => (e.status || 'active') === 'active' && (!branchId || String(e.branch_id ?? e.branch?.id ?? '') === String(branchId))
    );
  const missingWorkingTime = (branchId: string) => employeesInBranch(branchId).filter((e) => !e.work_arrangement);

  const executeGeneratePayroll = async () => {
    if (!token || !selectedBranch || !selectedMonth) return;
    try {
      setGenerateLoading(true);
      // Uses the saved payroll settings for the branch and each employee's working time.
      const response = await axios.post(
        '/api/hr/payrolls/generate',
        { branch_id: Number(selectedBranch), month_year: selectedMonth },
        { headers: authHeaders(token) }
      );
      const made = response.data?.payrolls?.length ?? 0;
      setShowGenerateModal(false);
      setFilterMonth(selectedMonth);
      setFilterBranch(selectedBranch);
      setPage(1);
      await fetchPayrolls(token, selectedMonth, selectedBranch);
      showNotice(
        made > 0 ? 'Payroll made' : 'Nothing new to make',
        made > 0
          ? `Made payroll for ${made} employee${made === 1 ? '' : 's'} for ${monthLabel(selectedMonth)}.`
          : `Every active employee already has a payroll for ${monthLabel(selectedMonth)}. Use Recalculate to update them.`,
        made > 0 ? 'success' : 'info'
      );
    } catch (error) {
      showNotice('Could not make payroll', apiError(error, 'Failed to generate payroll.'), 'error');
    } finally {
      setGenerateLoading(false);
    }
  };

  const executeRecalculatePayroll = async () => {
    if (!token || !filterMonth) return;
    try {
      setRecalculateLoading(true);
      const response = await axios.post(
        '/api/hr/payrolls/recalculate',
        { month_year: filterMonth, branch_id: filterBranch ? Number(filterBranch) : undefined },
        { headers: authHeaders(token) }
      );
      const s = response.data?.summary || {};
      await fetchPayrolls(token);
      showNotice(
        'Recalculated',
        `${monthLabel(filterMonth)}: ${s.updated ?? 0} updated, ${s.created ?? 0} added${s.skipped_paid ? `, ${s.skipped_paid} already paid and left unchanged` : ''}.`,
        'success'
      );
    } catch (error) {
      showNotice('Could not recalculate', apiError(error, 'Failed to recalculate payroll.'), 'error');
    } finally {
      setRecalculateLoading(false);
    }
  };

  const handleRecalculate = () => {
    if (!filterMonth) {
      showNotice('Choose a month', 'Pick the month to recalculate in the filter first.', 'warning');
      return;
    }
    openConfirm(
      `Recalculate ${monthLabel(filterMonth)}?`,
      'Pay is worked out again from the latest attendance, working times and settings. Paid payslips are left unchanged.',
      executeRecalculatePayroll
    );
  };

  // ---------------- Status ----------------
  const executeStatusUpdate = async (payrollId: number, newStatus: Payroll['status']) => {
    if (!token) return;
    try {
      await axios.put(
        `/api/hr/payrolls/${payrollId}`,
        { status: newStatus, processed_at: newStatus === 'processed' ? new Date().toISOString().split('T')[0] : null },
        { headers: authHeaders(token) }
      );
      await fetchPayrolls(token);
    } catch (error) {
      showNotice('Could not update', apiError(error, 'Failed to update payroll status.'), 'error');
    }
  };

  const filteredPayrolls = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payrolls.filter((p) => {
      if (filterStatus && p.status !== filterStatus) return false;
      if (!q) return true;
      return `${p.employee.first_name} ${p.employee.last_name} ${p.employee.employee_code}`.toLowerCase().includes(q);
    });
  }, [payrolls, filterStatus, search]);

  const pendingRows = filteredPayrolls.filter((p) => p.status === 'pending');
  const totalPages = Math.max(1, Math.ceil(filteredPayrolls.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageStart = (currentPage - 1) * PAGE_SIZE;
  const pagedPayrolls = filteredPayrolls.slice(pageStart, pageStart + PAGE_SIZE);
  // Only rows still in the list count as selected (filters may have hidden some).
  const visibleIds = filteredPayrolls.map((p) => p.id);
  const selectedIds = checkedIds.filter((id) => visibleIds.includes(id));
  const allSelected = visibleIds.length > 0 && selectedIds.length === visibleIds.length;
  const toggleOne = (id: number) => setCheckedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  const toggleAll = () => setCheckedIds(allSelected ? [] : visibleIds);
  const printIds = selectedIds.length > 0 ? selectedIds : visibleIds;

  const executeProcessAll = async () => {
    if (!token || pendingRows.length === 0) return;
    try {
      setBulkProcessLoading(true);
      const today = new Date().toISOString().split('T')[0];
      let ok = 0;
      let failed = 0;
      for (let i = 0; i < pendingRows.length; i += 25) {
        const results = await Promise.allSettled(
          pendingRows
            .slice(i, i + 25)
            .map((p) => axios.put(`/api/hr/payrolls/${p.id}`, { status: 'processed', processed_at: today }, { headers: authHeaders(token) }))
        );
        results.forEach((r) => (r.status === 'fulfilled' ? ok++ : failed++));
      }
      await fetchPayrolls(token);
      showNotice(failed ? 'Partly done' : 'Approved', failed ? `Approved ${ok}. ${failed} failed.` : `Approved ${ok} payslip${ok === 1 ? '' : 's'}.`, failed ? 'warning' : 'success');
    } finally {
      setBulkProcessLoading(false);
    }
  };

  /** One PDF with a payslip per page, opened for printing (downloaded if pop-ups are blocked). */
  const printPayslips = async (ids: number[]) => {
    if (!token || ids.length === 0) return;
    // Open the tab now, while the click still counts as the user's action, so pop-up blockers allow it.
    const tab = window.open('', '_blank');
    try {
      setBulkPrinting(true);
      const response = await axios.post(
        '/api/hr/payrolls/payslips/print',
        { ids, size: paperSize },
        { headers: authHeaders(token), responseType: 'blob', timeout: 120000 }
      );
      const url = window.URL.createObjectURL(new Blob([response.data], { type: 'application/pdf' }));
      if (tab) {
        tab.location.href = url;
      } else {
        const link = document.createElement('a');
        link.href = url;
        link.download = `payslips_${filterMonth || 'selected'}_${ids.length}_${paperSize}.pdf`;
        document.body.appendChild(link);
        link.click();
        link.remove();
      }
      setTimeout(() => window.URL.revokeObjectURL(url), 60000);
    } catch (error) {
      tab?.close();
      let message = 'Failed to prepare the payslips.';
      const data = (error as { response?: { data?: Blob } })?.response?.data;
      if (data instanceof Blob) {
        try {
          const parsed = JSON.parse(await data.text());
          message = (parsed.errors && Object.values(parsed.errors as Record<string, string[]>).flat()[0]) || parsed.message || message;
        } catch {
          // Not JSON: keep the general message.
        }
      }
      showNotice('Could not print', message, 'error');
    } finally {
      setBulkPrinting(false);
    }
  };

  const handleDownloadPayslip = async (payroll: Payroll) => {
    if (!token) return;
    try {
      const response = await axios.get(`/api/hr/payrolls/${payroll.id}/payslip`, {
        headers: authHeaders(token),
        params: { size: paperSize },
        responseType: 'blob',
      });
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `payslip_${payroll.employee.employee_code}_${payroll.month_year}_${paperSize}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch {
      showNotice('Could not download', 'Failed to download the payslip.', 'error');
    }
  };

  // ---------------- Money ----------------
  const currencyFor = (branchId?: string | number) => {
    const b = branches.find((row) => String(row.id) === String(branchId ?? ''));
    const code = String(b?.currency || branches[0]?.currency || 'LKR').trim().toUpperCase();
    return /^[A-Z]{3}$/.test(code) ? code : 'LKR';
  };
  const money = (amount: unknown, branchId?: string | number) =>
    `${currencyFor(branchId)} ${Number(amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const totals = useMemo(
    () => ({
      net: filteredPayrolls.reduce((s, p) => s + Number(p.net_salary || 0), 0),
      gross: filteredPayrolls.reduce((s, p) => s + Number(p.gross_salary ?? Number(p.earned_basic_salary ?? p.basic_salary) + Number(p.allowances || 0)), 0),
      pending: filteredPayrolls.filter((p) => p.status === 'pending').length,
      processed: filteredPayrolls.filter((p) => p.status === 'processed').length,
      paid: filteredPayrolls.filter((p) => p.status === 'paid').length,
    }),
    [filteredPayrolls]
  );

  if (!token) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <PageSkeleton />
      </div>
    );
  }

  const missingForFilter = missingWorkingTime(filterBranch);
  const genMissing = missingWorkingTime(selectedBranch);
  const genEmployees = employeesInBranch(selectedBranch);
  const sp = selectedPayroll;
  const spDetails = sp ? sp.calculation_details || sp.salary_breakdown?.calculation_details || null : null;

  return (
    <div className="space-y-6 text-stone-900">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-stone-200 pb-5">
        <div>
          <h2 className="text-lg font-semibold">Payroll</h2>
          <p className="mt-1 max-w-2xl text-sm text-stone-500">
            Monthly pay worked out from each employee&apos;s salary, working time and attendance, with EPF, ETF and PAYE.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={openSettings} className={secondary}>
            Pay rules
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedBranch(filterBranch || (branches.length === 1 ? String(branches[0].id) : ''));
              setSelectedMonth(filterMonth || new Date().toISOString().slice(0, 7));
              setShowGenerateModal(true);
            }}
            className={primary}
          >
            Make payroll
          </button>
        </div>
      </div>

      {/* How pay is worked out */}
      <section className={`${panel} grid gap-px overflow-hidden bg-stone-200 md:grid-cols-3`}>
        <div className="bg-white px-5 py-4">
          <p className="text-xs font-medium text-stone-500">Days</p>
          <p className="mt-1 text-sm text-stone-700">
            Each employee is paid against their own <span className="font-medium text-stone-900">working days</span> from Employees › Working time.
            Without one, {payrollSettings.standardWorkingDays} days a month is used.
          </p>
        </div>
        <div className="bg-white px-5 py-4">
          <p className="text-xs font-medium text-stone-500">Hours</p>
          <p className="mt-1 text-sm text-stone-700">
            Overtime is time beyond the planned shift or hours. Late time counts from the planned start
            {Number(payrollSettings.lateGraceMinutes) > 0 ? `, after ${payrollSettings.lateGraceMinutes} minutes' grace` : ''}.
          </p>
        </div>
        <div className="bg-white px-5 py-4">
          <p className="text-xs font-medium text-stone-500">Extra days</p>
          <p className="mt-1 text-sm text-stone-700">
            Sunday pay {payrollSettings.enableSundayPayment ? `${money(payrollSettings.sundayRate, settingsBranch)} a day` : 'off'} · Poya pay{' '}
            {payrollSettings.enablePoyaPayment ? `${money(payrollSettings.poyaRate, settingsBranch)} a day` : 'off'}. Other days worked outside the schedule count as overtime.
          </p>
        </div>
      </section>

      {missingForFilter.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p>
            {missingForFilter.length} active employee{missingForFilter.length === 1 ? ' has' : 's have'} no working time set, so{' '}
            {missingForFilter.length === 1 ? 'they are' : 'they are'} paid on {payrollSettings.standardWorkingDays} days a month and an 8-hour day:{' '}
            <span className="font-medium">
              {missingForFilter
                .slice(0, 4)
                .map((e) => `${e.first_name} ${e.last_name}`.trim())
                .join(', ')}
              {missingForFilter.length > 4 ? ` and ${missingForFilter.length - 4} more` : ''}
            </span>
            .
          </p>
          <Link href="/dashboard/hrm/employees" className={small}>
            Set working times
          </Link>
        </div>
      )}

      {/* Figures */}
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-stone-200 bg-stone-200 lg:grid-cols-4">
        <div className="bg-white px-4 py-3">
          <dt className="text-xs text-stone-500">Payslips</dt>
          <dd className="mt-1 text-xl font-semibold tabular-nums">{filteredPayrolls.length}</dd>
        </div>
        <div className="bg-white px-4 py-3">
          <dt className="text-xs text-stone-500">Gross pay</dt>
          <dd className="mt-1 text-xl font-semibold tabular-nums">{money(totals.gross, filterBranch)}</dd>
        </div>
        <div className="bg-white px-4 py-3">
          <dt className="text-xs text-stone-500">Net pay</dt>
          <dd className="mt-1 text-xl font-semibold tabular-nums">{money(totals.net, filterBranch)}</dd>
        </div>
        <div className="bg-white px-4 py-3">
          <dt className="text-xs text-stone-500">Waiting · approved · paid</dt>
          <dd className="mt-1 text-xl font-semibold tabular-nums">
            {totals.pending} · {totals.processed} · {totals.paid}
          </dd>
        </div>
      </dl>

      {/* Ledger */}
      <section className={panel}>
        <div className="grid gap-3 border-b border-stone-200 bg-stone-50 px-5 py-3 sm:grid-cols-[repeat(4,minmax(0,1fr))_auto] sm:items-end">
          <div>
            <label htmlFor="pr-month" className={label}>
              Month
            </label>
            <MonthPicker
              id="pr-month"
              value={filterMonth}
              allowEmpty
              onChange={(v) => {
                setFilterMonth(v);
                setPage(1);
                fetchPayrolls(token, v, filterBranch);
              }}
            />
          </div>
          <div>
            <label htmlFor="pr-branch" className={label}>
              Branch
            </label>
            <select
              id="pr-branch"
              value={filterBranch}
              onChange={(e) => {
                setFilterBranch(e.target.value);
                setPage(1);
                fetchPayrolls(token, filterMonth, e.target.value);
              }}
              className={input}
            >
              <option value="">All branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="pr-status" className={label}>
              Status
            </label>
            <select id="pr-status" value={filterStatus} onChange={(e) => {
                setFilterStatus(e.target.value);
                setPage(1);
              }}
              className={input}
            >
              <option value="">Any status</option>
              <option value="pending">Waiting for approval</option>
              <option value="processed">Approved</option>
              <option value="paid">Paid</option>
            </select>
          </div>
          <div>
            <label htmlFor="pr-search" className={label}>
              Employee
            </label>
            <input id="pr-search" value={search} onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className={input}
              placeholder="Name or code"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              setFilterMonth('');
              setFilterBranch('');
              setFilterStatus('');
              setSearch('');
              setPage(1);
              fetchPayrolls(token, '', '');
            }}
            className={secondary}
          >
            Clear
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 px-5 py-3">
          <p className="text-sm text-stone-600">
            {filterMonth ? monthLabel(filterMonth) : 'All months'}
            {filterBranch ? ` · ${branches.find((b) => String(b.id) === filterBranch)?.name || ''}` : ''}
            {selectedIds.length > 0 && (
              <>
                {' · '}
                <span className="font-medium text-stone-900">{selectedIds.length} selected</span>{' '}
                <button type="button" onClick={() => setCheckedIds([])} className="text-xs text-stone-500 underline-offset-2 hover:text-stone-800 hover:underline">
                  clear
                </button>
              </>
            )}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center overflow-hidden rounded-md border border-stone-300 bg-white">
              <select
                aria-label="Paper size"
                value={paperSize}
                onChange={(e) => choosePaper(e.target.value as PaperSize)}
                className="border-r border-stone-200 bg-white px-2 py-2 text-sm text-stone-700 outline-none"
              >
                {PAPER_SIZES.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={bulkPrinting || printIds.length === 0}
                onClick={() => {
                  if (printIds.length > 500) {
                    showNotice('Too many payslips', 'Print up to 500 payslips at a time. Narrow the list or select fewer.', 'warning');
                    return;
                  }
                  if (selectedIds.length === 0 && printIds.length > 1) {
                    openConfirm(
                      `Print all ${printIds.length} payslips?`,
                      `Every payslip in this list, one per page, on ${PAPER_SIZES.find((p) => p.value === paperSize)?.label} paper. Tick rows first to print only some.`,
                      () => printPayslips(printIds)
                    );
                    return;
                  }
                  printPayslips(printIds);
                }}
                className="px-3 py-2 text-sm font-medium text-stone-700 transition-colors hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {bulkPrinting
                  ? 'Preparing…'
                  : selectedIds.length > 0
                    ? `Print ${selectedIds.length} selected`
                    : `Print all${visibleIds.length ? ` (${visibleIds.length})` : ''}`}
              </button>
            </div>
            <button type="button" onClick={handleRecalculate} disabled={recalculateLoading} className={secondary}>
              {recalculateLoading ? 'Recalculating…' : 'Recalculate month'}
            </button>
            <button
              type="button"
              onClick={() =>
                pendingRows.length === 0
                  ? showNotice('Nothing waiting', 'No payslips are waiting for approval in this list.', 'info')
                  : openConfirm(
                      `Approve ${pendingRows.length} payslip${pendingRows.length === 1 ? '' : 's'}?`,
                      'They move from "waiting" to "approved". Mark them paid once the money has been sent.',
                      executeProcessAll
                    )
              }
              disabled={bulkProcessLoading}
              className={primary}
            >
              {bulkProcessLoading ? 'Approving…' : `Approve all waiting${pendingRows.length ? ` (${pendingRows.length})` : ''}`}
            </button>
          </div>
        </div>

        {loading ? (
          <div className="flex justify-center py-12">
            <PageSkeleton compact />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full">
              <thead className="border-b border-stone-200 bg-stone-50">
                <tr>
                  <th className={`${th} w-10`}>
                    <input
                      type="checkbox"
                      aria-label="Select all payslips in this list"
                      checked={allSelected}
                      ref={(el) => {
                        if (el) el.indeterminate = selectedIds.length > 0 && !allSelected;
                      }}
                      onChange={toggleAll}
                      disabled={visibleIds.length === 0}
                      className="h-4 w-4 accent-stone-900"
                    />
                  </th>
                  <th className={th}>Employee</th>
                  <th className={th}>Month</th>
                  <th className={thR}>Days worked</th>
                  <th className={thR}>Overtime</th>
                  <th className={thR}>Gross</th>
                  <th className={thR}>Deductions</th>
                  <th className={thR}>Net pay</th>
                  <th className={th}>Status</th>
                  <th className={thR}>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {filteredPayrolls.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="px-5 py-10 text-center text-sm text-stone-500">
                      No payslips for this filter. Use <span className="font-medium text-stone-700">Make payroll</span> to create a month.
                    </td>
                  </tr>
                ) : (
                  pagedPayrolls.map((p) => {
                    const d = p.calculation_details || p.salary_breakdown?.calculation_details || null;
                    const worked = d?.days_worked ?? p.present_days;
                    const scheduled = d?.scheduled_days ?? p.working_days;
                    const gross = Number(p.gross_salary ?? Number(p.earned_basic_salary ?? p.basic_salary) + Number(p.allowances || 0));
                    return (
                      <tr key={p.id} className={`hover:bg-stone-50 ${selectedIds.includes(p.id) ? 'bg-stone-50' : ''}`}>
                        <td className={td}>
                          <input
                            type="checkbox"
                            aria-label={`Select ${p.employee.first_name} ${p.employee.last_name}`}
                            checked={selectedIds.includes(p.id)}
                            onChange={() => toggleOne(p.id)}
                            className="h-4 w-4 accent-stone-900"
                          />
                        </td>
                        <td className={td}>
                          <button type="button" onClick={() => setSelectedPayroll(p)} className="text-left">
                            <span className="block font-medium text-stone-900 hover:underline">
                              {p.employee.first_name} {p.employee.last_name}
                            </span>
                            <span className="block text-xs text-stone-500">
                              {p.employee.employee_code}
                              {d?.pay_type === 'daily_wage' ? ' · daily wage' : ''}
                              {d && d.has_working_time === false ? ' · no working time set' : ''}
                            </span>
                          </button>
                        </td>
                        <td className={`${td} whitespace-nowrap`}>{monthLabel(p.month_year)}</td>
                        <td className={tdR}>
                          {num(worked, 1)} / {scheduled}
                          {Number(d?.extra_days_worked || 0) > 0 && <span className="block text-xs text-stone-500">+{num(d?.extra_days_worked, 1)} extra</span>}
                        </td>
                        <td className={tdR}>{Number(p.overtime_hours || 0) > 0 ? `${num(p.overtime_hours)} h` : <span className="text-stone-400">—</span>}</td>
                        <td className={tdR}>{money(gross, p.branch_id)}</td>
                        <td className={tdR}>{money(p.deductions, p.branch_id)}</td>
                        <td className={`${tdR} font-medium text-stone-900`}>{money(p.net_salary, p.branch_id)}</td>
                        <td className={td}>
                          <span className={`inline-flex rounded px-1.5 py-0.5 text-xs font-medium ${statusBadge[p.status]}`}>
                            {p.status === 'pending' ? 'Waiting' : p.status === 'processed' ? 'Approved' : 'Paid'}
                          </span>
                        </td>
                        <td className={`${td} whitespace-nowrap text-right`}>
                          <div className="inline-flex gap-1.5">
                            <button type="button" onClick={() => setSelectedPayroll(p)} className={small}>
                              Payslip
                            </button>
                            {p.status === 'pending' && (
                              <button type="button" onClick={() => executeStatusUpdate(p.id, 'processed')} className={smallDark}>
                                Approve
                              </button>
                            )}
                            {p.status === 'processed' && (
                              <button
                                type="button"
                                onClick={() =>
                                  openConfirm(
                                    'Mark as paid?',
                                    `${p.employee.first_name} ${p.employee.last_name}, ${monthLabel(p.month_year)}: ${money(p.net_salary, p.branch_id)}. Paid payslips are not changed by recalculation.`,
                                    () => executeStatusUpdate(p.id, 'paid')
                                  )
                                }
                                className={smallDark}
                              >
                                Mark paid
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
        {filteredPayrolls.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 px-5 py-3 text-xs text-stone-500">
            <p>
              Showing {pageStart + 1}–{Math.min(pageStart + PAGE_SIZE, filteredPayrolls.length)} of {filteredPayrolls.length} payslips
            </p>
            {totalPages > 1 && (
              <nav className="flex items-center gap-1" aria-label="Pages">
                <button type="button" onClick={() => setPage(Math.max(1, currentPage - 1))} disabled={currentPage <= 1} className={`${small} disabled:opacity-40`}>
                  Previous
                </button>
                {Array.from({ length: totalPages }, (_, i) => i + 1)
                  .filter((n) => n === 1 || n === totalPages || Math.abs(n - currentPage) <= 1)
                  .map((n, i, arr) => (
                    <span key={n} className="flex items-center gap-1">
                      {i > 0 && n - arr[i - 1] > 1 && <span className="px-1">…</span>}
                      <button
                        type="button"
                        onClick={() => setPage(n)}
                        aria-current={n === currentPage ? 'page' : undefined}
                        className={`min-w-[2rem] rounded-md px-2 py-1 text-xs font-medium ${
                          n === currentPage ? 'bg-stone-900 text-white' : 'border border-stone-300 bg-white text-stone-700 hover:bg-stone-50'
                        }`}
                      >
                        {n}
                      </button>
                    </span>
                  ))}
                <button
                  type="button"
                  onClick={() => setPage(Math.min(totalPages, currentPage + 1))}
                  disabled={currentPage >= totalPages}
                  className={`${small} disabled:opacity-40`}
                >
                  Next
                </button>
              </nav>
            )}
          </div>
        )}
      </section>

      {/* Pay rules */}
      {showSettingsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/50 p-4" role="dialog" aria-modal="true" aria-labelledby="pr-settings-title">
          <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-stone-200 bg-white shadow-xl">
            <div className="border-b border-stone-200 px-6 py-4">
              <h3 id="pr-settings-title" className="text-base font-semibold">
                Pay rules
              </h3>
              <p className="text-xs text-stone-500">
                For {branches.find((b) => String(b.id) === settingsBranch)?.name || 'the default branch'}. Salaries, day rates, overtime rates and working times are set on each employee.
              </p>
            </div>
            <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="ps-days" className={label}>
                    Working days a month, for employees with no working time set
                  </label>
                  <input
                    id="ps-days"
                    type="number"
                    min="1"
                    max="31"
                    value={settingsDraft.standardWorkingDays}
                    onChange={(e) => setSettingsDraft((s) => ({ ...s, standardWorkingDays: e.target.value }))}
                    className={input}
                  />
                  <p className="mt-1 text-xs text-stone-500">Employees with a working time use their own days instead.</p>
                </div>
                <div>
                  <label htmlFor="ps-grace" className={label}>
                    Grace period before late (minutes)
                  </label>
                  <input
                    id="ps-grace"
                    type="number"
                    min="0"
                    max="120"
                    value={settingsDraft.lateGraceMinutes}
                    onChange={(e) => setSettingsDraft((s) => ({ ...s, lateGraceMinutes: e.target.value }))}
                    className={input}
                  />
                  <p className="mt-1 text-xs text-stone-500">Arriving within this time after the start is not counted as late. Often 5 to 15.</p>
                </div>
              </div>

              <label className="flex cursor-pointer items-start gap-3 rounded-md border border-stone-200 px-3 py-3">
                <input
                  type="checkbox"
                  checked={settingsDraft.prorateByAttendance}
                  onChange={(e) => setSettingsDraft((s) => ({ ...s, prorateByAttendance: e.target.checked }))}
                  className="mt-0.5 h-4 w-4 accent-stone-900"
                />
                <span>
                  <span className="block text-sm font-medium text-stone-900">Reduce monthly salary for days not worked</span>
                  <span className="block text-xs text-stone-500">
                    Salary ÷ scheduled days × days worked. Turn off to pay the full monthly salary regardless of attendance. Daily wage staff are always paid per day worked.
                  </span>
                </span>
              </label>

              <div className="grid gap-4 sm:grid-cols-2">
                {(
                  [
                    { key: 'Sunday', enabled: 'enableSundayPayment', rate: 'sundayRate' },
                    { key: 'Poya', enabled: 'enablePoyaPayment', rate: 'poyaRate' },
                  ] as const
                ).map((x) => (
                  <div key={x.key} className="rounded-md border border-stone-200 px-3 py-3">
                    <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-stone-900">
                      <input
                        type="checkbox"
                        checked={settingsDraft[x.enabled]}
                        onChange={(e) => setSettingsDraft((s) => ({ ...s, [x.enabled]: e.target.checked }))}
                        className="h-4 w-4 accent-stone-900"
                      />
                      Extra pay for working on a {x.key} day
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      aria-label={`${x.key} day payment`}
                      value={settingsDraft[x.rate]}
                      onChange={(e) => setSettingsDraft((s) => ({ ...s, [x.rate]: e.target.value }))}
                      disabled={!settingsDraft[x.enabled]}
                      placeholder={`Amount per ${x.key} day`}
                      className={`${input} mt-2`}
                    />
                    <p className="mt-1 text-xs text-stone-500">
                      {x.key === 'Sunday'
                        ? 'Only when Sunday is not one of the employee’s working days.'
                        : 'For attendance with "Poya" in the notes.'}{' '}
                      Paid instead of overtime for that day.
                    </p>
                  </div>
                ))}
              </div>

              {settingsProblem(settingsDraft) && <p className="text-sm text-rose-700">{settingsProblem(settingsDraft)}</p>}
            </div>
            <div className="flex justify-end gap-2 border-t border-stone-200 bg-stone-50 px-6 py-3">
              <button type="button" onClick={() => setShowSettingsModal(false)} className={secondary}>
                Cancel
              </button>
              <button type="button" onClick={saveSettings} disabled={settingsSaving || !!settingsProblem(settingsDraft)} className={primary}>
                {settingsSaving ? 'Saving…' : 'Save rules'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Make payroll */}
      {showGenerateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/50 p-4" role="dialog" aria-modal="true" aria-labelledby="pr-gen-title">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              executeGeneratePayroll();
            }}
            className="w-full max-w-md overflow-hidden rounded-lg border border-stone-200 bg-white shadow-xl"
          >
            <div className="border-b border-stone-200 px-6 py-4">
              <h3 id="pr-gen-title" className="text-base font-semibold">
                Make payroll
              </h3>
              <p className="text-xs text-stone-500">Creates a payslip for each active employee who doesn&apos;t have one for the month yet.</p>
            </div>
            <div className="space-y-4 px-6 py-5">
              <div>
                <label htmlFor="pg-branch" className={label}>
                  Branch
                </label>
                <select id="pg-branch" value={selectedBranch} onChange={(e) => setSelectedBranch(e.target.value)} className={input} required>
                  <option value="">Select branch</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="pg-month" className={label}>
                  Month
                </label>
                <MonthPicker id="pg-month" value={selectedMonth} onChange={setSelectedMonth} required />
              </div>

              {selectedBranch && (
                <div className="space-y-2 rounded-md border border-stone-200 bg-stone-50 px-3 py-3 text-xs text-stone-600">
                  <p>
                    <span className="font-medium text-stone-900">{genEmployees.length}</span> active employee{genEmployees.length === 1 ? '' : 's'} in this branch.
                  </p>
                  <p>
                    Uses the saved pay rules: {payrollSettings.prorateByAttendance ? 'salary reduced for days not worked' : 'full salary'}, grace{' '}
                    {payrollSettings.lateGraceMinutes || 0} min, Sunday pay {payrollSettings.enableSundayPayment ? 'on' : 'off'}, Poya pay{' '}
                    {payrollSettings.enablePoyaPayment ? 'on' : 'off'}.
                  </p>
                  {genMissing.length > 0 && (
                    <p className="text-amber-800">
                      {genMissing.length} without a working time will be paid on {payrollSettings.standardWorkingDays} days a month and an 8-hour day.
                    </p>
                  )}
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 border-t border-stone-200 bg-stone-50 px-6 py-3">
              <button type="button" onClick={() => setShowGenerateModal(false)} className={secondary}>
                Cancel
              </button>
              <button type="submit" disabled={generateLoading || !selectedBranch || !selectedMonth} className={primary}>
                {generateLoading ? 'Making…' : 'Make payroll'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Payslip */}
      {sp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/50 p-4" role="dialog" aria-modal="true" aria-labelledby="pr-slip-title">
          <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-stone-200 bg-white shadow-xl">
            <div className="flex items-start justify-between gap-4 border-b border-stone-200 px-6 py-4">
              <div>
                <h3 id="pr-slip-title" className="text-base font-semibold">
                  {sp.employee.first_name} {sp.employee.last_name}
                </h3>
                <p className="text-xs text-stone-500">
                  {sp.employee.employee_code} · {sp.employee.designation?.name || 'No designation'} · {sp.employee.department?.name || 'No department'} ·{' '}
                  {monthLabel(sp.month_year)}
                </p>
              </div>
              <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${statusBadge[sp.status]}`}>
                {sp.status === 'pending' ? 'Waiting' : sp.status === 'processed' ? 'Approved' : 'Paid'}
              </span>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5 text-sm">
              <div className="rounded-md border border-stone-200 bg-stone-50 px-4 py-3">
                <p className="text-xs text-stone-500">Worked against</p>
                <p className="mt-0.5 text-stone-900">{spDetails?.basis || 'Not recorded. Recalculate the month to add it.'}</p>
                <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div>
                    <dt className="text-xs text-stone-500">Days worked</dt>
                    <dd className="font-medium tabular-nums">
                      {num(spDetails?.days_worked ?? sp.present_days, 1)} of {spDetails?.scheduled_days ?? sp.working_days}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-stone-500">Extra days</dt>
                    <dd className="font-medium tabular-nums">{num(spDetails?.extra_days_worked, 1)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-stone-500">Overtime</dt>
                    <dd className="font-medium tabular-nums">{num(sp.overtime_hours)} h</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-stone-500">Late</dt>
                    <dd className="font-medium tabular-nums">{num(sp.late_hours)} h</dd>
                  </div>
                </dl>
                {spDetails?.day_rate != null && (
                  <p className="mt-2 text-xs text-stone-500">
                    {spDetails.pay_type === 'daily_wage' ? 'Daily wage' : 'Monthly salary'}: one day = {money(spDetails.day_rate, sp.branch_id)}.
                  </p>
                )}
              </div>

              {(() => {
                const b = sp.salary_breakdown || {};
                const row = (name: string, value: unknown, sign: '' | '+' | '-' = '', muted = false) => (
                  <div key={name} className={`flex justify-between gap-4 ${muted ? 'text-xs text-stone-500' : ''}`}>
                    <span>{name}</span>
                    <span className="tabular-nums">
                      {sign}
                      {money(value, sp.branch_id)}
                    </span>
                  </div>
                );
                const earned = Number(sp.earned_basic_salary ?? sp.basic_salary);
                const gross = Number(sp.gross_salary ?? earned + Number(sp.allowances || 0));
                return (
                  <div className="grid gap-6 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">Earnings</p>
                      {row('Salary for the month', sp.basic_salary)}
                      {Number(sp.attendance_deduction_amount || 0) > 0 && row('Less days not worked', sp.attendance_deduction_amount, '-', true)}
                      {row('Salary earned', earned)}
                      {Number(sp.overtime_amount || 0) > 0 && row(`Overtime (${num(sp.overtime_hours)} h)`, sp.overtime_amount, '+')}
                      {Number(sp.commission_amount || 0) > 0 && row('Commission', sp.commission_amount, '+')}
                      {Number(spDetails?.sunday_payment_amount || 0) > 0 &&
                        row(`Sunday pay (${num(spDetails?.sunday_days_paid, 1)} days)`, spDetails?.sunday_payment_amount, '+')}
                      {Number(spDetails?.poya_payment_amount || 0) > 0 &&
                        row(`Poya pay (${num(spDetails?.poya_days_paid, 1)} days)`, spDetails?.poya_payment_amount, '+')}
                      {(b.custom_allowance_items || []).map((item) =>
                        row(`${item.name}${item.amount_type === 'percentage' ? ` (${item.raw_amount}%)` : ''}`, item.amount, '+')
                      )}
                      <div className="flex justify-between border-t border-stone-200 pt-1.5 font-medium">
                        <span>Gross pay</span>
                        <span className="tabular-nums">{money(gross, sp.branch_id)}</span>
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">Deductions</p>
                      {row('EPF (employee)', sp.epf_employee_amount, '-')}
                      {Number(sp.etf_employee_amount || 0) > 0 && row('ETF (employee)', sp.etf_employee_amount, '-')}
                      {Number(sp.apit_tax_amount || 0) > 0 && row('PAYE / APIT', sp.apit_tax_amount, '-')}
                      {Number(sp.late_deduction_amount || 0) > 0 && row(`Late (${num(sp.late_hours)} h)`, sp.late_deduction_amount, '-')}
                      {(b.custom_deduction_items || []).map((item) =>
                        row(`${item.name}${item.amount_type === 'percentage' ? ` (${item.raw_amount}%)` : ''}`, item.amount, '-')
                      )}
                      <p className="pt-2 text-xs text-stone-500">
                        Employer also pays EPF {money(sp.epf_employer_amount, sp.branch_id)} and ETF {money(sp.etf_employer_amount, sp.branch_id)}.
                      </p>
                    </div>
                  </div>
                );
              })()}

              <div className="flex items-center justify-between rounded-md border border-stone-900 px-4 py-3">
                <span className="font-medium">Net pay</span>
                <span className="text-lg font-semibold tabular-nums">{money(sp.net_salary, sp.branch_id)}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 bg-stone-50 px-6 py-3">
              <label className="flex items-center gap-2 text-sm text-stone-600">
                Paper
                <select
                  value={paperSize}
                  onChange={(e) => choosePaper(e.target.value as PaperSize)}
                  className="rounded-md border border-stone-300 bg-white px-2 py-1.5 text-sm text-stone-900"
                >
                  {PAPER_SIZES.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
              <div className="flex gap-2">
                <button type="button" onClick={() => setSelectedPayroll(null)} className={secondary}>
                  Close
                </button>
                <button type="button" onClick={() => handleDownloadPayslip(sp)} className={primary}>
                  Download PDF
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Notice */}
      {notice && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-stone-900/50 p-4" role="alertdialog" aria-modal="true">
          <div className="w-full max-w-md overflow-hidden rounded-lg border border-stone-200 bg-white shadow-xl">
            <div className="px-6 py-5">
              <h3
                className={`text-base font-semibold ${
                  notice.type === 'error' ? 'text-rose-700' : notice.type === 'warning' ? 'text-amber-800' : notice.type === 'success' ? 'text-emerald-700' : 'text-stone-900'
                }`}
              >
                {notice.title}
              </h3>
              <p className="mt-2 whitespace-pre-line text-sm text-stone-600">{notice.message}</p>
            </div>
            <div className="flex justify-end border-t border-stone-200 bg-stone-50 px-6 py-3">
              <button type="button" onClick={() => setNotice(null)} className={primary}>
                OK
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm */}
      {confirm && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-stone-900/50 p-4" role="alertdialog" aria-modal="true">
          <div className="w-full max-w-md overflow-hidden rounded-lg border border-stone-200 bg-white shadow-xl">
            <div className="px-6 py-5">
              <h3 className="text-base font-semibold">{confirm.title}</h3>
              <p className="mt-2 whitespace-pre-line text-sm text-stone-600">{confirm.message}</p>
            </div>
            <div className="flex justify-end gap-2 border-t border-stone-200 bg-stone-50 px-6 py-3">
              <button type="button" onClick={() => setConfirm(null)} className={secondary}>
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const action = confirm.action;
                  setConfirm(null);
                  await action();
                }}
                className={primary}
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
