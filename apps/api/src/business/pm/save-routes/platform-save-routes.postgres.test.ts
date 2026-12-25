/**
 * THE SAVE ROUTES OF THE PLATFORM AND SETTINGS, ON A REAL POSTGRESQL: the Company's own profile and lease
 * terms (admin), platform staff's Companies (changed, switched off and on, a logo and a document, deleted when empty), a
 * Company's plan and membership, the platform's billing settings, a Company's Module switches, the platform's e-mail
 * templates and system settings, an audit row hidden, and a login's own password (the /settings mount).
 * A Company's registration is a case like the others.
 *
 * What each case proves, and how, is in src/test-support/pg-save-routes.ts. A case is written once and runs on every
 * mount that serves it. Who is refused, on each mount:
 *   admin     another Company's admin (where the route names no record, each Company's admin changes its own: proved in
 *             `also`), a manager, a Tenant's login, an Owner's login, nobody signed in;
 *   global    a Company's admin, a manager, a Tenant's login, an Owner's login, nobody signed in;
 *   settings  nobody signed in. Every login may change its own password and no other: the route names no login, and
 *             `also` proves a Tenant's and an Owner's login each change their own row only.
 * No route of the group is served on the manager mount, so no manager of another Building is asked.
 * The reads of the audit log (both mounts), the Company's profile and its lease terms are asked too (`reads`).
 * Each route's own refusals follow. Every answer the app gives here (each case's, refusal's, stranger's, `also` entry's
 * and race's) is read for a password hash, a stored ciphertext, the stand-in providers' secrets, every one-time
 * code the app issued, and every invitation token the app issued and the hash it stored: none may appear. What the app keeps in its own process (revoked tokens, one-time codes)
 * is put back before every test. After the cases, `also` proves what takes more than one request, and writes sent
 * twice at once, ten times each: a Module switched on, and one switched off, a Company deleted, a Company registered, a
 * template deleted, two templates switched on, one address taken by two Companies (by their admins, and by platform
 * staff), a code for a new password, a Company's first lease terms, and an audit row hidden. Of two writes at once
 * that cannot both stand, the other is refused with a 4xx, never a 5xx.
 *
 * Nothing leaves the machine: e-mail goes to scripts/p2/fake-providers, a file to the object store's stand-in on
 * 127.0.0.1. What they were handed is `app.sent` and `app.stored`.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (CI's gate job sets it; scripts/suite-shards.js registers
 * this file in POSTGRES_SUITES, so a skip fails the gate). It makes and drops its own schema in it.
 */
import path from "node:path";
import { createRequire } from "node:module";
import bcrypt from "bcryptjs";
import { expect, vi } from "vitest";
import { hexId } from "@/test-support/pg-race";
import type { ReadAsk, ReadRouteCase } from "@/test-support/pg-read-routes";
import { codeAt } from "@/platform/authenticator-app/app-code";
import { SIGN_IN_REFUSED } from "@/lib/sign-in-lock";
import { sealAppSecret } from "@/platform/authenticator-app/app-secret-crypto";
import { changesOf, day, NOW, proveSaveRoutes, said, Upload, type Actor, type Answer, type Changes, type SaveRouteApp, type SaveRouteCase } from "@/test-support/pg-save-routes";

const fake = createRequire(__filename)(path.resolve(__dirname, "../../../../scripts/p2/fake-providers/fake-providers.cjs")) as { FAKE: Record<string, string> };
// Every one-time code the app issues is kept here as it is made, so that no answer may carry any of them.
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

// Every invitation token the app issues, and the hash it stores, is kept here as it is made: no answer may carry either.
const invited: string[] = [];
vi.doMock("@/platform/onboarding/user-invitation.service", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/platform/onboarding/user-invitation.service")>();
  return {
    ...real,
    async issueInvitation(...args: Parameters<typeof real.issueInvitation>) {
      const made = await real.issueInvitation(...args);
      invited.push(made.token, real.hashInvitationToken(made.token));
      return made;
    },
  };
});

const C = hexId(0xc08); // Hamar Homes
const D = hexId(0xd08); // Banadir Homes: no plan, no settings row
const E = hexId(0xe08); // Jubba Homes: registered, nothing in it yet
const person = (n: number, name: string, role: string, companyId: string | null): Actor => ({ id: hexId(0xa800 + n), name, role, companyId, email: `${name.toLowerCase()}@example.test` });
const PLATFORM = person(1, "Nasra", "GLOBAL_ADMIN", null);
const ADMIN = person(2, "Ahmed", "ADMIN", C);
const MANAGER = person(3, "Hassan", "MANAGER", C);
const D_ADMIN = person(4, "Farah", "ADMIN", D);
const TENANT_USER = person(5, "Amina", "TENANT", C);
const OWNER_USER = person(6, "Ilhan", "PROPERTY_OWNER", C);
/** The login whose own password the /settings routes change. */
const SELF = person(7, "Sagal", "ADMIN", C);
/** SELF is an administrator, so it signs in with an authenticator app: this is its key (invented). */
const SELF_APP_KEY = Buffer.from("invented-app-key-self", "ascii");

/** Every seeded login signs in with this. */
const PASSWORD = "Seeded-pass-1!";
const NEW_PASSWORD = "Another-pass-2!";

const HODAN = hexId(0xb81);
/** Plans: the one C is on, one on sale, one with no version yet, one retired. */
const PLAN = { fifty: hexId(0x6801), growth: hexId(0x6802), draft: hexId(0x6803), retired: hexId(0x6804) };
const VERSION = { fifty: hexId(0x6811), growth: hexId(0x6812), retired: hexId(0x6813) };
const MEMBERSHIP = hexId(0x6821);
const AUDIT_ROW = hexId(0x6831);
/** An audit row hidden already. */
const AUDIT_HIDDEN = hexId(0x6832);
/** Audit rows the reads list: a login changed (its images and metadata hold secrets, stored before they were hidden on writing), an association's, another Company's, and the platform's own. */
const AUDIT = { login: hexId(0x6833), association: hexId(0x6834), foreign: hexId(0x6835), platform: hexId(0x6836) };
/** E-mail templates: the two defaults are made by the app; these are a custom one switched off, and one switched on. */
const TEMPLATE = { off: hexId(0x6841), on: hexId(0x6842) };
const DEFAULT = { welcome: "", credentials: "" };
/** What each seeded secret is stored as: no answer may carry it. */
const STORED: string[] = [];
/** The code SELF has waiting at the start of each test, kept in the process, not in a table; and how many codes were issued by then. */
const otp = { code: "", issuedAtReset: 0 };

async function seed(app: SaveRouteApp) {
  const add = (table: string, row: Record<string, unknown>) => app.insert(table, row);
  const at = { updated_at: day("2026-11-20") };
  const { encryptSmsSecret } = await import("@/utils/sms-credentials-crypto");
  const secret = (s: string) => {
    const stored = encryptSmsSecret(s);
    STORED.push(stored);
    return stored;
  };
  const hash = await bcrypt.hash(PASSWORD, 4);
  for (const [id, name, price, version] of [[PLAN.fifty, "Fifty logins", 100, VERSION.fifty], [PLAN.growth, "Growth", 200, VERSION.growth], [PLAN.draft, "Draft", 50, null], [PLAN.retired, "Old", 80, VERSION.retired]] as const) {
    await add("subscription_plan", { id, name, monthly_price: price, setup_price: 0, max_buildings: id === PLAN.growth ? 10 : -1, max_staff_users: 50, retired_at: id === PLAN.retired ? day("2026-06-01") : null, ...at });
    if (version) await add("subscription_plan_version", { id: version, plan_id: id, version: 1, monthly_price: price, setup_price: 0, price_per_extra_building: 0, max_buildings: 10, max_staff_users: 50, effective_from: day("2026-01-01"), reason: "First prices" });
  }
  // Each on a day of its own: the list of Companies is sorted by it alone, and two with the same time have no fixed order.
  for (const [id, name, plan, created] of [[C, "Hamar Homes", PLAN.fifty, "2026-11-01"], [D, "Banadir Homes", null, "2026-11-02"], [E, "Jubba Homes", null, "2026-11-03"]] as const) {
    await add("company", { id, name, email: `office.${name.split(" ")[0].toLowerCase()}@example.test`, phone: "+252615550800", country: "Somalia", city: "Mogadishu", timezone: "Africa/Mogadishu", currency: "USD", is_active: true, current_plan_id: plan, created_at: day(created), ...at });
  }
  await add("company_membership", { id: MEMBERSHIP, company_id: C, plan_id: PLAN.fifty, plan_version_id: VERSION.fifty, start_date: day("2026-12-01"), end_date: day("2027-01-01"), status: "ACTIVE", ...at });
  await app.raw.$executeRawUnsafe(`UPDATE company SET current_membership_id = '${MEMBERSHIP}' WHERE id = '${C}'`);
  for (const id of [C, D]) await add("platform_entitlements", { id: hexId(id === C ? 0x6851 : 0x6852), company_id: id, capability: "pm", source: "plan", status: "active", starts_on: day("2026-01-01"), ...at });
  // Hamar Homes sends e-mail; Banadir Homes has no settings row at all.
  await add("company_settings", { id: C, company_id: C, email_address: "office@example.test", from_name: "Hamar Homes", resend_api_key_encrypted: secret(fake.FAKE.resendKey), ...at });
  await add("company_sms_settings", { id: C, company_id: C, username: "hamar", api_password_encrypted: secret(fake.FAKE.smsPassword), sender_id: "HAMAR", ...at });
  for (const [n, u] of [PLATFORM, ADMIN, MANAGER, D_ADMIN, TENANT_USER, OWNER_USER, SELF].entries()) {
    await add("user", { id: u.id, company_id: u.companyId, email: u.email, name: u.name, role: u.role, password: hash, phone: `+2526155508${String(n).padStart(2, "0")}`, is_active: true, ...(u === SELF && { app_secret: sealAppSecret(u.id, SELF_APP_KEY), app_enabled_at: day("2026-12-01") }), ...at });
  }
  await add("building", { id: HODAN, company_id: C, name: "Hodan Towers", ...at });
  await add("staff_assignment", { id: hexId(0x6861), company_id: C, user_id: MANAGER.id, building_id: HODAN, role: "MANAGER", is_active: true, ...at });
  await add("audit_log", { id: AUDIT_ROW, action: "UPDATE", entity_type: "LEASE", entity_id: hexId(0x4801), description: "Changed a lease", company_id: C, user_id: ADMIN.id, is_deleted: false, timestamp: day("2026-12-05"), created_at: day("2026-12-05"), ...at });
  await add("audit_log", { id: AUDIT_HIDDEN, action: "UPDATE", entity_type: "LEASE", entity_id: hexId(0x4802), description: "Changed a lease", company_id: C, user_id: ADMIN.id, is_deleted: true, timestamp: day("2026-12-04"), created_at: day("2026-12-04"), ...at });
  const by = (u: Actor) => ({ user_id: u.id, user_name: u.name, user_email: u.email, user_role: u.role, company_id: u.companyId, is_deleted: false });
  const when = (time: string) => ({ timestamp: new Date(time), created_at: new Date(time), ...at });
  await add("audit_log", {
    id: AUDIT.login, action: "UPDATE", entity_type: "USER", entity_id: MANAGER.id, description: "Changed the login of Hassan", ...by(ADMIN), ...when("2026-12-10T08:00:00.000Z"),
    old_data: JSON.stringify({ name: "Hasan", password: hash }), new_data: JSON.stringify({ name: "Hassan", password: hash }), metadata: JSON.stringify({ updatedFields: ["name"], apiKey: fake.FAKE.resendKey }),
  });
  // The Company is not entitled to Association Management, so its own list leaves this row out.
  await add("audit_log", { id: AUDIT.association, action: "CREATE", entity_type: "ASSOCIATION", entity_id: hexId(0x4803), description: "Made an association", ...by(ADMIN), ...when("2026-12-03T08:00:00.000Z") });
  await add("audit_log", { id: AUDIT.foreign, action: "UPDATE", entity_type: "COMPANY", entity_id: D, description: "Updated company profile: Banadir Homes", ...by(D_ADMIN), ...when("2026-12-02T08:00:00.000Z") });
  await add("audit_log", { id: AUDIT.platform, action: "DELETE", entity_type: "PLATFORM_EMAIL_TEMPLATE", entity_id: hexId(0x4804), description: "Deleted a template", ...by(PLATFORM), ...when("2026-12-01T08:00:00.000Z") });

  // The platform sends e-mail; its billing settings are the defaults.
  await add("platform_integration_settings", {
    id: hexId(0x6871), from_email: "platform@example.test", from_name: "Platform", resend_api_key_encrypted: secret(fake.FAKE.resendKey), email_enabled: true,
    sms_username: "platform", sms_api_password_encrypted: secret(fake.FAKE.smsPassword), sms_sender_id: "PLATFORM", ...at,
  });
  const { ensureDefaultPlatformEmailTemplates } = await import("@/services/integration/platform-email-template.service");
  for (const t of await ensureDefaultPlatformEmailTemplates()) DEFAULT[t.type === "WELCOME" ? "welcome" : "credentials"] = t.id;
  // The default credentials e-mail was edited since: restoring it puts the default back.
  await app.raw.$executeRawUnsafe(`UPDATE platform_email_templates SET subject = 'Your keys', name = 'Keys' WHERE id = '${DEFAULT.credentials}'`);
  await add("platform_email_templates", { id: TEMPLATE.off, name: "Welcome, short", type: "WELCOME", subject: "Welcome to {{companyName}}", html_body: "<p>Hello {{adminName}}</p>", is_default: false, is_active: false, ...at });
  // One template of a type is in use: the default credentials e-mail is switched off before the custom one goes in.
  await app.raw.$executeRawUnsafe(`UPDATE platform_email_templates SET is_active = false WHERE id = '${DEFAULT.credentials}'`);
  await add("platform_email_templates", { id: TEMPLATE.on, name: "Keys, short", type: "CREDENTIALS", subject: "Your login", html_body: "<p>Sign in at {{loginUrl}}</p>", is_default: false, is_active: true, ...at });
}

