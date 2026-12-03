'use client';

import { useEffect, useState } from 'react';
import type { AxiosInstance } from 'axios';
import { downloadReportPdf, pdfMoney } from '@/app/dashboard/reports/_lib/reportPdf';
import { downloadCsv } from '@/app/dashboard/reports/_lib/usePeriodReport';
import { Modal, amount, btn, drcr, errorText, input, label, nice, type AccountLedger } from '../_lib';

/** Every line posted to one account, with a running balance. Click a line to open its journal. */
export default function AccountLedgerModal({ api, accountId, from, to, company, onClose, onJournal }: {
  api: AxiosInstance;
  accountId: number;
  from: string;
  to: string;
  company?: { name?: string | null; address?: string | null };
  onClose: () => void;
  onJournal: (id: number) => void;
}) {
  const [range, setRange] = useState({ from, to });
  const [data, setData] = useState<AccountLedger | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    api
      .get(`/ledger/accounts/${accountId}/lines`, { params: range })
      .then((r) => live && (setData(r.data.data), setError('')))
      .catch((e) => live && setError(errorText(e, 'The account could not be loaded.')));
    return () => {
      live = false;
    };
  }, [api, accountId, range]);

  const name = data ? `${data.account.code} ${data.account.name}` : 'Account';

  const pdf = () =>
    data &&
    downloadReportPdf({
      fileName: `ledger-${data.account.code}-${range.from}-to-${range.to}`,
      title: `General ledger - ${name}`,
      company,
      orientation: 'landscape',
      meta: [['Period', `${nice(range.from)} - ${nice(range.to)}`]],
      summary: [['Opening balance', drcr(data.opening)], ['Debits', pdfMoney(data.debit)], ['Credits', pdfMoney(data.credit)], ['Closing balance', drcr(data.closing)]],
      tables: [{
        head: ['Date', 'Journal', 'Details', 'Debit', 'Credit', 'Balance'],
        numeric: [3, 4, 5],
        body: data.lines.map((l) => [nice(l.date), l.journal_no, [l.description, l.party, l.memo].filter(Boolean).join('\n'), l.debit ? pdfMoney(l.debit) : '', l.credit ? pdfMoney(l.credit) : '', drcr(l.balance)]),
        foot: ['', '', 'Closing balance', pdfMoney(data.debit), pdfMoney(data.credit), drcr(data.closing)],
        empty: 'Nothing posted to this account in the period.',
      }],
    });

  return (
    <Modal
      title={name}
      subtitle={data && `Opening ${drcr(data.opening)} · closing ${drcr(data.closing)}`}
      onClose={onClose}
      wide
      footer={
        <>
          <button type="button" className={btn} disabled={!data} onClick={() => data && downloadCsv(`ledger-${data.account.code}.csv`, [['Date', 'Journal', 'Description', 'Party', 'Memo', 'Debit', 'Credit', 'Balance'], ...data.lines.map((l) => [l.date, l.journal_no, l.description, l.party ?? '', l.memo ?? '', l.debit, l.credit, l.balance])])}>
            Export CSV
          </button>
          <button type="button" className={btn} disabled={!data} onClick={pdf}>
            Download PDF
          </button>
        </>
      }
    >
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <label>
          <span className={label}>From</span>
          <input type="date" value={range.from} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} className={`mt-1 ${input}`} />
        </label>
        <label>
          <span className={label}>To</span>
          <input type="date" value={range.to} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} className={`mt-1 ${input}`} />
        </label>
      </div>
      {error && <p className="mb-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p>}
      {!data ? (
        <p className="py-6 text-center text-sm text-stone-500">Loading…</p>
      ) : (
        <table className="w-full text-sm">
          <thead className="border-b border-stone-300 text-xs text-stone-500">
            <tr>
              <th className="py-2 pr-3 text-left font-medium">Date</th>
              <th className="py-2 pr-3 text-left font-medium">Journal</th>
              <th className="py-2 pr-3 text-left font-medium">Details</th>
              <th className="py-2 px-2 text-right font-medium">Debit</th>
              <th className="py-2 px-2 text-right font-medium">Credit</th>
              <th className="py-2 pl-2 text-right font-medium">Balance</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            <tr className="text-stone-500">
              <td className="py-2" colSpan={5}>
                Opening balance {nice(range.from)}
              </td>
              <td className="py-2 pl-2 text-right tabular-nums">{drcr(data.opening)}</td>
            </tr>
            {data.lines.map((l) => (
              <tr key={l.id} onClick={() => onJournal(l.journal_id)} className={`cursor-pointer align-top hover:bg-stone-50 ${l.reversed || l.is_reversal ? 'text-stone-400' : ''}`}>
                <td className="whitespace-nowrap py-2 pr-3">{nice(l.date)}</td>
                <td className="whitespace-nowrap py-2 pr-3">{l.journal_no}</td>
                <td className="py-2 pr-3">
                  {l.description}
                  {(l.party || l.memo) && <span className="block text-xs text-stone-500">{[l.party, l.memo].filter(Boolean).join(' · ')}</span>}
                </td>
                <td className="py-2 px-2 text-right tabular-nums">{amount(l.debit)}</td>
                <td className="py-2 px-2 text-right tabular-nums">{amount(l.credit)}</td>
                <td className="whitespace-nowrap py-2 pl-2 text-right tabular-nums">{drcr(l.balance)}</td>
              </tr>
            ))}
            {data.lines.length === 0 && (
              <tr>
                <td colSpan={6} className="py-6 text-center text-stone-500">
                  Nothing posted to this account in the period.
                </td>
              </tr>
            )}
          </tbody>
          <tfoot className="border-t-2 border-stone-900 font-semibold">
            <tr>
              <td colSpan={3} className="py-2">
                Closing balance {nice(range.to)}
              </td>
              <td className="py-2 px-2 text-right tabular-nums">{amount(data.debit)}</td>
              <td className="py-2 px-2 text-right tabular-nums">{amount(data.credit)}</td>
              <td className="whitespace-nowrap py-2 pl-2 text-right tabular-nums">{drcr(data.closing)}</td>
            </tr>
          </tfoot>
        </table>
      )}
    </Modal>
  );
}
