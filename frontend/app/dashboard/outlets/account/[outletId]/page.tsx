'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { isAxiosError } from '@/lib/http';
import { createApiClient } from '../../../../../lib/apiClient';

type OutletProfile = {
  id: number;
  name: string;
  code: string;
  manager_name?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  status?: 'active' | 'inactive';
};

type OutletBalances = {
  cash: number;
  bank: number;
  cheque: number;
};

type JournalEntry = {
  id: string;
  date: string;
  entry_type: 'debit' | 'credit';
  status?: 'pending' | 'accepted' | 'completed';
  account: 'cash' | 'bank' | 'cheque';
  account_label: string;
  company_name: string;
  debit_account: string;
  credit_account: string;
  amount: number;
  debit_amount: number;
  credit_amount: number;
  balance: number;
  total_balance: number;
  reference: string;
  note: string;
};

type PendingFundRequest = {
  id: string;
  date: string;
  status: 'pending';
  account: 'cash' | 'bank' | 'cheque';
  account_label: string;
  source_company_name: string;
  outlet_name: string;
  source_account: string;
  debit_account: string;
  credit_account: string;
  amount: number;
  debit_amount: number;
  credit_amount: number;
  reference: string;
  note: string;
};

type OutletJournalRow = {
  id: string;
  date: string;
  entry_type: 'debit' | 'credit';
  status: 'pending' | 'accepted' | 'completed';
  company_name: string;
  debit_account: string;
  debit_amount: number;
  credit_account: string;
  credit_amount: number;
  balance?: number;
  total_balance?: number;
  reference: string;
  pendingAccount?: 'cash' | 'bank' | 'cheque';
};

type OutletApiResponse = {
  success?: boolean;
  data?: OutletProfile;
};

type CompanyProfile = {
  id: number;
  name: string;
  current_cash_balance?: number;
  current_bank_balance?: number;
  current_cheque_balance?: number;
};

const JOURNAL_PAGE_SIZE = 10;

const money = (value: number) =>
  Number(value || 0).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const toAccountLabel = (account: 'cash' | 'bank' | 'cheque') => {
  if (account === 'cash') return 'Outlet Cash';
  if (account === 'bank') return 'Outlet Bank';
  return 'Outlet Cheque';
};