/**
 * What the app keeps in its own process, put back after every restore: no token is revoked, and SELF has one code for a
 * new password waiting, none of its tries spent and none of its twenty password requests counted. The codes are dropped by reading the store a day on, when each has expired.
 */
async function reset() {
  (await import("@/lib/route-limiters")).passwordOtpLimiter.resetKey(`user:${SELF.id}`);
  const { tokenBlacklist } = await import("@/lib/token-blacklist");
  const { cleanupExpiredOTPs, createOTP } = await import("@/services/otpService");
  await tokenBlacklist.clear();
  vi.setSystemTime(new Date(NOW.getTime() + 2 * 86_400_000));
  await cleanupExpiredOTPs();
  vi.setSystemTime(NOW);
  otp.code = (await createOTP(SELF.email, SELF.id, "password_reset")).otp;
  otp.issuedAtReset = issued.length;
}

// ------------------------------------------------------------------ what no answer may carry

const SECRETS = (): Array<string | RegExp> => [
  /\$2[aby]\$\d\d\$/,
  ...STORED,
  ...[fake.FAKE.resendKey, fake.FAKE.smsPassword, fake.FAKE.hormuudToken, fake.FAKE.cryptoKey],
  // A code standing alone: not a run of digits inside an id or a number.
  ...[...new Set(issued)].map((code) => new RegExp(`(?<![A-Za-z0-9])${code}(?![A-Za-z0-9])`)),
  ...invited,
];
const noSecrets = (a: Answer) => {
  for (const s of SECRETS()) typeof s === "string" ? expect(a.text).not.toContain(s) : expect(a.text).not.toMatch(s);
};

// ------------------------------------------------------------------ the requests

const FOREIGN_ADMIN = "another Company's admin";
const NOBODY = "nobody signed in";
/** The request names no record: each Company's admin changes its own. */
const OWN_RECORD = { [FOREIGN_ADMIN]: null };
const WRONG_ROLE = "Access denied. Insufficient permissions.";
const NOT_FOUND = "Company not found";
const EMAIL_TAKEN = "This email is already used by another company";
/** What an answer says of a login: these fields and no other. */
const LOGIN_FIELDS = ["companyId", "createdAt", "email", "id", "isActive", "name", "role"];
const TEMPLATE_AUDIT = { entity_type: "PLATFORM_EMAIL_TEMPLATE", company_id: null, user_id: PLATFORM.id };
/** SELF's own password changed: one row, naming the login. */
const PASSWORD_AUDIT = { action: "PASSWORD_CHANGE", entity_type: "USER", entity_id: SELF.id, user_id: SELF.id };
const PNG = Buffer.from("\x89PNG\r\n\x1a\n-a-logo", "latin1");
const PDF = Buffer.from("%PDF-1.4 a registration certificate");

const NEW_COMPANY = {
  name: "Kismayo Homes", code: "KSM", email: "Office@Kismayo.example.test", phone: "+252615550890", country: "Somalia", city: "Kismayo", currency: "USD",
  superAdminName: "Deeqa Ali", superAdminEmail: "Deeqa@Kismayo.example.test", password: "a-long-password",
};
const TEMPLATE_BODY = { name: "Welcome, warm", type: "WELCOME", subject: "Welcome, {{adminName}}", htmlBody: "<p>Welcome to {{companyName}}</p>", activate: true };

