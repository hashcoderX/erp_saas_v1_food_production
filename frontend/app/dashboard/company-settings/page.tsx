'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import axios from '@/lib/http';
import { COUNTRIES, CURRENCIES, findCountry } from '@/lib/countries';
import CompliancePanel from './_components/CompliancePanel';
import SectionResetPanel from './_components/SectionResetPanel';

interface CompanyProfile {
  id: number;
  name: string;
  email: string;
  address?: string;
  phone?: string;
  telephone?: string;
  whatsapp_number?: string;
  epf_registration_number?: string | null;
  etf_registration_number?: string | null;
  tax_identification_number?: string | null;
  vat_registered?: boolean;
  vat_number?: string | null;
  vat_registered_from?: string | null;
  vat_rate?: number | string | null;
  vat_filing_period?: 'monthly' | 'quarterly' | null;
  website?: string;
  country?: string;
  currency?: string;
  logo_path?: string | null;
  logo_url?: string | null;
  current_cash_balance?: number;
  current_bank_balance?: number;
  current_cheque_balance?: number;
  bank_accounts?: AccountRow[];
  cheque_accounts?: AccountRow[];
  bank_name?: string;
  bank_account_no?: string;
  created_at?: string;
  updated_at?: string;
}

interface AccountRow {
  bank_name: string;
  account_no: string;
  current_balance: number;
}

const PROFILE_ID_KEY = 'company_profile_id';
const PROFILE_DATA_KEY = 'company_profile_data';

const toSafeStorageUrl = (value: string, apiBase: string): string => {
  const raw = String(value || '').trim();
  if (!raw) return '';

  const baseOrigin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : apiBase || '';

  if (raw.startsWith('/storage/')) {
    return `${baseOrigin}${raw}`;
  }

  if (raw.startsWith('http://') || raw.startsWith('https://')) {
    try {
      const parsed = new URL(raw);
      if (parsed.pathname.startsWith('/storage/')) {
        return `${baseOrigin}${parsed.pathname}${parsed.search || ''}`;
      }
    } catch {
      return raw;
    }
  }

  return raw;
};

