'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createApiClient } from '../../../../lib/apiClient';
import { isAxiosError } from '@/lib/http';

interface Supplier {
  id: number;
  name: string;
  outstanding_balance?: number;
}

interface PurchaseOrder {
  id: number;
  order_number: string;
  supplier: Supplier;
}

interface CompanyBankAccountOption {
  id: number;
  company_id: number;
  company_name: string;
  bank_name: string;
  account_no: string;
  current_balance: number;
}

interface CompanyOption {
  id: number;
  name: string;
  current_cash_balance: number;
  current_bank_balance: number;
  current_cheque_balance: number;
}

interface ApiCompanyRow {
  id?: number | string;
  name?: string;
  current_cash_balance?: number | string;
  current_bank_balance?: number | string;
  current_cheque_balance?: number | string;
  bank_accounts?: ApiBankAccountRow[];
  bankAccounts?: ApiBankAccountRow[];
}

interface ApiBankAccountRow {
  id?: number | string;
  bank_name?: string;
  account_no?: string;
  current_balance?: number | string;
}

interface GrnPaymentRecord {
  id: number;
  grn_number: string;
  received_date: string;
  total_amount: number;
  discount_amount: number;
  net_amount: number;
  paid_amount: number;
  payment_status: 'unpaid' | 'partial' | 'paid';
  payment_timing?: 'post_payment' | 'on_time';
  payment_type?: string | null;
  payment_reference?: string | null;
  payment_note?: string | null;
  paid_at?: string | null;
  pending_payment_amount?: number | string | null;
  purchase_order: PurchaseOrder;
  created_at: string;
}

/** What can still be raised: GRN total less approved payments and payments waiting for approval. */
const leftToRequest = (row: GrnPaymentRecord) =>
  Math.max(Number(row.net_amount || 0) - Number(row.paid_amount || 0) - Number(row.pending_payment_amount || 0), 0);

