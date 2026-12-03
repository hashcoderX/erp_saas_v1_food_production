'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import PageSkeleton from '@/app/components/PageSkeleton';
import { createApiClient } from '@/lib/apiClient';
import { NOTIFICATIONS_CHANGED_EVENT } from '@/lib/notifications';

type Item = {
  key: string;
  area: string;
  severity: 'high' | 'normal' | 'low';
  title: string;
  body: string;
  link: string;
  at: string;
  read: boolean;
};
type Data = { items: Item[]; unread: number; dismissed: number; audiences: string[]; sees_everything: boolean; checked_at: string };

const SEVERITY = {
  high: { label: 'Needs action', dot: 'bg-rose-600' },
  normal: { label: 'To do', dot: 'bg-amber-500' },
  low: { label: 'For information', dot: 'bg-stone-400' },
};

const ago = (iso: string) => {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : d < 30 ? `${d} days ago` : new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};

export default function NotificationsPage() {
  const router = useRouter();
  const [token] = useState(() => (typeof window === 'undefined' ? '' : localStorage.getItem('token') || ''));
  const api = useMemo(() => createApiClient(token), [token]);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [show, setShow] = useState<'all' | 'unread'>('all');
  const [area, setArea] = useState('all');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) router.push('/');
  }, [token, router]);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      const r = await api.get('/notifications');
      setData(r.data.data);
      setError('');
    } catch (e) {
      setError((e as { response?: { data?: { message?: string } } })?.response?.data?.message || 'Notifications could not be loaded.');
    }
  }, [api, token]);

  useEffect(() => {
    load();
    const id = setInterval(load, 2 * 60 * 1000);
    return () => clearInterval(id);
  }, [load]);

  /** Runs an action, reloads, and tells the menu badge to refresh. */
  const act = async (fn: () => Promise<unknown>) => {
    try {
      setBusy(true);
      await fn();
      await load();
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT));
    } catch (e) {
      setError((e as { response?: { data?: { message?: string } } })?.response?.data?.message || 'That did not work. Try again.');
    } finally {
      setBusy(false);
    }
  };

  if (!token) return <PageSkeleton />;

  const areas = Array.from(new Set((data?.items || []).map((i) => i.area)));
  const items = (data?.items || []).filter((i) => (show === 'all' || !i.read) && (area === 'all' || i.area === area));

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900">
      <div className="border-b border-stone-200 bg-white">
        <div className="flex w-full flex-wrap items-end justify-between gap-3 px-4 py-6 sm:px-6 lg:px-8">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Notifications</h1>
            <p className="mt-1 text-sm text-stone-500">
              {data
                ? data.sees_everything
                  ? 'Everything waiting across the business.'
                  : data.audiences.length
                    ? `For your role: ${data.audiences.join(', ')}.`
                    : 'Your role has no notifications set up yet.'
                : 'What is waiting for you, based on your job role.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => act(load)} disabled={busy} className="rounded-md border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50">
              Refresh
            </button>
            <button type="button" onClick={() => act(() => api.post('/notifications/read-all'))} disabled={busy || !data?.unread} className="rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-50">
              Mark all as read
            </button>
          </div>
        </div>
      </div>

      <main className="w-full space-y-4 px-4 py-6 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center gap-2">
          {(['all', 'unread'] as const).map((s) => (
            <button key={s} type="button" onClick={() => setShow(s)} className={`rounded-md px-3 py-1.5 text-sm ${show === s ? 'bg-stone-900 text-white' : 'border border-stone-300 bg-white text-stone-700 hover:bg-stone-50'}`}>
              {s === 'all' ? `All${data ? ` (${data.items.length})` : ''}` : `Unread${data ? ` (${data.unread})` : ''}`}
            </button>
          ))}
          {areas.length > 1 && (
            <select value={area} onChange={(e) => setArea(e.target.value)} className="rounded-md border border-stone-300 bg-white px-2 py-1.5 text-sm text-stone-700" aria-label="Filter by area">
              <option value="all">All areas</option>
              {areas.map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
          )}
          {data && (
            <span className="ml-auto text-xs text-stone-400">Checked {ago(data.checked_at)} · updates every 2 minutes</span>
          )}
        </div>

        {error && <p className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}

        {!data && !error ? (
          <div className="rounded-lg border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">Checking what is waiting for you…</div>
        ) : data && items.length === 0 ? (
          <div className="rounded-lg border border-stone-200 bg-white p-10 text-center">
            <p className="text-sm font-medium text-stone-800">{show === 'unread' ? 'No unread notifications.' : 'You are all caught up.'}</p>
            <p className="mt-1 text-xs text-stone-500">New approvals, deadlines and stock alerts for your role will appear here.</p>
          </div>
        ) : (
          <ul className="divide-y divide-stone-100 overflow-hidden rounded-lg border border-stone-200 bg-white">
            {items.map((n) => (
              <li key={n.key} className={`flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-start ${n.read ? '' : 'bg-amber-50/40'}`}>
                <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.read ? 'bg-stone-300' : SEVERITY[n.severity].dot}`} title={SEVERITY[n.severity].label} />
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-stone-500">
                    {n.area} · {SEVERITY[n.severity].label} · {ago(n.at)}
                  </p>
                  <p className={`mt-0.5 text-sm ${n.read ? 'text-stone-700' : 'font-semibold text-stone-900'}`}>{n.title}</p>
                  <p className="mt-0.5 text-sm text-stone-600">{n.body}</p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2 sm:pl-4">
                  <Link
                    href={n.link}
                    onClick={() => !n.read && api.post('/notifications/read', { keys: [n.key] }).then(() => window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT))).catch(() => undefined)}
                    className="rounded-md bg-stone-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-stone-700"
                  >
                    Open
                  </Link>
                  <button type="button" disabled={busy} onClick={() => act(() => api.post('/notifications/read', { keys: [n.key], unread: n.read }))} className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50">
                    {n.read ? 'Mark unread' : 'Mark read'}
                  </button>
                  <button type="button" disabled={busy} onClick={() => act(() => api.post('/notifications/dismiss', { keys: [n.key] }))} className="rounded-md px-2 py-1.5 text-xs text-stone-500 hover:bg-stone-100 hover:text-stone-800 disabled:opacity-50" title="Hide until something new arrives">
                    Dismiss
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}

        {data && data.dismissed > 0 && (
          <p className="text-xs text-stone-500">
            {data.dismissed} dismissed notification{data.dismissed === 1 ? ' is' : 's are'} hidden.{' '}
            <button type="button" onClick={() => act(() => api.post('/notifications/restore'))} className="underline hover:text-stone-800">Show them again</button>
          </p>
        )}
      </main>
    </div>
  );
}
