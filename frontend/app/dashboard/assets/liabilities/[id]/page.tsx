'use client';

import Link from 'next/link';
import { askReason } from '@/lib/askReason';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import PageSkeleton from '@/app/components/PageSkeleton';
import { api, errorMessage, formatDate, money, today, ui, useAuthGuard, type Named } from '../../_lib/assets';
import {
  CLASSIFICATION_LABELS,
  FREQUENCY_LABELS,
  INSTALMENT_STATUS_STYLES,
  INTEREST_METHOD_LABELS,
  LIABILITY_STATUS_LABELS,
  LIABILITY_STATUS_STYLES,
  PAYMENT_METHOD_LABELS,
  type Classification,
  type Liability,
  type LiabilityPayment,
} from '../../_lib/liabilities';
import LiabilityForm from '../../_components/LiabilityForm';
import LiabilityPaymentModal from '../../_components/LiabilityPaymentModal';
import { EmptyRow, Modal, Notice } from '../../_components/ui';

export default function LiabilityDetailPage() {
  const ready = useAuthGuard();
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const id = params?.id;

  const [liability, setLiability] = useState<Liability | null>(null);
  const [payments, setPayments] = useState<LiabilityPayment[]>([]);
  const [categories, setCategories] = useState<Record<string, Classification>>({});
  const [companies, setCompanies] = useState<Named[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [paying, setPaying] = useState(false);
  const [editing, setEditing] = useState(false);
  const [writingOff, setWritingOff] = useState(false);
  const [writeOff, setWriteOff] = useState({ date: today(), reason: '' });
  const [removingPayment, setRemovingPayment] = useState<LiabilityPayment | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [scheduleView, setScheduleView] = useState<'open' | 'all'>('open');

  const load = async () => {
    try {
      const res = await api.get(`/api/liabilities/${id}`);
      setLiability(res.data);
      setPayments(res.payments || []);
    } catch (err) {
      setError(errorMessage(err, 'Could not load this liability.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!ready || !id) return;
    void load();
    Promise.all([api.get('/api/liabilities/meta'), api.get('/api/companies').catch(() => [])]).then(([meta, comps]) => {
      setCategories(meta.data?.categories || {});
      setCompanies(Array.isArray(comps) ? comps : comps?.data || []);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, id]);

  const schedule = useMemo(() => {
    const rows = liability?.instalments || [];
    return scheduleView === 'all' ? rows : rows.filter((r) => r.status !== 'paid');
  }, [liability, scheduleView]);

  const run = async (fn: () => Promise<unknown>, message: string) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      setSuccess(message);
      await load();
      return true;
    } catch (err) {
      setError(errorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (!ready || loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <PageSkeleton />
      </div>
    );
  }

  if (!liability) {
    return (
      <div className="space-y-4">
        <Notice message={error || 'Liability not found.'} />
        <Link href="/dashboard/assets/liabilities" className={ui.secondaryButton}>
          Back to register
        </Link>
      </div>
    );
  }

  const active = liability.status === 'active';
  const paidPct = Number(liability.original_amount) > 0 ? Math.min(100, (Number(liability.principal_paid) / Number(liability.original_amount)) * 100) : 0;

  const field = (label: string, value: React.ReactNode) => (
    <div>
      <dt className="text-xs text-stone-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-stone-900">{value || '—'}</dd>
    </div>
  );

  return (
    <div className="space-y-6">
      <div>
        <Link href="/dashboard/assets/liabilities" className="text-sm text-stone-500 hover:text-stone-800">
          ← Liability register
        </Link>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-4 border-b border-stone-200 pb-5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-semibold text-stone-900">{liability.name}</h2>
              <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${LIABILITY_STATUS_STYLES[liability.status]}`}>
                {LIABILITY_STATUS_LABELS[liability.status]}
              </span>
            </div>
            <p className="mt-1 text-sm text-stone-500">
              <span className="font-mono">{liability.liability_code}</span> · {liability.creditor}
              {liability.reference ? ` · ${liability.reference}` : ''}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setEditing(true)} className={ui.secondaryButton}>
              Edit
            </button>
            {active && (
              <>
                <button type="button" onClick={() => setWritingOff(true)} className={`${ui.secondaryButton} text-rose-700 hover:bg-rose-50`}>
                  Write off
                </button>
                <button type="button" onClick={() => setPaying(true)} className={ui.primaryButton}>
                  Record payment
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      <Notice message={error} onClose={() => setError('')} />
      <Notice message={success} tone="success" onClose={() => setSuccess('')} />

      {active && liability.overdue_count > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <span>
            <strong>{money(liability.overdue_amount)}</strong> overdue across {liability.overdue_count} instalment{liability.overdue_count === 1 ? '' : 's'}.
          </span>
          <button type="button" onClick={() => setPaying(true)} className="font-medium underline">
            Pay now
          </button>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <section className={`${ui.card} p-5`}>
          <h3 className="text-sm font-semibold text-stone-900">Outstanding</h3>
          <p className="mt-3 text-2xl font-semibold tabular-nums text-stone-900">{money(liability.outstanding_balance)}</p>
          <p className="text-xs text-stone-500">Principal still owed of {money(liability.original_amount)}</p>
          <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-stone-100">
            <div className="h-full rounded-full bg-stone-700" style={{ width: `${paidPct}%` }} />
          </div>
          <p className="mt-1 text-xs text-stone-500">
            {paidPct.toFixed(0)}% repaid · {liability.instalments_paid} of {liability.instalments_total} instalments
          </p>
          <dl className="mt-5 grid grid-cols-2 gap-4">
            {field('Next payment', active && liability.next_due_date ? `${money(liability.next_due_amount)}` : null)}
            {field('Due on', active ? formatDate(liability.next_due_date) : null)}
            {field('Principal repaid', money(liability.principal_paid))}
            {field('Interest paid', money(liability.interest_paid))}
            {field('Total interest', money(liability.total_interest))}
            {field('Interest still to pay', money(liability.interest_remaining))}
          </dl>
        </section>

        <section className={`${ui.card} p-5 lg:col-span-2`}>
          <h3 className="text-sm font-semibold text-stone-900">Terms</h3>
          <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
            {field('Category', liability.category)}
            {field('Classification', CLASSIFICATION_LABELS[liability.classification])}
            {field('Branch', liability.company?.name || 'Whole company')}
            {field('Interest', Number(liability.interest_rate) > 0 ? `${Number(liability.interest_rate)}% p.a. · ${INTEREST_METHOD_LABELS[liability.interest_method]}` : 'No interest')}
            {field('Repayment', FREQUENCY_LABELS[liability.repayment_frequency])}
            {field('Instalment', liability.instalment_amount ? money(liability.instalment_amount) : null)}
            {field('Start date', formatDate(liability.start_date))}
            {field('First payment', formatDate(liability.first_payment_date))}
            {field('Maturity date', liability.maturity_date ? formatDate(liability.maturity_date) : null)}
            {liability.settled_at && field(liability.status === 'written_off' ? 'Written off' : 'Settled on', formatDate(liability.settled_at))}
          </dl>
          {liability.notes && <p className="mt-5 whitespace-pre-line border-t border-stone-100 pt-4 text-sm text-stone-600">{liability.notes}</p>}
        </section>
      </div>

      <section className={ui.card}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 px-5 py-3">
          <h3 className="text-sm font-semibold text-stone-900">Repayment schedule</h3>
          <div className="inline-flex rounded-md border border-stone-200 p-0.5 text-xs">
            {(
              [
                ['open', 'Still to pay'],
                ['all', 'Full schedule'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setScheduleView(value)}
                className={`rounded px-3 py-1 ${scheduleView === value ? 'bg-stone-900 text-white' : 'text-stone-600 hover:bg-stone-50'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="max-h-[28rem] overflow-auto">
          <table className="min-w-full divide-y divide-stone-200">
            <thead className="sticky top-0 bg-stone-50">
              <tr>
                <th className={ui.th}>#</th>
                <th className={ui.th}>Due date</th>
                <th className={`${ui.th} text-right`}>Principal</th>
                <th className={`${ui.th} text-right`}>Interest</th>
                <th className={`${ui.th} text-right`}>Instalment</th>
                <th className={`${ui.th} text-right`}>Paid</th>
                <th className={`${ui.th} text-right`}>Balance after</th>
                <th className={ui.th}>Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {schedule.map((r) => (
                <tr key={r.instalment_no} className={r.status === 'paid' ? 'text-stone-400' : ''}>
                  <td className="px-4 py-2 text-sm text-stone-500">{r.instalment_no}</td>
                  <td className="whitespace-nowrap px-4 py-2 text-sm">{formatDate(r.due_date)}</td>
                  <td className="px-4 py-2 text-right text-sm tabular-nums">{money(r.principal_due)}</td>
                  <td className="px-4 py-2 text-right text-sm tabular-nums">{money(r.interest_due)}</td>
                  <td className="px-4 py-2 text-right text-sm font-medium tabular-nums">{money(r.amount_due)}</td>
                  <td className="px-4 py-2 text-right text-sm tabular-nums">{Number(r.amount_paid) > 0 ? money(r.amount_paid) : '—'}</td>
                  <td className="px-4 py-2 text-right text-sm tabular-nums">{money(Number(r.opening_balance) - Number(r.principal_due))}</td>
                  <td className={`whitespace-nowrap px-4 py-2 text-sm capitalize ${INSTALMENT_STATUS_STYLES[r.status || 'due']}`}>
                    {r.status === 'paid' ? `Paid ${formatDate(r.paid_at)}` : r.status === 'partial' ? `Part paid · ${money(r.balance_due)} left` : r.status}
                  </td>
                </tr>
              ))}
              {schedule.length === 0 && <EmptyRow colSpan={8}>Everything on the schedule has been paid.</EmptyRow>}
            </tbody>
          </table>
        </div>
      </section>

      <section className={ui.card}>
        <div className="border-b border-stone-200 px-5 py-3">
          <h3 className="text-sm font-semibold text-stone-900">Payment history</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-stone-200">
            <thead className="bg-stone-50">
              <tr>
                <th className={ui.th}>Date</th>
                <th className={`${ui.th} text-right`}>Amount</th>
                <th className={`${ui.th} text-right`}>Principal</th>
                <th className={`${ui.th} text-right`}>Interest</th>
                <th className={`${ui.th} text-right`}>Late fee</th>
                <th className={ui.th}>Method</th>
                <th className={ui.th}>Reference / notes</th>
                <th className="px-4 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {payments.map((p) => (
                <tr key={p.id} className="align-top">
                  <td className={`${ui.td} whitespace-nowrap`}>{formatDate(p.payment_date)}</td>
                  <td className={`${ui.td} text-right font-medium tabular-nums text-stone-900`}>{money(p.amount)}</td>
                  <td className={`${ui.td} text-right tabular-nums`}>{money(p.principal_portion)}</td>
                  <td className={`${ui.td} text-right tabular-nums`}>{money(p.interest_portion)}</td>
                  <td className={`${ui.td} text-right tabular-nums`}>{Number(p.penalty) > 0 ? money(p.penalty) : '—'}</td>
                  <td className={`${ui.td} whitespace-nowrap`}>{PAYMENT_METHOD_LABELS[p.payment_method] || p.payment_method}</td>
                  <td className={ui.td}>
                    {p.reference || ''}
                    {p.notes && <span className="block text-xs text-stone-500">{p.notes}</span>}
                    {p.creator?.name && <span className="block text-xs text-stone-400">by {p.creator.name}</span>}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {liability.status !== 'written_off' && (
                      <button type="button" onClick={() => setRemovingPayment(p)} className="text-xs text-stone-500 hover:text-rose-600">
                        Delete
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {payments.length === 0 && <EmptyRow colSpan={8}>No payments recorded yet.</EmptyRow>}
            </tbody>
          </table>
        </div>
      </section>

      {payments.length === 0 && (
        <div className="border-t border-stone-200 pt-4">
          <button type="button" onClick={() => setConfirmDelete(true)} className="text-sm text-stone-500 hover:text-rose-600">
            Delete this liability
          </button>
          <p className="text-xs text-stone-400">Only for liabilities registered by mistake.</p>
        </div>
      )}

      {paying && (
        <LiabilityPaymentModal
          liability={liability}
          onClose={() => setPaying(false)}
          onDone={(message) => {
            setPaying(false);
            setSuccess(message);
            void load();
          }}
        />
      )}

      {editing && (
        <LiabilityForm
          liability={liability}
          categories={categories}
          companies={companies}
          nextCode=""
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            setSuccess('Changes saved.');
            void load();
          }}
        />
      )}

      {writingOff && (
        <Modal
          title={`Write off ${liability.liability_code}?`}
          subtitle="Use this when the debt will not be paid, for example it was waived or forgiven."
          onClose={() => setWritingOff(false)}
          busy={busy}
          footer={
            <>
              <button type="button" onClick={() => setWritingOff(false)} disabled={busy} className={ui.secondaryButton}>
                Cancel
              </button>
              <button
                type="button"
                disabled={busy || !writeOff.reason.trim()}
                onClick={async () => {
                  if (await run(() => api.post(`/api/liabilities/${liability.id}/write-off`, writeOff), 'Liability written off.')) setWritingOff(false);
                }}
                className={ui.dangerButton}
              >
                {busy ? 'Saving…' : 'Write off'}
              </button>
            </>
          }
        >
          <div className="space-y-4">
            <p className="text-sm text-stone-600">
              The remaining {money(liability.outstanding_balance)} stops counting towards what the business owes. Payments can no longer be recorded.
            </p>
            <label className="block">
              <span className={ui.label}>Date</span>
              <input type="date" value={writeOff.date} onChange={(e) => setWriteOff((w) => ({ ...w, date: e.target.value }))} className={ui.input} />
            </label>
            <label className="block">
              <span className={ui.label}>Reason *</span>
              <textarea value={writeOff.reason} onChange={(e) => setWriteOff((w) => ({ ...w, reason: e.target.value }))} rows={3} className={`${ui.input} resize-none`} />
            </label>
          </div>
        </Modal>
      )}

      {removingPayment && (
        <Modal
          title="Delete this payment?"
          onClose={() => setRemovingPayment(null)}
          busy={busy}
          footer={
            <>
              <button type="button" onClick={() => setRemovingPayment(null)} disabled={busy} className={ui.secondaryButton}>
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  const reason = await askReason({ title: 'Delete this payment?', message: 'Only an administrator can delete money records.' });
                  if (!reason) return;
                  if (await run(() => api.delete(`/api/liabilities/${liability.id}/payments/${removingPayment.id}`, { data: { reason } }), 'Payment deleted and balances recalculated.'))
                    setRemovingPayment(null);
                }}
                className={ui.dangerButton}
              >
                {busy ? 'Deleting…' : 'Delete payment'}
              </button>
            </>
          }
        >
          <p className="text-sm text-stone-600">
            The {money(removingPayment.amount)} payment on {formatDate(removingPayment.payment_date)} will be removed, and the schedule and outstanding balance
            will be recalculated from the remaining payments.
          </p>
        </Modal>
      )}

      {confirmDelete && (
        <Modal
          title={`Delete ${liability.liability_code}?`}
          onClose={() => setConfirmDelete(false)}
          busy={busy}
          footer={
            <>
              <button type="button" onClick={() => setConfirmDelete(false)} disabled={busy} className={ui.secondaryButton}>
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  const reason = await askReason({ title: 'Delete this liability?', message: 'Only an administrator can delete money records.' });
                  if (!reason) return;
                  setBusy(true);
                  try {
                    await api.delete(`/api/liabilities/${liability.id}`, { data: { reason } });
                    router.push('/dashboard/assets/liabilities');
                  } catch (err) {
                    setError(errorMessage(err));
                    setConfirmDelete(false);
                  } finally {
                    setBusy(false);
                  }
                }}
                className={ui.dangerButton}
              >
                {busy ? 'Deleting…' : 'Delete liability'}
              </button>
            </>
          }
        >
          <p className="text-sm text-stone-600">This permanently removes {liability.name} and its repayment schedule.</p>
        </Modal>
      )}
    </div>
  );
}
