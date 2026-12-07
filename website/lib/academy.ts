/**
 * Ceylon ERP Academy registration (the form on /learn): POST /api/platform/academy/register on the platform API.
 * The team follows registrations up in Admin › Learners.
 */
import { PLATFORM_API } from '@/lib/platform';

export type AcademyType = 'learner' | 'job_seeker' | 'both';

export type AcademyForm = {
  type: AcademyType;
  name: string;
  email: string;
  phone: string;
  country: string;
  city: string;
  current_status: string;
  education: string;
  experience: string;
  interests: string[];
  study_mode: string;
  job_roles: string;
  cv_link: string;
  share_with_employers: boolean;
  message: string;
  consent: boolean;
  /** Hidden from people; bots fill it in. */
  fax: string;
};

export type AcademyResult = { reference: string; type: AcademyType; name: string };

export class AcademyError extends Error {
  constructor(message: string, public fields: Record<string, string> = {}) {
    super(message);
  }
}

export async function registerForAcademy(form: AcademyForm): Promise<AcademyResult> {
  let res: Response;
  try {
    res = await fetch(`${PLATFORM_API}/api/platform/academy/register`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(form),
    });
  } catch {
    throw new AcademyError('We could not send your registration. Check your connection and try again.');
  }
  let body: { success?: boolean; message?: string; data?: AcademyResult; errors?: Record<string, string[]> } = {};
  try {
    body = await res.json();
  } catch {
    /* empty body */
  }
  if (!res.ok || !body.success || !body.data) {
    const fields: Record<string, string> = {};
    for (const [k, v] of Object.entries(body.errors ?? {})) fields[k.split('.')[0]] = v[0];
    throw new AcademyError(res.status === 429 ? 'Too many tries. Please wait a little, or call us.' : (body.message ?? 'Something went wrong. Please try again.'), fields);
  }
  return body.data;
}
