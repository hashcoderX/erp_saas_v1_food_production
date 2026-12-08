/**
 * Talking to the Ceylon ERP platform API (company registration). The API lives in the ERP backend:
 *   POST /api/platform/register         saves the sign-up and starts setting up the company
 *   GET  /api/platform/register/{token} reports progress until the company's address is ready
 * Set NEXT_PUBLIC_PLATFORM_API_URL to the backend's address (see .env.example).
 */

export const PLATFORM_API = (process.env.NEXT_PUBLIC_PLATFORM_API_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');

/** A plan offered on the website (GET /api/platform/plans), as set in the platform admin's Plans & features. */
export type PublicPlan = {
  code: string;
  name: string;
  amount: number;
  currency: string;
  every_days: number;
  /** The plan new registrations start on (with the free trial). */
  is_default: boolean;
  /** Labels of the features the plan includes. */
  features: string[];
};

export type PublicPlans = { trial_days: number; catalogue_size: number; plans: PublicPlan[] };

/**
 * The offered plans, for the pricing section. Read on the server and kept for a minute, so a plan saved in the
 * platform admin shows on the website within about a minute. Null when the backend cannot be reached.
 */
export async function fetchPublicPlans(): Promise<PublicPlans | null> {
  try {
    const res = await fetch(`${PLATFORM_API}/api/platform/plans`, { headers: { Accept: 'application/json' }, next: { revalidate: 60 } });
    if (!res.ok) return null;
    const body = (await res.json()) as { data?: PublicPlans };
    return body.data && Array.isArray(body.data.plans) ? body.data : null;
  } catch {
    return null;
  }
}

/** The plan a new registration starts on, with its free trial (GET /api/platform/plan). */
export type SignupPlan = { name: string; amount: number; currency: string; everyDays: number; trialDays: number };

/**
 * The sign-up plan as set in the platform admin (the default plan), read on the server and kept for a minute.
 * When the backend can't be reached, the fallback in lib/content.ts is shown instead.
 */
export async function fetchSignupPlan(fallback: SignupPlan): Promise<SignupPlan> {
  try {
    const res = await fetch(`${PLATFORM_API}/api/platform/plan`, { headers: { Accept: 'application/json' }, next: { revalidate: 60 } });
    if (!res.ok) return fallback;
    const d = ((await res.json()) as { data?: { name?: string; amount?: number; currency?: string; every_days?: number; trial_days?: number } }).data;
    if (!d || typeof d.amount !== 'number' || !d.currency || !d.every_days) return fallback;

    return { name: d.name ?? fallback.name, amount: d.amount, currency: d.currency, everyDays: d.every_days, trialDays: d.trial_days ?? fallback.trialDays };
  } catch {
    return fallback;
  }
}

/** "$30" or "LKR 4,500" (no decimals unless the price has cents). */
export function formatPrice(amount: number, currency: string): string {
  const n = amount.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 });
  return currency === 'USD' ? `$${n}` : `${currency} ${n}`;
}

/** "a month", "a week", "every 14 days". */
export function formatInterval(days: number): string {
  if (days === 1) return 'a day';
  if (days === 7) return 'a week';
  if (days === 30 || days === 31) return 'a month';
  if (days === 365 || days === 366) return 'a year';
  return `every ${days} days`;
}

/** Same list as the backend accepts (SignupController::INDUSTRIES). */
export const INDUSTRIES = ['Bakery', 'Sweets', 'Biscuits & snacks', 'Coconut products', 'Spices', 'Dairy', 'Beverages', 'Other food manufacturing', 'Other'] as const;

export type SignupForm = {
  company_name: string;
  industry: string;
  owner_name: string;
  email: string;
  phone: string;
  password: string;
  password_confirmation: string;
  accept_terms: boolean;
  website: string; // hidden from people; bots fill it
};

export type SignupStatus = {
  status: 'awaiting_card' | 'setting_up' | 'ready' | 'failed';
  company_name: string;
  url: string | null;
  code: string | null;
  email: string | null;
  trial_ends_at: string | null;
  card: { brand: string | null; last4: string } | null;
  price: { amount: number; currency: string; every_days: number };
};

/** The payment provider's card page: the browser is sent there with these fields. */
export type Checkout = { action: string; method: 'GET' | 'POST'; fields: Record<string, string> };

/** Sends the browser to the card page (PayHere's secure page in production). */
export function goToCheckout(checkout: Checkout): void {
  const form = document.createElement('form');
  form.method = checkout.method;
  form.action = checkout.action;
  for (const [name, value] of Object.entries(checkout.fields)) {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = name;
    input.value = value;
    form.appendChild(input);
  }
  document.body.appendChild(form);
  form.submit();
}

export type FieldErrors = Partial<Record<keyof SignupForm, string>>;

export class PlatformError extends Error {
  constructor(message: string, public fields: FieldErrors = {}, public status = 0) {
    super(message);
  }
}

async function readJson(res: Response) {
  try {
    return await res.json();
  } catch {
    return {};
  }
}

export async function registerCompany(form: SignupForm): Promise<{ token: string; checkout: Checkout }> {
  let res: Response;
  try {
    res = await fetch(`${PLATFORM_API}/api/platform/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(form),
    });
  } catch {
    throw new PlatformError('We could not reach Ceylon ERP. Check your internet connection and try again.');
  }
  const body = await readJson(res);
  if (!res.ok || !body?.success) {
    const fields: FieldErrors = {};
    for (const [key, messages] of Object.entries((body?.errors ?? {}) as Record<string, string[]>)) {
      fields[key as keyof SignupForm] = messages[0];
    }
    const fallback = res.status === 429 ? 'Too many attempts from this connection. Please wait a while and try again.' : 'Registration failed. Please try again.';
    const message = (res.status === 429 && body?.exception ? '' : body?.message) || fallback;
    throw new PlatformError(message, fields, res.status);
  }
  return { token: body.data.token, checkout: body.data.checkout };
}

/** A new card page for a registration whose card step was cancelled. */
export async function requestCheckout(token: string): Promise<Checkout> {
  const res = await fetch(`${PLATFORM_API}/api/platform/register/${encodeURIComponent(token)}/card`, { method: 'POST', headers: { Accept: 'application/json' } });
  const body = await readJson(res);
  if (!res.ok || !body?.success) throw new PlatformError(body?.message || 'Could not open the card page.', {}, res.status);
  return body.data.checkout as Checkout;
}

/** "USD 10.00" */
export function money(amount: number, currency: string): string {
  return `${currency} ${amount.toFixed(2)}`;
}

export async function fetchSignupStatus(token: string): Promise<SignupStatus> {
  const res = await fetch(`${PLATFORM_API}/api/platform/register/${encodeURIComponent(token)}`, { headers: { Accept: 'application/json' }, cache: 'no-store' });
  const body = await readJson(res);
  if (!res.ok || !body?.success) throw new PlatformError(body?.message || 'Could not check the setup.', {}, res.status);
  return body.data as SignupStatus;
}
