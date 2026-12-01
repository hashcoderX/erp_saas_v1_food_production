'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import axios from '@/lib/http';

const DISMISS_KEY = 'company-setup-reminder-dismissed';

/**
 * Shown on the dashboard when no company profile exists yet. Many parts of the system
 * (departments, employees, invoices, printed documents) need a company to attach records to.
 */
export default function CompanySetupModal({ token, isAdmin }: { token: string; isAdmin: boolean }) {
  const router = useRouter();
  const [missing, setMissing] = useState(false);
  const [dismissed, setDismissed] = useState(() => {
    try {
      return typeof window !== 'undefined' && sessionStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (!token || dismissed) return;
    let active = true;
    axios
      .get('/api/companies', { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } })
      .then((res) => {
        const payload = res.data?.data ?? res.data;
        const rows = Array.isArray(payload) ? payload : Array.isArray(payload?.data) ? payload.data : [];
        if (active) setMissing(rows.length === 0);
      })
      // If the check itself fails, say nothing rather than warn about a problem that may not exist.
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [token, dismissed]);

  if (!missing || dismissed) return null;

  const later = () => {
    try {
      sessionStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // Private mode: the reminder simply comes back next time.
    }
    setDismissed(true);
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="company-setup-title">
      <div className="absolute inset-0 bg-stone-900/50" />
      <div className="relative w-full max-w-lg overflow-hidden rounded-lg border border-stone-200 bg-white shadow-xl">
        <div className="flex items-start gap-4 border-b border-stone-200 px-6 py-5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700" aria-hidden="true">
            <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v4m0 4h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
            </svg>
          </span>
          <div>
            <h2 id="company-setup-title" className="text-base font-semibold text-stone-900">
              Your company profile is not set up yet
            </h2>
            <p className="mt-1 text-sm text-stone-600">
              The system has no company yet. Until one is added, some screens will not work as expected.
            </p>
          </div>
        </div>

        <div className="space-y-4 px-6 py-5 text-sm text-stone-700">
          <div>
            <p className="font-medium text-stone-900">What this affects</p>
            <ul className="mt-1.5 list-disc space-y-1 pl-5 text-stone-600">
              <li>Departments, designations, employees and candidates cannot be saved.</li>
              <li>Invoices, receipts and other printed documents have no company name, address or logo.</li>
              <li>Branch reports and asset records have no company to belong to.</li>
            </ul>
          </div>

          <div>
            <p className="font-medium text-stone-900">How to fix it</p>
            {isAdmin ? (
              <ol className="mt-1.5 list-decimal space-y-1 pl-5 text-stone-600">
                <li>
                  Open <span className="font-medium text-stone-800">Company settings</span>.
                </li>
                <li>
                  Click <span className="font-medium text-stone-800">Add company</span>.
                </li>
                <li>Enter the company name, email, phone, address, country and currency, and add your logo.</li>
                <li>Save. This message stops appearing once a company exists.</li>
              </ol>
            ) : (
              <p className="mt-1.5 text-stone-600">
                Only an administrator can add the company. Ask your system administrator to open Company settings and add it.
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-col-reverse gap-2 border-t border-stone-200 bg-stone-50 px-6 py-3 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={later}
            className="inline-flex items-center justify-center rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 transition-colors hover:bg-stone-50"
          >
            Remind me later
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => router.push('/dashboard/company-settings')}
              className="inline-flex items-center justify-center rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-stone-700"
              autoFocus
            >
              Go to Company settings
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