export default function GrnPaymentsPage() {
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [records, setRecords] = useState<GrnPaymentRecord[]>([]);
  const [statusFilter, setStatusFilter] = useState<'all' | 'unpaid' | 'partial' | 'paid'>('all');
  const [search, setSearch] = useState('');
  const [selectedGrn, setSelectedGrn] = useState<GrnPaymentRecord | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payType, setPayType] = useState<'cash' | 'bank_transfer' | 'bank_deposit' | 'cheque' | 'party_cheque' | 'card'>('cash');
  const [payBankAccountId, setPayBankAccountId] = useState('');
  const [payReference, setPayReference] = useState('');
  const [payBankName, setPayBankName] = useState('');
  const [payChequeNumber, setPayChequeNumber] = useState('');
  const [payChequeDate, setPayChequeDate] = useState('');
  const [payNote, setPayNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [bankAccounts, setBankAccounts] = useState<CompanyBankAccountOption[]>([]);
  const [companies, setCompanies] = useState<CompanyOption[]>([]);
  const [payCompanyId, setPayCompanyId] = useState('');
  const [sentMessage, setSentMessage] = useState('');

  const router = useRouter();
  const api = useMemo(() => createApiClient(token), [token]);

  const money = (value: number) =>
    Number(value || 0).toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  const fetchGrnRecords = async () => {
    try {
      const res = await api.get('/purchasing/grn');
      const rows = Array.isArray(res.data) ? res.data : (res.data?.data || []);
      const parsed = ((Array.isArray(rows) ? rows : []) as GrnPaymentRecord[])
        .filter((row) => (row.payment_timing || 'post_payment') === 'post_payment');
      parsed.sort((a, b) => {
        const dateA = new Date(a.created_at || a.received_date).getTime();
        const dateB = new Date(b.created_at || b.received_date).getTime();
        if (dateA !== dateB) return dateB - dateA;
        return b.id - a.id;
      });
      setRecords(parsed);
    } catch (error) {
      console.error('Failed to fetch GRN payment records:', error);
      setRecords([]);
    } finally {
      setLoading(false);
    }
  };

  const fetchCompanyBankAccounts = async () => {
    try {
      const res = await api.get('/companies');
      const rows = Array.isArray(res.data) ? res.data : (res.data?.data || []);
      const companyRows: ApiCompanyRow[] = Array.isArray(rows) ? rows : [];
      const normalizedCompanies = companyRows.map((company) => ({
        id: Number(company?.id || 0),
        name: String(company?.name || 'Company'),
        current_cash_balance: Number(company?.current_cash_balance || 0),
        current_bank_balance: Number(company?.current_bank_balance || 0),
        current_cheque_balance: Number(company?.current_cheque_balance || 0),
      })).filter((company: CompanyOption) => company.id > 0);

      setCompanies(normalizedCompanies);
      setPayCompanyId((prev) => prev || (normalizedCompanies[0] ? String(normalizedCompanies[0].id) : ''));

      const normalized = companyRows.flatMap((company) => {
        const companyName = String(company?.name || 'Company');
        const companyId = Number(company?.id || 0);
        const accounts = Array.isArray(company?.bank_accounts)
          ? company.bank_accounts
          : (Array.isArray(company?.bankAccounts) ? company.bankAccounts : []);

        return accounts.map((account) => ({
          id: Number(account?.id || 0),
          company_id: companyId,
          company_name: companyName,
          bank_name: String(account?.bank_name || ''),
          account_no: String(account?.account_no || ''),
          current_balance: Number(account?.current_balance || 0),
        }));
      }).filter((account: CompanyBankAccountOption) => account.id > 0);

      setBankAccounts(normalized);
    } catch (error) {
      console.error('Failed to fetch company bank accounts:', error);
      setBankAccounts([]);
      setCompanies([]);
    }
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
    fetchGrnRecords();
    fetchCompanyBankAccounts();
  }, [token]);

  const filteredRecords = useMemo(() => {
    const term = search.trim().toLowerCase();
    return records.filter((row) => {
      const matchesStatus = statusFilter === 'all' || row.payment_status === statusFilter;
      const matchesSearch =
        !term ||
        [row.grn_number, row.purchase_order?.order_number, row.purchase_order?.supplier?.name]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(term));

      return matchesStatus && matchesSearch;
    });
  }, [records, search, statusFilter]);

  const payableTotal = useMemo(() => {
    return filteredRecords.reduce((sum, row) => {
      const balance = Number(row.net_amount || 0) - Number(row.paid_amount || 0);
      return sum + Math.max(balance, 0);
    }, 0);
  }, [filteredRecords]);

  const autoDepositBankAccount = useMemo(() => {
    const companyId = Number(payCompanyId || 0);
    if (companyId <= 0) return null;

    const companyAccounts = bankAccounts.filter((account) => account.company_id === companyId);
    if (companyAccounts.length === 0) return null;

    return [...companyAccounts].sort(
      (a, b) => Number(b.current_balance || 0) - Number(a.current_balance || 0)
    )[0];
  }, [bankAccounts, payCompanyId]);

  const openPaymentModal = (row: GrnPaymentRecord) => {
    setSelectedGrn(row);
    setPayAmount('');
    setPayType('cash');
    setPayBankAccountId('');
    setPayReference('');
    setPayBankName('');
    setPayChequeNumber('');
    setPayChequeDate('');
    setPayNote('');
    setPayCompanyId((prev) => prev || (companies[0] ? String(companies[0].id) : ''));
    setErrorMessage('');
  };

  const closePaymentModal = () => {
    setSelectedGrn(null);
    setPayAmount('');
    setPayType('cash');
    setPayBankAccountId('');
    setPayReference('');
    setPayBankName('');
    setPayChequeNumber('');
    setPayChequeDate('');
    setPayNote('');
    setErrorMessage('');
  };

  const submitPayment = async () => {
    if (!selectedGrn) return;

    const amount = Number(payAmount || 0);
    const balance = leftToRequest(selectedGrn);
    const selectedCompany = companies.find((company) => company.id === Number(payCompanyId || 0));

    if (amount <= 0) {
      setErrorMessage('Enter a valid payment amount.');
      return;
    }

    if (amount > balance + 0.004) {
      setErrorMessage(`Only LKR ${money(balance)} is left to pay, counting payments waiting for approval.`);
      return;
    }

    if (payType === 'cheque' || payType === 'party_cheque') {
      if (!payBankName.trim() || !payChequeNumber.trim() || !payChequeDate) {
        setErrorMessage('For cheque payment, bank name, cheque number, and cheque date are required.');
        return;
      }
    }

    if (payType === 'bank_transfer') {
      const selectedAccount = bankAccounts.find((account) => account.id === Number(payBankAccountId || 0));
      if (!selectedAccount || !payReference.trim()) {
        setErrorMessage('For bank transfer/deposit, select company bank account and reference.');
        return;
      }
      if (Number(selectedAccount.current_balance || 0) < amount) {
        setErrorMessage('Selected bank account does not have enough available balance.');
        return;
      }
    }

    if (payType === 'bank_deposit') {
      if (!selectedCompany) {
        setErrorMessage('Select a company account for bank deposit payment.');
        return;
      }

      if (!payReference.trim()) {
        setErrorMessage('Payment reference is required for bank deposit.');
        return;
      }

      if (!autoDepositBankAccount) {
        setErrorMessage('Selected company has no bank account to post this bank deposit payment.');
        return;
      }

      if (Number(autoDepositBankAccount.current_balance || 0) < amount) {
        setErrorMessage(
          `Auto-selected bank account has insufficient balance. Available: LKR ${money(Number(autoDepositBankAccount.current_balance || 0))}.`
        );
        return;
      }
    }

    if (payType === 'cash' || payType === 'cheque' || payType === 'party_cheque' || payType === 'card' || payType === 'bank_deposit') {
      if (!selectedCompany) {
        setErrorMessage('Select a company account for this payment type.');
        return;
      }

      const available = payType === 'cash'
        ? Number(selectedCompany.current_cash_balance || 0)
        : (payType === 'card' || payType === 'bank_deposit'
          ? Number(selectedCompany.current_bank_balance || 0)
          : Number(selectedCompany.current_cheque_balance || 0));

      if (available < amount) {
        setErrorMessage(`Insufficient company balance. Available: LKR ${money(available)}.`);
        return;
      }
    }

    try {
      setSubmitting(true);
      setErrorMessage('');
      const selectedBankAccount = bankAccounts.find((account) => account.id === Number(payBankAccountId || 0));
      const resolvedCompanyId =
        payType === 'bank_transfer'
          ? Number(selectedBankAccount?.company_id || 0) || null
          : Number(payCompanyId || 0) || null;
      const resolvedBankAccountId =
        payType === 'bank_transfer'
          ? Number(payBankAccountId || 0)
          : payType === 'bank_deposit'
            ? Number(autoDepositBankAccount?.id || 0)
            : 0;

      const res = await api.post(`/purchasing/grn/${selectedGrn.id}/payment`, {
        paid_amount: amount,
        payment_type: payType,
        payment_company_id: resolvedCompanyId,
        payment_reference: payReference.trim() || null,
        bank_account_id: resolvedBankAccountId > 0 ? resolvedBankAccountId : null,
        bank_name: payBankName.trim() || null,
        cheque_number: payChequeNumber.trim() || null,
        cheque_date: payChequeDate || null,
        payment_note: payNote || null,
      });
      closePaymentModal();
      setSentMessage(res.data?.message || 'The payment was sent to the main account for approval.');
      await Promise.all([fetchGrnRecords(), fetchCompanyBankAccounts()]);
    } catch (error) {
      if (isAxiosError(error)) {
        const firstError = Object.values(error.response?.data?.errors || {})?.[0] as string[] | undefined;
        setErrorMessage(firstError?.[0] || error.response?.data?.message || 'Failed to record payment.');
      } else {
        setErrorMessage('Failed to record payment.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (!token || loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <PageSkeleton />
      </div>
    );
  }

  return (
    <div>
      <div className="w-full space-y-6">
        <div className="page-enter">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div>
              <h2 className="text-lg font-semibold text-stone-900">GRN Payment Control</h2>
              <p className="mt-2 max-w-2xl text-sm text-stone-600">
                Raise supplier payments for GRNs. Each payment goes to Main accounts for approval, and money leaves the company account only after it is approved.
              </p>
            </div>
            <div className="flex gap-3">
              <Link
                href="/dashboard/purchasing/grn"
                className="inline-flex items-center rounded-full border border-cyan-200 bg-cyan-50 px-4 py-2 text-sm font-semibold text-cyan-700 transition hover:bg-cyan-100"
              >
                Review GRN Details
              </Link>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="overflow-hidden rounded-lg border border-rose-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-semibold text-rose-700">Open Payable</p>
            <p className="mt-2 text-2xl font-bold text-rose-800">LKR {money(payableTotal)}</p>
          </div>
          <div className="overflow-hidden rounded-lg border border-amber-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-semibold text-amber-700">Unpaid GRNs</p>
            <p className="mt-2 text-2xl font-bold text-amber-800">{records.filter((r) => r.payment_status === 'unpaid').length}</p>
          </div>
          <div className="overflow-hidden rounded-lg border border-emerald-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-semibold text-emerald-700">Paid GRNs</p>
            <p className="mt-2 text-2xl font-bold text-emerald-800">{records.filter((r) => r.payment_status === 'paid').length}</p>
          </div>
        </div>

        <div className="overflow-hidden rounded-lg border border-stone-200 bg-white">
          <div className="border-b border-cyan-100 bg-white p-4 grid gap-3 md:grid-cols-3">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search GRN #, PO #, supplier"
              className="rounded-md border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-black focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
            />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'unpaid' | 'partial' | 'paid')}
              className="rounded-md border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-black focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
            >
              <option value="all">All statuses</option>
              <option value="unpaid">Unpaid</option>
              <option value="partial">Partial</option>
              <option value="paid">Paid</option>
            </select>
            <div className="text-sm font-semibold text-cyan-700 flex items-center md:justify-end">
              Showing {filteredRecords.length} records
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-stone-200">
              <thead className="bg-stone-100/80">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-stone-500">GRN #</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-stone-500">Supplier</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-stone-500">Received</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-stone-500">Total</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-stone-500">Discount</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-stone-500">Net</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-stone-500">Paid</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-stone-500">Waiting approval</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-stone-500">Balance</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-stone-500">Status</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-stone-500">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-200 bg-white">
                {filteredRecords.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="px-4 py-8 text-center text-sm text-stone-500">No GRN payment records found.</td>
                  </tr>
                ) : (
                  filteredRecords.map((row) => {
                    const balance = Math.max(Number(row.net_amount || 0) - Number(row.paid_amount || 0), 0);
                    const waiting = Number(row.pending_payment_amount || 0);
                    const free = leftToRequest(row);
                    return (
                      <tr key={row.id} className="transition hover:bg-cyan-50/45">
                        <td className="px-4 py-3 text-sm font-semibold text-stone-900">{row.grn_number}</td>
                        <td className="px-4 py-3 text-sm text-stone-700">{row.purchase_order?.supplier?.name || '-'}</td>
                        <td className="px-4 py-3 text-sm text-stone-700">{new Date(row.received_date).toLocaleString()}</td>
                        <td className="px-4 py-3 text-sm text-stone-700">{money(Number(row.total_amount || 0))}</td>
                        <td className="px-4 py-3 text-sm text-stone-700">{money(Number(row.discount_amount || 0))}</td>
                        <td className="px-4 py-3 text-sm font-semibold text-stone-900">{money(Number(row.net_amount || 0))}</td>
                        <td className="px-4 py-3 text-sm text-stone-700">{money(Number(row.paid_amount || 0))}</td>
                        <td className="px-4 py-3 text-sm text-amber-700">{waiting > 0 ? money(waiting) : '—'}</td>
                        <td className="px-4 py-3 text-sm font-semibold text-rose-700">{money(balance)}</td>
                        <td className="px-4 py-3 text-sm">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${
                              row.payment_status === 'paid'
                                ? 'bg-emerald-100 text-emerald-700'
                                : row.payment_status === 'partial'
                                ? 'bg-amber-100 text-amber-700'
                                : 'bg-rose-100 text-rose-700'
                            }`}
                          >
                            {row.payment_status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            onClick={() => openPaymentModal(row)}
                            disabled={free <= 0}
                            title={balance > 0 && free <= 0 ? 'The rest is already waiting for approval in Main accounts' : undefined}
                            className="inline-flex rounded-full bg-stone-900 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-stone-700 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            Pay
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {selectedGrn && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/55 p-4">
          <div className="w-full max-w-lg overflow-hidden rounded-lg border border-stone-200 bg-white shadow-xl">
            <div className="border-b border-cyan-100 bg-stone-50 px-6 py-4">
              <h3 className="text-xl font-semibold text-stone-900">Raise GRN Payment</h3>
              <p className="mt-1 text-sm text-stone-600">
                {selectedGrn.grn_number} • Left to pay LKR {money(leftToRequest(selectedGrn))}
                {Number(selectedGrn.pending_payment_amount || 0) > 0 && ` (LKR ${money(Number(selectedGrn.pending_payment_amount || 0))} already waiting for approval)`}
              </p>
            </div>

            <div className="p-6">

            <div className="mt-4 space-y-4">
              <div>
                <label className="mb-1 block text-sm font-medium text-stone-700">Payment Amount</label>
                <input
                  type="number"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  min="0"
                  step="0.01"
                  className="w-full rounded-md border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-black focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                  placeholder="0.00"
                />
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-stone-700">Payment Type</label>
                <select
                  value={payType}
                  onChange={(e) => setPayType(e.target.value as 'cash' | 'bank_transfer' | 'bank_deposit' | 'cheque' | 'party_cheque' | 'card')}
                  className="w-full rounded-md border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-black focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                >
                  <option value="cash">Cash</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="bank_deposit">Bank Deposit</option>
                  <option value="cheque">Cheque</option>
                  <option value="party_cheque">Party Cheque</option>
                  <option value="card">Card</option>
                </select>
              </div>

              {(payType === 'cash' || payType === 'cheque' || payType === 'party_cheque' || payType === 'card' || payType === 'bank_deposit') && (
                <div>
                  <label className="mb-1 block text-sm font-medium text-stone-700">Pay From Company Account</label>
                  <select
                    value={payCompanyId}
                    onChange={(e) => setPayCompanyId(e.target.value)}
                    className="w-full rounded-md border border-stone-200 px-3.5 py-2.5 text-sm text-black focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                  >
                    <option value="">Select company</option>
                    {companies.map((company) => {
                      const available = payType === 'cash'
                        ? company.current_cash_balance
                        : (payType === 'card' || payType === 'bank_deposit'
                          ? company.current_bank_balance
                          : company.current_cheque_balance);

                      return (
                        <option key={company.id} value={company.id}>
                          {company.name} | Available: LKR {money(Number(available || 0))}
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}

              {(payType === 'cheque' || payType === 'party_cheque') && (
                <div>
                  <label className="mb-1 block text-sm font-medium text-stone-700">Bank</label>
                  <input
                    type="text"
                    value={payBankName}
                    onChange={(e) => setPayBankName(e.target.value)}
                    className="w-full rounded-md border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-black focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                    placeholder="Bank name"
                  />
                </div>
              )}

              {payType === 'bank_transfer' && (
                <div>
                  <label className="mb-1 block text-sm font-medium text-stone-700">Company Bank Account</label>
                  <select
                    value={payBankAccountId}
                    onChange={(e) => setPayBankAccountId(e.target.value)}
                    className="w-full rounded-md border border-stone-200 px-3.5 py-2.5 text-sm text-black focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                  >
                    <option value="">Select account</option>
                    {bankAccounts.map((account) => (
                      <option key={account.id} value={account.id}>
                        {account.company_name} - {account.bank_name} ({account.account_no}) | Available: LKR {money(account.current_balance)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {payType === 'bank_deposit' && (
                <div className="rounded-xl border border-cyan-200 bg-cyan-50 px-3.5 py-3 text-sm text-cyan-900">
                  <p className="font-semibold">Bank account is auto-selected for Bank Deposit</p>
                  {autoDepositBankAccount ? (
                    <p className="mt-1">
                      {autoDepositBankAccount.company_name} - {autoDepositBankAccount.bank_name} ({autoDepositBankAccount.account_no}) | Available: LKR {money(Number(autoDepositBankAccount.current_balance || 0))}
                    </p>
                  ) : (
                    <p className="mt-1 text-rose-700">
                      No bank account found for the selected company. Add a bank account first.
                    </p>
                  )}
                </div>
              )}

              {(payType === 'cheque' || payType === 'party_cheque') && (
                <>
                  <div>
                    <label className="mb-1 block text-sm font-medium text-stone-700">Cheque Number</label>
                    <input
                      type="text"
                      value={payChequeNumber}
                      onChange={(e) => setPayChequeNumber(e.target.value)}
                      className="w-full rounded-md border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-black focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                      placeholder="Cheque #"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-sm font-medium text-stone-700">Cheque Date</label>
                    <input
                      type="date"
                      value={payChequeDate}
                      onChange={(e) => setPayChequeDate(e.target.value)}
                      className="w-full rounded-md border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-black focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                    />
                  </div>
                </>
              )}

              {(payType === 'bank_transfer' || payType === 'bank_deposit' || payType === 'card') && (
                <div>
                  <label className="mb-1 block text-sm font-medium text-stone-700">Reference</label>
                  <input
                    type="text"
                    value={payReference}
                    onChange={(e) => setPayReference(e.target.value)}
                    className="w-full rounded-md border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-black focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                    placeholder="Transaction reference"
                  />
                </div>
              )}

              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3">
                <p className="text-xs font-semibold text-amber-700">Supplier Outstanding Impact</p>
                <div className="mt-2 grid grid-cols-1 gap-1 text-sm text-amber-900">
                  <p>
                    Current Outstanding: <span className="font-semibold">LKR {money(Number(selectedGrn.purchase_order?.supplier?.outstanding_balance || 0))}</span>
                  </p>
                  <p>
                    Outstanding After This Payment: <span className="font-semibold">LKR {money(Math.max(Number(selectedGrn.purchase_order?.supplier?.outstanding_balance || 0) - Number(payAmount || 0), 0))}</span>
                  </p>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-stone-700">Payment Note</label>
                <textarea
                  rows={3}
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  className="w-full rounded-md border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-black focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                  placeholder="Optional payment remarks"
                />
              </div>
              {errorMessage && <p className="text-sm font-medium text-rose-600">{errorMessage}</p>}
            </div>

            <div className="mt-6 flex justify-end gap-3">
              <button
                onClick={closePaymentModal}
                className="rounded-full border border-stone-300 bg-white px-5 py-2 text-sm font-medium text-stone-700 transition hover:bg-stone-50"
              >
                Cancel
              </button>
              <button
                onClick={submitPayment}
                disabled={submitting}
                className="rounded-full bg-stone-900 px-5 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-stone-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting ? 'Sending...' : 'Send for approval'}
              </button>
            </div>
            </div>
          </div>
        </div>
      )}

      {sentMessage && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-stone-950/50 p-4" role="alertdialog" aria-labelledby="grn-pay-sent-title">
          <div className="w-full max-w-md overflow-hidden rounded-lg bg-white shadow-xl">
            <div className="flex items-start gap-3 px-5 pt-5">
              <span aria-hidden="true" className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-xs font-bold text-white">
                ✓
              </span>
              <div>
                <h3 id="grn-pay-sent-title" className="text-base font-semibold text-stone-900">
                  Sent for approval
                </h3>
                <p className="mt-1 text-sm text-stone-600">{sentMessage}</p>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2 border-t border-stone-200 bg-stone-50 px-5 py-3">
              <Link href="/dashboard/accounts/main-account" className="rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50">
                Open Main accounts
              </Link>
              <button type="button" onClick={() => setSentMessage('')} autoFocus className="rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-700">
                OK
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
