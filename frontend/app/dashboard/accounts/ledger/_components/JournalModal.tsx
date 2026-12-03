'use client';

import { useEffect, useState } from 'react';
import type { AxiosInstance } from 'axios';
import { KIND_LABEL, Modal, amount, btn, errorText, input, label, money, nice, type Journal } from '../_lib';

/** One journal: its lines, where it came from, and its reversal (if any). Manual journals can be reversed here. */
export default function JournalModal({ api, journalId, onClose, onChanged }: { api: AxiosInstance; journalId: number; onClose: () => void; onChanged?: () => void }) {
  const [id, setId] = useState(journalId);
  const [j, setJ] = useState<Journal | null>(null);
  const [error, setError] = useState('');
  const [reversing, setReversing] = useState(false);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    api
      .get(`/ledger/journals/${id}`)
      .then((r) => live && (setJ(r.data.data), setError('')))
      .catch((e) => live && setError(errorText(e, 'The journal could not be loaded.')));
    return () => {
      live = false;
    };
  }, [api, id]);

  const reverse = async () => {
    try {
      setSaving(true);
      const r = await api.post(`/ledger/journals/${id}/reverse`, { reason });
      setReversing(false);
      setReason('');
      onChanged?.();
      setId(r.data.data.id);
    } catch (e) {
      setError(errorText(e, 'The journal could not be reversed.'));
    } finally {
      setSaving(false);
    }
  };

  const canReverse = j && (j.kind === 'manual' || j.kind === 'opening') && !j.reversed_by;

  return (
    <Modal
      title={j ? `${j.journal_no} · ${j.description}` : 'Journal'}
      subtitle={j && `${nice(j.date)} · ${KIND_LABEL[j.kind]}${j.source ? ` · ${j.source}${j.source_ref ? ` ${j.source_ref}` : ''}` : ''}`}
      onClose={onClose}
      wide
      footer={
        canReverse && !reversing ? (
          <button type="button" className={btn} onClick={() => setReversing(true)}>
            Reverse this journal
          </button>
        ) : undefined
      }
    >
      {error && <p className="mb-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p>}
      {!j ? (
        <p className="py-6 text-center text-sm text-stone-500">Loading…</p>
      ) : (
        <div className="space-y-4">
          {(j.reverses || j.reversed_by) && (
            <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              {j.reverses && (
                <>
                  This journal reverses{' '}
                  <button type="button" className="font-medium underline" onClick={() => setId(j.reverses!.id)}>
                    {j.reverses.journal_no}
                  </button>
                  .{' '}
                </>
              )}
              {j.reversed_by && (
                <>
                  Reversed by{' '}
                  <button type="button" className="font-medium underline" onClick={() => setId(j.reversed_by!.id)}>
                    {j.reversed_by.journal_no}
                  </button>
                  ; it no longer counts.
                </>
              )}
            </p>
          )}
          <table className="w-full text-sm">
            <thead className="border-b border-stone-300 text-xs text-stone-500">
              <tr>
                <th className="py-2 pr-3 text-left font-medium">Account</th>
                <th className="py-2 pr-3 text-left font-medium">Details</th>
                <th className="py-2 px-2 text-right font-medium">Debit</th>
                <th className="py-2 pl-2 text-right font-medium">Credit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {j.lines.map((l, i) => (
                <tr key={i} className="align-top">
                  <td className={`py-2 pr-3 ${l.credit > 0 ? 'pl-6' : ''}`}>
                    <span className="text-xs text-stone-400">{l.code}</span> {l.account}
                  </td>
                  <td className="py-2 pr-3 text-stone-600">
                    {l.party && <span className="block text-stone-800">{l.party}</span>}
                    {l.memo}
                  </td>
                  <td className="py-2 px-2 text-right tabular-nums">{amount(l.debit)}</td>
                  <td className="py-2 pl-2 text-right tabular-nums">{amount(l.credit)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t-2 border-stone-900 font-semibold">
              <tr>
                <td colSpan={2} className="py-2">
                  Total
                </td>
                <td className="py-2 px-2 text-right tabular-nums">{money(j.lines.reduce((s, l) => s + l.debit, 0))}</td>
                <td className="py-2 pl-2 text-right tabular-nums">{money(j.lines.reduce((s, l) => s + l.credit, 0))}</td>
              </tr>
            </tfoot>
          </table>
          <p className="text-xs text-stone-500">
            {j.created_by ? `${j.created_by} · ` : ''}posted {new Date(j.created_at.replace(' ', 'T')).toLocaleString('en-GB')}
            {j.kind === 'auto' && ' · Automatic journals follow their document: change or cancel the document and the ledger corrects itself.'}
          </p>
          {reversing && (
            <div className="space-y-2 rounded-md border border-stone-200 bg-stone-50 p-3">
              <label className="block">
                <span className={label}>Why is it being reversed?</span>
                <input value={reason} onChange={(e) => setReason(e.target.value)} className={`mt-1 ${input}`} placeholder="e.g. Wrong account used" autoFocus />
              </label>
              <p className="text-xs text-stone-500">A reversal posts the opposite entry today. The original stays on record.</p>
              <div className="flex justify-end gap-2">
                <button type="button" className={btn} onClick={() => setReversing(false)}>
                  Cancel
                </button>
                <button type="button" className="rounded-md bg-rose-700 px-3 py-2 text-sm font-medium text-white hover:bg-rose-800 disabled:opacity-50" disabled={saving || reason.trim().length < 5} onClick={reverse}>
                  {saving ? 'Reversing…' : 'Post reversal'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
