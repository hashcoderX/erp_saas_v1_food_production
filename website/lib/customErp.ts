/**
 * Custom ERP request (the form on /custom-erp): POST /api/platform/custom-erp on the platform API.
 * The team follows requests up in Admin › Custom ERP.
 */
import { PLATFORM_API } from '@/lib/platform';

export type CustomErpForm = {
  industry: string;
  company: string;
  contact_name: string;
  role: string;
  email: string;
  phone: string;
  country: string;
  city: string;
  company_size: string;
  locations: string;
  modules: string[];
  current_system: string;
  timeline: string;
  contact_by: string;
  requirements: string;
  consent: boolean;
  /** Hidden from people; bots fill it in. */
  fax: string;
};

export type CustomErpResult = { reference: string; company: string; industry: string };

export class CustomErpError extends Error {
  constructor(message: string, public fields: Record<string, string> = {}) {
    super(message);
  }
}

export async function requestCustomErp(form: CustomErpForm): Promise<CustomErpResult> {
  let res: Response;
  try {
    res = await fetch(`${PLATFORM_API}/api/platform/custom-erp`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...form, locations: form.locations === '' ? null : Number(form.locations), contact_by: form.contact_by || null }),
    });
  } catch {
    throw new CustomErpError('We could not send your request. Check your connection and try again.');
  }
  let body: { success?: boolean; message?: string; data?: CustomErpResult; errors?: Record<string, string[]> } = {};
  try {
    body = await res.json();
  } catch {
    /* empty body */
  }
  if (!res.ok || !body.success || !body.data) {
    const fields: Record<string, string> = {};
    for (const [k, v] of Object.entries(body.errors ?? {})) fields[k.split('.')[0]] = v[0];
    throw new CustomErpError(res.status === 429 ? 'Too many tries. Please wait a little, or call us.' : (body.message ?? 'Something went wrong. Please try again.'), fields);
  }
  return body.data;
}
