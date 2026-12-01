'use client';

import EventTab from '../_components/EventTab';
import { money, ui } from '../_lib/assets';

export default function RevaluationPage() {
  return (
    <EventTab
      eventType="revaluation"
      action="revalue"
      title="Asset revaluation & impairment"
      description="Revaluations restate an asset at a new carrying amount; impairments record a loss when an asset is worth less than its book value. Both are kept in each asset's history."
      buttonLabel="Revalue an asset"
      secondary={{ action: 'impair', label: 'Record impairment' }}
      amountLabel="Change"
      empty="No revaluations or impairments in this period."
      renderSummary={(events) => {
        const surplus = events.filter((e) => e.event_type === 'revaluation' && Number(e.amount) > 0).reduce((s, e) => s + Number(e.amount), 0);
        const deficit = events.filter((e) => e.event_type === 'revaluation' && Number(e.amount) < 0).reduce((s, e) => s + Math.abs(Number(e.amount)), 0);
        const impairment = events.filter((e) => e.event_type === 'impairment').reduce((s, e) => s + Number(e.amount || 0), 0);
        const card = (label: string, value: number) => (
          <div className={`${ui.card} px-4 py-3`}>
            <p className="text-xs text-stone-500">{label}</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-stone-900">{money(value)}</p>
          </div>
        );
        return (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {card('Revaluation surplus', surplus)}
            {card('Revaluation deficit', deficit)}
            {card('Impairment losses', impairment)}
          </div>
        );
      }}
    />
  );
}
