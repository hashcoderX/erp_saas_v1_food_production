'use client';

import EventTab from '../_components/EventTab';
import { money, ui } from '../_lib/assets';

export default function DisposalsPage() {
  return (
    <EventTab
      eventType="disposal"
      action="dispose"
      title="Disposals & sales"
      description="Assets sold, scrapped, donated, written off or lost, with the gain or loss against book value."
      buttonLabel="Dispose / sell an asset"
      amountLabel="Proceeds"
      empty="No disposals in this period."
      renderSummary={(events) => {
        const proceeds = events.reduce((s, e) => s + Number(e.amount || 0), 0);
        const gainLoss = events.reduce((s, e) => s + Number(e.details?.gain_loss || 0), 0);
        const bookValue = events.reduce((s, e) => s + Number(e.book_value_before || 0), 0);
        const card = (label: string, value: string, tone = 'text-stone-900') => (
          <div className={`${ui.card} px-4 py-3`}>
            <p className="text-xs text-stone-500">{label}</p>
            <p className={`mt-1 text-xl font-semibold tabular-nums ${tone}`}>{value}</p>
          </div>
        );
        return (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {card('Book value disposed', money(bookValue))}
            {card('Sale proceeds', money(proceeds))}
            {card(gainLoss >= 0 ? 'Net gain' : 'Net loss', money(Math.abs(gainLoss)), gainLoss >= 0 ? 'text-emerald-700' : 'text-rose-700')}
          </div>
        );
      }}
    />
  );
}
