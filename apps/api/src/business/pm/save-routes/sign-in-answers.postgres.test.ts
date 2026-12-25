/**
 * THE WHOLE ANSWER OF EVERY ROUTE OF SIGN-IN AND OF A LOGIN'S OWN PASSWORD, ON A REAL POSTGRESQL (ADR-060).
 *
 * auth-users-save-routes and platform-save-routes prove what these routes save and read. Here each route is asked as
 * everybody who may ask it, and what is compared is all that a browser, the web app or a stranger can see: the status, every
 * header in the order it is sent (Set-Cookie with each of its attributes, the RateLimit headers, CORS, the ETag) and the
 * body. Each answer was RECORDED from Express, before the routes moved to NestJS:
 *
 *   RECORD_READ_ROUTES=1 LEDGER_TOTALS_PG_URL=... vitest run <this file>
 *
 * and must be the same on NestJS. Never record it after a move. Four answers are not Express's: an address under /settings that no
 * route serves, or a route's address asked with GET, is 404 for a caller who is not signed in too, as under every other mount
 * (src/platform/last-step.ts); the /settings router refused that caller first, with 401. And ten answers of GET /auth/profile name the limit the
 * profile has had since the move, 300 for each login (X-RateLimit-Limit and -Remaining; src/lib/route-limiters.ts).
 * Four answers of POST /settings/password/confirm count the requests the same login made before in their case, from whatever address
 * (RateLimit-Remaining). After each request the tables hold what they held, but for
 * the rows named in `writes`. Every value is made up, and what is a secret in an answer (a token, the key of an app, a
 * recovery code) is recorded as `<token 1>`.
 *
 * Then what takes more than one request: the limits, which count, and the request log, which may not hold an invitation's token.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { expect, vi } from "vitest";
import { hexId } from "@/test-support/pg-race";
import { realNow, RECORDING_READS } from "@/test-support/pg-read-routes";
import type { RawAnswer, RawRequest } from "@/test-support/gateway-arms";
import { changesOf, day, JWT_SECRET, NOW, proveSaveRoutes, type Actor, type Changes, type SaveRouteApp } from "@/test-support/pg-save-routes";
import { base32Encode, codeAt, stepAt } from "@/platform/authenticator-app/app-code";
import { recoveryCodeHash, sealAppSecret } from "@/platform/authenticator-app/app-secret-crypto";

/** Where the harness serves the app: its own `request` gives the status and the body only, so requests here are sent as they are. */
const seen = vi.hoisted(() => {
  // The answers hold the general limit's headers: every request is counted by its address, and each has its own.
  process.env.API_REQUESTS_PER_USER = "0";
  delete process.env.NEXTAUTH_URL;
  return { base: "" };
});
vi.mock("@/test-support/gateway-arms", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/test-support/gateway-arms")>();
  return { ...real, send: (base: string, r: RawRequest) => ((seen.base = base), real.send(base, r)) };
});
const fake = createRequire(__filename)(path.resolve(__dirname, "../../../../scripts/p2/fake-providers/fake-providers.cjs")) as { FAKE: Record<string, string>; whatsappService: Record<string, unknown> };
vi.doMock("@/services/integration/whatsapp-web.service", () => fake.whatsappService);

const C = hexId(0xc0c); // Hamar Homes
const S = hexId(0xd0c); // Banadir Homes: suspended
const X = hexId(0xe0c); // Kismayo Homes: its membership has run out, so it is read-only
const person = (n: number, name: string, role: string, companyId: string | null): Actor => ({ id: hexId(0xa500 + n), name, role, companyId, email: `${name.toLowerCase()}@example.test` });
const ADMIN = person(1, "Ahmed", "ADMIN", C);
const MANAGER = person(2, "Hassan", "MANAGER", C);
const TWO_FACTOR = person(3, "Sagal", "MANAGER", C);
const NO_APP_ADMIN = person(4, "Deqa", "ADMIN", C);
const OFF = person(5, "Yusuf", "MANAGER", C); // deactivated
const GONE = person(6, "Farah", "MANAGER", C); // deleted
const SUSPENDED = person(7, "Liban", "MANAGER", S);
const EXPIRED = person(8, "Ubah", "MANAGER", X);
const OWNER = person(9, "Ilhan", "PROPERTY_OWNER", C);
const SETTING_UP = person(10, "Samira", "PROPERTY_OWNER", C);
const APP_MANAGER = person(11, "Ayaan", "MANAGER", C);
const LOCKED = person(12, "Warsame", "MANAGER", C);
const PLATFORM = person(13, "Nasra", "GLOBAL_ADMIN", null);
const NO_COMPANY = person(14, "Bashir", "MANAGER", null);
const LOGINS = [ADMIN, MANAGER, TWO_FACTOR, NO_APP_ADMIN, OFF, GONE, SUSPENDED, EXPIRED, OWNER, SETTING_UP, APP_MANAGER, LOCKED, PLATFORM, NO_COMPANY];

const PASSWORD = "Seeded-pass-1!";
const NEW_PASSWORD = "Another-pass-2!";
const KEY = (n: number) => Buffer.from(`invented-app-key-${String(n).padStart(3, "0")}`, "ascii");
const APP_KEYS: Record<string, Buffer> = { [ADMIN.id]: KEY(1), [APP_MANAGER.id]: KEY(2), [PLATFORM.id]: KEY(3) };
const PENDING_KEY = KEY(4);
const RECOVERY = "ABCDEFGHIJ".split("").map((l) => [l, l, l].map(() => l.repeat(4)).join("-"));
const appCode = (key: Buffer, at = NOW.getTime()) => codeAt(key, at);
const wrongOf = (code: string) => (code === "111111" ? "222222" : "111111");
const TOKEN = { open: "a1".repeat(32), used: "b2".repeat(32), expired: "c3".repeat(32), unknown: "d4".repeat(32) };

