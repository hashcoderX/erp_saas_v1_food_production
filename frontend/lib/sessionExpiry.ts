import type { AxiosError, AxiosInstance } from 'axios';

let redirecting = false;

/**
 * When the server says the sign-in is no longer valid (HTTP 401 on a request that carried a token),
 * clear the saved token and go back to the sign-in page, which explains what happened.
 * The session timeout itself is set by an administrator in Security settings.
 */
export function attachSessionExpiryHandler(instance: AxiosInstance): void {
  instance.interceptors.response.use(
    (response) => response,
    (error: AxiosError) => {
      const status = error.response?.status;
      const headers = (error.config?.headers || {}) as Record<string, unknown>;
      const sentToken = Boolean(headers.Authorization || headers.authorization);
      const url = String(error.config?.url || '');

      if (status === 401 && sentToken && !url.includes('/login') && typeof window !== 'undefined' && !redirecting) {
        const onSignIn = window.location.pathname === '/' || window.location.pathname === '';
        if (!onSignIn) {
          redirecting = true;
          try {
            localStorage.removeItem('token');
            // The server ended this sign-in, so the offline copy of it must not be reused either.
            localStorage.removeItem('offline_auth_session_v2');
            localStorage.removeItem('offline_auth_session_v1');
          } catch {
            /* storage unavailable */
          }
          const next = encodeURIComponent(window.location.pathname + window.location.search);
          window.location.assign(`/?expired=1&next=${next}`);
        }
      }

      return Promise.reject(error);
    }
  );
}
