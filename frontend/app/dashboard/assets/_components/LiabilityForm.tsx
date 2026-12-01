'use client';

import { useEffect, useState } from 'react';
import { api, errorMessage, formatDate, money, today, ui, type Named } from '../_lib/assets';
import {
  FREQUENCY_LABELS,
  INTEREST_METHOD_LABELS,
  type Classification,
  type Liability,
  type SchedulePreview,
} from '../_lib/liabilities';
import { Drawer, Notice } from './ui';

type Form = {
  liability_code: string;
  name: string;
  category: string;
  classification: Classification;
  creditor: string;
  reference: string;
  company_id: string;
  original_amount: string;
  interest_rate: string;
  interest_method: string;
  repayment_frequency: string;
  start_date: string;
  maturity_date: string;
  next_payment_date: string;
  instalment_amount: string;
  mark_earlier_paid: boolean;
  notes: string;
};

const blank = (nextCode: string): Form => ({
  liability_code: nextCode,
  name: '',
  category: '',
  classification: 'current',
  creditor: '',
  reference: '',
  company_id: '',
  original_amount: '',
  interest_rate: '',
  interest_method: 'reducing_balance',
  repayment_frequency: 'monthly',
  start_date: today(),
  maturity_date: '',
  next_payment_date: '',
  instalment_amount: '',
  mark_earlier_paid: true,
  notes: '',
});

const fromLiability = (l: Liability): Form => ({
  liability_code: l.liability_code,
  name: l.name,
  category: l.category,
  classification: l.classification,
  creditor: l.creditor,
  reference: l.reference || '',
  company_id: l.company_id ? String(l.company_id) : '',
  original_amount: String(Number(l.original_amount)),
  interest_rate: Number(l.interest_rate) ? String(Number(l.interest_rate)) : '',
  interest_method: l.interest_method,
  repayment_frequency: l.repayment_frequency,
  start_date: l.start_date,
  maturity_date: l.maturity_date || '',
  next_payment_date: l.first_payment_date,
  instalment_amount: '',
  mark_earlier_paid: false,
  notes: l.notes || '',
});