export default function CompanySettingsPage() {
  const [token, setToken] = useState('');
  const [accessReady, setAccessReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [companies, setCompanies] = useState<CompanyProfile[]>([]);
  const [activeProfileId, setActiveProfileId] = useState<number | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [editingCompanyId, setEditingCompanyId] = useState<number | null>(null);
  const [resettingSystem, setResettingSystem] = useState(false);
  const [showResetModal, setShowResetModal] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [resetModalError, setResetModalError] = useState('');
  const [resetStatusMessage, setResetStatusMessage] = useState('');
  const [resetStatusType, setResetStatusType] = useState<'success' | 'error' | ''>('');
  const [showMessageModal, setShowMessageModal] = useState(false);
  const [messageModalTitle, setMessageModalTitle] = useState('');
  const [messageModalBody, setMessageModalBody] = useState('');
  const [messageModalTone, setMessageModalTone] = useState<'success' | 'error'>('error');

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [telephone, setTelephone] = useState('');
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [epfRegNo, setEpfRegNo] = useState('');
  const [etfRegNo, setEtfRegNo] = useState('');
  const [taxIdNo, setTaxIdNo] = useState('');
  const [vatRegistered, setVatRegistered] = useState(false);
  const [vatNumber, setVatNumber] = useState('');
  const [vatFrom, setVatFrom] = useState('');
  const [vatRate, setVatRate] = useState('18');
  const [vatPeriod, setVatPeriod] = useState<'monthly' | 'quarterly'>('monthly');
  const [address, setAddress] = useState('');
  const [website, setWebsite] = useState('');
  const [country, setCountry] = useState('');
  const [currency, setCurrency] = useState('LKR');
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState('');
  const [logoPreviewIsObjectUrl, setLogoPreviewIsObjectUrl] = useState(false);
  const [logoPreviewError, setLogoPreviewError] = useState(false);

  const router = useRouter();

  const API_BASE = '';

  const normalizeLogoUrl = (company?: CompanyProfile | null): string => {
    if (!company) return '';

    const rawUrl = String(company.logo_url || '').trim();
    const rawPath = String(company.logo_path || '').trim();

    if (rawUrl) {
      if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
        return toSafeStorageUrl(rawUrl, API_BASE);
      }

      if (rawUrl.startsWith('/')) {
        return toSafeStorageUrl(`${API_BASE}${rawUrl}`, API_BASE);
      }

      return toSafeStorageUrl(`${API_BASE}/${rawUrl}`, API_BASE);
    }

    if (rawPath) {
      return toSafeStorageUrl(`${API_BASE}/storage/${rawPath.replace(/^\/+/, '')}`, API_BASE);
    }

    return '';
  };

  const setLogoPreviewValue = (value: string, isObjectUrl: boolean) => {
    if (logoPreviewIsObjectUrl && logoPreview && logoPreview !== value) {
      URL.revokeObjectURL(logoPreview);
    }

    setLogoPreview(value);
    setLogoPreviewIsObjectUrl(isObjectUrl);
    setLogoPreviewError(false);
  };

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

    const bootstrap = async () => {
      try {
        const userRes = await axios.get('/api/user', {
          headers: { Authorization: `Bearer ${token}` },
        });

        const userData = userRes.data || {};
        const employeeId = Number(userData?.employee_id || userData?.employee?.id || 0);
        const roleNames = [
          String(userData?.role || ''),
          ...(Array.isArray(userData?.roles)
            ? userData.roles.map((role: any) => String(role?.name || role || ''))
            : []),
        ]
          .join(' ')
          .toLowerCase();

        const adminUser =
          !employeeId ||
          roleNames.includes('super admin') ||
          roleNames.includes('superadmin') ||
          roleNames.includes('administrator') ||
          roleNames.includes('admin');

        setIsAdmin(adminUser);

        if (!adminUser) {
          router.push('/dashboard');
          return;
        }

        const profileIdRaw = localStorage.getItem(PROFILE_ID_KEY);
        if (profileIdRaw) {
          const parsed = Number(profileIdRaw);
          if (parsed > 0) setActiveProfileId(parsed);
        }

        await fetchCompanies(token);
      } catch (error) {
        console.error('Error loading company settings access:', error);
        router.push('/dashboard');
      } finally {
        setAccessReady(true);
      }
    };

    bootstrap();
  }, [token, router]);

  const fetchCompanies = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;

    try {
      setLoading(true);
      const res = await axios.get('/api/companies', {
        headers: { Authorization: `Bearer ${tokenToUse}` },
      });

      const rowsRaw = Array.isArray(res.data) ? res.data : (res.data?.data || []);
      const rows = rowsRaw.map((company: CompanyProfile) => ({
        ...company,
        logo_url: normalizeLogoUrl(company),
      }));
      setCompanies(rows);

      if (rows.length > 0 && !activeProfileId) {
        const first = rows[0];
        setActiveCompanyProfile(first);
      }
    } catch (error) {
      console.error('Error fetching companies:', error);
      setCompanies([]);
    } finally {
      setLoading(false);
    }
  };

  const activeCompany = useMemo(
    () => companies.find((company) => Number(company.id) === Number(activeProfileId)) || null,
    [companies, activeProfileId]
  );

  const formatMoney = (value?: number) =>
    Number(value || 0).toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  const setActiveCompanyProfile = (company: CompanyProfile) => {
    const normalizedCompany: CompanyProfile = {
      ...company,
      logo_url: normalizeLogoUrl(company),
    };

    setActiveProfileId(company.id);
    localStorage.setItem(PROFILE_ID_KEY, String(company.id));
    localStorage.setItem(PROFILE_DATA_KEY, JSON.stringify(normalizedCompany));
  };

  const resetForm = () => {
    setEditingCompanyId(null);
    setName('');
    setEmail('');
    setPhone('');
    setTelephone('');
    setWhatsappNumber('');
    setEpfRegNo('');
    setEtfRegNo('');
    setTaxIdNo('');
    setVatRegistered(false);
    setVatNumber('');
    setVatFrom('');
    setVatRate('18');
    setVatPeriod('monthly');
    setAddress('');
    setWebsite('');
    setCountry('Sri Lanka');
    setCurrency('LKR');
    setLogoFile(null);
    setLogoPreviewValue('', false);
  };

  const openCreate = () => {
    resetForm();
    setShowForm(true);
  };

  const openEdit = (company: CompanyProfile) => {
    setEditingCompanyId(company.id);
    setName(company.name || '');
    setEmail(company.email || '');
    setPhone(company.phone || '');
    setTelephone(company.telephone || '');
    setWhatsappNumber(company.whatsapp_number || '');
    setEpfRegNo(company.epf_registration_number || '');
    setEtfRegNo(company.etf_registration_number || '');
    setTaxIdNo(company.tax_identification_number || '');
    setVatRegistered(Boolean(company.vat_registered));
    setVatNumber(company.vat_number || '');
    setVatFrom(company.vat_registered_from ? String(company.vat_registered_from).slice(0, 10) : '');
    setVatRate(company.vat_rate !== undefined && company.vat_rate !== null ? String(Number(company.vat_rate)) : '18');
    setVatPeriod(company.vat_filing_period === 'quarterly' ? 'quarterly' : 'monthly');
    setAddress(company.address || '');
    setWebsite(company.website || '');
    // Older profiles may have free-typed values ("srilanka", "lkr"); match them to the list where possible.
    setCountry(findCountry(company.country)?.name || company.country || '');
    setCurrency((company.currency || 'LKR').trim().toUpperCase());
    setLogoFile(null);
    setLogoPreviewValue(normalizeLogoUrl(company), false);
    setShowForm(true);
  };

  useEffect(() => {
    return () => {
      if (logoPreviewIsObjectUrl && logoPreview) {
        URL.revokeObjectURL(logoPreview);
      }
    };
  }, [logoPreview, logoPreviewIsObjectUrl]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();

    const payload = new FormData();
    payload.append('name', name);
    payload.append('email', email);
    if (phone.trim()) payload.append('phone', phone.trim());
    if (telephone.trim()) payload.append('telephone', telephone.trim());
    if (whatsappNumber.trim()) payload.append('whatsapp_number', whatsappNumber.trim());
    // Always sent, so a number can also be cleared.
    payload.append('epf_registration_number', epfRegNo.trim());
    payload.append('etf_registration_number', etfRegNo.trim());
    payload.append('tax_identification_number', taxIdNo.trim());
    payload.append('vat_registered', vatRegistered ? '1' : '0');
    payload.append('vat_number', vatRegistered ? vatNumber.trim() : '');
    payload.append('vat_registered_from', vatRegistered ? vatFrom : '');
    payload.append('vat_rate', vatRate || '18');
    payload.append('vat_filing_period', vatPeriod);
    if (address.trim()) payload.append('address', address.trim());
    if (website.trim()) payload.append('website', website.trim());
    if (country.trim()) payload.append('country', country.trim());
    if (currency.trim()) payload.append('currency', currency.trim());
    // Cash, bank and cheque balances are managed in Accounts; the profile never sends them,
    // so saving a profile cannot overwrite them.
    if (logoFile) payload.append('logo', logoFile);

    try {
      setSaving(true);

      if (editingCompanyId) {
        payload.append('_method', 'PUT');
        await axios.post(`/api/companies/${editingCompanyId}`, payload, {
          headers: { Authorization: `Bearer ${token}` },
        });
      } else {
        await axios.post('/api/companies', payload, {
          headers: { Authorization: `Bearer ${token}` },
        });
      }

      const savedName = name.trim();
      const wasEditing = Boolean(editingCompanyId);
      await fetchCompanies();
      setShowForm(false);
      resetForm();
      setMessageModalTone('success');
      setMessageModalTitle(wasEditing ? 'Company profile updated' : 'Company created');
      setMessageModalBody(
        wasEditing
          ? `${savedName} has been updated.`
          : `${savedName} has been created. You can now add employees, candidates and designations, and set up cash, bank and cheque accounts in Accounts.`
      );
      setShowMessageModal(true);
    } catch (error: any) {
      console.error('Error saving company profile:', error);
      setMessageModalTone('error');
      setMessageModalTitle('Save Failed');
      setMessageModalBody(error?.response?.data?.message || 'Failed to save company profile.');
      setShowMessageModal(true);
    } finally {
      setSaving(false);
    }
  };

  const handleResetSystem = async () => {
    if (resettingSystem) return;

    setResetModalError('');
    setResetConfirmText('');
    setShowResetModal(true);
  };

  const confirmSystemReset = async () => {
    if (resettingSystem) return;

    if (resetConfirmText.trim() !== 'RESET') {
      setResetModalError('Please type RESET exactly to continue.');
      return;
    }

    try {
      setResettingSystem(true);
      setResetModalError('');
      setResetStatusMessage('');
      setResetStatusType('');

      // Clearing every table takes much longer than a normal request, so allow up to 10 minutes.
      const res = await axios.post(
        '/api/system/reset',
        {},
        { headers: { Authorization: `Bearer ${token}` }, timeout: 10 * 60 * 1000 }
      );

      const nextToken = String(res?.data?.token || '').trim();

      localStorage.clear();
      if (nextToken) {
        localStorage.setItem('token', nextToken);
        setToken(nextToken);
      }

      setCompanies([]);
      setActiveProfileId(null);
      resetForm();
      setShowForm(false);
      setShowResetModal(false);
      setResetConfirmText('');

      setResetStatusType('success');
      setResetStatusMessage(res?.data?.message || 'System reset completed successfully.');
      await fetchCompanies(nextToken || token);
    } catch (error: any) {
      const timedOut = error?.code === 'ECONNABORTED' || /timeout/i.test(String(error?.message || ''));
      if (timedOut) {
        // The server keeps going even if the browser stops waiting; the old login is cleared by the reset.
        console.warn('System reset is taking longer than expected:', error);
        setShowResetModal(false);
        setResetStatusType('error');
        setResetStatusMessage('The reset is still finishing on the server. Wait a minute, then sign in again with your Super Admin account.');
      } else {
        console.error('Error resetting system:', error);
        setResetStatusType('error');
        setResetStatusMessage(error?.response?.data?.message || 'Failed to reset system.');
      }
    } finally {
      setResettingSystem(false);
    }
  };

  if (!token || !accessReady) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <PageSkeleton />
      </div>
    );
  }

  if (!isAdmin) {
    return null;
  }

  const primaryButton =
    'inline-flex items-center justify-center gap-2 rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60';
  const secondaryButton =
    'inline-flex items-center justify-center gap-2 rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 transition-colors hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60';
  const smallButton =
    'inline-flex items-center justify-center rounded-md border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 transition-colors hover:bg-stone-50';
  const inputClass =
    'w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder-stone-400 outline-none transition focus:border-stone-500 focus:ring-2 focus:ring-emerald-600/20';
  const labelClass = 'mb-1 block text-sm font-medium text-stone-700';
  const sectionClass = 'space-y-3 border-t border-stone-200 py-6 first:border-t-0 first:pt-0';
  const panelClass = 'rounded-lg border border-stone-200 bg-white';
  const activeLogo = activeCompany ? normalizeLogoUrl(activeCompany) : '';

  const detail = (label: string, value?: string | null) => (
    <div>
      <dt className="text-xs text-stone-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-stone-900">{value || <span className="text-stone-400">Not set</span>}</dd>
    </div>
  );

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900">
      <div className="w-full px-4 py-6 sm:px-6">
        {/* Page header, across both columns */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-stone-200 pb-5">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Company settings</h1>
            <p className="mt-1 text-sm text-stone-500">The company details printed on invoices, receipts and other documents.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => router.push('/dashboard')} className={secondaryButton}>
              Back to dashboard
            </button>
            <button type="button" onClick={openCreate} className={primaryButton}>
              Add company
            </button>
          </div>
        </div>

      <div className="grid gap-6 pt-6 lg:grid-cols-[minmax(0,1fr)_420px] 2xl:grid-cols-[minmax(0,1fr)_480px]">
      <div className="min-w-0">
        {/* Active company */}
        <section className={sectionClass}>
          <div>
            <h2 className="text-sm font-semibold">Company on documents</h2>
            <p className="mt-1 text-sm text-stone-500">This company&apos;s name, contacts and logo appear on invoices and printed documents.</p>
          </div>

          {activeCompany ? (
            <div className={panelClass}>
              <div className="flex items-start justify-between gap-4 border-b border-stone-200 px-5 py-4">
                <div className="flex min-w-0 items-center gap-4">
                  <div className="flex h-14 w-24 shrink-0 items-center justify-center overflow-hidden rounded-md border border-stone-200 bg-white p-1.5">
                    {activeLogo ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={activeLogo} alt={`${activeCompany.name} logo`} className="max-h-full max-w-full object-contain" />
                    ) : (
                      <span className="text-xs text-stone-400">No logo</span>
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-base font-semibold text-stone-900">{activeCompany.name}</p>
                    <p className="truncate text-sm text-stone-500">{activeCompany.email}</p>
                  </div>
                </div>
                <button type="button" onClick={() => openEdit(activeCompany)} className={smallButton}>
                  Edit
                </button>
              </div>
              <dl className="grid grid-cols-1 gap-x-6 gap-y-4 px-5 py-4 sm:grid-cols-2">
                {detail('Phone', activeCompany.phone)}
                {detail('Telephone', activeCompany.telephone)}
                {detail('WhatsApp', activeCompany.whatsapp_number)}
                {detail('EPF registration no.', activeCompany.epf_registration_number || undefined)}
                {detail('ETF registration no.', activeCompany.etf_registration_number || undefined)}
                {detail('Tax identification no. (TIN)', activeCompany.tax_identification_number || undefined)}
                {detail(
                  'VAT',
                  activeCompany.vat_registered
                    ? `Registered${activeCompany.vat_number ? ` · ${activeCompany.vat_number}` : ''} · ${Number(activeCompany.vat_rate ?? 18)}%${activeCompany.vat_registered_from ? ` from ${String(activeCompany.vat_registered_from).slice(0, 10)}` : ''} · ${activeCompany.vat_filing_period === 'quarterly' ? 'quarterly' : 'monthly'} returns`
                    : 'Not VAT registered'
                )}
                {detail('Website', activeCompany.website)}
                {detail('Country', activeCompany.country)}
                {detail('Currency', activeCompany.currency)}
                <div className="sm:col-span-2">{detail('Address', activeCompany.address)}</div>
              </dl>
            </div>
          ) : (
            <div className={`${panelClass} px-5 py-8 text-center`}>
              <p className="text-sm text-stone-600">No company has been set up yet.</p>
              <button type="button" onClick={openCreate} className={`${primaryButton} mt-4`}>
                Add your company
              </button>
            </div>
          )}
        </section>

        {/* All profiles */}
        {companies.length > 1 && (
          <section className={sectionClass}>
            <div>
              <h2 className="text-sm font-semibold">All companies</h2>
              <p className="mt-1 text-sm text-stone-500">Choose which company is used on documents.</p>
            </div>
            <ul className={`${panelClass} divide-y divide-stone-200`}>
              {companies.map((company) => {
                const isActive = Number(company.id) === Number(activeProfileId);
                return (
                  <li key={company.id} className="flex flex-col gap-3 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-stone-900">
                        {company.name}
                        {isActive && <span className="ml-2 rounded bg-emerald-50 px-1.5 py-0.5 text-xs font-medium text-emerald-700">In use</span>}
                      </p>
                      <p className="truncate text-xs text-stone-500">
                        {[company.email, company.country].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-2">
                      {!isActive && (
                        <button type="button" onClick={() => setActiveCompanyProfile(company)} className={smallButton}>
                          Use on documents
                        </button>
                      )}
                      <button type="button" onClick={() => openEdit(company)} className={smallButton}>
                        Edit
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {loading && companies.length === 0 && <p className="border-t border-stone-200 py-8 text-sm text-stone-500">Loading companies…</p>}

        {/* Balances (read-only) */}
        {activeCompany && (
          <section className={sectionClass}>
            <div>
              <h2 className="text-sm font-semibold">Balances</h2>
              <p className="mt-1 text-sm text-stone-500">
                For reference. Cash, bank and cheque accounts are managed in{' '}
                <button type="button" onClick={() => router.push('/dashboard/accounts')} className="font-medium text-stone-900 underline underline-offset-2 hover:text-emerald-700">
                  Accounts
                </button>
                .
              </p>
            </div>
            <div className={panelClass}>
              <dl className="grid grid-cols-1 divide-y divide-stone-200 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                {[
                  { label: 'Cash', value: activeCompany.current_cash_balance, rows: [] as AccountRow[] },
                  { label: 'Bank', value: activeCompany.current_bank_balance, rows: activeCompany.bank_accounts || [] },
                  { label: 'Cheques', value: activeCompany.current_cheque_balance, rows: activeCompany.cheque_accounts || [] },
                ].map((b) => (
                  <div key={b.label} className="px-5 py-4">
                    <dt className="text-xs text-stone-500">
                      {b.label}
                      {b.rows.length > 0 && <span className="text-stone-400"> · {b.rows.length} account{b.rows.length === 1 ? '' : 's'}</span>}
                    </dt>
                    <dd className="mt-1 text-lg font-semibold tabular-nums text-stone-900">
                      {activeCompany.currency || ''} {formatMoney(b.value)}
                    </dd>
                    {b.rows.length > 0 && (
                      <ul className="mt-2 space-y-0.5">
                        {b.rows.map((row, index) => (
                          <li key={`${row.bank_name}-${row.account_no}-${index}`} className="flex justify-between gap-2 text-xs text-stone-500">
                            <span className="truncate">
                              {row.bank_name} {row.account_no}
                            </span>
                            <span className="tabular-nums">{formatMoney(Number(row.current_balance || 0))}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </dl>
            </div>
          </section>
        )}

        {/* Reset */}
        <section className={sectionClass}>
          <div>
            <h2 className="text-sm font-semibold text-rose-700">Reset data</h2>
            <p className="mt-1 text-sm text-stone-500">Clear one section, such as HRM or Production, or the whole system. Deleted data can&apos;t be brought back.</p>
          </div>
          <div className={`${panelClass} overflow-hidden border-rose-200`}>
            <SectionResetPanel
              token={token}
              onMessage={(tone, title, body) => {
                setMessageModalTone(tone);
                setMessageModalTitle(title);
                setMessageModalBody(body);
                setShowMessageModal(true);
              }}
              onDone={() => fetchCompanies(token)}
            />
          </div>
          <div className={`${panelClass} flex flex-col gap-4 border-rose-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between`}>
            <div>
              <p className="text-sm font-medium text-stone-900">Reset everything</p>
              <p className="mt-0.5 text-sm text-stone-600">Deletes all business data, including company profiles. Only the Super Admin login is kept.</p>
              {resetStatusMessage && (
                <p className={`mt-2 text-sm ${resetStatusType === 'success' ? 'text-emerald-700' : 'text-rose-700'}`}>{resetStatusMessage}</p>
              )}
            </div>
            <button
              type="button"
              onClick={handleResetSystem}
              disabled={resettingSystem}
              className="inline-flex shrink-0 items-center justify-center rounded-md border border-rose-300 bg-white px-4 py-2 text-sm font-medium text-rose-700 transition-colors hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {resettingSystem ? 'Resetting…' : 'Reset everything'}
            </button>
          </div>
        </section>
      </div>

      {/* Terms of use and compliance, in the right-hand column on wide screens */}
      <div className="lg:sticky lg:top-6 lg:self-start">
        <CompliancePanel country={activeCompany?.country} />
      </div>
      </div>
      </div>

      {/* Add / edit company */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/50 p-4">
          <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg bg-white shadow-xl">
            <div className="flex items-start justify-between gap-4 border-b border-stone-200 px-6 py-4">
              <div>
                <h3 className="text-base font-semibold text-stone-900">{editingCompanyId ? 'Edit company' : 'Add company'}</h3>
                <p className="mt-0.5 text-sm text-stone-500">Cash, bank and cheque accounts are set up in Accounts.</p>
              </div>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="rounded-md p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                aria-label="Close"
              >
                <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18 18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <form id="company-form" onSubmit={handleSave} className="flex-1 space-y-6 overflow-y-auto overscroll-contain px-6 py-5">
              <fieldset className="space-y-4">
                <legend className="text-sm font-semibold text-stone-900">Company</legend>
                <label className="block">
                  <span className={labelClass}>Company name *</span>
                  <input value={name} onChange={(e) => setName(e.target.value)} required className={inputClass} />
                </label>
                <label className="block">
                  <span className={labelClass}>Email *</span>
                  <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required className={inputClass} />
                </label>
              </fieldset>

              <fieldset className="space-y-4 border-t border-stone-200 pt-5">
                <legend className="text-sm font-semibold text-stone-900">Contact</legend>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <label>
                    <span className={labelClass}>Phone</span>
                    <input value={phone} onChange={(e) => setPhone(e.target.value)} className={inputClass} />
                  </label>
                  <label>
                    <span className={labelClass}>Telephone</span>
                    <input value={telephone} onChange={(e) => setTelephone(e.target.value)} className={inputClass} />
                  </label>
                  <label>
                    <span className={labelClass}>WhatsApp</span>
                    <input value={whatsappNumber} onChange={(e) => setWhatsappNumber(e.target.value)} className={inputClass} />
                  </label>
                </div>
                <div className="grid gap-4 sm:grid-cols-3">
                  <label>
                    <span className={labelClass}>EPF registration no.</span>
                    <input value={epfRegNo} onChange={(e) => setEpfRegNo(e.target.value)} placeholder="e.g. A/12345" className={inputClass} />
                  </label>
                  <label>
                    <span className={labelClass}>ETF registration no.</span>
                    <input value={etfRegNo} onChange={(e) => setEtfRegNo(e.target.value)} className={inputClass} />
                  </label>
                  <label>
                    <span className={labelClass}>Employer TIN</span>
                    <input value={taxIdNo} onChange={(e) => setTaxIdNo(e.target.value)} className={inputClass} />
                  </label>
                </div>
                <p className="-mt-2 text-xs text-stone-500">Shown on the EPF, ETF and APIT returns.</p>
                <fieldset className="rounded-lg border border-stone-200 p-4">
                  <legend className="px-1 text-sm font-medium text-stone-800">VAT</legend>
                  <label className="flex items-start gap-3">
                    <input type="checkbox" checked={vatRegistered} onChange={(e) => setVatRegistered(e.target.checked)} className="mt-1 h-4 w-4 rounded border-stone-300" />
                    <span>
                      <span className="block text-sm font-medium text-stone-800">This company is VAT registered</span>
                      <span className="block text-xs text-stone-500">
                        Leave this off if the business is not registered. When on, invoices become tax invoices with your VAT number, the general ledger separates VAT from sales and from purchases made from VAT-registered suppliers, and the VAT return report works out what to pay. Selling prices in the system are treated as including VAT.
                      </span>
                    </span>
                  </label>
                  {vatRegistered && (
                    <div className="mt-4 grid gap-4 sm:grid-cols-4">
                      <label className="sm:col-span-2">
                        <span className={labelClass}>VAT registration no.</span>
                        <input value={vatNumber} onChange={(e) => setVatNumber(e.target.value)} placeholder="e.g. 123456789-7000" className={inputClass} />
                      </label>
                      <label>
                        <span className={labelClass}>Registered from</span>
                        <input type="date" value={vatFrom} onChange={(e) => setVatFrom(e.target.value)} className={inputClass} />
                      </label>
                      <label>
                        <span className={labelClass}>VAT rate %</span>
                        <input type="number" min="0" max="100" step="0.01" value={vatRate} onChange={(e) => setVatRate(e.target.value)} className={inputClass} />
                      </label>
                      <label className="sm:col-span-2">
                        <span className={labelClass}>VAT returns</span>
                        <select value={vatPeriod} onChange={(e) => setVatPeriod(e.target.value as 'monthly' | 'quarterly')} className={inputClass}>
                          <option value="monthly">Monthly</option>
                          <option value="quarterly">Quarterly</option>
                        </select>
                      </label>
                      <p className="text-xs text-stone-500 sm:col-span-2 sm:self-end">
                        Sales and purchases dated before the registration date carry no VAT. Changing these settings re-posts sales and purchases in the general ledger.
                      </p>
                    </div>
                  )}
                </fieldset>
                <label className="block">
                  <span className={labelClass}>Website</span>
                  <input type="url" value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://" className={inputClass} />
                </label>
                <label className="block">
                  <span className={labelClass}>Address</span>
                  <textarea value={address} onChange={(e) => setAddress(e.target.value)} rows={3} className={`${inputClass} resize-none`} />
                </label>
              </fieldset>

              <fieldset className="space-y-4 border-t border-stone-200 pt-5">
                <legend className="text-sm font-semibold text-stone-900">Country and currency</legend>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label>
                    <span className={labelClass}>Country</span>
                    <select
                      value={country}
                      onChange={(e) => {
                        const value = e.target.value;
                        setCountry(value);
                        // Fill in the country's currency; it can still be changed.
                        const match = findCountry(value);
                        if (match) setCurrency(match.currency);
                      }}
                      className={inputClass}
                    >
                      <option value="">Select country</option>
                      {country && !findCountry(country) && <option value={country}>{country} (saved value)</option>}
                      {COUNTRIES.map((c) => (
                        <option key={c.code} value={c.name}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span className={labelClass}>Currency</span>
                    <select value={currency} onChange={(e) => setCurrency(e.target.value)} className={inputClass}>
                      {currency && !CURRENCIES.some((c) => c.code === currency) && <option value={currency}>{currency} (saved value)</option>}
                      {CURRENCIES.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.code} — {c.name}
                        </option>
                      ))}
                    </select>
                    {findCountry(country) && findCountry(country)!.currency !== currency && (
                      <span className="mt-1 block text-xs text-amber-700">
                        {country} normally uses {findCountry(country)!.currency}.
                      </span>
                    )}
                  </label>
                </div>
              </fieldset>

              <fieldset className="space-y-3 border-t border-stone-200 pt-5">
                <legend className="text-sm font-semibold text-stone-900">Logo</legend>
                <div className="flex items-center gap-4">
                  <div className="flex h-16 w-28 shrink-0 items-center justify-center overflow-hidden rounded-md border border-stone-200 bg-white p-1.5">
                    {logoPreview ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={logoPreview} alt="Logo preview" onError={() => setLogoPreviewError(true)} className="max-h-full max-w-full object-contain" />
                    ) : (
                      <span className="text-xs text-stone-400">No logo</span>
                    )}
                  </div>
                  <div className="min-w-0">
                    <label className={`${smallButton} cursor-pointer`}>
                      {logoPreview ? 'Change logo' : 'Upload logo'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/jpg,image/webp"
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0] || null;
                          setLogoFile(file);
                          if (file) {
                            setLogoPreviewValue(URL.createObjectURL(file), true);
                          } else {
                            setLogoPreviewValue(editingCompanyId ? normalizeLogoUrl(activeCompany) : '', false);
                          }
                        }}
                      />
                    </label>
                    <p className="mt-1.5 truncate text-xs text-stone-500">{logoFile ? logoFile.name : 'JPG, PNG or WEBP, up to 2 MB.'}</p>
                    {logoPreviewError && <p className="mt-1 text-xs text-rose-700">This image can&apos;t be previewed. Choose another file.</p>}
                  </div>
                </div>
              </fieldset>
            </form>

            <div className="flex justify-end gap-2 border-t border-stone-200 bg-stone-50 px-6 py-3">
              <button type="button" onClick={() => setShowForm(false)} disabled={saving} className={secondaryButton}>
                Cancel
              </button>
              <button type="submit" form="company-form" disabled={saving} className={primaryButton}>
                {saving ? 'Saving…' : editingCompanyId ? 'Save changes' : 'Add company'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reset confirmation */}
      {showResetModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-stone-950/50 p-4">
          <div className="w-full max-w-md overflow-hidden rounded-lg bg-white shadow-xl">
            <div className="px-5 pt-5">
              <h3 className="text-base font-semibold text-stone-900">Reset the whole system?</h3>
              <p className="mt-2 text-sm text-stone-600">All business data will be deleted. Only the Super Admin login is kept. This cannot be undone.</p>
              <label className="mt-4 block">
                <span className={labelClass}>
                  Type <span className="font-mono font-semibold">RESET</span> to confirm
                </span>
                <input value={resetConfirmText} onChange={(e) => setResetConfirmText(e.target.value)} placeholder="RESET" autoFocus className={inputClass} />
              </label>
              {resetModalError && <p className="mt-2 text-sm text-rose-700">{resetModalError}</p>}
            </div>
            <div className="mt-5 flex justify-end gap-2 border-t border-stone-200 bg-stone-50 px-5 py-3">
              <button
                type="button"
                onClick={() => {
                  if (resettingSystem) return;
                  setShowResetModal(false);
                  setResetConfirmText('');
                  setResetModalError('');
                }}
                className={secondaryButton}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmSystemReset}
                disabled={resettingSystem}
                className="inline-flex items-center justify-center rounded-md bg-rose-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {resettingSystem ? 'Resetting…' : 'Reset system'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Messages */}
      {showMessageModal && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-stone-950/50 p-4">
          <div className="w-full max-w-md overflow-hidden rounded-lg bg-white shadow-xl" role="alertdialog" aria-labelledby="company-message-title">
            <div className="flex items-start gap-3 px-5 pt-5">
              <span
                aria-hidden="true"
                className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white ${messageModalTone === 'success' ? 'bg-emerald-600' : 'bg-rose-600'}`}
              >
                {messageModalTone === 'success' ? '✓' : '!'}
              </span>
              <div>
                <h3 id="company-message-title" className="text-base font-semibold text-stone-900">
                  {messageModalTitle}
                </h3>
                <p className="mt-1 text-sm text-stone-600">{messageModalBody}</p>
              </div>
            </div>
            <div className="mt-5 flex justify-end border-t border-stone-200 bg-stone-50 px-5 py-3">
              <button type="button" onClick={() => setShowMessageModal(false)} autoFocus className={primaryButton}>
                OK
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
