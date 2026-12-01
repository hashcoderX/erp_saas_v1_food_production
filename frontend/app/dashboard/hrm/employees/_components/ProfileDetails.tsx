'use client';

import type { ReactNode } from 'react';

type Person = { first_name?: string; last_name?: string; employee_code?: string } | null | undefined;

export type ProfileDetailsEmployee = {
  email?: string | null;
  phone?: string | null;
  employee_nic?: string | null;
  address?: string | null;
  hire_date?: string | null;
  date_of_birth?: string | null;
  branch?: { name?: string } | null;
  reporting_person?: Person;
  reportingPerson?: Person;
  basic_salary?: number | string | null;
  commission?: number | string | null;
  commission_base?: string | null;
  epf_employee_contribution?: number | string | null;
  epf_employer_contribution?: number | string | null;
  etf_employee_contribution?: number | string | null;
  etf_employer_contribution?: number | string | null;
  tin?: string | null;
  tax_applicable?: boolean | null;
  tax_relief_eligible?: boolean | null;
  apit_tax_rate?: number | string | null;
  apit_tax_amount?: number | string | null;
};

const fmtDate = (v?: string | null) => {
  if (!v) return null;
  const d = new Date(String(v).length <= 10 ? `${v}T00:00:00` : v);
  return Number.isNaN(d.getTime()) ? v : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};

const ageOn = (v?: string | null) => {
  if (!v) return null;
  const b = new Date(v);
  if (Number.isNaN(b.getTime())) return null;
  const n = new Date();
  return n.getFullYear() - b.getFullYear() - (n < new Date(n.getFullYear(), b.getMonth(), b.getDate()) ? 1 : 0);
};

const money = (v?: number | string | null) =>
  `LKR ${Number(v || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pct = (v?: number | string | null) => `${Number(v || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}%`;

function Field({ label, value, wide = false }: { label: string; value: ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? 'sm:col-span-2' : ''}>
      <dt className="text-xs text-stone-500">{label}</dt>
      <dd className="mt-0.5 break-words text-sm text-stone-900">
        {value === null || value === undefined || value === '' ? <span className="text-stone-400">Not set</span> : value}
      </dd>
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-stone-200">
      <h4 className="border-b border-stone-200 bg-stone-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-stone-500">{title}</h4>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-3 px-4 py-4 sm:grid-cols-2">{children}</dl>
    </section>
  );
}

export default function ProfileDetails({
  p,
  employeeTypeLabel,
  paymentTypeLabel,
  workTime,
}: {
  p: ProfileDetailsEmployee;
  employeeTypeLabel: string;
  paymentTypeLabel: string;
  workTime?: { title: string; detail: string } | null;
}) {
  const reportsTo = p.reporting_person || p.reportingPerson;
  const reportsToName = reportsTo ? `${reportsTo.first_name || ''} ${reportsTo.last_name || ''}`.trim() || reportsTo.employee_code || null : null;
  const dob = fmtDate(p.date_of_birth);
  const age = ageOn(p.date_of_birth);
  const base = p.commission_base === 'own_business' ? 'own business' : p.commission_base === 'company_profit' ? 'company profit' : null;

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Group title="Contact">
        <Field label="Email" value={p.email ? <a href={`mailto:${p.email}`} className="hover:underline">{p.email}</a> : null} wide />
        <Field label="Phone" value={p.phone ? <a href={`tel:${p.phone}`} className="hover:underline">{p.phone}</a> : null} />
        <Field label="NIC" value={p.employee_nic} />
        <Field label="Address" value={p.address} wide />
      </Group>

      <Group title="Employment">
        <Field label="Hire date" value={fmtDate(p.hire_date)} />
        <Field label="Branch" value={p.branch?.name} />
        <Field label="Employment type" value={employeeTypeLabel} />
        <Field label="Paid by" value={paymentTypeLabel} />
        <Field label="Reports to" value={reportsToName} />
        <Field label="Date of birth" value={dob ? `${dob}${age !== null ? ` (age ${age})` : ''}` : null} />
        <Field
          label="Working time"
          wide
          value={
            workTime ? (
              <>
                {workTime.title}
                <span className="block text-xs text-stone-500">{workTime.detail}</span>
              </>
            ) : null
          }
        />
      </Group>

      <Group title="Pay">
        <Field label="Basic salary" value={<span className="tabular-nums">{money(p.basic_salary)}</span>} />
        <Field label="Commission" value={Number(p.commission || 0) > 0 ? `${pct(p.commission)}${base ? ` of ${base}` : ''}` : 'None'} />
        <Field label="EPF (employee / employer)" value={`${pct(p.epf_employee_contribution)} / ${pct(p.epf_employer_contribution)}`} />
        <Field label="ETF (employee / employer)" value={`${pct(p.etf_employee_contribution)} / ${pct(p.etf_employer_contribution)}`} />
      </Group>

      <Group title="Tax">
        <Field label="TIN" value={p.tin} />
        <Field label="PAYE / APIT applies" value={p.tax_applicable ? 'Yes' : 'No'} />
        <Field label="Tax relief eligible" value={p.tax_relief_eligible ? 'Yes' : 'No'} />
        <Field label="PAYE / APIT" value={p.tax_applicable ? `${pct(p.apit_tax_rate)} · ${money(p.apit_tax_amount)}` : 'Not deducted'} />
      </Group>
    </div>
  );
}