export default function LiabilityForm({
  liability,
  categories,
  companies,
  nextCode,
  onClose,
  onSaved,
}: {
  liability?: Liability | null;
  categories: Record<string, Classification>;
  companies: Named[];
  nextCode: string;
  onClose: () => void;
  onSaved: (liability: Liability) => void;
}) {
  const editing = Boolean(liability);
  const termsLocked = editing && (liability?.instalments_paid || 0) + Number(liability?.principal_paid || 0) + Number(liability?.interest_paid || 0) > 0;
  const [form, setForm] = useState<Form>(() => (liability ? fromLiability(liability) : blank(nextCode)));
  const [preview, setPreview] = useState<SchedulePreview | null>(null);
  const [previewError, setPreviewError] = useState('');
  const [showSchedule, setShowSchedule] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((prev) => ({ ...prev, [key]: value }));

  const oneTime = form.repayment_frequency === 'one_time';
  const hasInterest = Number(form.interest_rate || 0) > 0;

  const termPayload = () => ({
    original_amount: form.original_amount,
    interest_rate: form.interest_rate || 0,
    interest_method: hasInterest ? form.interest_method : 'none',
    repayment_frequency: form.repayment_frequency,
    start_date: form.start_date,
    maturity_date: oneTime ? null : form.maturity_date || null,
    next_payment_date: form.next_payment_date,
    instalment_amount: oneTime || form.interest_method === 'flat' ? null : form.instalment_amount || null,
  });

  // Live schedule preview while the terms are being entered.
  const termsKey = JSON.stringify(termPayload());
  useEffect(() => {
    if (termsLocked) return;
    const t = termPayload();
    if (!Number(t.original_amount) || !t.start_date || !t.next_payment_date) return;
    if (!oneTime && !t.maturity_date && !t.instalment_amount) return;
    let active = true;
    const timer = setTimeout(() => {
      api
        .post('/api/liabilities/schedule-preview', t)
        .then((res) => {
          if (!active) return;
          setPreview(res.data);
          setPreviewError('');
        })
        .catch((err) => {
          if (!active) return;
          setPreview(null);
          setPreviewError(errorMessage(err, 'Check the repayment terms.'));
        });
    }, 400);
    return () => {
      active = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [termsKey, termsLocked]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    const payload = {
      liability_code: form.liability_code || null,
      name: form.name,
      category: form.category,
      classification: form.classification,
      creditor: form.creditor,
      reference: form.reference || null,
      company_id: form.company_id || null,
      notes: form.notes || null,
      ...(termsLocked ? {} : termPayload()),
      ...(editing ? {} : { mark_earlier_paid: form.mark_earlier_paid && (preview?.earlier_count || 0) > 0 }),
    };
    try {
      const res = editing && liability ? await api.put(`/api/liabilities/${liability.id}`, payload) : await api.post('/api/liabilities', payload);
      onSaved(res.data);
    } catch (err) {
      setError(errorMessage(err, 'Could not save the liability.'));
    } finally {
      setSaving(false);
    }
  };

  const grid = 'grid grid-cols-1 gap-4 sm:grid-cols-2';
  const section = 'space-y-4 border-t border-stone-200 pt-5';

  return (
    <Drawer
      title={editing ? `Edit ${liability?.liability_code}` : 'Register liability'}
      subtitle={termsLocked ? 'Payments exist, so the amount and repayment terms are locked.' : 'Loans, finance, payables and other amounts the business owes.'}
      onClose={onClose}
      busy={saving}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={saving} className={ui.secondaryButton}>
            Cancel
          </button>
          <button type="submit" form="liability-form" disabled={saving} className={ui.primaryButton}>
            {saving ? 'Saving…' : editing ? 'Save changes' : 'Register liability'}
          </button>
        </>
      }
    >
      <form id="liability-form" onSubmit={submit} className="space-y-5">
        <Notice message={error} onClose={() => setError('')} />

        <div className="space-y-4">
          <h4 className="text-sm font-semibold text-stone-900">What is owed, and to whom</h4>
          <div className={grid}>
            <label>
              <span className={ui.label}>Liability code</span>
              <input value={form.liability_code} onChange={(e) => set('liability_code', e.target.value)} disabled={editing} className={ui.input} placeholder="LIB00001" />
            </label>
            <label>
              <span className={ui.label}>Name *</span>
              <input value={form.name} onChange={(e) => set('name', e.target.value)} className={ui.input} placeholder="Machinery Bank Loan" required />
            </label>
            <label>
              <span className={ui.label}>Category *</span>
              <select
                value={form.category}
                onChange={(e) => {
                  const category = e.target.value;
                  setForm((prev) => ({ ...prev, category, classification: categories[category] || prev.classification }));
                }}
                className={ui.input}
                required
              >
                <option value="">Select category</option>
                <optgroup label="Current (due within a year)">
                  {Object.entries(categories)
                    .filter(([, c]) => c === 'current')
                    .map(([name]) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                </optgroup>
                <optgroup label="Non-current (long term)">
                  {Object.entries(categories)
                    .filter(([, c]) => c === 'non_current')
                    .map(([name]) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                </optgroup>
              </select>
            </label>
            <label>
              <span className={ui.label}>Classification</span>
              <select value={form.classification} onChange={(e) => set('classification', e.target.value as Classification)} className={ui.input}>
                <option value="current">Current</option>
                <option value="non_current">Non-current</option>
              </select>
            </label>
            <label>
              <span className={ui.label}>Creditor *</span>
              <input value={form.creditor} onChange={(e) => set('creditor', e.target.value)} className={ui.input} placeholder="Commercial Bank" required />
            </label>
            <label>
              <span className={ui.label}>Loan / account / bill no.</span>
              <input value={form.reference} onChange={(e) => set('reference', e.target.value)} className={ui.input} />
            </label>
            <label className="sm:col-span-2">
              <span className={ui.label}>Branch</span>
              <select value={form.company_id} onChange={(e) => set('company_id', e.target.value)} className={ui.input}>
                <option value="">Whole company</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        <div className={section}>
          <h4 className="text-sm font-semibold text-stone-900">Amount & repayment</h4>
          <fieldset disabled={termsLocked} className={`${grid} disabled:opacity-60`}>
            <label>
              <span className={ui.label}>Original amount (Rs.) *</span>
              <input type="number" min="0.01" step="0.01" value={form.original_amount} onChange={(e) => set('original_amount', e.target.value)} className={ui.input} required />
            </label>
            <label>
              <span className={ui.label}>Repayment</span>
              <select value={form.repayment_frequency} onChange={(e) => set('repayment_frequency', e.target.value)} className={ui.input}>
                {Object.entries(FREQUENCY_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className={ui.label}>Interest rate (% per year)</span>
              <input type="number" min="0" max="100" step="0.001" value={form.interest_rate} onChange={(e) => set('interest_rate', e.target.value)} className={ui.input} placeholder="0" />
            </label>
            <label>
              <span className={ui.label}>Interest method</span>
              <select value={hasInterest ? form.interest_method : 'none'} onChange={(e) => set('interest_method', e.target.value)} disabled={!hasInterest} className={ui.input}>
                {Object.entries(INTEREST_METHOD_LABELS)
                  .filter(([value]) => hasInterest || value === 'none')
                  .filter(([value]) => !hasInterest || value !== 'none')
                  .map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              <span className={ui.label}>Start date *</span>
              <input type="date" value={form.start_date} onChange={(e) => set('start_date', e.target.value)} className={ui.input} required />
            </label>
            {!oneTime && (
              <label>
                <span className={ui.label}>Maturity date</span>
                <input type="date" value={form.maturity_date} onChange={(e) => set('maturity_date', e.target.value)} className={ui.input} />
              </label>
            )}
            <label>
              <span className={ui.label}>{oneTime ? 'Due date *' : 'Next payment date *'}</span>
              <input type="date" value={form.next_payment_date} onChange={(e) => set('next_payment_date', e.target.value)} className={ui.input} required />
            </label>
            {!oneTime && form.interest_method !== 'flat' && (
              <label>
                <span className={ui.label}>Instalment (Rs.)</span>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={form.instalment_amount}
                  onChange={(e) => set('instalment_amount', e.target.value)}
                  className={ui.input}
                  placeholder={preview?.regular_instalment ? `Calculated: ${preview.regular_instalment.toLocaleString('en-LK')}` : 'Leave blank to calculate'}
                />
              </label>
            )}
          </fieldset>
          {!termsLocked && !oneTime && (
            <p className="text-xs text-stone-500">
              Leave the instalment blank and it is calculated from the maturity date. Enter the bank&apos;s figure if it differs slightly.
            </p>
          )}

          {!termsLocked && previewError && <Notice message={previewError} />}

          {!termsLocked && preview && (
            <div className="rounded-md border border-stone-200 bg-stone-50">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 px-4 py-3 text-sm sm:grid-cols-4">
                <div>
                  <dt className="text-xs text-stone-500">{oneTime ? 'Amount due' : 'Instalment'}</dt>
                  <dd className="font-semibold tabular-nums text-stone-900">{money(preview.regular_instalment)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-stone-500">Payments</dt>
                  <dd className="text-stone-900">
                    {preview.instalment_count}
                    {preview.instalment_count > 1 && (
                      <span className="block text-xs text-stone-500">
                        {formatDate(preview.first_due_date)} – {formatDate(preview.last_due_date)}
                      </span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-stone-500">Total interest</dt>
                  <dd className="tabular-nums text-stone-900">{money(preview.total_interest)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-stone-500">Total payable</dt>
                  <dd className="tabular-nums text-stone-900">{money(preview.total_payable)}</dd>
                </div>
              </dl>

              {!editing && preview.earlier_count > 0 && (
                <label className="flex items-start gap-3 border-t border-stone-200 px-4 py-3 text-sm">
                  <input type="checkbox" checked={form.mark_earlier_paid} onChange={(e) => set('mark_earlier_paid', e.target.checked)} className="mt-0.5 rounded border-stone-300" />
                  <span>
                    <span className="font-medium text-stone-900">
                      The {preview.earlier_count} instalment{preview.earlier_count === 1 ? '' : 's'} before {formatDate(form.next_payment_date)} are already paid
                    </span>
                    <span className="block text-stone-500">
                      Outstanding balance will start at <strong className="text-stone-800">{money(form.mark_earlier_paid ? preview.balance_after_earlier : form.original_amount)}</strong>.
                    </span>
                  </span>
                </label>
              )}

              {preview.instalment_count > 1 && (
                <div className="border-t border-stone-200">
                  <button type="button" onClick={() => setShowSchedule((v) => !v)} className="w-full px-4 py-2 text-left text-sm text-stone-700 hover:bg-stone-100">
                    {showSchedule ? 'Hide' : 'Show'} repayment schedule
                  </button>
                  {showSchedule && (
                    <div className="max-h-64 overflow-y-auto border-t border-stone-200 bg-white">
                      <table className="min-w-full text-sm">
                        <thead className="sticky top-0 bg-stone-50">
                          <tr>
                            <th className={ui.th}>#</th>
                            <th className={ui.th}>Due</th>
                            <th className={`${ui.th} text-right`}>Principal</th>
                            <th className={`${ui.th} text-right`}>Interest</th>
                            <th className={`${ui.th} text-right`}>Balance after</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100">
                          {preview.rows.map((r) => (
                            <tr key={r.instalment_no}>
                              <td className="px-4 py-1.5 text-stone-500">{r.instalment_no}</td>
                              <td className="px-4 py-1.5">{formatDate(r.due_date)}</td>
                              <td className="px-4 py-1.5 text-right tabular-nums">{money(r.principal_due)}</td>
                              <td className="px-4 py-1.5 text-right tabular-nums">{money(r.interest_due)}</td>
                              <td className="px-4 py-1.5 text-right tabular-nums">{money(Number(r.opening_balance) - Number(r.principal_due))}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        <div className={section}>
          <label className="block">
            <span className={ui.label}>Notes</span>
            <textarea value={form.notes} onChange={(e) => set('notes', e.target.value)} rows={2} className={`${ui.input} resize-none`} />
          </label>
        </div>
      </form>
    </Drawer>
  );
}