async function seed(app: SaveRouteApp) {
  const at = { updated_at: day("2026-11-20") };
  const { encryptSmsSecret } = await import("@/utils/sms-credentials-crypto");
  const hash = await bcrypt.hash(PASSWORD, 4);
  const PLAN = hexId(0x6341);
  await app.insert("subscription_plan", { id: PLAN, name: "Fifty logins", monthly_price: 0, setup_price: 0, max_buildings: -1, max_staff_users: 50, ...at });
  await app.insert("platform_integration_settings", { id: hexId(0x6331), ...at });
  for (const [id, name] of [[C, "Hamar Homes"], [S, "Banadir Homes"], [X, "Kismayo Homes"]]) {
    await app.insert("company", { id, name, email: `${id}@example.test`, timezone: "Africa/Mogadishu", currency: "USD", logo: "https://cdn.example.test/logo.png", is_active: id !== S, ...at });
  }
  await app.insert("company_membership", { id: X, company_id: X, plan_id: PLAN, start_date: day("2026-01-01"), end_date: day("2026-11-30"), status: "ACTIVE", ...at });
  await app.raw.$executeRawUnsafe(`UPDATE company SET current_membership_id = id WHERE id = $1`, X);
  await app.insert("company_settings", { id: C, company_id: C, email_address: "office@example.test", from_name: "Hamar Homes", resend_api_key_encrypted: encryptSmsSecret(fake.FAKE.resendKey), ...at });
  for (const [n, u] of LOGINS.entries()) {
    const key = APP_KEYS[u.id];
    await app.insert("user", {
      created_at: day(`2026-10-${String(n + 1).padStart(2, "0")}`), id: u.id, company_id: u.companyId, email: u.email, name: u.name, role: u.role, password: hash, phone: `+2526155503${String(n).padStart(2, "0")}`,
      is_active: u !== OFF, is_deleted: u === GONE, two_factor_enabled: u === TWO_FACTOR,
      ...(key && { app_secret: sealAppSecret(u.id, key), app_enabled_at: day("2026-12-01"), app_last_step: stepAt(NOW.getTime()) - 10, app_recovery_codes: RECOVERY.map(recoveryCodeHash) }),
      ...(u === SETTING_UP && { app_pending_secret: sealAppSecret(u.id, PENDING_KEY) }),
      ...(u === LOCKED && { failed_sign_ins: 5, sign_in_locked_until: new Date(NOW.getTime() + 10 * 60_000) }),
      ...at,
    });
  }
  const HODAN = hexId(0xb31);
  await app.insert("building", { id: HODAN, company_id: C, name: "Hodan Towers", ...at });
  await app.insert("staff_assignment", { id: hexId(0xb41), company_id: C, user_id: MANAGER.id, building_id: HODAN, role: "MANAGER", is_active: true, ...at });
  for (const [n, [key, who, expires, accepted]] of ([["open", MANAGER, "2026-12-12", null], ["used", MANAGER, "2026-12-12", day("2026-12-09")], ["expired", MANAGER, "2026-12-08", null]] as const).entries()) {
    await app.insert("platform_user_invitations", { id: hexId(0x6311 + n), user_id: who.id, company_id: C, email: who.email, token_hash: crypto.createHash("sha256").update(TOKEN[key], "utf8").digest("hex"), expires_at: day(expires), accepted_at: accepted, created_by_id: PLATFORM.id });
  }
}

/** The clock, the tokens signed out, the codes waiting and each login's count of password requests: none of them is in a table. */
async function reset() {
  const { passwordOtpLimiter } = await import("@/lib/route-limiters");
  for (const u of LOGINS) passwordOtpLimiter.resetKey(`user:${u.id}`);
  const { tokenBlacklist } = await import("@/lib/token-blacklist");
  const { cleanupExpiredOTPs } = await import("@/services/otpService");
  await tokenBlacklist.clear();
  vi.setSystemTime(new Date(NOW.getTime() + 2 * 86_400_000));
  await cleanupExpiredOTPs();
  vi.setSystemTime(NOW);
}

// ------------------------------------------------------------------ one request, sent as it is

type Sent = { method: string; path: string; headers?: Record<string, string>; body?: unknown };
let requests = 0;
/** One request below /api/v1. A string body goes as it is, any other as JSON. It comes from an address of its own unless it names one. */
async function ask({ method, path: to, headers, body }: Sent): Promise<RawAnswer> {
  const { send } = await import("@/test-support/gateway-arms");
  const sent = body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body);
  requests++;
  const from = { "x-forwarded-for": `10.9.${requests >> 8}.${requests & 255}` };
  return send(seen.base, { method, path: `/api/v1${to}`, headers: { ...from, ...(sent !== undefined && { "content-type": "application/json", "content-length": Buffer.byteLength(sent) }), ...headers }, body: sent });
}
const textOf = (a: RawAnswer) => a.body.toString("utf8");
const bodyOf = (a: RawAnswer) => (textOf(a) ? JSON.parse(textOf(a)) : null);
const headerOf = (a: RawAnswer, name: string) => a.headers.filter(([n]) => n.toLowerCase() === name).map(([, v]) => v);

/** Signed at NOW, whenever this file is loaded: the same claims are the same token. */
const claimsOf = (u: Actor) => ({ id: u.id, email: u.email, role: u.role, companyId: u.companyId ?? undefined, sv: 0, iat: NOW.getTime() / 1000 });
const sign = (u: Actor, more: object = {}, secret = JWT_SECRET) => jwt.sign({ ...claimsOf(u), ...more }, secret, { expiresIn: "1h" });
const enrolment = (u: Actor) => sign(u, { purpose: "app-enrolment" });
const ranOut = (u: Actor) => jwt.sign({ ...claimsOf(u), iat: NOW.getTime() / 1000 - 7200, exp: NOW.getTime() / 1000 - 1 }, JWT_SECRET);
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
const cookie = (token: string) => ({ cookie: `auth_token=${token}` });

/** Before the request that is asked: a code sent to the login, or an earlier request. What it gives is `given` in the request. */
type Before = (app: SaveRouteApp) => Promise<string | void>;
const codeSent = (u: Actor, purpose: "login" | "password_reset" = "login"): Before => async () => (await (await import("@/services/otpService")).createOTP(u.email, u.id, purpose)).otp;
const minutesOn = (n: number) => vi.setSystemTime(new Date(NOW.getTime() + n * 60_000));
const askedBefore = (r: Sent, status = 200): Before => async () => {
  const a = await ask(r);
  expect(a.status, textOf(a)).toBe(status);
};

type Case = {
  why: string;
  /** Default: the route's own. */
  method?: string;
  path?: string;
  headers?: Record<string, string>;
  body?: unknown | ((given: string) => unknown);
  before?: Before;
  /** Every table the request changes, as "+added ~changed". Not given: none. */
  writes?: Record<string, string>;
};

/** Who may not go past the sign-in check, on any route that needs it, and how each is told. */
const REFUSED = (u: Actor): Case[] => [
  { why: "nobody signed in" },
  { why: "nobody, with an empty cookie", headers: { cookie: "auth_token=" } },
  { why: "a token that has run out", headers: bearer(ranOut(u)) },
  { why: "a token that has run out, in the cookie", headers: cookie(ranOut(u)) },
  { why: "a token signed with another key", headers: bearer(sign(u, {}, "another-invented-secret-of-32-characters")) },
  { why: "a token that is not one", headers: bearer("not-a-token") },
  { why: "a bad cookie beside a good header: the cookie counts", headers: { ...cookie("not-a-token"), ...bearer(sign(u)) } },
  { why: "a token of an earlier session version", headers: bearer(sign(u, { sv: 7 })) },
  { why: "a token signed out", headers: bearer(sign(u)), before: askedBefore({ method: "POST", path: "/auth/logout", headers: bearer(sign(u)) }) },
  { why: "a deactivated login", headers: bearer(sign(OFF)) },
  { why: "a deleted login", headers: bearer(sign(GONE)) },
];
const ENROLMENT_ONLY: Case = { why: "the token that may only set up the app", headers: bearer(enrolment(NO_APP_ADMIN)) };
const HTTPS = { "x-forwarded-proto": "https" };
const REFUSAL = { audit_log: "+1" }; // the refused sign-in's own row
const WRONG_TRY = { user: "~1" }; // the login's count of wrong tries

const change = (otp: string, newPassword = NEW_PASSWORD) => ({ otp, newPassword, confirmPassword: newPassword });
/** A code for a new password sent to MANAGER, and so many wrong ones given: the code sent is what is given on. */
const wrongCodes = (n: number): Before => async (app) => {
  const otp = String(await codeSent(MANAGER, "password_reset")(app));
  for (let i = 0; i < n; i++) await askedBefore({ method: "POST", path: "/settings/password/confirm", headers: cookie(sign(MANAGER)), body: change(wrongOf(otp)) }, 401)(app);
  return otp;
};
const reuse = (currentPassword: string, newPassword = NEW_PASSWORD) => ({ currentPassword, newPassword, confirmPassword: newPassword });
const ACCEPT = { newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD };

