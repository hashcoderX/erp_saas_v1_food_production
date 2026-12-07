'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { endPosSession, posApi, posErrorMessage, posToken, savedPosLinkKey, savePosSession } from '@/lib/posApi';
import { formatClock } from './format';

type LinkState = { status: 'checking' } | { status: 'ok'; name: string; code: string | null } | { status: 'bad'; message: string };

/**
 * POS sign-in. Opened from an outlet's POS link (accessKey set), it names the outlet and lets in only that
 * outlet's own login and its cashiers. Without a link it explains where to get one.
 */
export default function PosSignIn({ accessKey }: { accessKey?: string }) {
  const router = useRouter();
  const [link, setLink] = useState<LinkState>(accessKey ? { status: 'checking' } : { status: 'bad', message: '' });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    setNow(new Date());
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!accessKey) return;
    // Already signed in on this machine through this same link: go straight to the POS.
    if (posToken() && savedPosLinkKey() === accessKey) {
      router.replace('/outlet-pos');
      return;
    }
    let cancelled = false;
    posApi('')
      .get(`/outlet-pos/access/${encodeURIComponent(accessKey)}`)
      .then((res) => {
        if (cancelled) return;
        const data = res.data?.data || {};
        setLink({ status: 'ok', name: String(data.name || 'Outlet'), code: data.code ? String(data.code) : null });
      })
      .catch((err) => {
        if (cancelled) return;
        setLink({ status: 'bad', message: posErrorMessage(err, "This POS link doesn't work any more. Ask your manager for the outlet's current link.") });
      });
    return () => {
      cancelled = true;
    };
  }, [accessKey, router]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessKey || link.status !== 'ok') return;
    setBusy(true);
    setError('');
    try {
      const res = await posApi('').post('/login', { email: email.trim(), password, outlet_access_key: accessKey });
      const token = String(res.data?.token || '');
      if (!token) throw new Error('No token');
      // A different person may have been signed in here; end that session first.
      if (posToken()) endPosSession();
      savePosSession(token, accessKey);
      router.replace('/outlet-pos');
    } catch (err) {
      setError(posErrorMessage(err, "Couldn't sign in. Check the email and password."));
      setBusy(false);
    }
  };

  const outletName = link.status === 'ok' ? link.name : accessKey ? '' : 'Outlet POS';

  return (
    <main className="pos-signin">
      <section className="pos-signin-side">
        <div>
          <div className="pos-label">Ceylon ERP · Outlet POS</div>
          {link.status === 'checking' ? (
            <div className="pos-skel" style={{ height: 56, width: '70%', marginTop: 14 }} />
          ) : (
            <p className="pos-signin-outlet">{link.status === 'bad' && accessKey ? 'Link not working' : outletName}</p>
          )}
          {link.status === 'ok' && link.code && (
            <div className="pos-label" style={{ marginTop: 10 }}>
              Outlet code {link.code}
            </div>
          )}
        </div>
        <div className="pos-signin-clock">{now ? formatClock(now) : ' '}</div>
      </section>

      <section className="pos-signin-form-wrap">
        {!accessKey ? (
          <div className="pos-signin-form">
            <h1>Open your outlet&apos;s POS link</h1>
            <p>
              Each outlet has its own POS link. Ask your manager for it; they&apos;ll find it in the ERP under Outlets → Management. Open it on
              this machine once and it will be remembered.
            </p>
            <p>Outlet logins and cashiers can also sign in on the main sign-in page; they&apos;ll be brought here.</p>
            <Link className="pos-btn" href="/">
              Main sign-in page
            </Link>
          </div>
        ) : link.status === 'bad' ? (
          <div className="pos-signin-form">
            <h1>This link doesn&apos;t work</h1>
            <div className="pos-error" role="alert">
              {link.message}
            </div>
            <p>The outlet may have been switched off, or a manager made a new link for it.</p>
          </div>
        ) : (
          <form className="pos-signin-form" onSubmit={submit} noValidate>
            <div>
              <div className="pos-label">Sign in</div>
              <h1 style={{ marginTop: 6 }}>Start your shift</h1>
            </div>
            <p>Use the outlet&apos;s login or your own cashier login.</p>
            {error && (
              <div className="pos-error" role="alert">
                {error}
              </div>
            )}
            <label>
              <span className="pos-label">Email</span>
              <input
                className="pos-field"
                type="email"
                autoComplete="username"
                inputMode="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoFocus
              />
            </label>
            <label>
              <span className="pos-label">Password</span>
              <span className="pos-pass">
                <input
                  className="pos-field"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <button type="button" className="pos-link" onClick={() => setShowPassword((v) => !v)}>
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </span>
            </label>
            <button className="pos-btn pos-btn-accent" type="submit" disabled={busy || link.status !== 'ok' || !email.trim() || !password}>
              {busy ? 'Signing in…' : 'Sign in →'}
            </button>
          </form>
        )}
      </section>
    </main>
  );
}
