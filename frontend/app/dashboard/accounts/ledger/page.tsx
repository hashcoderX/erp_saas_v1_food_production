'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { createApiClient } from '@/lib/apiClient';
import { errorText, iso, type Account } from './_lib';
import TrialBalanceView from './_components/TrialBalanceView';
import JournalsView from './_components/JournalsView';
import ChartView from './_components/ChartView';
import PeriodsView from './_components/PeriodsView';
import JournalModal from './_components/JournalModal';
import AccountLedgerModal from './_components/AccountLedgerModal';

const TABS = [
  { key: 'trial', label: 'Trial balance' },
  { key: 'journals', label: 'Journals' },
  { key: 'accounts', label: 'Chart of accounts' },
  { key: 'months', label: 'Month closing' },
] as const;
type Tab = (typeof TABS)[number]['key'];

function Ledger() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const tab = (TABS.find((t) => t.key === params.get('tab'))?.key ?? 'trial') as Tab;

  const [token] = useState(() => (typeof window === 'undefined' ? '' : localStorage.getItem('token') || ''));
  const api = useMemo(() => createApiClient(token), [token]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [company, setCompany] = useState<{ name?: string | null; address?: string | null }>();
  const [journalId, setJournalId] = useState<number | null>(null);
  const [account, setAccount] = useState<{ id: number; from: string; to: string } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!token) router.push('/');
  }, [token, router]);

  const loadAccounts = useCallback(() => {
    if (!token) return;
    api
      .get('/ledger/accounts')
      .then((r) => setAccounts(r.data.data))
      .catch((e) => setError(errorText(e, 'The general ledger could not be opened.')));
  }, [api, token]);

  useEffect(() => {
    loadAccounts();
    if (token) {
      api
        .get('/companies')
        .then((r) => {
          const c = Array.isArray(r.data) ? r.data[0] : null;
          if (c) setCompany({ name: c.name, address: c.address });
        })
        .catch(() => undefined);
    }
  }, [loadAccounts, api, token]);

  if (!token) return <PageSkeleton />;

  const openAccount = (id: number, from?: string, to?: string) => {
    const now = new Date();
    setAccount({ id, from: from ?? iso(new Date(now.getFullYear(), now.getMonth(), 1)), to: to ?? iso(now) });
  };
  const changed = () => {
    loadAccounts();
    setReloadKey((k) => k + 1);
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold text-stone-900">General ledger</h2>
        <p className="mt-0.5 max-w-3xl text-sm text-stone-500">
          Double-entry books built from every invoice, payment, GRN, payroll and cash entry. Each figure can be traced to the journal and document behind it; corrections are made by reversal, never by editing.
        </p>
      </div>

      <nav className="flex flex-wrap gap-1.5" aria-label="General ledger sections">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => router.replace(`${pathname}?tab=${t.key}`, { scroll: false })}
            className={`rounded-md px-3 py-1.5 text-sm ${tab === t.key ? 'bg-stone-900 text-white' : 'border border-stone-300 bg-white text-stone-700 hover:bg-stone-50'}`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {error && <p className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}

      {tab === 'trial' && <TrialBalanceView key={reloadKey} api={api} company={company} onAccount={openAccount} />}
      {tab === 'journals' && <JournalsView api={api} accounts={accounts} onJournal={setJournalId} reloadKey={reloadKey} onPosted={changed} />}
      {tab === 'accounts' && <ChartView api={api} accounts={accounts} onAccount={(id) => openAccount(id)} onChanged={changed} />}
      {tab === 'months' && <PeriodsView api={api} />}

      {account && (
        <AccountLedgerModal api={api} accountId={account.id} from={account.from} to={account.to} company={company} onClose={() => setAccount(null)} onJournal={(id) => setJournalId(id)} />
      )}
      {journalId !== null && <JournalModal key={journalId} api={api} journalId={journalId} onClose={() => setJournalId(null)} onChanged={changed} />}
    </div>
  );
}

export default function GeneralLedgerPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Ledger />
    </Suspense>
  );
}
