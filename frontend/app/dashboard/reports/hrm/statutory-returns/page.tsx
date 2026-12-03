'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createApiClient } from '@/lib/apiClient';
import { downloadCsv, money, nice } from '../../_lib/usePeriodReport';
import { downloadReportPdf, pdfMoney } from '../../_lib/reportPdf';

type Employer = { name: string; address: string; epf_registration_number: string | null; etf_registration_number: string | null; tax_identification_number: string | null };
type Person = { employee_id: number; code: string; name: string; nic: string | null; epf_member_number: string | null; tin: string | null; checks: string[] };
type EpfLine = Person & { earnings: number; epf_employee: number; epf_employer: number; epf_total: number; etf_employer: number; status: string };
type EpfReport = { month: string; employer: Employer; lines: EpfLine[]; totals: { members: number; earnings: number; epf_employee: number; epf_employer: number; epf_total: number; etf_employer: number }; due: { epf: string; etf: string }; lines_with_issues: number; notes: string[] };
type EtfHalfLine = Person & { months: Record<string, number>; earnings: number; total: number };
type EtfHalfReport = { period_label: string; months: string[]; employer: Employer; lines: EtfHalfLine[]; month_totals: Record<string, number>; total: number; due: string; notes: string[] };
type ApitLine = Person & { gross: number; apit: number; status: string };
type ApitMonthReport = { month: string; employer: Employer; lines: ApitLine[]; totals: { employees: number; taxed: number; gross: number; apit: number }; due: string; lines_with_issues: number; notes: string[] };
type ApitYearLine = Person & { gross: number; apit: number; months_paid: number; by_month: Record<string, { gross: number; apit: number }> };
type ApitYearReport = { year_of_assessment: string; from: string; to: string; months: string[]; employer: Employer; lines: ApitYearLine[]; totals: { gross: number; apit: number }; notes: string[] };

type Tab = 'epf' | 'etf-half' | 'apit' | 'apit-year';
const TABS: { key: Tab; label: string }[] = [
  { key: 'epf', label: 'EPF & ETF (monthly)' },
  { key: 'etf-half', label: 'ETF half-year return' },
  { key: 'apit', label: 'APIT (monthly)' },
  { key: 'apit-year', label: 'APIT annual' },
];

const now = new Date();
const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const monthLabel = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
const shortMonth = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-GB', { month: 'short' });

function EmployerBlock({ employer, title, period, regLabel, regValue }: { employer: Employer; title: string; period: string; regLabel: string; regValue: string | null }) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-stone-200 pb-3">
      <div>
        <h2 className="text-base font-semibold text-stone-900">{title}</h2>
        <p className="text-sm text-stone-700">{employer.name}</p>
        {employer.address && <p className="text-xs text-stone-500">{employer.address}</p>}
      </div>
      <dl className="text-right text-xs">
        <dt className="text-stone-500">{regLabel}</dt>
        <dd className={`font-medium ${regValue ? 'text-stone-900' : 'text-rose-700'}`}>{regValue || 'Not set — add it in Company settings'}</dd>
        <dt className="mt-1 text-stone-500">Period</dt>
        <dd className="font-medium text-stone-900">{period}</dd>
      </dl>
    </div>
  );
}

function Checks({ checks }: { checks: string[] }) {
  if (!checks.length) return null;
  return <span className="mt-0.5 block text-xs text-amber-800">{checks.join(' · ')}</span>;
}

function Signature() {
  return (
    <div className="mt-8 grid grid-cols-2 gap-10 text-xs text-stone-500">
      <div className="border-t border-stone-400 pt-1">Prepared by (name, signature, date)</div>
      <div className="border-t border-stone-400 pt-1">Certified by employer (name, designation, signature, company seal)</div>
    </div>
  );
}

