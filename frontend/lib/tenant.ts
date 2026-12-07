import { resolveApiOrigin } from './apiOrigin';

/**
 * Ceylon ERP as a service: each company opens the ERP at its own address, e.g. https://abj7k2.ceylonerp.com
 * (or http://abj7k2.localhost:3000 when testing). The backend picks the company's database from that code.
 *
 * When the API is served from the same address, the backend reads the code from the address itself. When the
 * API lives elsewhere (another host or port), every API request carries the code in an X-Tenant header,
 * added here once for the whole app so no page needs to change.
 */

const BASE_DOMAIN = (process.env.NEXT_PUBLIC_TENANCY_BASE_DOMAIN || 'ceylonerp.com').toLowerCase();
const RESERVED = new Set(['www', 'api', 'app', 'admin', 'platform']);

/** The company code in a host name, or null (plain domain, localhost, an IP address). */
export function tenantCodeFromHost(host: string): string | null {
  const h = host.toLowerCase();
  for (const domain of [BASE_DOMAIN, 'localhost']) {
    if (domain && h.endsWith(`.${domain}`)) {
      const label = h.slice(0, -(domain.length + 1));
      if (/^[a-z0-9]{3,32}$/.test(label) && !RESERVED.has(label)) return label;
    }
  }
  return null;
}

export function currentTenantCode(): string | null {
  return typeof window === 'undefined' ? null : tenantCodeFromHost(window.location.hostname);
}

type PatchedWindow = Window & { __ceylonTenantHeader?: boolean };
type TaggedXhr = XMLHttpRequest & { __ceylonApiRequest?: boolean };

/** Adds X-Tenant to requests sent to the ERP API (fetch and axios). Requests to other sites are untouched. */
export function installTenantHeader(): void {
  if (typeof window === 'undefined') return;
  const w = window as PatchedWindow;
  if (w.__ceylonTenantHeader) return;
  const code = currentTenantCode();
  if (!code) return;
  w.__ceylonTenantHeader = true;

  let apiOrigin: string;
  try {
    apiOrigin = new URL(resolveApiOrigin(), window.location.href).origin;
  } catch {
    return;
  }
  const isApi = (url: string) => {
    try {
      return new URL(url, window.location.href).origin === apiOrigin;
    } catch {
      return false;
    }
  };

  const originalFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!isApi(url)) return originalFetch(input, init);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (!headers.has('X-Tenant')) headers.set('X-Tenant', code);
    if (input instanceof Request && !init) return originalFetch(new Request(input, { headers }));
    return originalFetch(input, { ...init, headers });
  };

  // axios sends with XMLHttpRequest in the browser; this covers every axios instance in the app.
  const open = XMLHttpRequest.prototype.open;
  const send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (this: TaggedXhr, method: string, url: string | URL, async: boolean = true, user?: string | null, password?: string | null) {
    this.__ceylonApiRequest = isApi(String(url));
    return open.call(this, method, url, async, user, password);
  } as typeof XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.send = function (this: TaggedXhr, body?: Document | XMLHttpRequestBodyInit | null) {
    if (this.__ceylonApiRequest) {
      try {
        this.setRequestHeader('X-Tenant', code);
      } catch {
        // already sent or not opened: nothing to add
      }
    }
    return send.call(this, body);
  };
}
