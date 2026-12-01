'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import axios from '@/lib/http';
import { isAxiosError } from '@/lib/http';
import { createApiClient } from '../../../lib/apiClient';

interface CompanyAccountEntry {
  id: number;
  bank_name?: string;
  account_no?: string;
  current_balance?: number;
}

interface CompanyProfile {
  id: number;
  name: string;
  currency?: string;
  current_cash_balance?: number;
  current_bank_balance?: number;
  current_cheque_balance?: number;
  bank_accounts?: CompanyAccountEntry[];
  cheque_accounts?: CompanyAccountEntry[];
}

interface LedgerRow {
  amount?: number | string;
  type?: string;
}

interface GrnLedgerRow {
  payment_timing?: string;
  net_amount?: number | string;
  paid_amount?: number | string;
}

interface AdvanceLedgerRow {
  amount?: number | string;
  entry_type?: string;
}

type SuperAdminModalMode = 'apply' | 'restore' | 'unlock';
type WidgetVisibilityChange = { widget_key: string; is_visible: boolean };
const ACCOUNTS_DASHBOARD_REQUEST_TIMEOUT_MS = 45000;

export default function AccountsPage() {
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [companyBalances, setCompanyBalances] = useState<CompanyProfile[]>([]);
  const [cashBookBalance, setCashBookBalance] = useState(0);
  const [pettyBalance, setPettyBalance] = useState(0);
  const [deliveryBalance, setDeliveryBalance] = useState(0);
  const [grnPayableBalance, setGrnPayableBalance] = useState(0);
  const [advanceNetBalance, setAdvanceNetBalance] = useState(0);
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

  const router = useRouter();
  const api = useMemo(() => createApiClient(token), [token]);
  const isWidgetVisible = (widgetKey: string) => widgetVisibility[widgetKey] !== false;
  const accountsWidgetItems = [
    { id: 'accounts-nav-bar', name: 'Accounts Navigation Bar' },
    { id: 'accounts-hero-card', name: 'Accounts Hero Card' },
    { id: 'accounts-modules-grid', name: 'Accounts Modules Grid' },
    { id: 'accounts-module-grn-card', name: 'Accounts GRN Payment Control Card' },
    { id: 'accounts-module-main-card', name: 'Accounts Company Main Account Card' },
    { id: 'accounts-module-cheque-card', name: 'Accounts Cheque Registry Card' },
    { id: 'accounts-module-advance-card', name: 'Accounts Advance Payments Card' },
    { id: 'accounts-module-petty-card', name: 'Accounts Petty Cash Card' },
    { id: 'accounts-module-delivery-card', name: 'Accounts Delivery Cash Card' },
  ];

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) {
      router.push('/');
      return;
    }

    setToken(storedToken);
  }, [router]);

  const fetchWidgetVisibility = useCallback(async (authToken: string) => {
    if (!authToken) return;
    try {
      const response = await axios.get('/api/dashboard/widgets/me', {
        headers: {
          Authorization: `Bearer ${authToken}`,
          Accept: 'application/json',
        },
      });
      setWidgetVisibility(response.data?.data?.widgets || {});
      setWidgetControlsLocked(Boolean(response.data?.data?.widget_controls_locked));
    } catch {
      setWidgetVisibility({});
      setWidgetControlsLocked(false);
    }
  }, []);

  const calcBalanceFromRows = (rows: LedgerRow[]) => {
    if (!Array.isArray(rows)) return 0;
    return rows.reduce((sum, row) => {
      const amount = Number(row?.amount || 0);
      const type = String(row?.type || '');
      return type === 'in' ? sum + amount : sum - amount;
    }, 0);
  };

  const fetchLedgerBalance = async (endpoint: string) => {
    try {
      const res = await api.get(endpoint, {
        params: { per_page: 500 },
        timeout: ACCOUNTS_DASHBOARD_REQUEST_TIMEOUT_MS,
      });
      const payload = res.data;
      const rows = Array.isArray(payload)
        ? payload
        : (payload?.data?.data || payload?.data || []);
      return calcBalanceFromRows(Array.isArray(rows) ? rows : []);
    } catch (error) {
      console.error(`Failed to load ${endpoint}:`, error);
      return 0;
    }
  };

  useEffect(() => {
    if (!token) return;
    fetchWidgetVisibility(token);

    const loadAccountsDashboard = async () => {
      try {
        const [mainCashBalance, pettyCashBalance, deliveryCashBalance] = await Promise.all([
          fetchLedgerBalance('/main-cash-transactions'),
          fetchLedgerBalance('/petty-cash-transactions'),
          fetchLedgerBalance('/delivery-cash-transactions'),
        ]);

        setCashBookBalance(mainCashBalance);
        setPettyBalance(pettyCashBalance);
        setDeliveryBalance(deliveryCashBalance);

        const [grnResult, companiesResult, advanceResult] = await Promise.allSettled([
          api.get('/purchasing/grn', { timeout: ACCOUNTS_DASHBOARD_REQUEST_TIMEOUT_MS }),
          api.get('/companies', { timeout: ACCOUNTS_DASHBOARD_REQUEST_TIMEOUT_MS }),
          api.get('/advance-payments', { timeout: ACCOUNTS_DASHBOARD_REQUEST_TIMEOUT_MS }),
        ]);

        const grnRows =
          grnResult.status === 'fulfilled'
            ? (Array.isArray(grnResult.value.data)
              ? grnResult.value.data
              : (grnResult.value.data?.data || []))
            : [];

        const grnPayable = (Array.isArray(grnRows) ? grnRows : []).reduce((sum: number, grn: GrnLedgerRow) => {
          if (String(grn?.payment_timing || 'post_payment') !== 'post_payment') {
            return sum;
          }
          const net = Number(grn?.net_amount || 0);
          const paid = Number(grn?.paid_amount || 0);
          const balance = Math.max(net - paid, 0);
          return sum + balance;
        }, 0);
        setGrnPayableBalance(grnPayable);

        const advanceRows =
          advanceResult.status === 'fulfilled'
            ? (advanceResult.value.data?.data?.data ?? advanceResult.value.data?.data ?? [])
            : [];
        const netAdvance = (Array.isArray(advanceRows) ? advanceRows : []).reduce((sum: number, row: AdvanceLedgerRow) => {
          const amount = Number(row?.amount || 0);
          const entryType = String(row?.entry_type || 'out');
          return entryType === 'in' ? sum - amount : sum + amount;
        }, 0);
        setAdvanceNetBalance(netAdvance);

        const companyRows =
          companiesResult.status === 'fulfilled'
            ? (Array.isArray(companiesResult.value.data) ? companiesResult.value.data : (companiesResult.value.data?.data || []))
            : [];
        setCompanyBalances(Array.isArray(companyRows) ? companyRows : []);

        if (grnResult.status === 'rejected' || companiesResult.status === 'rejected' || advanceResult.status === 'rejected') {
          console.warn('One or more dashboard requests failed or timed out.', {
            grnError: grnResult.status === 'rejected' ? grnResult.reason : null,
            companiesError: companiesResult.status === 'rejected' ? companiesResult.reason : null,
            advanceError: advanceResult.status === 'rejected' ? advanceResult.reason : null,
          });
        }
      } catch (error) {
        if (isAxiosError(error) && error.response?.status === 401) {
          localStorage.removeItem('token');
          setToken('');
          router.push('/');
          return;
        }
        console.error('Error loading company balances:', error);
        setCashBookBalance(0);
        setPettyBalance(0);
        setDeliveryBalance(0);
        setGrnPayableBalance(0);
        setAdvanceNetBalance(0);
        setCompanyBalances([]);
      } finally {
        setLoading(false);
      }
    };

    loadAccountsDashboard();
  }, [token, fetchWidgetVisibility]);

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

  const openSuperAdminConfirmation = (changes: WidgetVisibilityChange[] = [], mode: SuperAdminModalMode = 'apply') => {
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
    if (superAdminModalMode !== 'apply' || !pendingWidgetChanges.length || !token) return;
    if (!superAdminEmail.trim() || !superAdminPassword) return;

    try {
      setSuperAdminConfirmLoading(true);
      for (const change of pendingWidgetChanges) {
        await axios.put('/api/dashboard/widgets/me', {
          widget_key: change.widget_key,
          is_visible: change.is_visible,
          super_admin_email: superAdminEmail.trim(),
          super_admin_password: superAdminPassword,
          lock_widget_controls: true,
        }, {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
          },
        });
      }
      setWidgetControlsLocked(true);
      setShowSuperAdminConfirmModal(false);
      setPendingWidgetChanges([]);
      setWidgetVisibilitySnapshot(null);
    } finally {
      setSuperAdminConfirmLoading(false);
    }
  };

  const showRestoreWidgetList = () => {
    const hiddenKeys = accountsWidgetItems.map((item) => item.id).filter((key) => widgetVisibility[key] === false);
    if (!hiddenKeys.length) return;
    openSuperAdminConfirmation(hiddenKeys.map((key) => ({ widget_key: key, is_visible: true })), 'restore');
    setRestoreWidgetListVisible(true);
  };

  const restoreHiddenWidgetOneByOne = async (widgetKey: string) => {
    if (!token || !superAdminEmail.trim() || !superAdminPassword) return;

    try {
      setRestoreWidgetLoadingKey(widgetKey);
      await axios.put('/api/dashboard/widgets/me', {
        widget_key: widgetKey,
        is_visible: true,
        super_admin_email: superAdminEmail.trim(),
        super_admin_password: superAdminPassword,
        lock_widget_controls: false,
      }, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
      });
      setWidgetVisibility((prev) => ({ ...prev, [widgetKey]: true }));
    } finally {
      setRestoreWidgetLoadingKey(null);
    }
  };

  const unlockWidgetControls = async () => {
    if (!token || !superAdminEmail.trim() || !superAdminPassword) return;
    const fallbackWidgetKey = accountsWidgetItems[0]?.id || 'accounts-hero-card';

    try {
      setSuperAdminConfirmLoading(true);
      await axios.put('/api/dashboard/widgets/me', {
        widget_key: fallbackWidgetKey,
        is_visible: isWidgetVisible(fallbackWidgetKey),
        super_admin_email: superAdminEmail.trim(),
        super_admin_password: superAdminPassword,
        lock_widget_controls: false,
      }, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
      });
      setWidgetControlsLocked(false);
      setShowSuperAdminConfirmModal(false);
      setPendingWidgetChanges([]);
      setWidgetVisibilitySnapshot(null);
    } finally {
      setSuperAdminConfirmLoading(false);
    }
  };

  const companySummary = useMemo(() => {
    const totalCash = companyBalances.reduce((sum, company) => sum + Number(company.current_cash_balance || 0), 0);
    const totalBank = companyBalances.reduce((sum, company) => sum + Number(company.current_bank_balance || 0), 0);
    const totalCheque = companyBalances.reduce((sum, company) => sum + Number(company.current_cheque_balance || 0), 0);

    return {
      totalCash,
      totalBank,
      totalCheque,
      grandTotal: totalCash + totalBank + totalCheque,
    };
  }, [companyBalances]);

  const modules = [
    {
      title: 'GRN Payment Control',
      widgetKey: 'accounts-module-grn-card',
      icon: '/icons/hrm/payslip.png',
      href: '/dashboard/accounts/grn-payments',
      desc: 'Settle GRN net amounts and track unpaid or partial supplier payments.',
      balance: grnPayableBalance,
      color: 'from-rose-500 to-pink-500',
    },
    {
      title: 'Company Main Accounts',
      widgetKey: 'accounts-module-main-card',
      icon: '/icons/modules/accounts.png',
      href: '/dashboard/accounts/main-account',
      desc: 'Live company balances (cash, bank, and cheque) from profile accounting data.',
      balance: companySummary.grandTotal,
      color: 'from-emerald-500 to-teal-500',
    },
    {
      title: 'Cheque Registry',
      widgetKey: 'accounts-module-cheque-card',
      icon: '/icons/hrm/certificate.png',
      href: '/dashboard/accounts/cheque-registry',
      desc: 'Register received cheques, deposit, track distribution cheques, and issue supplier cheques.',
      balance: companySummary.totalCheque,
      color: 'from-fuchsia-500 to-rose-500',
    },
    {
      title: 'Advance Payments',
      widgetKey: 'accounts-module-advance-card',
      icon: '/icons/hrm/salary-envelope.png',
      href: '/dashboard/accounts/advance-payments',
      desc: 'Manage supplier, employee, travel, contractor, rent, insurance, utility, and customer advances.',
      balance: advanceNetBalance,
      color: 'from-cyan-500 to-blue-500',
    },
    
    {
      title: 'Petty Cash Account',
      widgetKey: 'accounts-module-petty-card',
      icon: '/icons/hrm/employee-funds.png',
      href: '/dashboard/accounts/petty-cash',
      desc: 'Small expense accounting and petty cash replenishment.',
      balance: pettyBalance,
      color: 'from-amber-500 to-orange-500',
    },
    {
      title: 'Delivery Cash Account',
      widgetKey: 'accounts-module-delivery-card',
      icon: '/icons/modules/vehicle-loading.png',
      href: '/dashboard/accounts/delivery-cash',
      desc: 'Track delivery collections and settlement entries.',
      balance: deliveryBalance,
      color: 'from-violet-500 to-indigo-500',
    },
  ];

  if (!token || loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <PageSkeleton />
      </div>
    );
  }

  const fmt = (value: number) => value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const balances = [
    { label: 'Total balance', value: companySummary.grandTotal, strong: true },
    { label: 'Cash', value: companySummary.totalCash },
    { label: 'Bank', value: companySummary.totalBank },
    { label: 'Cheques in hand', value: companySummary.totalCheque },
  ];
  const hideBtn =
    'relative z-10 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600';

  return (
    <div className="space-y-8">
      {isWidgetVisible('accounts-hero-card') && (
        <section aria-label="Company balances" className="page-enter">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm text-stone-500">Live balances across all company accounts.</p>
            {!widgetControlsLocked && (
              <button type="button" onClick={() => stageWidgetVisibilityChange('accounts-hero-card', false)} className={hideBtn} aria-label="Hide balances" title="Hide">
                ×
              </button>
            )}
          </div>
          <dl className="grid grid-cols-2 rounded-lg border border-stone-200 bg-white lg:grid-cols-4 [&>div]:border-stone-100 max-lg:[&>div:nth-child(-n+2)]:border-b max-lg:[&>div:nth-child(odd)]:border-r lg:[&>div:not(:last-child)]:border-r">
            {balances.map((b) => (
              <div key={b.label} className="px-5 py-4">
                <dt className="text-sm text-stone-500">{b.label}</dt>
                <dd className={`mt-1 tabular-nums tracking-tight ${b.strong ? 'text-3xl font-semibold' : 'text-2xl font-medium'} ${b.value < 0 ? 'text-rose-700' : 'text-stone-900'}`}>
                  {fmt(b.value)}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {isWidgetVisible('accounts-modules-grid') && (
        <section aria-labelledby="accounts-sections-heading">
          <div className="flex items-center justify-between">
            <h2 id="accounts-sections-heading" className="text-sm font-medium text-stone-500">Books</h2>
            {!widgetControlsLocked && (
              <button type="button" onClick={() => stageWidgetVisibilityChange('accounts-modules-grid', false)} className={hideBtn} aria-label="Hide books" title="Hide">
                ×
              </button>
            )}
          </div>
          <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {modules.map((module, index) => {
              if (!isWidgetVisible(module.widgetKey)) return null;
              return (
                <div
                  key={module.title}
                  style={{ '--enter-delay': `${60 + index * 40}ms` } as React.CSSProperties}
                  className="page-enter group relative flex items-start gap-4 rounded-lg border border-stone-200 bg-white p-4 transition-colors hover:border-stone-300"
                >
                  <Link
                    href={module.href}
                    className="absolute inset-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                    aria-label={`Open ${module.title}`}
                  />
                  <img src={module.icon} alt="" aria-hidden="true" className="h-11 w-11 shrink-0 object-contain" draggable={false} />
                  <div className="min-w-0 flex-1">
                    <h3 className="text-[15px] font-semibold leading-snug text-stone-900">{module.title}</h3>
                    <p className="mt-0.5 text-sm leading-snug text-stone-500">{module.desc}</p>
                  </div>
                  {!widgetControlsLocked && (
                    <button
                      type="button"
                      onClick={() => stageWidgetVisibilityChange(module.widgetKey, false)}
                      className={`${hideBtn} -mr-1.5 -mt-1`}
                      aria-label={`Hide ${module.title}`}
                      title="Hide"
                    >
                      ×
                    </button>
                  )}
                </div>
              );
            })}
            <Link
              href="/dashboard/accounts/cash-book"
              className="page-enter group flex items-start gap-4 rounded-lg border border-stone-200 bg-white p-4 transition-colors hover:border-stone-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
            >
              <img src="/icons/modules/reports.png" alt="" aria-hidden="true" className="h-11 w-11 shrink-0 object-contain" draggable={false} />
              <div className="min-w-0 flex-1">
                <h3 className="text-[15px] font-semibold leading-snug text-stone-900">Cash Book</h3>
                <p className="mt-0.5 text-sm leading-snug text-stone-500">Transfer and withdrawal journal with debit and credit postings.</p>
              </div>
            </Link>
          </div>
        </section>
      )}

      {showSuperAdminConfirmModal && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-stone-900/50 p-4"><div className="w-full max-w-lg rounded-xl bg-white shadow-xl"><div className="border-b border-stone-200 px-5 py-4"><h3 className="text-base font-semibold text-stone-900">{superAdminModalMode === 'unlock' ? 'Unlock Widget Controls' : superAdminModalMode === 'restore' ? 'Restore Hidden Widgets' : 'Fix Widget Visibility'}</h3></div><div className="space-y-4 px-5 py-4"><div className="grid gap-3 md:grid-cols-2"><input type="email" value={superAdminEmail} onChange={(e) => setSuperAdminEmail(e.target.value)} placeholder="Super Admin Email" className="rounded-lg border border-stone-300 p-2 text-sm text-stone-900" /><input type="password" value={superAdminPassword} onChange={(e) => setSuperAdminPassword(e.target.value)} placeholder="Super Admin Password" className="rounded-lg border border-stone-300 p-2 text-sm text-stone-900" /></div>{superAdminModalMode === 'restore' && restoreWidgetListVisible && <div className="max-h-48 space-y-2 overflow-y-auto rounded-lg border border-stone-200 p-3">{accountsWidgetItems.filter((item) => widgetVisibility[item.id] === false).map((item) => <div key={item.id} className="flex items-center justify-between gap-2 rounded-md border border-stone-200 px-3 py-2"><span className="text-sm text-stone-700">{item.name}</span><button type="button" onClick={() => restoreHiddenWidgetOneByOne(item.id)} disabled={restoreWidgetLoadingKey === item.id} className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white disabled:opacity-60">{restoreWidgetLoadingKey === item.id ? 'Restoring...' : 'Restore'}</button></div>)}</div>}</div><div className="flex flex-wrap items-center justify-end gap-2 border-t border-stone-200 px-5 py-4"><button type="button" onClick={rollbackPendingWidgetChanges} className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50" disabled={superAdminConfirmLoading}>Cancel</button>{superAdminModalMode === 'restore' && <button type="button" onClick={showRestoreWidgetList} className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50" disabled={superAdminConfirmLoading}>Show Hidden Widgets</button>}<button type="button" onClick={superAdminModalMode === 'unlock' ? unlockWidgetControls : applyWidgetVisibilityChanges} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" disabled={superAdminConfirmLoading}>{superAdminConfirmLoading ? 'Processing...' : superAdminModalMode === 'unlock' ? 'Unlock Widgets' : superAdminModalMode === 'restore' ? 'Confirm Restore' : 'Confirm and Fix'}</button></div></div></div>}
    </div>
  );
}
