import "server-only";

import type {
  StartMiddleware,
  StartRequestEvent,
} from "@solidjs/vite-plugin";

interface SecurityHeader {
  readonly name: string;
  readonly value: string;
}

/**
 * The response headers Netlify's static `[[headers]]` block sets for
 * `dist/client`. Function and SSR responses bypass that layer, so the same
 * values are applied here. Keep the CSP in step with `netlify.toml`.
 */
const SECURITY_HEADERS: readonly SecurityHeader[] = [
  {
    name: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    name: "X-Frame-Options",
    value: "DENY",
  },
  {
    name: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  {
    name: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  },
  {
    name: "Strict-Transport-Security",
    value: "max-age=31536000; includeSubDomains",
  },
  {
    name: "Content-Security-Policy",
    value:
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' blob: https:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
  },
];

/**
 * Applies the static-site security headers to every response that leaves the
 * handler, including API routes, server functions, and SSR pages. The
 * response is mutated in place: the body, status, `Set-Cookie`, content type,
 * and streaming behavior are untouched, so SSE, streaming SSR, and binary
 * uploads keep working. A header a route or page already set wins, whether it
 * was set on the returned `Response` or on the mutable response head
 * (`event.response`).
 */
export const securityHeaders: StartMiddleware = async (
  event: StartRequestEvent,
  next: () => Promise<Response>,
): Promise<Response> => {
  const response: Response = await next();
  const stubHeaders: Headers = event.response.headers;
  for (const header of SECURITY_HEADERS) {
    if (response.headers.has(header.name) || stubHeaders.has(header.name)) {
      continue;
    }
    response.headers.set(header.name, header.value);
  }
  return response;
};
