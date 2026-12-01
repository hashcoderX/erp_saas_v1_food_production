'use client';

import { useEffect, useMemo, useState } from 'react';
import PageSkeleton from '@/app/components/PageSkeleton';
import { api, errorMessage, formatDate, today, ui, useAuthGuard } from '../../_lib/assets';
import { GROUP_LABELS, lkr, type Adjustment, type Group, type Permissions } from '../../_lib/valuation';
import { EmptyRow, Modal, Notice, PageHeader } from '../../_components/ui';

type LineOption = { key: string; group: Group; label: string };

const STATUS_STYLES: Record<string, string> = {
  pending: 'bg-amber-50 text-amber-800 ring-amber-200',
  approved: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  rejected: 'bg-rose-50 text-rose-700 ring-rose-200',
  withdrawn: 'bg-stone-100 text-stone-500 ring-stone-200',
};

const blankForm = () => ({
  line_key: '',
  description: '',
  effective_date: today(),
  book_amount: '',
  adjusted_amount: '',
  basis: '',
  evidence_reference: '',
  company_id: '',
  notes: '',
});

export default function ValuationAdjustmentsPage() {
  const ready = useAuthGuard();
  const [rows, setRows] = useState<Adjustment[]>([]);
  const [lines, setLines] = useState<LineOption[]>([]);
  const [companies, setCompanies] = useState<{ id: number; name: string }[]>([]);
  const [permissions, setPermissions] = useState<Permissions | null>(null);
  const [userId, setUserId] = useState<number | null>(null);
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(blankForm());
  const [reviewing, setReviewing] = useState<Adjustment | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const [res, user, comps] = await Promise.all([
        api.get('/api/valuation/adjustments'),
        api.get('/api/user').catch(() => null),
        api.get('/api/companies').catch(() => []),
      ]);
      setRows(res.data || []);
      setLines(res.lines || []);
      setPermissions(res.permissions);
      setUserId(user?.id ?? null);
      setCompanies(Array.isArray(comps) ? comps : comps?.data || []);
    } catch (err) {
      if ((err as { response?: { status?: number } })?.response?.status === 403) setForbidden(true);
      else setError(errorMessage(err, 'Could not load adjustments.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (ready) void load();
  }, [ready]);

  const visible = useMemo(() => (status ? rows.filter((r) => r.status === status) : rows), [rows, status]);
  const lineLabel = (key: string) => lines.find((l) => l.key === key)?.label || key;
  const set = (key: keyof ReturnType<typeof blankForm>, value: string) => setForm((f) => ({ ...f, [key]: value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post('/api/valuation/adjustments', { ...form, company_id: form.company_id || null, notes: form.notes || null });
      setFormOpen(false);
      setForm(blankForm());
      setSuccess('Adjustment submitted for approval. It only affects the adjusted net asset value once approved.');
      await load();
    } catch (err) {
      setError(errorMessage(err, 'Could not save the adjustment.'));
    } finally {
      setBusy(false);
    }
  };

  const review = async (decision: 'approved' | 'rejected') => {
    if (!reviewing) return;
    setBusy(true);
    try {
      await api.post(`/api/valuation/adjustments/${reviewing.id}/review`, { decision, review_note: reviewNote || null });
      setSuccess(`${reviewing.reference} ${decision}.`);
      setReviewing(null);
      setReviewNote('');
      await load();
    } catch (err) {
      setError(errorMessage(err));
      setReviewing(null);
    } finally {
      setBusy(false);
    }
  };

  const withdraw = async (a: Adjustment) => {
    setBusy(true);
    try {
      await api.post(`/api/valuation/adjustments/${a.id}/withdraw`);
      setSuccess(`${a.reference} withdrawn.`);
      await load();
    } catch (err) {
      setError(errorMessage(err));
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

  if (forbidden) {
    return <Notice message="You don't have permission to view company valuation adjustments." />;
  }

  const difference = Number(form.adjusted_amount || 0) - Number(form.book_amount || 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Market-value adjustments"
        description="Documented market values for assets or liabilities. Approved adjustments feed the adjusted net asset value only — the official accounting balances never change."
        actions={
          permissions?.adjust && (
            <button type="button" onClick={() => setFormOpen(true)} className={ui.primaryButton}>
              New adjustment
            </button>
          )
        }
      />

      <Notice message={error} onClose={() => setError('')} />
      <Notice message={success} tone="success" onClose={() => setSuccess('')} />

      <section className={ui.card}>
        <div className="flex flex-wrap items-center gap-2 border-b border-stone-200 p-4">
          <select value={status} onChange={(e) => setStatus(e.target.value)} className={`${ui.input} w-44`}>
            <option value="">All statuses</option>
            <option value="pending">Pending approval</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
            <option value="withdrawn">Withdrawn</option>
          </select>
          <p className="ml-auto text-xs text-stone-500">Nobody can approve an adjustment they entered themselves.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-stone-200">
            <thead className="bg-stone-50">
              <tr>
                <th className={ui.th}>Reference</th>
                <th className={ui.th}>Item</th>
                <th className={`${ui.th} text-right`}>Book</th>
                <th className={`${ui.th} text-right`}>Market</th>
                <th className={`${ui.th} text-right`}>Difference</th>
                <th className={ui.th}>Evidence</th>
                <th className={ui.th}>Status</th>
                <th className="px-4 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {visible.map((a) => (
                <tr key={a.id} className="align-top">
                  <td className={`${ui.td} whitespace-nowrap`}>
                    <span className="font-mono text-xs text-stone-900">{a.reference}</span>
                    <span className="block text-xs text-stone-500">Effective {formatDate(a.effective_date)}</span>
                  </td>
                  <td className={ui.td}>
                    <span className="text-stone-900">{a.description}</span>
                    <span className="block text-xs text-stone-500">
                      {lineLabel(a.line_key)} · {a.company?.name || 'Company-wide'}
                    </span>
                  </td>
                  <td className={`${ui.td} whitespace-nowrap text-right tabular-nums`}>{lkr(a.book_amount)}</td>
                  <td className={`${ui.td} whitespace-nowrap text-right tabular-nums`}>{lkr(a.adjusted_amount)}</td>
                  <td className={`${ui.td} whitespace-nowrap text-right font-medium tabular-nums ${a.difference >= 0 ? 'text-stone-900' : 'text-stone-900'}`}>
                    {a.difference > 0 ? '+' : ''}
                    {lkr(a.difference)}
                  </td>
                  <td className={ui.td}>
                    {a.basis}
                    {a.evidence_reference && <span className="block text-xs text-stone-500">Ref {a.evidence_reference}</span>}
                    <span className="block text-xs text-stone-400">by {a.creator?.name || '—'}</span>
                  </td>
                  <td className={ui.td}>
                    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium capitalize ring-1 ring-inset ${STATUS_STYLES[a.status || 'pending']}`}>{a.status}</span>
                    {a.reviewer && (
                      <span className="mt-0.5 block text-xs text-stone-400">
                        {a.reviewer.name}
                        {a.review_note ? ` · ${a.review_note}` : ''}
                      </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right text-sm">
                    {a.status === 'pending' && permissions?.approve && a.created_by !== userId && (
                      <button type="button" onClick={() => setReviewing(a)} className="text-stone-700 hover:underline">
                        Review
                      </button>
                    )}
                    {a.status === 'pending' && a.created_by === userId && (
                      <button type="button" onClick={() => withdraw(a)} disabled={busy} className="text-stone-500 hover:text-rose-600">
                        Withdraw
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {visible.length === 0 && <EmptyRow colSpan={8}>No market-value adjustments yet.</EmptyRow>}
            </tbody>
          </table>
        </div>
      </section>

      {formOpen && (
        <Modal
          title="New market-value adjustment"
          subtitle="Record a documented market value. It needs approval from another person before it counts."
          onClose={() => setFormOpen(false)}
          busy={busy}
          wide
          footer={
            <>
              <button type="button" onClick={() => setFormOpen(false)} disabled={busy} className={ui.secondaryButton}>
                Cancel
              </button>
              <button type="submit" form="adjustment-form" disabled={busy} className={ui.primaryButton}>
                {busy ? 'Saving…' : 'Submit for approval'}
              </button>
            </>
          }
        >
          <form id="adjustment-form" onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="sm:col-span-2">
              <span className={ui.label}>Valuation line *</span>
              <select value={form.line_key} onChange={(e) => set('line_key', e.target.value)} className={ui.input} required>
                <option value="">Select what is being revalued</option>
                {(Object.keys(GROUP_LABELS) as Group[]).map((g) => (
                  <optgroup key={g} label={GROUP_LABELS[g]}>
                    {lines
                      .filter((l) => l.group === g)
                      .map((l) => (
                        <option key={l.key} value={l.key}>
                          {l.label}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
            </label>
            <label className="sm:col-span-2">
              <span className={ui.label}>Description *</span>
              <input value={form.description} onChange={(e) => set('description', e.target.value)} className={ui.input} placeholder="Factory land at Biyagama — market value" required />
            </label>
            <label>
              <span className={ui.label}>Book value (LKR) *</span>
              <input type="number" min="0" step="0.01" value={form.book_amount} onChange={(e) => set('book_amount', e.target.value)} className={ui.input} required />
            </label>
            <label>
              <span className={ui.label}>Market value (LKR) *</span>
              <input type="number" min="0" step="0.01" value={form.adjusted_amount} onChange={(e) => set('adjusted_amount', e.target.value)} className={ui.input} required />
            </label>
            {form.book_amount && form.adjusted_amount && (
              <p className="text-sm text-stone-600 sm:col-span-2">
                Difference: <span className="font-medium tabular-nums text-stone-900">{difference > 0 ? '+' : ''}{lkr(difference)}</span>
              </p>
            )}
            <label>
              <span className={ui.label}>Basis of valuation *</span>
              <input value={form.basis} onChange={(e) => set('basis', e.target.value)} className={ui.input} placeholder="Independent valuer's report" required />
            </label>
            <label>
              <span className={ui.label}>Evidence reference *</span>
              <input value={form.evidence_reference} onChange={(e) => set('evidence_reference', e.target.value)} className={ui.input} placeholder="Report no. VR-2026-014" required />
            </label>
            <label>
              <span className={ui.label}>Effective date *</span>
              <input type="date" value={form.effective_date} onChange={(e) => set('effective_date', e.target.value)} className={ui.input} required />
            </label>
            <label>
              <span className={ui.label}>Branch</span>
              <select value={form.company_id} onChange={(e) => set('company_id', e.target.value)} className={ui.input}>
                <option value="">Company-wide</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="sm:col-span-2">
              <span className={ui.label}>Notes</span>
              <textarea value={form.notes} onChange={(e) => set('notes', e.target.value)} rows={2} className={`${ui.input} resize-none`} />
            </label>
          </form>
        </Modal>
      )}

      {reviewing && (
        <Modal
          title={`Review ${reviewing.reference}`}
          subtitle={reviewing.description}
          onClose={() => setReviewing(null)}
          busy={busy}
          footer={
            <>
              <button type="button" onClick={() => review('rejected')} disabled={busy || !reviewNote.trim()} className={ui.secondaryButton} title={reviewNote.trim() ? '' : 'A reason is required to reject'}>
                Reject
              </button>
              <button type="button" onClick={() => review('approved')} disabled={busy} className={ui.primaryButton}>
                Approve
              </button>
            </>
          }
        >
          <dl className="grid grid-cols-2 gap-3 rounded-md bg-stone-50 px-4 py-3 text-sm">
            <div>
              <dt className="text-xs text-stone-500">Book value</dt>
              <dd className="tabular-nums">{lkr(reviewing.book_amount)}</dd>
            </div>
            <div>
              <dt className="text-xs text-stone-500">Market value</dt>
              <dd className="tabular-nums">{lkr(reviewing.adjusted_amount)}</dd>
            </div>
            <div>
              <dt className="text-xs text-stone-500">Basis</dt>
              <dd>{reviewing.basis}</dd>
            </div>
            <div>
              <dt className="text-xs text-stone-500">Evidence</dt>
              <dd>{reviewing.evidence_reference || '—'}</dd>
            </div>
          </dl>
          {reviewing.notes && <p className="mt-3 text-sm text-stone-600">{reviewing.notes}</p>}
          <label className="mt-4 block">
            <span className={ui.label}>Review note (required to reject)</span>
            <textarea value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} rows={2} className={`${ui.input} resize-none`} />
          </label>
        </Modal>
      )}
    </div>
  );
}
