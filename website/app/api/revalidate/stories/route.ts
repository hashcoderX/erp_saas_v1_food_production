import { revalidateTag } from 'next/cache';
import { PLATFORM_API } from '@/lib/platform';
import { STORIES_TAG } from '@/lib/stories';

/**
 * POST /api/revalidate/stories: the admin panel calls this after adding, changing, ordering or deleting a customer
 * story, so the home page shows the change on its next visit. Only a signed-in platform admin may call it: the
 * Bearer token is checked with the platform API (GET /api/platform/admin/me) before the cache is dropped.
 */
export async function POST(request: Request) {
  const auth = request.headers.get('authorization') ?? '';
  if (!/^Bearer \S{20,}$/.test(auth)) return Response.json({ success: false, message: 'Sign in first.' }, { status: 401 });

  try {
    const me = await fetch(`${PLATFORM_API}/api/platform/admin/me`, { headers: { Accept: 'application/json', Authorization: auth }, cache: 'no-store' });
    if (!me.ok) return Response.json({ success: false, message: 'Sign in first.' }, { status: 401 });
  } catch {
    return Response.json({ success: false, message: 'Could not reach the platform API.' }, { status: 502 });
  }

  revalidateTag(STORIES_TAG, { expire: 0 }); // the next visit fetches the stories again
  return Response.json({ success: true });
}
