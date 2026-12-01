/**
 * Offline sign-in for when the server can't be reached (mainly the outlet POS).
 *
 * W-02: offline sign-in used to accept just the email. Now, at each online sign-in we keep a salted
 * PBKDF2 hash of the password (never the password itself), and offline sign-in needs the same email
 * AND password, within OFFLINE_MAX_HOURS of that last online sign-in. Web Crypto only works on HTTPS
 * (or localhost); without it offline sign-in is simply unavailable.
 */

type OfflineSessionUser = {
  id?: number;
  name?: string;
  email?: string;
  role?: string;
  roles?: string[];
};

type PasswordProof = { salt: string; hash: string; iterations: number };

type OfflineSessionSnapshot = {
  token: string;
  user: OfflineSessionUser;
  isOutletUser: boolean;
  preferredPath: string;
  savedAt: number;
  proof?: PasswordProof;
};

const OFFLINE_SESSION_KEY = 'offline_auth_session_v2';
const LEGACY_KEYS = ['offline_auth_session_v1'];
export const OFFLINE_MAX_HOURS = 12;
const ITERATIONS = 150_000;

const toHex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
const fromHex = (hex: string) => new Uint8Array((hex.match(/.{2}/g) || []).map((h) => parseInt(h, 16)));

const subtle = (): SubtleCrypto | null => (typeof window !== 'undefined' && window.crypto?.subtle ? window.crypto.subtle : null);

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<string | null> {
  const s = subtle();
  if (!s) return null;
  const key = await s.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await s.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations }, key, 256);
  return toHex(bits);
}

/** Constant-time comparison, so timing doesn't reveal how much of the hash matched. */
const sameHex = (a: string, b: string) => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
};

export async function makePasswordProof(password: string): Promise<PasswordProof | undefined> {
  if (!subtle() || !password) return undefined;
  const salt = window.crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(password, salt, ITERATIONS);
  return hash ? { salt: toHex(salt.buffer), hash, iterations: ITERATIONS } : undefined;
}

export const readOfflineSession = (): OfflineSessionSnapshot | null => {
  if (typeof window === 'undefined') return null;

  try {
    LEGACY_KEYS.forEach((k) => window.localStorage.removeItem(k)); // old snapshots had no password proof
    const raw = window.localStorage.getItem(OFFLINE_SESSION_KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as Partial<OfflineSessionSnapshot>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (!parsed.token || typeof parsed.token !== 'string') return null;

    return {
      token: parsed.token,
      user: typeof parsed.user === 'object' && parsed.user ? parsed.user : {},
      isOutletUser: Boolean(parsed.isOutletUser),
      preferredPath: typeof parsed.preferredPath === 'string' && parsed.preferredPath.startsWith('/') && !parsed.preferredPath.startsWith('//')
        ? parsed.preferredPath
        : '/dashboard',
      savedAt: Number(parsed.savedAt) || 0,
      proof: parsed.proof && typeof parsed.proof.hash === 'string' ? parsed.proof : undefined,
    };
  } catch {
    return null;
  }
};

export const writeOfflineSession = (session: OfflineSessionSnapshot) => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(OFFLINE_SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore local storage write issues; online auth is still source of truth.
  }
};

export const clearOfflineSession = () => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(OFFLINE_SESSION_KEY);
    LEGACY_KEYS.forEach((k) => window.localStorage.removeItem(k));
  } catch {
    // Ignore local storage removal issues.
  }
};

/**
 * Offline sign-in: needs the same email and password as the last online sign-in on this device,
 * within OFFLINE_MAX_HOURS. Returns the saved session, or null.
 */
export const canUseOfflineSession = async (email: string, password: string): Promise<OfflineSessionSnapshot | null> => {
  const snapshot = readOfflineSession();
  if (!snapshot?.proof || !password) return null;

  const typedEmail = email.trim().toLowerCase();
  const cachedEmail = String(snapshot.user?.email || '').trim().toLowerCase();
  if (!typedEmail || !cachedEmail || typedEmail !== cachedEmail) return null;

  if (!snapshot.savedAt || Date.now() - snapshot.savedAt > OFFLINE_MAX_HOURS * 3600 * 1000) {
    clearOfflineSession();
    return null;
  }

  const hash = await derive(password, fromHex(snapshot.proof.salt), snapshot.proof.iterations);
  return hash && sameHex(hash, snapshot.proof.hash) ? snapshot : null;
};