export default function StatutoryReturnsPage() {
  const router = useRouter();
  const [token, setToken] = useState('');
  const [tab, setTab] = useState<Tab>('epf');
  const [month, setMonth] = useState(ym(lastMonth));
  const [half, setHalf] = useState<{ year: number; half: 1 | 2 }>(now.getMonth() >= 6 ? { year: now.getFullYear(), half: 1 } : { year: now.getFullYear() - 1, half: 2 });
  const [yaStart, setYaStart] = useState(now.getMonth() >= 3 ? now.getFullYear() - 1 : now.getFullYear() - 2);
  const [loaded, setLoaded] = useState<{ key: string; report: EpfReport | EtfHalfReport | ApitMonthReport | ApitYearReport } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [certFor, setCertFor] = useState<number | null>(null);

  useEffect(() => {
    const stored = localStorage.getItem('token');
    if (!stored) {
      router.push('/');
      return;
    }
    setToken(stored);
  }, [router]);

  const request = useMemo(() => {
    if (tab === 'epf') return { url: '/hr/statutory/epf-etf', params: { month } };
    if (tab === 'etf-half') return { url: '/hr/statutory/etf-half-year', params: { year: half.year, half: half.half } };
    if (tab === 'apit') return { url: '/hr/statutory/apit-month', params: { month } };
    return { url: '/hr/statutory/apit-year', params: { start_year: yaStart } };
  }, [tab, month, half, yaStart]);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      setLoading(true);
      setError('');
      setCertFor(null);
      const res = await createApiClient(token).get(request.url, { params: request.params });
      const report = res.data?.data;
      setLoaded(report ? { key: JSON.stringify(request), report } : null);
    } catch (e) {
      setError((e as { response?: { data?: { message?: string } } })?.response?.data?.message || 'The return could not be loaded.');
      setLoaded(null);
    } finally {
      setLoading(false);
    }
  }, [token, request]);

  useEffect(() => {
    load();
  }, [load]);

  if (!token) return <PageSkeleton />;

  // Only use data loaded for the current tab and period; while a new one loads, the old one is not drawn with the wrong layout.
  const data = loaded && loaded.key === JSON.stringify(request) ? loaded.report : null;

  const halfOptions = [0, 1, 2, 3].map((i) => {
    const y = now.getFullYear() - Math.floor(i / 2);
    const h = (i % 2 === 0 ? (now.getMonth() >= 6 ? 1 : 2) : now.getMonth() >= 6 ? 2 : 1) as 1 | 2;
    return { year: h === 2 && i % 2 === 0 && now.getMonth() < 6 ? y - 1 : y, half: h };
  });

  const exportCsv = () => {
    if (!data) return;
    if (tab === 'epf') {
      const d = data as EpfReport;
      downloadCsv(`epf-etf-${d.month}.csv`, [
        ['Member no.', 'NIC', 'Employee', 'Code', 'Total earnings', 'Employee EPF (8%)', 'Employer EPF (12%)', 'Total EPF', 'Employer ETF (3%)', 'Checks'],
        ...d.lines.map((l) => [l.epf_member_number, l.nic, l.name, l.code, l.earnings, l.epf_employee, l.epf_employer, l.epf_total, l.etf_employer, l.checks.join('; ')]),
        ['', '', 'Total', '', d.totals.earnings, d.totals.epf_employee, d.totals.epf_employer, d.totals.epf_total, d.totals.etf_employer, ''],
      ]);
    } else if (tab === 'etf-half') {
      const d = data as EtfHalfReport;
      downloadCsv(`etf-half-year-${d.period_label.replace(/\s+/g, '-')}.csv`, [
        ['Member no.', 'NIC', 'Employee', ...d.months.map(shortMonth), 'Total'],
        ...d.lines.map((l) => [l.epf_member_number, l.nic, l.name, ...d.months.map((m) => l.months[m]), l.total]),
        ['', '', 'Total', ...d.months.map((m) => d.month_totals[m]), d.total],
      ]);
    } else if (tab === 'apit') {
      const d = data as ApitMonthReport;
      downloadCsv(`apit-${d.month}.csv`, [
        ['TIN', 'NIC', 'Employee', 'Code', 'Gross remuneration', 'APIT deducted', 'Checks'],
        ...d.lines.map((l) => [l.tin, l.nic, l.name, l.code, l.gross, l.apit, l.checks.join('; ')]),
        ['', '', 'Total', '', d.totals.gross, d.totals.apit, ''],
      ]);
    } else {
      const d = data as ApitYearReport;
      downloadCsv(`apit-year-${d.year_of_assessment.replace('/', '-')}.csv`, [
        ['TIN', 'NIC', 'Employee', 'Code', 'Months paid', 'Gross remuneration', 'APIT deducted'],
        ...d.lines.map((l) => [l.tin, l.nic, l.name, l.code, l.months_paid, l.gross, l.apit]),
        ['', '', 'Total', '', '', d.totals.gross, d.totals.apit],
      ]);
    }
  };

  const issues = data && 'lines' in data ? (data.lines as Person[]).filter((l) => l.checks.length).length : 0;
  const cert = tab === 'apit-year' && certFor !== null && data ? (data as ApitYearReport).lines.find((l) => l.employee_id === certFor) : null;

  const exportPdf = () => {
    if (!data) return;
    const company = { name: data.employer.name, address: data.employer.address };
    const signatures = ['Prepared by (name, signature, date)', 'Certified by employer (name, designation, signature, company seal)'];
    const missing = (v: string | null) => v || 'missing';
    const withChecks = (name: string, checks: string[]) => (checks.length ? `${name}\n(${checks.join('; ')})` : name);

    if (tab === 'epf') {
      const d = data as EpfReport;
      downloadReportPdf({
        fileName: `epf-etf-c-form-${d.month}`,
        title: 'EPF contributions (C Form) with ETF',
        company,
        orientation: 'landscape',
        meta: [['EPF registration no.', d.employer.epf_registration_number], ['ETF registration no.', d.employer.etf_registration_number], ['Contribution period', monthLabel(d.month)]],
        summary: [['Members', String(d.totals.members)], ['Total earnings', pdfMoney(d.totals.earnings)], [`Total EPF (pay by ${nice(d.due.epf)})`, pdfMoney(d.totals.epf_total)], [`ETF (pay by ${nice(d.due.etf)})`, pdfMoney(d.totals.etf_employer)]],
        tables: [{
          head: ['Member no.', 'NIC', 'Employee', 'Total earnings', 'Employee 8%', 'Employer 12%', 'Total EPF', 'ETF 3%'],
          numeric: [3, 4, 5, 6, 7],
          body: d.lines.map((l) => [missing(l.epf_member_number), missing(l.nic), withChecks(`${l.name} (${l.code})`, l.checks), pdfMoney(l.earnings), pdfMoney(l.epf_employee), pdfMoney(l.epf_employer), pdfMoney(l.epf_total), pdfMoney(l.etf_employer)]),
          foot: ['', '', 'Total', pdfMoney(d.totals.earnings), pdfMoney(d.totals.epf_employee), pdfMoney(d.totals.epf_employer), pdfMoney(d.totals.epf_total), pdfMoney(d.totals.etf_employer)],
          empty: 'No payroll for this month.',
        }],
        notes: d.notes,
        statement: 'We certify that the above contributions are correct and have been paid for every employee entitled to EPF and ETF for this period.',
        signatures,
      });
    } else if (tab === 'etf-half') {
      const d = data as EtfHalfReport;
      downloadReportPdf({
        fileName: `etf-half-year-${d.period_label.replace(/\s+/g, '-')}`,
        title: 'ETF half-yearly member return',
        company,
        orientation: 'landscape',
        meta: [['ETF registration no.', d.employer.etf_registration_number], ['Period', d.period_label], ['Return due by', nice(d.due)]],
        summary: [['Members', String(d.lines.length)], ['Total ETF for the half-year', pdfMoney(d.total)]],
        tables: [{
          head: ['Member no.', 'NIC', 'Employee', ...d.months.map(shortMonth), 'Total'],
          numeric: [...d.months.map((_, i) => i + 3), d.months.length + 3],
          body: d.lines.map((l) => [missing(l.epf_member_number), missing(l.nic), withChecks(l.name, l.checks), ...d.months.map((m) => (l.months[m] ? pdfMoney(l.months[m]) : '-')), pdfMoney(l.total)]),
          foot: ['', '', 'Total', ...d.months.map((m) => pdfMoney(d.month_totals[m])), pdfMoney(d.total)],
          empty: 'No payroll in this half-year.',
        }],
        notes: d.notes,
        signatures,
      });
    } else if (tab === 'apit') {
      const d = data as ApitMonthReport;
      downloadReportPdf({
        fileName: `apit-schedule-${d.month}`,
        title: 'APIT - monthly schedule of tax deducted',
        company,
        meta: [['Employer TIN', d.employer.tax_identification_number], ['Month', monthLabel(d.month)], ['Pay by', nice(d.due)]],
        summary: [['Employees', String(d.totals.employees)], ['Taxed', String(d.totals.taxed)], ['Gross remuneration', pdfMoney(d.totals.gross)], ['APIT to pay', pdfMoney(d.totals.apit)]],
        tables: [{
          head: ['TIN', 'NIC', 'Employee', 'Gross remuneration', 'APIT deducted'],
          numeric: [3, 4],
          body: d.lines.map((l) => [l.tin || '-', missing(l.nic), withChecks(`${l.name} (${l.code})`, l.checks), pdfMoney(l.gross), pdfMoney(l.apit)]),
          foot: ['', '', 'Total', pdfMoney(d.totals.gross), pdfMoney(d.totals.apit)],
          empty: 'No payroll for this month.',
        }],
        notes: d.notes,
        signatures,
      });
    } else {
      const d = data as ApitYearReport;
      if (cert) {
        downloadReportPdf({
          fileName: `apit-certificate-${cert.code}-${d.year_of_assessment.replace('/', '-')}`,
          title: 'Certificate of income and tax deducted (APIT)',
          company,
          meta: [['Employer TIN', d.employer.tax_identification_number], ['Year of assessment', d.year_of_assessment]],
          summary: [['Employee', cert.name], ['NIC', cert.nic || '-'], ['TIN', cert.tin || '-'], ['Employee no.', cert.code]],
          tables: [{
            head: ['Month', 'Gross remuneration', 'APIT deducted'],
            numeric: [1, 2],
            body: d.months.map((m) => [monthLabel(m), cert.by_month[m]?.gross ? pdfMoney(cert.by_month[m].gross) : '-', cert.by_month[m]?.apit ? pdfMoney(cert.by_month[m].apit) : '-']),
            foot: ['Total for the year', pdfMoney(cert.gross), pdfMoney(cert.apit)],
          }],
          statement: 'We certify that the above remuneration was paid and the tax shown was deducted and paid to the Commissioner General of Inland Revenue.',
          signatures: ['Certified by employer (name, designation, signature, company seal)'],
        });
        return;
      }
      downloadReportPdf({
        fileName: `apit-annual-${d.year_of_assessment.replace('/', '-')}`,
        title: 'APIT - annual schedule of employees',
        company,
        meta: [['Employer TIN', d.employer.tax_identification_number], ['Year of assessment', `${d.year_of_assessment} (${monthLabel(d.from)} - ${monthLabel(d.to)})`]],
        summary: [['Employees', String(d.lines.length)], ['Gross remuneration', pdfMoney(d.totals.gross)], ['APIT deducted', pdfMoney(d.totals.apit)]],
        tables: [{
          head: ['TIN', 'NIC', 'Employee', 'Months', 'Gross remuneration', 'APIT deducted'],
          numeric: [3, 4, 5],
          body: d.lines.map((l) => [l.tin || '-', missing(l.nic), withChecks(`${l.name} (${l.code})`, l.checks), l.months_paid, pdfMoney(l.gross), pdfMoney(l.apit)]),
          foot: ['', '', 'Total', '', pdfMoney(d.totals.gross), pdfMoney(d.totals.apit)],
          empty: 'No payroll in this year of assessment.',
        }],
        notes: d.notes,
        signatures,
      });
    }
  };

  return (
    <div className="space-y-5">
      <style>{`@media print { .no-print { display: none !important; } body { background: #fff; } .print-only { display: block !important; } }`}</style>

      <div className="no-print">
        <Link href="/dashboard/reports" className="text-xs text-stone-500 hover:text-stone-800">
          ← Reports
        </Link>
        <h1 className="mt-1 text-xl font-semibold text-stone-900">EPF, ETF &amp; APIT returns</h1>
        <p className="mt-0.5 max-w-3xl text-sm text-stone-500">
          Built from the approved payroll. Check the warnings, then print or export each return for the Central Bank (EPF), the ETF Board and the Inland Revenue (APIT).
        </p>
      </div>

      <div className="no-print flex flex-wrap items-end justify-between gap-3 rounded-lg border border-stone-200 bg-white p-4">
        <div className="flex flex-wrap gap-1.5">
          {TABS.map((t) => (
            <button key={t.key} type="button" onClick={() => setTab(t.key)} className={`rounded-md px-3 py-1.5 text-sm ${tab === t.key ? 'bg-stone-900 text-white' : 'border border-stone-300 bg-white text-stone-700 hover:bg-stone-50'}`}>
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex items-end gap-2">
          {(tab === 'epf' || tab === 'apit') && (
            <label className="text-xs text-stone-600">
              Month
              <input type="month" value={month} max={ym(now)} onChange={(e) => setMonth(e.target.value)} className="mt-1 block rounded-md border border-stone-300 px-2 py-1.5 text-sm text-stone-900" />
            </label>
          )}
          {tab === 'etf-half' && (
            <label className="text-xs text-stone-600">
              Half-year
              <select value={`${half.year}-${half.half}`} onChange={(e) => { const [y, h] = e.target.value.split('-').map(Number); setHalf({ year: y, half: h as 1 | 2 }); }} className="mt-1 block rounded-md border border-stone-300 px-2 py-1.5 text-sm text-stone-900">
                {Array.from(new Map(halfOptions.map((o) => [`${o.year}-${o.half}`, o])).values()).map((o) => (
                  <option key={`${o.year}-${o.half}`} value={`${o.year}-${o.half}`}>
                    {o.half === 1 ? 'January – June' : 'July – December'} {o.year}
                  </option>
                ))}
              </select>
            </label>
          )}
          {tab === 'apit-year' && (
            <label className="text-xs text-stone-600">
              Year of assessment
              <select value={yaStart} onChange={(e) => setYaStart(Number(e.target.value))} className="mt-1 block rounded-md border border-stone-300 px-2 py-1.5 text-sm text-stone-900">
                {[0, 1, 2, 3].map((i) => {
                  const y = (now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1) - i;
                  return (
                    <option key={y} value={y}>
                      {y}/{String((y + 1) % 100).padStart(2, '0')} (1 Apr {y} – 31 Mar {y + 1})
                    </option>
                  );
                })}
              </select>
            </label>
          )}
          <button type="button" onClick={exportCsv} disabled={!data} className="rounded-md border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50">
            Export CSV
          </button>
          <button type="button" onClick={exportPdf} disabled={!data} className="rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-50">
            {cert ? 'Certificate PDF' : 'Download PDF'}
          </button>
        </div>
      </div>

      {error && <p className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}

      {data && !cert && (
        <div className="no-print space-y-2">
          {issues > 0 && (
            <p className="rounded-md border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
              {issues} employee{issues === 1 ? ' needs' : 's need'} attention before filing (shown under the name). Fix the employee or payroll, then reload.
            </p>
          )}
          {data.notes.map((n, i) => (
            <p key={i} className="rounded-md border border-stone-200 bg-stone-50 px-4 py-2.5 text-sm text-stone-700">
              {n}
            </p>
          ))}
        </div>
      )}

      {loading && !data ? (
        <div className="rounded-lg border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">Preparing the return…</div>
      ) : !data ? null : tab === 'epf' ? (
        (() => {
          const d = data as EpfReport;
          return (
            <div className="rounded-lg border border-stone-200 bg-white px-6 py-5">
              <EmployerBlock employer={d.employer} title="EPF contributions — C Form, with ETF" period={monthLabel(d.month)} regLabel="EPF / ETF registration no." regValue={[d.employer.epf_registration_number, d.employer.etf_registration_number].filter(Boolean).join(' / ') || null} />
              <dl className="mb-4 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-stone-200 bg-stone-200 text-sm md:grid-cols-4">
                <div className="bg-white px-3 py-2"><dt className="text-xs text-stone-500">Members</dt><dd className="font-semibold">{d.totals.members}</dd></div>
                <div className="bg-white px-3 py-2"><dt className="text-xs text-stone-500">Total EPF to pay</dt><dd className="font-semibold tabular-nums">{money(d.totals.epf_total)}</dd><dd className="text-xs text-stone-500">by {nice(d.due.epf)}</dd></div>
                <div className="bg-white px-3 py-2"><dt className="text-xs text-stone-500">ETF to pay</dt><dd className="font-semibold tabular-nums">{money(d.totals.etf_employer)}</dd><dd className="text-xs text-stone-500">by {nice(d.due.etf)}</dd></div>
                <div className="bg-white px-3 py-2"><dt className="text-xs text-stone-500">Total earnings</dt><dd className="font-semibold tabular-nums">{money(d.totals.earnings)}</dd></div>
              </dl>
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead className="border-b border-stone-300 text-xs text-stone-500">
                    <tr>
                      <th className="py-2 pr-3 text-left font-medium">Member no.</th>
                      <th className="py-2 pr-3 text-left font-medium">NIC</th>
                      <th className="py-2 pr-3 text-left font-medium">Employee</th>
                      <th className="py-2 px-2 text-right font-medium">Total earnings</th>
                      <th className="py-2 px-2 text-right font-medium">Employee 8%</th>
                      <th className="py-2 px-2 text-right font-medium">Employer 12%</th>
                      <th className="py-2 px-2 text-right font-medium">Total EPF</th>
                      <th className="py-2 pl-2 text-right font-medium">ETF 3%</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {d.lines.length === 0 ? (
                      <tr><td colSpan={8} className="py-8 text-center text-stone-500">No payroll for this month.</td></tr>
                    ) : (
                      d.lines.map((l) => (
                        <tr key={l.employee_id}>
                          <td className={`py-2 pr-3 ${l.epf_member_number ? '' : 'text-rose-700'}`}>{l.epf_member_number || 'missing'}</td>
                          <td className={`py-2 pr-3 ${l.nic ? '' : 'text-rose-700'}`}>{l.nic || 'missing'}</td>
                          <td className="py-2 pr-3">{l.name} <span className="text-xs text-stone-400">{l.code}</span><Checks checks={l.checks} /></td>
                          <td className="py-2 px-2 text-right tabular-nums">{money(l.earnings)}</td>
                          <td className="py-2 px-2 text-right tabular-nums">{money(l.epf_employee)}</td>
                          <td className="py-2 px-2 text-right tabular-nums">{money(l.epf_employer)}</td>
                          <td className="py-2 px-2 text-right font-medium tabular-nums">{money(l.epf_total)}</td>
                          <td className="py-2 pl-2 text-right tabular-nums">{money(l.etf_employer)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  <tfoot className="border-t-2 border-stone-900 font-semibold">
                    <tr>
                      <td colSpan={3} className="py-2">Total</td>
                      <td className="py-2 px-2 text-right tabular-nums">{money(d.totals.earnings)}</td>
                      <td className="py-2 px-2 text-right tabular-nums">{money(d.totals.epf_employee)}</td>
                      <td className="py-2 px-2 text-right tabular-nums">{money(d.totals.epf_employer)}</td>
                      <td className="py-2 px-2 text-right tabular-nums">{money(d.totals.epf_total)}</td>
                      <td className="py-2 pl-2 text-right tabular-nums">{money(d.totals.etf_employer)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              <Signature />
            </div>
          );
        })()
      ) : tab === 'etf-half' ? (
        (() => {
          const d = data as EtfHalfReport;
          return (
            <div className="rounded-lg border border-stone-200 bg-white px-6 py-5">
              <EmployerBlock employer={d.employer} title="ETF half-yearly member return" period={d.period_label} regLabel="ETF registration no." regValue={d.employer.etf_registration_number} />
              <p className="mb-3 text-sm text-stone-600">Total ETF for the half-year: <span className="font-semibold tabular-nums text-stone-900">{money(d.total)}</span> · return due by {nice(d.due)}</p>
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead className="border-b border-stone-300 text-xs text-stone-500">
                    <tr>
                      <th className="py-2 pr-3 text-left font-medium">Member no.</th>
                      <th className="py-2 pr-3 text-left font-medium">NIC</th>
                      <th className="py-2 pr-3 text-left font-medium">Employee</th>
                      {d.months.map((m) => <th key={m} className="py-2 px-2 text-right font-medium">{shortMonth(m)}</th>)}
                      <th className="py-2 pl-2 text-right font-medium">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {d.lines.length === 0 ? (
                      <tr><td colSpan={d.months.length + 4} className="py-8 text-center text-stone-500">No payroll in this half-year.</td></tr>
                    ) : (
                      d.lines.map((l) => (
                        <tr key={l.employee_id}>
                          <td className="py-2 pr-3">{l.epf_member_number || <span className="text-rose-700">missing</span>}</td>
                          <td className="py-2 pr-3">{l.nic || <span className="text-rose-700">missing</span>}</td>
                          <td className="py-2 pr-3">{l.name}<Checks checks={l.checks} /></td>
                          {d.months.map((m) => <td key={m} className="py-2 px-2 text-right tabular-nums">{l.months[m] ? money(l.months[m]) : '—'}</td>)}
                          <td className="py-2 pl-2 text-right font-medium tabular-nums">{money(l.total)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  <tfoot className="border-t-2 border-stone-900 font-semibold">
                    <tr>
                      <td colSpan={3} className="py-2">Total</td>
                      {d.months.map((m) => <td key={m} className="py-2 px-2 text-right tabular-nums">{money(d.month_totals[m])}</td>)}
                      <td className="py-2 pl-2 text-right tabular-nums">{money(d.total)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              <Signature />
            </div>
          );
        })()
      ) : tab === 'apit' ? (
        (() => {
          const d = data as ApitMonthReport;
          return (
            <div className="rounded-lg border border-stone-200 bg-white px-6 py-5">
              <EmployerBlock employer={d.employer} title="APIT — monthly schedule of tax deducted" period={monthLabel(d.month)} regLabel="Employer TIN" regValue={d.employer.tax_identification_number} />
              <p className="mb-3 text-sm text-stone-600">APIT to pay to the Inland Revenue: <span className="font-semibold tabular-nums text-stone-900">{money(d.totals.apit)}</span> by {nice(d.due)} · {d.totals.taxed} of {d.totals.employees} employees taxed</p>
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead className="border-b border-stone-300 text-xs text-stone-500">
                    <tr>
                      <th className="py-2 pr-3 text-left font-medium">TIN</th>
                      <th className="py-2 pr-3 text-left font-medium">NIC</th>
                      <th className="py-2 pr-3 text-left font-medium">Employee</th>
                      <th className="py-2 px-2 text-right font-medium">Gross remuneration</th>
                      <th className="py-2 pl-2 text-right font-medium">APIT deducted</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {d.lines.length === 0 ? (
                      <tr><td colSpan={5} className="py-8 text-center text-stone-500">No payroll for this month.</td></tr>
                    ) : (
                      d.lines.map((l) => (
                        <tr key={l.employee_id}>
                          <td className="py-2 pr-3">{l.tin || '—'}</td>
                          <td className="py-2 pr-3">{l.nic || <span className="text-rose-700">missing</span>}</td>
                          <td className="py-2 pr-3">{l.name}<Checks checks={l.checks} /></td>
                          <td className="py-2 px-2 text-right tabular-nums">{money(l.gross)}</td>
                          <td className="py-2 pl-2 text-right font-medium tabular-nums">{money(l.apit)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  <tfoot className="border-t-2 border-stone-900 font-semibold">
                    <tr>
                      <td colSpan={3} className="py-2">Total</td>
                      <td className="py-2 px-2 text-right tabular-nums">{money(d.totals.gross)}</td>
                      <td className="py-2 pl-2 text-right tabular-nums">{money(d.totals.apit)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              <Signature />
            </div>
          );
        })()
      ) : (
        (() => {
          const d = data as ApitYearReport;
          if (cert) {
            return (
              <div className="rounded-lg border border-stone-200 bg-white px-6 py-5">
                <button type="button" onClick={() => setCertFor(null)} className="no-print mb-3 text-xs text-stone-500 hover:text-stone-800">← Back to the annual schedule</button>
                <EmployerBlock employer={d.employer} title="Certificate of income and tax deducted (APIT)" period={`Year of assessment ${d.year_of_assessment}`} regLabel="Employer TIN" regValue={d.employer.tax_identification_number} />
                <dl className="mb-4 grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-4">
                  <div><dt className="text-xs text-stone-500">Employee</dt><dd className="font-medium">{cert.name}</dd></div>
                  <div><dt className="text-xs text-stone-500">NIC</dt><dd>{cert.nic || '—'}</dd></div>
                  <div><dt className="text-xs text-stone-500">TIN</dt><dd>{cert.tin || '—'}</dd></div>
                  <div><dt className="text-xs text-stone-500">Employee no.</dt><dd>{cert.code}</dd></div>
                </dl>
                <table className="w-full text-sm">
                  <thead className="border-b border-stone-300 text-xs text-stone-500">
                    <tr><th className="py-2 text-left font-medium">Month</th><th className="py-2 text-right font-medium">Gross remuneration</th><th className="py-2 text-right font-medium">APIT deducted</th></tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {d.months.map((m) => (
                      <tr key={m}><td className="py-1.5">{monthLabel(m)}</td><td className="py-1.5 text-right tabular-nums">{cert.by_month[m]?.gross ? money(cert.by_month[m].gross) : '—'}</td><td className="py-1.5 text-right tabular-nums">{cert.by_month[m]?.apit ? money(cert.by_month[m].apit) : '—'}</td></tr>
                    ))}
                  </tbody>
                  <tfoot className="border-t-2 border-stone-900 font-semibold">
                    <tr><td className="py-2">Total for the year</td><td className="py-2 text-right tabular-nums">{money(cert.gross)}</td><td className="py-2 text-right tabular-nums">{money(cert.apit)}</td></tr>
                  </tfoot>
                </table>
                <p className="mt-4 text-xs text-stone-500">We certify that the above remuneration was paid and the tax shown was deducted and paid to the Commissioner General of Inland Revenue.</p>
                <Signature />
              </div>
            );
          }
          return (
            <div className="rounded-lg border border-stone-200 bg-white px-6 py-5">
              <EmployerBlock employer={d.employer} title="APIT — annual schedule of employees" period={`Year of assessment ${d.year_of_assessment} (${monthLabel(d.from)} – ${monthLabel(d.to)})`} regLabel="Employer TIN" regValue={d.employer.tax_identification_number} />
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead className="border-b border-stone-300 text-xs text-stone-500">
                    <tr>
                      <th className="py-2 pr-3 text-left font-medium">TIN</th>
                      <th className="py-2 pr-3 text-left font-medium">NIC</th>
                      <th className="py-2 pr-3 text-left font-medium">Employee</th>
                      <th className="py-2 px-2 text-right font-medium">Months</th>
                      <th className="py-2 px-2 text-right font-medium">Gross remuneration</th>
                      <th className="py-2 px-2 text-right font-medium">APIT deducted</th>
                      <th className="no-print py-2 pl-2" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {d.lines.length === 0 ? (
                      <tr><td colSpan={7} className="py-8 text-center text-stone-500">No payroll in this year of assessment.</td></tr>
                    ) : (
                      d.lines.map((l) => (
                        <tr key={l.employee_id}>
                          <td className="py-2 pr-3">{l.tin || '—'}</td>
                          <td className="py-2 pr-3">{l.nic || <span className="text-rose-700">missing</span>}</td>
                          <td className="py-2 pr-3">{l.name}<Checks checks={l.checks} /></td>
                          <td className="py-2 px-2 text-right tabular-nums">{l.months_paid}</td>
                          <td className="py-2 px-2 text-right tabular-nums">{money(l.gross)}</td>
                          <td className="py-2 px-2 text-right font-medium tabular-nums">{money(l.apit)}</td>
                          <td className="no-print py-2 pl-2 text-right">
                            <button type="button" onClick={() => setCertFor(l.employee_id)} className="rounded-md border border-stone-300 bg-white px-2 py-1 text-xs font-medium text-stone-700 hover:bg-stone-50">Certificate</button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  <tfoot className="border-t-2 border-stone-900 font-semibold">
                    <tr>
                      <td colSpan={4} className="py-2">Total</td>
                      <td className="py-2 px-2 text-right tabular-nums">{money(d.totals.gross)}</td>
                      <td className="py-2 px-2 text-right tabular-nums">{money(d.totals.apit)}</td>
                      <td className="no-print" />
                    </tr>
                  </tfoot>
                </table>
              </div>
              <Signature />
            </div>
          );
        })()
      )}
    </div>
  );
}