const ROUTES: Array<{ route: string; cases: Case[] }> = [
  {
    route: "POST /auth/login",
    cases: [
      { why: "no body" },
      { why: "an empty body", body: {} },
      { why: "a body that is not JSON", body: "{not json" },
      { why: "a form's body", body: `email=${MANAGER.email}&password=${encodeURIComponent(PASSWORD)}`, headers: { "content-type": "application/x-www-form-urlencoded" }, writes: { user: "~1" } },
      { why: "a password too long", body: { email: MANAGER.email, password: "a".repeat(101) } },
      { why: "an address no login has", body: { email: "nobody@example.test", password: PASSWORD }, writes: REFUSAL },
      { why: "a wrong password", body: { email: MANAGER.email, password: "wrong" }, writes: { ...REFUSAL, ...WRONG_TRY } },
      { why: "a right password", body: { email: MANAGER.email, password: PASSWORD }, writes: { user: "~1" } },
      { why: "a right password, already signed in as somebody else", headers: cookie(sign(OWNER)), body: { email: MANAGER.email, password: PASSWORD }, writes: { user: "~1" } },
      { why: "a right password, to be remembered", body: { email: MANAGER.email, password: PASSWORD, rememberMe: true }, writes: { user: "~1" } },
      { why: "a right password, over https", headers: HTTPS, body: { email: MANAGER.email, password: PASSWORD }, writes: { user: "~1" } },
      { why: "a right password, to be remembered, over https", headers: HTTPS, body: { email: MANAGER.email, password: PASSWORD, rememberMe: true }, writes: { user: "~1" } },
      { why: "a right password, from the web app's own address", headers: { origin: "http://localhost:3000" }, body: { email: MANAGER.email, password: PASSWORD }, writes: { user: "~1" } },
      { why: "a right password, from an address the API does not know", headers: { origin: "https://elsewhere.example.test" }, body: { email: MANAGER.email, password: PASSWORD } },
      { why: "the browser's own question first", method: "OPTIONS", headers: { origin: "http://localhost:3000", "access-control-request-method": "POST", "access-control-request-headers": "content-type" } },
      { why: "an Owner's login", body: { email: OWNER.email, password: PASSWORD }, writes: { user: "~1" } },
      { why: "a deactivated login, right password", body: { email: OFF.email, password: PASSWORD }, writes: REFUSAL },
      { why: "a deactivated login, wrong password", body: { email: OFF.email, password: "wrong" }, writes: { ...REFUSAL, ...WRONG_TRY } },
      { why: "a deleted login, right password", body: { email: GONE.email, password: PASSWORD }, writes: { ...REFUSAL, ...WRONG_TRY } },
      { why: "a locked login, right password", body: { email: LOCKED.email, password: PASSWORD }, writes: REFUSAL },
      { why: "a login of a suspended Company", body: { email: SUSPENDED.email, password: PASSWORD }, writes: { user: "~1" } },
      { why: "a login of a read-only Company", body: { email: EXPIRED.email, password: PASSWORD }, writes: { user: "~1" } },
      { why: "a login of no Company", body: { email: NO_COMPANY.email, password: PASSWORD } },
      { why: "a login with a second step: a code is sent", body: { email: TWO_FACTOR.email, password: PASSWORD } },
      {
        why: "a login with a second step, a fourth code in fifteen minutes",
        body: { email: TWO_FACTOR.email, password: PASSWORD },
        before: async (app) => {
          for (let i = 0; i < 3; i++) await codeSent(TWO_FACTOR)(app);
        },
      },
      {
        why: "a login with a second step, and no way to send its code",
        body: { email: TWO_FACTOR.email, password: PASSWORD },
        before: async (app) => void (await app.raw.$executeRawUnsafe(`UPDATE company_settings SET resend_api_key_encrypted = NULL`)),
      },
      { why: "an administrator with no app: only the token that sets one up", body: { email: NO_APP_ADMIN.email, password: PASSWORD } },
      { why: "an administrator: the app's code is asked for", body: { email: ADMIN.email, password: PASSWORD } },
      { why: "an administrator with the app's code", body: { email: ADMIN.email, password: PASSWORD, appCode: appCode(APP_KEYS[ADMIN.id]) }, writes: { user: "~1" } },
      { why: "an administrator with a wrong code", body: { email: ADMIN.email, password: PASSWORD, appCode: wrongOf(appCode(APP_KEYS[ADMIN.id])) }, writes: { ...REFUSAL, ...WRONG_TRY } },
      { why: "an administrator with a code that has run out", body: { email: ADMIN.email, password: PASSWORD, appCode: appCode(APP_KEYS[ADMIN.id], NOW.getTime() - 120_000) }, writes: { ...REFUSAL, ...WRONG_TRY } },
      {
        why: "an administrator with a code used already",
        body: { email: ADMIN.email, password: PASSWORD, appCode: appCode(APP_KEYS[ADMIN.id]) },
        before: askedBefore({ method: "POST", path: "/auth/login", body: { email: ADMIN.email, password: PASSWORD, appCode: appCode(APP_KEYS[ADMIN.id]) } }),
        writes: { ...REFUSAL, ...WRONG_TRY },
      },
      { why: "an administrator with a recovery code", body: { email: ADMIN.email, password: PASSWORD, recoveryCode: RECOVERY[0] }, writes: { user: "~1" } },
      { why: "an administrator with a recovery code nobody has", body: { email: ADMIN.email, password: PASSWORD, recoveryCode: "ZZZZ-ZZZZ-ZZZZ" }, writes: { ...REFUSAL, ...WRONG_TRY } },
      { why: "platform staff with the app's code", body: { email: PLATFORM.email, password: PASSWORD, appCode: appCode(APP_KEYS[PLATFORM.id]) }, writes: { user: "~1" } },
      { why: "a trailing slash", path: "/auth/login/", body: {} },
      { why: "the path in capitals", path: "/AUTH/Login", body: {} },
      { why: "a query beside the body", path: "/auth/login?email=a@example.test", body: {} },
      { why: "asked with GET", method: "GET" },
    ],
  },
  {
    route: "POST /auth/verify-otp",
    cases: [
      { why: "no body" },
      { why: "a code of five digits", body: { email: TWO_FACTOR.email, otp: "12345" } },
      { why: "no code waiting", body: { email: TWO_FACTOR.email, otp: "123456" } },
      { why: "an address no login has", body: { email: "nobody@example.test", otp: "123456" } },
      { why: "the right code", before: codeSent(TWO_FACTOR), body: (otp: string) => ({ email: TWO_FACTOR.email, otp }), writes: { user: "~1" } },
      { why: "the right code, to be remembered", before: codeSent(TWO_FACTOR), body: (otp: string) => ({ email: TWO_FACTOR.email, otp, rememberMe: true }), writes: { user: "~1" } },
      { why: "the right code, to be remembered, over https", headers: HTTPS, before: codeSent(TWO_FACTOR), body: (otp: string) => ({ email: TWO_FACTOR.email, otp, rememberMe: true }), writes: { user: "~1" } },
      { why: "a wrong code", before: codeSent(TWO_FACTOR), body: (otp: string) => ({ email: TWO_FACTOR.email, otp: wrongOf(otp) }), writes: WRONG_TRY },
      {
        why: "a code that has run out",
        before: async (app) => {
          const otp = await codeSent(TWO_FACTOR)(app);
          minutesOn(11);
          return otp;
        },
        body: (otp: string) => ({ email: TWO_FACTOR.email, otp }),
      },
      {
        why: "a code used already",
        before: async (app) => {
          const otp = String(await codeSent(TWO_FACTOR)(app));
          await askedBefore({ method: "POST", path: "/auth/verify-otp", body: { email: TWO_FACTOR.email, otp } })(app);
          return otp;
        },
        body: (otp: string) => ({ email: TWO_FACTOR.email, otp }),
      },
      {
        why: "the right code after five wrong ones",
        before: async (app) => {
          const otp = String(await codeSent(TWO_FACTOR)(app));
          for (let i = 0; i < 5; i++) await askedBefore({ method: "POST", path: "/auth/verify-otp", body: { email: TWO_FACTOR.email, otp: wrongOf(otp) } }, 401)(app);
          return otp;
        },
        body: (otp: string) => ({ email: TWO_FACTOR.email, otp }),
      },
      { why: "the right code of a deactivated login", before: codeSent(OFF), body: (otp: string) => ({ email: OFF.email, otp }) },
      { why: "the right code of a deleted login", before: codeSent(GONE), body: (otp: string) => ({ email: GONE.email, otp }) },
      { why: "the right code of a locked login", before: codeSent(LOCKED), body: (otp: string) => ({ email: LOCKED.email, otp }) },
      { why: "the right code of a login that signs in with the app", before: codeSent(APP_MANAGER), body: (otp: string) => ({ email: APP_MANAGER.email, otp }) },
      { why: "the right code of an administrator with no app", before: codeSent(NO_APP_ADMIN), body: (otp: string) => ({ email: NO_APP_ADMIN.email, otp }) },
      { why: "the right code of a login of no Company", before: codeSent(NO_COMPANY), body: (otp: string) => ({ email: NO_COMPANY.email, otp }) },
      { why: "the right code of a login of a suspended Company", before: codeSent(SUSPENDED), body: (otp: string) => ({ email: SUSPENDED.email, otp }), writes: { user: "~1" } },
      { why: "the right code of a login of a read-only Company", before: codeSent(EXPIRED), body: (otp: string) => ({ email: EXPIRED.email, otp }), writes: { user: "~1" } },
      { why: "a code asked for a new password", before: codeSent(TWO_FACTOR, "password_reset"), body: (otp: string) => ({ email: TWO_FACTOR.email, otp }) },
    ],
  },
  {
    route: "POST /auth/logout",
    cases: [
      { why: "nobody signed in" },
      { why: "a session in the cookie", headers: cookie(sign(MANAGER)) },
      { why: "a session in the header", headers: bearer(sign(MANAGER)) },
      { why: "over https", headers: { ...cookie(sign(MANAGER)), ...HTTPS } },
      { why: "a token that has run out", headers: cookie(ranOut(MANAGER)) },
      { why: "a token that is not one", headers: cookie("not-a-token") },
      { why: "a session ended already", headers: cookie(sign(MANAGER)), before: askedBefore({ method: "POST", path: "/auth/logout", headers: cookie(sign(MANAGER)) }) },
      { why: "the token that may only set up the app", headers: bearer(enrolment(NO_APP_ADMIN)) },
      { why: "a deactivated login", headers: cookie(sign(OFF)) },
      { why: "a body that is not JSON", body: "{not json", headers: cookie(sign(MANAGER)) },
    ],
  },
  {
    route: "POST /auth/refresh",
    cases: [
      ...REFUSED(MANAGER),
      ENROLMENT_ONLY,
      { why: "a session in the cookie", headers: cookie(sign(MANAGER)) },
      { why: "a session in the header, over https", headers: { ...bearer(sign(MANAGER)), ...HTTPS } },
      { why: "a token refreshed already", headers: cookie(sign(MANAGER)), before: askedBefore({ method: "POST", path: "/auth/refresh", headers: cookie(sign(MANAGER)) }) },
      { why: "platform staff", headers: cookie(sign(PLATFORM)) },
      { why: "a login of a suspended Company", headers: cookie(sign(SUSPENDED)) },
      { why: "a login of a read-only Company", headers: cookie(sign(EXPIRED)) },
    ],
  },
  {
    route: "GET /auth/profile",
    cases: [
      ...REFUSED(MANAGER),
      ENROLMENT_ONLY,
      { why: "a manager, with the Buildings of theirs", headers: cookie(sign(MANAGER)) },
      { why: "an administrator, by the header", headers: bearer(sign(ADMIN)) },
      { why: "platform staff", headers: cookie(sign(PLATFORM)) },
      { why: "an Owner", headers: cookie(sign(OWNER)) },
      { why: "a login of a suspended Company", headers: cookie(sign(SUSPENDED)) },
      { why: "a login of a read-only Company", headers: cookie(sign(EXPIRED)) },
      { why: "another login named in the query changes nothing", path: `/auth/profile?userId=${ADMIN.id}`, headers: cookie(sign(MANAGER)) },
      { why: "from the web app's own address", headers: { ...cookie(sign(MANAGER)), origin: "http://localhost:3000" } },
      { why: "HEAD", method: "HEAD", headers: cookie(sign(MANAGER)) },
      { why: "HEAD, nobody signed in", method: "HEAD" },
      { why: "a trailing slash", path: "/auth/profile/", headers: cookie(sign(MANAGER)) },
      { why: "a trailing slash, nobody signed in", path: "/auth/profile/" },
      { why: "the path in capitals, nobody signed in", path: "/AUTH/PROFILE" },
      { why: "asked with POST", method: "POST", headers: cookie(sign(MANAGER)), body: {} },
    ],
  },
  {
    route: "GET /auth/check",
    cases: [
      ...REFUSED(MANAGER),
      ENROLMENT_ONLY,
      { why: "a manager", headers: cookie(sign(MANAGER)) },
      { why: "platform staff, by the header", headers: bearer(sign(PLATFORM)) },
      { why: "a login of a suspended Company", headers: cookie(sign(SUSPENDED)) },
      { why: "HEAD", method: "HEAD", headers: cookie(sign(MANAGER)) },
      { why: "a trailing slash", path: "/auth/check/", headers: cookie(sign(MANAGER)) },
    ],
  },
  {
    route: "GET /auth/app",
    cases: [
      ...REFUSED(MANAGER),
      { ...ENROLMENT_ONLY },
      { why: "a login with no app", headers: cookie(sign(MANAGER)) },
      { why: "a login setting one up", headers: cookie(sign(SETTING_UP)) },
      { why: "an administrator with the app on", headers: cookie(sign(ADMIN)) },
      { why: "a token with another purpose", headers: bearer(sign(MANAGER, { purpose: "something-else" })) },
      { why: "HEAD, nobody signed in", method: "HEAD" },
      { why: "a trailing slash, nobody signed in", path: "/auth/app/" },
    ],
  },
  {
    route: "POST /auth/app/start",
    cases: [
      ...REFUSED(MANAGER),
      { ...ENROLMENT_ONLY, writes: { user: "~1" } },
      { why: "a login with no app", headers: cookie(sign(MANAGER)), writes: { user: "~1" } },
      { why: "a login whose app is on", headers: cookie(sign(APP_MANAGER)) },
      { why: "a login of a read-only Company", headers: cookie(sign(EXPIRED)), writes: { user: "~1" } },
      { why: "a token with another purpose", headers: bearer(sign(MANAGER, { purpose: "something-else" })) },
    ],
  },
  {
    route: "POST /auth/app/confirm",
    cases: [
      ...REFUSED(MANAGER),
      { ...ENROLMENT_ONLY, why: "the token that may only set up the app, before it is started", body: { code: "123456" } },
      {
        why: "the token that may only set up the app: the right code signs in",
        headers: { ...bearer(enrolment(NO_APP_ADMIN)), ...HTTPS },
        before: async (app) => void (await app.raw.$executeRawUnsafe(`UPDATE "user" SET app_pending_secret = $2 WHERE id = $1`, NO_APP_ADMIN.id, sealAppSecret(NO_APP_ADMIN.id, PENDING_KEY))),
        body: { code: appCode(PENDING_KEY) },
        writes: { user: "~1", audit_log: "+1" },
      },
      { why: "a session: the right code turns it on", headers: cookie(sign(SETTING_UP)), body: { code: appCode(PENDING_KEY) }, writes: { user: "~1", audit_log: "+1" } },
      { why: "a wrong code", headers: cookie(sign(SETTING_UP)), body: { code: wrongOf(appCode(PENDING_KEY)) }, writes: WRONG_TRY },
      { why: "a code of five digits", headers: cookie(sign(SETTING_UP)), body: { code: "12345" } },
      { why: "no code", headers: cookie(sign(SETTING_UP)), body: {} },
      { why: "nothing started", headers: cookie(sign(MANAGER)), body: { code: "123456" } },
      { why: "a login whose app is on", headers: cookie(sign(APP_MANAGER)), body: { code: "123456" } },
      { why: "a locked login", headers: cookie(sign(LOCKED)), before: async (app) => void (await app.raw.$executeRawUnsafe(`UPDATE "user" SET app_pending_secret = $2 WHERE id = $1`, LOCKED.id, sealAppSecret(LOCKED.id, PENDING_KEY))), body: { code: appCode(PENDING_KEY) } },
    ],
  },
  {
    route: "POST /auth/app/off",
    cases: [
      ...REFUSED(MANAGER),
      ENROLMENT_ONLY,
      { why: "the right code", headers: cookie(sign(APP_MANAGER)), body: { code: appCode(APP_KEYS[APP_MANAGER.id]) }, writes: { user: "~1", audit_log: "+1" } },
      { why: "a recovery code", headers: cookie(sign(APP_MANAGER)), body: { recoveryCode: RECOVERY[1] }, writes: { user: "~1", audit_log: "+1" } },
      { why: "a wrong code", headers: cookie(sign(APP_MANAGER)), body: { code: wrongOf(appCode(APP_KEYS[APP_MANAGER.id])) }, writes: WRONG_TRY },
      { why: "a recovery code nobody has", headers: cookie(sign(APP_MANAGER)), body: { recoveryCode: "ZZZZ-ZZZZ-ZZZZ" }, writes: WRONG_TRY },
      { why: "no code", headers: cookie(sign(APP_MANAGER)), body: {} },
      { why: "an administrator", headers: cookie(sign(ADMIN)), body: { code: appCode(APP_KEYS[ADMIN.id]) } },
      { why: "a login with no app", headers: cookie(sign(MANAGER)), body: { code: "123456" } },
    ],
  },
  {
    route: "GET /auth/invitation/:token",
    cases: [
      { why: "an open invitation", path: `/auth/invitation/${TOKEN.open}` },
      { why: "an open invitation, somebody signed in", path: `/auth/invitation/${TOKEN.open}`, headers: cookie(sign(OWNER)) },
      { why: "one used already", path: `/auth/invitation/${TOKEN.used}` },
      { why: "one that has run out", path: `/auth/invitation/${TOKEN.expired}` },
      { why: "one nobody was given", path: `/auth/invitation/${TOKEN.unknown}` },
      { why: "a token that is not one", path: "/auth/invitation/not-a-token" },
      { why: "a token that cannot be decoded", path: "/auth/invitation/%E0%A4%A" },
      { why: "a token that cannot be decoded, asked with DELETE", method: "DELETE", path: "/auth/invitation/%E0%A4%A" },
      { why: "no token", path: "/auth/invitation/" },
      { why: "HEAD", method: "HEAD", path: `/auth/invitation/${TOKEN.open}` },
      { why: "a trailing slash", path: `/auth/invitation/${TOKEN.open}/` },
      { why: "asked with POST", method: "POST", path: `/auth/invitation/${TOKEN.open}`, body: ACCEPT },
    ],
  },
  {
    route: "POST /auth/invitation/:token/accept",
    cases: [
      { why: "an open invitation", path: `/auth/invitation/${TOKEN.open}/accept`, body: ACCEPT, writes: { user: "~1", platform_user_invitations: "~1" } },
      { why: "accepted already", path: `/auth/invitation/${TOKEN.open}/accept`, body: ACCEPT, before: askedBefore({ method: "POST", path: `/auth/invitation/${TOKEN.open}/accept`, body: ACCEPT }) },
      { why: "one used already", path: `/auth/invitation/${TOKEN.used}/accept`, body: ACCEPT },
      { why: "one that has run out", path: `/auth/invitation/${TOKEN.expired}/accept`, body: ACCEPT },
      { why: "one nobody was given", path: `/auth/invitation/${TOKEN.unknown}/accept`, body: ACCEPT },
      { why: "a token that is not one", path: "/auth/invitation/not-a-token/accept", body: ACCEPT },
      { why: "a token that cannot be decoded", path: "/auth/invitation/%E0%A4%A/accept", body: ACCEPT },
      { why: "a password the rules refuse", path: `/auth/invitation/${TOKEN.open}/accept`, body: { newPassword: "short", confirmPassword: "short" } },
      { why: "two passwords that differ", path: `/auth/invitation/${TOKEN.open}/accept`, body: { ...ACCEPT, confirmPassword: "Third-pass-3!" } },
      { why: "no body", path: `/auth/invitation/${TOKEN.open}/accept` },
      { why: "asked with GET", method: "GET", path: `/auth/invitation/${TOKEN.open}/accept` },
    ],
  },
  {
    route: "POST /settings/reset-password",
    cases: [
      ...REFUSED(MANAGER),
      ENROLMENT_ONLY,
      { why: "the right password", headers: cookie(sign(MANAGER)), body: reuse(PASSWORD), writes: { user: "~1", audit_log: "+1" } },
      { why: "a wrong password", headers: cookie(sign(MANAGER)), body: reuse("wrong"), writes: WRONG_TRY },
      { why: "a password the rules refuse", headers: cookie(sign(MANAGER)), body: reuse(PASSWORD, "short") },
      { why: "no body", headers: cookie(sign(MANAGER)) },
      { why: "a locked login", headers: cookie(sign(LOCKED)), body: reuse(PASSWORD) },
      { why: "a login of a suspended Company", headers: cookie(sign(SUSPENDED)), body: reuse(PASSWORD), writes: { user: "~1", audit_log: "+1" } },
      { why: "a login of a read-only Company", headers: cookie(sign(EXPIRED)), body: reuse(PASSWORD), writes: { user: "~1", audit_log: "+1" } },
      { why: "asked with GET", method: "GET", headers: cookie(sign(MANAGER)) },
      { why: "asked with GET, nobody signed in", method: "GET" },
      { why: "a trailing slash, nobody signed in", path: "/settings/reset-password/" },
    ],
  },
  {
    route: "POST /settings/password/request-otp",
    cases: [
      ...REFUSED(MANAGER),
      ENROLMENT_ONLY,
      { why: "a code is sent", headers: cookie(sign(MANAGER)) },
      { why: "no way to send it", headers: cookie(sign(EXPIRED)) },
      { why: "a locked login", headers: cookie(sign(LOCKED)) },
      {
        why: "a fourth code in fifteen minutes",
        headers: cookie(sign(MANAGER)),
        before: async (app) => {
          for (let i = 0; i < 3; i++) await codeSent(MANAGER, "password_reset")(app);
        },
      },
    ],
  },
  {
    route: "POST /settings/password/confirm",
    cases: [
      ...REFUSED(MANAGER),
      ENROLMENT_ONLY,
      { why: "the right code", headers: cookie(sign(MANAGER)), before: codeSent(MANAGER, "password_reset"), body: (otp: string) => change(otp), writes: { user: "~1", audit_log: "+1" } },
      { why: "no body", headers: cookie(sign(MANAGER)) },
      { why: "a body that is not JSON", headers: cookie(sign(MANAGER)), body: "{not json" },
      { why: "a code of five digits", headers: cookie(sign(MANAGER)), body: change("12345") },
      { why: "a password the rules refuse", headers: cookie(sign(MANAGER)), before: codeSent(MANAGER, "password_reset"), body: (otp: string) => change(otp, "short") },
      { why: "two passwords that differ", headers: cookie(sign(MANAGER)), before: codeSent(MANAGER, "password_reset"), body: (otp: string) => ({ ...change(otp), confirmPassword: "Third-pass-3!" }) },
      { why: "no code waiting", headers: cookie(sign(MANAGER)), body: change("123456"), writes: WRONG_TRY },
      { why: "a wrong code", headers: cookie(sign(MANAGER)), before: codeSent(MANAGER, "password_reset"), body: (otp: string) => change(wrongOf(otp)), writes: WRONG_TRY },
      {
        why: "a code that has run out",
        headers: cookie(sign(MANAGER)),
        before: async (app) => {
          const otp = await codeSent(MANAGER, "password_reset")(app);
          minutesOn(11);
          return otp;
        },
        body: (otp: string) => change(otp),
        writes: WRONG_TRY,
      },
      {
        why: "a code used already, signed in again",
        headers: cookie(sign(MANAGER, { sv: 1 })),
        before: async (app) => {
          const otp = String(await codeSent(MANAGER, "password_reset")(app));
          await askedBefore({ method: "POST", path: "/settings/password/confirm", headers: cookie(sign(MANAGER)), body: change(otp) })(app);
          return otp;
        },
        body: (otp: string) => change(otp, "Third-pass-3!"),
        writes: WRONG_TRY,
      },
      { why: "a code sent to sign in", headers: cookie(sign(MANAGER)), before: codeSent(MANAGER), body: (otp: string) => change(otp), writes: WRONG_TRY },
      { why: "another login's code", headers: cookie(sign(MANAGER)), before: codeSent(OWNER, "password_reset"), body: (otp: string) => change(otp), writes: WRONG_TRY },
      { why: "the password it has", headers: cookie(sign(MANAGER)), before: codeSent(MANAGER, "password_reset"), body: (otp: string) => change(otp, PASSWORD), writes: WRONG_TRY },
      { why: "the fifth wrong code", headers: cookie(sign(MANAGER)), before: wrongCodes(4), body: (otp: string) => change(wrongOf(otp)), writes: WRONG_TRY },
      { why: "the right code after four wrong ones", headers: cookie(sign(MANAGER)), before: wrongCodes(4), body: (otp: string) => change(otp), writes: { user: "~1", audit_log: "+1" } },
      { why: "the right code after five wrong ones", headers: cookie(sign(MANAGER)), before: wrongCodes(5), body: (otp: string) => change(otp) },
      { why: "a locked login, the right code", headers: cookie(sign(LOCKED)), before: codeSent(LOCKED, "password_reset"), body: (otp: string) => change(otp) },
      { why: "a locked login, the password it has", headers: cookie(sign(LOCKED)), before: codeSent(LOCKED, "password_reset"), body: (otp: string) => change(otp, PASSWORD) },
      { why: "the right code, by the header, over https, from the web app's own address", headers: { ...bearer(sign(OWNER)), ...HTTPS, origin: "http://localhost:3000" }, before: codeSent(OWNER, "password_reset"), body: (otp: string) => change(otp), writes: { user: "~1", audit_log: "+1" } },
      { why: "platform staff, the right code", headers: cookie(sign(PLATFORM)), before: codeSent(PLATFORM, "password_reset"), body: (otp: string) => change(otp), writes: { user: "~1", audit_log: "+1" } },
      { why: "a login of a suspended Company, the right code", headers: cookie(sign(SUSPENDED)), before: codeSent(SUSPENDED, "password_reset"), body: (otp: string) => change(otp), writes: { user: "~1", audit_log: "+1" } },
      { why: "a login of a read-only Company, the right code", headers: cookie(sign(EXPIRED)), before: codeSent(EXPIRED, "password_reset"), body: (otp: string) => change(otp), writes: { user: "~1", audit_log: "+1" } },
      { why: "asked with GET", method: "GET", headers: cookie(sign(MANAGER)) },
      { why: "asked with GET, nobody signed in", method: "GET" },
      { why: "a trailing slash", path: "/settings/password/confirm/", headers: cookie(sign(MANAGER)) },
      { why: "a trailing slash, nobody signed in", path: "/settings/password/confirm/" },
      { why: "the path in capitals", path: "/SETTINGS/Password/Confirm", headers: cookie(sign(MANAGER)) },
    ],
  },
  {
    route: "GET /settings/no-such-page",
    cases: [{ why: "nobody signed in" }, { why: "signed in", headers: cookie(sign(MANAGER)) }, { why: "the mount itself, nobody signed in", path: "/settings" }],
  },
  { route: "GET /auth/no-such-page", cases: [{ why: "nobody signed in" }, { why: "signed in", headers: cookie(sign(MANAGER)) }] },
];

