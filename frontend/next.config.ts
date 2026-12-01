import type { NextConfig } from "next";
// @ducanh2912/next-pwa is the maintained successor of next-pwa (which had vulnerable dependencies, W-01).
import createPWA from "@ducanh2912/next-pwa";

const withPWA = createPWA({
  dest: "public",
  register: true,
  // The default reloads the page on every "online" event, which reloads the POS shell and every
  // open iframe whenever the network flickers (and would discard an unsaved sale).
  reloadOnOnline: false,
  disable:
    process.env.NODE_ENV === "development" &&
    process.env.NEXT_ENABLE_PWA_DEV !== "true",
  workboxOptions: {
    skipWaiting: true,
  },
});

const isDev = process.env.NODE_ENV === "development";

/** The API address(es) the browser may talk to: the configured one, in http and https form. */
function apiOrigins(): string[] {
  const configured = (process.env.NEXT_PUBLIC_API_URL || process.env.NEXT_PUBLIC_API_BASE_URL || "").trim();
  const list = new Set<string>();
  try {
    if (configured) {
      const u = new URL(configured);
      list.add(`http://${u.host}`);
      list.add(`https://${u.host}`);
    }
  } catch {
    /* not a full URL: same-origin only */
  }
  if (isDev || !configured) {
    // Local development and the default fallback used across the app.
    list.add("http://127.0.0.1:8000");
    list.add("http://localhost:8000");
  }
  return [...list];
}

const api = apiOrigins().join(" ");
const google = "https://*.googleapis.com https://*.gstatic.com https://*.google.com";

/**
 * Content Security Policy (W-09). Next.js needs inline scripts, so 'unsafe-inline' stays for scripts;
 * the protection here is that injected code can't load scripts from, or send data to, other sites
 * (connect-src / img-src), can't embed the ERP in another site (frame-ancestors) and can't use plugins.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""} https://maps.googleapis.com https://maps.gstatic.com`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  `img-src 'self' data: blob: ${api} ${google}`,
  `connect-src 'self' ${api} ${google}${isDev ? " ws: wss:" : ""}`,
  "frame-src 'self' blob:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join("; ");

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" },
        ],
      },
    ];
  },
};

export default withPWA(nextConfig);