export default function OutletAccountPage() {
  const router = useRouter();
  const params = useParams<{ outletId: string }>();
  const outletId = String(params?.outletId || '');

  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [posting, setPosting] = useState(false);
  const [outlet, setOutlet] = useState<OutletProfile | null>(null);
  const [companies, setCompanies] = useState<CompanyProfile[]>([]);
  const [balances, setBalances] = useState<OutletBalances>({ cash: 0, bank: 0, cheque: 0 });
  const [journalEntries, setJournalEntries] = useState<JournalEntry[]>([]);
  const [pendingFunds, setPendingFunds] = useState<PendingFundRequest[]>([]);
  const [journalPage, setJournalPage] = useState(1);
  const [storageReady, setStorageReady] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [form, setForm] = useState({
    date: new Date().toISOString().split('T')[0],
    entryType: 'debit' as 'debit' | 'credit',
    account: 'cash' as 'cash' | 'bank' | 'cheque',
    amount: '',
    reference: '',
    note: '',
  });
  const [sendMainForm, setSendMainForm] = useState({
    companyId: '',
    targetAccount: 'cash' as 'cash' | 'bank' | 'cheque',
    amount: '',
    date: new Date().toISOString().split('T')[0],
    reference: '',
    note: '',
  });

  const api = useMemo(() => createApiClient(token), [token]);

  const balanceStorageKey = useMemo(() => `outlet_account_balances_${outletId}`, [outletId]);
  const journalStorageKey = useMemo(() => `outlet_account_journal_${outletId}`, [outletId]);
  const pendingFundsStorageKey = useMemo(() => `outlet_account_pending_funds_${outletId}`, [outletId]);

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) {
      router.push('/');
      return;
    }
    setToken(storedToken);
  }, [router]);

  useEffect(() => {
    if (!token || !outletId) return;

    const loadOutlet = async () => {
      try {
        setLoading(true);
        const response = await api.get<OutletApiResponse>(`/outlets/${outletId}`);
        const resolvedOutlet = response.data?.data || null;

        if (!resolvedOutlet) {
          setOutlet(null);
          setErrorMessage('Outlet not found.');
          return;
        }

        setOutlet(resolvedOutlet);
      } catch (error) {
        if (isAxiosError(error) && error.response?.status === 401) {
          localStorage.removeItem('token');
          setToken('');
          router.push('/');
          return;
        }
        console.error('Failed to load outlet profile:', error);
        setOutlet(null);
        setErrorMessage('Failed to load outlet profile.');
      } finally {
        setLoading(false);
      }
    };

    loadOutlet();
  }, [token, outletId, api, router]);

  useEffect(() => {
    if (!token) return;

    const loadCompanies = async () => {
      try {
        const response = await api.get('/companies');
        const data = Array.isArray(response.data) ? response.data : (response.data?.data || []);
        setCompanies(Array.isArray(data) ? data : []);
      } catch (error) {
        if (isAxiosError(error) && error.response?.status === 401) {
          localStorage.removeItem('token');
          setToken('');
          router.push('/');
          return;
        }
        console.error('Failed to load companies for outbound transfer:', error);
        setCompanies([]);
      }
    };

    loadCompanies();
  }, [token, api, router]);

  useEffect(() => {
    if (!companies.length) return;
    setSendMainForm((prev) => {
      if (prev.companyId) return prev;
      return {
        ...prev,
        companyId: String(companies[0].id),
      };
    });
  }, [companies]);

  useEffect(() => {
    if (!outletId) return;

    try {
      const rawBalances = localStorage.getItem(balanceStorageKey);
      const parsedBalances = rawBalances ? JSON.parse(rawBalances) : null;
      const nextBalances: OutletBalances = {
        cash: Number(parsedBalances?.cash || 0),
        bank: Number(parsedBalances?.bank || 0),
        cheque: Number(parsedBalances?.cheque || 0),
      };
      setBalances(nextBalances);

      const rawJournal = localStorage.getItem(journalStorageKey);
      const parsedJournal = rawJournal ? JSON.parse(rawJournal) : [];
      setJournalEntries(Array.isArray(parsedJournal) ? parsedJournal : []);

      const rawPendingFunds = localStorage.getItem(pendingFundsStorageKey);
      const parsedPendingFunds = rawPendingFunds ? JSON.parse(rawPendingFunds) : [];
      setPendingFunds(Array.isArray(parsedPendingFunds) ? parsedPendingFunds : []);
    } catch (error) {
      console.error('Failed to load outlet account storage:', error);
      setBalances({ cash: 0, bank: 0, cheque: 0 });
      setJournalEntries([]);
      setPendingFunds([]);
    } finally {
      setStorageReady(true);
    }
  }, [outletId, balanceStorageKey, journalStorageKey, pendingFundsStorageKey]);

  useEffect(() => {
    if (!storageReady || !outletId) return;
    localStorage.setItem(balanceStorageKey, JSON.stringify(balances));
  }, [balances, storageReady, outletId, balanceStorageKey]);

  useEffect(() => {
    if (!storageReady || !outletId) return;
    localStorage.setItem(journalStorageKey, JSON.stringify(journalEntries));
  }, [journalEntries, storageReady, outletId, journalStorageKey]);

  useEffect(() => {
    if (!storageReady || !outletId) return;
    localStorage.setItem(pendingFundsStorageKey, JSON.stringify(pendingFunds));
  }, [pendingFunds, storageReady, outletId, pendingFundsStorageKey]);

  const summary = useMemo(() => {
    const totalCash = Number(balances.cash || 0);
    const totalBank = Number(balances.bank || 0);
    const totalCheque = Number(balances.cheque || 0);
    return {
      totalCash,
      totalBank,
      totalCheque,
      grandTotal: totalCash + totalBank + totalCheque,
    };
  }, [balances]);

  const journalRows = useMemo<OutletJournalRow[]>(() => {
    const pendingRows: OutletJournalRow[] = pendingFunds.map((entry) => ({
      id: entry.id,
      date: entry.date,
      entry_type: 'debit',
      status: 'pending',
      company_name: entry.source_company_name,
      debit_account: entry.debit_account,
      debit_amount: Number(entry.amount || 0),
      credit_account: entry.credit_account,
      credit_amount: Number(entry.amount || 0),
      reference: entry.reference,
      pendingAccount: entry.account,
    }));

    const acceptedRows: OutletJournalRow[] = journalEntries.map((entry) => ({
      id: entry.id,
      date: entry.date,
      entry_type: entry.entry_type,
      status: entry.status || 'completed',
      company_name: entry.company_name,
      debit_account: entry.debit_account,
      debit_amount: Number(entry.debit_amount || 0),
      credit_account: entry.credit_account,
      credit_amount: Number(entry.credit_amount || 0),
      balance: entry.balance,
      total_balance: entry.total_balance,
      reference: entry.reference,
    }));

    return [...pendingRows, ...acceptedRows].sort((a, b) => {
      const at = new Date(a.date).getTime();
      const bt = new Date(b.date).getTime();
      return bt - at;
    });
  }, [pendingFunds, journalEntries]);

  const totalJournalPages = useMemo(
    () => Math.max(1, Math.ceil(journalRows.length / JOURNAL_PAGE_SIZE)),
    [journalRows.length]
  );

  const currentJournalPage = useMemo(
    () => Math.min(journalPage, totalJournalPages),
    [journalPage, totalJournalPages]
  );

  const paginatedEntries = useMemo(() => {
    const start = (currentJournalPage - 1) * JOURNAL_PAGE_SIZE;
    return journalRows.slice(start, start + JOURNAL_PAGE_SIZE);
  }, [journalRows, currentJournalPage]);

  const journalRangeStart = journalRows.length === 0 ? 0 : (currentJournalPage - 1) * JOURNAL_PAGE_SIZE + 1;
  const journalRangeEnd = Math.min(currentJournalPage * JOURNAL_PAGE_SIZE, journalRows.length);

  useEffect(() => {
    setJournalPage((prev) => Math.min(prev, totalJournalPages));
  }, [totalJournalPages]);

  const handlePostTransaction = () => {
    setErrorMessage('');
    setSuccessMessage('');

    const amount = Number(form.amount || 0);
    if (Number.isNaN(amount) || amount <= 0) {
      setErrorMessage('Amount must be greater than zero.');
      return;
    }

    const account = form.account;
    const previousBalance = Number(balances[account] || 0);

    if (form.entryType === 'credit' && previousBalance < amount) {
      setErrorMessage(`Insufficient ${account} balance for this credit entry.`);
      return;
    }

    try {
      setPosting(true);
      const nextAccountBalance = form.entryType === 'debit' ? previousBalance + amount : previousBalance - amount;
      const nextBalances: OutletBalances = {
        ...balances,
        [account]: nextAccountBalance,
      };

      const accountLabel = toAccountLabel(account);
      const reference = form.reference.trim() || `${form.entryType === 'debit' ? 'DR' : 'CR'}-${Date.now()}`;
      const note = form.note.trim() ||
        (form.entryType === 'debit'
          ? `Debit posted to ${accountLabel}`
          : `Credit posted from ${accountLabel}`);

      const nextTotalBalance = nextBalances.cash + nextBalances.bank + nextBalances.cheque;

      const entry: JournalEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        date: form.date,
        entry_type: form.entryType,
        status: 'completed',
        account,
        account_label: accountLabel,
        company_name: outlet?.name || `Outlet #${outletId}`,
        debit_account: form.entryType === 'debit' ? accountLabel : 'Adjustment Account',
        credit_account: form.entryType === 'credit' ? accountLabel : 'Adjustment Account',
        amount,
        debit_amount: form.entryType === 'debit' ? amount : 0,
        credit_amount: form.entryType === 'credit' ? amount : 0,
        balance: nextAccountBalance,
        total_balance: nextTotalBalance,
        reference,
        note,
      };

      setBalances(nextBalances);
      setJournalEntries((prev) => [entry, ...prev]);
      setJournalPage(1);

      setForm((prev) => ({
        ...prev,
        amount: '',
        reference: '',
        note: '',
      }));

      setSuccessMessage('Outlet transaction posted successfully.');
    } finally {
      setPosting(false);
    }
  };

  const handleAcceptPendingFund = (requestId: string) => {
    setErrorMessage('');
    setSuccessMessage('');

    const pending = pendingFunds.find((entry) => entry.id === requestId);
    if (!pending) {
      setErrorMessage('Pending request not found.');
      return;
    }

    const amount = Number(pending.amount || 0);
    const account = pending.account;
    const nextAccountBalance = Number(balances[account] || 0) + amount;
    const nextBalances: OutletBalances = {
      ...balances,
      [account]: nextAccountBalance,
    };

    const nextTotalBalance = nextBalances.cash + nextBalances.bank + nextBalances.cheque;

    const acceptedEntry: JournalEntry = {
      id: pending.id,
      date: pending.date,
      entry_type: 'debit',
      status: 'accepted',
      account,
      account_label: pending.account_label,
      company_name: pending.outlet_name || outlet?.name || `Outlet #${outletId}`,
      debit_account: pending.debit_account,
      credit_account: pending.credit_account,
      amount,
      debit_amount: amount,
      credit_amount: amount,
      balance: nextAccountBalance,
      total_balance: nextTotalBalance,
      reference: pending.reference,
      note: pending.note || `Fund accepted from ${pending.source_company_name}`,
    };

    const nextJournal = [acceptedEntry, ...journalEntries];
    const nextPendingFunds = pendingFunds.filter((entry) => entry.id !== requestId);

    setBalances(nextBalances);
    setJournalEntries(nextJournal);
    setPendingFunds(nextPendingFunds);
    setJournalPage(1);

    try {
      const mainJournalRaw = localStorage.getItem('accounts_internal_transfer_journal');
      const mainJournalParsed = mainJournalRaw ? JSON.parse(mainJournalRaw) : [];
      const nextMainJournal = Array.isArray(mainJournalParsed)
        ? mainJournalParsed.map((entry) =>
            entry?.id === requestId ? { ...entry, status: 'accepted' } : entry
          )
        : [];
      localStorage.setItem('accounts_internal_transfer_journal', JSON.stringify(nextMainJournal));
    } catch (error) {
      console.error('Failed to sync main transfer journal status:', error);
    }

    setSuccessMessage('Fund accepted and outlet account updated successfully.');
  };

  const handleSendFundToMain = () => {
    setErrorMessage('');
    setSuccessMessage('');

    const targetCompany = companies.find((company) => String(company.id) === sendMainForm.companyId);
    if (!targetCompany) {
      setErrorMessage('Please select the target main company account.');
      return;
    }

    const amount = Number(sendMainForm.amount || 0);
    if (Number.isNaN(amount) || amount <= 0) {
      setErrorMessage('Amount must be greater than zero.');
      return;
    }

    const sourceBalance = Number(balances[sendMainForm.targetAccount] || 0);
    if (sourceBalance < amount) {
      setErrorMessage(`Insufficient outlet ${sendMainForm.targetAccount} balance for this transfer.`);
      return;
    }

    const targetAccountLabel =
      sendMainForm.targetAccount === 'cash'
        ? 'Main Cash Account'
        : sendMainForm.targetAccount === 'bank'
          ? 'Main Bank Account'
          : 'Main Cheque Account';

    const requestId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const reference = sendMainForm.reference.trim() || `OTM-${Date.now()}`;
    const note = sendMainForm.note.trim();

    const pendingRequest = {
      id: requestId,
      date: sendMainForm.date,
      status: 'pending' as const,
      outlet_id: Number(outletId),
      outlet_name: outlet?.name || `Outlet #${outletId}`,
      company_id: targetCompany.id,
      company_name: targetCompany.name,
      target_account: sendMainForm.targetAccount,
      target_account_label: targetAccountLabel,
      amount,
      reference,
      note: note || `Pending transfer from outlet ${outlet?.name || outletId} to ${targetCompany.name}`,
    };

    const existingPendingRequests = (() => {
      try {
        const raw = localStorage.getItem('main_account_pending_fund_requests');
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    })();

    localStorage.setItem(
      'main_account_pending_fund_requests',
      JSON.stringify([pendingRequest, ...existingPendingRequests])
    );

    const nextBalances: OutletBalances = {
      ...balances,
      [sendMainForm.targetAccount]: sourceBalance - amount,
    };

    const nextTotalBalance = nextBalances.cash + nextBalances.bank + nextBalances.cheque;

    const sourceAccountLabel = toAccountLabel(sendMainForm.targetAccount);
    const sentEntry: JournalEntry = {
      id: requestId,
      date: sendMainForm.date,
      entry_type: 'credit',
      status: 'pending',
      account: sendMainForm.targetAccount,
      account_label: sourceAccountLabel,
      company_name: outlet?.name || `Outlet #${outletId}`,
      debit_account: targetAccountLabel,
      credit_account: sourceAccountLabel,
      amount,
      debit_amount: amount,
      credit_amount: amount,
      balance: Number(nextBalances[sendMainForm.targetAccount] || 0),
      total_balance: nextTotalBalance,
      reference,
      note: note || `Transfer sent to main account ${targetCompany.name}. Awaiting acceptance.`,
    };

    setBalances(nextBalances);
    setJournalEntries((prev) => [sentEntry, ...prev]);
    setJournalPage(1);

    setSendMainForm((prev) => ({
      ...prev,
      amount: '',
      reference: '',
      note: '',
    }));

    setSuccessMessage('Transfer sent to main account as pending. Main account must accept it.');
  };

  if (loading) {
    return <PageSkeleton />;
  }

  const inputCls = 'w-full rounded-lg border border-stone-300 p-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600';
  const labelCls = 'mb-1 block text-sm font-medium text-stone-700';
  const thCls = 'px-4 py-3 font-medium';
  const stats = [
    { label: 'Cash', value: summary.totalCash },
    { label: 'Bank', value: summary.totalBank },
    { label: 'Cheques', value: summary.totalCheque },
    { label: 'Total', value: summary.grandTotal },
  ];

  return (
    <div className="space-y-6">
      <div>
        <Link href="/dashboard/outlets/management" className="text-sm text-stone-500 hover:text-stone-800">
          ← All outlets
        </Link>
        <h2 className="mt-2 text-lg font-semibold text-stone-900">{outlet?.name || `Outlet #${outletId}`} account</h2>
        <p className="mt-1 text-sm text-stone-500">
          {outlet?.code || '—'} · {outlet?.status === 'inactive' ? 'Inactive' : 'Active'}. Entries here belong to this outlet only and are kept apart from the main company journal.
        </p>
      </div>

      <dl className="grid grid-cols-2 divide-stone-100 rounded-lg border border-stone-200 bg-white sm:grid-cols-4 sm:divide-x">
        {stats.map((stat, i) => (
          <div key={stat.label} className={`px-5 py-4 ${i < 2 ? 'border-b border-stone-100 sm:border-b-0' : ''} ${i % 2 === 0 ? 'border-r border-stone-100 sm:border-r-0' : ''}`}>
            <dt className="text-sm text-stone-500">{stat.label}</dt>
            <dd className={`mt-1 text-2xl tabular-nums tracking-tight text-stone-900 ${stat.label === 'Total' ? 'font-bold' : 'font-semibold'}`}>{money(stat.value)}</dd>
          </div>
        ))}
      </dl>

      {errorMessage ? (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{errorMessage}</div>
      ) : null}
      {successMessage ? (
        <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{successMessage}</div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-lg border border-stone-200 bg-white shadow-sm">
          <div className="border-b border-stone-200 px-5 py-4">
            <h3 className="font-semibold text-stone-900">Record a transaction</h3>
            <p className="mt-0.5 text-sm text-stone-500">A debit adds to the account, a credit takes from it.</p>
          </div>
          <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">
            <div>
              <label htmlFor="tx-type" className={labelCls}>Type</label>
              <select
                id="tx-type"
                value={form.entryType}
                onChange={(e) => setForm((prev) => ({ ...prev, entryType: e.target.value as 'debit' | 'credit' }))}
                className={inputCls}
              >
                <option value="debit">Debit (money in)</option>
                <option value="credit">Credit (money out)</option>
              </select>
            </div>
            <div>
              <label htmlFor="tx-account" className={labelCls}>Account</label>
              <select
                id="tx-account"
                value={form.account}
                onChange={(e) => setForm((prev) => ({ ...prev, account: e.target.value as 'cash' | 'bank' | 'cheque' }))}
                className={inputCls}
              >
                <option value="cash">Cash</option>
                <option value="bank">Bank</option>
                <option value="cheque">Cheques</option>
              </select>
            </div>
            <div>
              <label htmlFor="tx-date" className={labelCls}>Date</label>
              <input
                id="tx-date"
                type="date"
                value={form.date}
                onChange={(e) => setForm((prev) => ({ ...prev, date: e.target.value }))}
                className={inputCls}
              />
            </div>
            <div>
              <label htmlFor="tx-amount" className={labelCls}>Amount</label>
              <input
                id="tx-amount"
                type="number"
                min="0"
                step="0.01"
                value={form.amount}
                onChange={(e) => setForm((prev) => ({ ...prev, amount: e.target.value }))}
                placeholder="0.00"
                className={`${inputCls} tabular-nums`}
              />
            </div>
            <div>
              <label htmlFor="tx-ref" className={labelCls}>Reference <span className="font-normal text-stone-400">(optional)</span></label>
              <input
                id="tx-ref"
                type="text"
                value={form.reference}
                onChange={(e) => setForm((prev) => ({ ...prev, reference: e.target.value }))}
                className={inputCls}
              />
            </div>
            <div>
              <label htmlFor="tx-note" className={labelCls}>Narration <span className="font-normal text-stone-400">(optional)</span></label>
              <input
                id="tx-note"
                type="text"
                value={form.note}
                onChange={(e) => setForm((prev) => ({ ...prev, note: e.target.value }))}
                className={inputCls}
              />
            </div>
            <div className="sm:col-span-2">
              <button
                type="button"
                onClick={handlePostTransaction}
                disabled={posting}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {posting ? 'Posting…' : 'Post transaction'}
              </button>
            </div>
          </div>
        </section>

        <section className="rounded-lg border border-stone-200 bg-white shadow-sm">
          <div className="border-b border-stone-200 px-5 py-4">
            <h3 className="font-semibold text-stone-900">Send money to the main account</h3>
            <p className="mt-0.5 text-sm text-stone-500">It stays pending until the main account accepts it.</p>
          </div>
          <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">
            <div>
              <label htmlFor="send-company" className={labelCls}>Company</label>
              <select
                id="send-company"
                value={sendMainForm.companyId}
                onChange={(e) => setSendMainForm((prev) => ({ ...prev, companyId: e.target.value }))}
                className={inputCls}
              >
                <option value="">Choose a company</option>
                {companies.map((company) => (
                  <option key={company.id} value={String(company.id)}>
                    {company.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="send-from" className={labelCls}>Send from</label>
              <select
                id="send-from"
                value={sendMainForm.targetAccount}
                onChange={(e) =>
                  setSendMainForm((prev) => ({
                    ...prev,
                    targetAccount: e.target.value as 'cash' | 'bank' | 'cheque',
                  }))
                }
                className={inputCls}
              >
                <option value="cash">Outlet cash</option>
                <option value="bank">Outlet bank</option>
                <option value="cheque">Outlet cheques</option>
              </select>
            </div>
            <div>
              <label htmlFor="send-date" className={labelCls}>Date</label>
              <input
                id="send-date"
                type="date"
                value={sendMainForm.date}
                onChange={(e) => setSendMainForm((prev) => ({ ...prev, date: e.target.value }))}
                className={inputCls}
              />
            </div>
            <div>
              <label htmlFor="send-amount" className={labelCls}>Amount</label>
              <input
                id="send-amount"
                type="number"
                min="0"
                step="0.01"
                value={sendMainForm.amount}
                onChange={(e) => setSendMainForm((prev) => ({ ...prev, amount: e.target.value }))}
                placeholder="0.00"
                className={`${inputCls} tabular-nums`}
              />
            </div>
            <div>
              <label htmlFor="send-ref" className={labelCls}>Reference <span className="font-normal text-stone-400">(optional)</span></label>
              <input
                id="send-ref"
                type="text"
                value={sendMainForm.reference}
                onChange={(e) => setSendMainForm((prev) => ({ ...prev, reference: e.target.value }))}
                className={inputCls}
              />
            </div>
            <div>
              <label htmlFor="send-note" className={labelCls}>Narration <span className="font-normal text-stone-400">(optional)</span></label>
              <input
                id="send-note"
                type="text"
                value={sendMainForm.note}
                onChange={(e) => setSendMainForm((prev) => ({ ...prev, note: e.target.value }))}
                className={inputCls}
              />
            </div>
            <div className="sm:col-span-2">
              <button
                type="button"
                onClick={handleSendFundToMain}
                className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-semibold text-stone-800 hover:bg-stone-50"
              >
                Send for approval
              </button>
            </div>
          </div>
        </section>
      </div>

      <section className="rounded-lg border border-stone-200 bg-white shadow-sm">
        <div className="flex items-baseline justify-between gap-3 border-b border-stone-200 px-5 py-4">
          <h3 className="font-semibold text-stone-900">Journal</h3>
          <span className="text-sm text-stone-500">{journalRows.length === 1 ? '1 entry' : `${journalRows.length} entries`}</span>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-[980px] w-full text-sm">
            <thead className="bg-stone-50 text-left text-xs text-stone-500">
              <tr>
                <th className={thCls}>Date</th>
                <th className={thCls}>Type</th>
                <th className={thCls}>Outlet</th>
                <th className={thCls}>Debit</th>
                <th className={`${thCls} text-right`}>Debit amt.</th>
                <th className={thCls}>Credit</th>
                <th className={`${thCls} text-right`}>Credit amt.</th>
                <th className={`${thCls} text-right`}>Account bal.</th>
                <th className={`${thCls} text-right`}>Total bal.</th>
                <th className={thCls}>Status</th>
                <th className={thCls}>Reference</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {journalRows.length === 0 ? (
                <tr>
                  <td colSpan={11} className="p-8 text-center text-stone-500">No entries yet. Transactions you record above appear here.</td>
                </tr>
              ) : (
                paginatedEntries.map((entry) => (
                  <tr key={entry.id} className="hover:bg-stone-50">
                    <td className="whitespace-nowrap px-4 py-3 text-stone-600">{new Date(entry.date).toLocaleDateString()}</td>
                    <td className="px-4 py-3 capitalize text-stone-600">{entry.entry_type}</td>
                    <td className="px-4 py-3 font-medium text-stone-900">{entry.company_name}</td>
                    <td className="px-4 py-3 text-stone-700">{entry.debit_account}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-stone-900">{money(entry.debit_amount)}</td>
                    <td className="px-4 py-3 text-stone-700">{entry.credit_account}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-stone-900">{money(entry.credit_amount)}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-stone-600">{typeof entry.balance === 'number' ? money(entry.balance) : '—'}</td>
                    <td className="px-4 py-3 text-right font-medium tabular-nums text-stone-900">{typeof entry.total_balance === 'number' ? money(entry.total_balance) : '—'}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1.5 text-xs ${
                          entry.status === 'pending' ? 'text-amber-700' : entry.status === 'accepted' ? 'text-emerald-700' : 'text-stone-600'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            entry.status === 'pending' ? 'bg-amber-500' : entry.status === 'accepted' ? 'bg-emerald-500' : 'bg-stone-400'
                          }`}
                        />
                        {entry.status === 'pending' ? 'Pending' : entry.status === 'accepted' ? 'Accepted' : 'Posted'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-stone-600">
                      <div className="flex items-center gap-3">
                        <span>{entry.reference || '—'}</span>
                        {entry.status === 'pending' ? (
                          <button
                            type="button"
                            onClick={() => handleAcceptPendingFund(entry.id)}
                            className="whitespace-nowrap text-sm font-medium text-emerald-700 hover:underline"
                          >
                            Accept
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {journalRows.length > JOURNAL_PAGE_SIZE && (
          <div className="flex flex-col gap-3 border-t border-stone-200 px-5 py-3 text-sm text-stone-600 sm:flex-row sm:items-center sm:justify-between">
            <p className="tabular-nums">
              {journalRangeStart}–{journalRangeEnd} of {journalRows.length}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setJournalPage((prev) => Math.max(1, prev - 1))}
                disabled={currentJournalPage === 1}
                className="rounded-lg border border-stone-300 px-3 py-1.5 text-stone-700 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Previous
              </button>
              <span className="px-1 tabular-nums">
                Page {currentJournalPage} of {totalJournalPages}
              </span>
              <button
                type="button"
                onClick={() => setJournalPage((prev) => Math.min(totalJournalPages, prev + 1))}
                disabled={currentJournalPage === totalJournalPages}
                className="rounded-lg border border-stone-300 px-3 py-1.5 text-stone-700 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
