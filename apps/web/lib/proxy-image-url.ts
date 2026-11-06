/**
 * Pure checks for GET /api/proxy-image (app/api/proxy-image/route.ts).
 * Kept free of Next/Node imports so it runs under `node --test`:
 *   node --test --experimental-strip-types lib/proxy-image-url.test.mjs
 *
 * The proxy exists so the browser-side PDF builders (components/pdf-html/
 * generatePdf.ts) can inline Company logos stored in DigitalOcean Spaces
 * without tainting the canvas. Only logged-in users call it.
 */

/**
 * Hosts allowed exactly (hostname === entry).
 * - skynova.dev: kept from the previous allowlist (legacy app domain). No code
 *   produces URLs on it today; drop it once confirmed unused.
 * The Spaces bucket hosts (skylink/skynova/skynova-local.ams3, also in
 * next.config.ts images.remotePatterns) are covered by the suffix rule below.
 * More exact hosts can be added without a code change via the server-only
 * env var PROXY_IMAGE_ALLOWED_HOSTS (comma-separated).
 */
export const PROXY_IMAGE_ALLOWED_HOSTS: readonly string[] = ["skynova.dev"];

/**
 * Hosts allowed as subdomains only (hostname ends with "." + entry; the bare
 * entry itself is not allowed).
 * - digitaloceanspaces.com: uploaded files live at
 *   `${DO_SPACES_ENDPOINT}/${DO_SPACES_BUCKET}/key` (sukaan-api
 *   src/lib/digitalocean-spaces.ts:349). The endpoint is env-configured and
 *   may be a region host (fra1.…, ams3.…, path-style), a bucket host
 *   (skynova.ams3.…) or the Spaces CDN (bucket.region.cdn.…), so a wildcard
 *   over DigitalOcean's own domain is genuinely needed until the production
 *   endpoint is pinned.
 */
export const PROXY_IMAGE_ALLOWED_HOST_SUFFIXES: readonly string[] = ["digitaloceanspaces.com"];

/** Same as the backend upload limit (sukaan-api uploadMiddleware.ts: 20MB). */
export const PROXY_IMAGE_MAX_BYTES = 20 * 1024 * 1024;

/** Upstream redirects followed, each re-validated. */
export const PROXY_IMAGE_MAX_REDIRECTS = 3;

export type UrlCheck = { ok: true; url: URL } | { ok: false; status: number; error: string };

const DENIED: UrlCheck = { ok: false, status: 403, error: "URL domain not allowed" };

/** Parse PROXY_IMAGE_ALLOWED_HOSTS ("a.com, b.com") into lowercase hosts. */
export function parseExtraHosts(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
}

function isIpLiteral(hostname: string): boolean {
  // URL normalises decimal/hex/octal IPv4 forms to dotted quads; IPv6 is bracketed.
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname.startsWith("[");
}

function isAllowedHost(hostname: string, extraHosts: readonly string[]): boolean {
  if (!hostname || hostname === "localhost" || isIpLiteral(hostname)) return false;
  if (PROXY_IMAGE_ALLOWED_HOSTS.includes(hostname) || extraHosts.includes(hostname)) return true;
  return PROXY_IMAGE_ALLOWED_HOST_SUFFIXES.some((base) => hostname.endsWith("." + base));
}

/** Is `url` one the proxy may fetch? http(s), default port, no credentials, allowed host. */
function checkUrl(url: URL, extraHosts: readonly string[]): UrlCheck {
  if (url.protocol !== "https:" && url.protocol !== "http:") return DENIED;
  if (url.username || url.password) return DENIED;
  if (url.port !== "") return DENIED;
  if (!isAllowedHost(url.hostname, extraHosts)) return DENIED;
  return { ok: true, url };
}

/** Is `raw` (already HTML-entity-decoded) a URL the proxy may fetch? */
export function checkProxyImageUrl(raw: string, extraHosts: readonly string[] = []): UrlCheck {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, status: 400, error: "Invalid URL" };
  }
  return checkUrl(url, extraHosts);
}

/**
 * Everything the route decides before fetching. Authenticated means the same
 * as the dashboard gate in proxy.ts: a NextAuth session and the httpOnly
 * auth_token cookie, both set on this app's own host at sign-in.
 */
export function proxyImageGate(input: {
  hasSession: boolean;
  hasAuthTokenCookie: boolean;
  rawUrl: string | null;
  extraHosts?: readonly string[];
}): UrlCheck {
  if (!input.hasSession || !input.hasAuthTokenCookie) {
    return { ok: false, status: 401, error: "Authentication required" };
  }
  if (!input.rawUrl) return { ok: false, status: 400, error: "URL parameter is required" };
  return checkProxyImageUrl(input.rawUrl, input.extraHosts);
}

/** A 3xx from upstream: may the proxy follow `location`? Re-applies every rule. */
export function checkRedirect(
  current: URL,
  location: string | null,
  extraHosts: readonly string[] = [],
): UrlCheck {
  if (!location) return DENIED;
  let next: URL;
  try {
    next = new URL(location, current);
  } catch {
    return DENIED;
  }
  return checkUrl(next, extraHosts);
}

export function isAllowedImageContentType(contentType: string | null): boolean {
  return !!contentType && contentType.trim().toLowerCase().startsWith("image/");
}
