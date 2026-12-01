'use client';

import { useState } from 'react';
import { api, errorMessage, formatDate, money, today, ui } from '../_lib/assets';
import { PAYMENT_METHOD_LABELS, type Liability } from '../_lib/liabilities';
import { Modal, Notice } from './ui';

type PayTarget = Pick<Liability, 'id' | 'liability_code' | 'name' | 'creditor' | 'outstanding_balance' | 'next_due_date' | 'next_due_amount' | 'overdue_amount'>;

export default function LiabilityPaymentModal({
  liability,
  onClose,
  onDone,
}: {
  liability: PayTarget;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const suggested = Number(liability.overdue_amount || 0) > 0 ? Number(liability.overdue_amount) : Number(liability.next_due_amount || 0);
  const [form, setForm] = useState({
    payment_date: today(),
    amount: suggested ? suggested.toFixed(2) : '',
    penalty: '',
    payment_method: 'bank_transfer',
    reference: '',
    notes: '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (key: keyof typeof form, value: string) => setForm((prev) => ({ ...prev, [key]: value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await api.post(`/api/liabilities/${liability.id}/payments`, {
        ...form,
        penalty: form.penalty || 0,
        reference: form.reference || null,
        notes: form.notes || null,
      });
      onDone(`Payment of ${money(form.amount)} recorded for ${liability.liability_code}.`);
    } catch (err) {
      setError(errorMessage(err, 'Could not record the payment.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title="Record payment"
      subtitle={`${liability.liability_code} · ${liability.name} · ${liability.creditor}`}
      onClose={onClose}
      busy={saving}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={saving} className={ui.secondaryButton}>
            Cancel
          </button>
          <button type="submit" form="liability-payment-form" disabled={saving} className={ui.primaryButton}>
            {saving ? 'Saving…' : 'Record payment'}
          </button>
        </>
      }
    >
      <form id="liability-payment-form" onSubmit={submit} className="space-y-4">
        <Notice message={error} onClose={() => setError('')} />

        <dl className="grid grid-cols-2 gap-3 rounded-md bg-stone-50 px-4 py-3 text-sm">
          <div>
            <dt className="text-xs text-stone-500">Outstanding principal</dt>
            <dd className="font-medium tabular-nums text-stone-900">{money(liability.outstanding_balance)}</dd>
          </div>
          <div>
            <dt className="text-xs text-stone-500">{Number(liability.overdue_amount) > 0 ? 'Overdue now' : 'Next instalment'}</dt>
            <dd className={`font-medium tabular-nums ${Number(liability.overdue_amount) > 0 ? 'text-rose-700' : 'text-stone-900'}`}>
              {Number(liability.overdue_amount) > 0 ? money(liability.overdue_amount) : liability.next_due_date ? `${money(liability.next_due_amount)} on ${formatDate(liability.next_due_date)}` : '—'}
            </dd>
          </div>
        </dl>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label>
            <span className={ui.label}>Payment date</span>
            <input type="date" value={form.payment_date} onChange={(e) => set('payment_date', e.target.value)} className={ui.input} required />
          </label>
          <label>
            <span className={ui.label}>Amount paid (Rs.)</span>
            <input type="number" min="0.01" step="0.01" value={form.amount} onChange={(e) => set('amount', e.target.value)} className={ui.input} required />
          </label>
          <label>
            <span className={ui.label}>Of which late fee / penalty</span>
            <input type="number" min="0" step="0.01" value={form.penalty} onChange={(e) => set('penalty', e.target.value)} className={ui.input} placeholder="0.00" />
          </label>
          <label>
            <span className={ui.label}>Paid by</span>
            <select value={form.payment_method} onChange={(e) => set('payment_method', e.target.value)} className={ui.input}>
              {Object.entries(PAYMENT_METHOD_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="sm:col-span-2">
            <span className={ui.label}>Reference (cheque / transfer no.)</span>
            <input value={form.reference} onChange={(e) => set('reference', e.target.value)} className={ui.input} />
          </label>
          <label className="sm:col-span-2">
            <span className={ui.label}>Notes</span>
            <textarea value={form.notes} onChange={(e) => set('notes', e.target.value)} rows={2} className={`${ui.input} resize-none`} />
          </label>
        </div>
        <p className="text-xs text-stone-500">
          The payment clears the oldest unpaid instalment first (interest, then principal). Anything extra goes to the following instalments.
        </p>
      </form>
    </Modal>
  );
}
