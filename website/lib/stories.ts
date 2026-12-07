import { customerStories, type CustomerStory } from '@/lib/content';
import { PLATFORM_API } from '@/lib/platform';

/**
 * Customer stories for the home page, from the platform API (GET /api/platform/stories): the stories published in
 * Admin › Customers, the featured one first. Cached on the server under STORIES_TAG; saving a story in the admin
 * panel calls /api/revalidate/stories, so the website shows the change on the next visit. The five-minute
 * revalidate is only a safety net in case that call is missed.
 */
export const STORIES_TAG = 'customer-stories';

async function fetchPublished(): Promise<CustomerStory[] | null> {
  try {
    const res = await fetch(`${PLATFORM_API}/api/platform/stories`, { headers: { Accept: 'application/json' }, next: { tags: [STORIES_TAG], revalidate: 300 } });
    if (!res.ok) return null;
    const body = (await res.json()) as { data?: CustomerStory[] };
    return Array.isArray(body.data) ? body.data : null;
  } catch {
    return null;
  }
}

/** Published stories; with none (or no backend) during development, the layout samples. Never samples in production. */
export async function getCustomerStories(): Promise<CustomerStory[]> {
  const published = await fetchPublished();
  if (published && published.length > 0) return published;
  return process.env.NODE_ENV === 'production' ? [] : customerStories.samples;
}
