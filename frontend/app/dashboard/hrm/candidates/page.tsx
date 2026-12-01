'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import axios from '@/lib/http';

// Shared styles for the add / edit candidate form (same layout as the employee form).
const formSection = 'grid gap-4 border-b border-stone-200 py-6 last:border-b-0 md:grid-cols-[200px_minmax(0,1fr)] md:gap-8';
const formSectionTitle = 'text-sm font-semibold text-stone-900';
const formSectionHint = 'mt-1 text-xs leading-relaxed text-stone-500';
const formLabel = 'mb-1 block text-sm font-medium text-stone-700';
const formInput =
  'w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder-stone-400 outline-none transition focus:border-stone-500 focus:ring-2 focus:ring-emerald-600/20 disabled:cursor-not-allowed disabled:bg-stone-100';
const formFile =
  'w-full text-sm text-stone-700 file:mr-3 file:rounded-md file:border file:border-stone-300 file:bg-white file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-stone-700 hover:file:bg-stone-50';

interface Candidate {
  id: number;
  candidate_code: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  address: string;
  city?: string;
  position_applied: string;
  source?: string;
  linkedin_url?: string;
  portfolio_url?: string;
  years_of_experience?: number;
  current_company?: string;
  current_designation?: string;
  current_salary?: number;
  notice_period_days?: number;
  skills?: string;
  status: 'applied' | 'shortlisted' | 'interviewed' | 'selected' | 'rejected' | 'hired';
  interview_date?: string;
  interview_time?: string;
  interview_notes?: string;
  interviewers?: { id: number; first_name: string; last_name: string; employee_code?: string }[];
  joining_date?: string;
  expected_salary?: number;
  offered_salary?: number;
  cv_path?: string;
  photo_path?: string;
  photo_url?: string;
  appointment_letter_path?: string;
  notes?: string;
}

interface Department {
  id: number;
  name: string;
}

interface Designation {
  id: number;
  name: string;
}

interface Branch {
  id: number;
  name: string;
}

interface CandidateDocument {
  id: number;
  type: string;
  file_path: string;
  original_name?: string;
  notes?: string;
  created_at?: string;
}

interface CandidateEducation {
  id: number;
  institution: string;
  degree?: string;
  field_of_study?: string;
  start_date?: string;
  end_date?: string;
  grade?: string;
  description?: string;
}

interface CandidateExperience {
  id: number;
  company: string;
  role: string;
  start_date?: string;
  end_date?: string;
  is_current?: boolean;
  responsibilities?: string;
  achievements?: string;
}

interface Interview {
  id: number;
  interview_date: string;
  interview_time: string;
  interview_notes?: string;
  score?: number | null;
  result?: 'pending' | 'pass' | 'fail';
  interviewers?: { id: number; first_name: string; last_name: string; employee_code?: string }[];
}

type CandidateFull = Candidate & {
  documents?: CandidateDocument[];
  educations?: CandidateEducation[];
  experiences?: CandidateExperience[];
  interviews?: Interview[];
};

type WidgetVisibilityChange = {
  widget_key: string;
  is_visible: boolean;
};

type SuperAdminModalMode = 'apply' | 'restore' | 'unlock';

