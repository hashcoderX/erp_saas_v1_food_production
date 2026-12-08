'use client';

import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { AdminError, login } from '@/lib/admin';
import { btnPrimary, inputCls, Notice } from '@/components/admin/ui';

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login(email, password);
      const next = new URLSearchParams(window.location.search).get('next') || '/admin';
      // Only pages of this dashboard.
      router.replace(next.startsWith('/admin') && !next.startsWith('//') ? next : '/admin');
    } catch (err) {
      setError(err instanceof AdminError ? err.message : 'Sign-in failed.');
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="w-full max-w-sm rounded-3xl border border-line bg-white p-6 sm:p-8" noValidate>
      <div className="mb-6 flex items-center gap-2.5">
        <Image src="/assets/logo-icon.png" alt="" width={128} height={128} className="size-9 rounded-lg ring-1 ring-line" />
        <div>
          <h1 className="text-lg font-extrabold tracking-tight text-ink">Platform admin</h1>
          <p className="text-xs text-muted">Ceylon ERP team only</p>
        </div>
      </div>

      <div className="grid gap-4">
        {error && <Notice tone="error">{error}</Notice>}
        <label className="grid gap-1.5 text-sm font-semibold text-ink">
          Email
          <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} />
        </label>
        <label className="grid gap-1.5 text-sm font-semibold text-ink">
          Password
          <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className={inputCls} />
        </label>
        <button type="submit" disabled={busy || !email || !password} className={`${btnPrimary} mt-1 py-2.5`}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </div>
      <p className="mt-5 text-xs leading-relaxed text-muted">
        Accounts are made on the server: <code className="rounded bg-surface px-1">php artisan platform:admin you@example.com</code>
      </p>
    </form>
  );
}
