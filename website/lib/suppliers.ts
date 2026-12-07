/**
 * Supplier directory on the public website. Suppliers register here; after the Ceylon ERP team approves them,
 * food manufacturers using Ceylon ERP find them inside the ERP (Stock › Supplier directory) and add them.
 *   GET  /api/platform/suppliers/options    categories and districts
 *   POST /api/platform/suppliers/register   saves the registration (waits for approval)
 */
import { PLATFORM_API } from '@/lib/platform';

export type SupplierForm = {
  company_name: string;
  contact_person: string;
  email: string;
  phone: string;
  address: string;
  district: string;
  serves: string[];
  categories: string[];
  description: string;
  website: string;
  business_reg_no: string;
  accept_terms: boolean;
  fax: string; // hidden from people; bots fill it
};

export type SupplierOptions = { categories: { key: string; label: string }[]; districts: string[]; island_wide: string };

export type SupplierFieldErrors = Partial<Record<keyof SupplierForm, string>>;

export class SupplierError extends Error {
  constructor(message: string, public fields: SupplierFieldErrors = {}) {
    super(message);
  }
}

/** Same lists as the backend (DirectorySupplier::CATEGORIES / DISTRICTS), used if the options can't be loaded. */
export const FALLBACK_OPTIONS: SupplierOptions = {
  categories: [
    { key: 'raw_ingredients', label: 'Raw ingredients (flour, sugar, oils…)' },
    { key: 'dairy_eggs', label: 'Dairy & eggs' },
    { key: 'fruit_veg', label: 'Fruit, vegetables & coconut' },
    { key: 'spices', label: 'Spices & flavourings' },
    { key: 'additives', label: 'Additives & preservatives' },
    { key: 'packaging', label: 'Packaging & labels' },
    { key: 'machinery', label: 'Machinery & spare parts' },
    { key: 'cleaning', label: 'Cleaning & hygiene' },
    { key: 'gas_fuel', label: 'Gas & fuel' },
    { key: 'transport', label: 'Transport & logistics' },
    { key: 'services', label: 'Services (maintenance, lab testing…)' },
    { key: 'other', label: 'Other' },
  ],
  districts: [
    'Ampara', 'Anuradhapura', 'Badulla', 'Batticaloa', 'Colombo', 'Galle', 'Gampaha', 'Hambantota', 'Jaffna',
    'Kalutara', 'Kandy', 'Kegalle', 'Kilinochchi', 'Kurunegala', 'Mannar', 'Matale', 'Matara', 'Monaragala',
    'Mullaitivu', 'Nuwara Eliya', 'Polonnaruwa', 'Puttalam', 'Ratnapura', 'Trincomalee', 'Vavuniya',
  ],
  island_wide: 'Island-wide',
};

/** Read on the server and kept for an hour (the lists rarely change). */
export async function fetchSupplierOptions(): Promise<SupplierOptions> {
  try {
    const res = await fetch(`${PLATFORM_API}/api/platform/suppliers/options`, { headers: { Accept: 'application/json' }, next: { revalidate: 3600 } });
    if (!res.ok) return FALLBACK_OPTIONS;
    const body = (await res.json()) as { data?: SupplierOptions };
    return body.data?.categories?.length ? body.data : FALLBACK_OPTIONS;
  } catch {
    return FALLBACK_OPTIONS;
  }
}

export async function registerSupplier(form: SupplierForm): Promise<{ message: string }> {
  let res: Response;
  try {
    res = await fetch(`${PLATFORM_API}/api/platform/suppliers/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(form),
    });
  } catch {
    throw new SupplierError('We could not reach Ceylon ERP. Check your internet connection and try again.');
  }

  let body: { success?: boolean; message?: string; errors?: Record<string, string[]> } = {};
  try {
    body = await res.json();
  } catch {
    /* empty body */
  }

  if (!res.ok || body.success === false) {
    const fields: SupplierFieldErrors = {};
    for (const [k, v] of Object.entries(body.errors ?? {})) {
      // "serves.0" → "serves"
      const key = k.split('.')[0] as keyof SupplierForm;
      if (!fields[key]) fields[key] = v[0];
    }
    const fallback = res.status === 429 ? 'Too many attempts. Please try again later.' : 'Registration failed. Please check the form and try again.';
    throw new SupplierError(body.message ?? fallback, fields);
  }

  return { message: body.message ?? 'Thank you. Your registration is waiting for approval.' };
}
