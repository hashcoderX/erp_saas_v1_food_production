'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { endPosSession, POS_SIGNED_OUT_EVENT, posApi, posErrorMessage, posSignInPath, posToken } from '@/lib/posApi';
import DashboardView from './DashboardView';
import ReceiveView from './ReceiveView';
import ReturnsView from './ReturnsView';
import ExpensesView from './ExpensesView';
import CountersView from './CountersView';
import ReportsView from './ReportsView';
import StockView from './StockView';
import DrawerView from './DrawerView';
import BillsView from './BillsView';
import CustomersView from './CustomersView';
import SaleScreen from './sale/SaleScreen';
import { deviceLabel } from './format';
import type { PosSession, ViewKey } from './types';

const NAV: { group: string; items: { key: ViewKey; label: string; hint?: string }[] }[] = [
  {
    group: 'Overview',
    items: [
      { key: 'dashboard', label: 'Dashboard' },
      { key: 'sale', label: 'New sale' },
    ],
  },
  {
    group: 'Counter',
    items: [
      { key: 'receive', label: 'Receive stock' },
      { key: 'returns', label: 'Return to factory' },
      { key: 'bills', label: 'Bills' },
      { key: 'stock', label: 'Stock' },
      { key: 'customers', label: 'Customers' },
      { key: 'drawer', label: 'Cash drawer' },
      { key: 'expenses', label: 'Expenses' },
    ],
  },
  {
    group: 'Outlet',
    items: [
      { key: 'counters', label: 'Counters & cashiers' },
      { key: 'reports', label: 'Reports' },
    ],
  },
];

const VIEW_KEYS = NAV.flatMap((g) => g.items.map((i) => i.key));

function viewFromHash(): ViewKey {
  if (typeof window === 'undefined') return 'dashboard';
  const key = window.location.hash.replace(/^#\/?/, '') as ViewKey;
  return VIEW_KEYS.includes(key) ? key : 'dashboard';
}

type Load = { status: 'loading' } | { status: 'ready'; session: PosSession } | { status: 'denied'; message: string } | { status: 'error'; message: string };

/**
 * The outlet POS as one page. Views switch in place (the address keeps a #/view so Back works and a refresh
 * returns to the same view); the dashboard stays mounted so its figures aren't reloaded when coming back.
 */
export default function PosApp() {
  const router = useRouter();
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [view, setView] = useState<ViewKey>('dashboard');
  // The sale screen stays mounted once opened, so going to the dashboard and back keeps the open bill.
  const [saleOpened, setSaleOpened] = useState(false);
  // Transfers from the factory waiting to be received (shown on the menu).
  const [incoming, setIncoming] = useState(0);
  useEffect(() => {
    if (view === 'sale') setSaleOpened(true);
  }, [view]);

  const toSignIn = useCallback(() => router.replace(posSignInPath()), [router]);

  const fetchSession = useCallback(async () => {
    setLoad({ status: 'loading' });
    try {
      const res = await posApi().get('/outlet-pos/session');
      setLoad({ status: 'ready', session: res.data.data });
    } catch (err) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (status === 401) return; // the signed-out event sends us to sign-in
      const message = posErrorMessage(err, "Couldn't open the POS.");
      setLoad(status === 403 ? { status: 'denied', message } : { status: 'error', message });
    }
  }, []);

  useEffect(() => {
    if (!posToken()) {
      toSignIn();
      return;
    }
    setView(viewFromHash());
    fetchSession();

    const onSignedOut = () => toSignIn();
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'pos_token' && !e.newValue) toSignIn(); // signed out in another tab
    };
    const onHash = () => setView(viewFromHash());
    window.addEventListener(POS_SIGNED_OUT_EVENT, onSignedOut);
    window.addEventListener('storage', onStorage);
    window.addEventListener('popstate', onHash);
    window.addEventListener('hashchange', onHash);
    return () => {
      window.removeEventListener(POS_SIGNED_OUT_EVENT, onSignedOut);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('popstate', onHash);
      window.removeEventListener('hashchange', onHash);
    };
  }, [fetchSession, toSignIn]);

  const go = useCallback((next: ViewKey) => {
    setView(next);
    const hash = next === 'dashboard' ? '' : `#/${next}`;
    if (window.location.hash !== hash) {
      window.history.pushState(null, '', `${window.location.pathname}${window.location.search}${hash}`);
    }
    window.scrollTo({ top: 0 });
  }, []);

  const signOut = () => {
    endPosSession();
    toSignIn();
  };

  if (load.status === 'loading') {
    return (
      <div className="pos-center">
        <span className="pos-label">Opening the POS…</span>
      </div>
    );
  }

  if (load.status !== 'ready') {
    return (
      <div className="pos-center">
        <div className="pos-signin-form" style={{ maxWidth: 440 }}>
          <span className="pos-label">Outlet POS</span>
          <h1>{load.status === 'denied' ? 'This login can’t use the POS' : 'Can’t open the POS'}</h1>
          <div className="pos-error" role="alert">
            {load.message}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            {load.status === 'error' && (
              <button type="button" className="pos-btn pos-btn-accent" onClick={fetchSession}>
                Try again
              </button>
            )}
            <button type="button" className="pos-btn" onClick={signOut}>
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  const { session } = load;
  const counter = session.counter;

  return (
    <>
    <div className="pos-app" hidden={view === 'sale'}>
      <nav className="pos-nav" aria-label="POS">
        <div className="pos-brand">
          <div className="pos-brand-name">{session.outlet.name}</div>
          <div className="pos-label">{session.outlet.code ? `Outlet ${session.outlet.code} · POS` : 'Outlet POS'}</div>
        </div>
        <div className="pos-nav-groups">
          {NAV.map((g) => (
            <div className="pos-nav-group" key={g.group}>
              <span className="pos-label">{g.group}</span>
              {g.items.map((item) => (
                <button
                  type="button"
                  key={item.key}
                  className="pos-nav-item"
                  aria-current={view === item.key ? 'page' : undefined}
                  onClick={() => go(item.key)}
                >
                  {item.label}
                  {item.key === 'receive' && incoming > 0 && (
                    <span className="pos-nav-count" aria-label={`${incoming} waiting`}>{incoming}</span>
                  )}
                </button>
              ))}
            </div>
          ))}
        </div>
        <div className="pos-nav-foot">
          <span className="pos-label">Signed in</span>
          <strong>{session.user.name}</strong>
          <span className="pos-label">
            {counter ? `${counter.counter_name} · ${deviceLabel(counter.pos_device)}` : session.is_outlet_login ? 'Outlet login' : 'Cashier'}
          </span>
          <button type="button" onClick={signOut}>
            Sign out
          </button>
        </div>
      </nav>

      <main className="pos-main">
        <div style={{ display: view === 'dashboard' ? 'contents' : 'none' }}>
          <DashboardView session={session} onOpenSale={() => go('sale')} onOpenView={go} onIncoming={setIncoming} />
        </div>
        {view === 'receive' && <ReceiveView active onCount={setIncoming} />}
        {view === 'returns' && <ReturnsView active />}
        {view === 'expenses' && <ExpensesView active />}
        {view === 'counters' && <CountersView active />}
        {view === 'reports' && <ReportsView active />}
        {view === 'stock' && <StockView active onReceive={() => go('receive')} />}
        {view === 'drawer' && <DrawerView active />}
        {view === 'bills' && <BillsView session={session} active />}
        {view === 'customers' && <CustomersView active />}
      </main>
    </div>
    {saleOpened && <SaleScreen session={session} active={view === 'sale'} onExit={() => go('dashboard')} />}
    </>
  );
}