const cases: SaveRouteCase[] = [
  // ------------------------------------------------------------------ the Company's own settings (admin)
  {
    route: "PUT /settings/company-profile",
    mounts: ["admin"],
    body: { name: "Hamar Homes Ltd", phone: "+252615550899", city: "Hargeisa", taxNumber: "T-100", primaryColor: "#0E7490" },
    status: 200,
    audit: { action: "UPDATE", entity_type: "COMPANY", entity_id: C },
    writes: { company: "~1" },
    strangers: OWN_RECORD,
    saved({ changes, answer }) {
      const [{ before, after }] = changes.company.changed;
      expect(after).toMatchObject({ id: C, name: "Hamar Homes Ltd", phone: "+252615550899", city: "Hargeisa", tax_number: "T-100", primary_color: "#0e7490", email: before.email, timezone: "Africa/Mogadishu", is_active: true });
      expect(answer.body?.data).toMatchObject({ id: C, name: "Hamar Homes Ltd" });
    },
    refuses: [
      { why: "an empty name", body: { name: "" }, status: 400, error: "Validation failed" },
      { why: "an address another Company has", body: { email: "office.banadir@example.test" }, status: 400, error: "This email is already used by another company" },
      { why: "a colour that is not one", body: { primaryColor: "red" }, status: 400, error: "Validation failed" },
      { why: "a time zone not on the list", body: { timezone: "Mars/Olympus" }, status: 400, error: /time zone/i },
    ],
  },
  {
    route: "PUT /settings/lease-terms",
    mounts: ["admin"],
    body: { minimumLeaseLength: 6 },
    status: 200,
    audit: { action: "UPDATE", entity_type: "LEASE_TERMS", entity_id: C, user_id: ADMIN.id },
    writes: { company_settings: "~1" },
    strangers: OWN_RECORD,
    saved({ changes, answer }) {
      expect(changes.company_settings.changed[0].after).toMatchObject({ company_id: C, minimum_lease_length: 6 });
      expect(changes.audit_log.added[0]).toMatchObject({ old_data: { minimumLeaseUnit: "MONTHS" }, new_data: { minimumLeaseLength: 6, minimumLeaseUnit: "MONTHS" } });
      expect(answer.body?.data).toMatchObject({ minimumLeaseLength: 6, minimumLeaseUnit: "MONTHS" });
    },
    refuses: [
      { why: "nothing to change", body: {}, status: 400, error: "No valid fields to update" },
      { why: "a length in days", body: { minimumLeaseLength: 6, minimumLeaseUnit: "DAYS" }, status: 400, error: /^The minimum lease is set in whole months/ },
      { why: "no months", body: { minimumLeaseLength: 0 }, status: 400, error: "minimumLeaseLength must be a whole number of months between 1 and 120" },
      { why: "part of a month", body: { minimumLeaseLength: 1.5 }, status: 400, error: "minimumLeaseLength must be a whole number of months between 1 and 120" },
    ],
  },
  // ------------------------------------------------------------------ platform staff's Companies
  {
    route: "PUT /company/update/:id",
    mounts: ["global"],
    params: { id: C },
    body: { name: "Hamar Homes Ltd", phone: "+252615550898", registrationNumber: "R-200" },
    status: 200,
    audit: { action: "UPDATE", entity_type: "COMPANY", entity_id: C, company_id: null },
    writes: { company: "~1" },
    saved({ changes }) {
      expect(changes.company.changed[0].after).toMatchObject({ id: C, name: "Hamar Homes Ltd", phone: "+252615550898", registration_number: "R-200", is_active: true, max_buildings: 5 });
    },
    refuses: [
      { why: "a building allowance", body: { maxBranches: 3 }, status: 400, error: /^A building allowance is not a company field/ },
      { why: "an address that is not one", body: { email: "office" }, status: 400, error: "Invalid request data" },
      { why: "a time zone not on the list", body: { timezone: "Mars/Olympus" }, status: 400, error: "Invalid request data" },
      { why: "an address another Company has", body: { email: "office.banadir@example.test" }, status: 400, error: EMAIL_TAKEN },
      { why: "a Company nobody has", params: { id: hexId(0xcff) }, status: 404, error: NOT_FOUND },
    ],
  },
  {
    route: "PATCH /company/toggle-status/:id",
    mounts: ["global"],
    params: { id: C },
    status: 200,
    audit: { action: "UPDATE", entity_type: "COMPANY", entity_id: C, company_id: null, user_id: PLATFORM.id },
    writes: { company: "~1" },
    saved({ changes, answer }) {
      expect(changes.company.changed[0].after).toMatchObject({ id: C, is_active: false, is_deleted: false });
      expect(changes.audit_log.added[0]).toMatchObject({ old_data: { isActive: true }, new_data: { isActive: false } });
      expect(answer.body?.data).toMatchObject({ id: C, isActive: false });
    },
    refuses: [{ why: "a Company nobody has", params: { id: hexId(0xcff) }, status: 404, error: NOT_FOUND }],
  },
  {
    route: "POST /company/upload/:id/logo",
    mounts: ["global"],
    params: { id: C },
    body: new Upload({}, { field: "logo", name: "logo.png", type: "image/png", bytes: PNG }),
    status: 200,
    audit: [],
    writes: { company: "~1", document: "+1" },
    saved({ changes, answer, app }) {
      expect(app.stored.map((s) => s.bytes.toString("latin1"))).toEqual([PNG.toString("latin1")]);
      const [doc] = changes.document.added;
      expect(doc).toMatchObject({ company_id: C, type: "LOGO", file_name: "logo.png", file_type: "image/png", uploaded_by_id: PLATFORM.id, status: "PENDING" });
      expect(changes.company.changed[0].after).toMatchObject({ id: C, logo: doc.url });
      expect(answer.body).toMatchObject({ success: true, url: doc.url });
    },
    refuses: [
      { why: "no file", body: new Upload({}), status: 400, error: "No logo file uploaded" },
      { why: "a file that is not what it says", body: new Upload({}, { field: "logo", name: "logo.png", type: "image/png", bytes: PDF }), status: 400, error: /^File content type/ },
      { why: "a Company nobody has", params: { id: hexId(0xcff) }, status: 404, error: NOT_FOUND },
    ],
  },
  {
    route: "POST /company/upload/:id/document",
    mounts: ["global"],
    params: { id: C },
    body: new Upload({ documentType: "OTHER", name: "Registration", description: "Certificate of registration", isRequired: "true", expiryDate: "2027-12-31" }, { field: "file", name: "registration.pdf", type: "application/pdf", bytes: PDF }),
    status: 200,
    audit: { action: "CREATE", entity_type: "DOCUMENT", company_id: null },
    writes: { document: "+1" },
    saved({ changes, answer, app }) {
      expect(app.stored.map((s) => s.bytes.toString())).toEqual([PDF.toString()]);
      const [doc] = changes.document.added;
      expect(doc).toMatchObject({ company_id: C, type: "OTHER", name: "Registration", description: "Certificate of registration", is_required: true, file_name: "registration.pdf", uploaded_by_id: PLATFORM.id });
      expect(String(doc.expiry_date)).toMatch(/^2027-12-31/);
      expect(changes.audit_log.added[0]).toMatchObject({ entity_id: doc.id });
      expect(answer.body?.document).toMatchObject({ id: doc.id });
    },
    refuses: [
      { why: "no file", body: new Upload({ documentType: "OTHER" }), status: 400, error: "No document file uploaded" },
      { why: "a file that is not what it says", body: new Upload({}, { field: "file", name: "registration.pdf", type: "application/pdf", bytes: PNG }), status: 400, error: /^File content type/ },
      { why: "a Company nobody has", params: { id: hexId(0xcff) }, status: 404, error: NOT_FOUND },
    ],
  },
  {
    // Sent without `isActive`: the Company is registered active.
    route: "POST /company/setup",
    mounts: ["global"],
    body: NEW_COMPANY,
    status: 201,
    audit: [
      { action: "CREATE", entity_type: "COMPANY", company_id: null, user_id: PLATFORM.id },
      { action: "CREATE", entity_type: "USER", company_id: null, user_id: PLATFORM.id },
    ],
    writes: { company: "+1", user: "+1", unit_of_measure: "+10", platform_user_invitations: "+1" },
    async saved({ changes, answer, app }) {
      const [company] = changes.company.added;
      const [login] = changes.user.added;
      expect({ name: company.name, code: company.code, is_active: company.is_active }).toEqual({ name: NEW_COMPANY.name, code: NEW_COMPANY.code, is_active: true });
      expect(String(company.email).toLowerCase()).toBe(NEW_COMPANY.email.toLowerCase());
      expect(login).toMatchObject({ email: NEW_COMPANY.superAdminEmail.toLowerCase(), company_id: company.id, role: "ADMIN", is_active: true });
      expect(await bcrypt.compare(NEW_COMPANY.password, String(login.password))).toBe(true);
      expect(changes.unit_of_measure.added.every((u) => u.company_id === company.id)).toBe(true);
      const [invitation] = changes.platform_user_invitations.added;
      expect(invitation).toMatchObject({ email: login.email, company_id: company.id, accepted_at: null });
      // The scan read this answer for the invitation's token and its stored hash: both were captured as they were made.
      expect(invited.slice(-2)[1]).toBe(invitation.token_hash);
      expect(changes.audit_log.added.map((r) => [r.entity_type, r.entity_id]).sort()).toEqual([["COMPANY", company.id], ["USER", login.id]].sort());
      // The answer names the login by these fields only: no password hash, no session number.
      expect(Object.keys(answer.body?.data.superAdmin).sort()).toEqual(LOGIN_FIELDS);
      expect(answer.body?.data).toMatchObject({ company: { id: company.id, isActive: true }, superAdmin: { id: login.id, email: login.email, role: "ADMIN" } });
      expect(app.sent.map((m) => (m as { to: string[] }).to)).toEqual([[login.email], [login.email]]);
      expect(app.stored).toEqual([]);
    },
    refuses: [
      { why: "nothing", body: {}, status: 400, error: "Company information required" },
      { why: "no password", body: { ...NEW_COMPANY, password: undefined }, status: 400, error: "Invalid request data" },
      { why: "a building allowance", body: { ...NEW_COMPANY, maxBuildings: 9 }, status: 400, error: /^A building allowance is not a company field/ },
      { why: "a Company's address in use", body: { ...NEW_COMPANY, email: "office.hamar@example.test" }, status: 400, error: "Company email already registered" },
      { why: "a login's address in use", body: { ...NEW_COMPANY, superAdminEmail: ADMIN.email.toUpperCase() }, status: 400, error: "Email already registered" },
      { why: "a time zone west of UTC", body: { ...NEW_COMPANY, timezone: "America/New_York" }, status: 400, error: "Invalid request data" },
    ],
  },
  {
    route: "DELETE /company/delete/:id",
    mounts: ["global"],
    params: { id: E },
    status: 200,
    audit: { action: "DELETE", entity_type: "COMPANY", entity_id: E, company_id: null },
    writes: { company: "-1" },
    saved({ changes }) {
      expect(changes.company.removed[0]).toMatchObject({ id: E, name: "Jubba Homes" });
    },
    refuses: [
      { why: "a Company with a Building", params: { id: C }, status: 409, error: "This company cannot be deleted: it still has 1 building(s), 5 login(s), 1 entitlement(s). Switch the company off instead." },
      { why: "a Company with a login and an Entitlement", params: { id: D }, status: 409, error: "This company cannot be deleted: it still has 1 login(s), 1 entitlement(s). Switch the company off instead." },
      { why: "a Company nobody has", params: { id: hexId(0xcff) }, status: 404, error: NOT_FOUND },
    ],
  },
  // ------------------------------------------------------------------ a Company's plan and membership
  {
    route: "POST /companies/:id/assign-plan",
    mounts: ["global"],
    params: { id: C },
    body: { planId: PLAN.growth, startDate: "2026-12-10" },
    status: 200,
    audit: { action: "PLAN_ASSIGNED", entity_type: "Company", entity_id: C, company_id: C },
    writes: { company: "~1", company_membership: "+1" },
    saved({ changes, answer }) {
      const [m] = changes.company_membership.added;
      expect(changes.audit_log.added[0].new_data).toEqual({ planId: PLAN.growth, membershipId: m.id });
      expect(m).toMatchObject({ company_id: C, plan_id: PLAN.growth, plan_version_id: VERSION.growth, status: "ACTIVE" });
      expect([String(m.start_date).slice(0, 10), String(m.end_date).slice(0, 10)]).toEqual(["2026-12-10", "2027-01-10"]);
      expect(changes.company.changed[0].after).toMatchObject({ id: C, current_plan_id: PLAN.growth, current_membership_id: m.id, max_buildings: 10 });
      expect(answer.body?.data).toMatchObject({ id: m.id, planId: PLAN.growth });
    },
    refuses: [
      { why: "no plan", body: {}, status: 400, error: /^\{"planId":/ },
      { why: "the plan it is on", body: { planId: PLAN.fifty }, status: 409, error: /^This company is already on that plan/ },
      { why: "a plan with no version", body: { planId: PLAN.draft }, status: 409, error: /^This plan has no recorded version/ },
      { why: "a retired plan", body: { planId: PLAN.retired }, status: 404, error: "Plan not found, or retired and no longer sold" },
      { why: "a plan nobody has", body: { planId: hexId(0x68ff) }, status: 404, error: "Plan not found, or retired and no longer sold" },
      { why: "a Company nobody has", params: { id: hexId(0xcff) }, status: 404, error: NOT_FOUND },
    ],
  },
  {
    route: "POST /companies/:id/extend-membership",
    mounts: ["global"],
    params: { id: C },
    body: {},
    status: 200,
    audit: [],
    writes: { company: "~1", company_membership: "+1" },
    saved({ changes }) {
      const [m] = changes.company_membership.added;
      // The next period starts when the current one ends, on the version the Company joined on.
      expect(m).toMatchObject({ company_id: C, plan_id: PLAN.fifty, plan_version_id: VERSION.fifty });
      expect([String(m.start_date).slice(0, 10), String(m.end_date).slice(0, 10)]).toEqual(["2027-01-01", "2027-02-01"]);
      expect(changes.company.changed[0].after).toMatchObject({ id: C, current_plan_id: PLAN.fifty, current_membership_id: m.id });
    },
    refuses: [
      { why: "more than 24 months", body: { months: 25 }, status: 400, error: /^\{"months":/ },
      { why: "a Company with no plan", params: { id: D }, status: 400, error: "No plan assigned to company" },
      { why: "a Company nobody has", params: { id: hexId(0xcff) }, status: 400, error: NOT_FOUND },
    ],
  },
  {
    route: "PUT /companies/billing/settings",
    mounts: ["global"],
    body: { autoDisableOnExpiry: true, expiringSoonDays: 10 },
    status: 200,
    audit: [],
    writes: { platform_integration_settings: "~1" },
    saved({ changes, answer }) {
      expect(changes.platform_integration_settings.changed[0].after).toMatchObject({ auto_disable_on_expiry: true, expiring_soon_days: 10 });
      expect(answer.body?.data).toEqual({ autoDisableOnExpiry: true, expiringSoonDays: 10 });
    },
    refuses: [
      { why: "no days", body: { expiringSoonDays: 0 }, status: 400, error: /^\{"expiringSoonDays":/ },
      { why: "a flag that is a word", body: { autoDisableOnExpiry: "yes" }, status: 400, error: /^\{"autoDisableOnExpiry":/ },
    ],
  },
  // ------------------------------------------------------------------ a Company's Module switches
  {
    route: "PUT /entitlements/companies/:companyId/:capability",
    mounts: ["global"],
    params: { companyId: C, capability: "assoc" },
    body: { status: "active", reason: "Sold the association module", startsOn: "2026-12-10", paymentRef: "INV-77" },
    status: 200,
    audit: [],
    writes: { platform_entitlements: "+1", platform_entitlement_changes: "+1" },
    saved({ changes }) {
      const [row] = changes.platform_entitlements.added;
      expect(row).toMatchObject({ company_id: C, capability: "assoc", status: "active", source: "manual_override" });
      expect(changes.platform_entitlement_changes.added[0]).toMatchObject({ entitlement_id: row.id, company_id: C, capability: "assoc", from_status: null, to_status: "active", to_source: "manual_override", actor_user_id: PLATFORM.id, reason: "Sold the association module", payment_ref: "INV-77" });
    },
    refuses: [
      { why: "no reason", body: { status: "active", reason: " " }, status: 400, error: "A reason is required for every Entitlement change (ADR-043)." },
      { why: "a status not written yet", body: { status: "trial", reason: "x" }, status: 400, error: /^Phase 0 writes only active and suspended/ },
      { why: "a source that is not one", body: { status: "active", source: "gift", reason: "x" }, status: 400, error: "Unknown source: gift" },
      { why: "an end before the start", body: { status: "active", reason: "x", startsOn: "2026-12-10", endsOn: "2026-12-01" }, status: 400, error: "endsOn must be after startsOn." },
      { why: "a Module that is not one", params: { companyId: C, capability: "hotel" }, status: 400, error: "Unknown capability: hotel" },
      { why: "the same status, source and dates", params: { companyId: C, capability: "pm" }, body: { status: "active", source: "plan", startsOn: "2026-01-01", reason: "x" }, status: 409, error: "The Entitlement already has this status, source and dates." },
      { why: "an id that is not one", params: { companyId: "x", capability: "assoc" }, status: 400, error: "companyId must be an id" },
      { why: "a Company nobody has", params: { companyId: hexId(0xcff), capability: "assoc" }, status: 404, error: NOT_FOUND },
    ],
  },
  // ------------------------------------------------------------------ the platform's e-mail templates and settings
  {
    route: "POST /settings/email-templates",
    mounts: ["global"],
    body: TEMPLATE_BODY,
    status: 201,
    audit: { ...TEMPLATE_AUDIT, action: "CREATE" },
    writes: { platform_email_templates: "+1 ~1" },
    saved({ changes, answer }) {
      const [made] = changes.platform_email_templates.added;
      expect(made).toMatchObject({ name: "Welcome, warm", type: "WELCOME", subject: "Welcome, {{adminName}}", is_default: false, is_active: true });
      // The default welcome is switched off: one template of a type is in use.
      expect(changes.platform_email_templates.changed.map((c) => [c.after.id, c.before.is_active, c.after.is_active])).toEqual([[DEFAULT.welcome, true, false]]);
      expect(answer.body?.data).toMatchObject({ id: made.id, isActive: true });
      expect(changes.audit_log.added[0]).toMatchObject({ entity_id: made.id, new_data: { id: made.id, type: "WELCOME", isActive: true } });
    },
    refuses: [
      { why: "no subject", body: { ...TEMPLATE_BODY, subject: "" }, status: 400, error: /^\{"subject":/ },
      { why: "a type that is not one", body: { ...TEMPLATE_BODY, type: "INVOICE" }, status: 400, error: /^\{"type":/ },
    ],
  },
  {
    route: "PUT /settings/email-templates/:id",
    mounts: ["global"],
    params: { id: TEMPLATE.off },
    body: { name: "Welcome, shorter", subject: "Hello from {{companyName}}" },
    status: 200,
    audit: { ...TEMPLATE_AUDIT, action: "UPDATE", entity_id: TEMPLATE.off },
    writes: { platform_email_templates: "~1" },
    saved({ changes }) {
      expect(changes.platform_email_templates.changed[0].after).toMatchObject({ id: TEMPLATE.off, name: "Welcome, shorter", subject: "Hello from {{companyName}}", is_active: false });
    },
    refuses: [
      { why: "nothing", body: {}, status: 400, error: "{}" },
      { why: "a template nobody has", params: { id: hexId(0x68ff) }, status: 404, error: "Template not found" },
    ],
  },
  {
    route: "POST /settings/email-templates/:id/activate",
    mounts: ["global"],
    params: { id: TEMPLATE.off },
    status: 200,
    audit: { ...TEMPLATE_AUDIT, action: "UPDATE", entity_id: TEMPLATE.off },
    writes: { platform_email_templates: "~2" },
    saved({ changes }) {
      expect(changes.platform_email_templates.changed.map((c) => [c.after.id, c.after.is_active]).sort()).toEqual([[DEFAULT.welcome, false], [TEMPLATE.off, true]].sort());
    },
    refuses: [{ why: "a template nobody has", params: { id: hexId(0x68ff) }, status: 404, error: "Template not found" }],
  },
  {
    route: "POST /settings/email-templates/:id/restore-default",
    mounts: ["global"],
    get params() {
      return { id: DEFAULT.credentials };
    },
    status: 200,
    get audit() {
      return { ...TEMPLATE_AUDIT, action: "UPDATE", entity_id: DEFAULT.credentials };
    },
    writes: { platform_email_templates: "~1" },
    saved({ changes }) {
      const [{ before, after }] = changes.platform_email_templates.changed;
      expect(before).toMatchObject({ id: DEFAULT.credentials, subject: "Your keys" });
      expect(after.subject).not.toBe("Your keys");
      expect(after).toMatchObject({ is_default: true, is_active: false });
    },
    refuses: [
      { why: "a template not a default", params: { id: TEMPLATE.off }, status: 400, error: "Only default templates can be restored" },
      { why: "a template nobody has", params: { id: hexId(0x68ff) }, status: 404, error: "Template not found" },
    ],
  },
  {
    route: "DELETE /settings/email-templates/:id",
    mounts: ["global"],
    params: { id: TEMPLATE.off },
    status: 200,
    audit: { ...TEMPLATE_AUDIT, action: "DELETE", entity_id: TEMPLATE.off },
    writes: { platform_email_templates: "-1" },
    saved({ changes }) {
      expect(changes.platform_email_templates.removed[0]).toMatchObject({ id: TEMPLATE.off });
    },
    refuses: [
      { why: "a default", get params() { return { id: DEFAULT.welcome }; }, status: 400, error: "Default templates cannot be deleted" },
      { why: "the one in use", params: { id: TEMPLATE.on }, status: 400, error: "Activate another template before deleting the active one" },
      { why: "a template nobody has", params: { id: hexId(0x68ff) }, status: 404, error: "Template not found" },
    ],
  },
  {
    route: "POST /settings/email-templates/preview",
    mounts: ["global"],
    body: { type: "WELCOME", subject: "Welcome, {{adminName}}", htmlBody: "<p>{{companyName}}</p>", vars: { companyName: "Kismayo Homes" } },
    status: 200,
    audit: [],
    writes: {},
    saved({ answer }) {
      expect(answer.body?.data).toMatchObject({ subject: expect.stringMatching(/^Welcome, /), vars: { companyName: "Kismayo Homes" } });
      expect(answer.body?.data.htmlBody).toContain("Kismayo Homes");
    },
    refuses: [{ why: "no body", body: { subject: "x" }, status: 400, error: /^\{"htmlBody":/ }],
  },
  {
    route: "POST /settings/email-templates/test",
    mounts: ["global"],
    body: { to: "check@example.test", id: TEMPLATE.on },
    status: 200,
    audit: [],
    writes: {},
    saved({ app }) {
      expect(app.sent).toEqual([{ provider: "resend", from: "Platform <platform@example.test>", to: ["check@example.test"], subject: "[Test] Your login" }]);
    },
    refuses: [
      { why: "an address that is not one", body: { to: "check", id: TEMPLATE.on }, status: 400, error: /^\{"to":/ },
      { why: "neither a template nor a body", body: { to: "check@example.test" }, status: 400, error: "{}" },
      { why: "a template nobody has", body: { to: "check@example.test", id: hexId(0x68ff) }, status: 404, error: "Template not found" },
    ],
  },
  {
    route: "PUT /settings/system",
    mounts: ["global"],
    body: { section: "general", settings: { appName: "Darify" } },
    // Nothing stores the system settings: a save is refused, saying so, and nothing is written.
    status: 501,
    audit: [],
    writes: {},
    saved({ answer }) {
      expect(answer.body).toEqual({ success: false, error: "System settings are not stored yet: nothing was saved.", code: "SYSTEM_SETTINGS_NOT_STORED" });
    },
    refuses: [{ why: "no section", body: { settings: { appName: "Darify" } }, status: 400, error: "Section and settings data required" }],
  },
  {
    route: "DELETE /audit-logs/:id",
    mounts: ["global"],
    params: { id: AUDIT_ROW },
    status: 200,
    // The row hidden is changed, and a row of its own records who hid it: named here, as the case's own audit row
    // would be counted apart from the row it changes.
    audit: [],
    writes: { audit_log: "+1 ~1" },
    saved({ changes, answer }) {
      expect(changes.audit_log.changed[0].after).toMatchObject({ id: AUDIT_ROW, is_deleted: true, action: "UPDATE", entity_type: "LEASE" });
      expect(changes.audit_log.added).toEqual([
        expect.objectContaining({ action: "HIDE", entity_type: "AUDIT_LOG", entity_id: AUDIT_ROW, user_id: PLATFORM.id, company_id: null, is_deleted: false, metadata: expect.objectContaining({ hiddenEntityType: "LEASE", hiddenCompanyId: C }) }),
      ]);
      expect(answer.body).toMatchObject({ success: true, message: "Audit log deleted successfully" });
    },
    refuses: [
      { why: "a row nobody has", params: { id: hexId(0x68ff) }, status: 404, error: "Audit log not found" },
      { why: "a row hidden already", params: { id: AUDIT_HIDDEN }, status: 404, error: "Audit log not found" },
    ],
  },
  // ------------------------------------------------------------------ a login's own password
  {
    route: "POST /password/request-otp",
    mounts: ["settings"],
    status: 200,
    audit: [],
    writes: {},
    saved({ answer, app }) {
      expect(answer.body?.data).toMatchObject({ otpSent: true, channel: "email" });
      // The code made was captured as it was made, so the scan of this answer read it: the list grew by one.
      expect(issued.length).toBe(otp.issuedAtReset + 1);
      expect(app.sent).toEqual([{ provider: "resend", from: "Hamar Homes <office@example.test>", to: [SELF.email], subject: "Your password reset code" }]);
    },
    refuses: [],
  },
  {
    route: "POST /password/confirm",
    mounts: ["settings"],
    get body() {
      return { otp: otp.code, newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD };
    },
    status: 200,
    audit: { ...PASSWORD_AUDIT, metadata: { method: "ONE_TIME_CODE" } },
    writes: { user: "~1" },
    async saved({ changes }) {
      const [{ before, after }] = changes.user.changed;
      expect(after).toMatchObject({ id: SELF.id, email: SELF.email, is_active: true });
      expect(await bcrypt.compare(NEW_PASSWORD, String(after.password))).toBe(true);
      expect(after.password).not.toBe(before.password);
      // Every session signed before is ended.
      expect(after.session_version).toBe(Number(before.session_version) + 1);
    },
    refuses: [
      { why: "a code of five digits", body: { otp: "12345", newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD }, status: 400, error: "OTP must be 6 digits" },
      { why: "a password the rules refuse", get body() { return { otp: otp.code, newPassword: "no-capitals-1!", confirmPassword: "no-capitals-1!" }; }, status: 400, error: "Password must contain at least one uppercase letter" },
      { why: "two passwords that differ", get body() { return { otp: otp.code, newPassword: NEW_PASSWORD, confirmPassword: "Another-pass-3!" }; }, status: 400, error: "New passwords do not match" },
    ],
  },
  {
    route: "POST /reset-password",
    mounts: ["settings"],
    body: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD },
    status: 200,
    audit: { ...PASSWORD_AUDIT, metadata: { method: "CURRENT_PASSWORD" } },
    writes: { user: "~1" },
    async saved({ changes }) {
      const [{ before, after }] = changes.user.changed;
      expect(after).toMatchObject({ id: SELF.id });
      expect(await bcrypt.compare(NEW_PASSWORD, String(after.password))).toBe(true);
      // Every session signed before is ended.
      expect(after.session_version).toBe(Number(before.session_version) + 1);
    },
    refuses: [
      { why: "the password it has", body: { currentPassword: PASSWORD, newPassword: PASSWORD, confirmPassword: PASSWORD }, status: 400, error: "New password must be different from current password" },
      { why: "two passwords that differ", body: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD, confirmPassword: "Another-pass-3!" }, status: 400, error: "Confirm password: New passwords do not match" },
      { why: "a password the rules refuse", body: { currentPassword: PASSWORD, newPassword: "short", confirmPassword: "short" }, status: 400, error: "New password: Password must be at least 10 characters" },
    ],
  },
];

// ------------------------------------------------------------------ more than one request

const ok = async (answer: Promise<Answer>, status = 200) => {
  const a = await answer;
  expect(a.status, a.text).toBe(status);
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
const RUNS = 10;
/** The login's count of wrong tries, and the lock they set. */
const lockOf = async (app: SaveRouteApp, id: string) =>
  (await app.raw.$queryRawUnsafe<Array<{ n: number; until: Date | null }>>(`SELECT failed_sign_ins AS n, sign_in_locked_until AS until FROM "user" WHERE id = $1`, id))[0];
const MINUTE = 60_000;
/** SELF asks for a new password with a code. */
const confirmWith = (app: SaveRouteApp, code: string, newPassword = NEW_PASSWORD) => app.request(SELF, "POST", "/settings/password/confirm", { otp: code, newPassword, confirmPassword: newPassword });
const wrongCode = () => (otp.code === "111111" ? "222222" : "111111");
/** Exactly one of two answers is the winner's status; the other is refused with a 4xx, never a 5xx, and says why. */
const oneWins = (answers: Answer[], status: number, refused?: [number, string | RegExp]) => {
  expect(answers.filter((a) => a.status === status), "one winner").toHaveLength(1);
  const other = answers.find((a) => a.status !== status)!;
  expect(other.status, `the other is refused: ${other.text}`).toSatisfy((n: number) => n >= 400 && n < 500);
  if (refused) expect({ status: other.status, error: said(other) }).toEqual({ status: refused[0], error: typeof refused[1] === "string" ? refused[1] : expect.stringMatching(refused[1]) });
};
/** Two requests at once from the seeded rows, one winning with `status` (200 unless given): what changed. */
const raced = async (app: SaveRouteApp, table: string, requests: Array<() => Promise<Answer>>, refused?: [number, string | RegExp], status = 200): Promise<Changes> => {
  await app.restore();
  return changesOfRun(app, async () => {
    const race = await app.atOnce(table, requests);
    expect(race.waited).toBe(2);
    oneWins(race.answers, status, refused);
  });
};

/**
 * After two template writes at once: exactly one welcome template is in use, every answer is the success or a 409
 * refusal naming the other, and at least one succeeded.
 */
const oneActive = async (app: SaveRouteApp, answers: Answer[]) => {
  for (const a of answers) {
    expect(a.status, a.text).toSatisfy((n: number) => n < 300 || n === 409);
    if (a.status === 409) expect(a.body).toMatchObject({ code: "ANOTHER_TEMPLATE_ACTIVATED" });
  }
  expect(answers.some((a) => a.status < 300), "one succeeded").toBe(true);
  const active = await app.raw.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM platform_email_templates WHERE type = 'WELCOME' AND is_active`);
  expect(active[0].n, "welcome templates in use").toBe(1);
};

const also = [
  {
    title: "PUT /global/company/branches/:id is not built yet: 501 for platform staff, 403 for every other role, 401 for nobody, and no row changes",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        const answer = await ok(app.request(PLATFORM, "PUT", `/global/company/branches/${C}`, { maxBuildings: 9 }), 501);
        expect(answer.body).toEqual({ success: false, error: "Company branch limits is not implemented in Sukaan yet" });
        for (const who of [ADMIN, MANAGER, TENANT_USER, OWNER_USER]) {
          const refused = await ok(app.request(who, "PUT", `/global/company/branches/${C}`, { maxBuildings: 9 }), 403);
          expect(refused.body).toMatchObject({ success: false, error: WRONG_ROLE });
        }
        await ok(app.request(null, "PUT", `/global/company/branches/${C}`, { maxBuildings: 9 }), 401);
      });
      expect(changes).toEqual({});
    },
  },
  {
    title: "a write of platform staff's with an id that cannot be decoded: 500 for them, 403 for a wrong role, 401 for nobody, and no row or file changes",
    async run(app: SaveRouteApp) {
      const bad = "%E0%A4%A";
      const logo = () => new Upload({}, { field: "logo", name: "logo.png", type: "image/png", bytes: PNG });
      const writes: Array<[string, string, (() => unknown)?]> = [
        ["PUT", `/global/company/update/${bad}`, () => ({ name: "Renamed" })],
        ["PATCH", `/global/company/toggle-status/${bad}`],
        ["DELETE", `/global/company/delete/${bad}`],
        ["POST", `/global/company/upload/${bad}/logo`, logo],
        ["PUT", `/global/user/update/${bad}`, () => ({ name: "Renamed" })],
        ["DELETE", `/global/user/delete/${bad}`],
        ["POST", `/global/user/unlock/${bad}`],
        ["POST", `/global/user/reset-app/${bad}`],
        ["POST", `/global/user/invite/${bad}`],
        ["PUT", `/global/entitlements/companies/${bad}/assoc`, () => ({ status: "active", reason: "Sold" })],
        ["PUT", `/global/settings/email-templates/${bad}`, () => ({ name: "Renamed" })],
        ["POST", `/global/settings/email-templates/${bad}/activate`],
        ["POST", `/global/settings/email-templates/${bad}/restore-default`],
        ["DELETE", `/global/settings/email-templates/${bad}`],
        ["POST", `/global/companies/${bad}/assign-plan`, () => ({ planId: PLAN.growth })],
        ["POST", `/global/companies/${bad}/extend-membership`],
      ];
      const changes = await changesOfRun(app, async () => {
        for (const [method, url, body] of writes) {
          expect((await ok(app.request(PLATFORM, method, url, body?.()), 500)).body, url).toEqual({ error: "Something went wrong!", message: "Internal server error" });
          for (const who of [ADMIN, MANAGER, TENANT_USER, OWNER_USER]) expect((await ok(app.request(who, method, url, body?.()), 403)).body, url).toMatchObject({ error: WRONG_ROLE });
          expect((await ok(app.request(null, method, url, body?.()), 401)).body, url).toMatchObject({ code: "NO_TOKEN" });
        }
      });
      expect(changes).toEqual({});
      expect(app.stored).toEqual([]);
    },
  },
  {
    title: "POST /global/company/upload/:id/logo with a kind of file the upload refuses: 500 in its own words, and nothing is stored",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        const answer = await ok(app.request(PLATFORM, "POST", `/global/company/upload/${C}/logo`, new Upload({}, { field: "logo", name: "logo.pdf", type: "application/pdf", bytes: PDF })), 500);
        expect(answer.body).toEqual({ error: "Something went wrong!", message: "Internal server error" });
      });
      expect(changes).toEqual({});
      expect(app.stored).toEqual([]);
    },
  },
  {
    title: "GET /global/company/get and /get-by-id/:id: a Company's logins are listed, and a login's password field is not part of the answer",
    async run(app: SaveRouteApp) {
      const list = await app.request(PLATFORM, "GET", "/global/company/get");
      const one = await app.request(PLATFORM, "GET", `/global/company/get-by-id/${C}`);
      expect([list.status, one.status]).toEqual([200, 200]);
      const listed = list.body?.data.find((company: { id: string }) => company.id === C);
      for (const { users } of [listed, one.body?.data]) {
        expect(users.map((u: { id: string }) => u.id)).toEqual(expect.arrayContaining([ADMIN.id]));
        for (const user of users) {
          expect(user).toMatchObject({ companyId: C, email: expect.any(String), name: expect.any(String), role: expect.any(String), isActive: true });
          expect(Object.keys(user)).not.toContain("password");
        }
      }
    },
  },
  {
    title: "another Company's admin saves a profile and lease terms: its own rows change, and no row of the first Company",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        await ok(app.request(D_ADMIN, "PUT", "/admin/settings/company-profile", { name: "Banadir Homes Ltd", id: C, companyId: C }));
        await ok(app.request(D_ADMIN, "PUT", "/admin/settings/lease-terms", { minimumLeaseLength: 3, companyId: C }));
      });
      expect(Object.keys(changes).sort()).toEqual(["audit_log", "company", "company_settings"]);
      expect(changes.company.changed.map((c) => [c.after.id, c.after.name])).toEqual([[D, "Banadir Homes Ltd"]]);
      expect([changes.company_settings.changed, changes.company_settings.added.map((c) => [c.company_id, c.minimum_lease_length])]).toEqual([[], [[D, 3]]]);
      expect(changes.audit_log.added.map((r) => [r.company_id, r.entity_type]).sort()).toEqual([[D, "COMPANY"], [D, "LEASE_TERMS"]]);
    },
  },
  {
    title: "a Tenant's and an Owner's login each change their own password and no other row",
    async run(app: SaveRouteApp) {
      for (const who of [TENANT_USER, OWNER_USER]) {
        await app.restore();
        const changes = await changesOfRun(app, () => ok(app.request(who, "POST", "/settings/reset-password", { currentPassword: PASSWORD, newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD })));
        expect(Object.keys(changes).sort()).toEqual(["audit_log", "user"]);
        expect(changes.user.changed.map((c) => c.after.id)).toEqual([who.id]);
        expect(changes.audit_log.added.map((r) => [r.action, r.entity_id, r.company_id])).toEqual([["PASSWORD_CHANGE", who.id, C]]);
      }
    },
  },
  {
    title: "a wrong current password is refused: the password stays, and the login's count of wrong tries goes up by one",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        const refused = await ok(app.request(SELF, "POST", "/settings/reset-password", { currentPassword: "Wrong-pass-9!", newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD }), 401);
        expect(refused.body).toMatchObject({ success: false, error: "Current password is incorrect", code: "INVALID_CURRENT_PASSWORD" });
      });
      expect(Object.keys(changes)).toEqual(["user"]);
      const [{ before, after }] = changes.user.changed;
      expect(changes.user.changed).toHaveLength(1);
      expect(after.id).toBe(SELF.id);
      expect(after.password).toBe(before.password);
      expect(after.session_version).toBe(before.session_version);
      expect(Number(after.failed_sign_ins)).toBe(Number(before.failed_sign_ins) + 1);
      expect(after.sign_in_locked_until).toBeNull();
    },
  },
  {
    title: "a new password by code: a wrong code, a code that is not waiting and the password it has are each refused, and each adds one to the login's count of wrong tries",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        expect((await ok(confirmWith(app, wrongCode()), 401)).body).toEqual({ success: false, error: "Invalid OTP. 4 attempts remaining.", code: "INVALID_OTP" });
        expect(await lockOf(app, SELF.id)).toEqual({ n: 1, until: null });
        expect((await ok(confirmWith(app, otp.code, PASSWORD), 400)).body).toEqual({ success: false, error: "New password must be different from current password", code: "SAME_PASSWORD" });
        expect(await lockOf(app, SELF.id)).toEqual({ n: 2, until: null });
        // The code has run out.
        vi.setSystemTime(new Date(NOW.getTime() + 11 * MINUTE));
        expect((await ok(confirmWith(app, otp.code), 401)).body).toEqual({ success: false, error: "OTP not found or already used", code: "INVALID_OTP" });
        expect(await lockOf(app, SELF.id)).toEqual({ n: 3, until: null });
        // What the body's own rules refuse is no try.
        await ok(app.request(SELF, "POST", "/settings/password/confirm", { otp: "12345", newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD }), 400);
        expect(await lockOf(app, SELF.id)).toEqual({ n: 3, until: null });
      });
      // The count, and nothing else of the login.
      expect(Object.keys(changes)).toEqual(["user"]);
      const [{ before, after }] = changes.user.changed;
      expect(after).toEqual({ ...before, failed_sign_ins: 3 });
    },
  },
  {
    title: "a new password by code: five refused tries lock the login for fifteen minutes; while it is locked nothing is compared and no code is used; then a right code sets the password",
    async run(app: SaveRouteApp) {
      const until = new Date(NOW.getTime() + 15 * MINUTE);
      for (const [say, tries] of [
        ["wrong codes", Array.from({ length: 5 }, () => () => [wrongCode(), NEW_PASSWORD, 401] as const)],
        ["the password it has", Array.from({ length: 5 }, () => () => [otp.code, PASSWORD, 400] as const)],
        ["both, in turn", Array.from({ length: 5 }, (_, i) => () => (i % 2 ? ([otp.code, PASSWORD, 400] as const) : ([wrongCode(), NEW_PASSWORD, 401] as const)))],
      ] as const) {
        await app.restore();
        for (const [i, made] of tries.entries()) {
          const [code, password, status] = made();
          await ok(confirmWith(app, code, password), status);
          expect(await lockOf(app, SELF.id), `${say}, try ${i + 1}`).toEqual({ n: i + 1, until: i === 4 ? until : null });
        }
        const changes = await changesOfRun(app, async () => {
          // The same answer to the password it has, to another, to a wrong code and to the right one.
          for (const [code, password] of [[otp.code, PASSWORD], [wrongCode(), PASSWORD], [wrongCode(), NEW_PASSWORD], [otp.code, NEW_PASSWORD]]) {
            expect((await ok(confirmWith(app, code, password), 423)).body, say).toEqual({ success: false, error: SIGN_IN_REFUSED, code: "LOGIN_LOCKED" });
          }
          // It is the lock of the sign-in.
          expect(said(await ok(app.request(null, "POST", "/auth/login", { email: SELF.email, password: PASSWORD, appCode: codeAt(SELF_APP_KEY, Date.now()) }), 401))).toBe(SIGN_IN_REFUSED);
          expect(said(await ok(app.request(SELF, "POST", "/settings/reset-password", { currentPassword: PASSWORD, newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD }), 423))).toBe(SIGN_IN_REFUSED);
        });
        expect(changes.user?.changed ?? []).toEqual([]);
      }
      vi.setSystemTime(new Date(until.getTime() - 1000));
      const code = (await (await import("@/services/otpService")).createOTP(SELF.email, SELF.id, "password_reset")).otp;
      await ok(confirmWith(app, code), 423);
      vi.setSystemTime(until);
      await ok(confirmWith(app, code));
      expect(await lockOf(app, SELF.id)).toEqual({ n: 0, until: null });
    },
  },
  {
    title: "a new password by code: a right code after four refused tries sets the password and clears the count",
    async run(app: SaveRouteApp) {
      for (let i = 0; i < 4; i++) await ok(confirmWith(app, wrongCode()), 401);
      expect(await lockOf(app, SELF.id)).toEqual({ n: 4, until: null });
      await ok(confirmWith(app, otp.code));
      expect(await lockOf(app, SELF.id)).toEqual({ n: 0, until: null });
      const [row] = await app.raw.$queryRawUnsafe<Array<{ password: string }>>(`SELECT password FROM "user" WHERE id = $1`, SELF.id);
      expect(await bcrypt.compare(NEW_PASSWORD, row.password)).toBe(true);
    },
  },
  {
    title: "a new password by code: of twenty refused tries at once, five are compared and the rest are answered that the login is locked",
    async run(app: SaveRouteApp) {
      const answers = await Promise.all(Array.from({ length: 20 }, () => confirmWith(app, otp.code, PASSWORD)));
      expect(answers.map((a) => a.status).sort()).toEqual([...Array(5).fill(400), ...Array(15).fill(423)]);
      expect(await lockOf(app, SELF.id)).toEqual({ n: 5, until: new Date(NOW.getTime() + 15 * MINUTE) });
    },
  },
  {
    title: "a code for a new password, asked by a login whose Company has no e-mail: 503, nothing is sent, and no row is made",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        const refused = await ok(app.request(D_ADMIN, "POST", "/settings/password/request-otp"), 503);
        expect(refused.body).toMatchObject({ success: false, code: "OTP_DELIVERY_UNAVAILABLE" });
      });
      nothingChanged(changes);
      expect(app.sent).toEqual([]);
    },
  },
  {
    title: "a code used once is refused the second time, and the password stays the one it set",
    async run(app: SaveRouteApp) {
      await ok(app.request(SELF, "POST", "/settings/password/confirm", { otp: otp.code, newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD }));
      // The change ended the session it was made in: the login signs in again, with the password it set.
      const token = String((await ok(app.request(null, "POST", "/auth/login", { email: SELF.email, password: NEW_PASSWORD, appCode: codeAt(SELF_APP_KEY, Date.now()) }))).body?.data.token);
      const changes = await changesOfRun(app, async () => {
        const body = { otp: otp.code, newPassword: "Third-pass-3!", confirmPassword: "Third-pass-3!" };
        const again = await ok(app.request(null, "POST", "/settings/password/confirm", body, () => ({ authorization: `Bearer ${token}` })), 401);
        expect(again.body).toMatchObject({ code: "INVALID_OTP" });
      });
      // The refused try is counted, and nothing else changes.
      expect(Object.keys(changes)).toEqual(["user"]);
      const [{ before, after }] = changes.user.changed;
      expect(after).toEqual({ ...before, failed_sign_ins: 1 });
    },
  },
  {
    title: "after a login changes its password, by either route, a token signed before is refused",
    async run(app: SaveRouteApp) {
      for (const [to, body] of [
        ["/settings/reset-password", () => ({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD })],
        ["/settings/password/confirm", () => ({ otp: otp.code, newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD })],
      ] as const) {
        await app.restore();
        await ok(app.request(SELF, "POST", to, body()));
        const after = await ok(app.request(SELF, "POST", "/settings/password/request-otp"), 401);
        expect(said(after), to).toBe("Token has been revoked. Please login again.");
      }
    },
  },
  {
    title: "a Company switched off and on again by two requests ends as it began",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        await ok(app.request(PLATFORM, "PATCH", `/global/company/toggle-status/${C}`));
        await ok(app.request(PLATFORM, "PATCH", `/global/company/toggle-status/${C}`));
      });
      expect(changes.company.changed.map((c) => c.after.is_active)).toEqual([true]);
      const [row] = await app.raw.$queryRawUnsafe<Array<{ is_active: boolean }>>(`SELECT is_active FROM company WHERE id = '${C}'`);
      expect(row.is_active).toBe(true);
    },
  },
  {
    title: "GET /global/entitlements/companies/:companyId: a Module sold to one Company is on its list, and not on another's",
    async run(app: SaveRouteApp) {
      await ok(app.request(PLATFORM, "PUT", `/global/entitlements/companies/${C}/assoc`, { status: "active", reason: "Sold" }));
      const listOf = async (companyId: string) => {
        const answer = await app.request(PLATFORM, "GET", `/global/entitlements/companies/${companyId}`);
        expect(answer.status).toBe(200);
        return answer.body.data.map((m: any) => [m.capability, m.entitlement?.status ?? null, m.changes.map((c: any) => c.reason)]);
      };
      expect(await listOf(C)).toEqual([["assoc", "active", ["Sold"]], ["sales", null, []]]);
      expect(await listOf(E)).toEqual([["assoc", null, []], ["sales", null, []]]);
    },
  },
  {
    title: "a Module switched off and on: each change is one row of its log, with who and why",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        await ok(app.request(PLATFORM, "PUT", `/global/entitlements/companies/${C}/pm`, { status: "suspended", reason: "Unpaid" }));
        await ok(app.request(PLATFORM, "PUT", `/global/entitlements/companies/${C}/pm`, { status: "active", reason: "Paid" }));
      });
      expect(changes.platform_entitlements.changed.map((c) => [c.before.status, c.after.status])).toEqual([["active", "active"]]);
      expect(changes.platform_entitlement_changes.added.map((c) => [c.from_status, c.to_status, c.reason, c.actor_user_id])).toEqual([["active", "suspended", "Unpaid", PLATFORM.id], ["suspended", "active", "Paid", PLATFORM.id]]);
    },
  },
  {
    title: "a Company registered with isActive sent: true is active, false is switched off; without it, active (the case above)",
    async run(app: SaveRouteApp) {
      for (const [sent, stored] of [[true, true], ["true", true], [false, false], ["false", false]] as const) {
        await app.restore();
        const changes = await changesOfRun(app, () => ok(app.request(PLATFORM, "POST", "/global/company/setup", { ...NEW_COMPANY, isActive: sent }), 201));
        expect(changes.company.added.map((c) => c.is_active), String(sent)).toEqual([stored]);
      }
    },
  },
  {
    title: "a Company's logins are listed oldest first, and by id when two are of one time, in the list of Companies and in the one Company; an edit moves none",
    async run(app: SaveRouteApp) {
      const [oldest, tiedFirst, tiedSecond, newest] = [0xa8e9, 0xa8e5, 0xa8e6, 0xa8e4].map(hexId);
      const created = { [newest]: "2026-11-09", [tiedSecond]: "2026-11-08", [oldest]: "2026-11-07", [tiedFirst]: "2026-11-08" };
      for (const [id, on] of Object.entries(created)) {
        await app.insert("user", { id, company_id: E, email: `${id}@jubba.example.test`, name: "Deeqa", role: "MANAGER", password: "x", is_active: true, is_deleted: false, created_at: day(on) });
      }
      const listed = async () => {
        const all = (await ok(app.request(PLATFORM, "GET", "/global/company/get"))).body.data.find((c: { id: string }) => c.id === E);
        const one = (await ok(app.request(PLATFORM, "GET", `/global/company/get-by-id/${E}`))).body.data;
        return [all, one].map((c) => c.users.map((u: { id: string }) => u.id));
      };
      const inOrder = [oldest, tiedFirst, tiedSecond, newest];
      expect(await listed()).toEqual([inOrder, inOrder]);
      await app.raw.$executeRawUnsafe(`UPDATE "user" SET name = 'Deeqa Ali' WHERE id = '${oldest}'`);
      expect(await listed()).toEqual([inOrder, inOrder]);
    },
  },
  {
    title: "a Company is deleted only when no login that is not deleted, and no Entitlement, would be left: a deleted login is left with no Company and switched off",
    async run(app: SaveRouteApp) {
      const login = hexId(0xa8e1);
      await app.insert("user", { id: login, company_id: E, email: "deeqa@jubba.example.test", name: "Deeqa", role: "ADMIN", password: "x", is_active: false, is_deleted: false });
      const unchanged = await changesOfRun(app, async () => {
        expect(said(await ok(app.request(PLATFORM, "DELETE", `/global/company/delete/${E}`), 409))).toBe("This company cannot be deleted: it still has 1 login(s). Switch the company off instead.");
      });
      nothingChanged(unchanged);
      await app.raw.$executeRawUnsafe(`UPDATE "user" SET is_deleted = true WHERE id = '${login}'`);
      const changes = await changesOfRun(app, () => ok(app.request(PLATFORM, "DELETE", `/global/company/delete/${E}`)));
      expect(changes.company.removed.map((c) => c.id)).toEqual([E]);
      expect(changes.user.changed.map((c) => [c.after.id, c.after.company_id, c.after.is_active])).toEqual([[login, null, false]]);

      await app.restore();
      await app.insert("platform_entitlements", { id: hexId(0x6853), company_id: E, capability: "assoc", source: "manual_override", status: "suspended", starts_on: day("2026-01-01") });
      const kept = await changesOfRun(app, async () => {
        expect(said(await ok(app.request(PLATFORM, "DELETE", `/global/company/delete/${E}`), 409))).toBe("This company cannot be deleted: it still has 1 entitlement(s). Switch the company off instead.");
      });
      nothingChanged(kept);
    },
  },
  {
    title: "a Company is switched off, its last administrator's login deleted, and the Company then deleted, all by platform staff; while it is switched on that login stays",
    async run(app: SaveRouteApp) {
      const login = hexId(0xa8e3);
      await app.insert("user", { id: login, company_id: E, email: "deeqa@jubba.example.test", name: "Deeqa", role: "ADMIN", password: "x", is_active: true, is_deleted: false });
      expect((await ok(app.request(PLATFORM, "DELETE", `/global/user/delete/${login}`), 409)).body?.code).toBe("LAST_ADMINISTRATOR");
      await ok(app.request(PLATFORM, "PATCH", `/global/company/toggle-status/${E}`));
      expect((await ok(app.request(PLATFORM, "DELETE", `/global/company/delete/${E}`), 409)).body?.code).toBe("COMPANY_NOT_EMPTY");
      await ok(app.request(PLATFORM, "DELETE", `/global/user/delete/${login}`));
      const changes = await changesOfRun(app, () => ok(app.request(PLATFORM, "DELETE", `/global/company/delete/${E}`)));
      expect(changes.company.removed.map((c) => c.id)).toEqual([E]);
      expect(changes.user.changed.map((c) => [c.after.id, c.after.company_id, c.after.is_deleted])).toEqual([[login, null, true]]);
    },
  },
  {
    title: "a Company is not deleted while its books, an Association, a Levy, a Deal, a Person or a login's Module access name it",
    async run(app: SaveRouteApp) {
      const at = { updated_at: day("2026-11-20") };
      const ACCOUNT = hexId(0x68a1);
      const ENTRY = hexId(0x68a2);
      // Each of these names the Company by its column only: no foreign key would stop the Company's row going.
      const book = { id: ACCOUNT, company_id: E, kind: "ASSET", name: "Cash", unique_key: `${E}:cash`, ...at };
      const entry = { id: ENTRY, company_id: E, date: day("2026-11-20"), memo: "Opening", source_type: "MANUAL", posting_key: `${E}:opening`, total_amount: 120.5, ...at };
      const left: Array<[string, Array<[string, Record<string, unknown>]>]> = [
        ["1 books setting(s)", [["books_settings", { id: hexId(0x68a3), company_id: E, ...at }]]],
        ["1 ledger account(s)", [["ledger_account", book]]],
        ["1 journal entry(s)", [["journal_entry", entry]]],
        ["1 ledger account(s), 1 journal entry(s), 1 journal line(s)", [
          ["ledger_account", book],
          ["journal_entry", entry],
          ["journal_line", { id: hexId(0x68a4), company_id: E, journal_entry_id: ENTRY, ledger_account_id: ACCOUNT, debit: 120.5, date: day("2026-11-20") }],
        ]],
        ["1 association(s)", [["assoc_associations", { id: hexId(0x68a5), company_id: E, name: "Jubba Court owners", ...at }]]],
        ["1 levy(s)", [["assoc_levies", {
          id: hexId(0x68a6), company_id: E, association_id: hexId(0x68a5), levy_run_id: hexId(0x68a7), unit_id: hexId(0x68a8), person_id: hexId(0x68a9),
          levy_number: "L-1", amount_minor: 4500, residual_minor: 4500, basis_points: 10000, owner_weight: 1, due_date: day("2026-12-01"), period_start: day("2026-12-01"), period_end: day("2026-12-31"),
        }]]],
        ["1 deal(s)", [["sales_deals", { id: hexId(0x68aa), company_id: E, listing_id: hexId(0x68ab), unit_id: hexId(0x68a8), buyer_person_id: hexId(0x68a9), state: "OFFER", offer_price_minor: 9000000, currency: "USD", state_changed_at: day("2026-11-20"), ...at }]]],
        ["1 person(s)", [["core_persons", { id: hexId(0x68a9), company_id: E, origin: "RECORDED", name: "Hodan Warsame", ...at }]]],
        ["1 Module access(s)", [["platform_user_module_access", { id: hexId(0x68ac), company_id: E, user_id: hexId(0xa8e2), capability: "pm", granted: true, changed_by_user_id: PLATFORM.id, ...at }]]],
      ];
      // Every kind is asked before any is judged, so one answer lists each kind that is not refused.
      const answers: Array<{ inTheWay: string; status: number; said: string; changed: string[] }> = [];
      for (const [inTheWay, rows] of left) {
        await app.restore();
        for (const [table, row] of rows) await app.insert(table, row);
        let answer: Answer | undefined;
        const changes = await changesOfRun(app, async () => {
          answer = await app.request(PLATFORM, "DELETE", `/global/company/delete/${E}`);
        });
        const changed = Object.entries(changes).filter(([, t]) => t.added.length + t.removed.length + t.changed.length > 0).map(([table]) => table);
        answers.push({ inTheWay, status: answer!.status, said: said(answer!), changed });
      }
      expect(answers).toEqual(left.map(([inTheWay]) => ({ inTheWay, status: 409, said: `This company cannot be deleted: it still has ${inTheWay}. Switch the company off instead.`, changed: [] })));
    },
  },
  {
    title: "a Company's delete that cannot ask the books, Association Management and Sales is answered 500 and deletes nothing",
    async run(app: SaveRouteApp) {
      const { clearCompanyRecordsPorts } = await import("@/platform/ports/company-records");
      clearCompanyRecordsPorts();
      try {
        const unchanged = await changesOfRun(app, () => ok(app.request(PLATFORM, "DELETE", `/global/company/delete/${E}`), 500));
        nothingChanged(unchanged);
      } finally {
        (await import("@/routes/books-module-ports")).registerBooksModulePorts();
      }
      expect((await ok(app.request(PLATFORM, "DELETE", `/global/company/delete/${E}`))).body).toEqual({ success: true, message: "Company deleted successfully" });
    },
  },
  {
    title: "a Company made by registration is not deleted: its admin's login, and then the units of measure it starts with, are in the way",
    async run(app: SaveRouteApp) {
      const made = await ok(app.request(PLATFORM, "POST", "/global/company/setup", NEW_COMPANY), 201);
      const id = String(made.body?.data?.company?.id);
      const refused = await changesOfRun(app, async () => {
        expect(said(await ok(app.request(PLATFORM, "DELETE", `/global/company/delete/${id}`), 409))).toBe("This company cannot be deleted: it still has 1 login(s). Switch the company off instead.");
      });
      nothingChanged(refused);
      await app.raw.$executeRawUnsafe(`UPDATE "user" SET is_deleted = true, is_active = false WHERE company_id = '${id}'`);
      const [{ n }] = await app.raw.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM unit_of_measure WHERE company_id = '${id}'`);
      expect(n).toBeGreaterThan(0);
      const kept = await changesOfRun(app, async () => {
        const answer = await ok(app.request(PLATFORM, "DELETE", `/global/company/delete/${id}`), 409);
        expect(answer.body).toMatchObject({ success: false, code: "COMPANY_NOT_EMPTY", error: "This company cannot be deleted: other records still belong to it." });
      });
      nothingChanged(kept);
    },
  },
  {
    title: "a save of the system settings is refused, and the settings sent are not written to the log",
    async run(app: SaveRouteApp) {
      const logged: unknown[] = [];
      const spies = (["log", "info", "warn", "error", "debug"] as const).map((k) => vi.spyOn(console, k).mockImplementation((...args: unknown[]) => void logged.push(args)));
      try {
        await ok(app.request(PLATFORM, "PUT", "/global/settings/system", { section: "general", settings: { appName: "Kismayo-only-text" } }), 501);
      } finally {
        for (const spy of spies) spy.mockRestore();
      }
      expect(JSON.stringify(logged)).not.toContain("Kismayo-only-text");
    },
  },
  // ---------------------------------------------------------------- two at once, ten times each
  {
    title: `one Module switched on for one Company twice at once, ${RUNS} runs: one Entitlement and one row of its log; one request wins`,
    async run(app: SaveRouteApp) {
      for (let run = 0; run < RUNS; run++) {
        const changes = await raced(app, "platform_entitlements", [0, 1].map(() => () => app.request(PLATFORM, "PUT", `/global/entitlements/companies/${C}/assoc`, { status: "active", reason: "Sold" })), [409, "The Entitlement already has this status, source and dates."]);
        expect(changes.platform_entitlements.added).toEqual([expect.objectContaining({ company_id: C, capability: "assoc", status: "active" })]);
        expect(changes.platform_entitlement_changes.added).toHaveLength(1);
      }
    },
  },
  {
    title: `one empty Company deleted twice at once, ${RUNS} runs: it is gone, with one audit row; one request wins`,
    async run(app: SaveRouteApp) {
      for (let run = 0; run < RUNS; run++) {
        const changes = await raced(app, "company", [0, 1].map(() => () => app.request(PLATFORM, "DELETE", `/global/company/delete/${E}`)), [404, NOT_FOUND]);
        expect(changes.company.removed.map((c) => c.id)).toEqual([E]);
        expect(changes.audit_log.added).toHaveLength(1);
      }
    },
  },
  {
    title: `one e-mail template deleted twice at once, ${RUNS} runs: that one is gone and no other; one request wins`,
    async run(app: SaveRouteApp) {
      for (let run = 0; run < RUNS; run++) {
        const changes = await raced(app, "platform_email_templates", [0, 1].map(() => () => app.request(PLATFORM, "DELETE", `/global/settings/email-templates/${TEMPLATE.off}`)), [404, "Template not found"]);
        expect(changes.platform_email_templates.removed.map((t) => t.id)).toEqual([TEMPLATE.off]);
        expect(changes.audit_log.added.map((r) => [r.action, r.entity_id])).toEqual([["DELETE", TEMPLATE.off]]);
      }
    },
  },
  {
    title: `one address taken by two Companies' profiles at once, ${RUNS} runs: one Company has it; one request wins`,
    async run(app: SaveRouteApp) {
      for (let run = 0; run < RUNS; run++) {
        const changes = await raced(app, "company", [ADMIN, D_ADMIN].map((who) => () => app.request(who, "PUT", "/admin/settings/company-profile", { email: "same@example.test" })), [400, EMAIL_TAKEN]);
        expect(changes.company.changed.map((c) => c.after.email)).toEqual(["same@example.test"]);
        expect(changes.audit_log.added).toHaveLength(1);
      }
    },
  },
  {
    title: `one code for a new password sent twice at once, ${RUNS} runs: one request wins, and the password is the winner's`,
    async run(app: SaveRouteApp) {
      for (let run = 0; run < RUNS; run++) {
        await app.restore();
        const passwords = [NEW_PASSWORD, "Third-pass-3!"];
        // The code is checked in the process, not in a table: both are sent in the same moment.
        const race = { answers: await Promise.all(passwords.map((p) => app.request(SELF, "POST", "/settings/password/confirm", { otp: otp.code, newPassword: p, confirmPassword: p }))) };
        oneWins(race.answers, 200);
        const [row] = await app.raw.$queryRawUnsafe<Array<{ password: string; session_version: number }>>(`SELECT password, session_version FROM "user" WHERE id = '${SELF.id}'`);
        const winner = passwords[race.answers.findIndex((a) => a.status === 200)];
        expect(await bcrypt.compare(winner, row.password)).toBe(true);
        expect(row.session_version).toBe(1);
      }
    },
  },
  {
    title: `the first lease terms of a Company saved twice at once, ${RUNS} runs: both saved, one after the other, on one settings row`,
    async run(app: SaveRouteApp) {
      for (let run = 0; run < RUNS; run++) {
        await app.restore();
        const changes = await changesOfRun(app, async () => {
          const race = await app.atOnce("company_settings", [3, 6].map((m) => () => app.request(D_ADMIN, "PUT", "/admin/settings/lease-terms", { minimumLeaseLength: m })));
          expect(race.waited).toBe(2);
          expect(race.answers.map((a) => a.status)).toEqual([200, 200]);
        });
        expect(changes.company_settings.added.map((c) => c.company_id)).toEqual([D]);
        expect([3, 6]).toContain(changes.company_settings.added[0].minimum_lease_length);
        expect(changes.audit_log.added.map((r) => r.entity_type)).toEqual(["LEASE_TERMS", "LEASE_TERMS"]);
      }
    },
  },
  {
    title: `one Module switched off twice at once, ${RUNS} runs: one change row; the other is refused as no change`,
    async run(app: SaveRouteApp) {
      for (let run = 0; run < RUNS; run++) {
        const changes = await raced(app, "platform_entitlements", [0, 1].map(() => () => app.request(PLATFORM, "PUT", `/global/entitlements/companies/${C}/pm`, { status: "suspended", reason: "Unpaid" })), [409, "The Entitlement already has this status, source and dates."]);
        expect(changes.platform_entitlements.changed.map((c) => [c.before.status, c.after.status])).toEqual([["active", "suspended"]]);
        expect(changes.platform_entitlement_changes.added.map((c) => [c.from_status, c.to_status])).toEqual([["active", "suspended"]]);
      }
    },
  },
  {
    title: `one Company registered twice at once, ${RUNS} runs: one Company and one login; the other is refused`,
    async run(app: SaveRouteApp) {
      for (let run = 0; run < RUNS; run++) {
        const changes = await raced(app, "company", [0, 1].map(() => () => app.request(PLATFORM, "POST", "/global/company/setup", NEW_COMPANY)), [400, "Company email already registered"], 201);
        expect(changes.company.added.map((c) => c.name)).toEqual([NEW_COMPANY.name]);
        expect(changes.user.added).toHaveLength(1);
        expect(changes.audit_log.added).toHaveLength(2);
      }
    },
  },
  {
    title: `one address given to two Companies by platform staff at once, ${RUNS} runs: one Company has it; the other is refused`,
    async run(app: SaveRouteApp) {
      for (let run = 0; run < RUNS; run++) {
        const changes = await raced(app, "company", [C, D].map((id) => () => app.request(PLATFORM, "PUT", `/global/company/update/${id}`, { email: "same@example.test" })), [400, EMAIL_TAKEN]);
        expect(changes.company.changed.map((c) => c.after.email)).toEqual(["same@example.test"]);
        expect(changes.audit_log.added).toHaveLength(1);
      }
    },
  },
  {
    title: "GET /global/settings/health: the rows are counted, and the answer holds the process's uptime and memory and nothing else",
    async run(app: SaveRouteApp) {
      const answer = await app.request(PLATFORM, "GET", "/global/settings/health");
      expect(answer.status).toBe(200);
      const { uptime, memory, ...rest } = answer.body?.data;
      expect(rest).toEqual({ status: "healthy", database: "connected", stats: { companies: 3, users: 7, ownerships: 0 }, timestamp: NOW.toISOString() });
      expect(typeof uptime).toBe("number");
      expect(Object.keys(memory).sort()).toEqual(["arrayBuffers", "external", "heapTotal", "heapUsed", "rss"]);
    },
  },
  {
    title: "GET /global/companies/billing/settings where no settings row exists: the read makes one, with the defaults, once",
    async run(app: SaveRouteApp) {
      await app.raw.$executeRawUnsafe(`DELETE FROM platform_integration_settings`);
      const changes = await changesOfRun(app, async () => {
        for (let read = 0; read < 2; read++) expect((await ok(app.request(PLATFORM, "GET", "/global/companies/billing/settings"))).body).toEqual({ success: true, data: { autoDisableOnExpiry: false, expiringSoonDays: 5 } });
      });
      expect(Object.keys(changes)).toEqual(["platform_integration_settings"]);
      expect(changes.platform_integration_settings.added).toEqual([expect.objectContaining({ auto_disable_on_expiry: false, expiring_soon_days: 5, resend_api_key_encrypted: null })]);
    },
  },
  {
    title: "GET /admin/settings/company-profile/timezones: every Company's admin is given the one list, whatever the query says",
    async run(app: SaveRouteApp) {
      const { companyTimeZoneOptions } = await import("@/platform/company-time-zone");
      for (const [who, query] of [[ADMIN, ""], [ADMIN, "?country=none"], [D_ADMIN, ""]] as const) {
        const answer = await app.request(who, "GET", `/admin/settings/company-profile/timezones${query}`);
        expect({ status: answer.status, body: answer.body }).toEqual({ status: 200, body: { success: true, data: companyTimeZoneOptions() } });
      }
    },
  },
  {
    title: `two welcome templates made and switched on at once, ${RUNS} runs: one welcome template is in use; neither answer is a 5xx`,
    async run(app: SaveRouteApp) {
      for (let run = 0; run < RUNS; run++) {
        await app.restore();
        const race = await app.atOnce("platform_email_templates", ["Welcome, one", "Welcome, two"].map((name) => () => app.request(PLATFORM, "POST", "/global/settings/email-templates", { ...TEMPLATE_BODY, name })));
        expect(race.waited).toBe(2);
        await oneActive(app, race.answers);
      }
    },
  },
  {
    title: `a welcome template switched on while another is made and switched on, ${RUNS} runs: one welcome template is in use; neither answer is a 5xx`,
    async run(app: SaveRouteApp) {
      for (let run = 0; run < RUNS; run++) {
        await app.restore();
        const race = await app.atOnce("platform_email_templates", [
          () => app.request(PLATFORM, "POST", `/global/settings/email-templates/${TEMPLATE.off}/activate`),
          () => app.request(PLATFORM, "POST", "/global/settings/email-templates", TEMPLATE_BODY),
        ]);
        expect(race.waited).toBe(2);
        await oneActive(app, race.answers);
      }
    },
  },
  {
    title: `one audit row hidden twice at once, ${RUNS} runs: hidden once, with one row recording it; the other is refused`,
    async run(app: SaveRouteApp) {
      for (let run = 0; run < RUNS; run++) {
        const changes = await raced(app, "audit_log", [0, 1].map(() => () => app.request(PLATFORM, "DELETE", `/global/audit-logs/${AUDIT_ROW}`)), [404, "Audit log not found"]);
        expect(changes.audit_log.changed.map((c) => [c.after.id, c.after.is_deleted])).toEqual([[AUDIT_ROW, true]]);
        expect(changes.audit_log.added.map((r) => [r.action, r.entity_id])).toEqual([["HIDE", AUDIT_ROW]]);
      }
    },
  },
];

// ------------------------------------------------------------------ the reads (ADR-060; pg-read-routes.ts)

const COMPANY_REFUSED: ReadAsk[] = [
  { why: "a manager is refused", actor: MANAGER },
  { why: "a tenant is refused", actor: TENANT_USER },
  { why: "an Owner is refused", actor: OWNER_USER },
  { why: "platform staff are refused", actor: PLATFORM },
  { why: "nobody signed in", actor: null },
];
const PLATFORM_REFUSED: ReadAsk[] = [{ why: "a Company's admin is refused", actor: ADMIN }, ...COMPANY_REFUSED.filter((a) => a.actor !== PLATFORM)];
const reads: ReadRouteCase[] = [
  {
    route: "GET /audit-logs",
    mounts: ["admin"],
    asks: [
      { why: "the first page" },
      { why: "of one action", query: "action=UPDATE" },
      { why: "of one kind of record", query: "entityType=LEASE" },
      { why: "of a Module the Company has not", query: "entityType=ASSOCIATION" },
      { why: "searched", query: "search=HASSAN" },
      { why: "between two days", query: "startDate=2026-12-04&endDate=2026-12-06" },
      { why: "one a page, the second page", query: "page=2&limit=1" },
      { why: "another Company named in the query changes nothing", query: `companyId=${D}` },
      { why: "bad input: a page, a size and a day that are none", query: "page=none&limit=none&startDate=none" },
      { why: "another Company's admin sees its own", actor: D_ADMIN },
      ...COMPANY_REFUSED,
    ],
  },
  { route: "GET /audit-logs/stats", mounts: ["admin"], asks: [{ why: "the Company's" }, { why: "bad input: a query it does not read", query: `companyId=${D}` }, { why: "another Company's admin sees its own", actor: D_ADMIN }, ...COMPANY_REFUSED] },
  {
    route: "GET /audit-logs",
    mounts: ["global"],
    asks: [
      { why: "the first page" },
      { why: "the hidden ones too, oldest first", query: "includeDeleted=true&sortBy=timestamp&sortOrder=asc" },
      { why: "of one Company", query: `companyId=${D}` },
      { why: "of one login", query: `userId=${ADMIN.id}` },
      { why: "of one action and one kind of record", query: "action=UPDATE&entityType=USER" },
      { why: "between two times", query: "startDate=2026-12-02T00:00:00.000Z&endDate=2026-12-04T00:00:00.000Z" },
      { why: "searched", query: "search=banadir" },
      { why: "one a page, the second page", query: "page=2&limit=1" },
      { why: "bad input: an order that is none", query: "sortBy=nonsense" },
      { why: "bad input: a page size over the most", query: "limit=101" },
      { why: "bad input: a day that is no time", query: "startDate=2026-12-02" },
      ...PLATFORM_REFUSED,
    ],
  },
  {
    route: "GET /audit-logs/stats",
    mounts: ["global"],
    asks: [{ why: "all of them" }, { why: "between two days", query: "startDate=2026-12-02&endDate=2026-12-04" }, { why: "bad input: a day that is none", query: "startDate=none" }, ...PLATFORM_REFUSED],
  },
  {
    route: "GET /audit-logs/entity/:entityType/:entityId",
    mounts: ["global"],
    asks: [
      { why: "of one login", params: { entityType: "USER", entityId: MANAGER.id } },
      { why: "of a record whose row is hidden", params: { entityType: "LEASE", entityId: hexId(0x4802) } },
      { why: "bad input: a page size that is none", params: { entityType: "USER", entityId: MANAGER.id }, query: "limit=none" },
      { why: "bad input: an id that cannot be decoded", params: { entityType: "USER", entityId: "%E0%A4%A" } },
      { why: "bad input: a kind that cannot be decoded, nobody signed in", actor: null, params: { entityType: "%E0%A4%A", entityId: "x" } },
      ...PLATFORM_REFUSED.map((a) => ({ ...a, params: { entityType: "USER", entityId: MANAGER.id } })),
    ],
  },
  {
    route: "GET /audit-logs/user/:userId",
    mounts: ["global"],
    asks: [
      { why: "of one login", params: { userId: ADMIN.id } },
      { why: "one a page, the second page", params: { userId: ADMIN.id }, query: "page=2&limit=1" },
      { why: "of a login nobody has", params: { userId: hexId(0xa8ff) } },
      { why: "bad input: a page size that is none", params: { userId: ADMIN.id }, query: "limit=none" },
      { why: "bad input: an id that cannot be decoded", params: { userId: "%E0%A4%A" } },
      ...PLATFORM_REFUSED.map((a) => ({ ...a, params: { userId: ADMIN.id } })),
    ],
  },
  {
    route: "GET /audit-logs/:id",
    mounts: ["global"],
    asks: [
      { why: "one row, its secrets hidden", params: { id: AUDIT.login } },
      { why: "a row that is hidden", params: { id: AUDIT_HIDDEN } },
      { why: "a row nobody has", params: { id: hexId(0x68ff) } },
      { why: "bad input: an id that is not one", params: { id: "nonsense" } },
      { why: "bad input: an id that cannot be decoded", params: { id: "%E0%A4%A" } },
      { why: "an id that cannot be decoded, nobody signed in", actor: null, params: { id: "%E0%A4%A" } },
      ...PLATFORM_REFUSED.map((a) => ({ ...a, params: { id: AUDIT.login } })),
    ],
  },
  // Platform staff's Companies: the list, one of them, and what is counted of it.
  { route: "GET /company/timezones", mounts: ["global"], asks: [{ why: "the list" }, ...PLATFORM_REFUSED] },
  { route: "GET /company/get", mounts: ["global"], asks: [{ why: "every Company" }, { why: "bad input: a query it does not read", query: `companyId=${C}` }, ...PLATFORM_REFUSED] },
  { route: "GET /company/analytics", mounts: ["global"], asks: [{ why: "not built yet: 501" }, ...PLATFORM_REFUSED] },
  ...["get-by-id", "report", "branches", "analytics"].map((read) => ({
    route: `GET /company/${read}/:id`,
    mounts: ["global" as const],
    asks: [
      { why: "a Company with Buildings", params: { id: C } },
      { why: "a Company with none", params: { id: E } },
      { why: "a Company nobody has", params: { id: hexId(0xcff) } },
      { why: "bad input: an id that is not an id", params: { id: "not-an-id" } },
      { why: "bad input: an id that cannot be decoded", params: { id: "%E0%A4%A" } },
      { why: "an id that cannot be decoded, nobody signed in", actor: null, params: { id: "%E0%A4%A" } },
      ...PLATFORM_REFUSED.map((a) => ({ ...a, params: { id: C } })),
    ],
  })),
  // A Company's Module switches, the platform's e-mail templates, and its system settings, which are fixed values.
  {
    route: "GET /entitlements/companies/:companyId",
    mounts: ["global"],
    asks: [
      { why: "one Company's switches", params: { companyId: C } },
      { why: "a Company with none", params: { companyId: E } },
      { why: "a Company nobody has", params: { companyId: hexId(0xf08) } },
      { why: "bad input: an id that is not an id", params: { companyId: "not-an-id" } },
      { why: "bad input: an id that cannot be decoded", params: { companyId: "%E0%A4%A" } },
      { why: "an id that cannot be decoded, nobody signed in", actor: null, params: { companyId: "%E0%A4%A" } },
      ...PLATFORM_REFUSED.map((a) => ({ ...a, params: { companyId: C } })),
    ],
  },
  {
    route: "GET /settings/email-templates",
    mounts: ["global"],
    asks: [{ why: "every template" }, { why: "of one type", query: "type=CREDENTIALS" }, { why: "bad input: a type that is none", query: "type=NONE" }, ...PLATFORM_REFUSED],
  },
  {
    route: "GET /settings/email-templates/:id",
    mounts: ["global"],
    asks: [
      { why: "one in use", params: { id: TEMPLATE.on } },
      { why: "one switched off", params: { id: TEMPLATE.off } },
      { why: "one nobody has", params: { id: hexId(0x68fe) } },
      { why: "bad input: an id that is not an id", params: { id: "not-an-id" } },
      { why: "bad input: an id that cannot be decoded", params: { id: "%E0%A4%A" } },
      { why: "an id that cannot be decoded, nobody signed in", actor: null, params: { id: "%E0%A4%A" } },
      ...PLATFORM_REFUSED.map((a) => ({ ...a, params: { id: TEMPLATE.on } })),
    ],
  },
  { route: "GET /settings/system", mounts: ["global"], asks: [{ why: "the fixed settings" }, { why: "bad input: a section that is none changes nothing", query: "section=none" }, ...PLATFORM_REFUSED] },
  { route: "GET /settings/export", mounts: ["global"], asks: [{ why: "the fixed settings, as a file" }, ...PLATFORM_REFUSED] },
  // The platform's billing settings. Where no settings row exists yet the read makes it: `also` asks it.
  { route: "GET /companies/billing/settings", mounts: ["global"], asks: [{ why: "as they are saved" }, { why: "bad input: a query it does not read", query: "expiringSoonDays=none" }, ...PLATFORM_REFUSED] },
  // Its answer holds the process's own uptime and memory: `also` asks it.
  { route: "GET /settings/health", mounts: ["global"], asks: PLATFORM_REFUSED },
  {
    route: "GET /settings/company-profile",
    mounts: ["admin"],
    asks: [{ why: "the Company's own" }, { why: "bad input: another Company named in the query changes nothing", query: `companyId=${D}` }, { why: "another Company's admin sees its own", actor: D_ADMIN }, ...COMPANY_REFUSED],
  },
  // The list itself is Node's own, so it can change with Node's version: `also` compares it with the app's.
  { route: "GET /settings/company-profile/timezones", mounts: ["admin"], asks: COMPANY_REFUSED },
  {
    // Banadir Homes has no settings row: the read makes it.
    route: "GET /settings/lease-terms",
    mounts: ["admin"],
    writes: { company_settings: "+1" },
    asks: [{ why: "the Company's own" }, { why: "bad input: another Company named in the query changes nothing", query: `companyId=${D}` }, { why: "another Company's admin sees its own", actor: D_ADMIN }, ...COMPANY_REFUSED],
  },
];

const GROUP = new RegExp(`^\\w+ /api/v1/(${[
  "admin/(audit-logs(/stats)?|settings/(company-profile(/timezones)?|lease-terms))$",
  "global/(audit-logs(/|$)|company/|entitlements/|settings/(email-templates|export|health|system)(/|$))",
  "global/companies/(:id/(assign-plan|extend-membership)|billing/settings)$",
  "settings/",
].join("|")})`);
const NOT_SIGNED_IN = { who: NOBODY, actor: null, status: 401, error: "Access denied. No token provided." };
const A_MANAGER = { who: "a manager", actor: MANAGER, status: 403, error: WRONG_ROLE };
const A_TENANT = { who: "a Tenant's login", actor: TENANT_USER, status: 403, error: WRONG_ROLE };
const AN_OWNER = { who: "an Owner's login", actor: OWNER_USER, status: 403, error: WRONG_ROLE };
proveSaveRoutes({
  name: "platform",
  group: GROUP,
  mounts: {
    admin: { actor: ADMIN, strangers: [{ who: FOREIGN_ADMIN, actor: D_ADMIN, status: 404, error: NOT_FOUND }, A_MANAGER, A_TENANT, AN_OWNER, NOT_SIGNED_IN] },
    global: { actor: PLATFORM, strangers: [{ who: "a Company's admin", actor: ADMIN, status: 403, error: WRONG_ROLE }, A_MANAGER, A_TENANT, AN_OWNER, NOT_SIGNED_IN] },
    settings: { actor: SELF, strangers: [NOT_SIGNED_IN] },
  },
  seed,
  reset,
  // Every answer the app gives in this file is read for a secret: each case's, refusal's, stranger's, also entry's and race's.
  scan: noSecrets,
  cases,
  also,
  reads: { recording: path.join(__dirname, "__recordings__", "platform-reads.json"), cases: reads },
  named: { "PUT /api/v1/global/company/branches/:id": "not built yet: it answers 501 and saves nothing (asked in `also`)" },
});
