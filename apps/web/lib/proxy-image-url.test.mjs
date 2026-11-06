// S2 (docs/findings/EXISTING-DEFECTS.md): /api/proxy-image allowlist and auth.
// No test runner in this app; uses Node's built-in one (Node >= 22.6):
//   node --test --experimental-strip-types lib/proxy-image-url.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  checkProxyImageUrl,
  checkRedirect,
  isAllowedImageContentType,
  proxyImageGate,
} from "./proxy-image-url.ts";

const allowed = (raw, extra) => {
  let r;
  try {
    r = checkProxyImageUrl(raw, extra);
  } catch (e) {
    r = { ok: false, threw: String(e) };
  }
  return r.ok === true;
};

// Every legitimate image host found in code/config (see TIER-1-fixes.md, S2).
const LEGITIMATE = [
  // next.config.ts images.remotePatterns + the old allowlist: Spaces bucket hosts
  "https://skylink.ams3.digitaloceanspaces.com/skylink/company/logo.png",
  "https://skynova.ams3.digitaloceanspaces.com/skynova/company/c1/logo.png",
  "https://skynova-local.ams3.digitaloceanspaces.com/skynova-local/company/logo.jpg",
  // Backend default DO_SPACES_ENDPOINT (path-style: endpoint/bucket/key)
  "https://fra1.digitaloceanspaces.com/skyport-documents/company/c1/logo.png",
  // A region endpoint used path-style, and the Spaces CDN host form
  "https://ams3.digitaloceanspaces.com/skynova/company/logo.png",
  "https://skynova.ams3.cdn.digitaloceanspaces.com/company/logo.png",
  // Old allowlist entry (legacy app domain)
  "https://skynova.dev/logo.png",
  // http is still accepted, as before; host case is normalised by URL
  "http://skynova.ams3.digitaloceanspaces.com/skynova/logo.png",
  "https://SKYNOVA.DEV/logo.png",
];

for (const raw of LEGITIMATE) {
  test(`allows legitimate host: ${raw}`, () => {
    assert.equal(allowed(raw), true);
  });
}

test("allows an extra exact host from PROXY_IMAGE_ALLOWED_HOSTS", () => {
  assert.equal(allowed("https://images.sukaan.example/logo.png", ["images.sukaan.example"]), true);
  assert.equal(allowed("https://x.images.sukaan.example/logo.png", ["images.sukaan.example"]), false);
});

const ATTACKS = [
  ["host only in the query", "https://evil.com/?x=digitaloceanspaces.com"],
  ["allowed name as a prefix label", "https://digitaloceanspaces.com.evil.com/x.png"],
  ["allowed name glued to a label", "https://evil-digitaloceanspaces.com/x.png"],
  ["allowed name inside a rebinding host", "http://skynova.dev.127.0.0.1.nip.io/x.png"],
  ["the bare suffix itself", "https://digitaloceanspaces.com/x.png"],
  ["credentials in URL", "https://user:pass@skynova.ams3.digitaloceanspaces.com/x.png"],
  ["username only", "https://user@skynova.ams3.digitaloceanspaces.com/x.png"],
  ["allowed host as userinfo", "https://skynova.ams3.digitaloceanspaces.com@evil.com/x.png"],
  ["loopback IPv4", "http://127.0.0.1/x.png"],
  ["loopback IPv4 in decimal", "http://2130706433/x.png"],
  ["cloud metadata", "http://169.254.169.254/latest/meta-data/"],
  ["localhost", "http://localhost/x.png"],
  ["IPv6 loopback", "http://[::1]/x.png"],
  ["non-default port", "https://skynova.dev:6379/"],
  ["ftp scheme", "ftp://skynova.ams3.digitaloceanspaces.com/x.png"],
  ["file scheme", "file://skynova.dev/etc/passwd"],
  ["javascript scheme", "javascript:alert(1)"],
  ["data scheme", "data:image/png;base64,AAAA"],
  ["not a URL", "not a url"],
];

for (const [name, raw] of ATTACKS) {
  test(`rejects ${name}: ${raw}`, () => {
    let r;
    assert.doesNotThrow(() => {
      r = checkProxyImageUrl(raw);
    });
    assert.equal(r.ok, false);
    assert.ok(r.status === 400 || r.status === 403, `status ${r.status}`);
  });
}

const VALID = "https://skynova.ams3.digitaloceanspaces.com/skynova/logo.png";

test("rejects an unauthenticated request (no session, no auth_token)", () => {
  const r = proxyImageGate({ hasSession: false, hasAuthTokenCookie: false, rawUrl: VALID });
  assert.deepEqual(r, { ok: false, status: 401, error: "Authentication required" });
});

test("rejects a session without the auth_token cookie, and the reverse", () => {
  assert.equal(proxyImageGate({ hasSession: true, hasAuthTokenCookie: false, rawUrl: VALID }).status, 401);
  assert.equal(proxyImageGate({ hasSession: false, hasAuthTokenCookie: true, rawUrl: VALID }).status, 401);
});

test("authenticated request for an allowed URL passes the gate", () => {
  const r = proxyImageGate({ hasSession: true, hasAuthTokenCookie: true, rawUrl: VALID });
  assert.equal(r.ok, true);
  assert.equal(r.url.hostname, "skynova.ams3.digitaloceanspaces.com");
});

test("missing url is still 400 for an authenticated caller", () => {
  const r = proxyImageGate({ hasSession: true, hasAuthTokenCookie: true, rawUrl: null });
  assert.equal(r.status, 400);
});

test("redirects are re-validated: a redirect off the allowlist is refused", () => {
  const from = new URL(VALID);
  assert.equal(checkRedirect(from, "http://169.254.169.254/latest/meta-data/").ok, false);
  assert.equal(checkRedirect(from, "https://evil.com/x.png").ok, false);
  assert.equal(checkRedirect(from, null).ok, false);
});

test("redirects within the allowlist are followed", () => {
  const from = new URL(VALID);
  const rel = checkRedirect(from, "/skynova/logo-v2.png");
  assert.equal(rel.ok, true);
  assert.equal(rel.url.href, "https://skynova.ams3.digitaloceanspaces.com/skynova/logo-v2.png");
  assert.equal(checkRedirect(from, "https://skynova.ams3.cdn.digitaloceanspaces.com/logo.png").ok, true);
});

test("only image content types are served", () => {
  for (const ct of ["image/png", "image/jpeg", "image/webp", "image/svg+xml", "IMAGE/PNG; charset=binary"]) {
    assert.equal(isAllowedImageContentType(ct), true, ct);
  }
  for (const ct of ["text/html", "application/json", "application/pdf", "", null]) {
    assert.equal(isAllowedImageContentType(ct), false, String(ct));
  }
});
