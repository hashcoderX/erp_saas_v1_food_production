// Ceylon ERP as a service: which modules this company may use and the state of its subscription.
// The server (GET /api/subscription) is the authority: it also refuses changes in modules that are off,
// so hiding menu items here is only for a tidy screen. On the original installation everything is on.
import axios from '@/lib/http';

export type Subscription = {
  plan: string;
  price: { amount: number; currency: string; interval_days: number };
  billing_status: 'trialing' | 'active' | 'past_due' | 'canceled' | 'licensed';
  trial_ends_at: string | null;
  paid_until: string | null;
  license?: { key: string; expires_at: string | null } | null;
  access_until?: string | null;
  next_charge_at: string | null;
  can_work: boolean;
  card: { brand: string | null; last4: string } | null;
};

export type SubscriptionInfo = {
  saas: boolean;
  features: string[];
  catalogue: { key: string; label: string; pages: string[]; enabled: boolean }[];
  subscription: Subscription | null;
};

const CACHE_KEY = 'ceylon_subscription_v1';

export function cachedSubscription(): SubscriptionInfo | null {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as SubscriptionInfo) : null;
  } catch {
    return null;
  }
}

export async function loadSubscription(token: string): Promise<SubscriptionInfo | null> {
  try {
    const res = await axios.get('/api/subscription', { headers: { Authorization: `Bearer ${token}` } });
    const info = res.data?.data as SubscriptionInfo | undefined;
    if (!info) return null;
    try {
      sessionStorage.setItem(CACHE_KEY, JSON.stringify(info));
    } catch {
      /* cache is optional */
    }
    return info;
  } catch {
    // Older servers have no such endpoint: treat as "everything on".
    return null;
  }
}

/** Page prefixes of modules that are switched off for this company. */
export function lockedPages(info: SubscriptionInfo | null): string[] {
  if (!info) return [];
  return info.catalogue.filter((f) => !f.enabled).flatMap((f) => f.pages);
}

export function isPageLocked(path: string, locked: string[]): boolean {
  return locked.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

/** A short line for the top of the ERP, or null when there is nothing to say. */
export function subscriptionNotice(info: SubscriptionInfo | null, now = Date.now()): { tone: 'info' | 'warn' | 'stop'; text: string } | null {
  const s = info?.subscription;
  if (!s) return null;
  const price = `$${Number(s.price.amount).toFixed(2)} every ${s.price.interval_days} days`;
  // Licensed by the Ceylon ERP team: no card charges; warn as the licence end comes near.
  if (s.billing_status === 'licensed') {
    if (!s.can_work) {
      return { tone: 'stop', text: 'Your licence has expired. You can still see your data, but changes are blocked until it is renewed. Call 070 293 2000 to renew.' };
    }
    const until = s.access_until ?? s.license?.expires_at;
    const days = until ? Math.max(0, Math.ceil((new Date(until).getTime() - now) / 86_400_000)) : null;
    if (days !== null && days <= 7) {
      return { tone: 'warn', text: `Your licence ${days === 0 ? 'ends today' : `ends in ${days} day${days === 1 ? '' : 's'}`}. Call 070 293 2000 to renew.` };
    }
    return null;
  }
  if (!s.can_work) {
    return {
      tone: 'stop',
      text: `Your ${s.billing_status === 'trialing' ? 'free trial' : 'subscription'} has ended. You can still see your data, but changes are blocked until the ${price} payment goes through. Call 070 293 2000 for help.`,
    };
  }
  if (s.billing_status === 'past_due') {
    return { tone: 'warn', text: `We could not charge your card. We will try again; please make sure it has funds (${price}).` };
  }
  if (s.billing_status === 'trialing' && s.trial_ends_at) {
    const days = Math.max(0, Math.ceil((new Date(s.trial_ends_at).getTime() - now) / 86_400_000));
    if (days <= 3) {
      return { tone: 'info', text: `Free trial: ${days === 0 ? 'ends today' : `${days} day${days === 1 ? '' : 's'} left`}. Then ${price} on your saved card.` };
    }
  }
  return null;
}
