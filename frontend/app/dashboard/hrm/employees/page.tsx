'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { endSession } from '@/lib/signOut';
import { useState, useEffect, useRef, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import axios from '@/lib/http';
import { EmployeeAvatar, PhotoLightbox, useEmployeePhoto } from './_components/EmployeePhoto';
import ProfileDetails from './_components/ProfileDetails';
import AttendanceCalendar from './_components/AttendanceCalendar';
import SearchSelect, { type SearchOption } from './_components/SearchSelect';
import WorkScheduleFields, {
  emptyWorkSchedule,
  workScheduleFromEmployee,
  workSchedulePayload,
  type WorkScheduleForm,
  workScheduleSummary,
} from './_components/WorkScheduleFields';

// Shared styles for the add / edit employee form.
const formSection = 'grid gap-4 border-b border-stone-200 py-6 last:border-b-0 md:grid-cols-[200px_minmax(0,1fr)] md:gap-8';
const formSectionTitle = 'text-sm font-semibold text-stone-900';
const formSectionHint = 'mt-1 text-xs leading-relaxed text-stone-500';
const formLabel = 'mb-1 block text-sm font-medium text-stone-700';
const formInput =
  'w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder-stone-400 outline-none transition focus:border-stone-500 focus:ring-2 focus:ring-emerald-600/20 disabled:cursor-not-allowed disabled:bg-stone-100';

interface EmployeeAllowanceDeduction {
  id: number;
  employee_id: number;
  name: string;
  amount: number;
  type: 'allowance' | 'deduction';
  amount_type: 'fixed' | 'percentage';
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

interface Employee {
  id: number;
  employee_code: string;
  first_name: string;
  last_name: string;
  employee_nic?: string;
  email: string;
  phone: string;
  address: string;
  date_of_birth: string;
  hire_date: string;
  basic_salary: number;
  commission?: number;
  commission_base?: 'company_profit' | 'own_business';
  employee_type?: EmployeeType;
  payment_request_type?: PaymentRequestType;
  overtime_payment_per_hour?: number;
  deduction_late_hour?: number;
  epf_employee_contribution?: number;
  epf_employer_contribution?: number;
  etf_employee_contribution?: number;
  etf_employer_contribution?: number;
  tin?: string;
  epf_member_number?: string | null;
  tax_applicable?: boolean;
  tax_relief_eligible?: boolean;
  apit_tax_amount?: number;
  apit_tax_rate?: number;
  status: 'active' | 'inactive' | 'resigned';
  photo_path?: string | null;
  work_arrangement?: string | null;
  work_schedule?: Parameters<typeof workScheduleFromEmployee>[1];
  resigned_at?: string | null;
  resignation_reason?: string | null;
  user?: { role?: string };
  reporting_person_id?: number | null;
  reporting_person?: {
    id: number;
    employee_code?: string;
    first_name?: string;
    last_name?: string;
  } | null;
  reportingPerson?: {
    id: number;
    employee_code?: string;
    first_name?: string;
    last_name?: string;
  } | null;
  department: { id: number; name: string };
  designation: { id: number; name: string };
  branch: { id: number; name: string };
  wallet?: {
    id: number;
    wallet_number: string;
    wallet_name?: string;
    balance: number;
    currency?: string;
    status: string;
  } | null;
}

interface EmployeeDocument {
  id: number;
  type: string;
  file_path: string;
  original_name?: string;
  notes?: string;
  created_at?: string;
}

interface EmployeeEducation {
  id: number;
  institution: string;
  degree?: string;
  field_of_study?: string;
  start_date?: string;
  end_date?: string;
  grade?: string;
  description?: string;
}

interface EmployeeExperience {
  id: number;
  company: string;
  role: string;
  start_date?: string;
  end_date?: string;
  is_current?: boolean;
  responsibilities?: string;
  achievements?: string;
}

type EmployeeFull = Employee & {
  documents?: EmployeeDocument[];
  educations?: EmployeeEducation[];
  experiences?: EmployeeExperience[];
};

type WidgetVisibilityChange = {
  widget_key: string;
  is_visible: boolean;
};

type SuperAdminModalMode = 'apply' | 'restore' | 'unlock';

interface Department {
  id: number;
  name: string;
  category?: string | null;
}

interface Designation {
  id: number;
  name: string;
}

interface Branch {
  id: number;
  name: string;
  currency?: string;
}

interface LeaveType {
  id: number;
  name: string;
  code: string;
  description?: string;
  max_days_per_year: number;
  requires_documentation: boolean;
  is_active: boolean;
}

interface EmployeeLeaveBalance {
  leave_type_id: number;
  leave_type_name: string;
  days: number;
  paid: boolean;
  approval: 'auto' | 'manager' | 'hr' | 'management';
}

type EmployeeType = 'full_time' | 'part_time' | 'contract' | 'temporary' | 'daily_wage';
type PaymentRequestType =
  | 'monthly_payroll'
  | 'weekly_payroll'
  | 'daily_payroll'
  | 'daily_wage_request'
  | 'salary_advance_request';

const DEFAULT_LEAVE_TYPES: LeaveType[] = [
  { id: -1, name: 'Annual Leave', code: 'annual', description: 'Annual leave', max_days_per_year: 14, requires_documentation: false, is_active: true },
  { id: -2, name: 'Sick Leave', code: 'sick', description: 'Sick leave', max_days_per_year: 14, requires_documentation: true, is_active: true },
  { id: -3, name: 'Casual Leave', code: 'casual', description: 'Casual leave', max_days_per_year: 7, requires_documentation: false, is_active: true },
  { id: -4, name: 'Maternity Leave', code: 'maternity', description: 'Maternity leave', max_days_per_year: 84, requires_documentation: true, is_active: true },
  { id: -5, name: 'Paternity Leave', code: 'paternity', description: 'Paternity leave', max_days_per_year: 7, requires_documentation: false, is_active: true },
  { id: -6, name: 'Unpaid Leave', code: 'unpaid', description: 'Unpaid leave', max_days_per_year: 30, requires_documentation: false, is_active: true },
  { id: -7, name: 'Religious/Festival Leave', code: 'religious_festival', description: 'Religious / festival leave', max_days_per_year: 5, requires_documentation: false, is_active: true },
  { id: -8, name: 'Study Leave', code: 'study', description: 'Study leave', max_days_per_year: 10, requires_documentation: true, is_active: true },
  { id: -9, name: 'Compensatory Leave', code: 'compensatory', description: 'Compensatory leave', max_days_per_year: 5, requires_documentation: false, is_active: true },
  { id: -10, name: 'Medical / Hospitalization Leave', code: 'medical_hospitalization', description: 'Medical / hospitalization leave', max_days_per_year: 30, requires_documentation: true, is_active: true },
];

const EMPLOYEE_TYPE_LABELS: Record<EmployeeType, string> = {
  full_time: 'Full Time (Permanent)',
  part_time: 'Part Time',
  contract: 'Contract',
  temporary: 'Temporary',
  daily_wage: 'Daily Wage / Casual',
};

const PAYMENT_REQUEST_TYPE_LABELS: Record<PaymentRequestType, string> = {
  monthly_payroll: 'Monthly Payroll',
  weekly_payroll: 'Weekly Payroll',
  daily_payroll: 'Daily Payroll',
  daily_wage_request: 'Daily Wage Request',
  salary_advance_request: 'Salary Advance Request',
};

const PAYMENT_REQUEST_OPTIONS_BY_EMPLOYEE_TYPE: Record<EmployeeType, PaymentRequestType[]> = {
  full_time: ['monthly_payroll', 'salary_advance_request'],
  part_time: ['weekly_payroll', 'monthly_payroll', 'salary_advance_request'],
  contract: ['monthly_payroll', 'weekly_payroll', 'salary_advance_request'],
  temporary: ['daily_wage_request', 'daily_payroll', 'weekly_payroll'],
  daily_wage: ['daily_wage_request', 'daily_payroll'],
};

export default function Employees() {
  const [token, setToken] = useState('');
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [designations, setDesignations] = useState<Designation[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [departmentFilter, setDepartmentFilter] = useState('all');
  const [designationFilter, setDesignationFilter] = useState('all');
  const [branchFilter, setBranchFilter] = useState('all');
  const [showForm, setShowForm] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<Employee | null>(null);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showDocsModal, setShowDocsModal] = useState(false);
  const [showEduModal, setShowEduModal] = useState(false);
  const [showExpModal, setShowExpModal] = useState(false);
  const [showLeaveModal, setShowLeaveModal] = useState(false);
  const [activeEmployee, setActiveEmployee] = useState<Employee | null>(null);
  const [profileEmployee, setProfileEmployee] = useState<EmployeeFull | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const router = useRouter();

  // Form fields
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [employeeNic, setEmployeeNic] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState('employee');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoError, setPhotoError] = useState('');
  const [existingPhotoPath, setExistingPhotoPath] = useState<string | null>(null);
  const [photoZoom, setPhotoZoom] = useState(false);
  const [workSchedule, setWorkSchedule] = useState<WorkScheduleForm>(emptyWorkSchedule);
  const profilePhotoUrl = useEmployeePhoto(profileEmployee?.id, token, profileEmployee?.photo_path);
  const editingPhotoUrl = useEmployeePhoto(editingEmployee?.id, token, existingPhotoPath);
  const photoPreview = useMemo(() => (photoFile ? URL.createObjectURL(photoFile) : null), [photoFile]);
  useEffect(
    () => () => {
      if (photoPreview) URL.revokeObjectURL(photoPreview);
    },
    [photoPreview],
  );
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [hireDate, setHireDate] = useState('');
  const [employeeType, setEmployeeType] = useState<EmployeeType>('full_time');
  const [paymentRequestType, setPaymentRequestType] = useState<PaymentRequestType>('monthly_payroll');
  const [basicSalary, setBasicSalary] = useState('');
  const [commission, setCommission] = useState('');
  const [commissionBase, setCommissionBase] = useState<'company_profit' | 'own_business' | 'none' | ''>('');
  const [overtimePaymentPerHour, setOvertimePaymentPerHour] = useState('');
  const [deductionLateHour, setDeductionLateHour] = useState('');
  const [epfEmployeeContribution, setEpfEmployeeContribution] = useState('');
  const [epfEmployerContribution, setEpfEmployerContribution] = useState('');
  const [etfEmployeeContribution, setEtfEmployeeContribution] = useState('');
  const [etfEmployerContribution, setEtfEmployerContribution] = useState('');
  const [tin, setTin] = useState('');
  const [epfMemberNumber, setEpfMemberNumber] = useState('');
  const [taxApplicable, setTaxApplicable] = useState<'yes' | 'no'>('no');
  const [taxReliefEligible, setTaxReliefEligible] = useState<'yes' | 'no'>('no');
  const [departmentId, setDepartmentId] = useState('');
  const [designationId, setDesignationId] = useState('');
  const [reportingPersonId, setReportingPersonId] = useState('');
  const [branchId, setBranchId] = useState('');
  const [status, setStatus] = useState<'active' | 'inactive' | 'resigned'>('active');

  // Documents state
  const [documents, setDocuments] = useState<EmployeeDocument[]>([]);
  const [docType, setDocType] = useState('cv');
  const [docFile, setDocFile] = useState<File | null>(null);
  const [docNotes, setDocNotes] = useState('');

  // Allowances and Deductions state
  const [allowancesDeductions, setAllowancesDeductions] = useState<EmployeeAllowanceDeduction[]>([]);
  const [showAllowancesModal, setShowAllowancesModal] = useState(false);
  const [allowanceDeductionName, setAllowanceDeductionName] = useState('');
  const [allowanceDeductionAmount, setAllowanceDeductionAmount] = useState('');
  const [allowanceDeductionType, setAllowanceDeductionType] = useState<'allowance' | 'deduction'>('allowance');
  const [allowanceDeductionAmountType, setAllowanceDeductionAmountType] = useState<'fixed' | 'percentage'>('fixed');
  const [editingAllowanceDeduction, setEditingAllowanceDeduction] = useState<EmployeeAllowanceDeduction | null>(null);

  // Education state
  const [educations, setEducations] = useState<EmployeeEducation[]>([]);
  const [eduInstitution, setEduInstitution] = useState('');
  const [eduDegree, setEduDegree] = useState('');
  const [eduField, setEduField] = useState('');
  const [eduStart, setEduStart] = useState('');
  const [eduEnd, setEduEnd] = useState('');
  const [eduGrade, setEduGrade] = useState('');
  const [eduDescription, setEduDescription] = useState('');

  // Experience state
  const [experiences, setExperiences] = useState<EmployeeExperience[]>([]);
  const [expCompany, setExpCompany] = useState('');
  const [expRole, setExpRole] = useState('');
  const [expStart, setExpStart] = useState('');
  const [expEnd, setExpEnd] = useState('');
  const [expCurrent, setExpCurrent] = useState(false);
  const [expResp, setExpResp] = useState('');
  const [expAch, setExpAch] = useState('');

  // Leave details state
  const [leaveTypes, setLeaveTypes] = useState<LeaveType[]>([]);
  const [employeeLeaveBalances, setEmployeeLeaveBalances] = useState<EmployeeLeaveBalance[]>([]);
  const [selectedLeaveType, setSelectedLeaveType] = useState('');
  const [leaveDays, setLeaveDays] = useState('');
  const [leavePaid, setLeavePaid] = useState<'yes' | 'no'>('yes');
  const [leaveApproval, setLeaveApproval] = useState<'auto' | 'manager' | 'hr' | 'management'>('manager');

  // Actions menu state
  const [openMenuFor, setOpenMenuFor] = useState<number | null>(null);
  const [openAttendanceFor, setOpenAttendanceFor] = useState<number | null>(null);
  const [showResetPasswordModal, setShowResetPasswordModal] = useState(false);
  const [resetPasswordEmployee, setResetPasswordEmployee] = useState<Employee | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState('');
  const [resetPasswordConfirmValue, setResetPasswordConfirmValue] = useState('');
  const [resetPasswordSaving, setResetPasswordSaving] = useState(false);
  const [showResetPasswordText, setShowResetPasswordText] = useState(false);
  const [showHiddenWidgetsPreviewModal, setShowHiddenWidgetsPreviewModal] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const filteredEmployees = useMemo(() => {
    const keyword = searchTerm.trim().toLowerCase();

    return employees.filter((employee) => {
      const matchesKeyword =
        !keyword ||
        employee.employee_code?.toLowerCase().includes(keyword) ||
        employee.first_name?.toLowerCase().includes(keyword) ||
        employee.last_name?.toLowerCase().includes(keyword) ||
        String(employee.employee_nic || '').toLowerCase().includes(keyword) ||
        employee.email?.toLowerCase().includes(keyword) ||
        employee.department?.name?.toLowerCase().includes(keyword) ||
        employee.designation?.name?.toLowerCase().includes(keyword) ||
        employee.branch?.name?.toLowerCase().includes(keyword);

      const matchesStatus = statusFilter === 'all' || employee.status === statusFilter;
      const matchesDepartment = departmentFilter === 'all' || String(employee.department?.id) === departmentFilter;
      const matchesDesignation = designationFilter === 'all' || String(employee.designation?.id) === designationFilter;
      const matchesBranch = branchFilter === 'all' || String(employee.branch?.id) === branchFilter;

      return matchesKeyword && matchesStatus && matchesDepartment && matchesDesignation && matchesBranch;
    });
  }, [employees, searchTerm, statusFilter, departmentFilter, designationFilter, branchFilter]);

  const pageSize = 10;
  const totalPages = Math.max(1, Math.ceil(filteredEmployees.length / pageSize));
  const startIndex = (currentPage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, filteredEmployees.length);
  const paginatedEmployees = filteredEmployees.slice(startIndex, startIndex + pageSize);
  const employeesWithWalletCount = employees.filter((employee) => !!employee.wallet?.id).length;
  const totalWalletBalance = employees.reduce((sum, employee) => {
    if (!employee.wallet?.id) return sum;
    return sum + Number(employee.wallet.balance || 0);
  }, 0);
  const walletCurrency = (
    employees.find((employee) => employee.wallet?.currency)?.wallet?.currency || 'LKR'
  ).toUpperCase();

  const reportingPersonOptions = useMemo(() => {
    const currentEditingId = editingEmployee?.id;
    return employees
      .filter((employee) => employee.id !== currentEditingId)
      .map((employee) => ({
        id: employee.id,
        employee_code: employee.employee_code,
        full_name: `${employee.first_name} ${employee.last_name}`.trim(),
      }))
      .sort((a, b) => a.full_name.localeCompare(b.full_name));
  }, [employees, editingEmployee]);

  // Options for the type-to-search fields in the employee form.
  const departmentOptions = useMemo<SearchOption[]>(
    () => departments.map((d) => ({ value: String(d.id), label: d.name, hint: d.category || null })),
    [departments],
  );
  const designationOptions = useMemo<SearchOption[]>(
    () => [...designations].sort((a, b) => a.name.localeCompare(b.name)).map((d) => ({ value: String(d.id), label: d.name })),
    [designations],
  );
  const branchOptions = useMemo<SearchOption[]>(() => branches.map((b) => ({ value: String(b.id), label: b.name })), [branches]);
  const reportingOptions = useMemo<SearchOption[]>(
    () => reportingPersonOptions.map((p) => ({ value: String(p.id), label: p.full_name || p.employee_code, hint: p.employee_code })),
    [reportingPersonOptions],
  );

  const calculateMonthlyApit = (monthlyIncome: number) => {
    const slabs = [
      { limit: 100000, rate: 0 },
      { limit: 141667, rate: 0.06 },
      { limit: 183333, rate: 0.12 },
      { limit: 225000, rate: 0.18 },
      { limit: 266667, rate: 0.24 },
      { limit: 308333, rate: 0.30 },
      { limit: Number.POSITIVE_INFINITY, rate: 0.36 },
    ];

    let remaining = Math.max(0, monthlyIncome);
    let previousLimit = 0;
    let taxAmount = 0;
    let marginalRate = 0;

    for (const slab of slabs) {
      if (remaining <= 0) break;

      const slabRange = Number.isFinite(slab.limit) ? Math.max(0, slab.limit - previousLimit) : remaining;
      const taxable = Math.min(remaining, slabRange);

      if (taxable > 0) {
        taxAmount += taxable * slab.rate;
        if (slab.rate > 0) {
          marginalRate = slab.rate * 100;
        }
      }

      remaining -= taxable;
      previousLimit = slab.limit;
    }

    return {
      taxAmount: Number(taxAmount.toFixed(2)),
      marginalRate: Number(marginalRate.toFixed(2)),
    };
  };

  const monthlySalary = Number.parseFloat(basicSalary || '0') || 0;
  const apitPreview = taxApplicable === 'yes'
    ? calculateMonthlyApit(monthlySalary)
    : { taxAmount: 0, marginalRate: 0 };

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, statusFilter, departmentFilter, designationFilter, branchFilter]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (openMenuFor && menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenuFor(null);
        setOpenAttendanceFor(null);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenuFor(null);
        setOpenAttendanceFor(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [openMenuFor]);

  // Confirm modal state
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmTitle, setConfirmTitle] = useState('');
  const [confirmMessage, setConfirmMessage] = useState('');
  const [confirmAction, setConfirmAction] = useState<(() => Promise<void> | void) | null>(null);

  const openConfirm = (title: string, message: string, onConfirm: () => Promise<void> | void) => {
    setConfirmTitle(title);
    setConfirmMessage(message);
    setConfirmAction(() => onConfirm);
    setConfirmOpen(true);
  };
  const closeConfirm = () => {
    setConfirmOpen(false);
    setConfirmTitle('');
    setConfirmMessage('');
    setConfirmAction(null);
  };

  // Notification modal state
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeMessage, setNoticeMessage] = useState('');
  const [noticeType, setNoticeType] = useState<'success' | 'error' | 'info'>('info');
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
  const showNotice = (title: string, message: string, type: 'success' | 'error' | 'info' = 'info') => {
    setNoticeTitle(title);
    setNoticeMessage(message);
    setNoticeType(type);
    setNoticeOpen(true);
  };
  const closeNotice = () => {
    setNoticeOpen(false);
    setNoticeTitle('');
    setNoticeMessage('');
  };

  const employeeWidgetItems = [
    { id: 'hrm-employees-nav-back-button', name: 'Employees Back Button' },
    { id: 'hrm-employees-nav-logout-button', name: 'Employees Logout Button' },
    { id: 'hrm-employees-hero-card', name: 'Employees Hero Card' },
    { id: 'hrm-employees-hero-title', name: 'Employees Hero Title' },
    { id: 'hrm-employees-hero-subtitle', name: 'Employees Hero Subtitle' },
    { id: 'hrm-employees-hero-stats', name: 'Employees Hero Stats' },
    { id: 'hrm-employees-hero-add-button', name: 'Employees Add Button' },
    { id: 'hrm-employees-list-card', name: 'Employees List Card' },
    { id: 'hrm-employees-list-heading', name: 'Employees List Heading' },
    { id: 'hrm-employees-list-filter-controls', name: 'Employees List Filters' },
    { id: 'hrm-employees-list-table-headings', name: 'Employees Table Headings' },
    { id: 'hrm-employees-row-action-buttons', name: 'Employees Row Action Buttons' },
    { id: 'hrm-employees-pagination-controls', name: 'Employees Pagination Controls' },
    { id: 'hrm-employees-form-pane', name: 'Employees Form Pane' },
    { id: 'hrm-employees-form-heading', name: 'Employees Form Heading' },
    { id: 'hrm-employees-form-action-buttons', name: 'Employees Form Action Buttons' },
    { id: 'hrm-employees-profile-pane', name: 'Employees Profile Pane' },
    { id: 'hrm-employees-profile-heading', name: 'Employees Profile Heading' },
    { id: 'hrm-employees-documents-pane', name: 'Employees Documents Pane' },
    { id: 'hrm-employees-documents-heading', name: 'Employees Documents Heading' },
    { id: 'hrm-employees-education-pane', name: 'Employees Education Pane' },
    { id: 'hrm-employees-education-heading', name: 'Employees Education Heading' },
    { id: 'hrm-employees-experience-pane', name: 'Employees Experience Pane' },
    { id: 'hrm-employees-experience-heading', name: 'Employees Experience Heading' },
    { id: 'hrm-employees-allowances-pane', name: 'Employees Allowances Pane' },
    { id: 'hrm-employees-allowances-heading', name: 'Employees Allowances Heading' },
    { id: 'hrm-employees-leave-pane', name: 'Employees Leave Pane' },
    { id: 'hrm-employees-leave-heading', name: 'Employees Leave Heading' },
    { id: 'hrm-employees-leave-action-buttons', name: 'Employees Leave Action Buttons' },
    { id: 'hrm-employees-confirm-pane', name: 'Employees Confirm Pane' },
    { id: 'hrm-employees-confirm-heading', name: 'Employees Confirm Heading' },
    { id: 'hrm-employees-confirm-action-buttons', name: 'Employees Confirm Action Buttons' },
    { id: 'hrm-employees-reset-password-pane', name: 'Employees Reset Password Pane' },
    { id: 'hrm-employees-reset-password-heading', name: 'Employees Reset Password Heading' },
    { id: 'hrm-employees-reset-password-action-buttons', name: 'Employees Reset Password Action Buttons' },
    { id: 'hrm-employees-notice-pane', name: 'Employees Notice Pane' },
    { id: 'hrm-employees-notice-heading', name: 'Employees Notice Heading' },
  ];
  const isWidgetVisible = (widgetKey: string) => widgetVisibility[widgetKey] !== false;
  const hiddenWidgetCount = employeeWidgetItems.filter((item) => widgetVisibility[item.id] === false).length;
  const hiddenEmployeeWidgets = useMemo(
    () => employeeWidgetItems.filter((item) => widgetVisibility[item.id] === false),
    [employeeWidgetItems, widgetVisibility]
  );
  const paymentRequestTypeOptions = useMemo(
    () => PAYMENT_REQUEST_OPTIONS_BY_EMPLOYEE_TYPE[employeeType],
    [employeeType]
  );

  const fetchWidgetVisibility = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;
    try {
      const response = await axios.get('/api/dashboard/widgets/me', {
        headers: { Authorization: `Bearer ${tokenToUse}`, Accept: 'application/json' },
      });
      const widgetMap = response.data?.data?.widgets || {};
      const controlsLocked = Boolean(response.data?.data?.widget_controls_locked);
      setWidgetVisibility(widgetMap);
      setWidgetControlsLocked(controlsLocked);
    } catch (error) {
      const err: any = error;
      console.error('Error fetching employee widget visibility:', err?.response?.status, err?.response?.data || err?.message);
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

  const closeHiddenWidgetPreviewItem = (widgetKey: string, widgetName: string) => {
    if (widgetControlsLocked) {
      showNotice('Widgets Locked', 'Unlock widgets first to restore hidden widgets.', 'info');
      return;
    }

    stageWidgetVisibilityChange(widgetKey, true);
    showNotice('Widget Restored', `${widgetName} is now visible.`, 'success');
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

  const openSuperAdminConfirmation = (
    changes: WidgetVisibilityChange[] = [],
    mode: SuperAdminModalMode = 'apply'
  ) => {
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
    if (superAdminModalMode !== 'apply') return;
    if (!pendingWidgetChanges.length) return;
    if (!superAdminEmail.trim() || !superAdminPassword) {
      showNotice('Widget Update Failed', 'Please enter Super Admin email and password.', 'error');
      return;
    }
    try {
      setSuperAdminConfirmLoading(true);
      for (const change of pendingWidgetChanges) {
        await axios.put(
          '/api/dashboard/widgets/me',
          {
            widget_key: change.widget_key,
            is_visible: change.is_visible,
            super_admin_email: superAdminEmail.trim(),
            super_admin_password: superAdminPassword,
            lock_widget_controls: true,
          },
          { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } }
        );
      }
      setWidgetControlsLocked(true);
      setShowSuperAdminConfirmModal(false);
      setPendingWidgetChanges([]);
      setWidgetVisibilitySnapshot(null);
      setSuperAdminEmail('');
      setSuperAdminPassword('');
    } catch (error) {
      const err: any = error;
      console.error('Error applying employee widget changes:', err?.response?.status, err?.response?.data || err?.message);
      showNotice('Widget Update Failed', 'Super Admin confirmation failed or widget update failed.', 'error');
    } finally {
      setSuperAdminConfirmLoading(false);
    }
  };

  const restoreAllHiddenWidgetsStaged = () => {
    if (widgetControlsLocked) return;
    const hiddenKeys = employeeWidgetItems.map((item) => item.id).filter((key) => widgetVisibility[key] === false);
    if (!hiddenKeys.length) return;
    setWidgetVisibilitySnapshot((prev) => prev ?? widgetVisibility);
    setWidgetVisibility((prev) => {
      const next = { ...prev };
      hiddenKeys.forEach((key) => { next[key] = true; });
      return next;
    });
    setPendingWidgetChanges((prev) => {
      const next = [...prev];
      hiddenKeys.forEach((key) => {
        const remaining = next.filter((entry) => entry.widget_key !== key);
        remaining.push({ widget_key: key, is_visible: true });
        next.splice(0, next.length, ...remaining);
      });
      return next;
    });
  };

  const restoreHiddenWidgetsAfterFix = () => {
    const hiddenKeys = employeeWidgetItems.map((item) => item.id).filter((key) => widgetVisibility[key] === false);
    if (!hiddenKeys.length) {
      showNotice('Nothing to Restore', 'All widgets are already visible.', 'success');
      return;
    }
    openSuperAdminConfirmation(hiddenKeys.map((key) => ({ widget_key: key, is_visible: true })), 'restore');
  };

  const showRestoreWidgetList = () => {
    if (!superAdminEmail.trim() || !superAdminPassword) {
      showNotice('Super Admin Required', 'Please enter Super Admin email and password.', 'error');
      return;
    }
    setRestoreWidgetListVisible(true);
  };

  const restoreHiddenWidgetOneByOne = async (widgetKey: string) => {
    if (!superAdminEmail.trim() || !superAdminPassword) {
      showNotice('Super Admin Required', 'Please enter Super Admin email and password.', 'error');
      return;
    }
    try {
      setRestoreWidgetLoadingKey(widgetKey);
      await axios.put(
        '/api/dashboard/widgets/me',
        {
          widget_key: widgetKey,
          is_visible: true,
          super_admin_email: superAdminEmail.trim(),
          super_admin_password: superAdminPassword,
          lock_widget_controls: true,
        },
        { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } }
      );
      setWidgetVisibility((prev) => ({ ...prev, [widgetKey]: true }));
      setPendingWidgetChanges((prev) => prev.filter((change) => change.widget_key !== widgetKey));
    } catch (error) {
      const err: any = error;
      console.error('Error restoring employee widget:', err?.response?.status, err?.response?.data || err?.message);
      showNotice('Restore Failed', 'Failed to restore widget.', 'error');
    } finally {
      setRestoreWidgetLoadingKey(null);
    }
  };

  const openUnlockWidgetsAfterFix = () => openSuperAdminConfirmation([], 'unlock');

  const unlockWidgetControls = async () => {
    if (superAdminModalMode !== 'unlock') return;
    if (!superAdminEmail.trim() || !superAdminPassword) {
      showNotice('Super Admin Required', 'Please enter Super Admin email and password.', 'error');
      return;
    }
    const fallbackWidgetKey = employeeWidgetItems[0]?.id ?? 'hrm-employees-hero-card';
    const fallbackVisibility = isWidgetVisible(fallbackWidgetKey);
    try {
      setSuperAdminConfirmLoading(true);
      await axios.put(
        '/api/dashboard/widgets/me',
        {
          widget_key: fallbackWidgetKey,
          is_visible: fallbackVisibility,
          super_admin_email: superAdminEmail.trim(),
          super_admin_password: superAdminPassword,
          lock_widget_controls: false,
        },
        { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } }
      );
      setWidgetControlsLocked(false);
      setShowSuperAdminConfirmModal(false);
      setSuperAdminModalMode('apply');
      setRestoreWidgetListVisible(false);
      setRestoreWidgetLoadingKey(null);
      setSuperAdminEmail('');
      setSuperAdminPassword('');
      setPendingWidgetChanges([]);
      setWidgetVisibilitySnapshot(null);
    } catch (error) {
      const err: any = error;
      console.error('Error unlocking employee widgets:', err?.response?.status, err?.response?.data || err?.message);
      showNotice('Unlock Failed', 'Failed to unlock widget controls.', 'error');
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
      fetchEmployees(storedToken);
      fetchDepartments(storedToken);
      fetchDesignations(storedToken);
      fetchBranches(storedToken);
      fetchLeaveTypes(storedToken);
      fetchWidgetVisibility(storedToken);
    }
  }, [router]);

  const fetchEmployees = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;
    
    try {
      const response = await axios.get('/api/hr/employees', {
        headers: { Authorization: `Bearer ${tokenToUse}` },
      });

      const employeeData = Array.isArray(response.data)
        ? response.data
        : (response.data?.data || []);

      const normalizedEmployees: Employee[] = employeeData.map((employee: any) => ({
        ...employee,
        employee_nic: employee.employee_nic ?? employee.nic_passport ?? '',
        phone: employee.phone ?? employee.mobile ?? '',
        hire_date: employee.hire_date ?? employee.join_date ?? '',
        employee_type: (employee.employee_type ?? 'full_time') as EmployeeType,
        payment_request_type: (
          employee.payment_request_type ??
          (employee.employee_type === 'daily_wage' || employee.employee_type === 'temporary'
            ? 'daily_wage_request'
            : 'monthly_payroll')
        ) as PaymentRequestType,
      }));

      setEmployees(normalizedEmployees);
      setCurrentPage(1);
    } catch (error) {
      console.error('Error fetching employees:', error);
      setEmployees([]);
      setCurrentPage(1);
    }
  };

  const fetchDepartments = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;
    
    try {
      const response = await axios.get('/api/hr/departments', {
        headers: { Authorization: `Bearer ${tokenToUse}` },
      });
      setDepartments(response.data.data || []);
    } catch (error) {
      console.error('Error fetching departments:', error);
    }
  };

  const fetchDesignations = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;
    
    try {
      const response = await axios.get('/api/roles', {
        headers: { Authorization: `Bearer ${tokenToUse}` },
        params: { per_page: 1000 },
      });

      const roleRows = Array.isArray(response.data)
        ? response.data
        : (response.data?.data || []);

      const normalizedRoleRows: Designation[] = roleRows
        .map((row: { id?: number | string; name?: string; is_active?: boolean }) => ({
          id: Number(row.id),
          name: String(row.name || '').trim(),
          is_active: row.is_active !== false,
        }))
        .filter(
          (row: Designation & { is_active?: boolean }) =>
            Number.isFinite(row.id) &&
            row.id > 0 &&
            row.name.length > 0 &&
            row.is_active !== false
        )
        .sort((a: Designation, b: Designation) => a.name.localeCompare(b.name));

      setDesignations(normalizedRoleRows);
    } catch (error) {
      console.error('Error fetching roles for designation select:', error);
      setDesignations([]);
    }
  };

  const fetchBranches = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;
    
    try {
      const response = await axios.get('/api/companies', {
        headers: { Authorization: `Bearer ${tokenToUse}` },
      });
      setBranches(response.data || []);
    } catch (error) {
      console.error('Error fetching branches:', error);
    }
  };

  const fetchLeaveTypes = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;

    try {
      const response = await axios.get('/api/hr/leave-types', {
        headers: { Authorization: `Bearer ${tokenToUse}` },
        params: { per_page: 1000 }
      });

      const payload = response.data;
      const apiRows = Array.isArray(payload)
        ? payload
        : (payload?.data?.data || payload?.data || []);

      const normalized = (Array.isArray(apiRows) ? apiRows : []) as LeaveType[];
      const apiCodes = new Set(normalized.map((row) => String(row.code || '').toLowerCase()).filter(Boolean));
      const merged = [
        ...normalized,
        ...DEFAULT_LEAVE_TYPES.filter((row) => !apiCodes.has(String(row.code).toLowerCase())),
      ];

      setLeaveTypes(merged);
    } catch (error) {
      console.error('Error fetching leave types:', error);
      setLeaveTypes(DEFAULT_LEAVE_TYPES);
    }
  };

  const resetForm = () => {
    setFirstName('');
    setLastName('');
    setEmployeeNic('');
    setEmail('');
    setPassword('');
    setShowPassword(false);
    setRole('employee');
    setPhone('');
    setAddress('');
    setPhotoFile(null);
    setPhotoError('');
    setExistingPhotoPath(null);
    setWorkSchedule(emptyWorkSchedule());
    setDateOfBirth('');
    setHireDate('');
    setEmployeeType('full_time');
    setPaymentRequestType('monthly_payroll');
    setBasicSalary('');
    setCommission('');
    setCommissionBase('');
    setOvertimePaymentPerHour('');
    setDeductionLateHour('');
    setEpfEmployeeContribution('');
    setEpfEmployerContribution('');
    setEtfEmployeeContribution('');
    setEtfEmployerContribution('');
    setTin('');
    setEpfMemberNumber('');
    setTaxApplicable('no');
    setTaxReliefEligible('no');
    setDepartmentId('');
    setDesignationId('');
    setReportingPersonId('');
    setBranchId('');
    setStatus('active');
    setEmployeeLeaveBalances([]);
    setSelectedLeaveType('');
    setLeaveDays('');
    setLeavePaid('yes');
    setLeaveApproval('manager');
    setEditingEmployee(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    const selectedRole = designations.find((item) => item.id.toString() === designationId);

    const employeeData = {
      first_name: firstName,
      last_name: lastName,
      employee_nic: employeeNic.trim() !== '' ? employeeNic.trim() : null,
      email,
      password,
      phone,
      address,
      date_of_birth: dateOfBirth,
      hire_date: hireDate,
      employee_type: employeeType,
      payment_request_type: paymentRequestType,
      basic_salary: parseFloat(basicSalary),
      // "No commission" clears both fields; null (not undefined) so an edit removes the old values.
      commission: commissionBase === 'none' ? 0 : commission ? parseFloat(commission) : undefined,
      commission_base: commissionBase === 'none' ? null : commissionBase || undefined,
      overtime_payment_per_hour: overtimePaymentPerHour ? parseFloat(overtimePaymentPerHour) : undefined,
      deduction_late_hour: deductionLateHour ? parseFloat(deductionLateHour) : undefined,
      epf_employee_contribution: epfEmployeeContribution ? parseFloat(epfEmployeeContribution) : undefined,
      epf_employer_contribution: epfEmployerContribution ? parseFloat(epfEmployerContribution) : undefined,
      etf_employee_contribution: etfEmployeeContribution ? parseFloat(etfEmployeeContribution) : undefined,
      etf_employer_contribution: etfEmployerContribution ? parseFloat(etfEmployerContribution) : undefined,
      tin: tin || undefined,
      epf_member_number: epfMemberNumber.trim() || null,
      tax_applicable: taxApplicable === 'yes',
      tax_relief_eligible: taxReliefEligible === 'yes',
      department_id: parseInt(departmentId),
      designation_name: selectedRole?.name,
      reporting_person_id: reportingPersonId ? parseInt(reportingPersonId, 10) : null,
      branch_id: parseInt(branchId),
      status,
      leave_balances: employeeLeaveBalances.length > 0 ? employeeLeaveBalances : undefined,
      ...workSchedulePayload(workSchedule),
    };

    try {
      let savedId: number | undefined = editingEmployee?.id;
      if (editingEmployee) {
        await axios.put(`/api/hr/employees/${editingEmployee.id}`, employeeData, {
          headers: { Authorization: `Bearer ${token}` },
        });
      } else {
        const created = await axios.post('/api/hr/employees', employeeData, {
          headers: { Authorization: `Bearer ${token}` },
        });
        savedId = created.data?.id ?? created.data?.data?.id;
      }
      if (photoFile && savedId) {
        const body = new FormData();
        body.append('photo', photoFile);
        try {
          await axios.post(`/api/hr/employees/${savedId}/photo`, body, {
            headers: { Authorization: `Bearer ${token}` },
          });
        } catch (uploadError) {
          const data = (uploadError as { response?: { data?: { message?: string; errors?: { photo?: string[] } } } })?.response?.data;
          showNotice(
            'Picture not saved',
            data?.errors?.photo?.[0] || data?.message || 'The employee was saved, but the profile picture could not be uploaded.',
            'error',
          );
        }
      }
      fetchEmployees();
      setShowForm(false);
      resetForm();
    } catch (error: any) {
      console.error('Error saving employee:', error);
      const backendMessage = error?.response?.data?.message
        || error?.response?.data?.error
        || (Array.isArray(error?.response?.data?.errors)
          ? error.response.data.errors.join(', ')
          : undefined)
        || 'Failed to save employee. Please try again.';
      showNotice('Error', backendMessage, 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleEdit = (employee: Employee) => {
    const resolvedEmployeeType = (employee.employee_type || 'full_time') as EmployeeType;
    const allowedPaymentTypes = PAYMENT_REQUEST_OPTIONS_BY_EMPLOYEE_TYPE[resolvedEmployeeType];
    const resolvedPaymentRequestType = (allowedPaymentTypes.includes(employee.payment_request_type as PaymentRequestType)
      ? employee.payment_request_type
      : allowedPaymentTypes[0]) as PaymentRequestType;

    setEditingEmployee(employee);
    setFirstName(employee.first_name);
    setLastName(employee.last_name);
    setEmployeeNic(employee.employee_nic || '');
    setEmail(employee.email);
    setPhone(employee.phone);
    setRole(employee.user?.role || 'employee');
    setAddress(employee.address);
    setPhotoFile(null);
    setPhotoError('');
    setExistingPhotoPath(employee.photo_path || null);
    setWorkSchedule(workScheduleFromEmployee(employee.work_arrangement, employee.work_schedule));
    // The API sends dates as "1993-03-07T00:00:00.000000Z"; date inputs only accept "1993-03-07".
    const toDateInput = (value?: string | null) => {
      const match = String(value || '').match(/^(\d{4}-\d{2}-\d{2})/);
      return match ? match[1] : '';
    };
    setDateOfBirth(toDateInput(employee.date_of_birth));
    setHireDate(toDateInput(employee.hire_date || (employee as Employee & { join_date?: string }).join_date));
    setEmployeeType(resolvedEmployeeType);
    setPaymentRequestType(resolvedPaymentRequestType);
    setBasicSalary(employee.basic_salary.toString());
    setCommission(employee.commission ? employee.commission.toString() : '');
    setCommissionBase(employee.commission_base || (Number(employee.commission || 0) > 0 ? '' : 'none'));
    setOvertimePaymentPerHour(employee.overtime_payment_per_hour ? employee.overtime_payment_per_hour.toString() : '');
    setDeductionLateHour(employee.deduction_late_hour ? employee.deduction_late_hour.toString() : '');
    setEpfEmployeeContribution(employee.epf_employee_contribution ? employee.epf_employee_contribution.toString() : '');
    setEpfEmployerContribution(employee.epf_employer_contribution ? employee.epf_employer_contribution.toString() : '');
    setEtfEmployeeContribution(employee.etf_employee_contribution ? employee.etf_employee_contribution.toString() : '');
    setEtfEmployerContribution(employee.etf_employer_contribution ? employee.etf_employer_contribution.toString() : '');
    setTin(employee.tin || '');
    setEpfMemberNumber(employee.epf_member_number || '');
    setTaxApplicable(employee.tax_applicable ? 'yes' : 'no');
    setTaxReliefEligible(employee.tax_relief_eligible ? 'yes' : 'no');
    setDepartmentId(employee.department.id.toString());
    setDesignationId(
      designations
        .find((item) => item.name.toLowerCase() === employee.designation.name.toLowerCase())
        ?.id.toString() || employee.designation.id.toString()
    );
    setReportingPersonId(
      String(
        employee.reporting_person_id ??
        employee.reporting_person?.id ??
        employee.reportingPerson?.id ??
        ''
      )
    );
    setBranchId(employee.branch.id.toString());
    setStatus(employee.status);
    setShowForm(true);
  };

  const handleDelete = async (id: number) => {
    try {
      await axios.delete(`/api/hr/employees/${id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      fetchEmployees();
    } catch (error) {
      console.error('Error deleting employee:', error);
      showNotice('Error', 'Failed to delete employee. Please try again.', 'error');
    }
  };

  const openResetPassword = (employee: Employee) => {
    setResetPasswordEmployee(employee);
    setResetPasswordValue('');
    setResetPasswordConfirmValue('');
    setShowResetPasswordText(false);
    setShowResetPasswordModal(true);
  };

  const closeResetPassword = () => {
    setShowResetPasswordModal(false);
    setResetPasswordEmployee(null);
    setResetPasswordValue('');
    setResetPasswordConfirmValue('');
    setShowResetPasswordText(false);
    setResetPasswordSaving(false);
  };

  const submitResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetPasswordEmployee) return;

    if (resetPasswordValue.length < 8) {
      showNotice('Validation Error', 'Password must be at least 8 characters.', 'error');
      return;
    }

    if (resetPasswordValue !== resetPasswordConfirmValue) {
      showNotice('Validation Error', 'Password confirmation does not match.', 'error');
      return;
    }

    try {
      setResetPasswordSaving(true);
      await axios.post(
        `/api/hr/employees/${resetPasswordEmployee.id}/reset-password`,
        {
          password: resetPasswordValue,
          password_confirmation: resetPasswordConfirmValue,
        },
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      closeResetPassword();
      showNotice(
        'Success',
        `Password reset successfully for ${resetPasswordEmployee.first_name} ${resetPasswordEmployee.last_name}.`,
        'success'
      );
    } catch (error: any) {
      const backendMessage =
        error?.response?.data?.message ||
        (error?.response?.data?.errors?.password?.[0] as string | undefined) ||
        'Failed to reset employee password. Please try again.';
      showNotice('Error', backendMessage, 'error');
    } finally {
      setResetPasswordSaving(false);
    }
  };

  const confirmDeleteEmployee = (employee: Employee) => {
    openConfirm(
      'Delete Employee',
      `Are you sure you want to delete ${employee.first_name} ${employee.last_name}?`,
      async () => {
        await handleDelete(employee.id);
        closeConfirm();
      }
    );
  };

  const confirmResignEmployee = (employee: Employee) => {
    openConfirm(
      'Mark Employee Resigned',
      `Mark ${employee.first_name} ${employee.last_name} as resigned? They will be excluded from future payroll generation and recalculation.`,
      async () => {
        try {
          await axios.post(`/api/hr/employees/${employee.id}/resign`, {}, {
            headers: { Authorization: `Bearer ${token}` },
          });
          await fetchEmployees(token);
          showNotice('Success', `${employee.first_name} ${employee.last_name} was marked as resigned.`, 'success');
        } catch (error: any) {
          showNotice('Error', error?.response?.data?.message || 'Failed to mark employee as resigned.', 'error');
        }
      }
    );
  };

  const confirmCreateWallet = (employee: Employee) => {
    if (employee.wallet?.id) {
      showNotice(
        'Wallet Already Exists',
        `${employee.first_name} ${employee.last_name} already has a wallet (${employee.wallet.wallet_number}).`,
        'info'
      );
      return;
    }

    openConfirm(
      'Create Employee Wallet',
      `Create wallet for ${employee.first_name} ${employee.last_name}?`,
      async () => {
        try {
          await axios.post(
            `/api/hr/employees/${employee.id}/wallet`,
            {},
            {
              headers: { Authorization: `Bearer ${token}` },
            }
          );
          await fetchEmployees(token);
          showNotice('Success', `Wallet created successfully for ${employee.first_name} ${employee.last_name}.`, 'success');
          closeConfirm();
        } catch (error: unknown) {
          const backendMessage =
            (error as { response?: { data?: { message?: string } } })?.response?.data?.message
            || 'Failed to create employee wallet.';
          showNotice('Error', backendMessage, 'error');
        }
      }
    );
  };

  const openProfile = async (employee: Employee) => {
    try {
      setProfileLoading(true);
      setShowProfileModal(true);
      const response = await axios.get(`/api/hr/employees/${employee.id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setProfileEmployee({
        ...(response.data as EmployeeFull),
        employee_nic: response.data?.employee_nic ?? response.data?.nic_passport ?? '',
        phone: response.data?.phone ?? response.data?.mobile ?? '',
        hire_date: response.data?.hire_date ?? response.data?.join_date ?? '',
      });
      setActiveEmployee(employee);
    } catch (error) {
      console.error('Error loading employee profile:', error);
      showNotice('Error', 'Failed to load employee profile', 'error');
      setShowProfileModal(false);
    } finally {
      setProfileLoading(false);
    }
  };

  const addLeaveBalance = () => {
    if (!selectedLeaveType || !leaveDays) return;

    const leaveType = leaveTypes.find(lt => lt.id.toString() === selectedLeaveType);
    if (!leaveType) return;

    const days = parseFloat(leaveDays);
    if (Number.isNaN(days) || days <= 0) return;

    const alreadyAdded = employeeLeaveBalances.some((item) => item.leave_type_id === leaveType.id);
    if (alreadyAdded) return;

    const newBalance: EmployeeLeaveBalance = {
      leave_type_id: leaveType.id,
      leave_type_name: leaveType.name,
      days,
      paid: leavePaid === 'yes',
      approval: leaveApproval,
    };

    setEmployeeLeaveBalances([...employeeLeaveBalances, newBalance]);
    setSelectedLeaveType('');
    setLeaveDays('');
    setLeavePaid('yes');
    setLeaveApproval('manager');
  };

  const removeLeaveBalance = (index: number) => {
    setEmployeeLeaveBalances(employeeLeaveBalances.filter((_, i) => i !== index));
  };

  const markAttendance = async (
    employee: Employee,
    status: 'present' | 'absent' | 'late' | 'half_day'
  ) => {
    if (!token) return;
    try {
      await axios.post(
        '/api/hr/attendance/mark',
        { employee_id: employee.id, status },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      showNotice('Success', `Marked ${status} for ${employee.first_name} ${employee.last_name}`, 'success');
    } catch (error: any) {
      console.error('Error marking attendance:', error);
      if (error.response?.status === 409) {
        // Attendance already marked for today
        const existingRecord = error.response.data?.existing_record;
        const date = existingRecord?.date || 'today';
        const currentStatus = existingRecord?.status;
        showNotice('Already Marked', `Attendance for ${employee.first_name} ${employee.last_name} is already marked as ${currentStatus} on ${date}`, 'info');
      } else {
        showNotice('Error', 'Failed to mark attendance.', 'error');
      }
    }
  };

  const openDocs = (employee: Employee) => {
    setActiveEmployee(employee);
    setShowDocsModal(true);
    // Fetch documents for this employee
    fetchEmployeeDocuments(employee.id);
  };

  const openEdu = (employee: Employee) => {
    setActiveEmployee(employee);
    setShowEduModal(true);
    // Fetch education for this employee
    fetchEmployeeEducation(employee.id);
  };

  const openExp = (employee: Employee) => {
    setActiveEmployee(employee);
    setShowExpModal(true);
    // Fetch experience for this employee
    fetchEmployeeExperience(employee.id);
  };

  const openAllowances = (employee: Employee) => {
    setActiveEmployee(employee);
    setShowAllowancesModal(true);
    // Fetch allowances and deductions for this employee
    fetchAllowancesDeductions(employee.id);
  };

  const openLeaveManagement = (employee: Employee) => {
    setActiveEmployee(employee);
    setShowLeaveModal(true);
    // Reset leave form fields
    setSelectedLeaveType('');
    setLeaveDays('');
    setLeavePaid('yes');
    setLeaveApproval('manager');
    setEmployeeLeaveBalances([]);
  };

  const getActiveCurrency = () => {
    const branch = branches.find((b) => b.id === activeEmployee?.branch.id);
    return (branch?.currency && branch.currency.trim()) ? branch.currency : 'LKR';
  };

  const fetchEmployeeDocuments = async (employeeId: number) => {
    try {
      const response = await axios.get(`/api/hr/employees/${employeeId}/documents`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setDocuments(response.data || []);
    } catch (error) {
      console.error('Error fetching employee documents:', error);
    }
  };

  const fetchEmployeeEducation = async (employeeId: number) => {
    try {
      const response = await axios.get(`/api/hr/employees/${employeeId}/education`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setEducations(response.data || []);
    } catch (error) {
      console.error('Error fetching employee education:', error);
    }
  };

  const fetchEmployeeExperience = async (employeeId: number) => {
    try {
      const response = await axios.get(`/api/hr/employees/${employeeId}/experience`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setExperiences(response.data || []);
    } catch (error) {
      console.error('Error fetching employee experience:', error);
    }
  };

  const handleAddDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEmployee || !docFile) return;

    const formData = new FormData();
    formData.append('type', docType);
    formData.append('file', docFile);
    if (docNotes) formData.append('notes', docNotes);

    try {
      await axios.post(`/api/hr/employees/${activeEmployee.id}/documents`, formData, {
        headers: { Authorization: `Bearer ${token}` },
      });
      fetchEmployeeDocuments(activeEmployee.id);
      setDocFile(null);
      setDocNotes('');
      showNotice('Success', 'Document added successfully!', 'success');
    } catch (error) {
      console.error('Error adding document:', error);
      showNotice('Error', 'Failed to add document. Please try again.', 'error');
    }
  };

  const handleAddEducation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEmployee) return;

    const educationData = {
      institution: eduInstitution,
      degree: eduDegree || undefined,
      field_of_study: eduField || undefined,
      start_date: eduStart || undefined,
      end_date: eduEnd || undefined,
      grade: eduGrade || undefined,
      description: eduDescription || undefined,
    };

    try {
      await axios.post(`/api/hr/employees/${activeEmployee.id}/education`, educationData, {
        headers: { Authorization: `Bearer ${token}` },
      });
      fetchEmployeeEducation(activeEmployee.id);
      setEduInstitution('');
      setEduDegree('');
      setEduField('');
      setEduStart('');
      setEduEnd('');
      setEduGrade('');
      setEduDescription('');
      showNotice('Success', 'Education added successfully!', 'success');
    } catch (error) {
      console.error('Error adding education:', error);
      showNotice('Error', 'Failed to add education. Please try again.', 'error');
    }
  };

  const handleAddExperience = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEmployee) return;

    const experienceData = {
      company: expCompany,
      role: expRole,
      start_date: expStart || undefined,
      end_date: expCurrent ? undefined : (expEnd || undefined),
      is_current: expCurrent,
      responsibilities: expResp || undefined,
      achievements: expAch || undefined,
    };

    try {
      await axios.post(`/api/hr/employees/${activeEmployee.id}/experience`, experienceData, {
        headers: { Authorization: `Bearer ${token}` },
      });
      fetchEmployeeExperience(activeEmployee.id);
      setExpCompany('');
      setExpRole('');
      setExpStart('');
      setExpEnd('');
      setExpCurrent(false);
      setExpResp('');
      setExpAch('');
      showNotice('Success', 'Experience added successfully!', 'success');
    } catch (error) {
      console.error('Error adding experience:', error);
      showNotice('Error', 'Failed to add experience. Please try again.', 'error');
    }
  };

  const downloadDocument = async (doc: EmployeeDocument) => {
    try {
      const response = await axios.get(`/api/hr/employees/${activeEmployee?.id}/documents/${doc.id}/download`, {
        headers: { Authorization: `Bearer ${token}` },
        responseType: 'blob',
      });

      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', doc.original_name || 'document');
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (error) {
      console.error('Error downloading document:', error);
      showNotice('Error', 'Failed to download document. Please try again.', 'error');
    }
  };

  // Allowances and Deductions functions
  const fetchAllowancesDeductions = async (employeeId: number) => {
    try {
      const response = await axios.get(`/api/hr/employees/${employeeId}/allowances-deductions`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setAllowancesDeductions(response.data);
    } catch (error) {
      console.error('Error fetching allowances and deductions:', error);
    }
  };

  const handleAddAllowanceDeduction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEmployee) return;

    const allowanceDeductionData = {
      employee_id: activeEmployee.id,
      name: allowanceDeductionName,
      amount: parseFloat(allowanceDeductionAmount),
      type: allowanceDeductionType,
      amount_type: allowanceDeductionAmountType,
    };

    try {
      if (editingAllowanceDeduction) {
        await axios.put(`/api/hr/employees/${activeEmployee.id}/allowances-deductions/${editingAllowanceDeduction.id}`, allowanceDeductionData, {
          headers: { Authorization: `Bearer ${token}` },
        });
        showNotice('Success', 'Allowance/Deduction updated successfully!', 'success');
      } else {
        await axios.post(`/api/hr/employees/${activeEmployee.id}/allowances-deductions`, allowanceDeductionData, {
          headers: { Authorization: `Bearer ${token}` },
        });
        showNotice('Success', 'Allowance/Deduction added successfully!', 'success');
      }
      fetchAllowancesDeductions(activeEmployee.id);
      resetAllowanceDeductionForm();
    } catch (error) {
      console.error('Error saving allowance/deduction:', error);
      showNotice('Error', 'Failed to save allowance/deduction. Please try again.', 'error');
    }
  };

  const handleEditAllowanceDeduction = (allowanceDeduction: EmployeeAllowanceDeduction) => {
    setEditingAllowanceDeduction(allowanceDeduction);
    setAllowanceDeductionName(allowanceDeduction.name);
    setAllowanceDeductionAmount(allowanceDeduction.amount.toString());
    setAllowanceDeductionType(allowanceDeduction.type);
    setAllowanceDeductionAmountType(allowanceDeduction.amount_type);
  };

  const handleDeleteAllowanceDeduction = async (allowanceDeduction: EmployeeAllowanceDeduction) => {
    if (!activeEmployee) return;
    try {
      await axios.delete(`/api/hr/employees/${activeEmployee.id}/allowances-deductions/${allowanceDeduction.id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      fetchAllowancesDeductions(activeEmployee.id);
      showNotice('Success', 'Allowance/Deduction deleted successfully!', 'success');
    } catch (error) {
      console.error('Error deleting allowance/deduction:', error);
      showNotice('Error', 'Failed to delete allowance/deduction. Please try again.', 'error');
    }
  };

  const confirmDeleteAllowanceDeduction = (allowanceDeduction: EmployeeAllowanceDeduction) => {
    openConfirm(
      'Delete Allowance/Deduction',
      `Are you sure you want to delete "${allowanceDeduction.name}"?`,
      async () => {
        await handleDeleteAllowanceDeduction(allowanceDeduction);
        closeConfirm();
      }
    );
  };

  const resetAllowanceDeductionForm = () => {
    setAllowanceDeductionName('');
    setAllowanceDeductionAmount('');
    setAllowanceDeductionType('allowance');
    setAllowanceDeductionAmountType('fixed');
    setEditingAllowanceDeduction(null);
  };

  const handleLogout = () => {
    endSession();
    router.push('/');
  };

  if (!token) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <PageSkeleton />
      </div>
    );
  }

  return (
    <div>

      <main className="w-full">
        {/* Hero Section */}
        {isWidgetVisible('hrm-employees-hero-card') && (
          <div className="mb-8 rounded-lg border border-stone-200 bg-white shadow-sm p-6 relative">
            {!widgetControlsLocked && (
              <button
                onClick={() => stageWidgetVisibilityChange('hrm-employees-hero-card', false)}
                className="absolute top-3 right-3 w-8 h-8 rounded-full bg-red-500 text-white hover:bg-red-600 flex items-center justify-center text-sm"
                title="Hide this widget"
              >
                ×
              </button>
            )}
            <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-6 md:gap-8">
              <div>
                <div className="flex items-center space-x-3 mb-4">
                  <div className="w-12 h-12 rounded-xl p-1.5 shrink-0 flex items-center justify-center bg-white ring-1 ring-stone-200 shadow-sm">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/icons/hrm/team.png" alt="" aria-hidden="true" className="h-full w-full object-contain" draggable={false} />
                  </div>
                  <div>
                    {isWidgetVisible('hrm-employees-hero-title') && (
                      <h2 className="text-2xl sm:text-3xl md:text-4xl font-bold text-stone-900">Employee Management</h2>
                    )}
                    {isWidgetVisible('hrm-employees-hero-subtitle') && (
                      <p className="text-sm sm:text-base md:text-lg text-stone-600">Manage your workforce efficiently with comprehensive employee tools</p>
                    )}
                  </div>
                </div>
                {isWidgetVisible('hrm-employees-hero-stats') && (
                  <div className="flex flex-col sm:flex-row gap-4 sm:space-x-6 sm:gap-0 mt-2 sm:mt-4">
                    <div className="text-center">
                      <div className="text-xl sm:text-2xl font-bold text-blue-600">{employees.length}</div>
                      <div className="text-sm text-stone-500">Total Employees</div>
                    </div>
                    <div className="text-center">
                      <div className="text-xl sm:text-2xl font-bold text-green-600">{employees.filter(e => e.status === 'active').length}</div>
                      <div className="text-sm text-stone-500">Active Employees</div>
                    </div>
                    <div className="text-center">
                      <div className="text-xl sm:text-2xl font-bold text-purple-600">{departments.length}</div>
                      <div className="text-sm text-stone-500">Departments</div>
                    </div>
                    <div className="text-center">
                      <div className="text-xl sm:text-2xl font-bold text-emerald-600">{employeesWithWalletCount}</div>
                      <div className="text-sm text-stone-500">Wallets Created</div>
                    </div>
                    <div className="text-center">
                      <div className="text-xl sm:text-2xl font-bold text-cyan-600">
                        {walletCurrency} {totalWalletBalance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </div>
                      <div className="text-sm text-stone-500">Wallet Total Value</div>
                    </div>
                  </div>
                )}
              </div>
              {isWidgetVisible('hrm-employees-hero-add-button') && (
                <div className="md:flex-shrink-0">
                  <button
                    onClick={() => {
                      resetForm();
                      setShowForm(true);
                    }}
                    className="w-full md:w-auto bg-stone-900 hover:bg-stone-700 text-white px-6 py-3 rounded-xl text-sm font-medium transition-all duration-300 transform shadow-lg flex items-center justify-center space-x-2"
                  >
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
                    </svg>
                    <span>Add Employee</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Employee List */}
        {isWidgetVisible('hrm-employees-list-card') && (
        <div className="bg-white shadow-xl rounded-lg border border-stone-200 overflow-visible relative z-0 min-h-[700px] flex flex-col">
          {!widgetControlsLocked && (
            <button
              onClick={() => stageWidgetVisibilityChange('hrm-employees-list-card', false)}
              className="absolute top-3 right-3 w-8 h-8 rounded-full bg-red-500 text-white hover:bg-red-600 flex items-center justify-center text-sm z-10"
              title="Hide this widget"
            >
              ×
            </button>
          )}
          {isWidgetVisible('hrm-employees-list-heading') && (
            <div className="bg-stone-900 p-6">
              <div className="flex items-center space-x-3">
                <div className="w-12 h-12 rounded-xl p-1.5 shrink-0 flex items-center justify-center bg-white ring-1 ring-stone-200 shadow-sm">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/hrm/employee-files.png" alt="" aria-hidden="true" className="h-full w-full object-contain" draggable={false} />
                </div>
                <div>
                  <h3 className="text-xl font-bold text-white">Employee Directory</h3>
                  <p className="text-white/80">View and manage all employee records</p>
                </div>
              </div>
            </div>
          )}

          {isWidgetVisible('hrm-employees-list-filter-controls') && (
          <div className="px-6 py-4 border-b border-stone-200 bg-white">
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-6 gap-3">
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search employee, code, email..."
                className="xl:col-span-2 w-full px-3 py-2 border border-stone-300 rounded-lg text-sm text-stone-900 placeholder-stone-400 focus:ring-2 focus:ring-emerald-600/20 focus:border-stone-500"
              />

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm text-stone-900 focus:ring-2 focus:ring-emerald-600/20 focus:border-stone-500"
              >
                <option value="all">All Status</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="resigned">Resigned</option>
              </select>

              <select
                value={departmentFilter}
                onChange={(e) => setDepartmentFilter(e.target.value)}
                className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm text-stone-900 focus:ring-2 focus:ring-emerald-600/20 focus:border-stone-500"
              >
                <option value="all">All Departments</option>
                {departments.map((department) => (
                  <option key={department.id} value={department.id}>{department.name}</option>
                ))}
              </select>

              <select
                value={designationFilter}
                onChange={(e) => setDesignationFilter(e.target.value)}
                className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm text-stone-900 focus:ring-2 focus:ring-emerald-600/20 focus:border-stone-500"
              >
                <option value="all">All Designations</option>
                {Array.from(new Map(employees.map((employee) => [employee.designation.id, employee.designation])).values()).map((designation) => (
                  <option key={designation.id} value={designation.id}>{designation.name}</option>
                ))}
              </select>

              <div className="flex gap-2">
                <select
                  value={branchFilter}
                  onChange={(e) => setBranchFilter(e.target.value)}
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg text-sm text-stone-900 focus:ring-2 focus:ring-emerald-600/20 focus:border-stone-500"
                >
                  <option value="all">All Branches</option>
                  {branches.map((branch) => (
                    <option key={branch.id} value={branch.id}>{branch.name}</option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm('');
                    setStatusFilter('all');
                    setDepartmentFilter('all');
                    setDesignationFilter('all');
                    setBranchFilter('all');
                  }}
                  className="px-3 py-2 rounded-lg border border-stone-300 text-sm text-stone-700 hover:bg-stone-100 whitespace-nowrap"
                >
                  Reset
                </button>
              </div>
            </div>
          </div>
          )}

          <div className="overflow-x-auto overflow-y-visible flex-1">
            <table className="min-w-full divide-y divide-stone-200">
              {isWidgetVisible('hrm-employees-list-table-headings') && (
              <thead className="bg-stone-50">
                <tr>
                  <th className="px-6 py-4 text-left text-xs font-semibold text-stone-600">
                    Employee Code
                  </th>
                  <th className="px-6 py-4 text-left text-xs font-semibold text-stone-600">
                    Name
                  </th>
                  <th className="px-6 py-4 text-left text-xs font-semibold text-stone-600">
                    NIC
                  </th>
                  <th className="px-6 py-4 text-left text-xs font-semibold text-stone-600">
                    Email
                  </th>
                  <th className="px-6 py-4 text-left text-xs font-semibold text-stone-600">
                    Department
                  </th>
                  <th className="px-6 py-4 text-left text-xs font-semibold text-stone-600">
                    Designation
                  </th>
                  <th className="px-6 py-4 text-left text-xs font-semibold text-stone-600">
                    Branch
                  </th>
                  <th className="px-6 py-4 text-left text-xs font-semibold text-stone-600">
                    Status
                  </th>
                  <th className="px-6 py-4 text-left text-xs font-semibold text-stone-600">
                    Actions
                  </th>
                </tr>
              </thead>
              )}
              <tbody className="bg-white divide-y divide-stone-200">
                {paginatedEmployees.map((employee) => (
                  <tr key={employee.id} className="hover:bg-stone-50 transition-colors duration-200">
                    <td className="px-6 py-4 whitespace-nowrap text-sm font-semibold text-stone-900">
                      {employee.employee_code}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-stone-900">
                      {employee.first_name} {employee.last_name}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-stone-900">
                      {employee.employee_nic || '-'}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-stone-900">
                      {employee.email}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-stone-900">
                      {employee.department.name}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-stone-900">
                      {employee.designation.name}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-stone-900">
                      {employee.branch.name}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className={`inline-flex px-3 py-1 text-xs font-semibold rounded-full ${
                        employee.status === 'active'
                          ? 'bg-green-100 text-green-800'
                          : 'bg-red-100 text-red-800'
                      }`}>
                        {employee.status}
                      </span>
                    </td>
                    <td className={`px-6 py-4 whitespace-nowrap text-sm font-medium relative ${openMenuFor === employee.id ? 'z-[400]' : 'z-20'}`}>
                      {isWidgetVisible('hrm-employees-row-action-buttons') && (
                      <div className="relative" ref={openMenuFor === employee.id ? menuRef : undefined}>
                        <button
                          aria-haspopup="menu"
                          aria-expanded={openMenuFor === employee.id}
                          aria-controls={`row-menu-${employee.id}`}
                          onClick={() => {
                            const willOpen = openMenuFor !== employee.id;
                            setOpenMenuFor(willOpen ? employee.id : null);
                            setOpenAttendanceFor(null);
                          }}
                          className="p-2 rounded-lg text-stone-600 hover:text-stone-900 hover:bg-stone-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                          title="More actions"
                        >
                          <svg className="w-5 h-5" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                            <path d="M6 10a2 2 0 11-4 0 2 2 0 014 0zm6 0a2 2 0 11-4 0 2 2 0 014 0zm6 0a2 2 0 11-4 0 2 2 0 014 0z" />
                          </svg>
                        </button>
                        {openMenuFor === employee.id && (
                          <div
                            id={`row-menu-${employee.id}`}
                            role="menu"
                            tabIndex={-1}
                            className="absolute right-0 mt-2 w-48 rounded-xl border border-stone-200 bg-white opacity-100 shadow-xl ring-1 ring-stone-200 py-1 z-[300]"
                          >
                            <button role="menuitem" onClick={() => { openProfile(employee); setOpenMenuFor(null); }} className="w-full flex items-center gap-2 px-3 py-2 text-left text-stone-700 hover:bg-stone-50">
                              <span className="w-4 h-4">👁️</span>
                              <span>View</span>
                            </button>
                            <button role="menuitem" onClick={() => { setShowHiddenWidgetsPreviewModal(true); setOpenMenuFor(null); }} className="w-full flex items-center gap-2 px-3 py-2 text-left text-indigo-700 hover:bg-indigo-50">
                              <span className="w-4 h-4">🧩</span>
                              <span>View Hidden Widget</span>
                            </button>
                            <button role="menuitem" onClick={() => { handleEdit(employee); setOpenMenuFor(null); }} className="w-full flex items-center gap-2 px-3 py-2 text-left text-stone-700 hover:bg-stone-50">
                              <span className="w-4 h-4">✏️</span>
                              <span>Edit</span>
                            </button>
                            <button role="menuitem" onClick={() => { openEdu(employee); setOpenMenuFor(null); }} className="w-full flex items-center gap-2 px-3 py-2 text-left text-stone-700 hover:bg-stone-50">
                              <span className="w-4 h-4">🎓</span>
                              <span>Education</span>
                            </button>
                            <button role="menuitem" onClick={() => { openExp(employee); setOpenMenuFor(null); }} className="w-full flex items-center gap-2 px-3 py-2 text-left text-stone-700 hover:bg-stone-50">
                              <span className="w-4 h-4">💼</span>
                              <span>Experience</span>
                            </button>
                            <button role="menuitem" onClick={() => { openDocs(employee); setOpenMenuFor(null); }} className="w-full flex items-center gap-2 px-3 py-2 text-left text-stone-700 hover:bg-stone-50">
                              <span className="w-4 h-4">📄</span>
                              <span>Documents</span>
                            </button>
                            <button role="menuitem" onClick={() => { openAllowances(employee); setOpenMenuFor(null); }} className="w-full flex items-center gap-2 px-3 py-2 text-left text-stone-700 hover:bg-stone-50">
                              <span className="w-4 h-4">💲</span>
                              <span>Allowances</span>
                            </button>
                            <button
                              role="menuitem"
                              onClick={() => { confirmCreateWallet(employee); setOpenMenuFor(null); }}
                              disabled={!!employee.wallet?.id}
                              className={`w-full flex items-center gap-2 px-3 py-2 text-left ${
                                employee.wallet?.id
                                  ? 'text-emerald-600 bg-emerald-50 cursor-not-allowed'
                                  : 'text-stone-700 hover:bg-stone-50'
                              }`}
                            >
                              <span className="w-4 h-4">👛</span>
                              <span>{employee.wallet?.id ? 'Wallet Created' : 'Create Wallet'}</span>
                            </button>
                            <button role="menuitem" onClick={() => { openLeaveManagement(employee); setOpenMenuFor(null); }} className="w-full flex items-center gap-2 px-3 py-2 text-left text-stone-700 hover:bg-stone-50">
                              <span className="w-4 h-4">📅</span>
                              <span>Leave Management</span>
                            </button>
                            <button role="menuitem" onClick={() => { openResetPassword(employee); setOpenMenuFor(null); }} className="w-full flex items-center gap-2 px-3 py-2 text-left text-stone-700 hover:bg-stone-50">
                              <span className="w-4 h-4">🔑</span>
                              <span>Reset Password</span>
                            </button>
                            {employee.status === 'active' && (
                              <button role="menuitem" onClick={() => { confirmResignEmployee(employee); setOpenMenuFor(null); }} className="w-full flex items-center gap-2 px-3 py-2 text-left text-amber-700 hover:bg-amber-50">
                                <span className="w-4 h-4">↗</span>
                                <span>Mark Resigned</span>
                              </button>
                            )}
                            <div className="my-1 h-px bg-stone-200" />
                            <div className="relative">
                              <button
                                role="menuitem"
                                onClick={() => setOpenAttendanceFor(openAttendanceFor === employee.id ? null : employee.id)}
                                className="w-full flex items-center justify-between px-3 py-2 text-left text-stone-700 hover:bg-stone-50"
                                aria-haspopup="menu"
                                aria-expanded={openAttendanceFor === employee.id}
                              >
                                <span className="flex items-center gap-2">
                                  <span className="w-4 h-4">🗓️</span>
                                  <span>Attendance</span>
                                </span>
                                <svg className={`w-4 h-4 transform transition ${openAttendanceFor === employee.id ? 'rotate-180' : ''}`} viewBox="0 0 20 20" fill="currentColor"><path d="M6 6l6 4-6 4V6z"/></svg>
                              </button>
                              {openAttendanceFor === employee.id && (
                                <div role="menu" tabIndex={-1} className="absolute right-full top-0 mr-1 w-44 rounded-xl border border-stone-200 bg-white opacity-100 shadow-xl ring-1 ring-stone-200 py-1 z-[310]">
                                  <button role="menuitem" onClick={() => { markAttendance(employee, 'present'); setOpenMenuFor(null); setOpenAttendanceFor(null); }} className="w-full px-3 py-2 text-left text-stone-700 hover:bg-stone-50">Mark Present</button>
                                  <button role="menuitem" onClick={() => { markAttendance(employee, 'absent'); setOpenMenuFor(null); setOpenAttendanceFor(null); }} className="w-full px-3 py-2 text-left text-stone-700 hover:bg-stone-50">Mark Absent</button>
                                </div>
                              )}
                            </div>
                            <div className="my-1 h-px bg-stone-200" />
                            <button role="menuitem" onClick={() => { confirmDeleteEmployee(employee); setOpenMenuFor(null); }} className="w-full flex items-center gap-2 px-3 py-2 text-left text-red-600 hover:bg-red-50">
                              <span className="w-4 h-4">🗑️</span>
                              <span>Delete</span>
                            </button>
                          </div>
                        )}
                      </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {isWidgetVisible('hrm-employees-pagination-controls') && (
          <div className="px-6 py-4 border-t border-stone-200 bg-white flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <p className="text-sm text-stone-600">
              Showing {filteredEmployees.length === 0 ? 0 : startIndex + 1} to {endIndex} of {filteredEmployees.length} employees
              {filteredEmployees.length !== employees.length ? ` (filtered from ${employees.length})` : ''}
            </p>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                disabled={currentPage === 1}
                className="px-3 py-1.5 rounded-md border border-stone-300 text-sm text-stone-700 hover:bg-stone-50 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Previous
              </button>

              <span className="text-sm text-stone-700 px-2">
                Page {currentPage} of {totalPages}
              </span>

              <button
                type="button"
                onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                disabled={currentPage === totalPages}
                className="px-3 py-1.5 rounded-md border border-stone-300 text-sm text-stone-700 hover:bg-stone-50 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Next
              </button>
            </div>
          </div>
          )}
        </div>
        )}
      </main>

      {showHiddenWidgetsPreviewModal && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/50"
            onClick={() => setShowHiddenWidgetsPreviewModal(false)}
          />
          <div className="relative w-full max-w-2xl rounded-lg bg-white shadow-xl border border-stone-200">
            <div className="px-6 py-4 border-b border-stone-100 flex items-center justify-between">
              <div>
                <h3 className="text-lg font-semibold text-stone-900">Hidden Widgets Preview</h3>
                <p className="text-sm text-stone-600">Review widgets currently hidden on Employees page.</p>
              </div>
              <button
                onClick={() => setShowHiddenWidgetsPreviewModal(false)}
                className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm text-stone-700 hover:bg-stone-50"
              >
                Close
              </button>
            </div>
            <div className="px-6 py-4">
              {hiddenEmployeeWidgets.length === 0 ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
                  All widgets are currently visible.
                </div>
              ) : (
                <div className="max-h-[50vh] overflow-auto rounded-xl border border-stone-200 divide-y divide-stone-100">
                  {hiddenEmployeeWidgets.map((item) => (
                    <div key={item.id} className="px-4 py-3 flex items-center justify-between gap-4">
                      <div>
                        <p className="text-sm font-medium text-stone-900">{item.name}</p>
                        <p className="text-xs text-stone-500">{item.id}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="inline-flex rounded-full bg-rose-100 px-2.5 py-1 text-xs font-semibold text-rose-700">
                          Hidden
                        </span>
                        <button
                          type="button"
                          onClick={() => closeHiddenWidgetPreviewItem(item.id, item.name)}
                          className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-white px-2 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-50"
                        >
                          <span>✕</span>
                          <span>Close</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {showSuperAdminConfirmModal && (
        <div className="fixed inset-0 z-[75] flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/50"
            onClick={() => {
              if (!superAdminConfirmLoading) rollbackPendingWidgetChanges();
            }}
          />
          <div className="relative w-full max-w-lg rounded-lg bg-white shadow-xl border border-stone-200">
            <div className="px-6 py-4 border-b border-stone-100">
              <h3 className="text-lg font-semibold text-stone-900">
                {superAdminModalMode === 'apply' && 'Super Admin Confirmation'}
                {superAdminModalMode === 'restore' && 'Restore Hidden Widgets'}
                {superAdminModalMode === 'unlock' && 'Unlock Widget Controls'}
              </h3>
              <p className="mt-1 text-sm text-stone-600">
                {superAdminModalMode === 'apply' && 'Confirm credentials to apply and lock widget controls.'}
                {superAdminModalMode === 'restore' && 'Confirm credentials to list and restore hidden widgets.'}
                {superAdminModalMode === 'unlock' && 'Confirm credentials to unlock widget controls.'}
              </p>
            </div>
            <div className="px-6 py-4 space-y-4">
              <div>
                <label className="block text-sm font-medium text-stone-700 mb-1">Super Admin Email</label>
                <input
                  type="email"
                  value={superAdminEmail}
                  onChange={(e) => setSuperAdminEmail(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm text-stone-900"
                  placeholder="superadmin@company.com"
                  disabled={superAdminConfirmLoading}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-stone-700 mb-1">Super Admin Password</label>
                <input
                  type="password"
                  value={superAdminPassword}
                  onChange={(e) => setSuperAdminPassword(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm text-stone-900"
                  placeholder="Enter password"
                  disabled={superAdminConfirmLoading}
                />
              </div>
              {superAdminModalMode === 'restore' && restoreWidgetListVisible && (
                <div className="max-h-56 overflow-auto rounded-lg border border-stone-200 divide-y divide-stone-100">
                  {employeeWidgetItems.filter((item) => widgetVisibility[item.id] === false).map((item) => (
                    <div key={item.id} className="px-3 py-2 flex items-center justify-between gap-2">
                      <div className="text-sm text-stone-800">{item.name}</div>
                      <button
                        onClick={() => restoreHiddenWidgetOneByOne(item.id)}
                        disabled={restoreWidgetLoadingKey === item.id}
                        className="px-3 py-1.5 rounded-lg border border-emerald-200 text-emerald-700 hover:bg-emerald-50 disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {restoreWidgetLoadingKey === item.id ? 'Restoring...' : 'Restore'}
                      </button>
                    </div>
                  ))}
                  {employeeWidgetItems.filter((item) => widgetVisibility[item.id] === false).length === 0 && (
                    <div className="px-3 py-3 text-sm text-stone-500">All widgets are visible.</div>
                  )}
                </div>
              )}
            </div>
            <div className="px-6 py-4 border-t border-stone-100 flex justify-end gap-3">
              <button
                onClick={rollbackPendingWidgetChanges}
                disabled={superAdminConfirmLoading}
                className="px-4 py-2 rounded-lg border border-stone-300 text-stone-700 hover:bg-stone-50 disabled:opacity-50"
              >
                Cancel
              </button>
              {superAdminModalMode === 'apply' && (
                <button
                  onClick={applyWidgetVisibilityChanges}
                  disabled={superAdminConfirmLoading || !pendingWidgetChanges.length}
                  className="px-4 py-2 rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {superAdminConfirmLoading ? 'Applying...' : 'Confirm & Lock'}
                </button>
              )}
              {superAdminModalMode === 'restore' && !restoreWidgetListVisible && (
                <button
                  onClick={showRestoreWidgetList}
                  disabled={superAdminConfirmLoading}
                  className="px-4 py-2 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  Show Hidden Widgets
                </button>
              )}
              {superAdminModalMode === 'unlock' && (
                <button
                  onClick={unlockWidgetControls}
                  disabled={superAdminConfirmLoading}
                  className="px-4 py-2 rounded-lg bg-stone-900 text-white hover:bg-stone-900 disabled:opacity-50"
                >
                  {superAdminConfirmLoading ? 'Unlocking...' : 'Unlock Widgets'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Employee Form Modal */}
      {showForm && isWidgetVisible('hrm-employees-form-pane') && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="employee-form-title">
          <div className="absolute inset-0 bg-stone-900/50" onClick={() => setShowForm(false)} />
          <div className="relative flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-stone-200 bg-white text-stone-900 shadow-xl">
            {/* Header */}
            <div className="flex items-center justify-between gap-4 border-b border-stone-200 px-6 py-4">
              {isWidgetVisible('hrm-employees-form-heading') ? (
                <div>
                  <h3 id="employee-form-title" className="text-lg font-semibold">
                    {editingEmployee ? `Edit ${editingEmployee.first_name} ${editingEmployee.last_name}` : 'Add new employee'}
                  </h3>
                  <p className="text-sm text-stone-500">
                    Fields marked <span className="text-rose-600">*</span> are required. Everything else can be added later.
                  </p>
                </div>
              ) : (
                <span id="employee-form-title" className="sr-only">Employee form</span>
              )}
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="rounded-md p-1.5 text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700"
                aria-label="Close"
              >
                <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18 18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
              <div className="flex-1 overflow-y-auto px-6">
                {/* 1. Person */}
                <section className={formSection}>
                  <div>
                    <h4 className={formSectionTitle}>Personal details</h4>
                    <p className={formSectionHint}>Who the employee is.</p>
                  </div>
                  <div className="space-y-4">
                    <div className="flex items-center gap-4">
                      <EmployeeAvatar name={`${firstName} ${lastName}`.trim() || 'New employee'} src={photoPreview || editingPhotoUrl} />
                      <div className="min-w-0 flex-1">
                        <label htmlFor="emp-photo" className={formLabel}>
                          Profile picture
                        </label>
                        <input
                          id="emp-photo"
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          onChange={(e) => {
                            const file = e.target.files?.[0] || null;
                            setPhotoError('');
                            if (file && file.size > 4 * 1024 * 1024) {
                              setPhotoError('The picture must be 4 MB or smaller.');
                              e.target.value = '';
                              return;
                            }
                            setPhotoFile(file);
                          }}
                          className="w-full text-sm text-stone-700 file:mr-3 file:rounded-md file:border file:border-stone-300 file:bg-white file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-stone-700 hover:file:bg-stone-50"
                        />
                        <p className="mt-1 text-xs text-stone-500">
                          {photoFile ? `${photoFile.name} will be saved with the employee.` : 'JPG, PNG or WebP, up to 4 MB. A square photo looks best.'}
                        </p>
                        {photoError && <p className="mt-1 text-xs text-rose-700">{photoError}</p>}
                      </div>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <label htmlFor="emp-first-name" className={formLabel}>
                          First name <span className="text-rose-600">*</span>
                        </label>
                        <input id="emp-first-name" type="text" value={firstName} onChange={(e) => setFirstName(e.target.value)} className={formInput} required />
                      </div>
                      <div>
                        <label htmlFor="emp-last-name" className={formLabel}>
                          Last name <span className="text-rose-600">*</span>
                        </label>
                        <input id="emp-last-name" type="text" value={lastName} onChange={(e) => setLastName(e.target.value)} className={formInput} required />
                      </div>
                      <div>
                        <label htmlFor="emp-nic" className={formLabel}>
                          NIC number
                        </label>
                        <input
                          id="emp-nic"
                          type="text"
                          value={employeeNic}
                          onChange={(e) => setEmployeeNic(e.target.value)}
                          className={formInput}
                          placeholder="e.g. 199306701924"
                        />
                      </div>
                      <div>
                        <label htmlFor="emp-dob" className={formLabel}>
                          Date of birth
                        </label>
                        <input id="emp-dob" type="date" value={dateOfBirth} onChange={(e) => setDateOfBirth(e.target.value)} className={formInput} />
                      </div>
                    </div>
                  </div>
                </section>

                {/* 2. Contact and sign-in */}
                <section className={formSection}>
                  <div>
                    <h4 className={formSectionTitle}>Contact and sign-in</h4>
                    <p className={formSectionHint}>The email is also the employee&apos;s username for signing in.</p>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="emp-email" className={formLabel}>
                        Email <span className="text-rose-600">*</span>
                      </label>
                      <input id="emp-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={formInput} required />
                    </div>
                    <div>
                      <label htmlFor="emp-phone" className={formLabel}>
                        Phone
                      </label>
                      <input id="emp-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className={formInput} placeholder="e.g. 0714545225" />
                    </div>
                    {editingEmployee ? (
                      <div className="sm:col-span-2 rounded-md border border-stone-200 bg-stone-50 px-3 py-2 text-sm text-stone-600">
                        To change this employee&apos;s password, use <span className="font-medium text-stone-800">Reset password</span> in the employee list.
                      </div>
                    ) : (
                      <div>
                        <label htmlFor="emp-password" className={formLabel}>
                          Password <span className="text-rose-600">*</span>
                        </label>
                        <div className="relative">
                          <input
                            id="emp-password"
                            type={showPassword ? 'text' : 'password'}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            className={`${formInput} pr-11`}
                            required
                            minLength={8}
                            placeholder="At least 8 characters"
                            autoComplete="new-password"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((prev) => !prev)}
                            className="absolute inset-y-0 right-0 flex items-center px-3 text-stone-500 hover:text-stone-700 focus:outline-none"
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                          >
                            {showPassword ? (
                              <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029M6.223 6.223A9.956 9.956 0 0112 5c4.478 0 8.268 2.943 9.543 7a9.956 9.956 0 01-4.043 5.197M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 3l18 18" />
                              </svg>
                            ) : (
                              <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                              </svg>
                            )}
                          </button>
                        </div>
                      </div>
                    )}
                    <div className="sm:col-span-2">
                      <label htmlFor="emp-address" className={formLabel}>
                        Address
                      </label>
                      <textarea id="emp-address" value={address} onChange={(e) => setAddress(e.target.value)} rows={2} className={formInput} />
                    </div>
                  </div>
                </section>

                {/* 3. Job */}
                <section className={formSection}>
                  <div>
                    <h4 className={formSectionTitle}>Job</h4>
                    <p className={formSectionHint}>Where the employee works and who they report to. Type in a box to search.</p>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="emp-department" className={formLabel}>
                        Department <span className="text-rose-600">*</span>
                      </label>
                      <SearchSelect
                        id="emp-department"
                        value={departmentId}
                        onChange={setDepartmentId}
                        options={departmentOptions}
                        placeholder="Search departments"
                        emptyText="No department matches. Add it on the Departments page."
                        groupByHint
                        required
                      />
                    </div>
                    <div>
                      <label htmlFor="emp-designation" className={formLabel}>
                        Designation <span className="text-rose-600">*</span>
                      </label>
                      <SearchSelect
                        id="emp-designation"
                        value={designationId}
                        onChange={setDesignationId}
                        options={designationOptions}
                        placeholder="Search designations"
                        emptyText="No designation matches. Add it on the Designations page."
                        required
                      />
                      <p className="mt-1 text-xs text-stone-500">Also decides what the employee can open in the system.</p>
                    </div>

                    {/* System role follows the designation. Hidden to avoid confusion, kept for reference. */}
                    <div className="hidden" aria-hidden="true">
                      <label className={formLabel}>System Role (auto from Designation)</label>
                      <input
                        type="text"
                        value={designations.find((d) => d.id.toString() === designationId)?.name || 'Will use Designation as system role'}
                        disabled
                        className={formInput}
                      />
                    </div>

                    <div>
                      <label htmlFor="emp-branch" className={formLabel}>
                        Branch <span className="text-rose-600">*</span>
                      </label>
                      <SearchSelect
                        id="emp-branch"
                        value={branchId}
                        onChange={setBranchId}
                        options={branchOptions}
                        placeholder="Search branches"
                        required
                      />
                    </div>
                    <div>
                      <label htmlFor="emp-reports-to" className={formLabel}>
                        Reports to
                      </label>
                      <SearchSelect
                        id="emp-reports-to"
                        value={reportingPersonId}
                        onChange={setReportingPersonId}
                        options={reportingOptions}
                        placeholder="Search by name or code (optional)"
                        clearable
                      />
                    </div>
                    <div>
                      <label htmlFor="emp-hire-date" className={formLabel}>
                        Hire date <span className="text-rose-600">*</span>
                      </label>
                      <input id="emp-hire-date" type="date" value={hireDate} onChange={(e) => setHireDate(e.target.value)} className={formInput} required />
                    </div>
                    <div>
                      <label htmlFor="emp-status" className={formLabel}>
                        Status
                      </label>
                      <select
                        id="emp-status"
                        value={status}
                        onChange={(e) => setStatus(e.target.value as 'active' | 'inactive' | 'resigned')}
                        className={formInput}
                      >
                        <option value="active">Active</option>
                        <option value="inactive">Inactive</option>
                        <option value="resigned">Resigned</option>
                      </select>
                    </div>
                  </div>
                </section>

                {/* Working time */}
                <section className={formSection}>
                  <div>
                    <h4 className={formSectionTitle}>Working time</h4>
                    <p className={formSectionHint}>
                      When the employee is planned to work: regular hours, a shift, or a rotation between shifts.
                    </p>
                  </div>
                  <WorkScheduleFields value={workSchedule} onChange={setWorkSchedule} labelClass={formLabel} inputClass={formInput} />
                </section>

                {/* 4. Pay */}
                <section className={formSection}>
                  <div>
                    <h4 className={formSectionTitle}>Pay</h4>
                    <p className={formSectionHint}>How the employee is employed and paid.</p>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="emp-type" className={formLabel}>
                        Employment type <span className="text-rose-600">*</span>
                      </label>
                      <select
                        id="emp-type"
                        value={employeeType}
                        onChange={(e) => {
                          const nextEmployeeType = e.target.value as EmployeeType;
                          const nextPaymentOptions = PAYMENT_REQUEST_OPTIONS_BY_EMPLOYEE_TYPE[nextEmployeeType];
                          setEmployeeType(nextEmployeeType);
                          if (!nextPaymentOptions.includes(paymentRequestType)) {
                            setPaymentRequestType(nextPaymentOptions[0]);
                          }
                        }}
                        className={formInput}
                        required
                      >
                        {Object.entries(EMPLOYEE_TYPE_LABELS).map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="emp-payment-type" className={formLabel}>
                        Paid by <span className="text-rose-600">*</span>
                      </label>
                      <select
                        id="emp-payment-type"
                        value={paymentRequestType}
                        onChange={(e) => setPaymentRequestType(e.target.value as PaymentRequestType)}
                        className={formInput}
                        required
                      >
                        {paymentRequestTypeOptions.map((option) => (
                          <option key={option} value={option}>
                            {PAYMENT_REQUEST_TYPE_LABELS[option]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="emp-salary" className={formLabel}>
                        {employeeType === 'daily_wage' ? 'Daily rate (LKR)' : 'Basic salary (LKR)'} <span className="text-rose-600">*</span>
                      </label>
                      <input
                        id="emp-salary"
                        type="number"
                        step="0.01"
                        min="0"
                        value={basicSalary}
                        onChange={(e) => setBasicSalary(e.target.value)}
                        className={formInput}
                        placeholder={employeeType === 'daily_wage' ? 'e.g. 3500.00 per day' : 'e.g. 85000.00 per month'}
                        required
                      />
                    </div>
                    <div className="hidden sm:block" />
                    <div>
                      <label htmlFor="emp-ot" className={formLabel}>
                        Overtime pay per hour (LKR)
                      </label>
                      <input
                        id="emp-ot"
                        type="number"
                        step="0.01"
                        min="0"
                        value={overtimePaymentPerHour}
                        onChange={(e) => setOvertimePaymentPerHour(e.target.value)}
                        className={formInput}
                        placeholder="e.g. 15.00"
                      />
                    </div>
                    <div>
                      <label htmlFor="emp-late" className={formLabel}>
                        Deduction per late hour (LKR)
                      </label>
                      <input
                        id="emp-late"
                        type="number"
                        step="0.01"
                        min="0"
                        value={deductionLateHour}
                        onChange={(e) => setDeductionLateHour(e.target.value)}
                        className={formInput}
                        placeholder="e.g. 5.00"
                      />
                    </div>
                    <div>
                      <label htmlFor="emp-commission-base" className={formLabel}>
                        Commission
                      </label>
                      <select
                        id="emp-commission-base"
                        value={commissionBase}
                        onChange={(e) => {
                          const next = e.target.value as 'company_profit' | 'own_business' | 'none' | '';
                          setCommissionBase(next);
                          if (next === 'none') setCommission('');
                        }}
                        className={formInput}
                      >
                        <option value="">Select Commission Base</option>
                        <option value="none">No Commission</option>
                        <option value="company_profit">Company Profit</option>
                        <option value="own_business">Own Business</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="emp-commission" className={formLabel}>
                        Commission rate (%)
                      </label>
                      <input
                        id="emp-commission"
                        type="number"
                        step="0.01"
                        min="0"
                        max="100"
                        value={commissionBase === 'none' ? '' : commission}
                        onChange={(e) => setCommission(e.target.value)}
                        disabled={commissionBase === 'none'}
                        className={formInput}
                        placeholder={commissionBase === 'none' ? 'No commission' : 'e.g. 5.50'}
                      />
                    </div>
                  </div>
                </section>

                {/* 5. EPF / ETF */}
                <section className={formSection}>
                  <div>
                    <h4 className={formSectionTitle}>EPF and ETF</h4>
                    <p className={formSectionHint}>Contribution rates as a percentage of earnings. Usual rates: EPF 8% / 12%, ETF 3% (employer).</p>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    {[
                      { id: 'emp-epf-ee', label: 'EPF employee (%)', value: epfEmployeeContribution, set: setEpfEmployeeContribution, ph: '8.00' },
                      { id: 'emp-epf-er', label: 'EPF employer (%)', value: epfEmployerContribution, set: setEpfEmployerContribution, ph: '12.00' },
                      { id: 'emp-etf-ee', label: 'ETF employee (%)', value: etfEmployeeContribution, set: setEtfEmployeeContribution, ph: '0.00' },
                      { id: 'emp-etf-er', label: 'ETF employer (%)', value: etfEmployerContribution, set: setEtfEmployerContribution, ph: '3.00' },
                    ].map((f) => (
                      <div key={f.id}>
                        <label htmlFor={f.id} className={formLabel}>
                          {f.label}
                        </label>
                        <input
                          id={f.id}
                          type="number"
                          step="0.01"
                          min="0"
                          max="100"
                          value={f.value}
                          onChange={(e) => f.set(e.target.value)}
                          className={formInput}
                          placeholder={f.ph}
                        />
                      </div>
                    ))}
                  </div>
                </section>

                {/* 6. Tax */}
                <section className={formSection}>
                  <div>
                    <h4 className={formSectionTitle}>Tax (PAYE / APIT)</h4>
                    <p className={formSectionHint}>Monthly income tax deducted from salary.</p>
                  </div>
                  <div className="space-y-4">
                    <div className="grid gap-4 sm:grid-cols-3">
                      <div>
                        <label htmlFor="emp-tin" className={formLabel}>
                          TIN
                        </label>
                        <input id="emp-tin" type="text" value={tin} onChange={(e) => setTin(e.target.value)} className={formInput} placeholder="Tax identification number" />
                      </div>
                      <div>
                        <label htmlFor="emp-epf-no" className={formLabel}>
                          EPF member number
                        </label>
                        <input id="emp-epf-no" type="text" value={epfMemberNumber} onChange={(e) => setEpfMemberNumber(e.target.value)} className={formInput} placeholder="As registered with EPF" />
                      </div>
                      <div>
                        <label htmlFor="emp-tax" className={formLabel}>
                          Deduct PAYE / APIT
                        </label>
                        <select id="emp-tax" value={taxApplicable} onChange={(e) => setTaxApplicable(e.target.value as 'yes' | 'no')} className={formInput}>
                          <option value="no">No</option>
                          <option value="yes">Yes</option>
                        </select>
                      </div>
                      <div>
                        <label htmlFor="emp-relief" className={formLabel}>
                          Tax relief eligible
                        </label>
                        <select id="emp-relief" value={taxReliefEligible} onChange={(e) => setTaxReliefEligible(e.target.value as 'yes' | 'no')} className={formInput}>
                          <option value="no">No</option>
                          <option value="yes">Yes</option>
                        </select>
                      </div>
                    </div>
                    <div className="rounded-md border border-stone-200 bg-stone-50 px-4 py-3">
                      <p className="text-xs font-medium text-stone-500">Monthly estimate</p>
                      <dl className="mt-1 grid grid-cols-3 gap-3 text-sm">
                        <div>
                          <dt className="text-xs text-stone-500">Salary</dt>
                          <dd className="font-semibold tabular-nums">
                            LKR {monthlySalary.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-xs text-stone-500">Top rate</dt>
                          <dd className="font-semibold tabular-nums">{apitPreview.marginalRate.toFixed(2)}%</dd>
                        </div>
                        <div>
                          <dt className="text-xs text-stone-500">Estimated APIT</dt>
                          <dd className="font-semibold tabular-nums">
                            LKR {apitPreview.taxAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </dd>
                        </div>
                      </dl>
                      <p className="mt-2 text-xs text-stone-500">Uses Sri Lanka monthly tax slabs. The final amount is recalculated when saved.</p>
                    </div>
                  </div>
                </section>

                {/* 7. Leave */}
                <section className={formSection}>
                  <div>
                    <h4 className={formSectionTitle}>Leave entitlement</h4>
                    <p className={formSectionHint}>Optional. Starting leave balances for this employee.</p>
                  </div>
                  <div className="space-y-3">
                    <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_90px_100px_130px_auto] sm:items-end">
                      <div>
                        <label htmlFor="emp-leave-type" className={formLabel}>
                          Leave type
                        </label>
                        <select id="emp-leave-type" value={selectedLeaveType} onChange={(e) => setSelectedLeaveType(e.target.value)} className={formInput}>
                          <option value="">Select leave type</option>
                          {leaveTypes
                            .filter((type) => type.is_active)
                            .map((type) => (
                              <option key={type.id} value={type.id}>
                                {type.name} ({type.max_days_per_year} days/year)
                              </option>
                            ))}
                        </select>
                      </div>
                      <div>
                        <label htmlFor="emp-leave-days" className={formLabel}>
                          Days
                        </label>
                        <input
                          id="emp-leave-days"
                          type="number"
                          step="0.5"
                          min="0"
                          value={leaveDays}
                          onChange={(e) => setLeaveDays(e.target.value)}
                          className={formInput}
                          placeholder="12"
                        />
                      </div>
                      <div>
                        <label htmlFor="emp-leave-paid" className={formLabel}>
                          Paid
                        </label>
                        <select id="emp-leave-paid" value={leavePaid} onChange={(e) => setLeavePaid(e.target.value as 'yes' | 'no')} className={formInput}>
                          <option value="yes">Yes</option>
                          <option value="no">No</option>
                        </select>
                      </div>
                      <div>
                        <label htmlFor="emp-leave-approval" className={formLabel}>
                          Approved by
                        </label>
                        <select
                          id="emp-leave-approval"
                          value={leaveApproval}
                          onChange={(e) => setLeaveApproval(e.target.value as 'auto' | 'manager' | 'hr' | 'management')}
                          className={formInput}
                        >
                          <option value="auto">Automatic</option>
                          <option value="manager">Manager</option>
                          <option value="hr">HR</option>
                          <option value="management">Management</option>
                        </select>
                      </div>
                      <button
                        type="button"
                        onClick={addLeaveBalance}
                        disabled={!selectedLeaveType || !leaveDays}
                        className="inline-flex items-center justify-center rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 transition-colors hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Add
                      </button>
                    </div>

                    {employeeLeaveBalances.length > 0 ? (
                      <ul className="divide-y divide-stone-100 rounded-md border border-stone-200">
                        {employeeLeaveBalances.map((balance, index) => (
                          <li key={index} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                            <span className="min-w-0">
                              <span className="font-medium text-stone-900">{balance.leave_type_name}</span>
                              <span className="ml-2 text-stone-500">
                                {balance.days} days · {balance.paid ? 'Paid' : 'Unpaid'} · Approved by {balance.approval === 'auto' ? 'automatic' : balance.approval === 'hr' ? 'HR' : balance.approval}
                              </span>
                            </span>
                            <button
                              type="button"
                              onClick={() => removeLeaveBalance(index)}
                              className="rounded p-1 text-stone-400 transition-colors hover:bg-rose-50 hover:text-rose-600"
                              aria-label={`Remove ${balance.leave_type_name}`}
                            >
                              <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18 18 6M6 6l12 12" />
                              </svg>
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-stone-400">No leave balances added.</p>
                    )}
                  </div>
                </section>
              </div>

              {isWidgetVisible('hrm-employees-form-action-buttons') && (
                <div className="flex items-center justify-end gap-2 border-t border-stone-200 bg-stone-50 px-6 py-3">
                  <button
                    type="button"
                    onClick={() => setShowForm(false)}
                    className="inline-flex items-center justify-center rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 transition-colors hover:bg-stone-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={loading}
                    className="inline-flex items-center justify-center rounded-md bg-stone-900 px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-stone-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {loading ? 'Saving…' : editingEmployee ? 'Save changes' : 'Create employee'}
                  </button>
                </div>
              )}
            </form>
          </div>
        </div>
      )}

      {/* Employee Profile Modal */}
      {showProfileModal && isWidgetVisible('hrm-employees-profile-pane') && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="employee-profile-title">
          <div className="absolute inset-0 bg-stone-900/40" onClick={() => setShowProfileModal(false)} />
          <div className="relative flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-stone-200 bg-white text-stone-900 shadow-xl">
            {/* Header */}
            <div className="flex items-start gap-5 border-b border-stone-200 px-6 py-5">
              {profileEmployee && (
                <EmployeeAvatar
                  name={`${profileEmployee.first_name} ${profileEmployee.last_name}`}
                  src={profilePhotoUrl}
                  onOpen={() => setPhotoZoom(true)}
                />
              )}
              <div className="min-w-0 flex-1 pt-1">
                {isWidgetVisible('hrm-employees-profile-heading') && (
                  <h3 id="employee-profile-title" className="flex flex-wrap items-baseline gap-x-2 text-xl font-semibold">
                    {profileEmployee?.first_name} {profileEmployee?.last_name}
                    <span className="text-sm font-normal text-stone-500">{profileEmployee?.employee_code}</span>
                  </h3>
                )}
                {profileEmployee && (
                  <>
                    <p className="mt-0.5 text-sm text-stone-600">
                      {profileEmployee.designation?.name || 'No designation'} · {profileEmployee.department?.name || 'No department'}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`rounded px-1.5 py-0.5 font-medium capitalize ${
                          profileEmployee.status === 'active'
                            ? 'bg-emerald-50 text-emerald-700'
                            : profileEmployee.status === 'resigned'
                              ? 'bg-rose-50 text-rose-700'
                              : 'bg-stone-100 text-stone-600'
                        }`}
                      >
                        {profileEmployee.status}
                      </span>
                      {profileEmployee.branch?.name && <span className="text-stone-500">{profileEmployee.branch.name}</span>}
                    </div>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => setShowProfileModal(false)}
                className="rounded-md p-1.5 text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700"
                aria-label="Close"
              >
                <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18 18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5">
            {profileLoading ? (
              <div className="flex justify-center py-8">
                <PageSkeleton compact />
              </div>
            ) : profileEmployee ? (
              <div className="space-y-4">
                <ProfileDetails
                  p={profileEmployee}
                  employeeTypeLabel={EMPLOYEE_TYPE_LABELS[(profileEmployee.employee_type || 'full_time') as EmployeeType]}
                  paymentTypeLabel={PAYMENT_REQUEST_TYPE_LABELS[(profileEmployee.payment_request_type || 'monthly_payroll') as PaymentRequestType]}
                  workTime={workScheduleSummary(profileEmployee.work_arrangement, profileEmployee.work_schedule)}
                />
                <AttendanceCalendar employeeId={profileEmployee.id} token={token} joinDate={profileEmployee.hire_date} />

                {/* Education */}
                {profileEmployee.educations && profileEmployee.educations.length > 0 && (
                  <div className="rounded-lg border border-stone-200 p-5">
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-stone-500 mb-3">Education</h4>
                    <div className="space-y-4">
                      {profileEmployee.educations.map((edu) => (
                        <div key={edu.id} className="bg-white rounded-lg p-4 border border-stone-200">
                          <div className="flex justify-between items-start">
                            <div>
                              <h5 className="font-semibold text-stone-900">{edu.institution}</h5>
                              <p className="text-stone-600">{edu.degree} in {edu.field_of_study}</p>
                              <p className="text-sm text-stone-500">
                                {edu.start_date} - {edu.end_date || 'Present'}
                                {edu.grade && ` • Grade: ${edu.grade}`}
                              </p>
                              {edu.description && <p className="text-sm text-stone-700 mt-2">{edu.description}</p>}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Experience */}
                {profileEmployee.experiences && profileEmployee.experiences.length > 0 && (
                  <div className="rounded-lg border border-stone-200 p-5">
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-stone-500 mb-3">Work Experience</h4>
                    <div className="space-y-4">
                      {profileEmployee.experiences.map((exp) => (
                        <div key={exp.id} className="bg-white rounded-lg p-4 border border-stone-200">
                          <div className="flex justify-between items-start">
                            <div>
                              <h5 className="font-semibold text-stone-900">{exp.role} at {exp.company}</h5>
                              <p className="text-sm text-stone-500">
                                {exp.start_date} - {exp.is_current ? 'Present' : (exp.end_date || 'N/A')}
                              </p>
                              {exp.responsibilities && <p className="text-sm text-stone-700 mt-2"><strong>Responsibilities:</strong> {exp.responsibilities}</p>}
                              {exp.achievements && <p className="text-sm text-stone-700 mt-2"><strong>Achievements:</strong> {exp.achievements}</p>}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Documents */}
                {profileEmployee.documents && profileEmployee.documents.length > 0 && (
                  <div className="rounded-lg border border-stone-200 p-5">
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-stone-500 mb-3">Documents</h4>
                    <div className="space-y-2">
                      {profileEmployee.documents.map((doc) => (
                        <div key={doc.id} className="flex items-center justify-between bg-white rounded-lg p-3 border border-stone-200">
                          <div>
                            <span className="font-medium text-stone-900">{doc.original_name || doc.type}</span>
                            <span className="text-sm text-stone-500 ml-2">({doc.type})</span>
                            {doc.notes && <p className="text-sm text-stone-600">{doc.notes}</p>}
                          </div>
                          <button
                            onClick={() => downloadDocument(doc)}
                            className="text-stone-700 underline underline-offset-2 hover:text-emerald-700 text-sm font-medium"
                          >
                            Download
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="text-center py-8 text-stone-500">Failed to load employee profile</div>
            )}
            </div>
          </div>
          {photoZoom && profilePhotoUrl && profileEmployee && (
            <PhotoLightbox
              src={profilePhotoUrl}
              name={`${profileEmployee.first_name} ${profileEmployee.last_name}`}
              onClose={() => setPhotoZoom(false)}
            />
          )}
        </div>
      )}

      {/* Documents Modal */}
      {showDocsModal && activeEmployee && isWidgetVisible('hrm-employees-documents-pane') && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/40" onClick={() => setShowDocsModal(false)} />
          <div className="relative bg-white rounded-lg shadow-xl w-full max-w-2xl p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-6">
              {isWidgetVisible('hrm-employees-documents-heading') && (
                <h3 className="text-xl font-bold text-stone-900">Documents - {activeEmployee.first_name} {activeEmployee.last_name}</h3>
              )}
              <button onClick={() => setShowDocsModal(false)} className="absolute top-4 right-4 bg-rose-600 text-white p-2 rounded-full shadow-lg transform transition-all duration-200 hover:bg-rose-700">✕</button>
            </div>

            <div className="space-y-6">
              {/* Add Document Form */}
              <div className="bg-stone-50 rounded-xl p-4">
                <h4 className="text-lg font-semibold text-stone-900 mb-4">Add New Document</h4>
                <form onSubmit={handleAddDocument} className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-stone-700 mb-2">Document Type</label>
                    <select
                      value={docType}
                      onChange={(e) => setDocType(e.target.value)}
                      className="w-full px-4 py-3 border border-stone-300 rounded-md focus:ring-2 focus:ring-emerald-600/20 focus:border-stone-500 transition-all duration-200 text-stone-900 bg-white"
                      required
                    >
                      <option value="cv">CV/Resume</option>
                      <option value="certificate">Certificate</option>
                      <option value="contract">Contract</option>
                      <option value="id">ID Document</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-stone-700 mb-2">File</label>
                    <input
                      type="file"
                      onChange={(e) => setDocFile(e.target.files?.[0] || null)}
                      className="w-full px-4 py-3 border border-stone-300 rounded-md focus:ring-2 focus:ring-emerald-600/20 focus:border-stone-500 transition-all duration-200 text-stone-900"
                      accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-stone-700 mb-2">Notes (Optional)</label>
                    <textarea
                      value={docNotes}
                      onChange={(e) => setDocNotes(e.target.value)}
                      className="w-full px-4 py-3 border border-stone-300 rounded-md focus:ring-2 focus:ring-emerald-600/20 focus:border-stone-500 transition-all duration-200 text-stone-900"
                      rows={3}
                      placeholder="Additional notes about this document"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full bg-stone-900 hover:bg-stone-700 text-white px-6 py-3 rounded-xl font-medium transition-all duration-300 transform shadow-lg"
                  >
                    Upload Document
                  </button>
                </form>
              </div>

              {/* Documents List */}
              <div>
                <h4 className="text-lg font-semibold text-stone-900 mb-4">Existing Documents</h4>
                {documents.length > 0 ? (
                  <div className="space-y-2">
                    {documents.map((doc) => (
                      <div key={doc.id} className="flex items-center justify-between bg-stone-50 rounded-lg p-3">
                        <div>
                          <span className="font-medium text-stone-900">{doc.original_name || doc.type}</span>
                          <span className="text-sm text-stone-500 ml-2">({doc.type})</span>
                          {doc.notes && <p className="text-sm text-stone-600">{doc.notes}</p>}
                        </div>
                        <button
                          onClick={() => downloadDocument(doc)}
                          className="text-teal-600 hover:text-teal-800 text-sm font-medium"
                        >
                          Download
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-stone-500 text-center py-4">No documents uploaded yet</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Education Modal */}
      {showEduModal && activeEmployee && isWidgetVisible('hrm-employees-education-pane') && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/40" onClick={() => setShowEduModal(false)} />
          <div className="relative bg-white rounded-lg shadow-xl w-full max-w-2xl p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-6">
              {isWidgetVisible('hrm-employees-education-heading') && (
                <h3 className="text-xl font-bold text-stone-900">Education - {activeEmployee.first_name} {activeEmployee.last_name}</h3>
              )}
              <button onClick={() => setShowEduModal(false)} className="absolute top-4 right-4 bg-rose-600 text-white p-2 rounded-full shadow-lg transform transition-all duration-200 hover:bg-rose-700">✕</button>
            </div>

            <div className="space-y-6">
              {/* Add Education Form */}
              <div className="bg-stone-50 rounded-xl p-4">
                <h4 className="text-lg font-semibold text-stone-900 mb-4">Add Education</h4>
                <form onSubmit={handleAddEducation} className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-stone-700 mb-2">Institution *</label>
                    <input
                      type="text"
                      value={eduInstitution}
                      onChange={(e) => setEduInstitution(e.target.value)}
                      className="w-full px-4 py-3 border border-stone-300 rounded-md focus:ring-2 focus:ring-emerald-600/20 focus:border-stone-500 transition-all duration-200 text-stone-900"
                      required
                    />
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-stone-700 mb-2">Degree</label>
                      <input
                        type="text"
                        value={eduDegree}
                        onChange={(e) => setEduDegree(e.target.value)}
                        className="w-full px-4 py-3 border border-stone-300 rounded-md focus:ring-2 focus:ring-emerald-600/20 focus:border-stone-500 transition-all duration-200 text-stone-900"
                        placeholder="e.g., Bachelor's, Master's"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-stone-700 mb-2">Field of Study</label>
                      <input
                        type="text"
                        value={eduField}
                        onChange={(e) => setEduField(e.target.value)}
                        className="w-full px-4 py-3 border border-stone-300 rounded-md focus:ring-2 focus:ring-emerald-600/20 focus:border-stone-500 transition-all duration-200 text-stone-900"
                        placeholder="e.g., Computer Science"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-stone-700 mb-2">Start Date</label>
                      <input
                        type="date"
                        value={eduStart}
                        onChange={(e) => setEduStart(e.target.value)}
                        className="w-full px-4 py-3 border border-stone-300 rounded-md focus:ring-2 focus:ring-emerald-600/20 focus:border-stone-500 transition-all duration-200 text-stone-900"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-stone-700 mb-2">End Date</label>
                      <input
                        type="date"
                        value={eduEnd}
                        onChange={(e) => setEduEnd(e.target.value)}
                        className="w-full px-4 py-3 border border-stone-300 rounded-md focus:ring-2 focus:ring-emerald-600/20 focus:border-stone-500 transition-all duration-200 text-stone-900"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-stone-700 mb-2">Grade/GPA</label>
                    <input
                      type="text"
                      value={eduGrade}
                      onChange={(e) => setEduGrade(e.target.value)}
                      className="w-full px-4 py-3 border border-stone-300 rounded-md focus:ring-2 focus:ring-emerald-600/20 focus:border-stone-500 transition-all duration-200 text-stone-900"
                      placeholder="e.g., 3.8 GPA, First Class"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-stone-700 mb-2">Description</label>
                    <textarea
                      value={eduDescription}
                      onChange={(e) => setEduDescription(e.target.value)}
                      className="w-full px-4 py-3 border border-stone-300 rounded-md focus:ring-2 focus:ring-emerald-600/20 focus:border-stone-500 transition-all duration-200 text-stone-900"
                      rows={3}
                      placeholder="Additional details about this education"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full bg-stone-900 hover:bg-stone-700 text-white px-6 py-3 rounded-xl font-medium transition-all duration-300 transform shadow-lg"
                  >
                    Add Education
                  </button>
                </form>
              </div>

              {/* Education List */}
              <div>
                <h4 className="text-lg font-semibold text-stone-900 mb-4">Education History</h4>
                {educations.length > 0 ? (
                  <div className="space-y-3">
                    {educations.map((edu) => (
                      <div key={edu.id} className="bg-purple-50 rounded-lg p-4 border border-purple-200">
                        <h5 className="font-semibold text-stone-900">{edu.institution}</h5>
                        <p className="text-stone-600">{edu.degree} in {edu.field_of_study}</p>
                        <p className="text-sm text-stone-500">
                          {edu.start_date} - {edu.end_date || 'Present'}
                          {edu.grade && ` • Grade: ${edu.grade}`}
                        </p>
                        {edu.description && <p className="text-sm text-stone-700 mt-2">{edu.description}</p>}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-stone-500 text-center py-4">No education records added yet</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Experience Modal */}
      {showExpModal && activeEmployee && isWidgetVisible('hrm-employees-experience-pane') && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/40" onClick={() => setShowExpModal(false)} />
          <div className="relative bg-white rounded-lg shadow-xl w-full max-w-2xl p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-6">
              {isWidgetVisible('hrm-employees-experience-heading') && (
                <h3 className="text-xl font-bold text-stone-900">Experience - {activeEmployee.first_name} {activeEmployee.last_name}</h3>
              )}
              <button onClick={() => setShowExpModal(false)} className="absolute top-4 right-4 bg-rose-600 text-white p-2 rounded-full shadow-lg transform transition-all duration-200 hover:bg-rose-700">✕</button>
            </div>

            <div className="space-y-6">
              {/* Add Experience Form */}
              <div className="bg-stone-50 rounded-xl p-4">
                <h4 className="text-lg font-semibold text-stone-900 mb-4">Add Work Experience</h4>
                <form onSubmit={handleAddExperience} className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-stone-700 mb-2">Company *</label>
                      <input
                        type="text"
                        value={expCompany}
                        onChange={(e) => setExpCompany(e.target.value)}
                        className="w-full px-4 py-3 border border-stone-300 rounded-md focus:ring-2 focus:ring-emerald-600/20 focus:border-stone-500 transition-all duration-200 text-stone-900"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-stone-700 mb-2">Role/Position *</label>
                      <input
                        type="text"
                        value={expRole}
                        onChange={(e) => setExpRole(e.target.value)}
                        className="w-full px-4 py-3 border border-stone-300 rounded-md focus:ring-2 focus:ring-emerald-600/20 focus:border-stone-500 transition-all duration-200 text-stone-900"
                        required
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-stone-700 mb-2">Start Date</label>
                      <input
                        type="date"
                        value={expStart}
                        onChange={(e) => setExpStart(e.target.value)}
                        className="w-full px-4 py-3 border border-stone-300 rounded-md focus:ring-2 focus:ring-emerald-600/20 focus:border-stone-500 transition-all duration-200 text-stone-900"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-stone-700 mb-2">End Date</label>
                      <input
                        type="date"
                        value={expEnd}
                        onChange={(e) => setExpEnd(e.target.value)}
                        className="w-full px-4 py-3 border border-stone-300 rounded-md focus:ring-2 focus:ring-emerald-600/20 focus:border-stone-500 transition-all duration-200 text-stone-900"
                        disabled={expCurrent}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="flex items-center">
                      <input
                        type="checkbox"
                        checked={expCurrent}
                        onChange={(e) => setExpCurrent(e.target.checked)}
                        className="rounded border-stone-300 text-blue-600 focus:ring-blue-500"
                      />
                      <span className="ml-2 text-sm font-medium text-stone-700">Currently working here</span>
                    </label>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-stone-700 mb-2">Responsibilities</label>
                    <textarea
                      value={expResp}
                      onChange={(e) => setExpResp(e.target.value)}
                      className="w-full px-4 py-3 border border-stone-300 rounded-md focus:ring-2 focus:ring-emerald-600/20 focus:border-stone-500 transition-all duration-200 text-stone-900"
                      rows={3}
                      placeholder="Describe your key responsibilities"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-stone-700 mb-2">Achievements</label>
                    <textarea
                      value={expAch}
                      onChange={(e) => setExpAch(e.target.value)}
                      className="w-full px-4 py-3 border border-stone-300 rounded-md focus:ring-2 focus:ring-emerald-600/20 focus:border-stone-500 transition-all duration-200 text-stone-900"
                      rows={3}
                      placeholder="Describe your key achievements"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full bg-stone-900 hover:bg-stone-700 text-white px-6 py-3 rounded-xl font-medium transition-all duration-300 transform shadow-lg"
                  >
                    Add Experience
                  </button>
                </form>
              </div>

              {/* Experience List */}
              <div>
                <h4 className="text-lg font-semibold text-stone-900 mb-4">Work Experience</h4>
                {experiences.length > 0 ? (
                  <div className="space-y-3">
                    {experiences.map((exp) => (
                      <div key={exp.id} className="bg-indigo-50 rounded-lg p-4 border border-indigo-200">
                        <h5 className="font-semibold text-stone-900">{exp.role} at {exp.company}</h5>
                        <p className="text-sm text-stone-500">
                          {exp.start_date} - {exp.is_current ? 'Present' : (exp.end_date || 'N/A')}
                        </p>
                        {exp.responsibilities && <p className="text-sm text-stone-700 mt-2"><strong>Responsibilities:</strong> {exp.responsibilities}</p>}
                        {exp.achievements && <p className="text-sm text-stone-700 mt-2"><strong>Achievements:</strong> {exp.achievements}</p>}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-stone-500 text-center py-4">No work experience added yet</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Allowances and Deductions Modal */}
      {showAllowancesModal && activeEmployee && isWidgetVisible('hrm-employees-allowances-pane') && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/40" onClick={() => setShowAllowancesModal(false)} />
          <div className="relative bg-white rounded-lg shadow-xl w-full max-w-4xl p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-6">
              {isWidgetVisible('hrm-employees-allowances-heading') && (
                <h3 className="text-xl font-bold text-stone-900">Allowances & Deductions - {activeEmployee.first_name} {activeEmployee.last_name}</h3>
              )}
              <button onClick={() => setShowAllowancesModal(false)} className="absolute top-4 right-4 bg-rose-600 text-white p-2 rounded-full shadow-lg transform transition-all duration-200 hover:bg-rose-700">✕</button>
            </div>

            <div className="space-y-6">
              {/* Add/Edit Form */}
              <div className="bg-stone-50 rounded-xl p-4">
                <h4 className="text-lg font-semibold text-stone-900 mb-4">
                  {editingAllowanceDeduction ? 'Edit' : 'Add'} Allowance/Deduction
                </h4>
                <form onSubmit={handleAddAllowanceDeduction} className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-stone-700 mb-2">Name *</label>
                      <input
                        type="text"
                        value={allowanceDeductionName}
                        onChange={(e) => setAllowanceDeductionName(e.target.value)}
                        className="w-full px-4 py-3 border border-stone-300 rounded-md focus:ring-2 focus:ring-emerald-600/20 focus:border-stone-500 transition-all duration-200 text-stone-900"
                        placeholder="e.g., TAX, Medical Allowance"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-stone-700 mb-2">Amount *</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={allowanceDeductionAmount}
                        onChange={(e) => setAllowanceDeductionAmount(e.target.value)}
                        className="w-full px-4 py-3 border border-stone-300 rounded-md focus:ring-2 focus:ring-emerald-600/20 focus:border-stone-500 transition-all duration-200 text-stone-900"
                        placeholder="0.00"
                        required
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-stone-700 mb-2">Type *</label>
                      <select
                        value={allowanceDeductionType}
                        onChange={(e) => setAllowanceDeductionType(e.target.value as 'allowance' | 'deduction')}
                        className="w-full px-4 py-3 border border-stone-300 rounded-md focus:ring-2 focus:ring-emerald-600/20 focus:border-stone-500 transition-all duration-200 text-stone-900"
                        required
                      >
                        <option value="allowance">Allowance</option>
                        <option value="deduction">Deduction</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-stone-700 mb-2">Amount Type *</label>
                      <select
                        value={allowanceDeductionAmountType}
                        onChange={(e) => setAllowanceDeductionAmountType(e.target.value as 'fixed' | 'percentage')}
                        className="w-full px-4 py-3 border border-stone-300 rounded-md focus:ring-2 focus:ring-emerald-600/20 focus:border-stone-500 transition-all duration-200 text-stone-900"
                        required
                      >
                        <option value="fixed">Fixed Amount</option>
                        <option value="percentage">Percentage</option>
                      </select>
                    </div>
                  </div>
                  <div className="flex justify-end space-x-3">
                    {editingAllowanceDeduction && (
                      <button
                        type="button"
                        onClick={resetAllowanceDeductionForm}
                        className="px-6 py-3 bg-stone-500 text-white rounded-xl font-medium transition-all duration-300 transform shadow-lg"
                      >
                        Cancel
                      </button>
                    )}
                    <button
                      type="submit"
                      className="px-6 py-3 bg-stone-900 hover:bg-stone-700 text-white rounded-xl font-medium transition-all duration-300 transform shadow-lg"
                    >
                      {editingAllowanceDeduction ? 'Update' : 'Add'}
                    </button>
                  </div>
                </form>
              </div>

              {/* List of Allowances and Deductions */}
              <div>
                <h4 className="text-lg font-semibold text-stone-900 mb-4">Current Allowances & Deductions</h4>
                <div className="space-y-3">
                  {allowancesDeductions.length === 0 ? (
                    <p className="text-stone-500 text-center py-4">No allowances or deductions added yet</p>
                  ) : (
                    allowancesDeductions.map((item) => (
                      <div key={item.id} className="flex items-center justify-between bg-stone-50 rounded-lg p-4 border border-stone-200">
                        <div className="flex-1">
                          <div className="flex items-center space-x-3">
                            <span className="font-medium text-stone-900">{item.name}</span>
                            <span className={`px-2 py-1 text-xs rounded-full ${
                              item.type === 'allowance'
                                ? 'bg-green-100 text-green-800'
                                : 'bg-red-100 text-red-800'
                            }`}>
                              {item.type}
                            </span>
                            <span className={`px-2 py-1 text-xs rounded-full ${
                              item.amount_type === 'fixed'
                                ? 'bg-blue-100 text-blue-800'
                                : 'bg-purple-100 text-purple-800'
                            }`}>
                              {item.amount_type}
                            </span>
                          </div>
                          <div className="text-sm text-stone-600 mt-1">
                            Amount: {item.amount_type === 'percentage'
                              ? `${item.amount}%`
                              : `${getActiveCurrency()} ${item.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                          </div>
                        </div>
                        <div className="flex items-center space-x-2">
                          <button
                            onClick={() => handleEditAllowanceDeduction(item)}
                            className="p-2 text-blue-600 hover:text-blue-800 hover:bg-blue-50 rounded-lg transition-colors duration-200"
                            title="Edit"
                          >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                            </svg>
                          </button>
                          <button
                            onClick={() => confirmDeleteAllowanceDeduction(item)}
                            className="p-2 text-red-600 hover:text-red-800 hover:bg-red-50 rounded-lg transition-colors duration-200"
                            title="Delete"
                          >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                            </svg>
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Leave Management Modal */}
      {showLeaveModal && activeEmployee && isWidgetVisible('hrm-employees-leave-pane') && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/40" onClick={() => setShowLeaveModal(false)} />
          <div className="relative bg-white rounded-lg shadow-xl w-full max-w-4xl p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 rounded-xl p-1 shrink-0 flex items-center justify-center bg-white ring-1 ring-stone-200 shadow-sm">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/hrm/attendance-calendar.png" alt="" aria-hidden="true" className="h-full w-full object-contain" draggable={false} />
                </div>
                <div>
                  {isWidgetVisible('hrm-employees-leave-heading') && (
                    <h3 className="text-xl font-bold text-stone-900">Leave Management</h3>
                  )}
                  <p className="text-sm text-stone-600">{activeEmployee.first_name} {activeEmployee.last_name} ({activeEmployee.employee_code})</p>
                </div>
              </div>
              <button onClick={() => setShowLeaveModal(false)} className="absolute top-4 right-4 bg-rose-600 text-white p-2 rounded-full shadow-lg transform transition-all duration-200 hover:bg-rose-700">✕</button>
            </div>

            <div className="space-y-6">
              {/* Add Leave Balance Form */}
              <div className="bg-stone-50 rounded-xl p-6">
                <h4 className="text-lg font-semibold text-stone-900 mb-4">Add Leave Balance</h4>
                <div className="flex flex-col sm:flex-row gap-4 items-end">
                  {/* Leave Type - Medium width */}
                  <div className="flex-1 min-w-0">
                    <label className="block text-sm font-medium text-stone-700 mb-2">
                      Leave Type
                    </label>
                    <select
                      value={selectedLeaveType}
                      onChange={(e) => setSelectedLeaveType(e.target.value)}
                      className="w-full px-3 py-2.5 border border-stone-300 rounded-lg focus:ring-2 focus:ring-emerald-600/20 focus:border-stone-500 transition-colors duration-200 text-stone-900 bg-white"
                    >
                      <option value="">Select leave type</option>
                      {leaveTypes.filter(type => type.is_active).map((type) => (
                        <option key={type.id} value={type.id}>
                          {type.name} ({type.max_days_per_year} days/year)
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Days - Small width */}
                  <div className="w-full sm:w-28">
                    <label className="block text-sm font-medium text-stone-700 mb-2">
                      Days
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={leaveDays}
                      onChange={(e) => setLeaveDays(e.target.value)}
                      className="w-full px-3 py-2.5 border border-stone-300 rounded-lg focus:ring-2 focus:ring-emerald-600/20 focus:border-stone-500 transition-colors duration-200 text-stone-900 bg-white placeholder-stone-400"
                      placeholder="12"
                    />
                  </div>

                  {/* Paid - Small width */}
                  <div className="w-full sm:w-32">
                    <label className="block text-sm font-medium text-stone-700 mb-2">
                      Paid
                    </label>
                    <select
                      value={leavePaid}
                      onChange={(e) => setLeavePaid(e.target.value as 'yes' | 'no')}
                      className="w-full px-3 py-2.5 border border-stone-300 rounded-lg focus:ring-2 focus:ring-emerald-600/20 focus:border-stone-500 transition-colors duration-200 text-stone-900 bg-white"
                    >
                      <option value="yes">Yes</option>
                      <option value="no">No</option>
                    </select>
                  </div>

                  {/* Approval - Medium width */}
                  <div className="w-full sm:w-40">
                    <label className="block text-sm font-medium text-stone-700 mb-2">
                      Approval
                    </label>
                    <select
                      value={leaveApproval}
                      onChange={(e) => setLeaveApproval(e.target.value as 'auto' | 'manager' | 'hr' | 'management')}
                      className="w-full px-3 py-2.5 border border-stone-300 rounded-lg focus:ring-2 focus:ring-emerald-600/20 focus:border-stone-500 transition-colors duration-200 text-stone-900 bg-white"
                    >
                      <option value="auto">Auto</option>
                      <option value="manager">Manager</option>
                      <option value="hr">HR</option>
                      <option value="management">Management</option>
                    </select>
                  </div>

                  {/* Add Balance Button - Compact but prominent */}
                  <div className="w-full sm:w-auto">
                    <button
                      type="button"
                      onClick={addLeaveBalance}
                      disabled={!selectedLeaveType || !leaveDays}
                      className="w-full sm:w-auto px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-stone-300 disabled:cursor-not-allowed text-white text-sm font-medium rounded-lg transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2"
                    >
                      Add Leave
                    </button>
                  </div>
                </div>
              </div>

              {/* Leave Balances List */}
              {employeeLeaveBalances.length > 0 && (
                <div>
                  <h4 className="text-lg font-semibold text-stone-900 mb-4">Configured Leave Balances</h4>
                  <div className="space-y-3">
                    {employeeLeaveBalances.map((balance, index) => (
                      <div key={index} className="flex items-center justify-between p-4 bg-white border border-stone-200 rounded-lg hover:border-stone-300 transition-colors duration-200">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-3">
                            <div className="w-2 h-2 bg-emerald-500 rounded-full flex-shrink-0"></div>
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-stone-900 truncate">{balance.leave_type_name}</p>
                              <p className="text-xs text-stone-600">
                                {balance.days} days
                                <span className="ml-2">• Paid: <span className={balance.paid ? 'text-emerald-600' : 'text-amber-600'}>{balance.paid ? 'Yes' : 'No'}</span></span>
                                <span className="ml-2">• Approval: <span className="text-blue-600 capitalize">{balance.approval}</span></span>
                              </p>
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeLeaveBalance(index)}
                          className="p-1 text-stone-400 hover:text-red-500 hover:bg-red-50 rounded-md transition-colors duration-200 ml-2"
                          title="Remove balance"
                        >
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                          </svg>
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Action Buttons */}
              {isWidgetVisible('hrm-employees-leave-action-buttons') && (
                <div className="flex justify-end space-x-4 pt-4 border-t border-stone-200">
                  <button
                    type="button"
                    onClick={() => setShowLeaveModal(false)}
                    className="px-6 py-2 border border-stone-300 rounded-lg text-stone-700 hover:bg-stone-50 transition-colors duration-300"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="bg-stone-900 hover:bg-stone-700 text-white px-6 py-2 rounded-lg font-medium transition-all duration-300 transform"
                  >
                    Save Leave Balances
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Confirm Modal */}
      {confirmOpen && isWidgetVisible('hrm-employees-confirm-pane') && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/40" onClick={closeConfirm} />
          <div className="relative bg-white rounded-lg shadow-xl w-full max-w-md p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between mb-4">
              {isWidgetVisible('hrm-employees-confirm-heading') && (
                <h3 className="text-lg font-bold text-stone-900">{confirmTitle || 'Confirm'}</h3>
              )}
              <button onClick={closeConfirm} className="text-stone-500 hover:text-stone-700">✕</button>
            </div>
            <div className="text-stone-700 mb-6">{confirmMessage || 'Are you sure?'}</div>
            {isWidgetVisible('hrm-employees-confirm-action-buttons') && (
              <div className="flex justify-end space-x-3">
                <button
                  onClick={closeConfirm}
                  className="px-5 py-2 rounded-xl bg-stone-200 text-stone-800 hover:bg-stone-300 transition"
                >
                  Cancel
                </button>
                <button
                  onClick={async () => { if (confirmAction) await confirmAction(); }}
                  className="px-5 py-2 rounded-xl bg-red-600 text-white hover:bg-red-700 transition"
                >
                  Confirm
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {showResetPasswordModal && resetPasswordEmployee && isWidgetVisible('hrm-employees-reset-password-pane') && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/40" onClick={closeResetPassword} />
          <div className="relative bg-white rounded-lg shadow-xl w-full max-w-md p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between mb-4">
              {isWidgetVisible('hrm-employees-reset-password-heading') && (
                <h3 className="text-lg font-bold text-stone-900">Reset Employee Password</h3>
              )}
              <button onClick={closeResetPassword} className="text-stone-500 hover:text-stone-700">✕</button>
            </div>

            <p className="text-sm text-stone-600 mb-4">
              Employee: <span className="font-semibold text-stone-900">{resetPasswordEmployee.first_name} {resetPasswordEmployee.last_name}</span>
            </p>

            <form onSubmit={submitResetPassword} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-stone-700 mb-2">New Password</label>
                <input
                  type={showResetPasswordText ? 'text' : 'password'}
                  value={resetPasswordValue}
                  onChange={(e) => setResetPasswordValue(e.target.value)}
                  className="w-full px-4 py-3 border border-stone-300 rounded-md focus:ring-2 focus:ring-emerald-600/20 focus:border-stone-500 transition-all duration-200 text-stone-900"
                  minLength={8}
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-stone-700 mb-2">Confirm New Password</label>
                <input
                  type={showResetPasswordText ? 'text' : 'password'}
                  value={resetPasswordConfirmValue}
                  onChange={(e) => setResetPasswordConfirmValue(e.target.value)}
                  className="w-full px-4 py-3 border border-stone-300 rounded-md focus:ring-2 focus:ring-emerald-600/20 focus:border-stone-500 transition-all duration-200 text-stone-900"
                  minLength={8}
                  required
                />
              </div>

              <label className="inline-flex items-center gap-2 text-sm text-stone-700">
                <input
                  type="checkbox"
                  checked={showResetPasswordText}
                  onChange={(e) => setShowResetPasswordText(e.target.checked)}
                />
                Show password
              </label>

              {isWidgetVisible('hrm-employees-reset-password-action-buttons') && (
                <div className="flex justify-end space-x-3 pt-2">
                  <button
                    type="button"
                    onClick={closeResetPassword}
                    className="px-5 py-2 rounded-xl bg-stone-200 text-stone-800 hover:bg-stone-300 transition"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={resetPasswordSaving}
                    className="px-5 py-2 rounded-xl bg-blue-600 text-white hover:bg-blue-700 transition disabled:opacity-60"
                  >
                    {resetPasswordSaving ? 'Resetting...' : 'Reset Password'}
                  </button>
                </div>
              )}
            </form>
          </div>
        </div>
      )}

      {/* Notification Modal */}
      {noticeOpen && isWidgetVisible('hrm-employees-notice-pane') && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/40" onClick={closeNotice} />
          <div className="relative bg-white rounded-lg shadow-xl w-full max-w-md p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between mb-4">
              <div className="flex items-center space-x-2">
                <div className={`w-8 h-8 rounded-full flex items-center justify-center text-white ${noticeType === 'success' ? 'bg-green-500' : noticeType === 'error' ? 'bg-red-500' : 'bg-blue-500'}`}>
                  {noticeType === 'success' ? '✔' : noticeType === 'error' ? '⚠' : 'ℹ'}
                </div>
                {isWidgetVisible('hrm-employees-notice-heading') && (
                  <h3 className="text-lg font-bold text-stone-900">{noticeTitle || (noticeType === 'success' ? 'Success' : noticeType === 'error' ? 'Error' : 'Notice')}</h3>
                )}
              </div>
              <button onClick={closeNotice} className="text-stone-500 hover:text-stone-700">✕</button>
            </div>
            <div className="text-stone-700 mb-6">{noticeMessage}</div>
            <div className="flex justify-end">
              <button
                onClick={closeNotice}
                className={`px-5 py-2 rounded-xl text-white ${noticeType === 'success' ? 'bg-green-600 hover:bg-green-700' : noticeType === 'error' ? 'bg-red-600 hover:bg-red-700' : 'bg-blue-600 hover:bg-blue-700'} transition`}
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}