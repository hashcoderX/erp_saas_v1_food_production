'use client';

import { installTenantHeader } from '@/lib/tenant';

// Runs as soon as the app's code loads, before any page sends a request (see lib/tenant.ts).
installTenantHeader();

/** Renders nothing: it only makes API requests carry the company code when the ERP is opened at a company address. */
export default function TenantBridge() {
  return null;
}
