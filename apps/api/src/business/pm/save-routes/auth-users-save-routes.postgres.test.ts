/**
 * THE SAVE ROUTES OF SIGN-IN, USERS AND MESSAGES STILL ON EXPRESS, ON A REAL POSTGRESQL: signing in and out, the
 * Company's users (on the admin and manager mounts, and by Building), platform staff's own logins, module access, the
 * alarms, the automation run and its settings, the messages a Company sends, and the platform's e-mail, SMS and WhatsApp
 * settings. Three routes are named and proved by their refusals in `also`: the two invitation routes (a login invited,
 * and the link by which it sets its own password) and the admin chat query.
 *
 * What each case proves, and how, is in src/test-support/pg-save-routes.ts. A case is written once and runs on every
 * mount that serves it. Who is refused, on each mount:
 *   admin    another Company's admin, a manager, a Tenant's login, an Owner's login, nobody signed in;
 *   manager  another Company's manager, a manager of another Building, an admin, a Tenant's login, an Owner's login,
 *            nobody signed in;
 *   global   a Company's admin, a Tenant's login, an Owner's login, nobody signed in;
 *   auth     sign-in, the one-time code and sign-out are open by design (sign-out with no token answers 200 and changes
 *            nothing, proved in `also`); refresh refuses nobody signed in and a token the app did not sign.
 * Each route's own refusals follow. Every answer the app gives here (each case's, refusal's, stranger's, `also` entry's
 * and race's) is read for a password hash, an invitation token or its hash, every one-time code the app issued, and the
 * stand-in providers' secrets: none may appear. What the app keeps in its own process (revoked tokens, one-time codes)
 * is put back before every test. After the cases, `also` proves what takes more than one request, and each write two
 * requests can make at once, run ten times.
 *
 * Nothing leaves the machine: e-mail and SMS go to scripts/p2/fake-providers, and so does the WhatsApp session (its
 * in-memory stand-in replaces the session service below). What they were handed is `app.sent`.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (CI's gate job sets it; scripts/suite-shards.js registers
 * this file in POSTGRES_SUITES, so a skip fails the gate). It makes and drops its own schema in it.
 */
import crypto from "node:crypto";
import path from "node:path";
import { createRequire } from "node:module";
import axios from "axios";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { expect, vi } from "vitest";
import { hexId } from "@/test-support/pg-race";
import type { ReadAsk, ReadRouteCase } from "@/test-support/pg-read-routes";
import { SIGN_IN_REFUSED } from "@/lib/sign-in-lock";
import { changesOf, day, JWT_SECRET, NOW, proveSaveRoutes, said, type Actor, type Answer, type Changes, type SaveRouteApp, type SaveRouteCase } from "@/test-support/pg-save-routes";
import { base32Decode, base32Encode, codeAt, stepAt } from "@/platform/authenticator-app/app-code";
import { recoveryCodeHash, sealAppSecret } from "@/platform/authenticator-app/app-secret-crypto";

// src/lib/config.ts reads it once, as it loads. The provider is never called: the one test that asks it gives its answers.
vi.hoisted(() => {
  process.env.GEMINI_API_KEY = "an-invented-key-for-tests";
});

// The WhatsApp session is the providers' stand-in: no browser starts, and what it sends is in `app.sent`.
const fake = createRequire(__filename)(path.resolve(__dirname, "../../../../scripts/p2/fake-providers/fake-providers.cjs")) as {
  FAKE: Record<string, string>;
  whatsappService: Record<string, unknown>;
  setSession(key: string, status: string): void;
};
vi.doMock("@/services/integration/whatsapp-web.service", () => fake.whatsappService);
// Every one-time code the app issues is kept here as it is made, so that no answer may carry any of them. The e-mail
// stand-in records whom it sent to and the subject, not the body, so the code is read where it is made.
const issued: string[] = [];
vi.doMock("@/services/otpService", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/services/otpService")>();
  return {
    ...real,
    async createOTP(...args: Parameters<typeof real.createOTP>) {
      const made = await real.createOTP(...args);
      issued.push(made.otp);
      return made;
    },
  };
});

const C = hexId(0xc0c); // Hamar Homes
const D = hexId(0xd0c); // another Company
const person = (n: number, name: string, role: string, companyId: string | null): Actor => ({ id: hexId(0xa300 + n), name, role, companyId, email: `${name.toLowerCase()}@example.test` });
const ADMIN = person(1, "Ahmed", "ADMIN", C);
const MANAGER = person(2, "Hassan", "MANAGER", C); // of HODAN
const OTHER_MANAGER = person(3, "Yusuf", "MANAGER", C); // of BAKARA
const D_ADMIN = person(4, "Farah", "ADMIN", D);
const D_MANAGER = person(5, "Liban", "MANAGER", D);
const TENANT_USER = person(6, "Amina", "TENANT", C); // the Tenant of h1
const STAFF = person(7, "Mahad", "MANAGER", C); // of HODAN: the login the user routes change
const OWNER_USER = person(8, "Ilhan", "PROPERTY_OWNER", C);
// A manager, not an administrator: an administrator signs in with the authenticator app, never with a code sent.
const TWO_FACTOR = person(9, "Sagal", "MANAGER", C); // signs in with a code
const D_STAFF = person(10, "Ubah", "MANAGER", D);
const PLATFORM = person(11, "Nasra", "GLOBAL_ADMIN", null);
const PLATFORM_OTHER = person(12, "Bashir", "GLOBAL_ADMIN", null);
const BAKARA_STAFF = person(13, "Warsame", "MANAGER", C); // of BAKARA
const ADMIN_TWO = person(14, "Khadar", "ADMIN", C);
/** Each signs one request only: a token it ends is the same string as any other token of it signed in the same second. */
const SESSION = { refresh: person(15, "Hibo", "ADMIN", C), logout: person(16, "Anab", "ADMIN", C) };
/** An administrator with no authenticator app yet: the right password gives only the token that sets one up. */
const NO_APP_ADMIN = person(17, "Deqa", "ADMIN", C);
/** A manager who chose the app, and so signs in with its code. */
const APP_MANAGER = person(18, "Ayaan", "MANAGER", C);
/** An Owner's login setting the app up: its secret is pending until a right code confirms it. */
const SETTING_UP = person(19, "Samira", "PROPERTY_OWNER", C);

/** The keys of the seeded apps (invented, 20 bytes each). The rows hold them sealed; a test makes their codes. */
const KEY = (n: number) => Buffer.from(`invented-app-key-${String(n).padStart(3, "0")}`, "ascii");
const APP_KEYS: Record<string, Buffer> = {
  [ADMIN.id]: KEY(1),
  [ADMIN_TWO.id]: KEY(2),
  [D_ADMIN.id]: KEY(3),
  [PLATFORM.id]: KEY(4),
  [PLATFORM_OTHER.id]: KEY(5),
  [APP_MANAGER.id]: KEY(6),
  [SESSION.refresh.id]: KEY(7),
  [SESSION.logout.id]: KEY(8),
};
const PENDING_KEY = KEY(9);
/** Every seeded app's recovery codes (invented); the rows hold their HMAC. */
const RECOVERY = "ABCDEFGHIJ".split("").map((l) => [l, l, l].map(() => l.repeat(4)).join("-"));
/** The step of the last code each seeded app accepted: ten steps before NOW, so NOW's code is new. */
const LAST_STEP = stepAt(NOW.getTime()) - 10;
const KEY_OF_EMAIL = new Map<string, Buffer>();
/** The code the app of the login shows now. */
const appCode = (who: Actor | string, at = Date.now()) => codeAt(typeof who === "string" ? (KEY_OF_EMAIL.get(who) ?? PENDING_KEY) : APP_KEYS[who.id], at);
/** A sign-in's body: the password, and the code of the login's app when it has one (each step's code works once). */
const loginBody = (email: string, password = PASSWORD) => {
  const key = KEY_OF_EMAIL.get(email.trim().toLowerCase());
  return { email, password, ...(key && { appCode: codeAt(key, Date.now()) }) };
};

/** The one seeded login that is locked after wrong passwords, ten minutes before the lock runs out: the unlock routes' row. */
const LOCKED = { failed_sign_ins: 5, sign_in_locked_until: new Date(NOW.getTime() + 10 * 60_000) };

/** Every seeded login signs in with this. */
const PASSWORD = "Seeded-pass-1!";
const NEW_PASSWORD = "Another-pass-2!";

const HODAN = hexId(0xb31);
const BAKARA = hexId(0xb32);
const D_BUILDING = hexId(0xb33);
const PLAN = hexId(0x6341);
const UNIT = { h1: hexId(0x1301), b1: hexId(0x1302), foreign: hexId(0x1303) };
const TENANT = { h1: hexId(0x2301), h2: hexId(0x2302), b1: hexId(0x2303), foreign: hexId(0x2304) };
const LEASE = { h1: hexId(0x4301), b1: hexId(0x4302), foreign: hexId(0x4303) };
/** A Company's books alarm, and the platform's process faults (an audit row of action PROCESS_FAULT). */
const ALARM = { own: hexId(0x6301), foreign: hexId(0x6302), platform: hexId(0x6303), companyFault: hexId(0x6304), ownOlder: hexId(0x6305), platformOlder: hexId(0x6306) };
/** Invitations: open, used and expired, each for STAFF. The token is what the e-mail carries; the row holds its hash. */
const TOKEN = { open: "a1".repeat(32), used: "b2".repeat(32), expired: "c3".repeat(32), unknown: "d4".repeat(32) };
const INVITATION = { open: hexId(0x6311), used: hexId(0x6312), expired: hexId(0x6313) };
const tokenHash = (t: string) => crypto.createHash("sha256").update(t, "utf8").digest("hex");
/** The code TWO_FACTOR has waiting at the start of each test; it is kept in the process, not in a table. */
const otp = { code: "" };

async function seed(app: SaveRouteApp) {
  const add = (table: string, row: Record<string, unknown>) => app.insert(table, row);
  const at = { updated_at: day("2026-11-20") };
  const { encryptSmsSecret } = await import("@/utils/sms-credentials-crypto");
  const hash = await bcrypt.hash(PASSWORD, 4);
  // Hamar Homes' plan has room for more staff logins than it has; a Company with no plan may have two.
  await add("subscription_plan", { id: PLAN, name: "Fifty logins", monthly_price: 0, setup_price: 0, max_buildings: -1, max_staff_users: 50, ...at });
  for (const [id, name] of [[C, "Hamar Homes"], [D, "Banadir Homes"]]) {
    await add("company", { id, name, email: `${id}@example.test`, timezone: "Africa/Mogadishu", currency: "USD", is_active: true, current_plan_id: id === C ? PLAN : null, ...at });
    await add("platform_entitlements", { id, company_id: id, capability: "pm", source: "plan", status: "active", starts_on: day("2026-01-01"), ...at });
  }
  // Hamar Homes sends e-mail (so a login may ask for a second step) and SMS; Banadir Homes has neither.
  await add("company_settings", { id: C, company_id: C, email_address: "office@example.test", from_name: "Hamar Homes", resend_api_key_encrypted: encryptSmsSecret(fake.FAKE.resendKey), ...at });
  await add("company_settings", { id: D, company_id: D, ...at });
  await add("company_sms_settings", { id: C, company_id: C, username: "hamar", api_password_encrypted: encryptSmsSecret(fake.FAKE.smsPassword), sender_id: "HAMAR", ...at });
  // Assoc is entitled to Hamar Homes and not to Banadir Homes: its access can be granted to C's staff only.
  await add("platform_entitlements", { id: hexId(0x6321), company_id: C, capability: "assoc", source: "plan", status: "active", starts_on: day("2026-01-01"), ...at });
  const logins = [ADMIN, MANAGER, OTHER_MANAGER, D_ADMIN, D_MANAGER, TENANT_USER, STAFF, OWNER_USER, TWO_FACTOR, D_STAFF, PLATFORM, PLATFORM_OTHER, BAKARA_STAFF, ADMIN_TWO, SESSION.refresh, SESSION.logout, NO_APP_ADMIN, APP_MANAGER, SETTING_UP];
  for (const [n, u] of logins.entries()) {
    const key = APP_KEYS[u.id];
    if (key) KEY_OF_EMAIL.set(u.email, key);
    // Every administrator but NO_APP_ADMIN has an authenticator app, as every administrator must; so has APP_MANAGER.
    const app = key && { app_secret: sealAppSecret(u.id, key), app_enabled_at: day("2026-12-01"), app_last_step: LAST_STEP, app_recovery_codes: RECOVERY.map(recoveryCodeHash) };
    await add("user", {
      // Each login has its own day of creation: the list of a Building's logins is in that order.
      created_at: day(`2026-10-${String(n + 1).padStart(2, "0")}`), id: u.id, company_id: u.companyId, email: u.email, name: u.name, role: u.role, password: hash, phone: `+2526155502${String(n).padStart(2, "0")}`, is_active: true,
      two_factor_enabled: u === TWO_FACTOR, ...(u === TENANT_USER && LOCKED), ...app, ...(u === SETTING_UP && { app_pending_secret: sealAppSecret(u.id, PENDING_KEY) }), ...at,
    });
  }
  for (const [id, company_id, name, managers] of [[HODAN, C, "Hodan Towers", [MANAGER, STAFF]], [BAKARA, C, "Bakara Plaza", [OTHER_MANAGER, BAKARA_STAFF]], [D_BUILDING, D, "Lido House", [D_MANAGER, D_STAFF]]] as const) {
    await add("building", { id, company_id, name, ...at });
    for (const m of managers) await add("staff_assignment", { id: `${id.slice(-4)}${m.id.slice(-20)}`, company_id, user_id: m.id, building_id: id, role: "MANAGER", is_active: true, ...at });
  }
  // h1 lives in HODAN, b1 in BAKARA; h2 has no lease yet (so any manager may give it a login); D's in Lido House.
  for (const [key, company_id, building, lease] of [["h1", C, HODAN, LEASE.h1], ["b1", C, BAKARA, LEASE.b1], ["foreign", D, D_BUILDING, LEASE.foreign]] as const) {
    await add("unit", { id: UNIT[key], company_id, building_id: building, unit_number: key.toUpperCase(), floor_number: 1, status: "OCCUPIED", ...at });
    await add("lease", { id: lease, company_id, unit_id: UNIT[key], status: "ACTIVE", start_date: day("2026-01-01"), end_date: day("2027-10-31"), rent_amount: 300, billing_period_months: 1, currency: "USD", ...at });
  }
  for (const [key, company_id] of [["h1", C], ["h2", C], ["b1", C], ["foreign", D]] as const) {
    await add("core_persons", { id: TENANT[key], company_id, kind: "INDIVIDUAL", origin: "RECORDED", name: `Tenant of ${key}`, phone: "+252615550102", ...at });
    await add("tenant", { id: TENANT[key], company_id, person_id: TENANT[key], display_name: `Tenant of ${key}`, contact_phone: "+252615550102", contact_email: `tenant.${key}@example.test`, user_id: key === "h1" ? TENANT_USER.id : null, is_active: true, ...at });
  }
  for (const key of ["h1", "b1", "foreign"] as const) await add("lease_tenant", { id: LEASE[key], company_id: key === "foreign" ? D : C, lease_id: LEASE[key], tenant_id: TENANT[key], role: "PRIMARY", ...at });

  await add("posting_failure", { id: ALARM.own, company_id: C, operation: "postInvoice", source_type: "INVOICE", error_name: "LedgerError", error_message: "Unbalanced" });
  await add("posting_failure", { id: ALARM.foreign, company_id: D, operation: "postInvoice", source_type: "INVOICE", error_name: "LedgerError", error_message: "Unbalanced" });
  await add("audit_log", { id: ALARM.platform, action: "PROCESS_FAULT", entity_type: "PROCESS", description: "A job stopped", is_deleted: false });
  await add("audit_log", { id: ALARM.companyFault, action: "PROCESS_FAULT", entity_type: "PROCESS", description: "A Company's job stopped", company_id: C, is_deleted: false });

  // Older alarms, for the lists: each message holds a key, which a screen may not show.
  await add("posting_failure", { id: ALARM.ownOlder, company_id: C, operation: "RENT_PERIOD_PART_BILLED", source_type: "LEASE", source_id: LEASE.h1, error_name: "Notice", error_message: `apiKey=${fake.FAKE.resendKey} was refused`, created_at: day("2026-12-01") });
  await add("audit_log", { id: ALARM.platformOlder, action: "PROCESS_FAULT", entity_type: "PROCESS", entity_id: "UNHANDLED_REJECTION", description: `password=${fake.FAKE.smsPassword} was refused`, is_deleted: false, timestamp: day("2026-12-01") });

  for (const [id, token, expires, accepted] of [[INVITATION.open, TOKEN.open, "2026-12-12", null], [INVITATION.used, TOKEN.used, "2026-12-12", day("2026-12-09")], [INVITATION.expired, TOKEN.expired, "2026-12-08", null]] as const) {
    await add("platform_user_invitations", { id, user_id: STAFF.id, company_id: C, email: STAFF.email, token_hash: tokenHash(token), expires_at: day(expires), accepted_at: accepted, created_by_id: PLATFORM.id });
  }

  // The platform sends e-mail and SMS; its WhatsApp is linked. Its e-mail templates are the defaults.
  await add("platform_integration_settings", {
    id: hexId(0x6331), from_email: "platform@example.test", from_name: "Platform", resend_api_key_encrypted: encryptSmsSecret(fake.FAKE.resendKey), email_enabled: true,
    sms_username: "platform", sms_api_password_encrypted: encryptSmsSecret(fake.FAKE.smsPassword), sms_sender_id: "PLATFORM", whatsapp_web_status: "ready", whatsapp_linked_phone: "252610000221", ...at,
  });
  const { ensureDefaultPlatformEmailTemplates } = await import("@/services/integration/platform-email-template.service");
  await ensureDefaultPlatformEmailTemplates();

  // A lease of Hamar Homes and one of Banadir Homes that ended in November and are still ACTIVE: the automation run ends C's.
  await add("unit", { id: hexId(0x1304), company_id: C, building_id: HODAN, unit_number: "H9", floor_number: 1, status: "OCCUPIED", ...at });
  await add("lease", { id: hexId(0x4304), company_id: C, unit_id: hexId(0x1304), status: "ACTIVE", start_date: day("2026-01-01"), end_date: day("2026-11-30"), rent_amount: 300, billing_period_months: 1, currency: "USD", ...at });
  await add("unit", { id: hexId(0x1305), company_id: D, building_id: D_BUILDING, unit_number: "L9", floor_number: 1, status: "OCCUPIED", ...at });
  await add("lease", { id: hexId(0x4305), company_id: D, unit_id: hexId(0x1305), status: "ACTIVE", start_date: day("2026-01-01"), end_date: day("2026-11-30"), rent_amount: 300, billing_period_months: 1, currency: "USD", ...at });

}

/**
 * What the app keeps in its own process, put back after every restore: no token is revoked, and TWO_FACTOR has one code
 * waiting, with none of its five tries spent. The codes are dropped by reading the store a day on, when each has expired.
 */
async function reset() {
  const { tokenBlacklist } = await import("@/lib/token-blacklist");
  const { cleanupExpiredOTPs, createOTP } = await import("@/services/otpService");
  await tokenBlacklist.clear();
  vi.setSystemTime(new Date(NOW.getTime() + 2 * 86_400_000));
  await cleanupExpiredOTPs();
  vi.setSystemTime(NOW);
  otp.code = (await createOTP(TWO_FACTOR.email, TWO_FACTOR.id, "login")).otp;
}

// ------------------------------------------------------------------ what no answer may carry

/** A bcrypt hash (every stored password), an invitation token or its hash, every one-time code issued, and the stand-ins' secrets. */
const SECRETS = (): Array<string | RegExp> => [
  /\$2[aby]\$\d\d\$/,
  ...Object.values(TOKEN),
  ...Object.values(TOKEN).map(tokenHash),
  ...[fake.FAKE.resendKey, fake.FAKE.smsPassword, fake.FAKE.hormuudToken, fake.FAKE.cryptoKey],
  // A code standing alone: not a run of digits inside an id or a number.
  ...[...new Set(issued)].map((code) => new RegExp(`(?<![A-Za-z0-9])${code}(?![A-Za-z0-9])`)),
  // The seeded apps' keys, as an app is given them, and their recovery codes; and a sealed secret of any app.
  ...[...Object.values(APP_KEYS), PENDING_KEY].map(base32Encode),
  ...RECOVERY,
  /v1:[A-Za-z0-9+/]{40,}/,
];
const noSecrets = (a: Answer) => {
  for (const s of SECRETS()) typeof s === "string" ? expect(a.text).not.toContain(s) : expect(a.text).not.toMatch(s);
};

// ------------------------------------------------------------------ the requests

const FOREIGN_ADMIN = "another Company's admin";
const FOREIGN_MANAGER = "another Company's manager";
const OTHER_BUILDING = "a manager of another Building";
const NOBODY = "nobody signed in";
const foreignSays = (status: number, error: string | RegExp) => ({ [FOREIGN_ADMIN]: [status, error], [FOREIGN_MANAGER]: [status, error] }) as Record<string, [number, string | RegExp]>;
/** The request names no record: each Company's staff make one of their own with it. */
const OWN_RECORD = { [FOREIGN_ADMIN]: null, [FOREIGN_MANAGER]: null, [OTHER_BUILDING]: null };
const NOT_FOUND = "User not found";
const EMAIL_IS_LOGIN = /^This user's e-mail address is their login/;
const NO_LONGER_VALID = "This invitation link is no longer valid. Ask whoever invited you for a new one.";
const WRONG_ROLE = "Access denied. Insufficient permissions.";
/** On the manager mount a staff login (an administrator's or a manager's) is the administrators' only. */
const STAFF_LOGIN = "Only an admin can add, change or delete a staff login";
const OWNER_LOGIN = "Only an admin can change or delete an owner's login";
/** A body with a token of its own, signed by nobody: what `authorization` the sender would have had is replaced. */
const as = (authorization: string) => () => ({ authorization });
/** A sign-in token of the login, at its session version 0 (as the harness signs); `enrolment`: the one that may only set the app up. */
const tokenOf = (u: Actor, enrolment = false) =>
  jwt.sign({ id: u.id, email: u.email, role: u.role, companyId: u.companyId, sv: 0, ...(enrolment && { purpose: "app-enrolment" }) }, JWT_SECRET, { expiresIn: "1h" });
const APP_ENROLMENT_ONLY = "This sign-in can only set up the authenticator app. Set it up, then sign in again.";
const APP_UNREADABLE = "Your authenticator app can no longer be checked on this server. Ask an administrator to reset it, then sign in with your password.";

const NEW_USER = { name: "Faisal Omar", email: " Faisal.Omar@Example.Test ", password: "a-long-password", role: "MANAGER", phone: "+252615550130", assignments: [HODAN] };
/** The login each Company's user route makes: an Owner's, which has no Building of its own. */
const NEW_OWNER = { name: "Faisal Omar", email: " Faisal.Omar@Example.Test ", password: "a-long-password", role: "PROPERTY_OWNER", phone: "+252615550130" };
const NEW_BRANCH_USER = { name: "Deeqa Ali", email: "Deeqa@Example.Test", password: "a-long-password", role: "MANAGER", phone: "+252615550131" };
const NEW_PLATFORM_USER = { name: "Hodan Nur", email: "Hodan.Nur@Example.Test", password: "a-long-password", role: "ADMIN", phone: "+252615550132" };
const BULK = { message: "The water is off on Saturday.", recipientScope: "SELECTED_USERS", userIds: [STAFF.id, OWNER_USER.id, D_STAFF.id] };
const ACCEPT = { newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD };

