'use client';

import { useEffect, useState, type ReactNode } from 'react';
import axios from '@/lib/http';

/*
 * System use terms and the regulations that commonly apply to a food production and
 * distribution business running this ERP. Informational guidance only, not legal advice.
 */

type Law = { name: string; what: string };

const SRI_LANKA_LAWS: { group: string; laws: Law[] }[] = [
  {
    group: 'Data protection and electronic records',
    laws: [
      {
        name: 'Personal Data Protection Act, No. 9 of 2022',
        what: 'Employee, candidate and customer personal data must be collected for a clear purpose, kept accurate and secure, and only shared when allowed.',
      },
      {
        name: 'Electronic Transactions Act, No. 19 of 2006',
        what: 'Electronic records and documents produced by this system are legally recognised.',
      },
      {
        name: 'Computer Crime Act, No. 24 of 2007',
        what: 'Accessing the system or its data without authorisation is an offence.',
      },
    ],
  },
  {
    group: 'Tax and accounting records',
    laws: [
      {
        name: 'Inland Revenue Act, No. 24 of 2017',
        what: 'Keep the records behind your income tax returns, including invoices and payroll, for the period the Act requires.',
      },
      {
        name: 'Value Added Tax Act, No. 14 of 2002',
        what: 'If registered for VAT, invoices must show the required VAT details.',
      },
      {
        name: 'Companies Act, No. 7 of 2007',
        what: 'Companies must keep proper accounting records that correctly explain their transactions and financial position.',
      },
    ],
  },
  {
    group: 'Employment',
    laws: [
      { name: 'Employees’ Provident Fund Act, No. 15 of 1958', what: 'Employer and employee EPF contributions on earnings.' },
      { name: 'Employees’ Trust Fund Act, No. 46 of 1980', what: 'Employer ETF contributions on earnings.' },
      { name: 'Payment of Gratuity Act, No. 12 of 1983', what: 'Gratuity for eligible employees when they leave.' },
      {
        name: 'Shop and Office Employees (Regulation of Employment and Remuneration) Act, No. 19 of 1954',
        what: 'Working hours, leave and pay records for shop and office staff.',
      },
    ],
  },
  {
    group: 'Food production',
    laws: [
      {
        name: 'Food Act, No. 26 of 1980',
        what: 'Food must be produced, labelled and sold safely; batch, expiry and quality records support this.',
      },
    ],
  },
];

const GENERAL_RULES: Law[] = [
  { name: 'Data protection', what: 'Collect only the personal data you need, keep it secure and accurate, and respect people’s rights over it.' },
  { name: 'Tax and accounting records', what: 'Keep invoices, payroll and accounting records for as long as local tax and company law requires.' },
  { name: 'Employment law', what: 'Pay statutory contributions and keep attendance, leave and pay records.' },
  { name: 'Food safety', what: 'Keep batch, expiry and quality records for the food you produce and sell.' },
];

