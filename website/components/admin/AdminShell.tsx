'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { adminApi, getSession, logout, subscribeSession } from '@/lib/admin';
import { supplierDirectoryEnabled } from '@/lib/flags';

const NAV = [
  { href: '/admin', label: 'Overview' },
  { href: '/admin/companies', label: 'Companies' },
  { href: '/admin/chats', label: 'Chats' },
  { href: '/admin/customers', label: 'Customers' },
  { href: '/admin/learners', label: 'Learners' },
  { href: '/admin/custom-erp', label: 'Custom ERP' },
  { href: '/admin/plans', label: 'Plans & features' },
  ...(supplierDirectoryEnabled ? [{ href: '/admin/suppliers', label: 'Suppliers' }] : []),
];

const noop = () => () => {};

/** Frame for every /admin page: sends signed-out visitors to the sign-in page and shows the menu. */
export default function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const session = useSyncExternalStore(subscribeSession, getSession, () => null);
  const hydrated = useSyncExternalStore(noop, () => true, () => false);
  const onLogin = pathname === '/admin/login';

  useEffect(() => {
    if (!hydrated) return;
    if (!session && !onLogin) router.replace(`/admin/login?next=${encodeURIComponent(pathname)}`);
    if (session && onLogin) router.replace('/admin');
  }, [hydrated, session, onLogin, pathname, router]);

  if (onLogin) {
    return (
      <main id="content" className="grid min-h-screen place-items-center bg-surface px-4 py-10">
        {children}
      </main>
    );
  }

  if (!hydrated || !session) {
    return <main id="content" className="min-h-screen bg-surface" aria-busy="true" />;
  }

  return (
    <div className="min-h-screen bg-surface">
      <header className="sticky top-0 z-20 border-b border-line bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-6">
          <Link href="/admin" className="flex items-center gap-2 font-extrabold tracking-tight text-ink">
            <Image src="/assets/logo-icon.png" alt="" width={128} height={128} className="size-8 rounded-lg ring-1 ring-line" />
            Platform admin
          </Link>
          <nav aria-label="Admin" className="flex flex-wrap gap-1 text-sm">
            {NAV.map((item) => {
              const active = item.href === '/admin' ? pathname === '/admin' : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={`rounded-full px-3 py-1.5 font-semibold ${active ? 'bg-ink text-white' : 'text-muted hover:bg-surface hover:text-ink'}`}
                >
                  {item.label}
                  {item.href === '/admin/chats' && <ChatBadge />}
                </Link>
              );
            })}
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm">
            <span className="hidden text-muted sm:inline" title={session.email}>
              {session.name}
            </span>
            <button
              type="button"
              onClick={() => void logout()}
              className="rounded-full border border-line px-3 py-1.5 font-semibold text-ink hover:border-faint"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>
      <main id="content" className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
        {children}
      </main>
    </div>
  );
}

/** Unread website chat messages, next to "Chats" in the menu. Checked every 15 seconds while the tab is visible. */
function ChatBadge() {
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    let stop = false;
    let timer = 0;
    const check = async () => {
      if (document.visibilityState === 'visible') {
        try {
          const r = await adminApi.chatUnread();
          if (!stop) setUnread(r.unread);
        } catch {
          /* the badge is a hint only */
        }
      }
      if (!stop) timer = window.setTimeout(check, 15000);
    };
    void check();
    return () => {
      stop = true;
      window.clearTimeout(timer);
    };
  }, []);

  if (!unread) return null;
  return (
    <span className="ml-1.5 inline-grid min-w-5 place-items-center rounded-full bg-gold px-1.5 text-[11px] font-extrabold text-ink" aria-label={`${unread} unread`}>
      {unread}
    </span>
  );
}
