import { createApiClient } from './apiClient';
import { clearOfflineSession } from './offlineSession';

/**
 * Sign out properly (W-20): tell the server to end this session, then forget it locally. Clearing only
 * the browser left the token valid on the server, so a copied token kept working.
 * Doesn't wait for the server, so signing out is instant even when offline.
 */
export function endSession(): void {
  if (typeof window === 'undefined') return;
  let token = '';
  try {
    token = localStorage.getItem('token') || '';
    localStorage.removeItem('token');
  } catch {
    /* storage unavailable */
  }
  clearOfflineSession();
  if (token) {
    createApiClient(token).post('/logout').catch(() => {
      /* offline or already expired: nothing more to do */
    });
  }
}