export default function Candidates() {
  const [token, setToken] = useState('');
  const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000';
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [designations, setDesignations] = useState<Designation[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [employeesOptions, setEmployeesOptions] = useState<Array<{id:number; first_name:string; last_name:string; employee_code?:string}>>([]);
  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [showConvertForm, setShowConvertForm] = useState(false);
  const [showDocsModal, setShowDocsModal] = useState(false);
  const [showEduModal, setShowEduModal] = useState(false);
  const [showExpModal, setShowExpModal] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showInterviewModal, setShowInterviewModal] = useState(false);
  const [interviewViewMode, setInterviewViewMode] = useState<'scheduled' | 'completed'>('scheduled');
  const [quickInterviewView, setQuickInterviewView] = useState<'scheduled' | 'completed' | null>(null);
  const [upcomingInterviews, setUpcomingInterviews] = useState<Interview[]>([]);
  const [editingCandidate, setEditingCandidate] = useState<Candidate | null>(null);
  const [convertingCandidate, setConvertingCandidate] = useState<Candidate | null>(null);
  const [activeCandidate, setActiveCandidate] = useState<Candidate | null>(null);
  const [profileCandidate, setProfileCandidate] = useState<CandidateFull | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const router = useRouter();

  // Form fields
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [positionApplied, setPositionApplied] = useState('');
  const [source, setSource] = useState('');
  const [linkedinUrl, setLinkedinUrl] = useState('');
  const [portfolioUrl, setPortfolioUrl] = useState('');
  const [yearsOfExperience, setYearsOfExperience] = useState('');
  const [currentCompany, setCurrentCompany] = useState('');
  const [currentDesignation, setCurrentDesignation] = useState('');
  const [currentSalary, setCurrentSalary] = useState('');
  const [noticePeriodDays, setNoticePeriodDays] = useState('');
  const [skills, setSkills] = useState('');
  const [cvFile, setCvFile] = useState<File | null>(null);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [expectedSalary, setExpectedSalary] = useState('');
  const [notes, setNotes] = useState('');

  // Edit fields
  const [status, setStatus] = useState<'applied' | 'shortlisted' | 'interviewed' | 'selected' | 'rejected' | 'hired'>('applied');
  const [interviewDate, setInterviewDate] = useState('');
  const [interviewTime, setInterviewTime] = useState('');
  const [interviewNotes, setInterviewNotes] = useState('');
  const [selectedInterviewers, setSelectedInterviewers] = useState<number[]>([]);
  const [joiningDate, setJoiningDate] = useState('');
  const [offeredSalary, setOfferedSalary] = useState('');

  // Convert to employee fields
  const [convertDepartmentId, setConvertDepartmentId] = useState('');
  const [convertDesignationId, setConvertDesignationId] = useState('');
  const [convertBranchId, setConvertBranchId] = useState('');
  const [convertBasicSalary, setConvertBasicSalary] = useState('');
  const [convertCommission, setConvertCommission] = useState('');
  const [convertCommissionBase, setConvertCommissionBase] = useState<'company_profit' | 'own_business' | ''>('');
  const [convertJoinDate, setConvertJoinDate] = useState('');

  // Documents state
  const [documents, setDocuments] = useState<CandidateDocument[]>([]);
  const [docType, setDocType] = useState('cv');
  const [docFile, setDocFile] = useState<File | null>(null);
  const [docNotes, setDocNotes] = useState('');

  // Education state
  const [educations, setEducations] = useState<CandidateEducation[]>([]);
  const [eduInstitution, setEduInstitution] = useState('');
  const [eduDegree, setEduDegree] = useState('');
  const [eduField, setEduField] = useState('');
  const [eduStart, setEduStart] = useState('');
  const [eduEnd, setEduEnd] = useState('');
  const [eduGrade, setEduGrade] = useState('');
  const [eduDescription, setEduDescription] = useState('');

  // Experience state
  const [experiences, setExperiences] = useState<CandidateExperience[]>([]);
  const [expCompany, setExpCompany] = useState('');
  const [expRole, setExpRole] = useState('');
  const [expStart, setExpStart] = useState('');
  const [expEnd, setExpEnd] = useState('');
  const [expCurrent, setExpCurrent] = useState(false);
  const [expResp, setExpResp] = useState('');
  const [expAch, setExpAch] = useState('');

  // Actions menu state
  const [openMenuFor, setOpenMenuFor] = useState<number | null>(null);
  const [candidateSearch, setCandidateSearch] = useState('');
  const [candidateStatusFilter, setCandidateStatusFilter] = useState('all');
  const menuRef = useRef<HTMLDivElement | null>(null);

  // Notification modal state
  const [showNotice, setShowNotice] = useState(false);
  const [noticeType, setNoticeType] = useState<'success' | 'error' | 'info'>('info');
  const [noticeTitle, setNoticeTitle] = useState<string>('');
  const [noticeMessage, setNoticeMessage] = useState<string>('');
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

  const showSuccess = (message: string, title = 'Success') => {
    setNoticeType('success');
    setNoticeTitle(title);
    setNoticeMessage(message);
    setShowNotice(true);
  };
  const showError = (message: string, title = 'Error') => {
    setNoticeType('error');
    setNoticeTitle(title);
    setNoticeMessage(message);
    setShowNotice(true);
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (openMenuFor && menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenuFor(null);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuFor(null);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [openMenuFor]);

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) {
      router.push('/');
    } else {
      setToken(storedToken);
      setApiError(null);
      fetchCandidates(storedToken);
      fetchDepartments(storedToken);
      fetchDesignations(storedToken);
      fetchBranches(storedToken);
      fetchEmployees(storedToken);
      fetchUpcomingInterviews(storedToken);
      fetchWidgetVisibility(storedToken);
    }
  }, [router]);

  const fetchCandidates = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;

    try {
      const response = await axios.get(`${API_URL}/api/hr/candidates`, {
        headers: { Authorization: `Bearer ${tokenToUse}`, Accept: 'application/json' },
      });
      setCandidates(response.data.data || []);
    } catch (error) {
      const err: any = error;
      console.error('Error fetching candidates:', err?.response?.status, err?.response?.data || err?.message);
      setApiError(
        err?.response?.data?.message ||
        err?.response?.data?.error ||
        `Failed to fetch candidates (${err?.response?.status || 'network error'})`
      );
    }
  };

  const openProfile = async (candidate: Candidate) => {
    try {
      setProfileLoading(true);
      setInterviewViewMode('scheduled');
      setShowProfileModal(true);
      const res = await axios.get(`${API_URL}/api/hr/candidates/${candidate.id}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      setProfileCandidate(res.data as CandidateFull);
      setActiveCandidate(candidate);
    } catch (err: any) {
      console.error('Error loading candidate profile', err?.response?.data || err?.message);
      showError('Failed to load candidate profile');
      setShowProfileModal(false);
    } finally {
      setProfileLoading(false);
    }
  };

  const fetchUpcomingInterviews = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;
    try {
      const res = await axios.get(`${API_URL}/api/hr/interviews/upcoming`, {
        headers: { Authorization: `Bearer ${tokenToUse}`, Accept: 'application/json' },
      });
      setUpcomingInterviews(res.data || []);
    } catch (err: any) {
      console.error('Failed to load upcoming interviews', err?.response?.data || err?.message);
    }
  };

  const fetchWidgetVisibility = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;
    try {
      const response = await axios.get(`${API_URL}/api/dashboard/widgets/me`, {
        headers: { Authorization: `Bearer ${tokenToUse}`, Accept: 'application/json' },
      });
      const widgetMap = response.data?.data?.widgets || {};
      const controlsLocked = Boolean(response.data?.data?.widget_controls_locked);
      setWidgetVisibility(widgetMap);
      setWidgetControlsLocked(controlsLocked);
    } catch (error) {
      const err: any = error;
      console.error('Error fetching candidate widget visibility:', err?.response?.status, err?.response?.data || err?.message);
      setWidgetVisibility({});
      setWidgetControlsLocked(false);
    }
  };

  const fetchDepartments = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;

    try {
      const response = await axios.get(`${API_URL}/api/hr/departments`, {
        headers: { Authorization: `Bearer ${tokenToUse}`, Accept: 'application/json' },
      });
      setDepartments(response.data.data || []);
    } catch (error) {
      const err: any = error;
      console.error('Error fetching departments:', err?.response?.status, err?.response?.data || err?.message);
    }
  };

  const fetchDesignations = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;

    try {
      const response = await axios.get(`${API_URL}/api/hr/designations`, {
        headers: { Authorization: `Bearer ${tokenToUse}`, Accept: 'application/json' },
      });
      setDesignations(response.data.data || []);
    } catch (error) {
      const err: any = error;
      console.error('Error fetching designations:', err?.response?.status, err?.response?.data || err?.message);
    }
  };

  const fetchBranches = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;

    try {
      const response = await axios.get(`${API_URL}/api/companies`, {
        headers: { Authorization: `Bearer ${tokenToUse}`, Accept: 'application/json' },
      });
      setBranches(response.data || []);
    } catch (error) {
      const err: any = error;
      console.error('Error fetching branches:', err?.response?.status, err?.response?.data || err?.message);
    }
  };

  const fetchEmployees = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;

    try {
      const response = await axios.get(`${API_URL}/api/hr/employees`, {
        headers: { Authorization: `Bearer ${tokenToUse}`, Accept: 'application/json' },
      });
      const items = (response.data.data || response.data || []).map((e: any) => ({
        id: e.id,
        first_name: e.first_name,
        last_name: e.last_name,
        employee_code: e.employee_code,
      }));
      setEmployeesOptions(items);
    } catch (error) {
      const err: any = error;
      console.error('Error fetching employees:', err?.response?.status, err?.response?.data || err?.message);
    }
  };

  const openScheduleInterview = async (candidate: Candidate) => {
    setActiveCandidate(candidate);
    setInterviewDate('');
    setInterviewTime('');
    setInterviewNotes('');
    // Optionally preselect existing candidate-level interviewers
    setSelectedInterviewers((candidate.interviewers || []).map(i => i.id));
    setShowInterviewModal(true);
  };

  const handleScheduleInterview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCandidate) return;
    try {
      const payload = {
        interview_date: interviewDate,
        interview_time: interviewTime,
        interview_notes: interviewNotes || undefined,
        notes: interviewNotes || undefined,
        interviewer_ids: selectedInterviewers,
        interviewers: selectedInterviewers,
      };
      await axios.post(
        `${API_URL}/api/hr/candidates/${activeCandidate.id}/interviews`,
        payload,
        { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' } }
      );
      setShowInterviewModal(false);
      fetchCandidates();
      if (profileCandidate && profileCandidate.id === activeCandidate.id) {
        // Refresh profile to show new interview
        openProfile(activeCandidate);
      }
      fetchUpcomingInterviews();
    } catch (err: any) {
      console.error('Schedule interview failed', err);
      console.error('Schedule interview error details:', err?.response?.status, err?.response?.data, err?.message);
      showError('Failed to schedule interview');
    }
  };

  const openDocs = async (candidate: Candidate) => {
    setActiveCandidate(candidate);
    setShowDocsModal(true);
    try {
      const res = await axios.get(`${API_URL}/api/hr/candidates/${candidate.id}/documents`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      setDocuments(res.data || []);
    } catch (err: any) {
      console.error('Error loading documents', err?.response?.data || err?.message);
    }
  };

  const uploadDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCandidate || !docFile) return;
    try {
      const fd = new FormData();
      fd.append('type', docType);
      fd.append('file', docFile);
      if (docNotes) fd.append('notes', docNotes);
      await axios.post(`${API_URL}/api/hr/candidates/${activeCandidate.id}/documents`, fd, {
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'multipart/form-data' },
      });
      // refresh
      openDocs(activeCandidate);
      setDocFile(null);
      setDocNotes('');
    } catch (err: any) {
      console.error('Upload failed', err?.response?.data || err?.message);
      showError('Failed to upload document');
    }
  };

  const deleteDocument = async (doc: CandidateDocument) => {
    if (!activeCandidate) return;
    if (!confirm('Delete this document?')) return;
    try {
      await axios.delete(`${API_URL}/api/hr/candidates/${activeCandidate.id}/documents/${doc.id}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      setDocuments((prev) => prev.filter((d) => d.id !== doc.id));
    } catch (err: any) {
      console.error('Delete failed', err?.response?.data || err?.message);
    }
  };

  const downloadDocument = async (doc: CandidateDocument) => {
    if (!activeCandidate) return;
    try {
      const response = await axios.get(
        `${API_URL}/api/hr/candidates/${activeCandidate.id}/documents/${doc.id}/download`,
        { headers: { Authorization: `Bearer ${token}` }, responseType: 'blob' }
      );
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', doc.original_name || 'document');
      document.body.appendChild(link);
      link.click();
      link.parentNode?.removeChild(link);
    } catch (err: any) {
      console.error('Download failed', err?.response?.data || err?.message);
    }
  };

  const openEducations = async (candidate: Candidate) => {
    setActiveCandidate(candidate);
    setShowEduModal(true);
    try {
      const res = await axios.get(`${API_URL}/api/hr/candidates/${candidate.id}/educations`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      setEducations(res.data || []);
    } catch (err: any) {
      console.error('Error loading educations', err?.response?.data || err?.message);
    }
  };

  const addEducation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCandidate) return;
    try {
      const payload = {
        institution: eduInstitution,
        degree: eduDegree || undefined,
        field_of_study: eduField || undefined,
        start_date: eduStart || undefined,
        end_date: eduEnd || undefined,
        grade: eduGrade || undefined,
        description: eduDescription || undefined,
      };
      const res = await axios.post(`${API_URL}/api/hr/candidates/${activeCandidate.id}/educations`, payload, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      setEducations((prev) => [res.data, ...prev]);
      setEduInstitution('');
      setEduDegree('');
      setEduField('');
      setEduStart('');
      setEduEnd('');
      setEduGrade('');
      setEduDescription('');
    } catch (err: any) {
      console.error('Add education failed', err?.response?.data || err?.message);
      showError('Failed to add education');
    }
  };

  const removeEducation = async (edu: CandidateEducation) => {
    if (!activeCandidate) return;
    if (!confirm('Remove this education?')) return;
    try {
      await axios.delete(`${API_URL}/api/hr/candidates/${activeCandidate.id}/educations/${edu.id}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      setEducations((prev) => prev.filter((e) => e.id !== edu.id));
    } catch (err: any) {
      console.error('Remove education failed', err?.response?.data || err?.message);
    }
  };

  const openExperiences = async (candidate: Candidate) => {
    setActiveCandidate(candidate);
    setShowExpModal(true);
    try {
      const res = await axios.get(`${API_URL}/api/hr/candidates/${candidate.id}/experiences`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      setExperiences(res.data || []);
    } catch (err: any) {
      console.error('Error loading experiences', err?.response?.data || err?.message);
    }
  };

  const addExperience = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCandidate) return;
    try {
      const payload = {
        company: expCompany,
        role: expRole,
        start_date: expStart || undefined,
        end_date: expEnd || undefined,
        is_current: expCurrent,
        responsibilities: expResp || undefined,
        achievements: expAch || undefined,
      };
      const res = await axios.post(`${API_URL}/api/hr/candidates/${activeCandidate.id}/experiences`, payload, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      setExperiences((prev) => [res.data, ...prev]);
      setExpCompany('');
      setExpRole('');
      setExpStart('');
      setExpEnd('');
      setExpCurrent(false);
      setExpResp('');
      setExpAch('');
    } catch (err: any) {
      console.error('Add experience failed', err?.response?.data || err?.message);
      showError('Failed to add experience');
    }
  };

  const removeExperience = async (exp: CandidateExperience) => {
    if (!activeCandidate) return;
    if (!confirm('Remove this experience?')) return;
    try {
      await axios.delete(`${API_URL}/api/hr/candidates/${activeCandidate.id}/experiences/${exp.id}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      setExperiences((prev) => prev.filter((e) => e.id !== exp.id));
    } catch (err: any) {
      console.error('Remove experience failed', err?.response?.data || err?.message);
    }
  };

  const resetForm = () => {
    setFirstName('');
    setLastName('');
    setEmail('');
    setPhone('');
    setAddress('');
    setCity('');
    setPositionApplied('');
    setSource('');
    setLinkedinUrl('');
    setPortfolioUrl('');
    setYearsOfExperience('');
    setCurrentCompany('');
    setCurrentDesignation('');
    setCurrentSalary('');
    setNoticePeriodDays('');
    setSkills('');
    setCvFile(null);
    setPhotoFile(null);
    setExpectedSalary('');
    setNotes('');
    setEditingCandidate(null);
  };

  const resetEditForm = () => {
    setStatus('applied');
    setInterviewDate('');
    setInterviewTime('');
    setInterviewNotes('');
    setJoiningDate('');
    setOfferedSalary('');
  };

  const resetConvertForm = () => {
    setConvertDepartmentId('');
    setConvertDesignationId('');
    setConvertBranchId('');
    setConvertBasicSalary('');
    setConvertCommission('');
    setConvertCommissionBase('');
    setConvertJoinDate('');
    setConvertingCandidate(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    const formData = new FormData();
    formData.append('first_name', firstName);
    formData.append('last_name', lastName);
    formData.append('email', email);
    formData.append('phone', phone);
    formData.append('address', address);
    formData.append('city', city);
    formData.append('position_applied', positionApplied);
    if (source) {
      formData.append('source', source);
    }
    if (linkedinUrl) {
      formData.append('linkedin_url', linkedinUrl);
    }
    if (portfolioUrl) {
      formData.append('portfolio_url', portfolioUrl);
    }
    if (yearsOfExperience) {
      formData.append('years_of_experience', yearsOfExperience);
    }
    if (currentCompany) {
      formData.append('current_company', currentCompany);
    }
    if (currentDesignation) {
      formData.append('current_designation', currentDesignation);
    }
    if (currentSalary) {
      formData.append('current_salary', currentSalary);
    }
    if (noticePeriodDays) {
      formData.append('notice_period_days', noticePeriodDays);
    }
    if (skills) {
      formData.append('skills', skills);
    }
    if (cvFile) {
      formData.append('cv_file', cvFile);
    }
    if (photoFile) {
      formData.append('photo', photoFile);
    }
    if (expectedSalary) {
      formData.append('expected_salary', expectedSalary);
    }
    if (notes) {
      formData.append('notes', notes);
    }

    try {
      if (editingCandidate) {
        formData.append('_method', 'PUT');
        await axios.post(`${API_URL}/api/hr/candidates/${editingCandidate.id}`, formData, {
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'multipart/form-data',
          },
        });
      } else {
        await axios.post(`${API_URL}/api/hr/candidates`, formData, {
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'multipart/form-data',
          },
        });
      }
      fetchCandidates();
      setShowForm(false);
      resetForm();
    } catch (error) {
      // Show the server's reason (missing company, duplicate email, validation) instead of a generic message.
      const data = (error as { response?: { status?: number; data?: { message?: string; errors?: Record<string, string[]> } } })?.response?.data;
      const firstFieldError = data?.errors ? Object.values(data.errors).flat()[0] : '';
      if ((error as { response?: { status?: number } })?.response?.status !== 422) {
        console.error('Error saving candidate:', error);
      }
      showError(firstFieldError || data?.message || 'Failed to save candidate. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleEdit = (candidate: Candidate) => {
    setEditingCandidate(candidate);
    setFirstName(candidate.first_name);
    setLastName(candidate.last_name);
    setEmail(candidate.email);
    setPhone(candidate.phone);
    setAddress(candidate.address);
    setCity(candidate.city || '');
    setPositionApplied(candidate.position_applied);
    setSource(candidate.source || '');
    setLinkedinUrl(candidate.linkedin_url || '');
    setPortfolioUrl(candidate.portfolio_url || '');
    setYearsOfExperience(candidate.years_of_experience ? candidate.years_of_experience.toString() : '');
    setCurrentCompany(candidate.current_company || '');
    setCurrentDesignation(candidate.current_designation || '');
    setCurrentSalary(candidate.current_salary ? candidate.current_salary.toString() : '');
    setNoticePeriodDays(candidate.notice_period_days ? candidate.notice_period_days.toString() : '');
    setSkills(candidate.skills || '');
    setExpectedSalary(candidate.expected_salary ? candidate.expected_salary.toString() : '');
    setNotes(candidate.notes || '');
    setStatus(candidate.status);
    setInterviewDate(candidate.interview_date || '');
    setInterviewTime(candidate.interview_time || '');
    setInterviewNotes(candidate.interview_notes || '');
    setJoiningDate(candidate.joining_date || '');
    setOfferedSalary(candidate.offered_salary ? candidate.offered_salary.toString() : '');
    setShowForm(true);
  };

  const handleUpdateStatus = async (candidateId: number, newStatus: string) => {
    try {
      await axios.put(`${API_URL}/api/hr/candidates/${candidateId}`, {
        status: newStatus,
      }, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      fetchCandidates();
    } catch (error) {
      const err: any = error;
      console.error('Error updating status:', err?.response?.status, err?.response?.data || err?.message);
      showError('Failed to update status. Please try again.');
    }
  };

  const handleGenerateAppointmentLetter = async (candidate: Candidate) => {
    try {
      await axios.post(`${API_URL}/api/hr/candidates/${candidate.id}/generate-appointment-letter`, {}, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      fetchCandidates();
      showSuccess('Appointment letter generated successfully!');
    } catch (error) {
      const err: any = error;
      console.error('Error generating appointment letter:', err?.response?.status, err?.response?.data || err?.message);
      showError('Failed to generate appointment letter. Please try again.');
    }
  };

  const handleConvertToEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!convertingCandidate) return;

    setLoading(true);

    const convertData = {
      department_id: parseInt(convertDepartmentId),
      designation_id: parseInt(convertDesignationId),
      branch_id: parseInt(convertBranchId),
      basic_salary: parseFloat(convertBasicSalary),
      commission: convertCommission ? parseFloat(convertCommission) : undefined,
      commission_base: convertCommissionBase || undefined,
      join_date: convertJoinDate,
    };

    try {
      await axios.post(`${API_URL}/api/hr/candidates/${convertingCandidate.id}/convert-to-employee`, convertData, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      fetchCandidates();
      setShowConvertForm(false);
      resetConvertForm();
      showSuccess('Candidate successfully converted to employee!');
    } catch (error) {
      const err: any = error;
      console.error('Error converting candidate:', err?.response?.status, err?.response?.data || err?.message);
      showError('Failed to convert candidate. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm('Are you sure you want to delete this candidate?')) return;

    try {
      await axios.delete(`${API_URL}/api/hr/candidates/${id}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      fetchCandidates();
    } catch (error) {
      const err: any = error;
      console.error('Error deleting candidate:', err?.response?.status, err?.response?.data || err?.message);
      showError('Failed to delete candidate. Please try again.');
    }
  };

  const downloadCv = async (candidate: Candidate) => {
    try {
      const response = await axios.get(`${API_URL}/api/hr/candidates/${candidate.id}/download-cv`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        responseType: 'blob',
      });

      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `CV_${candidate.candidate_code}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (error) {
      console.error('Error downloading CV:', error);
      showError('Failed to download CV. Please try again.');
    }
  };

  const downloadAppointmentLetter = async (candidate: Candidate) => {
    try {
      const response = await axios.get(`${API_URL}/api/hr/candidates/${candidate.id}/download-appointment-letter`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        responseType: 'blob',
      });

      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `Appointment_Letter_${candidate.candidate_code}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (error) {
      console.error('Error downloading appointment letter:', error);
      showError('Failed to download appointment letter. Please try again.');
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'applied': return 'bg-stone-100 text-stone-800';
      case 'shortlisted': return 'bg-blue-100 text-blue-800';
      case 'interviewed': return 'bg-yellow-100 text-yellow-800';
      case 'selected': return 'bg-green-100 text-green-800';
      case 'hired': return 'bg-purple-100 text-purple-800';
      case 'rejected': return 'bg-red-100 text-red-800';
      default: return 'bg-stone-100 text-stone-800';
    }
  };

  const formatDateDisplay = (value?: string | null, fallback = '-') => {
    if (!value) return fallback;

    const dateOnlyMatch = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const parsed = dateOnlyMatch
      ? new Date(Number(dateOnlyMatch[1]), Number(dateOnlyMatch[2]) - 1, Number(dateOnlyMatch[3]))
      : new Date(value);

    if (Number.isNaN(parsed.getTime())) return value;

    return parsed.toLocaleDateString('en-GB', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
    });
  };

  const filterInterviewsByMode = (
    interviews: Interview[] = [],
    mode: 'scheduled' | 'completed'
  ) => {
    if (mode === 'scheduled') {
      return interviews.filter((iv) => !iv.result || iv.result === 'pending');
    }

    return interviews.filter((iv) => iv.result === 'pass' || iv.result === 'fail');
  };

  const scheduledGlobalInterviews = upcomingInterviews.filter((iv) => !iv.result || iv.result === 'pending');
  const completedGlobalInterviews = upcomingInterviews.filter((iv) => iv.result === 'pass' || iv.result === 'fail');

  const candidateWidgetItems = [
    { id: 'hrm-candidates-nav-back-button', name: 'Candidates Back Button' },
    { id: 'hrm-candidates-nav-logout-button', name: 'Candidates Logout Button' },
    { id: 'hrm-candidates-hero-card', name: 'Candidates Hero Card' },
    { id: 'hrm-candidates-heading-title', name: 'Candidates Title Heading' },
    { id: 'hrm-candidates-heading-subtitle', name: 'Candidates Subtitle Heading' },
    { id: 'hrm-candidates-heading-actions', name: 'Candidates Header Action Buttons' },
    { id: 'hrm-candidates-table-card', name: 'Candidates Table Card' },
    { id: 'hrm-candidates-table-headings', name: 'Candidates Table Headings' },
    { id: 'hrm-candidates-row-action-buttons', name: 'Candidates Row Action Buttons' },
    { id: 'hrm-candidates-form-pane', name: 'Candidate Form Pane' },
    { id: 'hrm-candidates-form-heading', name: 'Candidate Form Heading' },
    { id: 'hrm-candidates-form-action-buttons', name: 'Candidate Form Action Buttons' },
    { id: 'hrm-candidates-convert-pane', name: 'Convert to Employee Pane' },
    { id: 'hrm-candidates-convert-heading', name: 'Convert to Employee Heading' },
    { id: 'hrm-candidates-convert-action-buttons', name: 'Convert to Employee Action Buttons' },
    { id: 'hrm-candidates-profile-pane', name: 'Candidate Profile Pane' },
    { id: 'hrm-candidates-profile-heading', name: 'Candidate Profile Heading' },
    { id: 'hrm-candidates-interview-pane', name: 'Schedule Interview Pane' },
    { id: 'hrm-candidates-interview-heading', name: 'Schedule Interview Heading' },
    { id: 'hrm-candidates-interview-action-buttons', name: 'Schedule Interview Action Buttons' },
    { id: 'hrm-candidates-documents-pane', name: 'Documents Pane' },
    { id: 'hrm-candidates-documents-heading', name: 'Documents Heading' },
    { id: 'hrm-candidates-education-pane', name: 'Education Pane' },
    { id: 'hrm-candidates-education-heading', name: 'Education Heading' },
    { id: 'hrm-candidates-experience-pane', name: 'Experience Pane' },
    { id: 'hrm-candidates-experience-heading', name: 'Experience Heading' },
  ];
  const isWidgetVisible = (widgetKey: string) => widgetVisibility[widgetKey] !== false;
  const hiddenWidgetCount = candidateWidgetItems.filter((item) => widgetVisibility[item.id] === false).length;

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
      showError('Please enter Super Admin email and password.', 'Super Admin Required');
      return;
    }
    try {
      setSuperAdminConfirmLoading(true);
      for (const change of pendingWidgetChanges) {
        await axios.put(
          `${API_URL}/api/dashboard/widgets/me`,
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
      console.error('Error applying candidate widget changes:', err?.response?.status, err?.response?.data || err?.message);
      showError('Super Admin confirmation failed or widget update failed.', 'Widget Update Failed');
    } finally {
      setSuperAdminConfirmLoading(false);
    }
  };

  const restoreAllHiddenWidgetsStaged = () => {
    if (widgetControlsLocked) return;
    const hiddenKeys = candidateWidgetItems.map((item) => item.id).filter((key) => widgetVisibility[key] === false);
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
    const hiddenKeys = candidateWidgetItems.map((item) => item.id).filter((key) => widgetVisibility[key] === false);
    if (!hiddenKeys.length) {
      showSuccess('All widgets are already visible.', 'Nothing to Restore');
      return;
    }
    openSuperAdminConfirmation(hiddenKeys.map((key) => ({ widget_key: key, is_visible: true })), 'restore');
  };

  const showRestoreWidgetList = () => {
    if (!superAdminEmail.trim() || !superAdminPassword) {
      showError('Please enter Super Admin email and password.', 'Super Admin Required');
      return;
    }
    setRestoreWidgetListVisible(true);
  };

  const restoreHiddenWidgetOneByOne = async (widgetKey: string) => {
    if (!superAdminEmail.trim() || !superAdminPassword) {
      showError('Please enter Super Admin email and password.', 'Super Admin Required');
      return;
    }
    try {
      setRestoreWidgetLoadingKey(widgetKey);
      await axios.put(
        `${API_URL}/api/dashboard/widgets/me`,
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
      console.error('Error restoring candidate widget:', err?.response?.status, err?.response?.data || err?.message);
      showError('Failed to restore widget.', 'Restore Failed');
    } finally {
      setRestoreWidgetLoadingKey(null);
    }
  };

  const openUnlockWidgetsAfterFix = () => openSuperAdminConfirmation([], 'unlock');

  const unlockWidgetControls = async () => {
    if (superAdminModalMode !== 'unlock') return;
    if (!superAdminEmail.trim() || !superAdminPassword) {
      showError('Please enter Super Admin email and password.', 'Super Admin Required');
      return;
    }
    const fallbackWidgetKey = candidateWidgetItems[0]?.id ?? 'hrm-candidates-hero-card';
    const fallbackVisibility = isWidgetVisible(fallbackWidgetKey);
    try {
      setSuperAdminConfirmLoading(true);
      await axios.put(
        `${API_URL}/api/dashboard/widgets/me`,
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
      console.error('Error unlocking candidate widgets:', err?.response?.status, err?.response?.data || err?.message);
      showError('Failed to unlock widget controls.', 'Unlock Failed');
    } finally {
      setSuperAdminConfirmLoading(false);
    }
  };

  // ---------- Presentation helpers ----------
  const candidateAccents = ['bg-emerald-600', 'bg-cyan-600', 'bg-violet-600', 'bg-amber-600', 'bg-rose-600', 'bg-lime-600'];
  const candidateAccentFor = (value: string) => {
    let hash = 0;
    for (let i = 0; i < value.length; i += 1) hash = (hash * 31 + value.charCodeAt(i)) >>> 0;
    return candidateAccents[hash % candidateAccents.length];
  };
  const candidateInitials = (c: Candidate) =>
    `${String(c.first_name || '').charAt(0)}${String(c.last_name || '').charAt(0)}`.toUpperCase() || '?';

  const candidateStatusOptions = ['applied', 'shortlisted', 'interviewed', 'selected', 'rejected', 'hired'];
  const candidateKeyword = candidateSearch.trim().toLowerCase();
  const visibleCandidates = candidates.filter((c) => {
    if (candidateStatusFilter !== 'all' && c.status !== candidateStatusFilter) return false;
    if (!candidateKeyword) return true;
    return [c.candidate_code, c.first_name, c.last_name, `${c.first_name} ${c.last_name}`, c.email, c.phone, c.position_applied]
      .some((v) => String(v || '').toLowerCase().includes(candidateKeyword));
  });
  const shortlistedCount = candidates.filter((c) => c.status === 'shortlisted').length;
  const selectedOrHiredCount = candidates.filter((c) => c.status === 'selected' || c.status === 'hired').length;

  const candidateStats = [
    {
      label: 'Total candidates',
      value: candidates.length,
      hint: `${shortlistedCount} shortlisted`,
      icon: 'M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z',
      tone: 'bg-emerald-50 text-emerald-700',
      onClick: undefined as undefined | (() => void),
    },
    {
      label: 'Scheduled interviews',
      value: scheduledGlobalInterviews.length,
      hint: 'Click to view list',
      icon: 'M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z',
      tone: 'bg-amber-50 text-amber-700',
      onClick: () => setQuickInterviewView(quickInterviewView === 'scheduled' ? null : 'scheduled'),
    },
    {
      label: 'Completed interviews',
      value: completedGlobalInterviews.length,
      hint: 'Click to view list',
      icon: 'M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z',
      tone: 'bg-cyan-50 text-cyan-700',
      onClick: () => setQuickInterviewView(quickInterviewView === 'completed' ? null : 'completed'),
    },
    {
      label: 'Selected / hired',
      value: selectedOrHiredCount,
      hint: 'Ready for onboarding',
      icon: 'M5 13l4 4L19 7',
      tone: 'bg-violet-50 text-violet-700',
      onClick: undefined as undefined | (() => void),
    },
  ];

  const menuItemClass = 'flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm text-stone-700 hover:bg-stone-50';
  const menuIcon = (d: string) => (
    <svg className="h-4 w-4 shrink-0 text-stone-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={d} />
    </svg>
  );

  return (
    <div>
      <main className="w-full space-y-6">
        {/* Header */}
        <section className="page-enter border-b border-stone-200 pb-5">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-start gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-stone-100 p-1.5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/hrm/candidate-search.png" alt="" aria-hidden="true" className="h-full w-full object-contain" draggable={false} />
              </div>
              <div>
                <h2 className="text-lg font-semibold text-stone-900">Candidates Management</h2>
                <p className="mt-0.5 max-w-xl text-sm text-stone-500">
                  Manage the recruitment pipeline, track interviews and move the right candidates to hiring faster.
                </p>
              </div>
            </div>

            <button
              onClick={() => { resetForm(); resetEditForm(); setShowForm(true); }}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
            >
              <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 5v14m-7-7h14" />
              </svg>
              Add candidate
            </button>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {candidateStats.map((stat) => {
              const active =
                (stat.label === 'Scheduled interviews' && quickInterviewView === 'scheduled') ||
                (stat.label === 'Completed interviews' && quickInterviewView === 'completed');
              const body = (
                <>
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-medium text-stone-400">{stat.label}</p>
                    <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${stat.tone}`}>
                      <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={stat.icon} />
                      </svg>
                    </span>
                  </div>
                  <p className="mt-2 text-2xl font-bold tracking-tight text-stone-900">{stat.value}</p>
                  <p className="mt-0.5 text-xs text-stone-500">{stat.hint}</p>
                </>
              );
              return stat.onClick ? (
                <button
                  key={stat.label}
                  type="button"
                  onClick={stat.onClick}
                  className={`rounded-lg bg-white p-4 text-left ring-1 ring-inset transition hover:ring-stone-300 ${
                    active ? 'ring-2 ring-stone-900' : 'ring-stone-200'
                  }`}
                >
                  {body}
                </button>
              ) : (
                <div key={stat.label} className="rounded-lg bg-white p-4 ring-1 ring-inset ring-stone-200">
                  {body}
                </div>
              );
            })}
          </div>
        </section>

        {/* Quick interview list */}
        {quickInterviewView && (
          <section className="overflow-hidden rounded-lg border border-stone-200 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 bg-stone-50/70 px-5 py-3">
              <h3 className="text-sm font-semibold text-stone-900">
                {quickInterviewView === 'scheduled'
                  ? `Scheduled interviews (${scheduledGlobalInterviews.length})`
                  : `Completed interviews (${completedGlobalInterviews.length})`}
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => fetchUpcomingInterviews()}
                  className="rounded-md border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100"
                >
                  Refresh
                </button>
                <button
                  type="button"
                  onClick={() => setQuickInterviewView(null)}
                  className="flex h-7 w-7 items-center justify-center rounded-md text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                  title="Close"
                >
                  ✕
                </button>
              </div>
            </div>
            <div className="max-h-80 overflow-auto">
              {(quickInterviewView === 'scheduled' ? scheduledGlobalInterviews : completedGlobalInterviews).length === 0 ? (
                <p className="px-5 py-8 text-center text-sm text-stone-500">
                  {quickInterviewView === 'scheduled' ? 'No scheduled interviews found.' : 'No completed interviews found.'}
                </p>
              ) : (
                <table className="min-w-full">
                  <thead>
                    <tr className="text-left text-[11px] font-semibold text-stone-500">
                      <th className="px-5 py-2.5">Date</th>
                      <th className="px-5 py-2.5">Time</th>
                      <th className="px-5 py-2.5">Candidate</th>
                      <th className="px-5 py-2.5">Interviewers</th>
                      <th className="px-5 py-2.5">Result</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {(quickInterviewView === 'scheduled' ? scheduledGlobalInterviews : completedGlobalInterviews).map((iv) => (
                      <tr key={iv.id} className="text-sm text-stone-700">
                        <td className="whitespace-nowrap px-5 py-2.5">{formatDateDisplay(iv.interview_date)}</td>
                        <td className="whitespace-nowrap px-5 py-2.5">{iv.interview_time}</td>
                        <td className="whitespace-nowrap px-5 py-2.5 font-medium text-stone-900">
                          {(iv as any).candidate ? `${(iv as any).candidate.first_name} ${(iv as any).candidate.last_name}` : '-'}
                        </td>
                        <td className="px-5 py-2.5">
                          <div className="flex flex-wrap gap-1">
                            {(iv.interviewers || []).map((p) => (
                              <span key={p.id} className="inline-flex rounded-md bg-stone-100 px-2 py-0.5 text-xs text-stone-700">
                                {p.first_name} {p.last_name}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-5 py-2.5 capitalize">{iv.result || 'pending'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        )}

        {/* Candidates list */}
        {isWidgetVisible('hrm-candidates-table-card') && (
          <section className="relative rounded-lg border border-stone-200/80 bg-white">
            {!widgetControlsLocked && (
              <button
                onClick={() => stageWidgetVisibilityChange('hrm-candidates-table-card', false)}
                className="absolute top-3 right-3 z-20 flex h-7 w-7 items-center justify-center rounded-full border border-stone-300 bg-white text-sm font-bold text-stone-600 shadow-sm transition hover:bg-stone-100"
                title="Hide this widget"
              >
                ×
              </button>
            )}

            <div className="flex flex-col gap-4 border-b border-stone-100 px-5 py-5 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <h2 className="flex items-center gap-2 text-lg font-bold text-stone-900">
                  All candidates
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200">
                    {visibleCandidates.length}
                  </span>
                </h2>
                <p className="text-sm text-stone-500">Search, update status and manage each candidate.</p>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center lg:mr-8">
                <div className="relative w-full sm:w-72">
                  <svg className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-4.35-4.35M17 11a6 6 0 11-12 0 6 6 0 0112 0z" />
                  </svg>
                  <input
                    type="text"
                    value={candidateSearch}
                    onChange={(e) => setCandidateSearch(e.target.value)}
                    placeholder="Search name, code, email, position…"
                    className="w-full rounded-md border border-stone-200 bg-stone-50 py-2.5 pl-10 pr-9 text-sm text-stone-900 placeholder-stone-400 outline-none transition focus:border-stone-500 focus:bg-white focus:ring-2 focus:ring-emerald-600/20"
                  />
                  {candidateSearch && (
                    <button
                      type="button"
                      onClick={() => setCandidateSearch('')}
                      className="absolute right-2.5 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full bg-stone-200 text-xs text-stone-600 hover:bg-stone-300"
                      title="Clear search"
                    >
                      ×
                    </button>
                  )}
                </div>
                <select
                  value={candidateStatusFilter}
                  onChange={(e) => setCandidateStatusFilter(e.target.value)}
                  className="rounded-md border border-stone-200 bg-stone-50 px-3 py-2.5 text-sm capitalize text-stone-700 outline-none focus:border-stone-500 focus:bg-white focus:ring-2 focus:ring-emerald-600/20"
                >
                  <option value="all">All statuses</option>
                  {candidateStatusOptions.map((s) => (
                    <option key={s} value={s}>
                      {s.charAt(0).toUpperCase() + s.slice(1)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {visibleCandidates.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                <div className="flex h-16 w-16 items-center justify-center rounded-lg bg-stone-100 p-2.5">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/hrm/candidate-search.png" alt="" aria-hidden="true" className="h-full w-full object-contain" draggable={false} />
                </div>
                <h3 className="mt-4 text-base font-semibold text-stone-900">
                  {candidates.length === 0 ? 'No candidates yet' : 'No matching candidates'}
                </h3>
                <p className="mt-1 max-w-sm text-sm text-stone-500">
                  {candidates.length === 0 ? 'Add your first candidate to start the hiring pipeline.' : 'Try a different keyword or status filter.'}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto lg:overflow-visible">
                <table className="min-w-full">
                  {isWidgetVisible('hrm-candidates-table-headings') && (
                    <thead>
                      <tr className="bg-stone-50/80 text-left text-[11px] font-semibold text-stone-500">
                        <th className="px-6 py-3">Candidate</th>
                        <th className="px-6 py-3">Contact</th>
                        <th className="px-6 py-3">Position</th>
                        <th className="px-6 py-3">Status</th>
                        <th className="px-6 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                  )}
                  <tbody className="divide-y divide-stone-100">
                    {visibleCandidates.map((candidate) => (
                      <tr key={candidate.id} className="group transition hover:bg-emerald-50/40">
                        <td className="whitespace-nowrap px-6 py-4">
                          <div className="flex items-center gap-3">
                            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${candidateAccentFor(`${candidate.first_name}${candidate.last_name}`)} text-sm font-bold text-white`}>
                              {candidateInitials(candidate)}
                            </span>
                            <div className="min-w-0">
                              <button
                                type="button"
                                onClick={() => openProfile(candidate)}
                                className="truncate font-semibold text-stone-900 hover:underline"
                              >
                                {candidate.first_name} {candidate.last_name}
                              </button>
                              <p className="text-xs text-stone-400">{candidate.candidate_code}</p>
                            </div>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-6 py-4 text-sm">
                          <p className="text-stone-700">{candidate.email || '—'}</p>
                          <p className="text-xs text-stone-400">{candidate.phone || '—'}</p>
                        </td>
                        <td className="px-6 py-4 text-sm text-stone-700">{candidate.position_applied || '—'}</td>
                        <td className="whitespace-nowrap px-6 py-4">
                          <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${getStatusColor(candidate.status)}`}>
                            {candidate.status}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-6 py-4 text-right">
                          {isWidgetVisible('hrm-candidates-row-action-buttons') && (
                            <div className="relative inline-flex items-center gap-1" ref={openMenuFor === candidate.id ? menuRef : undefined}>
                              <button
                                onClick={() => openProfile(candidate)}
                                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-stone-600 ring-1 ring-inset ring-stone-200 transition hover:bg-emerald-50 hover:text-emerald-700 hover:ring-emerald-200"
                              >
                                View
                              </button>
                              <button
                                onClick={() => handleEdit(candidate)}
                                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-stone-600 ring-1 ring-inset ring-stone-200 transition hover:bg-emerald-50 hover:text-emerald-700 hover:ring-emerald-200"
                              >
                                Edit
                              </button>
                              <button
                                aria-haspopup="menu"
                                aria-expanded={openMenuFor === candidate.id}
                                aria-controls={`row-menu-${candidate.id}`}
                                onClick={() => setOpenMenuFor(openMenuFor === candidate.id ? null : candidate.id)}
                                className="flex h-[30px] w-[30px] items-center justify-center rounded-lg text-stone-500 ring-1 ring-inset ring-stone-200 transition hover:bg-stone-100 hover:text-stone-900"
                                title="More actions"
                              >
                                <svg className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                                  <path d="M6 10a2 2 0 11-4 0 2 2 0 014 0zm6 0a2 2 0 11-4 0 2 2 0 014 0zm6 0a2 2 0 11-4 0 2 2 0 014 0z" />
                                </svg>
                              </button>
                              {openMenuFor === candidate.id && (
                                <div
                                  id={`row-menu-${candidate.id}`}
                                  role="menu"
                                  tabIndex={-1}
                                  className="absolute right-0 top-full z-30 mt-2 w-56 rounded-lg border border-stone-200 bg-white py-1 text-left shadow-lg"
                                >
                                  <button role="menuitem" onClick={() => { openScheduleInterview(candidate); setOpenMenuFor(null); }} className={menuItemClass}>
                                    {menuIcon('M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z')}Schedule interview
                                  </button>
                                  <button role="menuitem" onClick={() => { openDocs(candidate); setOpenMenuFor(null); }} className={menuItemClass}>
                                    {menuIcon('M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z')}Documents
                                  </button>
                                  <button role="menuitem" onClick={() => { openEducations(candidate); setOpenMenuFor(null); }} className={menuItemClass}>
                                    {menuIcon('M12 14l9-5-9-5-9 5 9 5zm0 0v6m-6-9.5V16l6 3 6-3v-5.5')}Education
                                  </button>
                                  <button role="menuitem" onClick={() => { openExperiences(candidate); setOpenMenuFor(null); }} className={menuItemClass}>
                                    {menuIcon('M21 13.255A23.931 23.931 0 0112 15c-3.183 0-6.22-.62-9-1.745M16 6V4a2 2 0 00-2-2h-4a2 2 0 00-2 2v2m4 6h.01M5 20h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z')}Career
                                  </button>
                                  {candidate.cv_path && (
                                    <button role="menuitem" onClick={() => { downloadCv(candidate); setOpenMenuFor(null); }} className={menuItemClass}>
                                      {menuIcon('M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4')}Download CV
                                    </button>
                                  )}
                                  {candidate.status === 'selected' && (
                                    <button role="menuitem" onClick={() => { handleGenerateAppointmentLetter(candidate); setOpenMenuFor(null); }} className={menuItemClass}>
                                      {menuIcon('M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z')}Generate letter
                                    </button>
                                  )}
                                  {candidate.appointment_letter_path && (
                                    <button role="menuitem" onClick={() => { downloadAppointmentLetter(candidate); setOpenMenuFor(null); }} className={menuItemClass}>
                                      {menuIcon('M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4')}Download letter
                                    </button>
                                  )}
                                  {(candidate.status === 'selected' || candidate.status === 'hired') && (
                                    <button role="menuitem" onClick={() => { setConvertingCandidate(candidate); setShowConvertForm(true); setOpenMenuFor(null); }} className={menuItemClass}>
                                      {menuIcon('M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z')}Convert to employee
                                    </button>
                                  )}
                                  <div className="my-1 h-px bg-stone-100" />
                                  <div className="px-3 py-2">
                                    <label className="mb-1 block text-xs font-medium text-stone-500">Status</label>
                                    <select
                                      value={candidate.status}
                                      onChange={(e) => { handleUpdateStatus(candidate.id, e.target.value); setOpenMenuFor(null); }}
                                      className="w-full rounded-md border border-stone-200 bg-white px-2 py-1.5 text-xs text-stone-700 hover:bg-stone-50"
                                    >
                                      {candidateStatusOptions.map((s) => (
                                        <option key={s} value={s}>
                                          {s.charAt(0).toUpperCase() + s.slice(1)}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                  <div className="my-1 h-px bg-stone-100" />
                                  <button
                                    role="menuitem"
                                    onClick={() => { handleDelete(candidate.id); setOpenMenuFor(null); }}
                                    className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm text-rose-600 hover:bg-rose-50"
                                  >
                                    <svg className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                    </svg>
                                    Delete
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
            )}
          </section>
        )}
      </main>

      {showSuperAdminConfirmModal && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-stone-950/50"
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
                  {candidateWidgetItems
                    .filter((item) => widgetVisibility[item.id] === false)
                    .map((item) => (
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
                  {candidateWidgetItems.filter((item) => widgetVisibility[item.id] === false).length === 0 && (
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
                  className="px-4 py-2 rounded-lg bg-stone-900 text-white hover:bg-stone-700 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {superAdminConfirmLoading ? 'Applying...' : 'Confirm & Lock'}
                </button>
              )}
              {superAdminModalMode === 'restore' && !restoreWidgetListVisible && (
                <button
                  onClick={showRestoreWidgetList}
                  disabled={superAdminConfirmLoading}
                  className="px-4 py-2 rounded-lg bg-stone-900 text-white hover:bg-stone-700 disabled:opacity-50"
                >
                  Show Hidden Widgets
                </button>
              )}
              {superAdminModalMode === 'unlock' && (
                <button
                  onClick={unlockWidgetControls}
                  disabled={superAdminConfirmLoading}
                  className="px-4 py-2 rounded-lg bg-stone-900 text-white hover:bg-stone-700 disabled:opacity-50"
                >
                  {superAdminConfirmLoading ? 'Unlocking...' : 'Unlock Widgets'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Notification Modal */}
      {showNotice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-stone-950/50" onClick={() => setShowNotice(false)} />
          <div className="relative bg-white rounded-lg shadow-xl w-full max-w-md p-6">
            <div className="flex items-start gap-3">
              <div className={
                noticeType === 'success' ? 'w-10 h-10 rounded-xl bg-green-100 text-green-700 flex items-center justify-center' :
                noticeType === 'error' ? 'w-10 h-10 rounded-xl bg-red-100 text-red-700 flex items-center justify-center' :
                'w-10 h-10 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center'
              }>
                {noticeType === 'success' ? '✓' : noticeType === 'error' ? '!' : 'i'}
              </div>
              <div className="flex-1">
                <h4 className="text-lg font-semibold text-stone-900">{noticeTitle}</h4>
                <p className="mt-1 text-sm text-stone-700">{noticeMessage}</p>
              </div>
              <button onClick={() => setShowNotice(false)} className="text-stone-500 hover:text-stone-700">✕</button>
            </div>
            <div className="mt-4 flex justify-end">
              <button onClick={() => setShowNotice(false)} className="px-4 py-2 rounded-lg bg-stone-900 text-white hover:bg-black">OK</button>
            </div>
          </div>
        </div>
      )}

      {/* Add/Edit Candidate Modal */}
      {showForm && isWidgetVisible('hrm-candidates-form-pane') && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="candidate-form-title">
          <div
            className="absolute inset-0 bg-stone-900/50"
            onClick={() => {
              setShowForm(false);
              resetForm();
              resetEditForm();
            }}
          />
          <div className="relative flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-stone-200 bg-white text-stone-900 shadow-xl">
            {/* Header */}
            <div className="flex items-center justify-between gap-4 border-b border-stone-200 px-6 py-4">
              {isWidgetVisible('hrm-candidates-form-heading') ? (
                <div>
                  <h3 id="candidate-form-title" className="text-lg font-semibold">
                    {editingCandidate ? `Edit ${editingCandidate.first_name} ${editingCandidate.last_name}` : 'Add new candidate'}
                  </h3>
                  <p className="text-sm text-stone-500">
                    Fields marked <span className="text-rose-600">*</span> are required. Everything else can be added later.
                  </p>
                </div>
              ) : (
                <span id="candidate-form-title" className="sr-only">Candidate form</span>
              )}
              <button
                type="button"
                onClick={() => {
                  setShowForm(false);
                  resetForm();
                  resetEditForm();
                }}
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
                {/* 1. Candidate */}
                <section className={formSection}>
                  <div>
                    <h4 className={formSectionTitle}>Candidate</h4>
                    <p className={formSectionHint}>Who is applying and for which role.</p>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="cand-first-name" className={formLabel}>
                        First name <span className="text-rose-600">*</span>
                      </label>
                      <input id="cand-first-name" type="text" value={firstName} onChange={(e) => setFirstName(e.target.value)} className={formInput} required />
                    </div>
                    <div>
                      <label htmlFor="cand-last-name" className={formLabel}>
                        Last name <span className="text-rose-600">*</span>
                      </label>
                      <input id="cand-last-name" type="text" value={lastName} onChange={(e) => setLastName(e.target.value)} className={formInput} required />
                    </div>
                    <div>
                      <label htmlFor="cand-position" className={formLabel}>
                        Position applied for <span className="text-rose-600">*</span>
                      </label>
                      <input
                        id="cand-position"
                        type="text"
                        list="cand-position-options"
                        value={positionApplied}
                        onChange={(e) => setPositionApplied(e.target.value)}
                        className={formInput}
                        placeholder="Type or pick a designation"
                        required
                      />
                      <datalist id="cand-position-options">
                        {designations.map((d) => (
                          <option key={d.id} value={d.name} />
                        ))}
                      </datalist>
                    </div>
                    <div>
                      <label htmlFor="cand-source" className={formLabel}>
                        Where they heard about the job
                      </label>
                      <input
                        id="cand-source"
                        type="text"
                        list="cand-source-options"
                        value={source}
                        onChange={(e) => setSource(e.target.value)}
                        className={formInput}
                        placeholder="e.g. LinkedIn, referral, job portal"
                      />
                      <datalist id="cand-source-options">
                        {['LinkedIn', 'Referral', 'Job portal', 'Newspaper', 'Company website', 'Walk-in', 'Facebook'].map((s) => (
                          <option key={s} value={s} />
                        ))}
                      </datalist>
                    </div>
                    {editingCandidate && (
                      <div>
                        <label htmlFor="cand-status" className={formLabel}>
                          Status
                        </label>
                        <select id="cand-status" value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className={formInput}>
                          <option value="applied">Applied</option>
                          <option value="shortlisted">Shortlisted</option>
                          <option value="interviewed">Interviewed</option>
                          <option value="selected">Selected</option>
                          <option value="rejected">Rejected</option>
                          <option value="hired">Hired</option>
                        </select>
                      </div>
                    )}
                  </div>
                </section>

                {/* 2. Contact */}
                <section className={formSection}>
                  <div>
                    <h4 className={formSectionTitle}>Contact</h4>
                    <p className={formSectionHint}>How to reach the candidate about interviews and offers.</p>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="cand-email" className={formLabel}>
                        Email <span className="text-rose-600">*</span>
                      </label>
                      <input id="cand-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={formInput} required />
                    </div>
                    <div>
                      <label htmlFor="cand-phone" className={formLabel}>
                        Phone <span className="text-rose-600">*</span>
                      </label>
                      <input id="cand-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className={formInput} placeholder="e.g. 0714545225" required />
                    </div>
                    <div>
                      <label htmlFor="cand-city" className={formLabel}>
                        City
                      </label>
                      <input id="cand-city" type="text" value={city} onChange={(e) => setCity(e.target.value)} className={formInput} placeholder="e.g. Colombo" />
                    </div>
                    <div className="sm:col-span-2">
                      <label htmlFor="cand-address" className={formLabel}>
                        Address
                      </label>
                      <textarea id="cand-address" value={address} onChange={(e) => setAddress(e.target.value)} rows={2} className={formInput} />
                    </div>
                  </div>
                </section>

                {/* 3. Experience */}
                <section className={formSection}>
                  <div>
                    <h4 className={formSectionTitle}>Experience and pay</h4>
                    <p className={formSectionHint}>Current job, experience and salary expectations.</p>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="cand-company" className={formLabel}>
                        Current company
                      </label>
                      <input id="cand-company" type="text" value={currentCompany} onChange={(e) => setCurrentCompany(e.target.value)} className={formInput} />
                    </div>
                    <div>
                      <label htmlFor="cand-designation" className={formLabel}>
                        Current job title
                      </label>
                      <input id="cand-designation" type="text" value={currentDesignation} onChange={(e) => setCurrentDesignation(e.target.value)} className={formInput} />
                    </div>
                    <div>
                      <label htmlFor="cand-years" className={formLabel}>
                        Years of experience
                      </label>
                      <input
                        id="cand-years"
                        type="number"
                        step="0.1"
                        min="0"
                        value={yearsOfExperience}
                        onChange={(e) => setYearsOfExperience(e.target.value)}
                        className={formInput}
                        placeholder="e.g. 3.5"
                      />
                    </div>
                    <div>
                      <label htmlFor="cand-notice" className={formLabel}>
                        Notice period (days)
                      </label>
                      <input
                        id="cand-notice"
                        type="number"
                        min="0"
                        value={noticePeriodDays}
                        onChange={(e) => setNoticePeriodDays(e.target.value)}
                        className={formInput}
                        placeholder="e.g. 30"
                      />
                    </div>
                    <div>
                      <label htmlFor="cand-current-salary" className={formLabel}>
                        Current salary (LKR)
                      </label>
                      <input
                        id="cand-current-salary"
                        type="number"
                        step="0.01"
                        min="0"
                        value={currentSalary}
                        onChange={(e) => setCurrentSalary(e.target.value)}
                        className={formInput}
                      />
                    </div>
                    <div>
                      <label htmlFor="cand-expected-salary" className={formLabel}>
                        Expected salary (LKR)
                      </label>
                      <input
                        id="cand-expected-salary"
                        type="number"
                        step="0.01"
                        min="0"
                        value={expectedSalary}
                        onChange={(e) => setExpectedSalary(e.target.value)}
                        className={formInput}
                        placeholder="e.g. 50000.00"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label htmlFor="cand-skills" className={formLabel}>
                        Skills
                      </label>
                      <textarea
                        id="cand-skills"
                        value={skills}
                        onChange={(e) => setSkills(e.target.value)}
                        rows={2}
                        className={formInput}
                        placeholder="Separate with commas, e.g. Excel, forklift licence, food hygiene"
                      />
                    </div>
                  </div>
                </section>

                {/* 4. Files and links */}
                <section className={formSection}>
                  <div>
                    <h4 className={formSectionTitle}>CV, photo and links</h4>
                    <p className={formSectionHint}>Optional. More documents can be added from the candidate&apos;s profile.</p>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="cand-cv" className={formLabel}>
                        CV
                      </label>
                      <input id="cand-cv" type="file" accept=".pdf,.doc,.docx" onChange={(e) => setCvFile(e.target.files?.[0] || null)} className={formFile} />
                      <p className="mt-1 text-xs text-stone-500">{cvFile ? cvFile.name : 'PDF or Word document.'}</p>
                    </div>
                    <div>
                      <label htmlFor="cand-photo" className={formLabel}>
                        Photo
                      </label>
                      <input id="cand-photo" type="file" accept="image/*" onChange={(e) => setPhotoFile(e.target.files?.[0] || null)} className={formFile} />
                      <p className="mt-1 text-xs text-stone-500">{photoFile ? photoFile.name : 'JPG or PNG.'}</p>
                    </div>
                    <div>
                      <label htmlFor="cand-linkedin" className={formLabel}>
                        LinkedIn
                      </label>
                      <input
                        id="cand-linkedin"
                        type="url"
                        value={linkedinUrl}
                        onChange={(e) => setLinkedinUrl(e.target.value)}
                        className={formInput}
                        placeholder="https://linkedin.com/in/…"
                      />
                    </div>
                    <div>
                      <label htmlFor="cand-portfolio" className={formLabel}>
                        Portfolio or website
                      </label>
                      <input
                        id="cand-portfolio"
                        type="url"
                        value={portfolioUrl}
                        onChange={(e) => setPortfolioUrl(e.target.value)}
                        className={formInput}
                        placeholder="https://"
                      />
                    </div>
                  </div>
                </section>

                {/* 5. Interview and offer (editing only) */}
                {editingCandidate && (
                  <section className={formSection}>
                    <div>
                      <h4 className={formSectionTitle}>Interview and offer</h4>
                      <p className={formSectionHint}>Fill in as the candidate moves through hiring.</p>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <label htmlFor="cand-interview-date" className={formLabel}>
                          Interview date
                        </label>
                        <input id="cand-interview-date" type="date" value={interviewDate} onChange={(e) => setInterviewDate(e.target.value)} className={formInput} />
                      </div>
                      <div>
                        <label htmlFor="cand-interview-time" className={formLabel}>
                          Interview time
                        </label>
                        <input id="cand-interview-time" type="time" value={interviewTime} onChange={(e) => setInterviewTime(e.target.value)} className={formInput} />
                      </div>
                      <div className="sm:col-span-2">
                        <label htmlFor="cand-interview-notes" className={formLabel}>
                          Interview notes
                        </label>
                        <textarea
                          id="cand-interview-notes"
                          value={interviewNotes}
                          onChange={(e) => setInterviewNotes(e.target.value)}
                          rows={2}
                          className={formInput}
                        />
                      </div>
                      <div>
                        <label htmlFor="cand-joining-date" className={formLabel}>
                          Joining date
                        </label>
                        <input id="cand-joining-date" type="date" value={joiningDate} onChange={(e) => setJoiningDate(e.target.value)} className={formInput} />
                      </div>
                      <div>
                        <label htmlFor="cand-offered-salary" className={formLabel}>
                          Offered salary (LKR)
                        </label>
                        <input
                          id="cand-offered-salary"
                          type="number"
                          step="0.01"
                          min="0"
                          value={offeredSalary}
                          onChange={(e) => setOfferedSalary(e.target.value)}
                          className={formInput}
                        />
                      </div>
                    </div>
                  </section>
                )}

                {/* 6. Notes */}
                <section className={formSection}>
                  <div>
                    <h4 className={formSectionTitle}>Notes</h4>
                    <p className={formSectionHint}>Anything else the hiring team should know.</p>
                  </div>
                  <div>
                    <label htmlFor="cand-notes" className="sr-only">
                      Notes
                    </label>
                    <textarea id="cand-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} className={formInput} />
                  </div>
                </section>
              </div>

              {isWidgetVisible('hrm-candidates-form-action-buttons') && (
                <div className="flex items-center justify-end gap-2 border-t border-stone-200 bg-stone-50 px-6 py-3">
                  <button
                    type="button"
                    onClick={() => {
                      setShowForm(false);
                      resetForm();
                      resetEditForm();
                    }}
                    className="inline-flex items-center justify-center rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 transition-colors hover:bg-stone-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={loading}
                    className="inline-flex items-center justify-center rounded-md bg-stone-900 px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-stone-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {loading ? 'Saving…' : editingCandidate ? 'Save changes' : 'Create candidate'}
                  </button>
                </div>
              )}
            </form>
          </div>
        </div>
      )}

      {/* Convert to Employee Modal */}
      {showConvertForm && convertingCandidate && isWidgetVisible('hrm-candidates-convert-pane') && (
        <div className="fixed inset-0 bg-stone-950/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="bg-stone-900 p-6">
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-3">
                  <div className="w-12 h-12 rounded-xl p-1.5 shrink-0 flex items-center justify-center bg-white ring-1 ring-stone-200 shadow-sm">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/icons/hrm/employee-id-card.png" alt="" aria-hidden="true" className="h-full w-full object-contain" draggable={false} />
                  </div>
                  <div>
                    {isWidgetVisible('hrm-candidates-convert-heading') && (
                      <>
                        <h3 className="text-xl font-bold text-white">
                          Convert to Employee
                        </h3>
                        <p className="text-white/80">
                          Transform candidate into employee
                        </p>
                      </>
                    )}
                  </div>
                </div>
                <button
                  onClick={() => {
                    setShowConvertForm(false);
                    resetConvertForm();
                  }}
                  className="w-10 h-10 bg-white/20 rounded-xl flex items-center justify-center text-white hover:bg-white/30 transition-colors"
                >
                  ✕
                </button>
              </div>
            </div>
            <div className="p-6">
              <form onSubmit={handleConvertToEmployee} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-stone-700 mb-2">
                    Department *
                  </label>
                  <select
                    value={convertDepartmentId}
                    onChange={(e) => setConvertDepartmentId(e.target.value)}
                    className="w-full px-4 py-3 border border-stone-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all duration-200 text-stone-900 bg-white"
                    required
                  >
                    <option value="">Select Department</option>
                    {departments.map((dept) => (
                      <option key={dept.id} value={dept.id}>
                        {dept.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-stone-700 mb-2">
                    Designation *
                  </label>
                  <select
                    value={convertDesignationId}
                    onChange={(e) => setConvertDesignationId(e.target.value)}
                    className="w-full px-4 py-3 border border-stone-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all duration-200 text-stone-900 bg-white"
                    required
                  >
                    <option value="">Select Designation</option>
                    {designations.map((desig) => (
                      <option key={desig.id} value={desig.id}>
                        {desig.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-stone-700 mb-2">
                    Branch *
                  </label>
                  <select
                    value={convertBranchId}
                    onChange={(e) => setConvertBranchId(e.target.value)}
                    className="w-full px-4 py-3 border border-stone-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all duration-200 text-stone-900 bg-white"
                    required
                  >
                    <option value="">Select Branch</option>
                    {branches.map((branch) => (
                      <option key={branch.id} value={branch.id}>
                        {branch.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-stone-700 mb-2">
                    Basic Salary *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={convertBasicSalary}
                    onChange={(e) => setConvertBasicSalary(e.target.value)}
                    className="w-full px-4 py-3 border border-stone-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all duration-200 text-stone-900 placeholder-stone-500"
                    required
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-stone-700 mb-2">
                    Commission (%)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="100"
                    value={convertCommission}
                    onChange={(e) => setConvertCommission(e.target.value)}
                    className="w-full px-4 py-3 border border-stone-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all duration-200 text-stone-900 placeholder-stone-500"
                    placeholder="e.g., 5.50 for 5.5%"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-stone-700 mb-2">
                    Commission Base
                  </label>
                  <select
                    value={convertCommissionBase}
                    onChange={(e) => setConvertCommissionBase(e.target.value as 'company_profit' | 'own_business' | '')}
                    className="w-full px-4 py-3 border border-stone-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all duration-200 text-stone-900 bg-white"
                  >
                    <option value="">Select Commission Base</option>
                    <option value="company_profit">Company Profit</option>
                    <option value="own_business">Own Business</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-stone-700 mb-2">
                    Join Date *
                  </label>
                  <input
                    type="date"
                    value={convertJoinDate}
                    onChange={(e) => setConvertJoinDate(e.target.value)}
                    className="w-full px-4 py-3 border border-stone-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all duration-200 text-stone-900"
                    required
                  />
                </div>

                {isWidgetVisible('hrm-candidates-convert-action-buttons') && (
                <div className="flex justify-end space-x-3 pt-6 border-t border-stone-100">
                  <button
                    type="button"
                    onClick={() => {
                      setShowConvertForm(false);
                      resetConvertForm();
                    }}
                    className="px-6 py-3 text-stone-600 border border-stone-300 rounded-xl hover:bg-stone-50 transition-all duration-200 font-medium"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={loading}
                    className="bg-stone-900 hover:bg-stone-700 text-white px-6 py-3 rounded-xl font-medium transition-all duration-300 shadow-lg hover:shadow-xl disabled:opacity-50 disabled:cursor-not-allowed disabled:transform-none"
                  >
                    {loading ? (
                      <div className="flex items-center space-x-2">
                        <span>Converting...</span>
                      </div>
                    ) : (
                      <span>Convert to Employee</span>
                    )}
                  </button>
                </div>
                )}
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Full Profile Modal */}
      {showProfileModal && isWidgetVisible('hrm-candidates-profile-pane') && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-stone-950/50" onClick={() => setShowProfileModal(false)} />
          <div className="relative bg-white rounded-lg shadow-xl w-full max-w-5xl p-6">
            <div className="flex items-start justify-between mb-4">
              <div>
                {isWidgetVisible('hrm-candidates-profile-heading') && (
                <h3 className="text-xl font-semibold text-stone-900 flex items-center gap-3">
                  {(profileCandidate?.photo_url || profileCandidate?.photo_path) ? (
                    <img
                      src={profileCandidate?.photo_url || `${API_URL}/storage/${profileCandidate?.photo_path}`}
                      alt="avatar"
                      className="w-10 h-10 rounded-full object-cover border border-stone-200"
                    />
                  ) : (
                    <span className="inline-flex w-10 h-10 items-center justify-center rounded-full bg-stone-900 text-white font-bold">
                      {profileCandidate?.first_name?.charAt(0)}{profileCandidate?.last_name?.charAt(0)}
                    </span>
                  )}
                  {profileCandidate ? `${profileCandidate.first_name} ${profileCandidate.last_name}` : 'Loading...'}
                </h3>
                )}
                {profileCandidate && (
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
                    <span className="px-2 py-0.5 rounded-md bg-stone-100 text-stone-700 font-mono">{profileCandidate.candidate_code}</span>
                    <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${getStatusColor(profileCandidate.status)}`}>{profileCandidate.status}</span>
                    <span className="text-stone-500">{profileCandidate.position_applied}</span>
                  </div>
                )}
              </div>
              <button onClick={() => setShowProfileModal(false)} className="text-stone-500 hover:text-stone-700">✕</button>
            </div>

            {profileLoading && (
              <div className="py-16 text-center text-stone-500">Loading profile…</div>
            )}

            {!profileLoading && profileCandidate && (
              <div className="space-y-6 max-h-[70vh] overflow-y-auto">
                {/* Overview */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="border rounded-xl p-4">
                    <div className="text-xs uppercase text-stone-500">Contact</div>
                    <div className="mt-2 text-sm text-stone-900">{profileCandidate.email}</div>
                    <div className="text-sm text-stone-700">{profileCandidate.phone}</div>
                    {profileCandidate.address && <div className="text-sm text-stone-700 mt-1">{profileCandidate.address}</div>}
                  </div>
                  <div className="border rounded-xl p-4">
                    <div className="text-xs uppercase text-stone-500">Interviews</div>
                    <div className="mt-2 text-sm text-stone-900">
                      {(profileCandidate.interviews?.length || 0) === 0 ? (
                        'No interviews yet'
                      ) : (
                        <>
                          <span>Total: {profileCandidate.interviews?.length}</span>
                          {(() => {
                            const latest = [...(profileCandidate.interviews || [])].sort((a,b)=>`${a.interview_date} ${a.interview_time}`.localeCompare(`${b.interview_date} ${b.interview_time}`)).slice(-1)[0];
                            return latest ? (
                              <div className="text-xs text-stone-600">Last: {formatDateDisplay(latest.interview_date)} {latest.interview_time} · Result: {latest.result || 'pending'}</div>
                            ) : null;
                          })()}
                        </>
                      )}
                    </div>
                  </div>
                  <div className="border rounded-xl p-4">
                    <div className="text-xs uppercase text-stone-500">Offer</div>
                    <div className="mt-2 text-sm text-stone-900">Expected: {profileCandidate.expected_salary ?? '—'}</div>
                    <div className="text-sm text-stone-900">Offered: {profileCandidate.offered_salary ?? '—'}</div>
                    <div className="text-sm text-stone-700">Joining: {formatDateDisplay(profileCandidate.joining_date, '—')}</div>
                  </div>
                </div>

                {/* Documents */}
                <div className="border rounded-lg">
                  <div className="px-4 py-3 border-b bg-stone-50 flex items-center justify-between">
                    <div className="text-sm font-semibold text-stone-900">Documents ({profileCandidate.documents?.length || 0})</div>
                  </div>
                  <div className="p-4 overflow-auto max-h-64">
                    {(profileCandidate.documents?.length || 0) === 0 ? (
                      <div className="text-sm text-stone-500">No documents uploaded.</div>
                    ) : (
                      <table className="min-w-full">
                        <thead className="bg-stone-50">
                          <tr>
                            <th className="text-left text-xs font-semibold text-stone-600 px-3 py-2">Type</th>
                            <th className="text-left text-xs font-semibold text-stone-600 px-3 py-2">Name</th>
                            <th className="text-left text-xs font-semibold text-stone-600 px-3 py-2">Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {profileCandidate.documents?.map((d) => (
                            <tr className="border-t" key={d.id}>
                              <td className="px-3 py-2 text-sm text-stone-700">{d.type}</td>
                              <td className="px-3 py-2 text-sm text-stone-700">{d.original_name || d.file_path}</td>
                              <td className="px-3 py-2 text-sm">
                                <button onClick={() => downloadDocument(d)} className="text-indigo-600 hover:underline">Download</button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>

                {/* Education */}
                <div className="border rounded-lg">
                  <div className="px-4 py-3 border-b bg-stone-50 flex items-center justify-between">
                    <div className="text-sm font-semibold text-stone-900">Education ({profileCandidate.educations?.length || 0})</div>
                  </div>
                  <div className="p-4 overflow-auto max-h-64">
                    {(profileCandidate.educations?.length || 0) === 0 ? (
                      <div className="text-sm text-stone-500">No education records.</div>
                    ) : (
                      <table className="min-w-full">
                        <thead className="bg-stone-50">
                          <tr>
                            <th className="text-left text-xs font-semibold text-stone-600 px-3 py-2">Institution</th>
                            <th className="text-left text-xs font-semibold text-stone-600 px-3 py-2">Degree</th>
                            <th className="text-left text-xs font-semibold text-stone-600 px-3 py-2">Period</th>
                          </tr>
                        </thead>
                        <tbody>
                          {profileCandidate.educations?.map((e) => (
                            <tr className="border-t" key={e.id}>
                              <td className="px-3 py-2 text-sm text-stone-700">{e.institution}</td>
                              <td className="px-3 py-2 text-sm text-stone-700">{e.degree || '-'} {e.field_of_study ? `(${e.field_of_study})` : ''}</td>
                              <td className="px-3 py-2 text-sm text-stone-700">{formatDateDisplay(e.start_date)} → {formatDateDisplay(e.end_date)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>

                {/* Career */}
                <div className="border rounded-lg">
                  <div className="px-4 py-3 border-b bg-stone-50 flex items-center justify-between">
                    <div className="text-sm font-semibold text-stone-900">Career History ({profileCandidate.experiences?.length || 0})</div>
                  </div>
                  <div className="p-4 overflow-auto max-h-64">
                    {(profileCandidate.experiences?.length || 0) === 0 ? (
                      <div className="text-sm text-stone-500">No experience records.</div>
                    ) : (
                      <table className="min-w-full">
                        <thead className="bg-stone-50">
                          <tr>
                            <th className="text-left text-xs font-semibold text-stone-600 px-3 py-2">Company</th>
                            <th className="text-left text-xs font-semibold text-stone-600 px-3 py-2">Role</th>
                            <th className="text-left text-xs font-semibold text-stone-600 px-3 py-2">Period</th>
                          </tr>
                        </thead>
                        <tbody>
                          {profileCandidate.experiences?.map((x) => (
                            <tr className="border-t" key={x.id}>
                              <td className="px-3 py-2 text-sm text-stone-700">{x.company}</td>
                              <td className="px-3 py-2 text-sm text-stone-700">{x.role}</td>
                              <td className="px-3 py-2 text-sm text-stone-700">{formatDateDisplay(x.start_date)} → {x.is_current ? 'Present' : formatDateDisplay(x.end_date)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>

                {/* Interviews list */}
                <div className="border rounded-lg">
                  <div className="px-4 py-3 border-b bg-stone-50 flex items-center justify-between">
                    <div className="text-sm font-semibold text-stone-900">Interviews ({profileCandidate.interviews?.length || 0})</div>
                    <div className="inline-flex items-center rounded-lg border border-stone-200 bg-white p-1">
                      <button
                        type="button"
                        onClick={() => setInterviewViewMode('scheduled')}
                        className={`px-3 py-1 text-xs font-medium rounded-md transition ${
                          interviewViewMode === 'scheduled'
                            ? 'bg-stone-900 text-white hover:bg-stone-700'
                            : 'text-stone-600 hover:bg-stone-100'
                        }`}
                      >
                        Scheduled
                      </button>
                      <button
                        type="button"
                        onClick={() => setInterviewViewMode('completed')}
                        className={`px-3 py-1 text-xs font-medium rounded-md transition ${
                          interviewViewMode === 'completed'
                            ? 'bg-stone-900 text-white hover:bg-stone-700'
                            : 'text-stone-600 hover:bg-stone-100'
                        }`}
                      >
                        Completed
                      </button>
                    </div>
                  </div>

                  {/* Scheduled Interviews (global) */}
                  <div className="border rounded-lg mt-6">
                    <div className="px-4 py-3 border-b bg-stone-50 flex items-center justify-between">
                      <div className="text-sm font-semibold text-stone-900">Scheduled Interviews ({upcomingInterviews.length})</div>
                      <button className="text-indigo-600 text-sm" onClick={() => fetchUpcomingInterviews()}>Refresh</button>
                    </div>
                    <div className="p-4 overflow-auto max-h-72">
                      {upcomingInterviews.length === 0 ? (
                        <div className="text-sm text-stone-500">No upcoming interviews.</div>
                      ) : (
                        <table className="min-w-full">
                          <thead className="bg-stone-50">
                            <tr>
                              <th className="text-left text-xs font-semibold text-stone-600 px-3 py-2">Date</th>
                              <th className="text-left text-xs font-semibold text-stone-600 px-3 py-2">Time</th>
                              <th className="text-left text-xs font-semibold text-stone-600 px-3 py-2">Candidate</th>
                              <th className="text-left text-xs font-semibold text-stone-600 px-3 py-2">Interviewers</th>
                              <th className="text-left text-xs font-semibold text-stone-600 px-3 py-2">Result</th>
                            </tr>
                          </thead>
                          <tbody>
                            {upcomingInterviews.map(iv => (
                              <tr key={iv.id} className="border-t">
                                <td className="px-3 py-2 text-sm text-stone-700">{formatDateDisplay(iv.interview_date)}</td>
                                <td className="px-3 py-2 text-sm text-stone-700">{iv.interview_time}</td>
                                <td className="px-3 py-2 text-sm text-stone-700">
                                  {/* Candidate name comes via interview->candidate in backend response */}
                                  {/* We typecast loosely here since Interview type doesn't include candidate; we rely on runtime */}
                                  {(iv as any).candidate ? `${(iv as any).candidate.first_name} ${(iv as any).candidate.last_name}` : '-'}
                                </td>
                                <td className="px-3 py-2 text-sm text-stone-700">
                                  <div className="flex flex-wrap gap-1">
                                    {(iv.interviewers || []).map(p => (
                                      <span key={p.id} className="inline-flex px-2 py-0.5 text-xs rounded-md bg-yellow-100 text-yellow-800">{p.first_name} {p.last_name}</span>
                                    ))}
                                  </div>
                                </td>
                                <td className="px-3 py-2 text-sm text-stone-700">{iv.result || 'pending'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  </div>
                  <div className="p-4 overflow-auto max-h-72">
                    {filterInterviewsByMode(profileCandidate.interviews || [], interviewViewMode).length === 0 ? (
                      <div className="text-sm text-stone-500">
                        {interviewViewMode === 'scheduled'
                          ? 'No scheduled interviews.'
                          : 'No completed interviews.'}
                      </div>
                    ) : (
                      <table className="min-w-full">
                        <thead className="bg-stone-50">
                          <tr>
                            <th className="text-left text-xs font-semibold text-stone-600 px-3 py-2">Date</th>
                            <th className="text-left text-xs font-semibold text-stone-600 px-3 py-2">Time</th>
                            <th className="text-left text-xs font-semibold text-stone-600 px-3 py-2">Interviewers</th>
                            <th className="text-left text-xs font-semibold text-stone-600 px-3 py-2">Score</th>
                            <th className="text-left text-xs font-semibold text-stone-600 px-3 py-2">Result</th>
                            <th className="text-left text-xs font-semibold text-stone-600 px-3 py-2">Notes</th>
                            <th className="text-left text-xs font-semibold text-stone-600 px-3 py-2">Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filterInterviewsByMode(profileCandidate.interviews || [], interviewViewMode).map((iv) => (
                            <tr key={iv.id} className="border-t">
                              <td className="px-3 py-2 text-sm text-stone-700">{formatDateDisplay(iv.interview_date)}</td>
                              <td className="px-3 py-2 text-sm text-stone-700">{iv.interview_time}</td>
                              <td className="px-3 py-2 text-sm text-stone-700">
                                <div className="flex flex-wrap gap-1">
                                  {(iv.interviewers || []).map(p => (
                                    <span key={p.id} className="inline-flex px-2 py-0.5 text-xs rounded-md bg-yellow-100 text-yellow-800">{p.first_name} {p.last_name}</span>
                                  ))}
                                </div>
                              </td>
                              <td className="px-3 py-2 text-sm text-stone-700">
                                <input
                                  type="number"
                                  step="0.01"
                                  defaultValue={iv.score ?? ''}
                                  onBlur={async (e) => {
                                    try {
                                      await axios.put(`${API_URL}/api/hr/candidates/${profileCandidate.id}/interviews/${iv.id}`, { score: e.target.value === '' ? null : parseFloat(e.target.value) }, {
                                        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
                                      });
                                    } catch (err: any) {
                                      console.error('Failed to update score', err?.response?.data || err?.message);
                                      showError('Failed to update score');
                                    }
                                  }}
                                  className="w-24 px-2 py-1 border rounded"
                                />
                              </td>
                              <td className="px-3 py-2 text-sm text-stone-700">
                                <select
                                  defaultValue={iv.result || 'pending'}
                                  onChange={async (e) => {
                                    try {
                                      await axios.put(`${API_URL}/api/hr/candidates/${profileCandidate.id}/interviews/${iv.id}`, { result: e.target.value }, {
                                        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
                                      });
                                    } catch (err: any) {
                                      console.error('Failed to update result', err?.response?.data || err?.message);
                                      showError('Failed to update result');
                                    }
                                  }}
                                  className="px-2 py-1 border rounded"
                                >
                                  <option value="pending">Pending</option>
                                  <option value="pass">Pass</option>
                                  <option value="fail">Fail</option>
                                </select>
                              </td>
                              <td className="px-3 py-2 text-sm text-stone-700">{iv.interview_notes || '-'}</td>
                              <td className="px-3 py-2 text-sm text-stone-700">
                                <button
                                  className="text-indigo-600 hover:underline"
                                  onClick={async () => {
                                    try {
                                      const res = await axios.get(`${API_URL}/api/hr/candidates/${profileCandidate.id}`, {
                                        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
                                      });
                                      setProfileCandidate(res.data as CandidateFull);
                                    } catch (err: any) {
                                      console.error('Failed to refresh interviews', err?.response?.data || err?.message);
                                    }
                                  }}
                                >Refresh</button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Schedule Interview Modal */}
      {showInterviewModal && activeCandidate && isWidgetVisible('hrm-candidates-interview-pane') && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-stone-950/50" onClick={() => setShowInterviewModal(false)} />
          <div className="relative bg-white rounded-lg shadow-xl w-full max-w-lg p-6">
            <div className="flex items-center justify-between mb-4">
              {isWidgetVisible('hrm-candidates-interview-heading') && (
                <h3 className="text-lg font-semibold text-stone-900">Schedule Interview - {activeCandidate.first_name} {activeCandidate.last_name}</h3>
              )}
              <button onClick={() => setShowInterviewModal(false)} className="text-stone-500 hover:text-stone-700">✕</button>
            </div>
            <form onSubmit={handleScheduleInterview} className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-stone-700 mb-2">Date *</label>
                  <input type="date" value={interviewDate} onChange={(e)=>setInterviewDate(e.target.value)} className="w-full px-3 py-2 border rounded-lg text-black" required />
                </div>
                <div>
                  <label className="block text-sm font-medium text-stone-700 mb-2">Time *</label>
                  <input type="time" value={interviewTime} onChange={(e)=>setInterviewTime(e.target.value)} className="w-full px-3 py-2 border rounded-lg text-black" required />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-stone-700 mb-2">Notes</label>
                <textarea value={interviewNotes} onChange={(e)=>setInterviewNotes(e.target.value)} rows={3} className="w-full px-3 py-2 border rounded-lg text-black" />
              </div>
              <div>
                <label className="block text-sm font-medium text-stone-700 mb-2">Assign Interviewers</label>
                <div className="max-h-40 overflow-auto border rounded-lg p-2">
                  {employeesOptions.length === 0 ? (
                    <div className="text-sm text-stone-500">No employees found</div>
                  ) : (
                    employeesOptions.map(emp => (
                      <label key={emp.id} className="flex items-center gap-2 py-1">
                        <input
                          type="checkbox"
                          checked={selectedInterviewers.includes(emp.id)}
                          onChange={(e)=>{
                            setSelectedInterviewers(prev => e.target.checked ? [...prev, emp.id] : prev.filter(id=>id!==emp.id));
                          }}
                        />
                        <span className="text-sm text-black">{emp.first_name} {emp.last_name} {emp.employee_code ? `(${emp.employee_code})` : ''}</span>
                      </label>
                    ))
                  )}
                </div>
              </div>
              {isWidgetVisible('hrm-candidates-interview-action-buttons') && (
              <div className="flex justify-end gap-3">
                <button type="button" onClick={()=>setShowInterviewModal(false)} className="px-4 py-2 border rounded-lg">Cancel</button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-stone-900 text-white hover:bg-stone-700">Schedule</button>
              </div>
              )}
            </form>
          </div>
        </div>
      )}

      {/* Documents Modal */}
      {showDocsModal && activeCandidate && isWidgetVisible('hrm-candidates-documents-pane') && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-stone-950/50" onClick={() => setShowDocsModal(false)} />
          <div className="relative bg-white rounded-lg shadow-xl w-full max-w-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              {isWidgetVisible('hrm-candidates-documents-heading') && (
                <h3 className="text-lg font-semibold text-stone-900">Documents - {activeCandidate.first_name} {activeCandidate.last_name}</h3>
              )}
              <button onClick={() => setShowDocsModal(false)} className="text-stone-500 hover:text-stone-700">✕</button>
            </div>
            <form onSubmit={uploadDocument} className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-4">
              <select value={docType} onChange={(e) => setDocType(e.target.value)} className="border rounded-lg p-2 md:col-span-1">
                <option value="cv">CV</option>
                <option value="birth_certificate">Birth Certificate</option>
                <option value="police_report">Police Report</option>
                <option value="certificate">Certificate</option>
                <option value="other">Other</option>
              </select>
              <input type="file" onChange={(e) => setDocFile(e.target.files?.[0] || null)} className="border rounded-lg p-2 md:col-span-2" />
              <button type="submit" className="bg-stone-900 text-white hover:bg-stone-700 rounded-lg px-4 py-2 hover:bg-teal-700">Upload</button>
              <input placeholder="Notes (optional)" value={docNotes} onChange={(e)=>setDocNotes(e.target.value)} className="border rounded-lg p-2 md:col-span-4" />
            </form>
            <div className="max-h-72 overflow-auto border rounded-xl">
              <table className="min-w-full">
                <thead className="bg-stone-50">
                  <tr>
                    <th className="text-left text-xs font-semibold text-stone-600 px-4 py-2">Type</th>
                    <th className="text-left text-xs font-semibold text-stone-600 px-4 py-2">Name</th>
                    <th className="text-left text-xs font-semibold text-stone-600 px-4 py-2">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {documents.map((d) => (
                    <tr key={d.id} className="border-t">
                      <td className="px-4 py-2 text-sm text-stone-700">{d.type}</td>
                      <td className="px-4 py-2 text-sm text-stone-700">{d.original_name || d.file_path}</td>
                      <td className="px-4 py-2 text-sm">
                        <button onClick={() => downloadDocument(d)} className="text-indigo-600 hover:underline mr-3">Download</button>
                        <button onClick={() => deleteDocument(d)} className="text-red-600 hover:underline">Delete</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Education Modal */}
      {showEduModal && activeCandidate && isWidgetVisible('hrm-candidates-education-pane') && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-stone-950/50" onClick={() => setShowEduModal(false)} />
          <div className="relative bg-white rounded-lg shadow-xl w-full max-w-3xl p-6">
            <div className="flex items-center justify-between mb-4">
              {isWidgetVisible('hrm-candidates-education-heading') && (
                <h3 className="text-lg font-semibold text-stone-900">Education - {activeCandidate.first_name} {activeCandidate.last_name}</h3>
              )}
              <button onClick={() => setShowEduModal(false)} className="text-stone-500 hover:text-stone-700">✕</button>
            </div>
            <form onSubmit={addEducation} className="grid grid-cols-1 md:grid-cols-6 gap-3 mb-4">
              <input value={eduInstitution} onChange={(e)=>setEduInstitution(e.target.value)} placeholder="Institution *" className="border rounded-lg p-2 md:col-span-2 text-stone-900" required />
              <input value={eduDegree} onChange={(e)=>setEduDegree(e.target.value)} placeholder="Degree" className="border rounded-lg p-2 md:col-span-2 text-stone-900" />
              <input value={eduField} onChange={(e)=>setEduField(e.target.value)} placeholder="Field of Study" className="border rounded-lg p-2 md:col-span-2 text-stone-900" />
              <input type="date" value={eduStart} onChange={(e)=>setEduStart(e.target.value)} className="border rounded-lg p-2 md:col-span-2 text-stone-900" />
              <input type="date" value={eduEnd} onChange={(e)=>setEduEnd(e.target.value)} className="border rounded-lg p-2 md:col-span-2 text-stone-900" />
              <input value={eduGrade} onChange={(e)=>setEduGrade(e.target.value)} placeholder="Grade" className="border rounded-lg p-2 md:col-span-2 text-stone-900" />
              <input value={eduDescription} onChange={(e)=>setEduDescription(e.target.value)} placeholder="Description" className="border rounded-lg p-2 md:col-span-6 text-stone-900" />
              <button type="submit" className="bg-sky-600 text-white rounded-lg px-4 py-2 hover:bg-sky-700 md:col-span-1">Add</button>
            </form>
            <div className="max-h-72 overflow-auto border rounded-xl">
              <table className="min-w-full">
                <thead className="bg-stone-50">
                  <tr>
                    <th className="text-left text-xs font-semibold text-stone-600 px-4 py-2">Institution</th>
                    <th className="text-left text-xs font-semibold text-stone-600 px-4 py-2">Degree</th>
                    <th className="text-left text-xs font-semibold text-stone-600 px-4 py-2">Period</th>
                    <th className="text-left text-xs font-semibold text-stone-600 px-4 py-2">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {educations.map((e) => (
                    <tr key={e.id} className="border-t">
                      <td className="px-4 py-2 text-sm text-stone-700">{e.institution}</td>
                      <td className="px-4 py-2 text-sm text-stone-700">{e.degree || '-'} {e.field_of_study ? `(${e.field_of_study})` : ''}</td>
                      <td className="px-4 py-2 text-sm text-stone-700">{formatDateDisplay(e.start_date)} → {formatDateDisplay(e.end_date)}</td>
                      <td className="px-4 py-2 text-sm">
                        <button onClick={() => removeEducation(e)} className="text-red-600 hover:underline">Delete</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Experience Modal */}
      {showExpModal && activeCandidate && isWidgetVisible('hrm-candidates-experience-pane') && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-stone-950/50" onClick={() => setShowExpModal(false)} />
          <div className="relative bg-white rounded-lg shadow-xl w-full max-w-3xl p-6">
            <div className="flex items-center justify-between mb-4">
              {isWidgetVisible('hrm-candidates-experience-heading') && (
                <h3 className="text-lg font-semibold text-stone-900">Career History - {activeCandidate.first_name} {activeCandidate.last_name}</h3>
              )}
              <button onClick={() => setShowExpModal(false)} className="text-stone-500 hover:text-stone-700">✕</button>
            </div>
            <form onSubmit={addExperience} className="grid grid-cols-1 md:grid-cols-6 gap-3 mb-4">
              <input value={expCompany} onChange={(e)=>setExpCompany(e.target.value)} placeholder="Company *" className="border rounded-lg p-2 md:col-span-2 text-stone-900" required />
              <input value={expRole} onChange={(e)=>setExpRole(e.target.value)} placeholder="Role *" className="border rounded-lg p-2 md:col-span-2 text-stone-900" required />
              <input type="date" value={expStart} onChange={(e)=>setExpStart(e.target.value)} className="border rounded-lg p-2 md:col-span-1 text-stone-900" />
              <input type="date" value={expEnd} onChange={(e)=>setExpEnd(e.target.value)} className="border rounded-lg p-2 md:col-span-1 text-stone-900" />
              <label className="flex items-center gap-2 md:col-span-2 text-sm text-stone-700">
                <input type="checkbox" checked={expCurrent} onChange={(e)=>setExpCurrent(e.target.checked)} /> Current Role
              </label>
              <input value={expResp} onChange={(e)=>setExpResp(e.target.value)} placeholder="Responsibilities" className="border rounded-lg p-2 md:col-span-3 text-stone-900" />
              <input value={expAch} onChange={(e)=>setExpAch(e.target.value)} placeholder="Achievements" className="border rounded-lg p-2 md:col-span-3 text-stone-900" />
              <button type="submit" className="bg-fuchsia-600 text-white rounded-lg px-4 py-2 hover:bg-fuchsia-700 md:col-span-1">Add</button>
            </form>
            <div className="max-h-72 overflow-auto border rounded-xl">
              <table className="min-w-full">
                <thead className="bg-stone-50">
                  <tr>
                    <th className="text-left text-xs font-semibold text-stone-600 px-4 py-2">Company</th>
                    <th className="text-left text-xs font-semibold text-stone-600 px-4 py-2">Role</th>
                    <th className="text-left text-xs font-semibold text-stone-600 px-4 py-2">Period</th>
                    <th className="text-left text-xs font-semibold text-stone-600 px-4 py-2">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {experiences.map((x) => (
                    <tr key={x.id} className="border-t">
                      <td className="px-4 py-2 text-sm text-stone-700">{x.company}</td>
                      <td className="px-4 py-2 text-sm text-stone-700">{x.role}</td>
                      <td className="px-4 py-2 text-sm text-stone-700">{formatDateDisplay(x.start_date)} → {x.is_current ? 'Present' : formatDateDisplay(x.end_date)}</td>
                      <td className="px-4 py-2 text-sm">
                        <button onClick={() => removeExperience(x)} className="text-red-600 hover:underline">Delete</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}