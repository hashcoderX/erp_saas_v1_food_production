'use client';

import { useCallback, useEffect, useState } from 'react';
import type { AxiosInstance } from 'axios';
import { Modal, btn, btnDark, errorText, input, label } from '../_lib';

type Period = { period: string; closed_at: string | null; closed_by: string | null; notes: string | null };

const monthName = (p: string) => new Date(`${p}-01T00:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

/** Closing a month locks it: nothing can be posted into it, and later changes post in the current month. */
export default function PeriodsView({ api }: { api: AxiosInstance }) {
  const [periods, setPeriods] = useState<Period[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirm, setConfirm] = useState<{ period: string; closed: boolean } | null>(null);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api.get('/ledger/periods');
      setPeriods(r.data.data);
    } catch (e) {
      setError(errorText(e, 'Months could not be loaded.'));
    }
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  // The last 12 months, newest first, with their status.
  const months = Array.from({ length: 12 }, (_, i) => {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() - i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    return { key, info: periods.find((p) => p.period === key) ?? null };
  });

  const save = async () => {
    if (!confirm) return;
    try {
      setSaving(true);
      const r = await api.post('/ledger/periods', { period: confirm.period, closed: confirm.closed, notes: notes || null });
      setNotice(r.data.message);
      setConfirm(null);
      setNotes('');
      load();
    } catch (e) {
      setError(errorText(e, 'The month could not be changed.'));
      setConfirm(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <p className="rounded-lg border border-stone-200 bg-white px-5 py-3 text-sm text-stone-600">
        Close a month once its accounts are final (bank reconciled, payroll approved, returns filed). A closed month cannot be posted into; if a document from that month changes later, the correction is posted in the current month and the closed figures stay as reported. Only an administrator can close or reopen a month.
      </p>
      {error && <p className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
      {notice && <p className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}
      <section className="rounded-lg border border-stone-200 bg-white">
        <ul className="divide-y divide-stone-100 text-sm">
          {months.map(({ key, info }) => (
            <li key={key} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
              <div>
                <p className="font-medium text-stone-900">{monthName(key)}</p>
                <p className="text-xs text-stone-500">
                  {info?.closed_at ? `Closed ${new Date(info.closed_at.replace(' ', 'T')).toLocaleDateString('en-GB')}${info.closed_by ? ` by ${info.closed_by}` : ''}${info.notes ? ` · ${info.notes}` : ''}` : 'Open'}
                </p>
              </div>
              <button type="button" className={info?.closed_at ? btn : btnDark} onClick={() => setConfirm({ period: key, closed: !info?.closed_at })}>
                {info?.closed_at ? 'Reopen' : 'Close month'}
              </button>
            </li>
          ))}
        </ul>
      </section>

      {confirm && (
        <Modal
          title={`${confirm.closed ? 'Close' : 'Reopen'} ${monthName(confirm.period)}?`}
          onClose={() => setConfirm(null)}
          footer={
            <>
              <button type="button" className={btn} onClick={() => setConfirm(null)}>Cancel</button>
              <button type="button" className={btnDark} disabled={saving} onClick={save}>{saving ? 'Saving…' : confirm.closed ? 'Close month' : 'Reopen month'}</button>
            </>
          }
        >
          <p className="text-sm text-stone-700">
            {confirm.closed
              ? 'Everything posted up to now is brought up to date first. After closing, nothing can be posted into this month.'
              : 'Reopening lets entries be posted into this month again. Figures already reported for it may change.'}
          </p>
          <label className="mt-3 block">
            <span className={label}>Note (optional)</span>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={confirm.closed ? 'e.g. Bank reconciled, VAT filed' : 'Why it is being reopened'} className={`mt-1 ${input}`} />
          </label>
        </Modal>
      )}
    </div>
  );
}