const cases: SaveRouteCase[] = [
  // ------------------------------------------------------------------ signing in and out
  {
    route: "POST /login",
    mounts: ["auth"],
    // An administrator: the password and the code of the app, in one request.
    get body() {
      return { email: " Ahmed@Example.Test ", password: PASSWORD, appCode: appCode(ADMIN, NOW.getTime()) };
    },
    status: 200,
    audit: [],
    writes: { user: "~1" },
    saved({ changes, answer }) {
      expect(answer.body?.data).toMatchObject({ token: expect.any(String), expiresIn: "2h", user: { id: ADMIN.id, email: ADMIN.email, role: "ADMIN", companyId: C, buildingIds: [] } });
      expect(answer.body?.data.user).not.toHaveProperty("password");
      for (const hidden of ["appSecret", "appEnabledAt", "appPendingSecret", "appLastStep", "appRecoveryCodes", "sessionVersion"]) expect(answer.body?.data.user).not.toHaveProperty(hidden);
      // The code's step is stored, so the same code never signs in again.
      expect(changes.user.changed[0].after).toMatchObject({ id: ADMIN.id, last_login: expect.any(String), app_last_step: stepAt(NOW.getTime()), failed_sign_ins: 0 });
      expect(changes.user.changed[0].before.last_login).toBeNull();
    },
    // A refused sign-in writes its own audit row: those are in `also`.
    refuses: [
      { why: "no password", body: { email: ADMIN.email }, status: 400, error: "Validation failed" },
      { why: "an address that is not one", body: { email: "ahmed", password: PASSWORD }, status: 400, error: "Validation failed" },
      { why: "an app code of five digits", body: { email: ADMIN.email, password: PASSWORD, appCode: "12345" }, status: 400, error: "Validation failed" },
    ],
  },
  {
    route: "POST /verify-otp",
    mounts: ["auth"],
    get body() {
      return { email: TWO_FACTOR.email, otp: otp.code };
    },
    status: 200,
    audit: [],
    writes: { user: "~1" },
    saved({ changes, answer }) {
      expect(answer.body?.data).toMatchObject({ token: expect.any(String), user: { id: TWO_FACTOR.id, email: TWO_FACTOR.email, twoFactorEnabled: true } });
      expect(answer.body?.data.user).not.toHaveProperty("password");
      expect(changes.user.changed[0].after).toMatchObject({ id: TWO_FACTOR.id, last_login: expect.any(String) });
    },
    refuses: [
      { why: "a code of five digits", body: { email: TWO_FACTOR.email, otp: "12345" }, status: 400, error: "Validation failed" },
      { why: "an address with no code waiting", body: { email: ADMIN.email, otp: "123456" }, status: 401, error: "OTP not found or already used" },
      { why: "another address's code", get body() { return { email: STAFF.email, otp: otp.code }; }, status: 401, error: "OTP not found or already used" },
    ],
  },
  {
    route: "POST /refresh",
    mounts: ["auth"],
    actor: SESSION.refresh,
    status: 200,
    audit: [],
    writes: {},
    saved({ answer }) {
      expect(answer.body?.data).toMatchObject({ token: expect.any(String), expiresIn: "2h", user: { id: SESSION.refresh.id, email: SESSION.refresh.email, role: "ADMIN", companyId: C } });
    },
    refuses: [
      { why: "nobody signed in", headers: as(""), status: 401, error: "Access denied. No token provided." },
      { why: "a token signed with another key", headers: as("Bearer eyJhbGciOiJIUzI1NiJ9.eyJpZCI6IngifQ.c2lnbmVk"), status: 401, error: "Invalid token." },
    ],
  },
  {
    route: "POST /logout",
    mounts: ["auth"],
    actor: SESSION.logout,
    status: 200,
    audit: [],
    writes: {},
    saved({ answer }) {
      expect(answer.body).toMatchObject({ success: true, code: "LOGOUT_SUCCESS" });
    },
    refuses: [],
  },
  // ------------------------------------------------------------------ the login's own authenticator app
  {
    route: "POST /app/start",
    mounts: ["auth"],
    actor: OWNER_USER,
    status: 200,
    audit: [],
    writes: { user: "~1" },
    saved({ changes, answer }) {
      const { secret, otpauthUrl } = answer.body?.data ?? {};
      expect(secret).toMatch(/^[A-Z2-7]{32}$/);
      expect(otpauthUrl).toBe(`otpauth://totp/Darify:${encodeURIComponent(OWNER_USER.email)}?secret=${secret}&issuer=Darify&algorithm=SHA1&digits=6&period=30`);
      const [{ before, after }] = changes.user.changed;
      // Pending and sealed: never the key itself, and not yet the login's app.
      expect(after).toMatchObject({ id: OWNER_USER.id, app_secret: null, app_enabled_at: null, app_pending_secret: expect.stringMatching(/^v1:/) });
      expect(String(after.app_pending_secret)).not.toContain(secret);
      expect(after.session_version).toBe(before.session_version);
    },
    refuses: [
      { why: "nobody signed in", headers: as(""), status: 401, error: "Access denied. No token provided." },
      { why: "a login whose app is on already", get headers() { return as(`Bearer ${tokenOf(APP_MANAGER)}`); }, status: 409, error: "The authenticator app is on already." },
    ],
  },
  {
    route: "POST /app/confirm",
    mounts: ["auth"],
    actor: SETTING_UP,
    get body() {
      return { code: codeAt(PENDING_KEY, NOW.getTime()) };
    },
    status: 200,
    audit: { action: "UPDATE", entity_type: "USER", entity_id: SETTING_UP.id, old_data: { appOn: false }, new_data: { appOn: true } },
    writes: { user: "~1" },
    saved({ changes, answer }) {
      const codes: string[] = answer.body?.data.recoveryCodes;
      expect(codes).toHaveLength(10);
      expect(answer.body?.data).toEqual({ enabled: true, recoveryCodes: codes });
      const [{ before, after }] = changes.user.changed;
      // The pending secret is the login's now, with the step of the code that confirmed it; the codes are stored hashed.
      expect(after).toMatchObject({ app_secret: before.app_pending_secret, app_pending_secret: null, app_enabled_at: expect.any(String), app_last_step: stepAt(NOW.getTime()), failed_sign_ins: 0 });
      expect([...(after.app_recovery_codes as string[])].sort()).toEqual(codes.map(recoveryCodeHash).sort());
      for (const c of codes) expect(JSON.stringify(after)).not.toContain(c);
    },
    refuses: [
      { why: "a code of five digits", body: { code: "12345" }, status: 400, error: "The code from the app is 6 digits" },
      { why: "nobody signed in", headers: as(""), status: 401, error: "Access denied. No token provided." },
      { why: "a login setting up no app", get headers() { return as(`Bearer ${tokenOf(OWNER_USER)}`); }, status: 409, error: "Start setting up the app first." },
      { why: "a login whose app is on already", get headers() { return as(`Bearer ${tokenOf(APP_MANAGER)}`); }, status: 409, error: "The authenticator app is on already." },
    ],
  },
  {
    route: "POST /app/off",
    mounts: ["auth"],
    actor: APP_MANAGER,
    get body() {
      return { code: appCode(APP_MANAGER, NOW.getTime()) };
    },
    status: 200,
    audit: { action: "UPDATE", entity_type: "USER", entity_id: APP_MANAGER.id, old_data: { appOn: true }, new_data: { appOn: false } },
    writes: { user: "~1" },
    saved({ changes }) {
      const [{ before, after }] = changes.user.changed;
      expect(after).toMatchObject({ app_secret: null, app_pending_secret: null, app_enabled_at: null, app_last_step: null, app_recovery_codes: [], failed_sign_ins: 0 });
      expect(after.session_version).toBe(before.session_version);
    },
    refuses: [
      { why: "no code", body: {}, status: 400, error: "Give the code from the app or a recovery code" },
      { why: "a code and a recovery code", body: { code: "123456", recoveryCode: RECOVERY[0] }, status: 400, error: "Give the code from the app or a recovery code" },
      { why: "nobody signed in", headers: as(""), status: 401, error: "Access denied. No token provided." },
      { why: "an administrator's own", get headers() { return as(`Bearer ${tokenOf(ADMIN)}`); }, status: 403, error: /^Administrators sign in with an authenticator app, so it cannot be switched off/ },
      { why: "a platform administrator's own", get headers() { return as(`Bearer ${tokenOf(PLATFORM)}`); }, status: 403, error: /^Administrators sign in with an authenticator app, so it cannot be switched off/ },
      { why: "a login with no app", get headers() { return as(`Bearer ${tokenOf(OWNER_USER)}`); }, status: 409, error: "The authenticator app is not on." },
      { why: "the token that may only set the app up", get headers() { return as(`Bearer ${tokenOf(APP_MANAGER, true)}`); }, status: 401, error: APP_ENROLMENT_ONLY },
    ],
  },
  // ------------------------------------------------------------------ the Company's users
  {
    route: "POST /users",
    body: NEW_OWNER,
    status: 201,
    audit: { action: "CREATE", entity_type: "USER" },
    writes: { user: "+1" },
    // An Owner's login names no Building: another Company's staff would make one of their own.
    strangers: OWN_RECORD,
    async saved({ changes, answer, actor }) {
      const [login] = changes.user.added;
      expect(login).toMatchObject({ id: answer.body?.data.id, company_id: C, name: "Faisal Omar", email: "faisal.omar@example.test", role: "PROPERTY_OWNER", phone: "+252615550130", is_active: true, is_deleted: false, utility_company_id: null });
      expect(await bcrypt.compare(NEW_OWNER.password, String(login.password))).toBe(true);
      expect(changes.audit_log.added[0]).toMatchObject({ entity_id: login.id, user_id: actor!.id, new_data: { email: "faisal.omar@example.test", role: "PROPERTY_OWNER" } });
    },
    refuses: [
      { why: "no password", body: { ...NEW_USER, password: undefined }, status: 400, error: "Name, email, password, and role are required" },
      { why: "a role that is not one", body: { ...NEW_USER, role: "OWNER" }, status: 400, error: /^Invalid role\. Must be one of: / },
      { why: "a manager with no Building", body: { ...NEW_USER, assignments: [] }, status: 400, error: "Managers require at least one building id in assignments[]", mounts: ["admin"] },
      { why: "a Tenant login with no Tenant", body: { ...NEW_USER, role: "TENANT", assignments: undefined }, status: 400, error: "Tenant users must be linked to a tenant profile (tenantId)" },
      { why: "an address in use in this Company", body: { ...NEW_OWNER, email: STAFF.email.toUpperCase() }, status: 400, error: "Email already registered" },
      { why: "an address in use in another Company", body: { ...NEW_OWNER, email: D_STAFF.email }, status: 400, error: "Email already registered" },
      { why: "another Company's Building", body: { ...NEW_USER, assignments: [D_BUILDING] }, status: 404, error: "Building not found", mounts: ["admin"] },
      { why: "another Company's Tenant", body: { ...NEW_USER, role: "TENANT", assignments: undefined, tenantId: TENANT.foreign }, status: 404, error: "Tenant not found" },
      { why: "a Tenant that has a login already", body: { ...NEW_USER, role: "TENANT", assignments: undefined, tenantId: TENANT.h1 }, status: 400, error: "This tenant is already linked to another user account" },
      { why: "an admin", body: { ...NEW_USER, role: "ADMIN", assignments: undefined }, status: 403, error: STAFF_LOGIN, mounts: ["manager"] },
      { why: "a manager", body: NEW_USER, status: 403, error: STAFF_LOGIN, mounts: ["manager"] },
      { why: "a Tenant of another Building", body: { ...NEW_USER, role: "TENANT", assignments: undefined, tenantId: TENANT.b1 }, status: 403, error: "Tenant is not in your assigned buildings", mounts: ["manager"] },
    ],
  },
  {
    route: "PUT /users/:userId",
    mounts: ["admin"],
    params: { userId: STAFF.id },
    body: { name: "Mahad Ali", phone: "+252615550133", email: STAFF.email.toUpperCase(), password: NEW_PASSWORD },
    status: 200,
    audit: { action: "UPDATE", entity_type: "USER", entity_id: STAFF.id },
    writes: { user: "~1" },
    strangers: { ...foreignSays(404, NOT_FOUND), [OTHER_BUILDING]: [404, NOT_FOUND] },
    async saved({ changes }) {
      const [{ before, after }] = changes.user.changed;
      expect(after).toMatchObject({ id: STAFF.id, name: "Mahad Ali", phone: "+252615550133", email: STAFF.email, role: "MANAGER", is_active: true });
      expect(await bcrypt.compare(NEW_PASSWORD, String(after.password))).toBe(true);
      expect(after.password).not.toBe(before.password);
      // A new password ends every session the login had.
      expect(after.session_version).toBe(Number(before.session_version) + 1);
      // The row it writes in the audit log names the old row, without the password field.
      expect(JSON.stringify(changes.audit_log.added[0])).not.toMatch(/\$2[aby]\$/);
      expect(changes.audit_log.added[0]).toMatchObject({ old_data: { id: STAFF.id, email: STAFF.email } });
      expect(changes.audit_log.added[0].old_data).not.toHaveProperty("password");
    },
    refuses: [
      { why: "another address", body: { email: "mahad.ali@example.test" }, status: 409, error: EMAIL_IS_LOGIN },
      { why: "a short password", body: { password: "short" }, status: 400, error: "Password must be at least 10 characters" },
      { why: "a password of nine characters", body: { password: "Nine-ch1!" }, status: 400, error: "Password must be at least 10 characters" },
      { why: "a password for a Tenant", params: { userId: TENANT_USER.id }, body: { password: NEW_PASSWORD }, status: 403, error: /^A password cannot be set for a tenant here/ },
      { why: "a password for an Owner", params: { userId: OWNER_USER.id }, body: { password: NEW_PASSWORD }, status: 403, error: /^A password cannot be set for a property owner here/, mounts: ["admin"] },
      { why: "a role that is not one", body: { role: "OWNER" }, status: 400, error: /^Invalid role/ },
      { why: "a manager with no Building", body: { assignments: [] }, status: 400, error: "MANAGER users must have at least one building in assignments[]" },
      { why: "another Company's Building", body: { assignments: [D_BUILDING] }, status: 404, error: "Building not found" },
      { why: "another Company's login", params: { userId: D_STAFF.id }, status: 404, error: NOT_FOUND },
      { why: "a login of the platform", params: { userId: PLATFORM.id }, status: 404, error: NOT_FOUND },
      { why: "itself, made inactive", params: { userId: ADMIN.id }, body: { isActive: false }, status: 400, error: "You cannot deactivate yourself or change your own role here" },
    ],
  },
  {
    // A manager changes the Tenant and Owner logins of their own Buildings, and no staff login.
    route: "PUT /users/:userId",
    mounts: ["manager"],
    params: { userId: TENANT_USER.id },
    body: { name: "Amina Ali", phone: "+252615550135", email: TENANT_USER.email.toUpperCase() },
    status: 200,
    audit: { action: "UPDATE", entity_type: "USER", entity_id: TENANT_USER.id },
    writes: { user: "~1" },
    strangers: { ...foreignSays(404, NOT_FOUND), [OTHER_BUILDING]: [404, NOT_FOUND] },
    saved({ changes }) {
      expect(changes.user.changed[0].after).toMatchObject({ id: TENANT_USER.id, name: "Amina Ali", phone: "+252615550135", email: TENANT_USER.email, role: "TENANT", is_active: true });
    },
    refuses: [
      { why: "a fellow manager's login", params: { userId: STAFF.id }, body: { name: "Mahad Ali" }, status: 403, error: STAFF_LOGIN },
      { why: "a fellow manager's password", params: { userId: STAFF.id }, body: { password: NEW_PASSWORD }, status: 403, error: STAFF_LOGIN },
      { why: "its own login", params: { userId: MANAGER.id }, body: { name: "Hassan Ali" }, status: 403, error: STAFF_LOGIN },
      { why: "an admin's role, given", body: { role: "ADMIN" }, status: 403, error: STAFF_LOGIN },
      { why: "a manager's role, given", body: { role: "MANAGER", assignments: [HODAN] }, status: 403, error: STAFF_LOGIN },
      { why: "a password for a Tenant", body: { password: NEW_PASSWORD }, status: 403, error: /^A password cannot be set for a tenant here/ },
      { why: "a manager of another Building", params: { userId: BAKARA_STAFF.id }, status: 404, error: NOT_FOUND },
      { why: "an admin", params: { userId: ADMIN_TWO.id }, status: 404, error: NOT_FOUND },
      { why: "an Owner's login", params: { userId: OWNER_USER.id }, body: { name: "Ilhan Ali" }, status: 403, error: OWNER_LOGIN },
    ],
  },
  {
    route: "PATCH /users/:userId/status",
    mounts: ["admin"],
    params: { userId: STAFF.id },
    body: { isActive: false },
    status: 200,
    audit: { action: "UPDATE", entity_type: "USER", entity_id: STAFF.id, old_data: { isActive: true }, new_data: { isActive: false } },
    writes: { user: "~1" },
    strangers: { ...foreignSays(404, NOT_FOUND), [OTHER_BUILDING]: [404, NOT_FOUND] },
    saved({ changes, answer }) {
      // Switched off, every session of the login ends.
      expect(changes.user.changed[0].after).toMatchObject({ id: STAFF.id, is_active: false, is_deleted: false, session_version: 1 });
      expect(answer.body).toMatchObject({ message: "User deactivated", data: { id: STAFF.id, isActive: false } });
    },
    refuses: [
      { why: "no flag", body: {}, status: 400, error: "Body must include { isActive: boolean }" },
      { why: "a flag that is a word", body: { isActive: "false" }, status: 400, error: "Body must include { isActive: boolean }" },
      { why: "itself", params: { userId: ADMIN.id }, status: 400, error: "You cannot deactivate your own account" },
      { why: "another Company's login", params: { userId: D_STAFF.id }, status: 404, error: NOT_FOUND },
    ],
  },
  {
    route: "PATCH /users/:userId/status",
    mounts: ["manager"],
    params: { userId: TENANT_USER.id },
    body: { isActive: false },
    status: 200,
    audit: { action: "UPDATE", entity_type: "USER", entity_id: TENANT_USER.id, old_data: { isActive: true }, new_data: { isActive: false } },
    writes: { user: "~1" },
    strangers: { ...foreignSays(404, NOT_FOUND), [OTHER_BUILDING]: [404, NOT_FOUND] },
    saved({ changes }) {
      expect(changes.user.changed[0].after).toMatchObject({ id: TENANT_USER.id, is_active: false, is_deleted: false });
    },
    refuses: [
      { why: "a fellow manager's login", params: { userId: STAFF.id }, status: 403, error: STAFF_LOGIN },
      { why: "a flag that is a word", body: { isActive: "false" }, status: 400, error: "Body must include { isActive: boolean }" },
      { why: "a manager of another Building", params: { userId: BAKARA_STAFF.id }, status: 404, error: NOT_FOUND },
      { why: "an Owner's login", params: { userId: OWNER_USER.id }, status: 403, error: OWNER_LOGIN },
    ],
  },
  {
    route: "PATCH /users/:userId/unlock",
    mounts: ["admin"],
    params: { userId: TENANT_USER.id },
    status: 200,
    audit: { action: "UPDATE", entity_type: "USER", entity_id: TENANT_USER.id },
    writes: { user: "~1" },
    strangers: { ...foreignSays(404, NOT_FOUND), [OTHER_BUILDING]: [404, NOT_FOUND] },
    saved({ changes, answer }) {
      const [{ before, after }] = changes.user.changed;
      expect(before).toMatchObject({ id: TENANT_USER.id, failed_sign_ins: 5 });
      // The lock and the count end; the login's sessions do not.
      expect(after).toMatchObject({ id: TENANT_USER.id, failed_sign_ins: 0, sign_in_locked_until: null, session_version: before.session_version });
      expect(changes.audit_log.added[0]).toMatchObject({ old_data: { failedSignIns: 5 }, new_data: { failedSignIns: 0, signInLockedUntil: null }, metadata: { wasLocked: true } });
      expect(answer.body).toMatchObject({ message: "Sign-in unlocked", data: { id: TENANT_USER.id, wasLocked: true } });
    },
    refuses: [
      { why: "another Company's login", params: { userId: D_STAFF.id }, status: 404, error: NOT_FOUND },
      { why: "a login of the platform", params: { userId: PLATFORM.id }, status: 404, error: NOT_FOUND },
      { why: "a login nobody has", params: { userId: hexId(0xa3ff) }, status: 404, error: NOT_FOUND },
    ],
  },
  {
    route: "PATCH /users/:userId/unlock",
    mounts: ["manager"],
    params: { userId: TENANT_USER.id },
    status: 200,
    audit: { action: "UPDATE", entity_type: "USER", entity_id: TENANT_USER.id },
    writes: { user: "~1" },
    strangers: { ...foreignSays(404, NOT_FOUND), [OTHER_BUILDING]: [404, NOT_FOUND] },
    saved({ changes }) {
      expect(changes.user.changed[0].after).toMatchObject({ id: TENANT_USER.id, failed_sign_ins: 0, sign_in_locked_until: null });
    },
    refuses: [
      { why: "a fellow manager's login", params: { userId: STAFF.id }, status: 403, error: STAFF_LOGIN },
      { why: "a manager of another Building", params: { userId: BAKARA_STAFF.id }, status: 404, error: NOT_FOUND },
      { why: "an Owner's login", params: { userId: OWNER_USER.id }, status: 403, error: OWNER_LOGIN },
      { why: "an admin", params: { userId: ADMIN_TWO.id }, status: 404, error: NOT_FOUND },
    ],
  },
  {
    route: "PATCH /users/:userId/reset-app",
    mounts: ["admin"],
    params: { userId: APP_MANAGER.id },
    status: 200,
    audit: { action: "UPDATE", entity_type: "USER", entity_id: APP_MANAGER.id, old_data: { appOn: true, appSettingUp: false }, new_data: { appOn: false, appSettingUp: false, sessionsEnded: true } },
    writes: { user: "~1" },
    strangers: { ...foreignSays(404, NOT_FOUND), [OTHER_BUILDING]: [404, NOT_FOUND] },
    saved({ changes, answer }) {
      const [{ before, after }] = changes.user.changed;
      // No app left, and every session of the login ends in the same write.
      expect(after).toMatchObject({ app_secret: null, app_pending_secret: null, app_enabled_at: null, app_last_step: null, app_recovery_codes: [] });
      expect(after.session_version).toBe(Number(before.session_version) + 1);
      expect(answer.body).toMatchObject({ data: { id: APP_MANAGER.id, hadApp: true } });
    },
    refuses: [
      { why: "its own", params: { userId: ADMIN.id }, status: 403, error: /^Your own authenticator app is not reset here/ },
      { why: "another Company's login", params: { userId: D_ADMIN.id }, status: 404, error: NOT_FOUND },
      { why: "a login of the platform", params: { userId: PLATFORM.id }, status: 404, error: NOT_FOUND },
      { why: "a login nobody has", params: { userId: hexId(0xa3ff) }, status: 404, error: NOT_FOUND },
    ],
  },
  {
    route: "PATCH /users/:userId/two-factor",
    mounts: ["admin"],
    params: { userId: STAFF.id },
    body: { enabled: true },
    status: 200,
    audit: { action: "UPDATE", entity_type: "USER", entity_id: STAFF.id, old_data: { twoFactorEnabled: false }, new_data: { twoFactorEnabled: true } },
    writes: { user: "~1" },
    strangers: { ...foreignSays(404, NOT_FOUND), [OTHER_BUILDING]: [404, NOT_FOUND] },
    saved({ changes, answer }) {
      expect(changes.user.changed[0].after).toMatchObject({ id: STAFF.id, two_factor_enabled: true });
      expect(answer.body).toMatchObject({ message: "Two-factor authentication enabled" });
    },
    refuses: [
      { why: "no flag", body: {}, status: 400, error: "Body must include { enabled: boolean }" },
      { why: "another Company's login", params: { userId: D_STAFF.id }, status: 404, error: NOT_FOUND },
      { why: "a login of the platform", params: { userId: PLATFORM.id }, status: 404, error: NOT_FOUND },
    ],
  },
  {
    route: "PATCH /users/:userId/two-factor",
    mounts: ["manager"],
    params: { userId: TENANT_USER.id },
    body: { enabled: true },
    status: 200,
    audit: { action: "UPDATE", entity_type: "USER", entity_id: TENANT_USER.id, old_data: { twoFactorEnabled: false }, new_data: { twoFactorEnabled: true } },
    writes: { user: "~1" },
    strangers: { ...foreignSays(404, NOT_FOUND), [OTHER_BUILDING]: [404, NOT_FOUND] },
    saved({ changes }) {
      expect(changes.user.changed[0].after).toMatchObject({ id: TENANT_USER.id, two_factor_enabled: true });
    },
    refuses: [
      { why: "a fellow manager's login", params: { userId: STAFF.id }, status: 403, error: STAFF_LOGIN },
      { why: "its own login", params: { userId: MANAGER.id }, body: { enabled: false }, status: 403, error: STAFF_LOGIN },
      { why: "a manager of another Building", params: { userId: BAKARA_STAFF.id }, status: 404, error: NOT_FOUND },
      { why: "an Owner's login", params: { userId: OWNER_USER.id }, status: 403, error: OWNER_LOGIN },
    ],
  },
  {
    route: "DELETE /users/:userId",
    mounts: ["admin"],
    params: { userId: STAFF.id },
    status: 200,
    audit: { action: "DELETE", entity_type: "USER", entity_id: STAFF.id },
    writes: { user: "~1", staff_assignment: "~1" },
    strangers: { ...foreignSays(404, NOT_FOUND), [OTHER_BUILDING]: [404, NOT_FOUND] },
    saved({ changes }) {
      expect(changes.user.changed[0].after).toMatchObject({ id: STAFF.id, is_deleted: true });
      // The Buildings it was given end with it.
      expect(changes.staff_assignment.changed[0].after).toMatchObject({ user_id: STAFF.id, building_id: HODAN, is_active: false, is_deleted: true, ended_at: expect.any(String) });
      expect(changes.audit_log.added[0]).toMatchObject({ old_data: { id: STAFF.id, email: STAFF.email } });
      expect(changes.audit_log.added[0].old_data).not.toHaveProperty("password");
    },
    refuses: [
      { why: "itself", params: { userId: ADMIN.id }, status: 400, error: "You cannot delete your own account" },
      { why: "another Company's login", params: { userId: D_STAFF.id }, status: 404, error: NOT_FOUND },
      { why: "a login of the platform", params: { userId: PLATFORM.id }, status: 404, error: NOT_FOUND },
    ],
  },
  {
    route: "DELETE /users/:userId",
    mounts: ["manager"],
    params: { userId: TENANT_USER.id },
    status: 200,
    audit: { action: "DELETE", entity_type: "USER", entity_id: TENANT_USER.id },
    writes: { user: "~1" },
    strangers: { ...foreignSays(404, NOT_FOUND), [OTHER_BUILDING]: [404, NOT_FOUND] },
    saved({ changes }) {
      expect(changes.user.changed[0].after).toMatchObject({ id: TENANT_USER.id, is_deleted: true });
    },
    refuses: [
      { why: "a fellow manager's login", params: { userId: STAFF.id }, status: 403, error: STAFF_LOGIN },
      { why: "itself", params: { userId: MANAGER.id }, status: 400, error: "You cannot delete your own account" },
      { why: "a manager of another Building", params: { userId: BAKARA_STAFF.id }, status: 404, error: NOT_FOUND },
      { why: "an Owner's login", params: { userId: OWNER_USER.id }, status: 403, error: OWNER_LOGIN },
      { why: "another admin", params: { userId: ADMIN_TWO.id }, status: 404, error: NOT_FOUND },
    ],
  },
  // ------------------------------------------------------------------ users by Building (admin only)
  {
    route: "POST /branches/:branchId/users",
    mounts: ["admin"],
    params: { branchId: BAKARA },
    body: NEW_BRANCH_USER,
    status: 201,
    audit: { action: "CREATE", entity_type: "USER" },
    writes: { user: "+1", staff_assignment: "+1" },
    strangers: foreignSays(404, "Branch not found"),
    async saved({ changes, answer }) {
      const [login] = changes.user.added;
      expect(login).toMatchObject({ id: answer.body?.data.id, company_id: C, name: "Deeqa Ali", email: "deeqa@example.test", role: "MANAGER", phone: "+252615550131", is_active: true });
      expect(await bcrypt.compare(NEW_BRANCH_USER.password, String(login.password))).toBe(true);
      expect(changes.staff_assignment.added[0]).toMatchObject({ company_id: C, user_id: login.id, building_id: BAKARA, role: "MANAGER" });
    },
    refuses: [
      { why: "no role", body: { ...NEW_BRANCH_USER, role: undefined }, status: 400, error: "Name, email, password, and role are required" },
      { why: "a Tenant", body: { ...NEW_BRANCH_USER, role: "TENANT" }, status: 400, error: "Invalid role. Must be one of: ADMIN, MANAGER, PROPERTY_OWNER" },
      { why: "an address in use in another Company", body: { ...NEW_BRANCH_USER, email: D_STAFF.email }, status: 400, error: "Email already registered" },
      { why: "another Company's Building", params: { branchId: D_BUILDING }, status: 404, error: "Branch not found" },
    ],
  },
  {
    route: "PUT /branches/:branchId/users/:userId",
    mounts: ["admin"],
    params: { branchId: HODAN, userId: STAFF.id },
    body: { name: "Mahad Ali", phone: "+252615550133" },
    status: 200,
    audit: { action: "UPDATE", entity_type: "USER", entity_id: STAFF.id },
    writes: { user: "~1" },
    strangers: foreignSays(404, "Branch not found"),
    saved({ changes }) {
      expect(changes.user.changed[0].after).toMatchObject({ id: STAFF.id, name: "Mahad Ali", phone: "+252615550133", role: "MANAGER", email: STAFF.email });
      expect(changes.audit_log.added[0]).toMatchObject({ old_data: { id: STAFF.id, email: STAFF.email } });
      expect(changes.audit_log.added[0].old_data).not.toHaveProperty("password");
    },
    refuses: [
      { why: "a flag that is neither true nor false", body: { isActive: "maybe" }, status: 400, error: "isActive must be true or false" },
      { why: "a Tenant's role", body: { role: "TENANT" }, status: 400, error: "Invalid role. Must be one of: ADMIN, MANAGER, PROPERTY_OWNER" },
      { why: "a login not of the Building", params: { branchId: HODAN, userId: BAKARA_STAFF.id }, status: 404, error: "User not found in this branch" },
      { why: "another Company's login", params: { branchId: HODAN, userId: D_STAFF.id }, status: 404, error: "User not found in this branch" },
      { why: "another Company's Building", params: { branchId: D_BUILDING, userId: D_STAFF.id }, status: 404, error: "Branch not found" },
    ],
  },
  {
    route: "DELETE /branches/:branchId/users/:userId",
    mounts: ["admin"],
    params: { branchId: HODAN, userId: STAFF.id },
    status: 200,
    audit: { action: "DELETE", entity_type: "USER", entity_id: STAFF.id },
    writes: { user: "~1", staff_assignment: "~1" },
    strangers: foreignSays(404, "Branch not found"),
    saved({ changes }) {
      expect(changes.user.changed[0].after).toMatchObject({ id: STAFF.id, is_deleted: true });
      // The Buildings it was given end with it.
      expect(changes.staff_assignment.changed[0].after).toMatchObject({ user_id: STAFF.id, building_id: HODAN, is_active: false, is_deleted: true, ended_at: expect.any(String) });
    },
    refuses: [
      { why: "a login not of the Building", params: { branchId: HODAN, userId: BAKARA_STAFF.id }, status: 404, error: "User not found in this branch" },
      { why: "another Company's login", params: { branchId: HODAN, userId: D_STAFF.id }, status: 404, error: "User not found in this branch" },
      { why: "another Company's Building", params: { branchId: D_BUILDING, userId: D_STAFF.id }, status: 404, error: "Branch not found" },
    ],
  },
  // ------------------------------------------------------------------ module access, alarms, automation (admin only)
  {
    route: "PUT /module-access/users/:userId/:capability",
    mounts: ["admin"],
    params: { userId: STAFF.id, capability: "assoc" },
    body: { granted: true, reason: "Runs the association of owners" },
    status: 200,
    audit: { action: "UPDATE", entity_type: "USER_MODULE_ACCESS", old_data: { granted: null }, new_data: { userId: STAFF.id, capability: "assoc", granted: true, reason: "Runs the association of owners" } },
    writes: { platform_user_module_access: "+1" },
    strangers: foreignSays(404, NOT_FOUND),
    saved({ changes }) {
      expect(changes.platform_user_module_access.added[0]).toMatchObject({ company_id: C, user_id: STAFF.id, capability: "assoc", granted: true, changed_by_user_id: ADMIN.id, reason: "Runs the association of owners" });
    },
    refuses: [
      { why: "no reason", body: { granted: true }, status: 400, error: "Give a reason for changing this person's module access" },
      { why: "a flag that is a word", body: { granted: "yes", reason: "x" }, status: 400, error: /^\{"granted":/ },
      { why: "a Module that has no switch", params: { userId: STAFF.id, capability: "pm" }, status: 400, error: "Unknown or unswitched capability: pm" },
      { why: "a Module the Company is not entitled to", params: { userId: STAFF.id, capability: "sales" }, status: 403, error: /^Your company is not entitled to this module/ },
      { why: "a Tenant's login", params: { userId: TENANT_USER.id, capability: "assoc" }, status: 400, error: "Module access is granted to staff logins only (administrators and managers)." },
      { why: "an id that is not one", params: { userId: "x", capability: "assoc" }, status: 400, error: "userId must be an id" },
      { why: "another Company's login", params: { userId: D_STAFF.id, capability: "assoc" }, status: 404, error: NOT_FOUND },
    ],
  },
  {
    route: "POST /alarms/:id/seen",
    mounts: ["admin"],
    params: { id: ALARM.own },
    status: 200,
    audit: [],
    writes: { books_alarm_seen: "+1" },
    strangers: foreignSays(404, "That alarm does not exist"),
    saved({ changes, answer }) {
      expect(changes.books_alarm_seen.added[0]).toMatchObject({ source: "POSTING_FAILURE", alarm_id: ALARM.own, company_id: C, seen_by_id: ADMIN.id });
      expect(answer.body?.data).toMatchObject({ seenById: ADMIN.id });
    },
    refuses: [
      { why: "another Company's alarm", params: { id: ALARM.foreign }, status: 404, error: "That alarm does not exist" },
      { why: "a platform alarm", params: { id: ALARM.platform }, status: 404, error: "That alarm does not exist" },
    ],
  },
  {
    route: "POST /automation/run/:jobName",
    mounts: ["admin"],
    params: { jobName: "lease-auto-expire" },
    status: 200,
    audit: [],
    writes: { lease: "~1", unit: "~1", core_unit_events: "+1", pm_rental_profiles: "+1" },
    // Each Company's run ends its own leases only.
    strangers: { [FOREIGN_ADMIN]: null },
    saved({ changes, answer }) {
      expect(changes.lease.changed.map((c) => [c.after.id, c.before.status, c.after.status])).toEqual([[hexId(0x4304), "ACTIVE", "EXPIRED"]]);
      expect(changes.unit.changed.map((c) => [c.after.id, c.before.status, c.after.status])).toEqual([[hexId(0x1304), "OCCUPIED", "AVAILABLE"]]);
      expect(changes.core_unit_events.added.map((e) => e.unit_id)).toEqual([hexId(0x1304)]);
      expect(changes.pm_rental_profiles.added.map((r) => [r.unit_id, r.company_id])).toEqual([[hexId(0x1304), C]]);
      expect(answer.body?.data).toMatchObject({ jobName: "lease-auto-expire", companiesProcessed: 1, itemsAffected: 1, errors: [] });
    },
    refuses: [{ why: "a job that is not one", params: { jobName: "drop-everything" }, status: 400, error: "Unknown job" }],
  },
  {
    route: "PUT /settings/automation",
    mounts: ["admin"],
    body: { automationEnabled: false, rentReminderDays: [1, 7, 7, 3], invoiceDueDay: 10 },
    status: 200,
    audit: [],
    writes: { company_settings: "~1" },
    strangers: OWN_RECORD,
    saved({ changes }) {
      expect(changes.company_settings.changed[0].after).toMatchObject({ company_id: C, automation_enabled: false, rent_reminder_days: [7, 3, 1], invoice_due_day: 10 });
    },
    refuses: [
      { why: "a flag that is a word", body: { automationEnabled: "no" }, status: 400, error: "automationEnabled must be boolean" },
      { why: "a reminder too far ahead", body: { rentReminderDays: [121] }, status: 400, error: "rentReminderDays values must be 0–120" },
      { why: "a due day past the 28th", body: { invoiceDueDay: 29 }, status: 400, error: "invoiceDueDay must be a whole number between 1 and 28" },
    ],
  },
  // ------------------------------------------------------------------ messages a Company sends (admin only)
  {
    route: "POST /messages",
    mounts: ["admin"],
    body: { channel: "SMS", body: "Your lease is ready to sign.", tenantId: TENANT.h1, to: TENANT.h1 },
    status: 201,
    audit: [],
    writes: { outbound_message: "+1", sms_message: "+1" },
    strangers: { [FOREIGN_ADMIN]: [400, "Tenant not found"] },
    saved({ changes, app }) {
      expect(app.sent).toEqual([expect.objectContaining({ provider: "hormuud", to: "615550102", message: "Your lease is ready to sign." })]);
      expect(changes.outbound_message.added[0]).toMatchObject({ company_id: C, channel: "SMS", to: "+252615550102", status: "SENT", related_type: "tenant", related_id: TENANT.h1, sent_by_id: ADMIN.id });
      expect(changes.sms_message.added[0]).toMatchObject({ company_id: C, status: "SENT", body: "Your lease is ready to sign." });
    },
    refuses: [
      { why: "no message", body: { channel: "SMS", body: "", tenantId: TENANT.h1, to: TENANT.h1 }, status: 400, error: /^\{"body":/ },
      { why: "no recipient", body: { channel: "SMS", body: "x" }, status: 400, error: /^\{"to":/ },
      { why: "a channel that is not one", body: { channel: "FAX", body: "x", tenantId: TENANT.h1, to: TENANT.h1 }, status: 400, error: /^\{"channel":/ },
      { why: "an e-mail with no subject", body: { channel: "EMAIL", body: "x", to: "tenant.h1@example.test" }, status: 400, error: /"subject":\["Subject is required for email"\]/ },
      { why: "another Company's Tenant", body: { channel: "SMS", body: "x", tenantId: TENANT.foreign, to: TENANT.foreign }, status: 400, error: "Tenant not found" },
    ],
  },
  {
    route: "POST /sms/bulk",
    mounts: ["admin"],
    body: BULK,
    status: 201,
    audit: [],
    writes: { sms_batch: "+1", sms_message: "+2", outbound_message: "+2" },
    strangers: { [FOREIGN_ADMIN]: [400, "Configure Hormuud SMS settings before sending bulk SMS."] },
    saved({ changes, app }) {
      // Two of the three are Hamar Homes' people; the third is Banadir Homes', and is not sent to.
      expect(changes.sms_batch.added[0]).toMatchObject({ company_id: C, recipient_scope: "SELECTED_USERS", recipient_count: 2, message_body: BULK.message, sender_id_snapshot: "HAMAR" });
      expect(changes.sms_message.added.map((m) => m.user_id).sort()).toEqual([OWNER_USER.id, STAFF.id].sort());
      expect(app.sent.map((s) => s.message)).toEqual([BULK.message, BULK.message]);
      expect(changes.outbound_message.added.map((m) => [m.company_id, m.channel, m.status]).sort()).toEqual([[C, "SMS", "SENT"], [C, "SMS", "SENT"]]);
    },
    refuses: [
      { why: "no message", body: { ...BULK, message: "" }, status: 400, error: /^\{"message":/ },
      { why: "a Building's tenants with no Building", body: { ...BULK, recipientScope: "BUILDING_TENANTS", userIds: undefined }, status: 400, error: /"buildingId":\["buildingId is required for BUILDING_TENANTS"\]/ },
      { why: "another Company's Building", body: { ...BULK, recipientScope: "BUILDING_TENANTS", buildingId: D_BUILDING, userIds: undefined }, status: 400, error: "Building not found" },
      { why: "another Company's people only", body: { ...BULK, userIds: [D_STAFF.id, D_ADMIN.id] }, status: 400, error: "No recipients with valid phone numbers for this selection." },
    ],
  },
  // ------------------------------------------------------------------ the platform's own logins
  {
    route: "POST /user/setup",
    mounts: ["global"],
    body: NEW_PLATFORM_USER,
    status: 201,
    audit: { action: "CREATE", entity_type: "USER", company_id: null },
    writes: { user: "+1" },
    async saved({ changes, answer }) {
      const [login] = changes.user.added;
      // Whatever role is asked for, this route makes platform staff.
      expect(login).toMatchObject({ id: answer.body?.data.id, company_id: null, email: "hodan.nur@example.test", role: "GLOBAL_ADMIN", is_active: true });
      expect(await bcrypt.compare(NEW_PLATFORM_USER.password, String(login.password))).toBe(true);
      expect(answer.body?.data).not.toHaveProperty("password");
    },
    refuses: [
      { why: "nothing", body: {}, status: 400, error: "User information required" },
      { why: "a short password", body: { ...NEW_PLATFORM_USER, password: "short" }, status: 400, error: /"password":/ },
      { why: "an address in use", body: { ...NEW_PLATFORM_USER, email: ADMIN.email.toUpperCase() }, status: 400, error: "User with this email already exists" },
    ],
  },
  {
    route: "PUT /user/update/:id",
    mounts: ["global"],
    params: { id: PLATFORM_OTHER.id },
    body: { name: "Bashir Omar", phone: "+252615550134", password: NEW_PASSWORD },
    status: 200,
    audit: { action: "UPDATE", entity_type: "USER", entity_id: PLATFORM_OTHER.id, company_id: null },
    writes: { user: "~1" },
    async saved({ changes, answer }) {
      const [{ after }] = changes.user.changed;
      expect(after).toMatchObject({ id: PLATFORM_OTHER.id, name: "Bashir Omar", phone: "+252615550134", email: PLATFORM_OTHER.email, role: "GLOBAL_ADMIN", company_id: null, session_version: 1 });
      expect(await bcrypt.compare(NEW_PASSWORD, String(after.password))).toBe(true);
      expect(answer.body?.data).not.toHaveProperty("password");
      expect(changes.audit_log.added[0]).toMatchObject({ metadata: { changes: { password: "<redacted>" } } });
    },
    refuses: [
      { why: "a short password", body: { password: "short" }, status: 400, error: /"password":/ },
      { why: "a role that is not one", body: { role: "OWNER" }, status: 400, error: /"role":/ },
      { why: "another role", body: { role: "ADMIN" }, status: 400, error: "A login's role cannot be changed here" },
      { why: "a Company's admin made platform staff", params: { id: ADMIN.id }, body: { role: "GLOBAL_ADMIN" }, status: 400, error: "A login's role cannot be changed here" },
      { why: "itself, switched off", params: { id: PLATFORM.id }, body: { isActive: false }, status: 400, error: "You cannot deactivate your own account" },
      { why: "a Company", body: { companyId: C }, status: 400, error: "A login cannot be moved to another company" },
      { why: "a Company's admin moved to another Company", params: { id: ADMIN.id }, body: { companyId: D }, status: 400, error: "A login cannot be moved to another company" },
      { why: "an address another login holds", body: { email: ADMIN.email.toUpperCase() }, status: 400, error: "Email already registered" },
      { why: "a login nobody has", params: { id: hexId(0xa3ff) }, status: 404, error: NOT_FOUND },
    ],
  },
  {
    route: "POST /user/unlock/:id",
    mounts: ["global"],
    params: { id: TENANT_USER.id },
    status: 200,
    // The row is the Company's: it names the Company of the login unlocked.
    audit: { action: "UPDATE", entity_type: "USER", entity_id: TENANT_USER.id, company_id: C },
    writes: { user: "~1" },
    saved({ changes, answer }) {
      const [{ before, after }] = changes.user.changed;
      expect(after).toMatchObject({ id: TENANT_USER.id, failed_sign_ins: 0, sign_in_locked_until: null, session_version: before.session_version });
      expect(answer.body).toMatchObject({ data: { id: TENANT_USER.id, wasLocked: true } });
    },
    refuses: [{ why: "a login nobody has", params: { id: hexId(0xa3ff) }, status: 404, error: NOT_FOUND }],
  },
  {
    route: "POST /user/reset-app/:id",
    mounts: ["global"],
    params: { id: PLATFORM_OTHER.id },
    status: 200,
    audit: { action: "UPDATE", entity_type: "USER", entity_id: PLATFORM_OTHER.id, company_id: null, new_data: { appOn: false, appSettingUp: false, sessionsEnded: true } },
    writes: { user: "~1" },
    saved({ changes, answer }) {
      const [{ before, after }] = changes.user.changed;
      expect(after).toMatchObject({ app_secret: null, app_enabled_at: null, app_last_step: null, app_recovery_codes: [] });
      expect(after.session_version).toBe(Number(before.session_version) + 1);
      expect(answer.body).toMatchObject({ data: { id: PLATFORM_OTHER.id, hadApp: true } });
    },
    refuses: [
      { why: "its own", params: { id: PLATFORM.id }, status: 403, error: /^Your own authenticator app is not reset here/ },
      { why: "a Company's login: its administrators reset it", params: { id: ADMIN.id }, status: 404, error: NOT_FOUND },
      { why: "a login nobody has", params: { id: hexId(0xa3ff) }, status: 404, error: NOT_FOUND },
    ],
  },
  {
    route: "DELETE /user/delete/:id",
    mounts: ["global"],
    params: { id: PLATFORM_OTHER.id },
    status: 200,
    audit: { action: "DELETE", entity_type: "USER", entity_id: PLATFORM_OTHER.id, company_id: null },
    // A soft delete: the row stays, marked deleted and switched off.
    writes: { user: "~1" },
    saved({ changes }) {
      expect(changes.user.changed[0].after).toMatchObject({ id: PLATFORM_OTHER.id, is_deleted: true, is_active: false });
    },
    refuses: [
      { why: "itself", params: { id: PLATFORM.id }, status: 400, error: "You cannot delete your own account" },
      { why: "a login nobody has", params: { id: hexId(0xa3ff) }, status: 404, error: NOT_FOUND },
    ],
  },
  // ------------------------------------------------------------------ invitations to set a password
  {
    route: "POST /user/invite/:id",
    mounts: ["global"],
    params: { id: STAFF.id },
    status: 200,
    audit: { action: "INVITE", entity_type: "USER", entity_id: STAFF.id },
    // The new invitation is made and the open one is closed; the used and the expired are left as they were.
    writes: { platform_user_invitations: "+1 ~1" },
    saved({ changes, answer, app }) {
      expect(changes.platform_user_invitations.added[0]).toMatchObject({ user_id: STAFF.id, company_id: C, email: STAFF.email, accepted_at: null, created_by_id: PLATFORM.id });
      expect(changes.platform_user_invitations.changed.map((c) => [c.after.id, new Date(String(c.after.expires_at)).toISOString()])).toEqual([[INVITATION.open, NOW.toISOString()]]);
      expect(answer.body?.data).toMatchObject({ emailSent: true });
      expect(answer.text).not.toContain(String(changes.platform_user_invitations.added[0].token_hash));
      expect(app.sent).toEqual([expect.objectContaining({ provider: "resend", to: [STAFF.email] })]);
    },
    refuses: [{ why: "a login deleted", params: { id: hexId(0xa3ff) }, status: 404, error: "Login not found" }],
  },
  {
    route: "POST /invitation/:token/accept",
    mounts: ["auth"],
    params: { token: TOKEN.open },
    body: ACCEPT,
    status: 200,
    audit: [],
    writes: { user: "~1", platform_user_invitations: "~1" },
    async saved({ changes, answer }) {
      const [{ before, after }] = changes.user.changed;
      expect(after).toMatchObject({ id: STAFF.id });
      expect(await bcrypt.compare(NEW_PASSWORD, String(after.password))).toBe(true);
      // Every session the login had ends with the password it set.
      expect(after.session_version).toBe(Number(before.session_version) + 1);
      const [{ after: accepted }] = changes.platform_user_invitations.changed;
      expect([accepted.id, new Date(String(accepted.accepted_at)).toISOString()]).toEqual([INVITATION.open, NOW.toISOString()]);
      expect(answer.body?.data).toEqual({ email: STAFF.email });
    },
    refuses: [
      { why: "a link used already", params: { token: TOKEN.used }, status: 410, error: NO_LONGER_VALID },
      { why: "two passwords that differ", body: { ...ACCEPT, confirmPassword: "Another-pass-3!" }, status: 400, error: "Invalid password" },
    ],
  },
  {
    route: "POST /alarms/:id/seen",
    mounts: ["global"],
    params: { id: ALARM.platform },
    status: 200,
    audit: [],
    writes: { books_alarm_seen: "+1" },
    saved({ changes }) {
      expect(changes.books_alarm_seen.added[0]).toMatchObject({ source: "PROCESS_FAULT", alarm_id: ALARM.platform, company_id: null, seen_by_id: PLATFORM.id });
    },
    refuses: [
      { why: "a Company's process fault", params: { id: ALARM.companyFault }, status: 404, error: "That alarm does not exist" },
      { why: "a Company's books alarm", params: { id: ALARM.own }, status: 404, error: "That alarm does not exist" },
    ],
  },
  ...(["POST /notifications/messages", "POST /notifications/messages/:threadId/reply"] as const).map(
    (route): SaveRouteCase => ({
      route,
      mounts: ["global"],
      params: { threadId: hexId(0x6341) },
      body: { to: ADMIN.id, message: "Hello" },
      status: 501,
      audit: [],
      writes: {},
      saved({ answer }) {
        expect(answer.body).toEqual({ success: false, error: "Messaging is not enabled" });
      },
      refuses: [],
    }),
  ),
  {
    route: "PATCH /notifications/messages/:threadId/read",
    mounts: ["global"],
    params: { threadId: hexId(0x6341) },
    status: 200,
    audit: [],
    writes: {},
    saved({ answer }) {
      expect(answer.body).toEqual({ success: true });
    },
    refuses: [],
  },
  {
    route: "PUT /company/branches/:id",
    mounts: ["global"],
    params: { id: C },
    body: { maxBranches: 5 },
    status: 501,
    audit: [],
    writes: {},
    saved({ answer }) {
      expect(answer.body).toEqual({ success: false, error: "Company branch limits is not implemented in Sukaan yet" });
    },
    refuses: [],
  },
  // ------------------------------------------------------------------ the platform's e-mail, SMS and WhatsApp
  {
    route: "PUT /settings/integrations/email",
    mounts: ["global"],
    body: { fromEmail: "notices@example.test", fromName: "Notices", apiKey: fake.FAKE.resendKey },
    status: 200,
    audit: [],
    writes: { platform_integration_settings: "~1" },
    saved({ changes, answer }) {
      const [{ before, after }] = changes.platform_integration_settings.changed;
      expect(after).toMatchObject({ from_email: "notices@example.test", from_name: "Notices", email_enabled: true, email_last_verified_at: expect.any(String) });
      expect(after.resend_api_key_encrypted).not.toBe(before.resend_api_key_encrypted);
      expect(answer.body?.data).toMatchObject({ configured: true, hasApiKey: true, fromEmail: "notices@example.test" });
    },
    refuses: [
      { why: "an address that is not one", body: { fromEmail: "notices" }, status: 400, error: /^\{"fromEmail":/ },
    ],
  },
  {
    route: "POST /settings/integrations/email/test",
    mounts: ["global"],
    body: { to: "check@example.test", subject: "A check", message: "Does it arrive?" },
    status: 200,
    audit: [],
    writes: { platform_integration_settings: "~1" },
    saved({ changes, app }) {
      expect(changes.platform_integration_settings.changed[0].after).toMatchObject({ email_last_verified_at: expect.any(String) });
      expect(app.sent).toEqual([{ provider: "resend", from: "Platform <platform@example.test>", to: ["check@example.test"], subject: "A check" }]);
    },
    refuses: [
      { why: "no message", body: { to: "check@example.test" }, status: 400, error: /^\{"message":/ },
      { why: "an address that is not one", body: { to: "check", message: "x" }, status: 400, error: /^\{"to":/ },
    ],
  },
  {
    route: "PUT /settings/integrations/sms",
    mounts: ["global"],
    body: { username: "platform2", senderId: "NOTICES", apiPassword: fake.FAKE.smsPassword },
    status: 200,
    audit: [],
    writes: { platform_integration_settings: "~1" },
    saved({ changes, answer }) {
      expect(changes.platform_integration_settings.changed[0].after).toMatchObject({ sms_username: "platform2", sms_sender_id: "NOTICES", sms_last_verified_at: expect.any(String) });
      expect(answer.body?.data).toMatchObject({ configured: true, username: "platform2", senderId: "NOTICES", hasPassword: true });
    },
    refuses: [
      { why: "an empty sender", body: { senderId: "" }, status: 400, error: /^\{"senderId":/ },
      { why: "a password the provider refuses", body: { apiPassword: fake.FAKE.smsPasswordRefused }, status: 400, error: "Hormuud auth failed: invalid_grant", asks: true },
    ],
  },
  {
    route: "POST /settings/integrations/sms/test",
    mounts: ["global"],
    status: 200,
    audit: [],
    writes: {},
    saved({ answer, app }) {
      expect(answer.body).toMatchObject({ success: true, message: "Hormuud token issued successfully" });
      expect(app.sent).toEqual([]);
    },
    refuses: [{ why: "a password the provider refuses", body: { username: "platform", apiPassword: fake.FAKE.smsPasswordRefused }, status: 400, error: "Hormuud auth failed: invalid_grant" }],
  },
  {
    route: "POST /settings/integrations/sms/send-test",
    mounts: ["global"],
    body: { toPhone: "+252615550140", message: "A check" },
    status: 200,
    audit: [],
    writes: {},
    saved({ app }) {
      expect(app.sent).toEqual([expect.objectContaining({ provider: "hormuud", to: "615550140", message: "A check" })]);
    },
    refuses: [
      { why: "no message", body: { toPhone: "+252615550140" }, status: 400, error: /^\{"message":/ },
      { why: "a number too short", body: { toPhone: "61", message: "x" }, status: 400, error: /^\{"toPhone":/ },
    ],
  },
  {
    route: "PUT /settings/integrations/whatsapp",
    mounts: ["global"],
    body: { enabled: true },
    status: 200,
    audit: [],
    writes: { platform_integration_settings: "~1" },
    saved({ changes }) {
      expect(changes.platform_integration_settings.changed[0].after).toMatchObject({ whatsapp_enabled: true, whatsapp_web_status: "ready" });
    },
    refuses: [{ why: "a flag that is a word", body: { enabled: "yes" }, status: 400, error: /^\{"enabled":/ }],
  },
  {
    route: "POST /settings/integrations/whatsapp/send-test",
    mounts: ["global"],
    body: { toPhone: "+252615550141", message: "A check" },
    status: 200,
    audit: [],
    writes: {},
    saved({ app }) {
      expect(app.sent).toEqual([expect.objectContaining({ provider: "whatsapp", to: "252615550141@c.us", message: "A check" })]);
    },
    refuses: [{ why: "no message", body: { toPhone: "+252615550141" }, status: 400, error: /^\{"message":/ }],
  },
  {
    route: "POST /settings/integrations/whatsapp/web/connect",
    mounts: ["global"],
    status: 200,
    audit: [],
    // The platform's WhatsApp is linked already: connecting again keeps the row as it is.
    writes: {},
    saved({ answer }) {
      expect(answer.body?.data).toMatchObject({ scope: "platform" });
    },
    refuses: [],
  },
  {
    route: "POST /settings/integrations/whatsapp/web/disconnect",
    mounts: ["global"],
    status: 200,
    audit: [],
    writes: { platform_integration_settings: "~1" },
    saved({ changes }) {
      expect(changes.platform_integration_settings.changed[0].after).toMatchObject({ whatsapp_web_status: "disconnected", whatsapp_enabled: false });
    },
    refuses: [],
  },
];

// ------------------------------------------------------------------ more than one request

const ok = async (answer: Promise<Answer>, status = 200) => {
  const a = await answer;
  expect(a.status, a.text).toBe(status);
  noSecrets(a);
  return a;
};
const changesOfRun = async (app: SaveRouteApp, work: () => Promise<unknown>): Promise<Changes> => {
  const before = await app.rows();
  await work();
  return changesOf(before, await app.rows());
};
/** Every table stays as it was. */
const nothingChanged = (changes: Changes) =>
  expect(Object.entries(changes).filter(([, t]) => t.added.length + t.removed.length + t.changed.length > 0).map(([table]) => table)).toEqual([]);
/** A request signed with a token the app issued (not the test's own). */
const withToken = (app: SaveRouteApp, token: string, method: string, to: string, body?: unknown) => app.request(null, method, to, body, as(`Bearer ${token}`));
const RUNS = 10;
const statuses = (answers: Answer[]) => answers.map((a) => a.status).sort();
/** Exactly one of two answers is the winner's status; the other is refused with `refused` and says one of `errors`. */
const oneWins = (answers: Answer[], status: number, refused: number, ...errors: string[]) => {
  expect(answers.filter((a) => a.status === status), "one winner").toHaveLength(1);
  const loser = answers.find((a) => a.status !== status)!;
  expect(loser.status, loser.text).toBe(refused);
  expect(errors, loser.text).toContain(said(loser));
};

/** The login's count of wrong passwords and its lock, as stored. */
const lockOf = async (app: SaveRouteApp, id: string) =>
  (await app.raw.$queryRawUnsafe<Array<{ n: number; until: Date | null }>>(`SELECT failed_sign_ins AS n, sign_in_locked_until AS until FROM "user" WHERE id = $1`, id))[0];
const signIn = (app: SaveRouteApp, email: string, password: string) => app.request(null, "POST", "/auth/login", loginBody(email, password));
const MINUTE = 60_000;

/** The login's authenticator app as stored. */
const appRow = async (app: SaveRouteApp, id: string) =>
  (
    await app.raw.$queryRawUnsafe<Array<{ enabled: boolean; pending: boolean; step: number | null; codes: string[]; sv: number; last_login: Date | null }>>(
      `SELECT app_enabled_at IS NOT NULL AS enabled, app_pending_secret IS NOT NULL AS pending, app_last_step AS step, app_recovery_codes AS codes, session_version AS sv, last_login FROM "user" WHERE id = $1`,
      id,
    )
  )[0];
const STEP = 30_000;
/**
 * The harness's atOnce, for requests whose first write is the lock's own raw statement (UPDATE "user" ... failed_sign_ins),
 * which names no schema and so is not what atOnce counts as waiting: the table is held, all are sent, and it is let go
 * only once each waits on it. `statement` is the one each must be waiting in, and `table` the one held, when it is not that one.
 */
async function allAtOnce(app: SaveRouteApp, requests: Array<() => Promise<Answer>>, statement = "failed_sign_ins", table = "user") {
  const waiting = `SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%${statement}%'`;
  let [waited, answers] = [0, [] as Array<Promise<Answer>>];
  await (app.raw as unknown as { $transaction(work: (tx: SaveRouteApp["raw"]) => Promise<void>, o: object): Promise<void> }).$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`LOCK TABLE "${table}" IN EXCLUSIVE MODE`);
    answers = requests.map((r) => r());
    for (let i = 0; i < 400 && waited < requests.length; i++) {
      await new Promise((r) => setTimeout(r, 10));
      [{ n: waited }] = await app.raw.$queryRawUnsafe<Array<{ n: number }>>(waiting);
    }
  }, { timeout: 30_000 });
  return { waited, answers: await Promise.all(answers) };
}
const APP_CODE_REFUSED = "The code is not right, or it was used already. Wrong codes count toward the lock after 5 wrong tries.";

/** The authenticator app (the owner, 21 December 2026): administrators must use one, anybody else may. */
const appAlso = [
  {
    title: "an administrator with no app: the right password gives only the token that sets one up; every other route refuses it; the app set up, the sign-in finishes",
    async run(app: SaveRouteApp) {
      // A wrong password is refused as before; the right one is not a sign-in.
      expect(said(await ok(signIn(app, NO_APP_ADMIN.email, "wrong-password"), 401))).toBe(SIGN_IN_REFUSED);
      const first = await ok(signIn(app, NO_APP_ADMIN.email, PASSWORD));
      expect(Object.keys(first.body?.data).sort()).toEqual(["appEnrolmentRequired", "email", "enrolmentToken", "expiresIn"]);
      expect(first.body?.data).toMatchObject({ appEnrolmentRequired: true, email: NO_APP_ADMIN.email, expiresIn: "15m" });
      const limited = String(first.body?.data.enrolmentToken);
      expect(jwt.verify(limited, JWT_SECRET)).toMatchObject({ id: NO_APP_ADMIN.id, purpose: "app-enrolment", sv: 0 });
      // The right password gave its try back; the wrong one's stays. No sign-in is recorded.
      expect(await lockOf(app, NO_APP_ADMIN.id)).toEqual({ n: 1, until: null });
      expect((await appRow(app, NO_APP_ADMIN.id)).last_login).toBeNull();

      // Refused everywhere but the app's own routes, and nothing changes.
      const changes = await changesOfRun(app, async () => {
        for (const [method, to] of [["GET", "/admin/users"], ["POST", "/admin/messages"], ["GET", "/global/company/get"], ["POST", "/auth/refresh"], ["POST", "/auth/app/off"], ["GET", "/auth/profile"], ["POST", "/settings/password/request-otp"]] as const) {
          const refused = await ok(withToken(app, limited, method, to, {}), 401);
          expect(refused.body, `${method} ${to}`).toEqual({ success: false, error: APP_ENROLMENT_ONLY, code: "APP_ENROLMENT_ONLY" });
        }
        // Where a sign-in is optional, it is nobody's.
        expect((await ok(withToken(app, limited, "GET", "/auth/check"))).body).toMatchObject({ authenticated: false });
      });
      nothingChanged(changes);

      expect((await ok(withToken(app, limited, "GET", "/auth/app"))).body?.data).toEqual({ enabled: false, required: true, settingUp: false, recoveryCodesLeft: 0 });
      const started = await ok(withToken(app, limited, "POST", "/auth/app/start"));
      const secret = base32Decode(String(started.body?.data.secret))!;
      expect((await ok(withToken(app, limited, "GET", "/auth/app"))).body?.data).toMatchObject({ enabled: false, required: true, settingUp: true });

      // A wrong code is a wrong try; the right one turns the app on and signs in, with the recovery codes shown once.
      const wrong = codeAt(secret, NOW.getTime()) === "000000" ? "111111" : "000000";
      expect((await ok(withToken(app, limited, "POST", "/auth/app/confirm", { code: wrong }), 401)).body).toEqual({ success: false, error: APP_CODE_REFUSED, code: "INVALID_APP_CODE" });
      expect(await lockOf(app, NO_APP_ADMIN.id)).toEqual({ n: 2, until: null });
      const done = await ok(withToken(app, limited, "POST", "/auth/app/confirm", { code: codeAt(secret, NOW.getTime()) }));
      expect(done.body?.data).toMatchObject({ token: expect.any(String), user: { id: NO_APP_ADMIN.id, role: "ADMIN" }, recoveryCodes: expect.any(Array) });
      expect(done.body?.data.recoveryCodes).toHaveLength(10);
      expect(await lockOf(app, NO_APP_ADMIN.id)).toEqual({ n: 0, until: null });
      expect(await appRow(app, NO_APP_ADMIN.id)).toMatchObject({ enabled: true, pending: false, step: stepAt(NOW.getTime()), last_login: expect.any(Date) });
      const full = String(done.body?.data.token);
      await ok(withToken(app, full, "GET", "/admin/users"));
      // The token that sets the app up sets up no other: the app is on.
      expect(said(await ok(withToken(app, limited, "POST", "/auth/app/start"), 409))).toBe("The authenticator app is on already.");

      // From now on the password asks for the code; the code just used does not sign in again; the next step's does.
      expect((await ok(app.request(null, "POST", "/auth/login", { email: NO_APP_ADMIN.email, password: PASSWORD }))).body?.data).toEqual({ appCodeRequired: true, email: NO_APP_ADMIN.email });
      const again = await ok(app.request(null, "POST", "/auth/login", { email: NO_APP_ADMIN.email, password: PASSWORD, appCode: codeAt(secret, NOW.getTime()) }), 401);
      expect(again.body).toEqual({ success: false, error: APP_CODE_REFUSED, code: "INVALID_APP_CODE" });
      try {
        vi.setSystemTime(new Date(NOW.getTime() + STEP));
        await ok(app.request(null, "POST", "/auth/login", { email: NO_APP_ADMIN.email, password: PASSWORD, appCode: codeAt(secret, NOW.getTime() + STEP) }));
        // An administrator may not switch it off, with a right code or a recovery code.
        vi.setSystemTime(new Date(NOW.getTime() + 2 * STEP));
        const kept = await ok(withToken(app, full, "POST", "/auth/app/off", { recoveryCode: done.body?.data.recoveryCodes[0] }), 403);
        expect(said(kept)).toMatch(/^Administrators sign in with an authenticator app, so it cannot be switched off/);
        expect(await appRow(app, NO_APP_ADMIN.id)).toMatchObject({ enabled: true });
        expect((await appRow(app, NO_APP_ADMIN.id)).codes).toHaveLength(10);
      } finally {
        vi.setSystemTime(NOW);
      }
    },
  },
  {
    title: "a platform administrator with no app is sent no code and signs in with no password alone; a code sent before cannot finish an administrator's sign-in",
    async run(app: SaveRouteApp) {
      await app.raw.$executeRawUnsafe(`UPDATE "user" SET app_secret = NULL, app_enabled_at = NULL, app_recovery_codes = '{}' WHERE id = $1`, PLATFORM.id);
      const was = process.env.LOGIN_ENV;
      process.env.LOGIN_ENV = "production";
      try {
        const answer = await ok(signIn(app, PLATFORM.email, PASSWORD));
        expect(answer.body?.data).toMatchObject({ appEnrolmentRequired: true });
        expect(answer.body?.data).not.toHaveProperty("token");
        expect(app.sent).toEqual([]);
        // A code made for an administrator (as before this rule) does not finish the sign-in.
        const { createOTP } = await import("@/services/otpService");
        const { otp: code } = await createOTP(ADMIN.email, ADMIN.id, "login");
        issued.push(code);
        const refused = await ok(app.request(null, "POST", "/auth/verify-otp", { email: ADMIN.email, otp: code }), 401);
        expect(refused.body).toEqual({ success: false, error: "This login signs in with the code from its authenticator app.", code: "APP_CODE_REQUIRED" });
        expect((await appRow(app, ADMIN.id)).last_login).toBeNull();
      } finally {
        if (was === undefined) delete process.env.LOGIN_ENV;
        else process.env.LOGIN_ENV = was;
      }
    },
  },
  {
    title: "wrong app codes and wrong recovery codes are wrong tries: the fifth locks the login, and then the right code is refused unread",
    async run(app: SaveRouteApp) {
      const right = appCode(ADMIN, NOW.getTime());
      const wrongCode = right === "000000" ? "111111" : "000000";
      for (let i = 1; i <= 4; i++) {
        const body = i % 2 ? { email: ADMIN.email, password: PASSWORD, appCode: wrongCode } : { email: ADMIN.email, password: PASSWORD, recoveryCode: "KKKK-KKKK-KKKK" };
        const refused = await ok(app.request(null, "POST", "/auth/login", body), 401);
        expect(refused.body).toEqual({ success: false, error: APP_CODE_REFUSED, code: i % 2 ? "INVALID_APP_CODE" : "INVALID_RECOVERY_CODE" });
        expect(await lockOf(app, ADMIN.id)).toEqual({ n: i, until: null });
      }
      await ok(app.request(null, "POST", "/auth/login", { email: ADMIN.email, password: PASSWORD, appCode: wrongCode }), 401);
      expect(await lockOf(app, ADMIN.id)).toEqual({ n: 5, until: new Date(NOW.getTime() + 15 * MINUTE) });
      const locked = await ok(app.request(null, "POST", "/auth/login", { email: ADMIN.email, password: PASSWORD, appCode: right }), 401);
      expect(locked.body).toEqual({ success: false, error: SIGN_IN_REFUSED, code: "INVALID_CREDENTIALS" });
      // The right code was not used: its step is not stored.
      expect((await appRow(app, ADMIN.id)).step).toBe(LAST_STEP);
      const audit = await app.raw.$queryRawUnsafe<Array<{ reason: string; n: number }>>(`SELECT metadata->>'reason' AS reason, count(*)::int AS n FROM audit_log WHERE action = 'LOGIN_FAILED' GROUP BY 1 ORDER BY 1`);
      expect(audit).toEqual([{ reason: "Login locked", n: 1 }, { reason: "Wrong app code", n: 3 }, { reason: "Wrong recovery code", n: 2 }]);
    },
  },
  {
    title: "a recovery code signs in once and says how many are left; an older code than the last one used is refused",
    async run(app: SaveRouteApp) {
      const byCode = await ok(app.request(null, "POST", "/auth/login", { email: ADMIN.email, password: PASSWORD, recoveryCode: " aaaa aaaa aaaa " }));
      expect(byCode.body?.data).toMatchObject({ token: expect.any(String), recoveryCodesLeft: 9 });
      expect((await appRow(app, ADMIN.id)).codes).toEqual(RECOVERY.slice(1).map(recoveryCodeHash));
      expect(said(await ok(app.request(null, "POST", "/auth/login", { email: ADMIN.email, password: PASSWORD, recoveryCode: RECOVERY[0] }), 401))).toBe(APP_CODE_REFUSED);
      // The code of the step after now is accepted (a clock a little ahead); the code of now is older, and refused after it.
      await ok(app.request(null, "POST", "/auth/login", { email: ADMIN.email, password: PASSWORD, appCode: appCode(ADMIN, NOW.getTime() + STEP) }));
      expect(said(await ok(app.request(null, "POST", "/auth/login", { email: ADMIN.email, password: PASSWORD, appCode: appCode(ADMIN, NOW.getTime()) }), 401))).toBe(APP_CODE_REFUSED);
      // Two steps either side are not accepted at all.
      expect(said(await ok(app.request(null, "POST", "/auth/login", { email: ADMIN_TWO.email, password: PASSWORD, appCode: appCode(ADMIN_TWO, NOW.getTime() + 2 * STEP) }), 401))).toBe(APP_CODE_REFUSED);
      expect(said(await ok(app.request(null, "POST", "/auth/login", { email: ADMIN_TWO.email, password: PASSWORD, appCode: appCode(ADMIN_TWO, NOW.getTime() - 2 * STEP) }), 401))).toBe(APP_CODE_REFUSED);
    },
  },
  {
    title: "anybody else may turn the app on and off: an Owner sets it up, then signs in with it, then switches it off with a recovery code",
    async run(app: SaveRouteApp) {
      const status = async () => (await ok(app.request(OWNER_USER, "GET", "/auth/app"))).body?.data;
      expect(await status()).toEqual({ enabled: false, required: false, settingUp: false, recoveryCodesLeft: 0 });
      // With no app, the password alone signs in.
      expect((await ok(signIn(app, OWNER_USER.email, PASSWORD))).body?.data.token).toEqual(expect.any(String));
      const secret = base32Decode(String((await ok(app.request(OWNER_USER, "POST", "/auth/app/start"))).body?.data.secret))!;
      const on = await ok(app.request(OWNER_USER, "POST", "/auth/app/confirm", { code: codeAt(secret, NOW.getTime()) }));
      const codes: string[] = on.body?.data.recoveryCodes;
      expect(await status()).toEqual({ enabled: true, required: false, settingUp: false, recoveryCodesLeft: 10 });
      expect((await ok(signIn(app, OWNER_USER.email, PASSWORD))).body?.data).toEqual({ appCodeRequired: true, email: OWNER_USER.email });
      expect(said(await ok(app.request(OWNER_USER, "POST", "/auth/app/off", { recoveryCode: "ZZZZ-ZZZZ-ZZZZ" }), 401))).toBe(APP_CODE_REFUSED);
      expect(await lockOf(app, OWNER_USER.id)).toEqual({ n: 1, until: null });
      await ok(app.request(OWNER_USER, "POST", "/auth/app/off", { recoveryCode: codes[3] }));
      expect(await status()).toEqual({ enabled: false, required: false, settingUp: false, recoveryCodesLeft: 0 });
      expect((await ok(signIn(app, OWNER_USER.email, PASSWORD))).body?.data.token).toEqual(expect.any(String));
      const audit = await app.raw.$queryRawUnsafe<Array<{ description: string }>>(`SELECT description FROM audit_log WHERE entity_id = $1 ORDER BY created_at, id`, OWNER_USER.id);
      expect(audit.map((a) => a.description)).toEqual([`Turned on the authenticator app of ${OWNER_USER.email}`, `Switched off the authenticator app of ${OWNER_USER.email}`]);
    },
  },
  {
    title: "a lost phone: the app reset by an administrator of the same scope ends every session of the login; an administrator then sets up a new one; a manager resets nobody's",
    async run(app: SaveRouteApp) {
      // A manager is refused on every login, and nothing changes.
      const changes = await changesOfRun(app, async () => {
        for (const who of [APP_MANAGER, STAFF, TENANT_USER, ADMIN_TWO]) {
          const refused = await ok(app.request(MANAGER, "PATCH", `/manager/users/${who.id}/reset-app`), 403);
          expect(said(refused)).toBe("A manager does not reset anybody's authenticator app. An administrator of the Company does.");
        }
        // Nobody signed in, and a login that is not a manager, are refused by the mount's guards.
        for (const [actor, status] of [[null, 401], [TENANT_USER, 403], [OWNER_USER, 403]] as const) {
          const path = `/manager/users/${STAFF.id}/reset-app`;
          expect((await ok(app.request(actor, "PATCH", path), status)).body).toMatchObject({ success: false });
        }
      });
      nothingChanged(changes);
      // A Company's admin resets another admin's app: its sessions end; its next sign-in sets a new app up.
      const before = await appRow(app, ADMIN_TWO.id);
      await ok(app.request(ADMIN, "PATCH", `/admin/users/${ADMIN_TWO.id}/reset-app`));
      expect(await appRow(app, ADMIN_TWO.id)).toMatchObject({ enabled: false, pending: false, step: null, codes: [], sv: before.sv + 1 });
      expect(said(await ok(app.request(ADMIN_TWO, "GET", "/admin/users"), 401))).toBe("Token has been revoked. Please login again.");
      expect((await ok(signIn(app, ADMIN_TWO.email, PASSWORD))).body?.data).toMatchObject({ appEnrolmentRequired: true });
      // The old app's code is no use any more.
      expect((await ok(app.request(null, "POST", "/auth/login", { email: ADMIN_TWO.email, password: PASSWORD, appCode: appCode(ADMIN_TWO) }))).body?.data).toMatchObject({ appEnrolmentRequired: true });
      // A manager's app reset: the password alone signs in, until the manager sets one up again.
      await ok(app.request(ADMIN, "PATCH", `/admin/users/${APP_MANAGER.id}/reset-app`));
      expect((await ok(signIn(app, APP_MANAGER.email, PASSWORD))).body?.data).toEqual(expect.objectContaining({ token: expect.any(String) }));
      // Another Company's admin, and platform staff, may not reset a Company's login; platform staff reset their own kind.
      expect(said(await ok(app.request(D_ADMIN, "PATCH", `/admin/users/${ADMIN.id}/reset-app`), 404))).toBe(NOT_FOUND);
      expect(said(await ok(app.request(PLATFORM, "POST", `/global/user/reset-app/${ADMIN.id}`), 404))).toBe(NOT_FOUND);
      await ok(app.request(PLATFORM, "POST", `/global/user/reset-app/${PLATFORM_OTHER.id}`));
      expect((await ok(signIn(app, PLATFORM_OTHER.email, PASSWORD))).body?.data).toMatchObject({ appEnrolmentRequired: true });
      const rows = await app.raw.$queryRawUnsafe<Array<{ entity_id: string; user_id: string; description: string }>>(`SELECT entity_id, user_id, description FROM audit_log WHERE description LIKE 'Reset the authenticator app%' ORDER BY created_at, id`);
      expect(rows.map((r) => [r.entity_id, r.user_id])).toEqual([[ADMIN_TWO.id, ADMIN.id], [APP_MANAGER.id, ADMIN.id], [PLATFORM_OTHER.id, PLATFORM.id]]);
    },
  },
  {
    title: `one app code given twice at once, ${RUNS} runs: one sign-in; the other is refused as a wrong code`,
    async run(app: SaveRouteApp) {
      for (let run = 0; run < RUNS; run++) {
        await app.restore();
        const body = { email: ADMIN.email, password: PASSWORD, appCode: appCode(ADMIN, NOW.getTime()) };
        const race = await allAtOnce(app, [0, 1].map(() => () => app.request(null, "POST", "/auth/login", body)));
        expect(race.waited).toBe(2);
        oneWins(race.answers, 200, 401, APP_CODE_REFUSED);
        expect(await appRow(app, ADMIN.id)).toMatchObject({ step: stepAt(NOW.getTime()) });
        const wrong = await app.raw.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM audit_log WHERE action = 'LOGIN_FAILED' AND metadata->>'reason' = 'Wrong app code'`);
        expect(wrong[0].n).toBe(1);
      }
    },
  },
  {
    title: `one recovery code given twice at once, ${RUNS} runs: one sign-in, told 9 are left; the other is refused. Two different codes at once: both, and 8 left`,
    async run(app: SaveRouteApp) {
      for (let run = 0; run < RUNS; run++) {
        await app.restore();
        const same = await allAtOnce(app, [0, 1].map(() => () => app.request(null, "POST", "/auth/login", { email: ADMIN.email, password: PASSWORD, recoveryCode: RECOVERY[run] })));
        expect(same.waited).toBe(2);
        oneWins(same.answers, 200, 401, APP_CODE_REFUSED);
        expect(same.answers.find((a) => a.status === 200)?.body?.data.recoveryCodesLeft).toBe(9);
        expect((await appRow(app, ADMIN.id)).codes).toHaveLength(9);
        const two = await allAtOnce(app, [1, 2].map((k) => () => app.request(null, "POST", "/auth/login", { email: ADMIN.email, password: PASSWORD, recoveryCode: RECOVERY[(run + k) % 10] })));
        expect(statuses(two.answers)).toEqual([200, 200]);
        expect(two.answers.map((a) => a.body?.data.recoveryCodesLeft).sort()).toEqual([7, 8]);
        expect((await appRow(app, ADMIN.id)).codes).toHaveLength(7);
      }
    },
  },
  {
    title: `an app confirmed twice at once with its right code, ${RUNS} runs: one turns it on with its recovery codes; the other is refused`,
    async run(app: SaveRouteApp) {
      for (let run = 0; run < RUNS; run++) {
        await app.restore();
        const race = await allAtOnce(app, [0, 1].map(() => () => app.request(SETTING_UP, "POST", "/auth/app/confirm", { code: codeAt(PENDING_KEY, NOW.getTime()) })));
        expect(race.waited).toBe(2);
        oneWins(race.answers, 200, 409, "The app was set up or changed at the same moment. Look at your settings and try again.");
        const won = race.answers.find((a) => a.status === 200)!;
        expect((await appRow(app, SETTING_UP.id)).codes.sort()).toEqual((won.body?.data.recoveryCodes as string[]).map(recoveryCodeHash).sort());
        expect(await lockOf(app, SETTING_UP.id)).toEqual({ n: 0, until: null });
      }
    },
  },
];

/** The lock after wrong passwords: a try given back lifts only the lock it set itself. */
const lockAlso = [
  {
    title: "a try given back lifts only its own lock: a wrong try that locked the login meanwhile keeps it locked",
    async run(app: SaveRouteApp) {
      const lock = await import("@/lib/sign-in-lock");
      await app.raw.$executeRawUnsafe(`UPDATE "user" SET failed_sign_ins = 3 WHERE id = $1`, STAFF.id);
      const right = await lock.spendTry(app.raw, STAFF.id);
      expect(right).toEqual({ lockedUntil: null });
      // A wrong try between the right one's spend and its give-back: the fifth, so it locks.
      expect(await lock.spendTry(app.raw, STAFF.id)).toEqual({ lockedUntil: new Date(NOW.getTime() + 15 * MINUTE) });
      await lock.giveBack(app.raw, STAFF.id, right as { lockedUntil: Date | null });
      expect(await lockOf(app, STAFF.id)).toEqual({ n: 4, until: new Date(NOW.getTime() + 15 * MINUTE) });
      // The try that set the lock itself, given back, lifts it.
      await app.raw.$executeRawUnsafe(`UPDATE "user" SET failed_sign_ins = 4, sign_in_locked_until = NULL WHERE id = $1`, OWNER_USER.id);
      const own = await lock.spendTry(app.raw, OWNER_USER.id);
      expect(own).toEqual({ lockedUntil: new Date(NOW.getTime() + 15 * MINUTE) });
      await lock.giveBack(app.raw, OWNER_USER.id, own as { lockedUntil: Date | null });
      expect(await lockOf(app, OWNER_USER.id)).toEqual({ n: 4, until: null });
    },
  },
  {
    title: `a right password and a wrong one at once, ${RUNS} runs: the wrong one, the fifth, locks the login, and the right one's try given back does not lift it`,
    async run(app: SaveRouteApp) {
      for (let run = 0; run < RUNS; run++) {
        await app.restore();
        await app.raw.$executeRawUnsafe(`UPDATE "user" SET failed_sign_ins = 3 WHERE id = $1`, TWO_FACTOR.id);
        // The row is held; the right password (a code is still to come, so its try is given back) arrives first, the wrong
        // one second: the right one spends the fourth try, the wrong one the fifth, then the right one gives back.
        const waiting = `SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%failed_sign_ins%'`;
        const waitFor = async (n: number) => {
          let waited = 0;
          for (let i = 0; i < 400 && waited < n; i++) {
            await new Promise((r) => setTimeout(r, 10));
            [{ n: waited }] = await app.raw.$queryRawUnsafe<Array<{ n: number }>>(waiting);
          }
          return waited;
        };
        let answers: Array<Promise<Answer>> = [];
        await (app.raw as unknown as { $transaction(work: (tx: SaveRouteApp["raw"]) => Promise<void>, o: object): Promise<void> }).$transaction(async (tx) => {
          await tx.$queryRawUnsafe(`SELECT id FROM "user" WHERE id = $1 FOR UPDATE`, TWO_FACTOR.id);
          answers = [signIn(app, TWO_FACTOR.email, PASSWORD)];
          expect(await waitFor(1)).toBe(1);
          answers.push(signIn(app, TWO_FACTOR.email, "wrong-password"));
          expect(await waitFor(2)).toBe(2);
        }, { timeout: 30_000 });
        const [rightAnswer, wrongAnswer] = await Promise.all(answers);
        expect(rightAnswer.status, rightAnswer.text).toBe(200);
        expect(wrongAnswer.status).toBe(401);
        expect(await lockOf(app, TWO_FACTOR.id)).toEqual({ n: 4, until: new Date(NOW.getTime() + 15 * MINUTE) });
      }
    },
  },
];

// ------------------------------------------------------------------ a Company keeps one active administrator

const LAST_ADMIN = "This is the Company's last active administrator. Another administrator must sign in first, then try again.";
/** The statement src/platform/access/last-administrator.ts locks a Company's administrators with. */
const LOCKS_ADMINISTRATORS = "FOR NO KEY UPDATE OF u";
const EMPLOYEE = { [ADMIN.id]: hexId(0x6401), [ADMIN_TWO.id]: hexId(0x6402) };

/**
 * Hamar Homes with these active administrators only: of its others two are deleted, the rest switched off. Each is a
 * staff member with a login, and holds HODAN, so the routes by Building and of staff reach it too.
 */
async function administrators(app: SaveRouteApp, ...active: Actor[]) {
  const others = [ADMIN, ADMIN_TWO, SESSION.refresh, SESSION.logout, NO_APP_ADMIN].filter((u) => !active.includes(u)).map((u) => u.id);
  await app.raw.$executeRawUnsafe(`UPDATE "user" SET is_deleted = true WHERE id = ANY($1::text[])`, others.slice(0, 2));
  await app.raw.$executeRawUnsafe(`UPDATE "user" SET is_active = false WHERE id = ANY($1::text[])`, others.slice(2));
  for (const u of active) {
    await app.insert("staff_assignment", { id: `ad31${u.id.slice(-20)}`, company_id: C, user_id: u.id, building_id: HODAN, role: "MANAGER", is_active: true, updated_at: NOW });
    await app.insert("employee", { id: EMPLOYEE[u.id], company_id: C, user_id: u.id, full_name: u.name, email: u.email, role: "ADMIN", login_enabled: true, is_active: true, updated_at: NOW });
  }
}
const activeAdministrators = async (app: SaveRouteApp) =>
  (await app.raw.$queryRawUnsafe<Array<{ id: string }>>(`SELECT id FROM "user" WHERE company_id = $1 AND role = 'ADMIN' AND is_active AND NOT is_deleted ORDER BY id`, C)).map((r) => r.id);

/** These have signed in; the others never have (`last_login` is empty in the seed). */
const signedIn = (app: SaveRouteApp, ...logins: Actor[]) =>
  app.raw.$executeRawUnsafe(`UPDATE "user" SET last_login = '2026-11-01' WHERE id = ANY($1::text[])`, logins.map((u) => u.id));
const switchedOff = (app: SaveRouteApp) => app.raw.$executeRawUnsafe(`UPDATE "company" SET is_active = false WHERE id = $1`, C);
const companyIsOn = async (app: SaveRouteApp) => (await app.raw.$queryRawUnsafe<Array<{ is_active: boolean }>>(`SELECT is_active FROM "company" WHERE id = $1`, C))[0].is_active;

const NO_ADMIN = { success: false, error: "This Company has no active administrator, so it cannot be switched on.", code: "COMPANY_HAS_NO_ADMINISTRATOR" };
/** The two requests that switch a Company on. */
const SWITCH_ON: Array<[what: string, method: string, path: string, body?: unknown]> = [
  ["toggle-status", "PATCH", `/global/company/toggle-status/${C}`],
  ["update", "PUT", `/global/company/update/${C}`, { isActive: true, name: "Hamar Homes Ltd" }],
];

/** Every request that ends a login's time as an active administrator: what it does, and the request about `u`. */
type Removal = [what: string, ask: (u: Actor) => [method: string, path: string, body?: unknown]];
const COMPANY_USERS: Removal[] = [
  ["switched off by an edit", (u) => ["PUT", `/admin/users/${u.id}`, { isActive: false }]],
  ["made a manager", (u) => ["PUT", `/admin/users/${u.id}`, { role: "MANAGER", assignments: [HODAN] }]],
  ["switched off", (u) => ["PATCH", `/admin/users/${u.id}/status`, { isActive: false }]],
  ["deleted", (u) => ["DELETE", `/admin/users/${u.id}`]],
];
const BY_BUILDING: Removal[] = [
  ["switched off on the Building route", (u) => ["PUT", `/admin/branches/${HODAN}/users/${u.id}`, { isActive: false }]],
  ["made a manager on the Building route", (u) => ["PUT", `/admin/branches/${HODAN}/users/${u.id}`, { role: "MANAGER" }]],
  ["deleted on the Building route", (u) => ["DELETE", `/admin/branches/${HODAN}/users/${u.id}`]],
];
const AS_STAFF: Removal[] = [
  ["switched off on the staff route", (u) => ["PUT", `/admin/hrm/staff/${EMPLOYEE[u.id]}`, { isActive: false }]],
  ["made a manager on the staff route", (u) => ["PUT", `/admin/hrm/staff/${EMPLOYEE[u.id]}`, { role: "MANAGER" }]],
  ["given no login on the staff route", (u) => ["PUT", `/admin/hrm/staff/${EMPLOYEE[u.id]}`, { loginEnabled: false }]],
  ["deleted on the staff route", (u) => ["DELETE", `/admin/hrm/staff/${EMPLOYEE[u.id]}`]],
];
const BY_PLATFORM: Removal[] = [
  ["switched off by platform staff", (u) => ["PUT", `/global/user/update/${u.id}`, { isActive: false }]],
  ["deleted by platform staff", (u) => ["DELETE", `/global/user/delete/${u.id}`]],
];

const administratorsAlso = [
  {
    // An administrator does not switch off, delete or change the role of its own login on /admin/users, so there the last
    // one is reached only by two requests at once: the races below.
    title: "a Company's last active administrator is not switched off, deleted or given another role on the Building, staff and platform routes: 409, and every table stays as it was",
    async run(app: SaveRouteApp) {
      await administrators(app, ADMIN);
      for (const [by, removals] of [[ADMIN, [...BY_BUILDING, ...AS_STAFF]], [PLATFORM, BY_PLATFORM]] as const) {
        for (const [what, ask] of removals) {
          const changes = await changesOfRun(app, async () => {
            const answer = await app.request(by, ...ask(ADMIN));
            expect({ status: answer.status, body: answer.body }, what).toEqual({ status: 409, body: { success: false, error: LAST_ADMIN, code: "LAST_ADMINISTRATOR" } });
          });
          nothingChanged(changes);
        }
      }
      // What keeps the login an active administrator is saved as before.
      await ok(app.request(ADMIN, "PUT", `/admin/users/${ADMIN.id}`, { name: "Ahmed Ali" }));
      await ok(app.request(ADMIN, "PUT", `/admin/branches/${HODAN}/users/${ADMIN.id}`, { name: "Ahmed Ali", role: "ADMIN", isActive: true }));
      await ok(app.request(ADMIN, "PUT", `/admin/hrm/staff/${EMPLOYEE[ADMIN.id]}`, { fullName: "Ahmed Ali" }));
      await ok(app.request(PLATFORM, "PUT", `/global/user/update/${ADMIN.id}`, { name: "Ahmed Ali", isActive: true }));
      expect(await activeAdministrators(app)).toEqual([ADMIN.id]);
      // An administrator already switched off, and a login of another role, are changed as before.
      await ok(app.request(PLATFORM, "DELETE", `/global/user/delete/${NO_APP_ADMIN.id}`));
      await ok(app.request(ADMIN, "PATCH", `/admin/users/${STAFF.id}/status`, { isActive: false }));
      await ok(app.request(ADMIN, "DELETE", `/admin/users/${STAFF.id}`));
    },
  },
  {
    title: "an administrator is switched off, deleted or given another role on every route while the Company has another active one",
    async run(app: SaveRouteApp) {
      for (const [by, removals] of [[ADMIN, [...COMPANY_USERS, ...BY_BUILDING, ...AS_STAFF]], [PLATFORM, BY_PLATFORM]] as const) {
        for (const [what, ask] of removals) {
          await app.restore();
          await administrators(app, ADMIN, ADMIN_TWO);
          const answer = await app.request(by, ...ask(ADMIN_TWO));
          expect(answer.status, `${what}: ${answer.text}`).toBe(200);
          expect(await activeAdministrators(app), what).toEqual([ADMIN.id]);
        }
      }
    },
  },
  {
    title: "an administrator who has never signed in does not stand in for the last one who has: that one stays on every route, and the one who has not is switched off, deleted or given another role",
    async run(app: SaveRouteApp) {
      const ROUTES = [[ADMIN, [...BY_BUILDING, ...AS_STAFF]], [ADMIN_TWO, COMPANY_USERS], [PLATFORM, BY_PLATFORM]] as const;
      await administrators(app, ADMIN, ADMIN_TWO);
      await signedIn(app, ADMIN);
      for (const [by, removals] of ROUTES) {
        for (const [what, ask] of removals) {
          const changes = await changesOfRun(app, async () => {
            const answer = await app.request(by, ...ask(ADMIN));
            expect({ status: answer.status, body: answer.body }, what).toEqual({ status: 409, body: { success: false, error: LAST_ADMIN, code: "LAST_ADMINISTRATOR" } });
          });
          nothingChanged(changes);
        }
      }
      for (const [by, removals] of [[ADMIN, [...COMPANY_USERS, ...BY_BUILDING, ...AS_STAFF]], [PLATFORM, BY_PLATFORM]] as const) {
        for (const [what, ask] of removals) {
          await app.restore();
          await administrators(app, ADMIN, ADMIN_TWO);
          await signedIn(app, ADMIN);
          const answer = await app.request(by, ...ask(ADMIN_TWO));
          expect(answer.status, `${what}: ${answer.text}`).toBe(200);
          expect(await activeAdministrators(app), what).toEqual([ADMIN.id]);
        }
      }
    },
  },
  {
    title: "of two administrators who have both signed in, one is switched off, deleted or given another role on every route",
    async run(app: SaveRouteApp) {
      for (const [by, removals] of [[ADMIN, [...COMPANY_USERS, ...BY_BUILDING, ...AS_STAFF]], [PLATFORM, BY_PLATFORM]] as const) {
        for (const [what, ask] of removals) {
          await app.restore();
          await administrators(app, ADMIN, ADMIN_TWO);
          await signedIn(app, ADMIN, ADMIN_TWO);
          const answer = await app.request(by, ...ask(ADMIN_TWO));
          expect(answer.status, `${what}: ${answer.text}`).toBe(200);
          expect(await activeAdministrators(app), what).toEqual([ADMIN.id]);
        }
      }
    },
  },
  {
    title: `two administrators who have signed in, each deleted by the other at once, with a third who never has, ${RUNS} runs: one request wins; the other is refused 409, and one who has signed in is left`,
    async run(app: SaveRouteApp) {
      for (let run = 0; run < RUNS; run++) {
        await app.restore();
        await administrators(app, ADMIN, ADMIN_TWO);
        await app.raw.$executeRawUnsafe(`UPDATE "user" SET is_active = true, is_deleted = false WHERE id = $1`, NO_APP_ADMIN.id);
        await signedIn(app, ADMIN, ADMIN_TWO);
        const race = await allAtOnce(app, [[ADMIN, ADMIN_TWO], [ADMIN_TWO, ADMIN]].map(([by, whom]) => () => app.request(by, "DELETE", `/admin/users/${whom.id}`)), LOCKS_ADMINISTRATORS);
        expect(race.waited).toBe(2);
        oneWins(race.answers, 200, 409, LAST_ADMIN);
        const left = await activeAdministrators(app);
        expect(left).toHaveLength(2);
        expect(left).toContain(NO_APP_ADMIN.id);
      }
    },
  },
  ...[...COMPANY_USERS, ...BY_BUILDING, ...AS_STAFF].map(([what, ask]) => ({
    title: `two administrators, each ${what} by the other at once, ${RUNS} runs: one request wins; the other is refused 409, and one administrator is left`,
    async run(app: SaveRouteApp) {
      for (let run = 0; run < RUNS; run++) {
        await app.restore();
        await administrators(app, ADMIN, ADMIN_TWO);
        const race = await allAtOnce(app, [[ADMIN, ADMIN_TWO], [ADMIN_TWO, ADMIN]].map(([by, whom]) => () => app.request(by, ...ask(whom))), LOCKS_ADMINISTRATORS);
        expect(race.waited).toBe(2);
        oneWins(race.answers, 200, 409, LAST_ADMIN);
        expect(await activeAdministrators(app)).toHaveLength(1);
      }
    },
  })),
  ...([
    ["one switched off by platform staff while it deletes the other", [[PLATFORM, "PUT", `/global/user/update/${ADMIN.id}`, { isActive: false }], [ADMIN, "DELETE", `/admin/users/${ADMIN_TWO.id}`]]],
    ["one made a manager by the other while it deletes that one", [[ADMIN_TWO, "PUT", `/admin/users/${ADMIN.id}`, { role: "MANAGER", assignments: [HODAN] }], [ADMIN, "DELETE", `/admin/users/${ADMIN_TWO.id}`]]],
    ["one switched off and the other deleted, both by platform staff", [[PLATFORM, "PUT", `/global/user/update/${ADMIN.id}`, { isActive: false }], [PLATFORM, "DELETE", `/global/user/delete/${ADMIN_TWO.id}`]]],
  ] as Array<[string, Array<[Actor, string, string, unknown?]>]>).map(([what, asks]) => ({
    title: `two administrators, ${what}, at once, ${RUNS} runs: one request wins; the other is refused 409, and one administrator is left`,
    async run(app: SaveRouteApp) {
      for (let run = 0; run < RUNS; run++) {
        await app.restore();
        await administrators(app, ADMIN, ADMIN_TWO);
        const race = await allAtOnce(app, asks.map((ask) => () => app.request(...ask)), LOCKS_ADMINISTRATORS);
        expect(race.waited).toBe(2);
        oneWins(race.answers, 200, 409, LAST_ADMIN);
        expect(await activeAdministrators(app)).toHaveLength(1);
      }
    },
  })),
  {
    title: "platform staff switch off and delete the last active administrator of a Company that is switched off; its own people are still refused every save",
    async run(app: SaveRouteApp) {
      for (const [what, ask] of BY_PLATFORM) {
        await app.restore();
        await administrators(app, ADMIN);
        await ok(app.request(PLATFORM, "PATCH", `/global/company/toggle-status/${C}`));
        for (const [, own] of [...BY_BUILDING, ...AS_STAFF]) expect((await ok(app.request(ADMIN, ...own(ADMIN)), 403)).body?.code).toBe("COMPANY_READ_ONLY");
        const answer = await app.request(PLATFORM, ...ask(ADMIN));
        expect(answer.status, `${what}: ${answer.text}`).toBe(200);
        expect(await activeAdministrators(app), what).toEqual([]);
      }
    },
  },
  {
    title: "a Company switched on while platform staff delete its last active administrator: the delete waits for it and is refused 409",
    async run(app: SaveRouteApp) {
      await administrators(app, ADMIN);
      await app.raw.$executeRawUnsafe(`UPDATE "company" SET is_active = false WHERE id = $1`, C);
      const waiting = `SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%FOR SHARE OF c%'`;
      let [waited, answer] = [0, undefined as Promise<Answer> | undefined];
      await (app.raw as unknown as { $transaction(work: (tx: SaveRouteApp["raw"]) => Promise<void>, o: object): Promise<void> }).$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`UPDATE "company" SET is_active = true WHERE id = $1`, C);
        answer = app.request(PLATFORM, "DELETE", `/global/user/delete/${ADMIN.id}`);
        for (const end = Date.now() + STEP / 3; waited < 1 && Date.now() < end; ) {
          await new Promise((r) => setTimeout(r, 25));
          [{ n: waited }] = await app.raw.$queryRawUnsafe<Array<{ n: number }>>(waiting);
        }
      }, { timeout: STEP, maxWait: STEP });
      expect(waited).toBe(1);
      expect(await answer).toMatchObject({ status: 409, body: { success: false, error: LAST_ADMIN, code: "LAST_ADMINISTRATOR" } });
      expect(await activeAdministrators(app)).toEqual([ADMIN.id]);
    },
  },
  {
    title: "a Company with no active administrator is not switched on: 409, and every table stays as it was; its other changes, and switching a Company off, are saved as before",
    async run(app: SaveRouteApp) {
      await administrators(app);
      await switchedOff(app);
      for (const [what, ...ask] of SWITCH_ON) {
        const changes = await changesOfRun(app, async () => {
          const answer = await app.request(PLATFORM, ...ask);
          expect({ status: answer.status, body: answer.body }, what).toEqual({ status: 409, body: NO_ADMIN });
        });
        nothingChanged(changes);
      }
      await ok(app.request(PLATFORM, "PUT", `/global/company/update/${C}`, { name: "Hamar Homes Ltd", isActive: false }));
      await ok(app.request(PLATFORM, "PUT", `/global/company/update/${C}`, { name: "Hamar Homes" }));
      expect(await companyIsOn(app)).toBe(false);
      // One that is on already with no administrator is changed, and switched off, as before.
      await app.raw.$executeRawUnsafe(`UPDATE "company" SET is_active = true WHERE id = $1`, C);
      await ok(app.request(PLATFORM, "PUT", `/global/company/update/${C}`, { name: "Hamar Homes Ltd", isActive: true }));
      expect(await companyIsOn(app)).toBe(true);
      await ok(app.request(PLATFORM, "PATCH", `/global/company/toggle-status/${C}`));
      expect(await companyIsOn(app)).toBe(false);
    },
  },
  {
    title: "a Company is switched on when it has an active administrator, one who has never signed in too, and once platform staff switch an administrator's login on",
    async run(app: SaveRouteApp) {
      for (const [what, ...ask] of SWITCH_ON) {
        await app.restore();
        await administrators(app, ADMIN);
        await switchedOff(app);
        await ok(app.request(PLATFORM, "PUT", `/global/user/update/${ADMIN.id}`, { isActive: false }));
        expect((await ok(app.request(PLATFORM, ...ask), 409)).body, what).toEqual(NO_ADMIN);
        await ok(app.request(PLATFORM, "PUT", `/global/user/update/${ADMIN.id}`, { isActive: true }));
        await ok(app.request(PLATFORM, ...ask));
        expect(await companyIsOn(app), what).toBe(true);
      }
    },
  },
  ...SWITCH_ON.map(([what, ...ask]) => ({
    title: `a Company's last active administrator deleted by platform staff while the Company is switched on (${what}), at once, ${RUNS} runs: one request wins, and a Company that is on has an administrator`,
    async run(app: SaveRouteApp) {
      for (let run = 0; run < RUNS; run++) {
        await app.restore();
        await administrators(app, ADMIN);
        await switchedOff(app);
        const asks = [() => app.request(PLATFORM, ...ask), () => app.request(PLATFORM, "DELETE", `/global/user/delete/${ADMIN.id}`)];
        const race = await allAtOnce(app, run % 2 ? asks : [...asks].reverse(), " OF c", "company");
        expect(race.waited).toBe(2);
        oneWins(race.answers, 200, 409, NO_ADMIN.error, LAST_ADMIN);
        expect((await activeAdministrators(app)).length === 1).toBe(await companyIsOn(app));
      }
    },
  })),
  ...SWITCH_ON.map(([what, ...ask]) => ({
    title: `a Company switched on (${what}) while its last active administrator is being deleted: it waits for the delete and is refused 409`,
    async run(app: SaveRouteApp) {
      await administrators(app, ADMIN);
      await switchedOff(app);
      const waiting = `SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%FOR NO KEY UPDATE OF c%'`;
      let [waited, answer] = [0, undefined as Promise<Answer> | undefined];
      await (app.raw as unknown as { $transaction(work: (tx: SaveRouteApp["raw"]) => Promise<void>, o: object): Promise<void> }).$transaction(async (tx) => {
        await tx.$queryRawUnsafe(`SELECT id FROM "company" WHERE id = $1 FOR SHARE`, C);
        await tx.$executeRawUnsafe(`UPDATE "user" SET is_active = false, is_deleted = true WHERE id = $1`, ADMIN.id);
        answer = app.request(PLATFORM, ...ask);
        for (const end = Date.now() + STEP / 3; waited < 1 && Date.now() < end; ) {
          await new Promise((r) => setTimeout(r, 25));
          [{ n: waited }] = await app.raw.$queryRawUnsafe<Array<{ n: number }>>(waiting);
        }
      }, { timeout: STEP, maxWait: STEP });
      expect(waited).toBe(1);
      expect(await answer).toMatchObject({ status: 409, body: NO_ADMIN });
      expect(await companyIsOn(app)).toBe(false);
    },
  })),
];

const also = [
  ...administratorsAlso,
  {
    title: "PUT and PATCH /status of a Company's user: isActive is true or false; any other value answers 400 and changes no row",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        for (const isActive of ["false", "true", "", 0, 1, null, [], {}]) {
          for (const [who, path] of [
            [ADMIN, `/admin/users/${STAFF.id}`],
            [ADMIN, `/admin/users/${ADMIN.id}`], // the sender's own login
            [MANAGER, `/manager/users/${TENANT_USER.id}`],
          ] as const) {
            const answer = await app.request(who, "PUT", path, { name: "Another Name", isActive });
            expect([answer.status, answer.body], `PUT ${path} ${JSON.stringify(isActive)}`).toEqual([400, { success: false, error: "isActive must be true or false" }]);
            const status = await app.request(who, "PATCH", `${path}/status`, { isActive });
            expect(status.status, `PATCH ${path}/status ${JSON.stringify(isActive)}`).toBe(400);
          }
        }
      });
      nothingChanged(changes);
      // What is refused for who asks, or for whose login it is, is still said first.
      await ok(app.request(MANAGER, "PUT", `/manager/users/${STAFF.id}`, { isActive: "false" }), 403);
      expect(said(await ok(app.request(ADMIN, "PUT", `/admin/users/${D_STAFF.id}`, { isActive: "false" }), 404))).toBe(NOT_FOUND);
      // A real false switches the login off and ends its sessions; a real true switches it on again.
      const off = await changesOfRun(app, () => ok(app.request(ADMIN, "PUT", `/admin/users/${STAFF.id}`, { isActive: false })));
      expect(off.user.changed.map(({ before, after }) => [after.id, after.is_active, Number(after.session_version) - Number(before.session_version)])).toEqual([[STAFF.id, false, 1]]);
      const on = await changesOfRun(app, () => ok(app.request(ADMIN, "PUT", `/admin/users/${STAFF.id}`, { isActive: true })));
      expect(on.user.changed.map(({ after }) => [after.id, after.is_active])).toEqual([[STAFF.id, true]]);
    },
  },
  {
    title: "PUT of a Company's user: twoFactorEnabled is true or false; any other value answers 400 and changes no row; left out, it stays as it was",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        for (const twoFactorEnabled of ["false", "true", "", 0, 1, null, [], {}]) {
          for (const [who, path] of [
            [ADMIN, `/admin/users/${STAFF.id}`], // its second step is off
            [ADMIN, `/admin/users/${TWO_FACTOR.id}`], // its second step is on
            [ADMIN, `/admin/users/${ADMIN.id}`], // the sender's own login
            [MANAGER, `/manager/users/${TENANT_USER.id}`],
          ] as const) {
            const answer = await app.request(who, "PUT", path, { name: "Another Name", twoFactorEnabled });
            expect([answer.status, answer.body], `PUT ${path} ${JSON.stringify(twoFactorEnabled)}`).toEqual([400, { success: false, error: "twoFactorEnabled must be true or false" }]);
          }
        }
      });
      nothingChanged(changes);
      // What is refused for who asks, or for whose login it is, is still said first.
      await ok(app.request(MANAGER, "PUT", `/manager/users/${STAFF.id}`, { twoFactorEnabled: "false" }), 403);
      expect(said(await ok(app.request(ADMIN, "PUT", `/admin/users/${D_STAFF.id}`, { twoFactorEnabled: "false" }), 404))).toBe(NOT_FOUND);
      // A real true switches it on and a real false off, on both mounts; left out, a login keeps what it had.
      const stepAfter = async (who: Actor, path: string, body: object) =>
        (await changesOfRun(app, () => ok(app.request(who, "PUT", path, body)))).user.changed.map(({ after }) => [after.id, after.name, after.two_factor_enabled]);
      for (const [who, path, login] of [[ADMIN, "/admin/users", STAFF], [MANAGER, "/manager/users", TENANT_USER]] as const) {
        expect(await stepAfter(who, `${path}/${login.id}`, { twoFactorEnabled: true })).toEqual([[login.id, login.name, true]]);
        expect(await stepAfter(who, `${path}/${login.id}`, { name: "Another Name" })).toEqual([[login.id, "Another Name", true]]);
        expect(await stepAfter(who, `${path}/${login.id}`, { twoFactorEnabled: false })).toEqual([[login.id, "Another Name", false]]);
      }
    },
  },
  {
    title: "a manager reads a colleague who also manages another Building: of the colleague's Buildings, only his own; an administrator reads both",
    async run(app: SaveRouteApp) {
      // Mahad manages Hodan with Hassan, and now Bakara too, which Hassan does not manage.
      await app.raw.$executeRawUnsafe(`INSERT INTO staff_assignment (id, company_id, user_id, building_id, role, is_active, is_deleted, created_at, updated_at) SELECT $1, company_id, user_id, $2, role, true, false, created_at, updated_at FROM staff_assignment WHERE user_id = $3 AND building_id = $4`, hexId(0xa5f1), BAKARA, STAFF.id, HODAN);
      const buildingsOf = async (who: Actor, mount: string, login: Actor) => {
        const list = await ok(app.request(who, "GET", `/${mount}/users`));
        const one = await ok(app.request(who, "GET", `/${mount}/users/${login.id}`));
        const listed = list.body?.data.find((u: { id: string }) => u.id === login.id);
        expect(listed, "the list and the one read say the same").toEqual(one.body?.data);
        return (listed.staffAssignments as Array<{ buildingId: string; building: { id: string } }>).map((a) => (expect(a.building.id).toBe(a.buildingId), a.buildingId)).sort();
      };
      expect(await buildingsOf(MANAGER, "manager", STAFF)).toEqual([HODAN]);
      expect(await buildingsOf(OTHER_MANAGER, "manager", STAFF)).toEqual([BAKARA]);
      expect(await buildingsOf(STAFF, "manager", STAFF)).toEqual([HODAN, BAKARA].sort());
      expect(await buildingsOf(ADMIN, "admin", STAFF)).toEqual([HODAN, BAKARA].sort());
    },
  },
  ...appAlso,
  ...lockAlso,
  {
    title: "a Building's logins are not behind the Property Management gate: without that Module a Company still adds, changes and removes them",
    async run(app: SaveRouteApp) {
      await app.raw.$executeRawUnsafe(`DELETE FROM platform_entitlements WHERE company_id = '${C}' AND capability = 'pm'`);
      // The Module is off: a save that is behind the gate is refused.
      expect((await ok(app.request(ADMIN, "POST", "/admin/maintenance-requests", {}), 403)).body?.code).toBe("MODULE_DISABLED");
      const added = await ok(app.request(ADMIN, "POST", `/admin/branches/${HODAN}/users`, NEW_BRANCH_USER), 201);
      await ok(app.request(ADMIN, "PUT", `/admin/branches/${HODAN}/users/${added.body?.data.id}`, { name: "Deeqa Omar" }));
      await ok(app.request(ADMIN, "DELETE", `/admin/branches/${HODAN}/users/${added.body?.data.id}`));
    },
  },
  {
    title: "five wrong passwords lock a login for 15 minutes: a right one then is refused in the same words as an unknown address; the lock is not lengthened, and runs out",
    async run(app: SaveRouteApp) {
      try {
        // Four wrong, then the right one: it signs in, and the count is cleared.
        for (let i = 1; i <= 4; i++) {
          expect((await ok(signIn(app, ADMIN.email, `wrong-password-${i}`), 401)).body.error).toBe(SIGN_IN_REFUSED);
          expect(await lockOf(app, ADMIN.id)).toEqual({ n: i, until: null });
        }
        await ok(signIn(app, ADMIN.email, PASSWORD));
        expect(await lockOf(app, ADMIN.id)).toEqual({ n: 0, until: null });

        // Five wrong: the fifth locks it until 15 minutes on.
        for (let i = 1; i <= 5; i++) await ok(signIn(app, ADMIN.email, `wrong-password-${i}`), 401);
        const lockedUntil = new Date(NOW.getTime() + 15 * MINUTE);
        expect(await lockOf(app, ADMIN.id)).toEqual({ n: 5, until: lockedUntil });

        // Locked: the right password, a wrong one and an unknown address are answered alike, and the lock does not grow.
        vi.setSystemTime(new Date(NOW.getTime() + 14 * MINUTE));
        const answers = await Promise.all([signIn(app, ADMIN.email, PASSWORD), signIn(app, ADMIN.email, "wrong-password-6"), signIn(app, "nobody@example.test", PASSWORD)]);
        for (const a of answers) expect({ status: a.status, body: a.body }).toEqual({ status: 401, body: { success: false, error: SIGN_IN_REFUSED, code: "INVALID_CREDENTIALS" } });
        expect(new Set(answers.map((a) => a.text)).size).toBe(1);
        expect(await lockOf(app, ADMIN.id)).toEqual({ n: 5, until: lockedUntil });
        const audit = await app.raw.$queryRawUnsafe<Array<{ reason: string }>>(`SELECT metadata->>'reason' AS reason FROM audit_log WHERE action = 'LOGIN_FAILED' AND metadata->>'email' = $1 ORDER BY created_at, id`, ADMIN.email);
        expect(audit.filter((a) => a.reason === "Login locked")).toHaveLength(2);

        // The lock has run out: a wrong password starts the count again at one; the right one signs in and clears it.
        vi.setSystemTime(new Date(lockedUntil.getTime() + 1_000));
        await ok(signIn(app, ADMIN.email, "wrong-password-7"), 401);
        expect(await lockOf(app, ADMIN.id)).toEqual({ n: 1, until: null });
        await ok(signIn(app, ADMIN.email, PASSWORD));
        expect(await lockOf(app, ADMIN.id)).toEqual({ n: 0, until: null });
      } finally {
        vi.setSystemTime(NOW);
      }
    },
  },
  {
    title: "a right password that does not finish signing in is not a wrong try: a login switched off, and one sent a code",
    async run(app: SaveRouteApp) {
      await app.raw.$executeRawUnsafe(`UPDATE "user" SET failed_sign_ins = 4 WHERE id IN ($1, $2)`, STAFF.id, TWO_FACTOR.id);
      await ok(app.request(ADMIN, "PATCH", `/admin/users/${STAFF.id}/status`, { isActive: false }));
      await ok(signIn(app, STAFF.email, PASSWORD), 403);
      expect(await lockOf(app, STAFF.id)).toEqual({ n: 4, until: null });
      await ok(signIn(app, TWO_FACTOR.email, PASSWORD));
      expect(await lockOf(app, TWO_FACTOR.id)).toEqual({ n: 4, until: null });
    },
  },
  {
    title: "a wrong e-mailed code is a wrong try of the login, and a locked login does not finish signing in with the right code",
    async run(app: SaveRouteApp) {
      const wrong = otp.code === "111111" ? "222222" : "111111";
      for (let i = 1; i <= 4; i++) {
        const a = await ok(app.request(null, "POST", "/auth/verify-otp", { email: TWO_FACTOR.email, otp: wrong }), 401);
        expect(said(a)).toBe(`Invalid OTP. ${5 - i} attempt${5 - i === 1 ? "" : "s"} remaining.`);
        expect(await lockOf(app, TWO_FACTOR.id)).toEqual({ n: i, until: null });
      }
      // A fifth wrong try, a password this time, locks it; the code it was sent no longer signs it in.
      await ok(signIn(app, TWO_FACTOR.email, "wrong-password"), 401);
      expect((await lockOf(app, TWO_FACTOR.id)).n).toBe(5);
      const changes = await changesOfRun(app, async () => {
        const refused = await ok(app.request(null, "POST", "/auth/verify-otp", { email: TWO_FACTOR.email, otp: otp.code }), 401);
        expect(refused.body).toEqual({ success: false, error: SIGN_IN_REFUSED, code: "INVALID_CREDENTIALS" });
      });
      nothingChanged(changes);
    },
  },
  {
    title: "a new password unlocks a login: set by its administrator, and signed in with at once",
    async run(app: SaveRouteApp) {
      for (let i = 1; i <= 5; i++) await ok(signIn(app, STAFF.email, `wrong-password-${i}`), 401);
      expect((await lockOf(app, STAFF.id)).n).toBe(5);
      await ok(app.request(ADMIN, "PUT", `/admin/users/${STAFF.id}`, { password: NEW_PASSWORD }));
      expect(await lockOf(app, STAFF.id)).toEqual({ n: 0, until: null });
      await ok(signIn(app, STAFF.email, NEW_PASSWORD));
    },
  },
  {
    title: "the current password asked to change one is a try too: a wrong one counts, and a locked login is refused unread",
    async run(app: SaveRouteApp) {
      const change = (currentPassword: string) =>
        app.request(ADMIN, "POST", "/settings/reset-password", { currentPassword, newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD });
      expect(said(await ok(change("wrong-password"), 401))).toBe("Current password is incorrect");
      expect(await lockOf(app, ADMIN.id)).toEqual({ n: 1, until: null });
      await app.raw.$executeRawUnsafe(`UPDATE "user" SET failed_sign_ins = 5, sign_in_locked_until = $2::timestamptz AT TIME ZONE 'UTC' WHERE id = $1`, ADMIN.id, new Date(NOW.getTime() + MINUTE).toISOString());
      const changes = await changesOfRun(app, async () => {
        const locked = await ok(change(PASSWORD), 423);
        expect(locked.body).toEqual({ success: false, error: SIGN_IN_REFUSED, code: "LOGIN_LOCKED" });
      });
      nothingChanged(changes);
    },
  },
  {
    title: `twenty wrong passwords at once, ${RUNS} runs: five are tried, the fifth locks the login, and every answer is the same`,
    async run(app: SaveRouteApp) {
      for (let run = 0; run < RUNS; run++) {
        await app.restore();
        // The login's row is held while the twenty arrive, so they meet at the statement that spends a try.
        const waiting = `SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%failed_sign_ins%'`;
        let answers: Array<Promise<Answer>> = [];
        let waited = 0;
        await (app.raw as unknown as { $transaction(work: (tx: SaveRouteApp["raw"]) => Promise<void>, o: object): Promise<void> }).$transaction(async (tx) => {
          await tx.$queryRawUnsafe(`SELECT id FROM "user" WHERE id = $1 FOR UPDATE`, ADMIN.id);
          answers = Array.from({ length: 20 }, (_, i) => signIn(app, ADMIN.email, `wrong-password-${i}`));
          for (let i = 0; i < 400 && waited < 2; i++) {
            await new Promise((r) => setTimeout(r, 10));
            [{ n: waited }] = await app.raw.$queryRawUnsafe<Array<{ n: number }>>(waiting);
          }
        }, { timeout: 30_000 });
        expect(waited, "tries met at the row").toBeGreaterThanOrEqual(2);
        const done = await Promise.all(answers);
        expect(new Set(done.map((a) => `${a.status} ${a.text}`))).toEqual(new Set([`401 ${JSON.stringify({ success: false, error: SIGN_IN_REFUSED, code: "INVALID_CREDENTIALS" })}`]));
        expect(await lockOf(app, ADMIN.id)).toEqual({ n: 5, until: new Date(NOW.getTime() + 15 * MINUTE) });
        const reasons = await app.raw.$queryRawUnsafe<Array<{ reason: string; n: number }>>(`SELECT metadata->>'reason' AS reason, count(*)::int AS n FROM audit_log WHERE action = 'LOGIN_FAILED' GROUP BY 1 ORDER BY 1`);
        expect(reasons).toEqual([{ reason: "Invalid password", n: 5 }, { reason: "Login locked", n: 15 }]);
      }
    },
  },
  {
    title: `two platform administrators switching each other off at once, ${RUNS} runs: one is switched off; the other is refused 409, and one is left`,
    async run(app: SaveRouteApp) {
      for (let run = 0; run < RUNS; run++) {
        await app.restore();
        // Both pass sign-in and wait at the lock the switch-off takes; then one goes, and the other counts what is left.
        const waiting = `SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted`;
        let answers: Array<Promise<Answer>> = [];
        let waited = 0;
        await (app.raw as unknown as { $transaction(work: (tx: SaveRouteApp["raw"]) => Promise<void>, o: object): Promise<void> }).$transaction(async (tx) => {
          await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext('sukaan:platform-admins'))`);
          answers = [[PLATFORM, PLATFORM_OTHER], [PLATFORM_OTHER, PLATFORM]].map(([who, whom]) => app.request(who, "PUT", `/global/user/update/${whom.id}`, { isActive: false }));
          for (let i = 0; i < 400 && waited < 2; i++) {
            await new Promise((r) => setTimeout(r, 10));
            [{ n: waited }] = await app.raw.$queryRawUnsafe<Array<{ n: number }>>(waiting);
          }
        }, { timeout: 30_000 });
        expect(waited).toBe(2);
        const done = await Promise.all(answers);
        oneWins(done, 200, 409, "This is the last platform administrator, so it cannot be switched off");
        const [left] = await app.raw.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM "user" WHERE role = 'GLOBAL_ADMIN' AND is_active AND NOT is_deleted`);
        expect(left.n).toBe(1);
      }
    },
  },
  {
    title: "a sign-in refused: 401 in one sentence for a wrong password and an unknown address, and a row of the refusal in the audit log",
    async run(app: SaveRouteApp) {
      for (const body of [{ email: ADMIN.email, password: "wrong-password" }, { email: "nobody@example.test", password: PASSWORD }]) {
        const changes = await changesOfRun(app, async () => {
          const refused = await ok(app.request(null, "POST", "/auth/login", body), 401);
          expect(refused.body).toEqual({ success: false, error: SIGN_IN_REFUSED, code: "INVALID_CREDENTIALS" });
        });
        // A wrong password is a try of the login it names; an address no login has names no row.
        expect(Object.keys(changes).sort()).toEqual(body.email === ADMIN.email ? ["audit_log", "user"] : ["audit_log"]);
        if (body.email === ADMIN.email) expect(changes.user.changed.map((c) => [c.after.id, c.after.failed_sign_ins, c.after.updated_at])).toEqual([[ADMIN.id, 1, changes.user.changed[0].before.updated_at]]);
        expect(changes.audit_log.added).toEqual([expect.objectContaining({ action: "LOGIN_FAILED", entity_type: "USER", user_id: null, company_id: null })]);
        expect(JSON.stringify(changes.audit_log.added)).not.toContain(body.password);
      }
    },
  },
  {
    title: "a sign-in by a login made inactive or deleted is refused, and the row of the refusal names no password",
    async run(app: SaveRouteApp) {
      await ok(app.request(ADMIN, "PATCH", `/admin/users/${STAFF.id}/status`, { isActive: false }));
      const inactive = await ok(app.request(null, "POST", "/auth/login", { email: STAFF.email, password: PASSWORD }), 403);
      expect(said(inactive)).toBe("Login access is disabled. Contact your administrator.");
      await ok(app.request(ADMIN, "DELETE", `/admin/users/${OWNER_USER.id}`));
      const deleted = await ok(app.request(null, "POST", "/auth/login", { email: OWNER_USER.email, password: PASSWORD }), 401);
      expect(said(deleted)).toBe(SIGN_IN_REFUSED);
    },
  },
  {
    title: "a login with a second step is sent a code by the Company's e-mail and given no token until it is entered",
    async run(app: SaveRouteApp) {
      vi.setSystemTime(new Date(NOW.getTime() + 20 * 60_000));
      try {
        const codesBefore = issued.length;
        const changes = await changesOfRun(app, async () => {
          const asked = await ok(app.request(null, "POST", "/auth/login", { email: TWO_FACTOR.email, password: PASSWORD }));
          // The code this sign-in made is recorded where it was made, so the answer above was read for it.
          expect(issued.length).toBe(codesBefore + 1);
          expect(asked.body?.data).toMatchObject({ otpSent: true, email: TWO_FACTOR.email, channel: "email" });
          expect(asked.body?.data).not.toHaveProperty("token");
          expect(app.sent).toEqual([{ provider: "resend", from: "Hamar Homes <office@example.test>", to: [TWO_FACTOR.email], subject: "Your sign-in verification code" }]);
        });
        nothingChanged(changes);
      } finally {
        vi.setSystemTime(NOW);
      }
    },
  },
  {
    title: "a session ended by signing out is refused after, and refreshing a session ends the token it was asked with",
    async run(app: SaveRouteApp) {
      // A token is signed to the second: each sign-in is a minute after the last, so each is a token of its own.
      let minute = 0;
      const login = async () => {
        vi.setSystemTime(new Date(NOW.getTime() + ++minute * 60_000));
        return String((await ok(app.request(null, "POST", "/auth/login", loginBody(ADMIN.email)))).body?.data.token);
      };
      try {
        const first = await login();
        await ok(withToken(app, first, "POST", "/auth/logout"));
        const after = await ok(withToken(app, first, "POST", "/admin/messages", {}), 401);
        expect(said(after)).toBe("Token has been revoked. Please login again.");
        const second = await login();
        vi.setSystemTime(new Date(NOW.getTime() + ++minute * 60_000));
        const refreshed = String((await ok(withToken(app, second, "POST", "/auth/refresh"))).body?.data.token);
        expect(said(await ok(withToken(app, second, "POST", "/auth/refresh"), 401))).toBe("Token has been revoked. Please login again.");
        vi.setSystemTime(new Date(NOW.getTime() + ++minute * 60_000));
        await ok(withToken(app, refreshed, "POST", "/auth/refresh"));
      } finally {
        vi.setSystemTime(NOW);
      }
    },
  },
  {
    title: "an invitation link refused: a password the rules refuse, and a link that is not one, unknown, used or expired; nothing changes",
    async run(app: SaveRouteApp) {
      const refusals: Array<[why: string, token: string, body: unknown, status: number, error: string]> = [
        ["a password with no digit", TOKEN.open, { newPassword: "No-digits-here!", confirmPassword: "No-digits-here!" }, 400, "Invalid password"],
        ["two passwords that differ", TOKEN.open, { ...ACCEPT, confirmPassword: "Another-pass-3!" }, 400, "Invalid password"],
        ["a token that is not one", "not-a-token", ACCEPT, 404, NO_LONGER_VALID],
        ["a token nobody was given", TOKEN.unknown, ACCEPT, 404, NO_LONGER_VALID],
        ["a token used already", TOKEN.used, ACCEPT, 410, NO_LONGER_VALID],
        ["a token that has expired", TOKEN.expired, ACCEPT, 410, NO_LONGER_VALID],
      ];
      for (const [why, token, body, status, error] of refusals) {
        const changes = await changesOfRun(app, async () => {
          const refused = await ok(app.request(null, "POST", `/auth/invitation/${token}/accept`, body), status);
          expect(said(refused), why).toBe(error);
        });
        nothingChanged(changes);
      }
    },
  },
  {
    title: "an invitation refused: a Company's admin, nobody signed in, and a login nobody has; nothing changes and nothing is sent",
    async run(app: SaveRouteApp) {
      const refusals: Array<[who: Actor | null, id: string, status: number, error: string]> = [
        [ADMIN, STAFF.id, 403, WRONG_ROLE],
        [null, STAFF.id, 401, "Access denied. No token provided."],
        [PLATFORM, hexId(0xa3ff), 404, "Login not found"],
      ];
      for (const [who, id, status, error] of refusals) {
        const changes = await changesOfRun(app, async () => {
          expect(said(await ok(app.request(who, "POST", `/global/user/invite/${id}`), status))).toBe(error);
        });
        nothingChanged(changes);
      }
      expect(app.sent).toEqual([]);
    },
  },
  {
    title: "sign-out with no token answers 200 and changes nothing (it is open, so a client can always clear its session)",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        const answer = await ok(app.request(null, "POST", "/auth/logout"));
        expect(answer.body).toMatchObject({ success: true, code: "LOGOUT_SUCCESS" });
      });
      nothingChanged(changes);
    },
  },
  {
    title: "the admin chat query refuses nobody signed in, a manager, a Tenant's and an Owner's login, and a message too short or too long; nothing changes",
    async run(app: SaveRouteApp) {
      const ask = { message: "How many units are vacant?" };
      const refusals: Array<[why: string, who: Actor | null, body: unknown, status: number, error: string]> = [
        ["nobody signed in", null, ask, 401, "Access denied. No token provided."],
        ["a manager", MANAGER, ask, 403, WRONG_ROLE],
        ["a Tenant's login", TENANT_USER, ask, 403, WRONG_ROLE],
        ["an Owner's login", OWNER_USER, ask, 403, WRONG_ROLE],
        ["an empty message", ADMIN, { message: "" }, 400, "Invalid chat request or AI query plan"],
        ["a message too long", ADMIN, { message: "x".repeat(1501) }, 400, "Invalid chat request or AI query plan"],
      ];
      for (const [why, who, body, status, error] of refusals) {
        const changes = await changesOfRun(app, async () => {
          expect(said(await ok(app.request(who, "POST", "/admin/chat/query", body), status)), why).toBe(error);
        });
        nothingChanged(changes);
      }
    },
  },
  {
    title: "the admin chat query answers what the AI provider planned and wrote, in the provider's words or, when they fail, in its own; nothing changes",
    async run(app: SaveRouteApp) {
      const plan = { intent: "sales_summary", timeRange: { type: "yesterday" }, filters: {}, limit: 5 };
      const says = (text: string) => ({ data: { candidates: [{ content: { parts: [{ text }] } }] } });
      const provider = vi.spyOn(axios, "post");
      const query = (status: number) => ok(app.request(ADMIN, "POST", "/admin/chat/query", { message: "What did we sell yesterday?", context: { timezone: "Africa/Mogadishu", buildingId: HODAN } }), status);
      try {
        const changes = await changesOfRun(app, async () => {
          provider.mockResolvedValueOnce(says(JSON.stringify(plan))).mockResolvedValueOnce(says("Nothing was sold yesterday."));
          const answered = await query(200);
          expect(answered.body).toMatchObject({ success: true, answer: "Nothing was sold yesterday.", intent: "sales_summary", dataPreview: { salesCount: 0, totalSales: 0 }, meta: { model: expect.any(String) } });
          expect(provider).toHaveBeenCalledTimes(2);
          expect(JSON.stringify(provider.mock.calls[0][1])).toContain("What did we sell yesterday?");
          expect(answered.text).not.toContain(process.env.GEMINI_API_KEY);

          provider.mockResolvedValueOnce(says(JSON.stringify(plan))).mockRejectedValue(new Error("the provider is away"));
          expect(((await query(200)).body as { answer?: string }).answer).toMatch(/^Intent: sales_summary\nData: \{/);

          expect((await query(500)).body).toMatchObject({ success: false, error: "Failed to process chat request" });

          provider.mockReset().mockResolvedValueOnce(says(JSON.stringify({ ...plan, intent: "delete_everything" })));
          expect(said(await query(400))).toBe("Invalid chat request or AI query plan");
        });
        nothingChanged(changes);
      } finally {
        provider.mockRestore();
      }
    },
  },
  {
    title: "a message by e-mail when the Company has none set up is kept as FAILED, and nothing is sent",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        const refused = await ok(app.request(D_ADMIN, "POST", "/admin/messages", { channel: "EMAIL", subject: "Lease", body: "Ready", to: "tenant.foreign@example.test" }), 400);
        expect(said(refused)).toBe("Email is not configured for this company");
      });
      expect(changes.outbound_message.added).toEqual([expect.objectContaining({ company_id: D, status: "FAILED", error: "Email is not configured for this company" })]);
      expect(app.sent).toEqual([]);
    },
  },
  {
    title: "an invitation when the platform has no e-mail: 503, and the open invitation is left as it was",
    async run(app: SaveRouteApp) {
      await app.raw.$executeRawUnsafe(`UPDATE platform_integration_settings SET resend_api_key_encrypted = NULL`);
      const changes = await changesOfRun(app, async () => {
        const refused = await ok(app.request(PLATFORM, "POST", `/global/user/invite/${STAFF.id}`), 503);
        expect(refused.body).toMatchObject({ success: false, code: "PLATFORM_EMAIL_NOT_CONFIGURED" });
      });
      nothingChanged(changes);
      expect(app.sent).toEqual([]);
    },
  },
  // ---------------------------------------------------------------- sessions, codes and staff logins
  {
    title: "a password set ends every session of the login: its tokens are refused, a token signed out before stays refused, and a new sign-in works",
    async run(app: SaveRouteApp) {
      let minute = 0;
      const login = async (password: string, status = 200) => {
        vi.setSystemTime(new Date(NOW.getTime() + ++minute * 60_000));
        return (await ok(app.request(null, "POST", "/auth/login", loginBody(PLATFORM_OTHER.email, password)), status)).body?.data?.token as string;
      };
      // A token that is let in answers the probe 400 (an empty body); one that is not is refused before it.
      const probe = (token: string) => withToken(app, token, "POST", "/global/user/setup", {});
      const REVOKED = "Token has been revoked. Please login again.";
      try {
        const [signedOut, live] = [await login(PASSWORD), await login(PASSWORD)];
        await ok(withToken(app, signedOut, "POST", "/auth/logout"));
        await ok(probe(live), 400);
        await ok(app.request(PLATFORM, "PUT", `/global/user/update/${PLATFORM_OTHER.id}`, { password: NEW_PASSWORD }));
        for (const token of [live, signedOut]) expect(said(await ok(probe(token), 401))).toBe(REVOKED);
        await login(PASSWORD, 401);
        const fresh = await login(NEW_PASSWORD);
        await ok(probe(fresh), 400);
        expect(said(await ok(withToken(app, live, "POST", "/auth/refresh"), 401))).toBe(REVOKED);
      } finally {
        vi.setSystemTime(NOW);
      }
    },
  },
  {
    title: "a login switched off and on again, on the Company route and the platform route: its old tokens stay refused",
    async run(app: SaveRouteApp) {
      const REVOKED = "Token has been revoked. Please login again.";
      let minute = 0;
      const login = async (email: string) => {
        vi.setSystemTime(new Date(NOW.getTime() + ++minute * 60_000));
        return String((await ok(app.request(null, "POST", "/auth/login", loginBody(email)))).body?.data.token);
      };
      try {
        await signedIn(app, ADMIN);
        const company = await login(ADMIN_TWO.email);
        await ok(app.request(ADMIN, "PATCH", `/admin/users/${ADMIN_TWO.id}/status`, { isActive: false }));
        await ok(app.request(ADMIN, "PATCH", `/admin/users/${ADMIN_TWO.id}/status`, { isActive: true }));
        expect(said(await ok(withToken(app, company, "POST", "/admin/messages", {}), 401))).toBe(REVOKED);
        const platform = await login(PLATFORM_OTHER.email);
        await ok(app.request(PLATFORM, "PUT", `/global/user/update/${PLATFORM_OTHER.id}`, { isActive: false }));
        await ok(app.request(PLATFORM, "PUT", `/global/user/update/${PLATFORM_OTHER.id}`, { isActive: true }));
        expect(said(await ok(withToken(app, platform, "POST", "/global/user/setup", {}), 401))).toBe(REVOKED);
      } finally {
        vi.setSystemTime(NOW);
      }
    },
  },
  {
    title: "a manager made an administrator, on the Company route and the Building route: its old token is refused, refresh included, and its next sign-in sets up the app; an administrator made a manager is signed out too",
    async run(app: SaveRouteApp) {
      const REVOKED = "Token has been revoked. Please login again.";
      let minute = 0;
      const login = async (email: string) => {
        vi.setSystemTime(new Date(NOW.getTime() + ++minute * 60_000));
        return String((await ok(app.request(null, "POST", "/auth/login", loginBody(email)))).body?.data.token);
      };
      const sv = async (id: string) => (await appRow(app, id)).sv;
      try {
        for (const [who, promote] of [
          [STAFF, () => app.request(ADMIN, "PUT", `/admin/users/${STAFF.id}`, { role: "ADMIN" })],
          [BAKARA_STAFF, () => app.request(ADMIN, "PUT", `/admin/branches/${BAKARA}/users/${BAKARA_STAFF.id}`, { role: "ADMIN" })],
        ] as const) {
          const token = await login(who.email);
          await ok(withToken(app, token, "POST", "/auth/refresh"));
          const before = await sv(who.id);
          await ok(promote());
          expect(await sv(who.id), who.name).toBe(before + 1);
          expect(said(await ok(withToken(app, token, "POST", "/admin/messages", {}), 401))).toBe(REVOKED);
          expect(said(await ok(withToken(app, token, "POST", "/auth/refresh"), 401))).toBe(REVOKED);
          expect((await ok(signIn(app, who.email, PASSWORD))).body?.data).toMatchObject({ appEnrolmentRequired: true });
        }
        // The way down ends the sessions too; a change that keeps the role does not.
        const admin = await login(ADMIN_TWO.email);
        await ok(app.request(ADMIN, "PUT", `/admin/users/${ADMIN_TWO.id}`, { name: "Khadar Renamed", role: "ADMIN" }));
        await ok(withToken(app, admin, "POST", "/admin/messages", {}), 400);
        await ok(app.request(ADMIN, "PUT", `/admin/users/${ADMIN_TWO.id}`, { role: "MANAGER", assignments: [HODAN] }));
        expect(said(await ok(withToken(app, admin, "POST", "/auth/refresh"), 401))).toBe(REVOKED);
      } finally {
        vi.setSystemTime(NOW);
      }
    },
  },
  {
    title: "SMS_CREDENTIALS_KEY changed: an administrator's app it cannot open counts as none, its sessions end and the next sign-in sets up a new one; anybody else's is refused; each raises an alarm",
    async run(app: SaveRouteApp) {
      const REVOKED = "Token has been revoked. Please login again.";
      const alarms = async () =>
        app.raw.$queryRawUnsafe<Array<{ entity_id: string; description: string; company_id: string | null }>>(
          `SELECT entity_id, description, company_id FROM audit_log WHERE action = 'PROCESS_FAULT' AND entity_id = 'APP_SECRET_UNREADABLE' ORDER BY created_at, id`,
        );
      const old = await ok(app.request(null, "POST", "/auth/login", loginBody(ADMIN_TWO.email)));
      const oldToken = String(old.body?.data.token);
      const kept = process.env.SMS_CREDENTIALS_KEY;
      process.env.SMS_CREDENTIALS_KEY = "another-invented-key-for-tests";
      try {
        // A wrong password changes nothing and tells nothing.
        const changes = await changesOfRun(app, async () => {
          expect(said(await ok(signIn(app, ADMIN_TWO.email, "wrong-password"), 401))).toBe(SIGN_IN_REFUSED);
        });
        expect(Object.keys(changes).sort()).toEqual(["audit_log", "user"]);
        expect(await appRow(app, ADMIN_TWO.id)).toMatchObject({ enabled: true, sv: 0 });

        // The right password, with the old app's code: the old app is taken out, every session ends, and the answer is
        // the token that may only set up a new one.
        const before = await appRow(app, ADMIN_TWO.id);
        const first = await ok(signIn(app, ADMIN_TWO.email, PASSWORD));
        expect(first.body?.data).toMatchObject({ appEnrolmentRequired: true, email: ADMIN_TWO.email });
        expect(first.body?.data.token).toBeUndefined();
        expect(await appRow(app, ADMIN_TWO.id)).toMatchObject({ enabled: false, pending: false, step: null, codes: [], sv: before.sv + 1 });
        expect(said(await ok(withToken(app, oldToken, "POST", "/auth/refresh"), 401))).toBe(REVOKED);
        const limited = String(first.body?.data.enrolmentToken);
        expect(jwt.verify(limited, JWT_SECRET)).toMatchObject({ id: ADMIN_TWO.id, purpose: "app-enrolment", sv: before.sv + 1 });
        expect(said(await ok(withToken(app, limited, "GET", "/admin/users"), 401))).toBe(APP_ENROLMENT_ONLY);

        // A new app, sealed under the new key, is set up and signs in.
        const secret = base32Decode(String((await ok(withToken(app, limited, "POST", "/auth/app/start"))).body?.data.secret))!;
        const done = await ok(withToken(app, limited, "POST", "/auth/app/confirm", { code: codeAt(secret, NOW.getTime()) }));
        expect(done.body?.data).toMatchObject({ token: expect.any(String), user: { id: ADMIN_TWO.id } });
        await ok(withToken(app, String(done.body?.data.token), "GET", "/admin/users"));

        // A manager who chose the app: refused with a sentence that says what to do; the app stays as it is.
        const managerBefore = await appRow(app, APP_MANAGER.id);
        const refused = await ok(signIn(app, APP_MANAGER.email, PASSWORD), 403);
        expect(refused.body).toEqual({ success: false, error: APP_UNREADABLE, code: "APP_UNREADABLE" });
        expect(await appRow(app, APP_MANAGER.id)).toEqual(managerBefore);

        // Each raised an alarm on the platform's list, naming the login, with no secret in it.
        const raised = await alarms();
        expect(raised.map((a) => a.description)).toEqual([expect.stringContaining(ADMIN_TWO.email), expect.stringContaining(APP_MANAGER.email)]);
        expect(raised.every((a) => a.company_id === null)).toBe(true);
        expect(JSON.stringify(raised)).not.toMatch(/v1:/);
      } finally {
        process.env.SMS_CREDENTIALS_KEY = kept;
      }
    },
  },
  {
    title: "a login with a second step whose code cannot be sent: 503, no token, and nothing changes",
    async run(app: SaveRouteApp) {
      // The Company's e-mail is taken away: the code has nowhere to go.
      await app.raw.$executeRawUnsafe(`UPDATE company_settings SET resend_api_key_encrypted = NULL WHERE company_id = '${C}'`);
      const changes = await changesOfRun(app, async () => {
        const refused = await ok(app.request(null, "POST", "/auth/login", { email: TWO_FACTOR.email, password: PASSWORD }), 503);
        expect(refused.body).toEqual({ success: false, error: "The sign-in code could not be sent. Try again later, or contact your administrator.", code: "OTP_DELIVERY_FAILED" });
        expect(refused.text).not.toMatch(/token/i);
      });
      nothingChanged(changes);
    },
  },
  {
    title: "sign-out keeps only a token this app signed: one signed with another key, or not a token, is not kept",
    async run(app: SaveRouteApp) {
      const { tokenBlacklist } = await import("@/lib/token-blacklist");
      const foreign = jwt.sign({ id: ADMIN.id, email: ADMIN.email, role: "ADMIN" }, "another-key", { expiresIn: "1h" });
      for (const token of [foreign, "not-a-token", jwt.sign({ id: ADMIN.id }, "another-key", { expiresIn: "-1h" })]) {
        await ok(withToken(app, token, "POST", "/auth/logout"));
      }
      expect(await tokenBlacklist.size()).toBe(0);
      vi.setSystemTime(new Date(NOW.getTime() + 60_000));
      try {
        const own = String((await ok(app.request(null, "POST", "/auth/login", loginBody(ADMIN.email)))).body?.data.token);
        await ok(withToken(app, own, "POST", "/auth/logout"));
        expect(await tokenBlacklist.size()).toBe(1);
      } finally {
        vi.setSystemTime(NOW);
      }
    },
  },
  {
    title: "a manager's login made by an admin, and its Buildings changed: one live row per Building, an ended row brought back",
    async run(app: SaveRouteApp) {
      const made = await ok(app.request(ADMIN, "POST", "/admin/users", NEW_USER), 201);
      const id = String(made.body?.data.id);
      const assignments = () => app.raw.$queryRawUnsafe<Array<{ id: string; building_id: string; is_active: boolean; is_deleted: boolean }>>(`SELECT id, building_id, is_active, is_deleted FROM staff_assignment WHERE user_id = '${id}' ORDER BY building_id`);
      const first = await assignments();
      expect(first).toEqual([expect.objectContaining({ building_id: HODAN, is_active: true, is_deleted: false })]);
      await ok(app.request(ADMIN, "PUT", `/admin/users/${id}`, { assignments: [BAKARA] }));
      expect((await assignments()).map((a) => [a.building_id, a.is_active])).toEqual([[HODAN, false], [BAKARA, true]].sort());
      await ok(app.request(ADMIN, "PUT", `/admin/users/${id}`, { assignments: [HODAN, BAKARA] }));
      const after = await assignments();
      // HODAN's ended row is the one brought back: no second row for the same Building.
      expect(after).toHaveLength(2);
      expect(after.find((a) => a.building_id === HODAN)).toMatchObject({ id: first[0].id, is_active: true, is_deleted: false });
      expect(after.every((a) => a.is_active && !a.is_deleted)).toBe(true);
    },
  },
  {
    title: "a Tenant's login made by an admin for a Tenant with none: 201, and the Tenant names it",
    async run(app: SaveRouteApp) {
      const made = await ok(app.request(ADMIN, "POST", "/admin/users", { name: "Nimco Ali", email: "nimco@example.test", password: "a-long-password", role: "TENANT", tenantId: TENANT.h2 }), 201);
      const [tenant] = await app.raw.$queryRawUnsafe<Array<{ user_id: string }>>(`SELECT user_id FROM tenant WHERE id = '${TENANT.h2}'`);
      expect(tenant.user_id).toBe(made.body?.data.id);
    },
  },
  {
    title: "a login by Building switched off with the word \"false\" (a form's value): it is switched off",
    async run(app: SaveRouteApp) {
      await ok(app.request(ADMIN, "PUT", `/admin/branches/${HODAN}/users/${STAFF.id}`, { isActive: "false" }));
      const [row] = await app.raw.$queryRawUnsafe<Array<{ is_active: boolean; session_version: number }>>(`SELECT is_active, session_version FROM "user" WHERE id = '${STAFF.id}'`);
      // Switched off, every session of the login ends.
      expect(row).toEqual({ is_active: false, session_version: 1 });
    },
  },
  // ---------------------------------------------------------------- two at once, ten times each
  {
    title: `one sign-in code entered twice at once, ${RUNS} runs: one sign-in; the other is refused 401`,
    async run(app: SaveRouteApp) {
      for (let run = 0; run < RUNS; run++) {
        await app.restore();
        const answers = await Promise.all([0, 1].map(() => app.request(null, "POST", "/auth/verify-otp", { email: TWO_FACTOR.email, otp: otp.code })));
        oneWins(answers, 200, 401, "OTP not found or already used");
        expect(answers.filter((a) => typeof a.body?.data?.token === "string")).toHaveLength(1);
      }
    },
  },
  {
    title: `one token refreshed twice at once, ${RUNS} runs: one new token; the other is refused 401`,
    async run(app: SaveRouteApp) {
      for (let run = 0; run < RUNS; run++) {
        await app.restore();
        vi.setSystemTime(new Date(NOW.getTime() + (run + 1) * 60_000));
        try {
          const token = String((await ok(app.request(null, "POST", "/auth/login", loginBody(ADMIN.email)))).body?.data.token);
          vi.setSystemTime(new Date(NOW.getTime() + (run + 1) * 60_000 + 1_000));
          const answers = await Promise.all([0, 1].map(() => withToken(app, token, "POST", "/auth/refresh")));
          oneWins(answers, 200, 401, "Token has been revoked. Please login again.");
        } finally {
          vi.setSystemTime(NOW);
        }
      }
    },
  },
  {
    title: `two platform administrators deleting each other at once, ${RUNS} runs: one is deleted; the other is refused 409, and one is left`,
    async run(app: SaveRouteApp) {
      for (let run = 0; run < RUNS; run++) {
        await app.restore();
        // Both pass sign-in and wait at the lock the delete takes; then one goes, and the other counts what is left.
        const waiting = `SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted`;
        let answers: Array<Promise<Answer>> = [];
        let waited = 0;
        await (app.raw as unknown as { $transaction(work: (tx: SaveRouteApp["raw"]) => Promise<void>, o: object): Promise<void> }).$transaction(async (tx) => {
          await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext('sukaan:platform-admins'))`);
          answers = [[PLATFORM, PLATFORM_OTHER], [PLATFORM_OTHER, PLATFORM]].map(([who, whom]) => app.request(who, "DELETE", `/global/user/delete/${whom.id}`));
          for (let i = 0; i < 400 && waited < 2; i++) {
            await new Promise((r) => setTimeout(r, 10));
            [{ n: waited }] = await app.raw.$queryRawUnsafe<Array<{ n: number }>>(waiting);
          }
        }, { timeout: 30_000 });
        expect(waited).toBe(2);
        const done = await Promise.all(answers);
        oneWins(done, 200, 409, "This is the last platform administrator, so it cannot be deleted");
        const [left] = await app.raw.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM "user" WHERE role = 'GLOBAL_ADMIN' AND NOT is_deleted`);
        expect(left.n).toBe(1);
      }
    },
  },
  {
    title: `one address, two new users at once (admin mount), ${RUNS} runs: one login is made; one request wins`,
    async run(app: SaveRouteApp) {
      for (let run = 0; run < RUNS; run++) {
        await app.restore();
        const changes = await changesOfRun(app, async () => {
          const race = await app.atOnce("user", [0, 1].map(() => () => app.request(ADMIN, "POST", "/admin/users", NEW_OWNER)));
          expect(race.waited).toBe(2);
          oneWins(race.answers, 201, 400, "Email already registered");
        });
        expect(changes.user.added).toHaveLength(1);
      }
    },
  },
  {
    title: `one address, a new user by Building and a new platform login at once, ${RUNS} runs: one login is made; one request wins`,
    async run(app: SaveRouteApp) {
      for (let run = 0; run < RUNS; run++) {
        await app.restore();
        const changes = await changesOfRun(app, async () => {
          const race = await app.atOnce("user", [
            () => app.request(ADMIN, "POST", `/admin/branches/${BAKARA}/users`, NEW_BRANCH_USER),
            () => app.request(PLATFORM, "POST", "/global/user/setup", { ...NEW_PLATFORM_USER, email: NEW_BRANCH_USER.email }),
          ]);
          expect(race.waited).toBe(2);
          // Whichever loses answers as it would a moment later: the address is registered.
          oneWins(race.answers, 201, 400, "Email already registered", "User with this email already exists");
        });
        expect(changes.user.added).toHaveLength(1);
      }
    },
  },
  {
    title: `a manager's role changed while the login is deleted, at once, ${RUNS} runs: both answer 200, and the login ends deleted`,
    async run(app: SaveRouteApp) {
      for (let run = 0; run < RUNS; run++) {
        await app.restore();
        const race = await allAtOnce(app, [
          () => app.request(ADMIN, "PUT", `/admin/users/${STAFF.id}`, { role: "PROPERTY_OWNER" }),
          () => app.request(ADMIN, "DELETE", `/admin/users/${STAFF.id}`),
        ], LOCKS_ADMINISTRATORS);
        expect(race.waited).toBe(2);
        expect(statuses(race.answers)).toEqual([200, 200]);
        const [row] = await app.raw.$queryRawUnsafe<Array<{ is_deleted: boolean }>>(`SELECT is_deleted FROM "user" WHERE id = '${STAFF.id}'`);
        expect(row.is_deleted).toBe(true);
      }
    },
  },
  {
    title: `a Module granted to one login twice at once, ${RUNS} runs: one row of access; both answer 200`,
    async run(app: SaveRouteApp) {
      for (let run = 0; run < RUNS; run++) {
        await app.restore();
        const race = await app.atOnce("platform_user_module_access", [0, 1].map(() => () => app.request(ADMIN, "PUT", `/admin/module-access/users/${STAFF.id}/assoc`, { granted: true, reason: "Runs the association" })));
        expect(race.waited).toBe(2);
        // The second is a change of the row the first made, as if it had come a moment later.
        expect(statuses(race.answers)).toEqual([200, 200]);
        const rows = await app.raw.$queryRawUnsafe<Array<{ n: number; granted: boolean }>>(`SELECT count(*)::int AS n, bool_and(granted) AS granted FROM platform_user_module_access WHERE user_id = '${STAFF.id}'`);
        expect(rows[0]).toEqual({ n: 1, granted: true });
      }
    },
  },
  {
    title: "GET /admin/automation/jobs: a Company sees its own last run, and another Company does not",
    async run(app: SaveRouteApp) {
      const lastRun = async (who: Actor) => {
        const answer = await app.request(who, "GET", "/admin/automation/jobs");
        expect(answer.status).toBe(200);
        return answer.body?.data.jobs.find((j: { name: string }) => j.name === "lease-auto-expire").lastRun;
      };
      const ran = await app.request(ADMIN, "POST", "/admin/automation/run/lease-auto-expire");
      expect(ran.status).toBe(200);
      expect(await lastRun(ADMIN)).toEqual(ran.body?.data);
      expect(await lastRun(D_ADMIN)).toBeNull();
    },
  },
  {
    title: `an alarm marked seen twice at once, ${RUNS} runs: one mark; both answer 200 with it`,
    async run(app: SaveRouteApp) {
      for (let run = 0; run < RUNS; run++) {
        await app.restore();
        const race = await app.atOnce("books_alarm_seen", [ADMIN, ADMIN_TWO].map((who) => () => app.request(who, "POST", `/admin/alarms/${ALARM.own}/seen`)));
        expect(race.waited).toBe(2);
        expect(statuses(race.answers)).toEqual([200, 200]);
        const rows = await app.raw.$queryRawUnsafe<Array<{ n: number; seen_by_id: string }>>(`SELECT count(*)::int AS n, min(seen_by_id) AS seen_by_id FROM books_alarm_seen`);
        expect(rows[0].n).toBe(1);
        // Both answers name the one mark kept.
        expect(race.answers.map((a) => a.body?.data.seenById)).toEqual([rows[0].seen_by_id, rows[0].seen_by_id]);
      }
    },
  },
];