// ------------------------------------------------------------------ what is recorded

const RECORDING = path.join(__dirname, "__recordings__", "sign-in-answers.json");
type Recorded = { status: string; headers: string[]; body: unknown };
/** `always`: the headers every answer begins with (helmet's), kept once. */
type Recording = { always: string[]; answers: Record<string, Recorded> };
const recorded: Recording = fs.existsSync(RECORDING) ? JSON.parse(fs.readFileSync(RECORDING, "utf8")) : { always: [], answers: {} };
const taken: Recording = { always: [], answers: {} };
const since = realNow();

/** The answer with its secrets and what the real clock wrote named instead: the same secret has the same name in a header and in the body. */
function recordable(a: RawAnswer): Recorded {
  const names = new Map<string, string>();
  const name = (kind: string) => (secret: string) => {
    if (!names.has(secret)) names.set(secret, `<${kind} ${[...names.values()].filter((n) => n.startsWith(`<${kind} `)).length + 1}>`);
    return names.get(secret)!;
  };
  const mask = (text: string) =>
    text
      .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, name("token"))
      .replace(/\b[A-Z2-7]{4}(?:-[A-Z2-7]{4}){2}\b/g, name("recovery code"))
      .replace(/\b[A-Z2-7]{32}\b/g, name("app key"))
      .replace(/\b[0-9a-f]{64}\b/g, name("invitation token"))
      .replace(/\b\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z\b/g, (at) => (Date.parse(at) >= since - 60_000 && Date.parse(at) <= realNow() + 60_000 ? "<the real clock>" : at));
  const text = textOf(a);
  // Nothing of a stored secret, whatever the route: a password's hash, a sealed app secret, a seeded app's key.
  for (const stored of [/\$2[aby]\$/, /v1:[A-Za-z0-9+/]{40,}/, ...[...Object.values(APP_KEYS), PENDING_KEY].map((k) => new RegExp(base32Encode(k)))]) expect(text).not.toMatch(stored);
  const masked = mask(text);
  const headers = a.headers.map(([n, v]) => `${n}: ${n.toLowerCase() === "etag" && masked !== text ? "<of the body>" : mask(v)}`);
  return { status: `${a.status} ${a.statusMessage}`, headers, body: /^\s*[[{]/.test(masked) ? JSON.parse(masked) : masked };
}
/** The recording holds the headers every answer begins with once; an answer that does not begin with them has all of its own. */
const withoutAlways = (r: Recorded, always: string[]): Recorded => (always.length && always.every((h, i) => r.headers[i] === h) ? { ...r, headers: ["...", ...r.headers.slice(always.length)] } : r);

const counted = (changes: Changes) =>
  Object.fromEntries(Object.entries(changes).map(([t, c]) => [t, [c.added.length && `+${c.added.length}`, c.changed.length && `~${c.changed.length}`, c.removed.length && `-${c.removed.length}`].filter(Boolean).join(" ")]));

type Also = { title: string; run(app: SaveRouteApp): Promise<void> };
const answers: Also[] = ROUTES.map(({ route, cases }) => ({
  title: `${route}: every answer is Express's, and the tables hold what is named`,
  async run(app) {
    const restore = (app as unknown as { restore(): Promise<void> }).restore;
    for (const c of cases) {
      const key = `${route} | ${c.why}`;
      await restore();
      const given = String((await c.before?.(app)) ?? "");
      const before = await app.rows();
      const [method, to] = route.split(" ");
      const answer = await ask({ method: c.method ?? method, path: c.path ?? to, headers: c.headers, body: typeof c.body === "function" ? c.body(given) : c.body });
      const changed = counted(changesOf(before, await app.rows()));
      const got = recordable(answer);
      if (RECORDING_READS) {
        if (!taken.always.length) taken.always = got.headers.slice(0, got.headers.findIndex((h) => h.startsWith("Vary:")));
        expect(taken.answers, key).not.toHaveProperty([key]);
        taken.answers[key] = withoutAlways(got, taken.always);
      } else expect(withoutAlways(got, recorded.always), key).toEqual(recorded.answers[key] ?? "not recorded: record it on Express first");
      expect(changed, `${key}: the tables it changed`).toEqual(c.writes ?? {});
    }
  },
}));
const recordingIsWhole: Also = {
  title: "the recording holds exactly the answers asked for",
  async run() {
    if (RECORDING_READS) return fs.writeFileSync(RECORDING, `${JSON.stringify(taken, null, 2)}\n`);
    expect(Object.keys(recorded.answers).sort()).toEqual(ROUTES.flatMap(({ route, cases }) => cases.map((c) => `${route} | ${c.why}`)).sort());
  },
};

// ------------------------------------------------------------------ the limits, and the request log

const rateHeaders = (a: RawAnswer) => a.headers.filter(([n]) => /^(x-)?ratelimit|^retry-after/i.test(n)).map(([n, v]) => `${n}: ${v}`);
const from = (address: string) => ({ "x-forwarded-for": address });
const several = [
  {
    title: "refused sign-ins, codes and invitations are counted together, fifty for one address; those that succeed are not; the next of any of them is answered 429",
    async run() {
      const A = "203.0.113.7";
      const right = (address = A): Sent => ({ method: "POST", path: "/auth/login", headers: from(address), body: { email: MANAGER.email, password: PASSWORD } });
      const refused: Array<[Sent, number]> = [
        [{ method: "POST", path: "/auth/login", headers: from(A), body: {} }, 400],
        [{ method: "POST", path: "/auth/verify-otp", headers: from(A), body: { email: MANAGER.email, otp: "123456" } }, 401],
        [{ method: "GET", path: `/auth/invitation/${TOKEN.unknown}`, headers: from(A) }, 404],
        [{ method: "POST", path: `/auth/invitation/${TOKEN.used}/accept`, headers: from(A), body: ACCEPT }, 410],
      ];
      const left = (a: RawAnswer) => headerOf(a, "ratelimit-remaining").at(-1);
      // Each success is told of one try fewer, and gives it back: the next is told the same.
      for (let i = 0; i < 3; i++) {
        const a = await ask(right());
        expect([a.status, left(a)]).toEqual([200, "49"]);
      }
      const open = await ask({ method: "GET", path: `/auth/invitation/${TOKEN.open}`, headers: from(A) });
      expect([open.status, left(open)]).toEqual([200, "49"]);
      for (let i = 0; i < 50; i++) {
        const [request, status] = refused[i % refused.length];
        const a = await ask(request);
        expect([a.status, left(a)], `refused try ${i + 1}: ${request.path}`).toEqual([status, String(49 - i)]);
      }
      const told = {
        success: false,
        error: "Too many authentication attempts. Please try again later.",
        code: "RATE_LIMIT_EXCEEDED",
        retryAfter: 900,
        retryAfterFormatted: "15 minutes",
        maxAttempts: 50,
        windowMinutes: 15,
      };
      for (const request of [...refused.map(([r]) => r), right()]) {
        const a = await ask(request);
        expect([a.status, bodyOf(a), rateHeaders(a), headerOf(a, "set-cookie")], request.path).toEqual([
          429,
          told,
          ["RateLimit-Policy: 50;w=900", "RateLimit-Limit: 50", "RateLimit-Remaining: 0", "RateLimit-Reset: 900", "Retry-After: 900"],
          [],
        ]);
      }
      // Nobody else is stopped, and neither are the routes that are not behind this limit.
      expect((await ask(right("203.0.113.8"))).status).toBe(200);
      expect((await ask({ method: "POST", path: "/auth/logout", headers: from(A) })).status).toBe(200);
      expect((await ask({ method: "GET", path: "/auth/check", headers: from(A) })).status).toBe(200);
      expect((await ask({ method: "GET", path: "/auth/profile", headers: { ...from(A), ...cookie(sign(MANAGER)) } })).status).toBe(200);
    },
  },
  {
    title: "the three password routes share twenty requests for one login, refused or not and whatever address it asks from; another login at the same address is still served; nobody signed in is refused before the count; a locked login is counted, then answered 423",
    async run() {
      const A = "203.0.113.17";
      const signedIn = { ...from(A), ...cookie(sign(MANAGER)) };
      const elsewhere = { ...from("203.0.113.18"), ...cookie(sign(MANAGER)) };
      const left = (a: RawAnswer) => headerOf(a, "ratelimit-remaining").at(-1);
      const routes = ["/settings/reset-password", "/settings/password/request-otp", "/settings/password/confirm"];
      const post = (to: string, headers: Record<string, string> = signedIn) => ask({ method: "POST", path: to, headers, body: {} });
      for (const to of routes) expect((await post(to, from(A))).status).toBe(401);
      for (let i = 0; i < 20; i++) {
        const a = await post(routes[i % 3], i % 4 === 3 ? elsewhere : signedIn);
        // A fourth code is refused with 429 too, by the code's own rule: what tells the two apart is what the answer says.
        expect(String(bodyOf(a).error), `request ${i + 1}`).not.toContain("Too many password requests");
        expect(left(a), `request ${i + 1}`).toBe(String(19 - i));
      }
      for (const [to, at] of routes.flatMap((r) => [[r, signedIn], [r, elsewhere]] as const)) {
        const a = await post(to, at);
        expect([a.status, bodyOf(a), rateHeaders(a)], to).toEqual([
          429,
          { success: false, error: "Too many password requests. Please try again later.", code: "RATE_LIMIT_EXCEEDED" },
          ["RateLimit-Policy: 20;w=900", "RateLimit-Limit: 20", "RateLimit-Remaining: 0", "RateLimit-Reset: 900", "Retry-After: 900"],
        ]);
        expect((await post(to, from(A))).status, "nobody signed in").toBe(401);
      }
      const other = await post(routes[0], { ...from(A), ...cookie(sign(OWNER)) });
      expect([other.status, left(other)]).toEqual([400, "19"]);
      for (const n of [19, 18]) {
        const a = await ask({ method: "POST", path: routes[0], headers: { ...from(A), ...cookie(sign(LOCKED)) }, body: reuse(PASSWORD) });
        expect([a.status, bodyOf(a).code, left(a)]).toEqual([423, "LOGIN_LOCKED", String(n)]);
      }
    },
  },
  {
    title: "the profile: three hundred for one login, whatever address it asks from, and the next is answered 429; another login at the same address is still served; nobody signed in is refused before the count",
    async run() {
      // Two logins no recorded answer of the profile is asked as: their counts begin here. The general limit believes the
      // visitor's address passed on by this machine, so each request has its own there; the profile's own limit reads neither.
      const [WEB, ELSEWHERE_ADDRESS] = ["127.0.0.1", "203.0.113.37"];
      let visitor = 0;
      const profile = (who: Actor | null, address = WEB) =>
        ask({ method: "GET", path: "/auth/profile", headers: { "x-forwarded-for": address, ...(address === WEB && { "x-visitor-address": `203.0.${114 + (visitor >> 8)}.${visitor++ & 255}` }), ...(who && cookie(sign(who))) } });
      const left = (a: RawAnswer) => [a.status, headerOf(a, "x-ratelimit-limit"), headerOf(a, "x-ratelimit-remaining")];

      expect((await profile(null)).status).toBe(401);
      // Two logins at one address: each has a count of its own.
      expect(left(await profile(APP_MANAGER))).toEqual([200, ["300"], ["299"]]);
      expect(left(await profile(TWO_FACTOR))).toEqual([200, ["300"], ["299"]]);
      // One login at two addresses: one count.
      expect(left(await profile(APP_MANAGER, ELSEWHERE_ADDRESS))).toEqual([200, ["300"], ["298"]]);
      for (let i = 3; i <= 300; i++) expect(left(await profile(APP_MANAGER)), `request ${i}`).toEqual([200, ["300"], [String(300 - i)]]);

      for (const address of [WEB, ELSEWHERE_ADDRESS]) {
        const a = await profile(APP_MANAGER, address);
        expect([a.status, bodyOf(a)], address).toEqual([429, { success: false, error: "Too many requests. Please try again later.", code: "RATE_LIMIT_EXCEEDED" }]);
        expect(rateHeaders(a).filter((h) => /^(x-|retry)/i.test(h)), address).toEqual(["X-RateLimit-Limit: 300", "X-RateLimit-Remaining: 0", `X-RateLimit-Reset: ${NOW.getTime() / 1000 + 900}`, "Retry-After: 900"]);
      }
      expect(left(await profile(TWO_FACTOR))).toEqual([200, ["300"], ["298"]]);
      expect((await profile(null)).status).toBe(401);
    },
  },
  {
    title: "the general limit counts each request of these routes once",
    async run() {
      let n = 0;
      for (const [method, to] of [["GET", "/auth/check"], ["HEAD", "/auth/check"], ["GET", "/auth/app"], ["HEAD", "/auth/app"], ["POST", "/auth/app/start"], ["POST", "/auth/app/confirm"], ["POST", "/auth/app/off"], ["POST", "/auth/logout"], ["POST", "/auth/refresh"], ["POST", "/settings/reset-password"], ["POST", "/settings/password/confirm"]] as const) {
        const a = await ask({ method, path: to, headers: from("203.0.113.27") });
        expect(headerOf(a, "ratelimit-remaining"), `${method} ${to}`).toEqual([String(99 - n++)]);
      }
    },
  },
  {
    title: "neither the request log nor the log of an error holds an invitation's token, a password or a sign-in's token",
    async run() {
      const written: string[] = [];
      const kept = (...parts: unknown[]) => void written.push(parts.map((p) => (typeof p === "string" ? p : JSON.stringify(p))).join(" "));
      const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(kept));
      const out = vi.spyOn(process.stdout, "write").mockImplementation(((text: string | Uint8Array) => (kept(String(text)), true)) as never);
      vi.stubEnv("ENABLE_API_LOGGING", "true");
      try {
        // An address that cannot be decoded: the log holds no part of it.
        await ask({ method: "GET", path: "/auth/invitation/half-a-token%E0%A4%A" });
        await ask({ method: "POST", path: "/auth/invitation/half-a-token%E0%A4%A/accept", body: ACCEPT });
        // The rest as in development, where the log says the most: the headers, and the body sent and answered.
        vi.stubEnv("NODE_ENV", "development");
        await ask({ method: "GET", path: `/auth/invitation/${TOKEN.open}` });
        await ask({ method: "GET", path: `/auth/invitation/${TOKEN.unknown}/` });
        await ask({ method: "POST", path: `/auth/invitation/${TOKEN.used}/accept`, body: ACCEPT });
        await ask({ method: "POST", path: "/auth/login", body: { email: MANAGER.email, password: PASSWORD } });
        await ask({ method: "GET", path: "/auth/profile", headers: { ...cookie(sign(MANAGER)), ...bearer(sign(MANAGER)) } });
      } finally {
        out.mockRestore();
        for (const s of spies) s.mockRestore();
        vi.stubEnv("ENABLE_API_LOGGING", "");
        vi.stubEnv("NODE_ENV", "test");
      }
      const log = written.join("\n");
      for (const secret of [...Object.values(TOKEN), "half-a-token", NEW_PASSWORD, PASSWORD]) expect(log).not.toContain(secret);
      expect(log).not.toMatch(/eyJ[\w-]+\./);
      expect(log).toContain("[API Request] GET /api/v1/auth/invitation/[redacted]");
      expect(log).toContain("[API Response] POST /api/v1/auth/invitation/[redacted]/accept 410");
      expect(log).toContain("[API Response] POST /api/v1/auth/login 200");
      expect(log).toContain("Failed to decode param");
    },
  },
] satisfies Also[];

const ELSEWHERE = "what it saves and refuses is proved in auth-users-save-routes and platform-save-routes; here its whole answer, in `also`";
proveSaveRoutes({
  name: "sign_in",
  group: /^\w+ \/api\/v1\/(auth|settings)\//,
  mounts: {},
  seed,
  reset,
  cases: [],
  also: [...answers, recordingIsWhole, ...several].map(({ title, run }: Also) => ({
    title,
    async run(app) {
      // The harness's own request, once: it shows where the app is served, whichever test runs first.
      if (!seen.base) await app.request(null, "GET", "/auth/check");
      await run(app);
    },
  })),
  named: Object.fromEntries(
    ["auth/login", "auth/verify-otp", "auth/logout", "auth/refresh", "auth/app/start", "auth/app/confirm", "auth/app/off", "auth/invitation/:token/accept", "settings/reset-password", "settings/password/request-otp", "settings/password/confirm"].map((r) => [`POST /api/v1/${r}`, ELSEWHERE]),
  ),
});