function Block({ title, children, defaultOpen = false }: { title: string; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-t border-stone-200 first:border-t-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left text-sm font-medium text-stone-900 hover:bg-stone-50"
      >
        {title}
        <svg className={`h-4 w-4 shrink-0 text-stone-400 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && <div className="px-5 pb-4 text-sm text-stone-600">{children}</div>}
    </div>
  );
}

const List = ({ items }: { items: string[] }) => (
  <ul className="list-disc space-y-1.5 pl-4">
    {items.map((item) => (
      <li key={item}>{item}</li>
    ))}
  </ul>
);

type Acceptance = { version: string; accepted: boolean; accepted_at: string | null; user_name: string };

const authHeaders = () => ({
  Authorization: `Bearer ${typeof window !== 'undefined' ? localStorage.getItem('token') || '' : ''}`,
  Accept: 'application/json',
});

export default function CompliancePanel({ country }: { country?: string | null }) {
  const isSriLanka = String(country || 'Sri Lanka').trim().toLowerCase().replace(/\s+/g, '') === 'srilanka';
  const [acceptance, setAcceptance] = useState<Acceptance | null>(null);
  const [loading, setLoading] = useState(true);
  const [ticked, setTicked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Each user agrees once per version of the terms; the server keeps the record.
  useEffect(() => {
    let active = true;
    axios
      .get('/api/terms/acceptance', { headers: authHeaders() })
      .then((res) => {
        if (active) setAcceptance(res.data?.data || null);
      })
      .catch(() => {
        if (active) setError('Could not check whether you have agreed to the terms.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const agree = async () => {
    if (!acceptance || !ticked) return;
    setSaving(true);
    setError('');
    try {
      const res = await axios.post('/api/terms/acceptance', { version: acceptance.version, agreed: true }, { headers: authHeaders() });
      setAcceptance(res.data?.data || null);
    } catch (err) {
      const data = (err as { response?: { data?: { message?: string; errors?: Record<string, string[]> } } })?.response?.data;
      setError((data?.errors && Object.values(data.errors).flat()[0]) || data?.message || 'Could not save your agreement. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const agreedOn = acceptance?.accepted_at
    ? new Date(acceptance.accepted_at.replace(' ', 'T')).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
    : '';

  return (
    <aside className="rounded-lg border border-stone-200 bg-white" aria-labelledby="compliance-title">
      <div className="border-b border-stone-200 px-5 py-4">
        <div className="flex items-center justify-between gap-2">
          <h2 id="compliance-title" className="text-sm font-semibold text-stone-900">
            Terms of use and compliance
          </h2>
          {acceptance && (
            <span
              className={`shrink-0 rounded px-1.5 py-0.5 text-xs font-medium ${
                acceptance.accepted ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
              }`}
            >
              {acceptance.accepted ? 'Agreed' : 'Not yet agreed'}
            </span>
          )}
        </div>
        <p className="mt-0.5 text-xs text-stone-500">What everyone using this system agrees to, and the rules that commonly apply.</p>
      </div>

      <Block title="Using this system" defaultOpen>
        <List
          items={[
            'Each person signs in with their own account. Never share passwords.',
            'Enter information that is accurate and complete. Invoices, payroll and reports depend on it.',
            'Only open the modules your role allows. Access is limited by role and branch.',
            'Changes to financial records, such as payments, adjustments and resets, are recorded with who made them.',
            'Do not delete or alter records to hide a mistake. Correct them with a new entry instead.',
          ]}
        />
      </Block>

      <Block title="AI assistant">
        <List
          items={[
            'What you type into the Assistant is sent to an external AI service (OpenAI) to produce an answer.',
            'Do not enter passwords, bank details or other people’s private information in the Assistant.',
            'AI answers can be wrong or out of date. Check them before acting, especially on figures, tax or legal matters.',
            'The Assistant is a helper, not professional advice. Final decisions stay with the responsible person.',
          ]}
        />
      </Block>

      <Block title="Personal data">
        <List
          items={[
            'Employee, candidate and customer details are personal data. Use them only for HR, payroll and business purposes.',
            'Give access only to staff who need it, and remove access when someone leaves.',
            'Keep personal data accurate, and do not keep it longer than needed.',
            'Store database backups securely. They contain all business and personal data.',
          ]}
        />
      </Block>

      <Block title={isSriLanka ? 'Sri Lankan laws that commonly apply' : 'Regulations that commonly apply'}>
        {isSriLanka ? (
          <div className="space-y-4">
            {SRI_LANKA_LAWS.map((g) => (
              <div key={g.group}>
                <p className="text-xs font-medium text-stone-500">{g.group}</p>
                <ul className="mt-1.5 space-y-2">
                  {g.laws.map((law) => (
                    <li key={law.name}>
                      <p className="text-sm font-medium text-stone-800">{law.name}</p>
                      <p className="text-xs text-stone-500">{law.what}</p>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ) : (
          <ul className="space-y-2">
            {GENERAL_RULES.map((law) => (
              <li key={law.name}>
                <p className="text-sm font-medium text-stone-800">{law.name}</p>
                <p className="text-xs text-stone-500">{law.what}</p>
              </li>
            ))}
          </ul>
        )}
      </Block>

      <div className="border-t border-stone-200 px-5 py-4">
        {loading ? (
          <p className="text-sm text-stone-400">Checking your agreement…</p>
        ) : acceptance?.accepted ? (
          <p className="flex items-start gap-2 text-sm text-stone-700">
            <span
              aria-hidden="true"
              className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-[11px] font-bold text-white"
            >
              ✓
            </span>
            <span>
              {acceptance.user_name}, you agreed to these terms on {agreedOn}.
            </span>
          </p>
        ) : (
          <div className="rounded-md border border-amber-200 bg-amber-50/60 px-3 py-3">
            <label className="flex cursor-pointer items-start gap-2.5 text-sm text-stone-800">
              <input
                type="checkbox"
                checked={ticked}
                onChange={(e) => setTicked(e.target.checked)}
                disabled={!acceptance || saving}
                className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-stone-400 accent-stone-900"
              />
              <span>I have read and agree to these terms of use, including how the AI assistant handles what I type.</span>
            </label>
            <button
              type="button"
              onClick={agree}
              disabled={!ticked || saving || !acceptance}
              className="mt-3 inline-flex w-full items-center justify-center rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-stone-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {saving ? 'Saving…' : 'I agree'}
            </button>
          </div>
        )}
        {error && <p className="mt-2 text-xs text-rose-700">{error}</p>}
      </div>

      <p className="border-t border-stone-200 px-5 py-3 text-xs leading-relaxed text-stone-400">
        General guidance only, not legal advice. Laws and contribution rates change; confirm your obligations with your accountant or legal adviser.
      </p>
    </aside>
  );
}
