'use client';

import EventTab from '../_components/EventTab';

export default function TransfersPage() {
  return (
    <EventTab
      eventType="transfer"
      action="transfer"
      title="Transfers"
      description="Assets moved between branches or departments. Each move is kept so you can see where an asset has been."
      buttonLabel="Transfer an asset"
      empty="No transfers in this period."
    />
  );
}