// ------------------------------------------------------------------ the reads (ADR-060; pg-read-routes.ts)

const REFUSED_ASKS: ReadAsk[] = [
  { why: "a manager is refused", actor: MANAGER },
  { why: "a tenant is refused", actor: TENANT_USER },
  { why: "an Owner is refused", actor: OWNER_USER },
  { why: "nobody signed in", actor: null },
];
const PLATFORM_REFUSED: ReadAsk[] = [{ why: "a Company's admin is refused", actor: ADMIN }, ...REFUSED_ASKS];
const USERS_REFUSED: ReadAsk[] = [
  { why: "a manager is refused", actor: MANAGER, mounts: ["admin"] },
  { why: "an admin is refused", actor: ADMIN, mounts: ["manager"] },
  { why: "a tenant is refused", actor: TENANT_USER },
  { why: "an Owner is refused", actor: OWNER_USER },
  { why: "platform staff are refused", actor: PLATFORM },
  { why: "nobody signed in", actor: null },
];
const reads: ReadRouteCase[] = [
  // Module access, the alarms and the automation (admin), and the platform's alarms.
  {
    route: "GET /module-access",
    mounts: ["admin"],
    asks: [{ why: "the Company's own" }, { why: "bad input: another Company named in the query changes nothing", query: `companyId=${D}` }, { why: "another Company's admin sees its own", actor: D_ADMIN }, ...REFUSED_ASKS],
  },
  ...([["admin", REFUSED_ASKS], ["global", PLATFORM_REFUSED]] as const).map(
    ([mount, refused]): ReadRouteCase => ({
      route: "GET /alarms",
      mounts: [mount],
      asks: [
        { why: "the first page" },
        { why: "one a page", query: "limit=1" },
        { why: "before a day", query: "before=2026-12-05" },
        { why: "another Company named in the query changes nothing", query: `companyId=${D}` },
        { why: "bad input: a page size over the most", query: "limit=201" },
        { why: "bad input: a page size that is none", query: "limit=none" },
        { why: "bad input: a day that is none", query: "before=none" },
        ...(mount === "admin" ? [{ why: "another Company's admin sees its own", actor: D_ADMIN }] : []),
        ...refused,
      ],
    }),
  ),
  {
    route: "GET /automation/jobs",
    mounts: ["admin"],
    asks: [{ why: "bad input: another Company named in the query changes nothing", actor: D_ADMIN, query: `companyId=${C}` }, { why: "a Company that ran none", actor: D_ADMIN }, ...REFUSED_ASKS],
  },
  {
    route: "GET /settings/automation",
    mounts: ["admin"],
    asks: [{ why: "the Company's own" }, { why: "bad input: another Company named in the query changes nothing", query: `companyId=${D}` }, { why: "another Company's admin sees its own", actor: D_ADMIN }, ...REFUSED_ASKS],
  },
  // Platform staff's own list of logins, and one login of any Company. The handler reads the logins with no ORDER BY, so
  // their order is PostgreSQL's own and is not compared.
  {
    route: "GET /user/get",
    mounts: ["global"],
    unordered: ["data"],
    asks: [{ why: "platform staff's logins only" }, { why: "bad input: another role named in the query changes nothing", query: "role=ADMIN" }, ...PLATFORM_REFUSED],
  },
  {
    route: "GET /user/get-by-id/:id",
    mounts: ["global"],
    asks: [
      { why: "a platform login", params: { id: PLATFORM_OTHER.id } },
      { why: "a Company's login, with its Company", params: { id: ADMIN.id } },
      { why: "a login nobody has", params: { id: hexId(0xa3ff) } },
      { why: "bad input: an id that is not an id", params: { id: "not-an-id" } },
      { why: "bad input: an id that cannot be decoded", params: { id: "%E0%A4%A" } },
      { why: "an id that cannot be decoded, nobody signed in", actor: null, params: { id: "%E0%A4%A" } },
      ...PLATFORM_REFUSED.map((ask) => ({ ...ask, params: { id: PLATFORM_OTHER.id } })),
    ],
  },
  // The platform's own e-mail, SMS and WhatsApp.
  ...["email", "sms", "whatsapp"].map(
    (provider): ReadRouteCase => ({
      route: `GET /settings/integrations/${provider}`,
      mounts: ["global"],
      asks: [{ why: "as they are saved" }, { why: "bad input: a query it does not read", query: `companyId=${C}` }, ...PLATFORM_REFUSED],
    }),
  ),
  // The Company's users. An admin sees every login of the Company; a manager those of its own Buildings.
  {
    route: "GET /users",
    mounts: ["admin", "manager"],
    asks: [
      { why: "the logins this sender sees" },
      { why: "bad input: another Company named in the query changes nothing", query: `companyId=${D}&role=GLOBAL_ADMIN` },
      { why: "another Company's admin sees its own", actor: D_ADMIN, mounts: ["admin"] },
      { why: "another Company's manager sees its own", actor: D_MANAGER, mounts: ["manager"] },
      { why: "a manager of the other Building", actor: OTHER_MANAGER, mounts: ["manager"] },
      ...USERS_REFUSED,
    ],
  },
  {
    route: "GET /users/:userId",
    mounts: ["admin", "manager"],
    asks: [
      { why: "one login", params: { userId: STAFF.id } },
      { why: "a Tenant's login, with its Tenant", params: { userId: TENANT_USER.id } },
      { why: "an Owner's login", params: { userId: OWNER_USER.id } },
      { why: "an administrator's login", params: { userId: ADMIN_TWO.id } },
      { why: "a login of the other Building", params: { userId: BAKARA_STAFF.id } },
      { why: "another Company's login", params: { userId: D_STAFF.id } },
      { why: "platform staff's login", params: { userId: PLATFORM.id } },
      { why: "an id nobody has", params: { userId: hexId(0xb3f) } },
      { why: "bad input: an id that is not an id", params: { userId: "not-an-id" } },
      { why: "bad input: an id that cannot be decoded", params: { userId: "%E0%A4%A" } },
      { why: "an id that cannot be decoded, nobody signed in", actor: null, params: { userId: "%E0%A4%A" } },
      ...USERS_REFUSED.map((ask) => ({ ...ask, params: { userId: STAFF.id } })),
    ],
  },
  {
    route: "GET /branches/:branchId/users",
    mounts: ["admin"],
    asks: [
      { why: "the logins of a Building", params: { branchId: HODAN } },
      { why: "the logins of the other Building", params: { branchId: BAKARA } },
      { why: "another Company's Building is not found", params: { branchId: D_BUILDING } },
      { why: "another Company's admin", actor: D_ADMIN, params: { branchId: HODAN } },
      { why: "an id nobody has", params: { branchId: hexId(0xb3f) } },
      { why: "bad input: an id that is not an id", params: { branchId: "not-an-id" } },
      { why: "bad input: an id that cannot be decoded", params: { branchId: "%E0%A4%A" } },
      { why: "an id that cannot be decoded, nobody signed in", actor: null, params: { branchId: "%E0%A4%A" } },
      ...REFUSED_ASKS.map((ask) => ({ ...ask, params: { branchId: HODAN } })),
    ],
  },
  {
    route: "GET /branches/:branchId/users/:userId",
    mounts: ["admin"],
    asks: [
      { why: "one login of the Building", params: { branchId: HODAN, userId: STAFF.id } },
      { why: "a login of the other Building", params: { branchId: HODAN, userId: BAKARA_STAFF.id } },
      { why: "a login with no Building", params: { branchId: HODAN, userId: OWNER_USER.id } },
      { why: "another Company's login of its own Building", params: { branchId: D_BUILDING, userId: D_STAFF.id } },
      { why: "another Company's login", params: { branchId: HODAN, userId: D_STAFF.id } },
      { why: "another Company's admin", actor: D_ADMIN, params: { branchId: HODAN, userId: STAFF.id } },
      { why: "bad input: an id that is not an id", params: { branchId: HODAN, userId: "not-an-id" } },
      { why: "bad input: an id that cannot be decoded", params: { branchId: HODAN, userId: "%E0%A4%A" } },
      ...REFUSED_ASKS.map((ask) => ({ ...ask, params: { branchId: HODAN, userId: STAFF.id } })),
    ],
  },
];

