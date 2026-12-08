/**
 * The super admin dashboard (/admin) talks to the platform API in the ERP backend:
 *   POST /api/platform/admin/login | logout, GET me
 *   GET  overview, tenants, tenants/{code}; POST tenants/{code}/action
 *   GET  plans; PUT plans/{code}
 *   GET  stories; POST stories | stories/{id} | stories/reorder; DELETE stories/{id}  (customer stories)
 *   GET  learners, learners/export, learners/{id}; POST learners/{id}  (academy registrations)
 *   GET  custom-erp, custom-erp/export, custom-erp/{id}; POST custom-erp/{id}  (custom ERP requests)
 * The sign-in token lives in sessionStorage only: it is gone when the tab closes, and the server ends it after 12 hours.
 * Admins are created on the server with `php artisan platform:admin you@example.com --name="Your name"`.
 */
import { PLATFORM_API } from '@/lib/platform';

const TOKEN_KEY = 'ceylon_platform_admin';
const CHANGED = 'ceylon-admin-session';

export type AdminSession = { token: string; name: string; email: string; expires_at: string };

// ---- session (an external store for useSyncExternalStore) ----

let cachedRaw: string | null = null;
let cachedSession: AdminSession | null = null;

export function getSession(): AdminSession | null {
  if (typeof window === 'undefined') return null;
  const raw = sessionStorage.getItem(TOKEN_KEY);
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    try {
      cachedSession = raw ? (JSON.parse(raw) as AdminSession) : null;
    } catch {
      cachedSession = null;
    }
  }
  if (cachedSession && new Date(cachedSession.expires_at).getTime() < Date.now()) return null;
  return cachedSession;
}

export function subscribeSession(onChange: () => void): () => void {
  window.addEventListener(CHANGED, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener('storage', onChange);
  };
}

function setSession(session: AdminSession | null) {
  if (session) sessionStorage.setItem(TOKEN_KEY, JSON.stringify(session));
  else sessionStorage.removeItem(TOKEN_KEY);
  window.dispatchEvent(new Event(CHANGED));
}

// ---- requests ----

export class AdminError extends Error {
  constructor(message: string, public status = 0, public fields: Record<string, string> = {}) {
    super(message);
  }
}

