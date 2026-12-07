import axios, { AxiosInstance } from 'axios';
import { enforceHttpsForSecurePage, resolveApiOrigin } from './apiOrigin';

/**
 * The outlet POS (/outlet-pos) keeps its own sign-in, separate from the ERP's: a manager can have the ERP
 * open in one tab and the POS in another, and a POS session ending never signs anyone out of the ERP.
 *
 * Every outlet has a POS link, /outlet-pos/access/{key}. The key only says which outlet the screen is for;
 * staff still sign in with the common login, and the server lets in only that outlet's own login and its
 * active cashiers. The key is remembered on the machine so signing out returns to the same outlet.
 */

const TOKEN_KEY = 'pos_token';
const LINK_KEY = 'pos_access_key';
export const POS_SIGNED_OUT_EVENT = 'pos:signed-out';

const storage = {
  get(key: string): string {
    try {
      return localStorage.getItem(key) || '';
    } catch {
      return '';
    }
  },
  set(key: string, value: string) {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* storage unavailable */
    }
  },
  remove(key: string) {
    try {
      localStorage.removeItem(key);
    } catch {
      /* storage unavailable */
    }
  },
};

export const posToken = () => storage.get(TOKEN_KEY);
export const savedPosLinkKey = () => storage.get(LINK_KEY);

export function savePosSession(token: string, linkKey?: string | null) {
  storage.set(TOKEN_KEY, token);
  if (linkKey) storage.set(LINK_KEY, linkKey);
}

/** Where a signed-out POS goes: the outlet's link if this machine has one, otherwise the plain POS sign-in. */
export function posSignInPath(): string {
  const key = savedPosLinkKey();
  return key ? `/outlet-pos/access/${encodeURIComponent(key)}` : '/outlet-pos/sign-in';
}

/** The full POS link for an outlet key, on this ERP's own address (which carries the company code). */
export function posLinkUrl(key: string): string {
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  return `${origin}/outlet-pos/access/${encodeURIComponent(key)}`;
}

/** API client for POS screens. A 401 ends the POS session (not the ERP's) and tells the app to show sign-in. */
export function posApi(token = posToken()): AxiosInstance {
  const instance = axios.create({ baseURL: `${resolveApiOrigin()}/api`, timeout: 15000 });
  instance.interceptors.request.use((config) => {
    if (typeof config.baseURL === 'string') config.baseURL = enforceHttpsForSecurePage(config.baseURL);
    if (token) {
      config.headers = config.headers ?? {};
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  });
  instance.interceptors.response.use(
    (response) => response,
    (error) => {
      if (error?.response?.status === 401 && token && typeof window !== 'undefined') {
        storage.remove(TOKEN_KEY);
        window.dispatchEvent(new Event(POS_SIGNED_OUT_EVENT));
      }
      return Promise.reject(error);
    },
  );
  return instance;
}

/** Signs out of the POS: ends the session on the server (without waiting) and forgets it here. */
export function endPosSession() {
  const token = posToken();
  storage.remove(TOKEN_KEY);
  if (token) posApi(token).post('/logout').catch(() => undefined);
}

/** The message from a failed API call, in words the cashier can act on. */
export function posErrorMessage(error: unknown, fallback: string): string {
  const e = error as { response?: { data?: { message?: string; errors?: Record<string, string[]> } }; request?: unknown } | null;
  if (e && !e.response && e.request) return "Can't reach the server. Check the internet connection and try again.";
  const errors = e?.response?.data?.errors;
  const first = errors ? Object.values(errors)[0]?.[0] : undefined;
  return first || e?.response?.data?.message || fallback;
}
