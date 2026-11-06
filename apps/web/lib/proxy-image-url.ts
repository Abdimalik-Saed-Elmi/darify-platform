/**
 * Pure checks for GET /api/proxy-image (app/api/proxy-image/route.ts).
 * Kept free of Next/Node imports so it runs under `node --test`:
 *   node --test --experimental-strip-types lib/proxy-image-url.test.mjs
 *
 * This first version reproduces the route's current behaviour exactly.
 */

export const PROXY_IMAGE_ALLOWED_DOMAINS: readonly string[] = [
  "digitaloceanspaces.com",
  "skylink.ams3.digitaloceanspaces.com",
  "skynova.ams3.digitaloceanspaces.com",
  "skynova-local.ams3.digitaloceanspaces.com",
  "skynova.dev",
];

export type UrlCheck = { ok: true; url: URL } | { ok: false; status: number; error: string };

/** Is `raw` (already HTML-entity-decoded) a URL the proxy may fetch? */
export function checkProxyImageUrl(raw: string, _extraHosts: readonly string[] = []): UrlCheck {
  const url = new URL(raw);
  const isAllowed = PROXY_IMAGE_ALLOWED_DOMAINS.some((domain) => url.hostname.includes(domain));
  if (!isAllowed) return { ok: false, status: 403, error: "URL domain not allowed" };
  return { ok: true, url };
}

/** Everything the route decides before fetching. */
export function proxyImageGate(input: {
  hasSession: boolean;
  hasAuthTokenCookie: boolean;
  rawUrl: string | null;
  extraHosts?: readonly string[];
}): UrlCheck {
  if (!input.rawUrl) return { ok: false, status: 400, error: "URL parameter is required" };
  return checkProxyImageUrl(input.rawUrl, input.extraHosts);
}

/** A 3xx from upstream: may the proxy follow `location`? */
export function checkRedirect(
  current: URL,
  location: string | null,
  _extraHosts: readonly string[] = [],
): UrlCheck {
  return { ok: true, url: new URL(location ?? "", current) };
}

export function isAllowedImageContentType(_contentType: string | null): boolean {
  return true;
}