async function request<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<{ data: T; message?: string; meta?: Pagination }> {
  const session = getSession();
  let res: Response;
  try {
    res = await fetch(`${PLATFORM_API}/api/platform/admin/${path}`, {
      method: init.method ?? 'GET',
      headers: {
        Accept: 'application/json',
        ...(init.body !== undefined && !(init.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
        ...(session ? { Authorization: `Bearer ${session.token}` } : {}),
      },
      body: init.body instanceof FormData ? init.body : init.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new AdminError('Could not reach the platform API. Is the backend running?');
  }
  let body: { success?: boolean; message?: string; data?: T; meta?: Pagination; errors?: Record<string, string[]> } = {};
  try {
    body = await res.json();
  } catch {
    /* empty body */
  }
  if (res.status === 401 && path !== 'login') {
    setSession(null);
    throw new AdminError('Your session has ended. Please sign in again.', 401);
  }
  if (!res.ok || body.success === false) {
    const fields: Record<string, string> = {};
    for (const [k, v] of Object.entries(body.errors ?? {})) fields[k] = v[0];
    const fallback = res.status === 429 ? 'Too many attempts. Wait a minute and try again.' : `Request failed (${res.status}).`;
    throw new AdminError(Object.values(fields)[0] ?? body.message ?? fallback, res.status, fields);
  }
  return { data: body.data as T, message: body.message, meta: body.meta };
}

export async function login(email: string, password: string): Promise<void> {
  const { data } = await request<{ token: string; expires_at: string; admin: { name: string; email: string } }>('login', {
    method: 'POST',
    body: { email, password },
  });
  setSession({ token: data.token, expires_at: data.expires_at, name: data.admin.name, email: data.admin.email });
}

export async function logout(): Promise<void> {
  try {
    await request('logout', { method: 'POST', body: {} });
  } catch {
    /* signing out locally is enough */
  }
  setSession(null);
}

// ---- data ----

export type TenantStatus = 'awaiting_card' | 'pending' | 'provisioning' | 'active' | 'suspended' | 'failed';
export type BillingStatus = 'trialing' | 'active' | 'past_due' | 'canceled' | 'licensed';
export type Pagination = { total: number; page: number; last_page: number };
export type Totals = Record<string, number | string>;

export type TenantRow = {
  code: string;
  company_name: string;
  owner_name: string;
  owner_email: string;
  industry: string | null;
  status: TenantStatus;
  billing_status: BillingStatus | null;
  plan: string;
  plan_name: string;
  trial_ends_at: string | null;
  has_card: boolean;
  access_until: string | null;
  can_work: boolean;
  created_at: string | null;
};

export type Payment = {
  order_id: string;
  amount: number;
  currency: string;
  status: string;
  provider: string;
  /** Set for payments recorded by the team (Cash, Bank transfer…); null for card charges. */
  method: string | null;
  reference: string | null;
  recorded_by: string | null;
  message: string | null;
  period_start: string | null;
  period_end: string | null;
  at: string | null;
};

export type FeatureState = { key: string; label: string; description: string; enabled: boolean; in_plan: boolean; override: boolean | null };

export type TenantDetail = TenantRow & {
  url: string;
  owner_phone: string | null;
  database: string;
  pricing: { amount: number; currency: string; interval_days: number };
  trial_starts_at: string | null;
  trial_ends_at: string | null;
  license: { key: string; issued_at: string | null; expires_at: string | null } | null;
  paid_until: string | null;
  next_charge_at: string | null;
  charge_attempts: number;
  last_charge_error: string | null;
  card: { brand: string | null; masked: string; expiry: string | null; saved_at: string | null } | null;
  provisioned_at: string | null;
  failure_reason: string | null;
  suspended_reason: string | null;
  admin_notes: string | null;
  feature_overrides: Record<string, boolean>;
  features: FeatureState[];
  payments: Payment[];
  history: { action: string; by: string | null; details: Record<string, unknown> | null; at: string | null }[];
  plans: { code: string; name: string; price: number | string; currency: string; interval_days: number }[];
};

export type Overview = {
  companies: { total: number; active: number; suspended: number; awaiting_card: number; setting_up: number; failed: number };
  billing: { trialing: number; paying: number; past_due: number; canceled: number; licensed: number };
  revenue: { last_7_days: Totals; last_30_days: Totals; failed_charges_7_days: number };
  signups_7_days: number;
  suppliers?: { pending: number; approved: number };
  chats?: { open: number; unread: number };
  learners?: { new: number; total: number };
  custom_erp?: { new: number; open: number };
  attention: TenantRow[];
  recent_signups: TenantRow[];
  recent_payments: { company: string | null; code: string | null; amount: number; currency: string; status: string; message: string | null; at: string | null }[];
};

export type Plan = {
  code: string;
  name: string;
  price: number;
  currency: string;
  interval_days: number;
  features: string[];
  is_default: boolean;
  is_active: boolean;
  companies: number;
};

export type CatalogueItem = { key: string; label: string; description: string };

/** Free period (optional) and licence expiry, as YYYY-MM-DD dates. */
export type LicenseTerms = { free_from?: string; free_until?: string; license_expires_at: string; regenerate_key?: boolean };

/** A company registered by hand in the admin: no card, no payment, on a licence. A blank password is made by the server. */
export type NewCompany = {
  company_name: string;
  industry?: string;
  owner_name: string;
  email: string;
  phone?: string;
  password?: string;
  plan?: string;
  notes?: string;
} & Omit<LicenseTerms, 'regenerate_key'>;

export type TenantAction =
  | ({ action: 'activate' } & LicenseTerms)
  | ({ action: 'license' } & LicenseTerms)
  | { action: 'suspend'; reason: string }
  | { action: 'reactivate' }
  | { action: 'extend_trial'; days: number }
  | { action: 'grant_days'; days: number; reason?: string }
  | { action: 'change_plan'; plan: string }
  | { action: 'set_features'; overrides: Record<string, boolean | null> }
  | { action: 'retry_charge' }
  | { action: 'cancel_subscription' }
  | { action: 'resume_subscription' }
  | { action: 'retry_setup' }
  | { action: 'notes'; notes: string }
  | ({ action: 'record_payment'; end_trial?: boolean } & PaymentInput)
  | ({ action: 'upgrade'; plan: string; start: 'after_trial' | 'now_card' } & Partial<PaymentInput>)
  | ({ action: 'upgrade'; plan: string; start: 'now_payment' } & PaymentInput);

/** A payment received outside the card system: amount, how it was paid and how many days it covers. */
export type PaymentInput = { amount: number; currency?: string; method: PaymentMethod; reference?: string; note?: string; days: number };

export const PAYMENT_METHODS = {
  cash: 'Cash',
  bank_transfer: 'Bank transfer',
  cheque: 'Cheque',
  card: 'Card (in person)',
  online: 'Online payment',
  other: 'Other',
} as const;
export type PaymentMethod = keyof typeof PAYMENT_METHODS;

export type NewPlan = { code: string; name: string; price: number; currency: string; interval_days: number; features: string[]; is_active: boolean };

// ---- supplier directory ----

export type SupplierStatus = 'pending' | 'approved' | 'rejected' | 'hidden';

export const SUPPLIER_STATUS_LABEL: Record<SupplierStatus, string> = {
  pending: 'Waiting for approval',
  approved: 'Listed',
  rejected: 'Rejected',
  hidden: 'Hidden',
};

export type SupplierRow = {
  id: number;
  company_name: string;
  contact_person: string;
  email: string;
  phone: string;
  district: string;
  category_labels: string[];
  status: SupplierStatus;
  companies: number;
  created_at: string | null;
};

export type SupplierDetail = Omit<SupplierRow, 'companies'> & {
  address: string | null;
  serves: string[];
  categories: string[];
  description: string | null;
  website: string | null;
  business_reg_no: string | null;
  review_note: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  signup_ip: string | null;
  links: { company_name: string; code: string | null; added_by: string | null; at: string | null }[];
  history: { action: string; by: string | null; details: Record<string, unknown> | null; at: string | null }[];
};

export type SupplierAction = { action: 'approve' } | { action: 'reject'; reason: string } | { action: 'hide'; reason: string };

// ---- website chat ----

export type ChatStatus = 'open' | 'closed';
export type AdminChatMessage = { id: number; from: 'visitor' | 'team'; name: string; body: string; at: string };
export type ChatRow = {
  id: number;
  name: string;
  email: string;
  status: ChatStatus;
  unread: number;
  online: boolean;
  last_message: { from: 'visitor' | 'team'; body: string } | null;
  last_message_at: string | null;
};
export type ChatDetail = {
  id: number;
  name: string;
  email: string;
  status: ChatStatus;
  online: boolean;
  visitor_seen_at: string | null;
  visitor_unread: number;
  page: string | null;
  ip: string | null;
  user_agent: string | null;
  created_at: string | null;
};

// ---- customer stories (Admin › Customers; published ones show on the website's home page) ----

export type StoryResult = { value: string; label: string };

export type AdminStory = {
  id: number;
  company: string;
  industry: string;
  place: string | null;
  person: string;
  role: string | null;
  quote: string;
  results: StoryResult[];
  /** A signed link, so logos of unpublished stories show in the admin panel too. */
  logo: string | null;
  is_featured: boolean;
  is_published: boolean;
  sort_order: number;
  updated_at: string | null;
};

export type StoryForm = {
  company: string;
  industry: string;
  place: string;
  person: string;
  role: string;
  quote: string;
  results: StoryResult[];
  is_featured: boolean;
  is_published: boolean;
  /** A new logo to upload, or 'remove' to drop the current one. */
  logo?: File | 'remove';
};

function storyFormData(form: StoryForm): FormData {
  const fd = new FormData();
  for (const key of ['company', 'industry', 'place', 'person', 'role', 'quote'] as const) fd.append(key, form[key]);
  fd.append('results', JSON.stringify(form.results.filter((r) => r.value.trim() || r.label.trim())));
  fd.append('is_featured', form.is_featured ? '1' : '0');
  fd.append('is_published', form.is_published ? '1' : '0');
  if (form.logo instanceof File) fd.append('logo', form.logo);
  else if (form.logo === 'remove') fd.append('remove_logo', '1');
  return fd;
}

/**
 * Tell the website to drop its cached copy of the stories, so a change shows on the next visit (see
 * app/api/revalidate/stories). If this fails the website still catches up within five minutes.
 */
async function refreshWebsiteStories(): Promise<void> {
  const session = getSession();
  if (!session) return;
  try {
    await fetch('/api/revalidate/stories', { method: 'POST', headers: { Authorization: `Bearer ${session.token}` }, cache: 'no-store' });
  } catch {
    /* the five-minute refresh is the fallback */
  }
}

async function andRefresh<T>(work: Promise<T>): Promise<T> {
  const result = await work;
  await refreshWebsiteStories();
  return result;
}

// ---- academy registrations (Admin › Learners; from the form on the website's /learn page) ----

export type LearnerType = 'learner' | 'job_seeker' | 'both';
export type LearnerStatus = 'new' | 'contacted' | 'enrolled' | 'certified' | 'placed' | 'closed';

export type LearnerRow = {
  id: number;
  reference: string;
  type: LearnerType;
  status: LearnerStatus;
  name: string;
  email: string;
  phone: string;
  place: string;
  job_roles: string | null;
  share_with_employers: boolean;
  created_at: string | null;
};

export type LearnerDetail = LearnerRow & {
  country: string;
  city: string | null;
  current_status: string;
  education: string | null;
  experience: string;
  interests: string[];
  study_mode: string | null;
  cv_link: string | null;
  message: string | null;
  admin_notes: string | null;
  updated_at: string | null;
  others?: { id: number; reference: string; type: LearnerType; status: LearnerStatus; created_at: string | null }[];
};

export const LEARNER_TYPE_LABEL: Record<LearnerType, string> = { learner: 'Wants to learn', job_seeker: 'Looking for a job', both: 'Learn + job' };

export const LEARNER_STATUS: { value: LearnerStatus; label: string; hint: string }[] = [
  { value: 'new', label: 'New', hint: 'Not contacted yet' },
  { value: 'contacted', label: 'Contacted', hint: 'We have talked to them' },
  { value: 'enrolled', label: 'Enrolled', hint: 'Joined a class' },
  { value: 'certified', label: 'Certified', hint: 'Passed and received the certificate' },
  { value: 'placed', label: 'Placed in a job', hint: 'Found work with our help' },
  { value: 'closed', label: 'Closed', hint: 'Not going ahead' },
];

export const LEARNER_ANSWER: Record<string, string> = {
  student: 'Student or school leaver',
  employed: 'Working',
  not_working: 'Not working right now',
  business_owner: 'Business owner',
  other: 'Other',
  none: 'None',
  some: 'Some',
  experienced: 'Experienced',
  online: 'Online',
  classroom: 'In a classroom',
  either: 'Either is fine',
};

/** Download an admin CSV export, e.g. learners/export (the API needs the sign-in token, so it is fetched, then saved). */
export async function downloadCsv(path: string, filters: Record<string, string>, fileName: string): Promise<void> {
  const session = getSession();
  const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v !== ''));
  const res = await fetch(`${PLATFORM_API}/api/platform/admin/${path}?${qs}`, {
    headers: { Accept: 'text/csv', ...(session ? { Authorization: `Bearer ${session.token}` } : {}) },
    cache: 'no-store',
  });
  if (res.status === 401) {
    setSession(null);
    throw new AdminError('Your session has ended. Please sign in again.', 401);
  }
  if (!res.ok) throw new AdminError(`Download failed (${res.status}).`, res.status);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = `${fileName}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---- custom ERP requests (Admin › Custom ERP; from the form on the website's /custom-erp page) ----

export type CustomErpStatus = 'new' | 'contacted' | 'meeting' | 'proposal' | 'won' | 'lost';

export type CustomErpRow = {
  id: number;
  reference: string;
  status: CustomErpStatus;
  industry: string;
  company: string;
  contact_name: string;
  email: string;
  phone: string;
  place: string;
  company_size: string;
  timeline: string;
  created_at: string | null;
};

export type CustomErpDetail = CustomErpRow & {
  role: string | null;
  country: string;
  city: string | null;
  locations: number | null;
  modules: string[];
  current_system: string | null;
  contact_by: string | null;
  requirements: string;
  admin_notes: string | null;
  updated_at: string | null;
  others?: { id: number; reference: string; company: string; status: CustomErpStatus; created_at: string | null }[];
};

export const CUSTOM_ERP_STATUS: { value: CustomErpStatus; label: string; hint: string }[] = [
  { value: 'new', label: 'New', hint: 'Not contacted yet' },
  { value: 'contacted', label: 'Contacted', hint: 'We have talked to them' },
  { value: 'meeting', label: 'Meeting / visit', hint: 'Meeting or site visit arranged' },
  { value: 'proposal', label: 'Proposal sent', hint: 'Waiting for their decision' },
  { value: 'won', label: 'Won', hint: 'They said yes' },
  { value: 'lost', label: 'Lost', hint: 'Not going ahead' },
];

export const CUSTOM_ERP_ANSWER: Record<string, string> = {
  asap: 'As soon as possible',
  '1-3_months': 'In 1–3 months',
  '3-6_months': 'In 3–6 months',
  exploring: 'Just exploring',
  phone: 'Phone call',
  whatsapp: 'WhatsApp',
  email: 'Email',
  meeting: 'Meet in person',
};

export const adminApi = {
  customErps: (filters: Record<string, string>) => {
    const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v !== ''));
    return request<CustomErpRow[]>(`custom-erp?${qs}`).then((r) => ({
      rows: r.data,
      meta: r.meta as Pagination & { counts?: Partial<Record<CustomErpStatus, number>>; industries?: Record<string, number> },
    }));
  },
  customErp: (id: number) => request<CustomErpDetail>(`custom-erp/${id}`).then((r) => r.data),
  saveCustomErp: (id: number, body: { status?: CustomErpStatus; admin_notes?: string | null }) =>
    request<CustomErpDetail>(`custom-erp/${id}`, { method: 'POST', body }).then((r) => ({ request: r.data, message: r.message ?? 'Saved.' })),
  learners: (filters: Record<string, string>) => {
    const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v !== ''));
    return request<LearnerRow[]>(`learners?${qs}`).then((r) => ({
      rows: r.data,
      meta: r.meta as Pagination & { counts?: Partial<Record<LearnerStatus, number>>; types?: Partial<Record<LearnerType, number>> },
    }));
  },
  learner: (id: number) => request<LearnerDetail>(`learners/${id}`).then((r) => r.data),
  saveLearner: (id: number, body: { status?: LearnerStatus; admin_notes?: string | null }) =>
    request<LearnerDetail>(`learners/${id}`, { method: 'POST', body }).then((r) => ({ learner: r.data, message: r.message ?? 'Saved.' })),
  stories: () => request<AdminStory[]>('stories').then((r) => ({ rows: r.data, meta: r.meta as unknown as { total: number; published: number } })),
  createStory: (form: StoryForm) =>
    andRefresh(request<AdminStory>('stories', { method: 'POST', body: storyFormData(form) }).then((r) => ({ story: r.data, message: r.message ?? 'Story added.' }))),
  saveStory: (id: number, form: StoryForm) =>
    andRefresh(request<AdminStory>(`stories/${id}`, { method: 'POST', body: storyFormData(form) }).then((r) => ({ story: r.data, message: r.message ?? 'Story saved.' }))),
  deleteStory: (id: number) => andRefresh(request<null>(`stories/${id}`, { method: 'DELETE' }).then((r) => r.message ?? 'Story deleted.')),
  reorderStories: (ids: number[]) => andRefresh(request<AdminStory[]>('stories/reorder', { method: 'POST', body: { ids } }).then((r) => r.data)),
  chats: (filters: Record<string, string>) => {
    const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v !== ''));
    return request<ChatRow[]>(`chats?${qs}`).then((r) => ({ rows: r.data, meta: r.meta as Pagination & { counts?: Record<string, number>; unread?: number } }));
  },
  chatUnread: () => request<{ unread: number; open: number }>('chats/unread').then((r) => r.data),
  chat: (id: number, after = 0) => request<ChatDetail & { messages: AdminChatMessage[] }>(`chats/${id}?after=${after}`).then((r) => r.data),
  chatReply: (id: number, body: string) =>
    request<{ message: AdminChatMessage; conversation: ChatDetail }>(`chats/${id}/messages`, { method: 'POST', body: { body } }).then((r) => ({ ...r.data, notice: r.message ?? 'Sent.' })),
  chatStatus: (id: number, status: ChatStatus) =>
    request<ChatDetail>(`chats/${id}/status`, { method: 'POST', body: { status } }).then((r) => ({ conversation: r.data, message: r.message ?? 'Saved.' })),
  suppliers: (filters: Record<string, string | number>) => {
    const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v !== '' && v !== undefined).map(([k, v]) => [k, String(v)]));
    return request<SupplierRow[]>(`suppliers?${qs}`).then((r) => ({ rows: r.data, meta: r.meta as Pagination & { counts?: Record<string, number> } }));
  },
  supplier: (id: number | string) => request<SupplierDetail>(`suppliers/${encodeURIComponent(String(id))}`).then((r) => r.data),
  supplierAct: (id: number | string, body: SupplierAction) =>
    request<SupplierDetail>(`suppliers/${encodeURIComponent(String(id))}/action`, { method: 'POST', body }).then((r) => ({ supplier: r.data, message: r.message ?? 'Done.' })),
  me: () => request<{ name: string; email: string }>('me').then((r) => r.data),
  overview: () => request<Overview>('overview').then((r) => r.data),
  tenants: (filters: Record<string, string | number>) => {
    const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v !== '' && v !== undefined).map(([k, v]) => [k, String(v)]));
    return request<TenantRow[]>(`tenants?${qs}`).then((r) => ({ rows: r.data, meta: r.meta as Pagination }));
  },
  tenant: (code: string) => request<TenantDetail>(`tenants/${encodeURIComponent(code)}`).then((r) => r.data),
  createTenant: (body: NewCompany) =>
    request<{ tenant: TenantDetail; password: string | null }>('tenants', { method: 'POST', body }).then((r) => ({ ...r.data, message: r.message ?? 'Registered.' })),
  act: (code: string, body: TenantAction) =>
    request<TenantDetail>(`tenants/${encodeURIComponent(code)}/action`, { method: 'POST', body }).then((r) => ({ tenant: r.data, message: r.message ?? 'Done.' })),
  plans: () => request<{ plans: Plan[]; catalogue: CatalogueItem[] }>('plans').then((r) => r.data),
  createPlan: (body: NewPlan) => request<Plan>('plans', { method: 'POST', body }).then((r) => ({ plan: r.data, message: r.message ?? 'Created.' })),
  savePlan: (code: string, body: { code?: string; name: string; price: number; interval_days: number; features: string[]; is_active: boolean }) =>
    request<Plan>(`plans/${encodeURIComponent(code)}`, { method: 'PUT', body }).then((r) => ({ plan: r.data, message: r.message ?? 'Saved.' })),
};

// ---- formatting ----

export function fmtDate(iso: string | null | undefined, withTime = false): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}) });
}

export function fmtMoney(amount: number | string, currency: string): string {
  const n = Number(amount);
  return currency === 'USD' ? `$${n.toFixed(2)}` : `${currency} ${n.toFixed(2)}`;
}

export function fmtTotals(totals: Totals): string {
  const entries = Object.entries(totals ?? {});
  return entries.length ? entries.map(([cur, amt]) => fmtMoney(amt, cur)).join(' + ') : '$0.00';
}

export const STATUS_LABEL: Record<TenantStatus, string> = {
  awaiting_card: 'Waiting for card',
  pending: 'Setting up',
  provisioning: 'Setting up',
  active: 'Active',
  suspended: 'Suspended',
  failed: 'Setup failed',
};

export const BILLING_LABEL: Record<BillingStatus, string> = {
  trialing: 'Free trial',
  active: 'Paying',
  past_due: 'Payment failed',
  canceled: 'Cancelled',
  licensed: 'Licensed',
};
