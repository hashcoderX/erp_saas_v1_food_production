'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createApiClient } from '@/lib/apiClient';

type InvoiceRow = {
  id: number;
  invoice_number?: string;
  invoice_date?: string;
  total?: number;
  status?: string;
};

type CashRow = {
  id: number | string;
  date?: string;
  type?: 'in' | 'out';
  amount?: number;
  reference?: string | null;
  note?: string | null;
};

type ExpenseRow = CashRow & { source: string };

type PaginatedPayload<T> = {
  data?: T[];
  next_page_url?: string | null;
};

const money = (value: number) => Number(value || 0).toLocaleString(undefined, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const today = new Date().toISOString().split('T')[0];
const yearStart = `${new Date().getFullYear()}-01-01`;

const monthStart = () => {
  const now = new Date();
  const month = `${now.getMonth() + 1}`.padStart(2, '0');
  return `${now.getFullYear()}-${month}-01`;
};

export default function ProfitLossPage() {
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [fromDate, setFromDate] = useState(yearStart);
  const [toDate, setToDate] = useState(today);
  const router = useRouter();
  const api = useMemo(() => createApiClient(token), [token]);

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

    const fetchAll = async <T,>(endpoint: string): Promise<T[]> => {
      const rows: T[] = [];
      let nextUrl: string | null = `${endpoint}?per_page=500`;
      let pages = 0;

      while (nextUrl && pages < 100) {
        const response: any = await api.get(nextUrl);
        const payload: PaginatedPayload<T> = response.data?.data || response.data;
        if (Array.isArray(payload)) {
          rows.push(...payload);
          break;
        }
        rows.push(...(Array.isArray(payload?.data) ? payload.data : []));
        nextUrl = payload?.next_page_url || null;
        pages += 1;
      }

      return rows;
    };

    const loadReport = async () => {
      try {
        setLoading(true);
        setErrorMessage('');
        const [invoiceRows, pettyRows, deliveryRows, mainRows] = await Promise.all([
          fetchAll<InvoiceRow>('/distribution/invoices'),
          fetchAll<CashRow>('/petty-cash-transactions'),
          fetchAll<CashRow>('/delivery-cash-transactions'),
          fetchAll<CashRow>('/main-cash-transactions'),
        ]);

        setInvoices(invoiceRows);
        setExpenses([
          ...pettyRows.map((row) => ({ ...row, source: 'Petty Cash' })),
          ...deliveryRows.map((row) => ({ ...row, source: 'Delivery Cash' })),
          ...mainRows.map((row) => ({ ...row, source: 'Other Expenses' })),
        ]);
      } catch (error) {
        console.error('Failed to load profit and loss data:', error);
        setErrorMessage('Unable to load accounting data. Please try again.');
      } finally {
        setLoading(false);
      }
    };

    loadReport();
  }, [api, token]);

  const filteredInvoices = useMemo(() => invoices.filter((invoice) => {
    const date = String(invoice.invoice_date || '').slice(0, 10);
    return date >= fromDate && date <= toDate && String(invoice.status || '').toLowerCase() !== 'cancelled';
  }), [invoices, fromDate, toDate]);

  const filteredExpenses = useMemo(() => expenses.filter((expense) => {
    const date = String(expense.date || '').slice(0, 10);
    return date >= fromDate && date <= toDate && expense.type === 'out';
  }), [expenses, fromDate, toDate]);

  const salesTotal = filteredInvoices.reduce((sum, invoice) => sum + Number(invoice.total || 0), 0);
  const expenseTotal = filteredExpenses.reduce((sum, expense) => sum + Number(expense.amount || 0), 0);
  const netProfit = salesTotal - expenseTotal;
  const margin = salesTotal > 0 ? (netProfit / salesTotal) * 100 : 0;

  const expenseBySource = ['Petty Cash', 'Delivery Cash', 'Other Expenses'].map((source) => ({
    source,
    amount: filteredExpenses
      .filter((expense) => expense.source === source)
      .reduce((sum, expense) => sum + Number(expense.amount || 0), 0),
  }));

  const totalExpenseSourceAmount = expenseBySource.reduce((sum, row) => sum + row.amount, 0);

  const expensesForView = useMemo(
    () => [...filteredExpenses].sort((first, second) => {
      const a = String(first.date || '');
      const b = String(second.date || '');
      if (a === b) return String(second.id).localeCompare(String(first.id));
      return b.localeCompare(a);
    }),
    [filteredExpenses]
  );

  const sourcePillClass = (source: string) => {
    if (source === 'Petty Cash') return 'bg-amber-100 text-amber-800 border-amber-200';
    if (source === 'Delivery Cash') return 'bg-teal-100 text-teal-800 border-teal-200';
    return 'bg-stone-100 text-stone-800 border-stone-200';
  };

  const selectedRange = `${fromDate || 'N/A'} to ${toDate || 'N/A'}`;

  if (!token || loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <div className="rounded-lg border border-emerald-100 bg-white px-6 py-5">
          <div className="flex items-center gap-3">
            <PageSkeleton />
            <div>
              <p className="text-sm font-semibold text-stone-800">Preparing Profit &amp; Loss Report</p>
              <p className="text-xs text-stone-500">Loading sales and expense ledgers...</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="text-stone-900">

      <main className="w-full space-y-6">
        <section className="rounded-lg border border-stone-200 bg-white p-6 md:p-7">
          <div className="flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
            <div>
              <p className="inline-flex items-center rounded-full bg-stone-900 px-3 py-1 text-[11px] font-semibold tracking-[0.12em] text-white">Profit &amp; Loss Report</p>
              <h2 className="mt-1 text-xl font-semibold tracking-tight text-stone-900">Financial Performance Snapshot</h2>
              <p className="mt-2 text-sm md:text-base text-stone-600 max-w-2xl">
                Revenue is calculated from non-cancelled invoice sales, while expenses aggregate outgoing records from petty cash, delivery cash, and other cash expense ledgers.
              </p>
            </div>
            <div className="rounded-lg border border-emerald-200 bg-stone-50 px-4 py-3 min-w-[220px]">
              <p className="text-sm text-stone-500">Selected Range</p>
              <p className="mt-1 text-sm font-bold text-stone-900">{selectedRange}</p>
              <p className="mt-1 text-xs text-stone-600">Margin: {margin.toFixed(2)}%</p>
            </div>
          </div>
        </section>

        <section className="rounded-lg border border-stone-200 bg-white p-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 items-end">
            <label className="text-sm font-semibold text-stone-700">
              From date
              <input
                type="date"
                value={fromDate}
                onChange={(event) => setFromDate(event.target.value)}
                className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-emerald-400 focus:outline-none"
              />
            </label>
            <label className="text-sm font-semibold text-stone-700">
              To date
              <input
                type="date"
                value={toDate}
                onChange={(event) => setToDate(event.target.value)}
                className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-emerald-400 focus:outline-none"
              />
            </label>
            <div className="flex flex-col gap-2">
              <p className="text-sm font-semibold text-stone-700">Quick ranges</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => { setFromDate(monthStart()); setToDate(today); }} className="rounded-lg border border-cyan-200 bg-cyan-50 px-3 py-2 text-xs font-semibold text-cyan-700 hover:bg-cyan-100 transition-colors">This month</button>
                <button type="button" onClick={() => { setFromDate(yearStart); setToDate(today); }} className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 transition-colors">This year</button>
              </div>
            </div>
          </div>
          {errorMessage && <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{errorMessage}</p>}
        </section>

        <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <article className="rounded-lg border border-stone-200 bg-white p-5">
            <p className="text-sm text-stone-500">Sales Revenue</p>
            <p className="mt-2 text-3xl font-semibold tabular-nums tracking-tight text-stone-900">{money(salesTotal)}</p>
            <p className="mt-2 text-xs text-stone-500">{filteredInvoices.length} invoice(s) included</p>
          </article>
          <article className="rounded-lg border border-stone-200 bg-white p-5">
            <p className="text-sm text-stone-500">Operating Expenses</p>
            <p className="mt-2 text-3xl font-semibold tabular-nums tracking-tight text-stone-900">{money(expenseTotal)}</p>
            <p className="mt-2 text-xs text-stone-500">{filteredExpenses.length} transaction(s) included</p>
          </article>
          <article className={`rounded-lg border p-5  ${netProfit >= 0 ? 'border-stone-200 bg-white' : 'border-stone-200 bg-white'}`}>
            <p className="text-sm text-stone-500">Net Result</p>
            <p className="mt-2 text-3xl font-semibold text-stone-900">{money(Math.abs(netProfit))}</p>
            <p className="mt-2 text-xs text-stone-600">{netProfit >= 0 ? 'Profit' : 'Loss'} with {margin.toFixed(2)}% margin</p>
          </article>
        </section>

        <section className="rounded-lg border border-stone-200 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-stone-100 bg-stone-50">
            <h2 className="font-semibold text-stone-900">Expense Breakdown by Source</h2>
            <p className="text-xs text-stone-600 mt-0.5">Understand where expense pressure is coming from.</p>
          </div>
          <div className="p-4 sm:p-5 space-y-3">
            {expenseBySource.map((row) => {
              const share = totalExpenseSourceAmount > 0 ? (row.amount / totalExpenseSourceAmount) * 100 : 0;
              return (
                <div key={row.source} className="rounded-lg border border-stone-200 bg-white px-4 py-3">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm font-semibold text-stone-800">{row.source}</p>
                    <p className="text-sm font-bold text-rose-700">{money(row.amount)}</p>
                  </div>
                  <div className="mt-2 h-2 w-full rounded-full bg-stone-100 overflow-hidden">
                    <div className="h-full rounded-full bg-stone-900" style={{ width: `${Math.min(100, share)}%` }} />
                  </div>
                  <p className="mt-1 text-[11px] text-stone-500">{share.toFixed(2)}% of total expenses</p>
                </div>
              );
            })}
            <div className="rounded-lg border border-stone-200 bg-stone-50 px-4 py-3 flex items-center justify-between">
              <p className="text-sm font-semibold text-stone-900">Total Expenses</p>
              <p className="text-sm font-semibold text-stone-900">{money(expenseTotal)}</p>
            </div>
          </div>
        </section>

        <section className="rounded-lg border border-stone-200 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-stone-100 bg-stone-50">
            <h2 className="font-semibold text-stone-900">Expense Transactions</h2>
            <p className="text-xs text-stone-600 mt-0.5">Detailed outgoing entries across petty, delivery, and other expense ledgers.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-stone-50">
                <tr>
                  <th className="px-5 py-3 text-left font-semibold text-stone-600 text-xs">Date</th>
                  <th className="px-5 py-3 text-left font-semibold text-stone-600 text-xs">Source</th>
                  <th className="px-5 py-3 text-left font-semibold text-stone-600 text-xs">Reference / Note</th>
                  <th className="px-5 py-3 text-right font-semibold text-stone-600 text-xs">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 bg-white">
                {expensesForView.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-5 py-10 text-center text-stone-500">
                      No expenses in this period.
                    </td>
                  </tr>
                ) : (
                  expensesForView.map((expense, index) => (
                    <tr key={`${expense.source}-${expense.id}`} className={index % 2 === 0 ? 'bg-white' : 'bg-stone-50/40'}>
                      <td className="px-5 py-3 text-stone-700">{expense.date || '-'}</td>
                      <td className="px-5 py-3">
                        <span className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold ${sourcePillClass(expense.source)}`}>
                          {expense.source}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-stone-700">{expense.reference || expense.note || '-'}</td>
                      <td className="px-5 py-3 text-right font-bold text-rose-700">{money(Number(expense.amount || 0))}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}