const GROUP = new RegExp(`^\\w+ /api/v1/(${[
  "auth/",
  "(admin|manager)/users(/|$)",
  "admin/(alarms|automation|branches/:branchId/users|chat|messages|module-access|settings/automation|sms/bulk)(/|$)",
  "global/(alarms(/|$)|company/branches/|notifications/messages(/|$)|user/)",
  "global/settings/integrations/(email|sms|whatsapp)(/|$)",
].join("|")})`);
const NOT_SIGNED_IN = { who: NOBODY, actor: null, status: 401, error: "Access denied. No token provided." };
const A_TENANT = { who: "a Tenant's login", actor: TENANT_USER, status: 403, error: WRONG_ROLE };
const AN_OWNER = { who: "an Owner's login", actor: OWNER_USER, status: 403, error: WRONG_ROLE };
proveSaveRoutes({
  name: "auth_users",
  group: GROUP,
  mounts: {
    auth: { actor: null, strangers: [] },
    admin: { actor: ADMIN, strangers: [{ who: FOREIGN_ADMIN, actor: D_ADMIN, status: 404, error: NOT_FOUND }, { who: "a manager", actor: MANAGER, status: 403, error: WRONG_ROLE }, A_TENANT, AN_OWNER, NOT_SIGNED_IN] },
    manager: { actor: MANAGER, strangers: [{ who: FOREIGN_MANAGER, actor: D_MANAGER, status: 404, error: NOT_FOUND }, { who: OTHER_BUILDING, actor: OTHER_MANAGER, status: 404, error: NOT_FOUND }, { who: "an admin", actor: ADMIN, status: 403, error: WRONG_ROLE }, A_TENANT, AN_OWNER, NOT_SIGNED_IN] },
    global: { actor: PLATFORM, strangers: [{ who: "a Company's admin", actor: ADMIN, status: 403, error: WRONG_ROLE }, A_TENANT, AN_OWNER, NOT_SIGNED_IN] },
  },
  seed,
  reset,
  // Every answer the app gives in this file is read for a secret: each case's, refusal's, stranger's, also entry's and race's.
  scan: noSecrets,
  cases,
  also,
  reads: {
    recording: path.join(__dirname, "__recordings__", "auth-users-reads.json"),
    cases: reads,
    named: {
      ...Object.fromEntries(["profile", "check", "app", "invitation/:token"].map((r) => [`GET /api/v1/auth/${r}`, "asked with its headers, as everybody who may ask it: sign-in-answers.postgres.test.ts."])),
      "GET /api/v1/auth/reservation-link/:token": "pm's reservation link: lease-save-routes.postgres.test.ts asks it.",
      "GET /api/v1/global/company/branches/:id": "one of platform staff's Company routes: platform-save-routes.postgres.test.ts asks it.",
      ...Object.fromEntries(
        ["admin/messages", "admin/messages/:id", "global/notifications/messages", "global/notifications/messages/:threadId"].map((r) => [`GET /api/v1/${r}`, "asked on rows that hold messages: messaging-read-routes.postgres.test.ts."]),
      ),
    },
  },
  named: {
    "PATCH /api/v1/manager/users/:userId/reset-app": "a manager resets nobody's authenticator app: refused 403 before anything is read, for every login. Proved by its refusals in also",
    "POST /api/v1/admin/chat/query": "asks an outside AI provider, and writes no row. Proved in also, with the provider's answers given by the test: what it answers, and its refusals (nobody signed in, a manager, a Tenant's and an Owner's login, a message too short or too long)",
  },
});
