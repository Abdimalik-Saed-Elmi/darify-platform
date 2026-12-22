/**
 * THE SAVE ROUTES OF THE PLATFORM AND SETTINGS STILL ON EXPRESS, ON A REAL POSTGRESQL: the Company's own profile and lease
 * terms (admin), platform staff's Companies (changed, switched off and on, a logo and a document, deleted when empty), a
 * Company's plan and membership, the platform's billing settings, a Company's Module switches, the platform's e-mail
 * templates and system settings, an audit row hidden, and a login's own password (the /settings mount).
 * One route is named and proved by its refusals in `also`: a Company's registration.
 *
 * What each case proves, and how, is in src/test-support/pg-save-routes.ts. A case is written once and runs on every
 * mount that serves it. Who is refused, on each mount:
 *   admin     another Company's admin (where the route names no record, each Company's admin changes its own: proved in
 *             `also`), a manager, a Tenant's login, an Owner's login, nobody signed in;
 *   global    a Company's admin, a manager, a Tenant's login, an Owner's login, nobody signed in;
 *   settings  nobody signed in. Every login may change its own password and no other: the route names no login, and
 *             `also` proves a Tenant's and an Owner's login each change their own row only.
 * No route of the group is served on the manager mount, so no manager of another Building is asked.
 * Each route's own refusals follow. Every answer the app gives here (each case's, refusal's, stranger's, `also` entry's
 * and race's) is read for a password hash, a stored ciphertext, the stand-in providers' secrets, and every
 * one-time code the app issued: none may appear. What the app keeps in its own process (revoked tokens, one-time codes)
 * is put back before every test. After the cases, `also` proves what takes more than one request, and six writes sent
 * twice at once, ten times each: a Module switched on, a Company deleted, a template deleted, one address taken by two
 * Companies, a code for a new password, and a Company's first lease terms.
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
import { codeAt } from "@/areas/platform/authenticator-app/app-code";
import { sealAppSecret } from "@/areas/platform/authenticator-app/app-secret-crypto";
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
/** E-mail templates: the two defaults are made by the app; these are a custom one switched off, and one switched on. */
const TEMPLATE = { off: hexId(0x6841), on: hexId(0x6842) };
const DEFAULT = { welcome: "", credentials: "" };
/** What each seeded secret is stored as: no answer may carry it. */
const STORED: string[] = [];
/** The code SELF has waiting at the start of each test, kept in the process, not in a table. */
const otp = { code: "" };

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
  for (const [id, name, plan] of [[C, "Hamar Homes", PLAN.fifty], [D, "Banadir Homes", null], [E, "Jubba Homes", null]] as const) {
    await add("company", { id, name, email: `office.${name.split(" ")[0].toLowerCase()}@example.test`, phone: "+252615550800", country: "Somalia", city: "Mogadishu", timezone: "Africa/Mogadishu", currency: "USD", is_active: true, current_plan_id: plan, ...at });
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
  await add("audit_log", { id: AUDIT_ROW, action: "UPDATE", entity_type: "LEASE", entity_id: hexId(0x4801), description: "Changed a lease", company_id: C, user_id: ADMIN.id, is_deleted: false });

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
  await add("platform_email_templates", { id: TEMPLATE.on, name: "Keys, short", type: "CREDENTIALS", subject: "Your login", html_body: "<p>Sign in at {{loginUrl}}</p>", is_default: false, is_active: true, ...at });
  await app.raw.$executeRawUnsafe(`UPDATE platform_email_templates SET is_active = false WHERE id = '${DEFAULT.credentials}'`);
}

/**
 * What the app keeps in its own process, put back after every restore: no token is revoked, and SELF has one code for a
 * new password waiting, none of its tries spent. The codes are dropped by reading the store a day on, when each has expired.
 */
async function reset() {
  const { tokenBlacklist } = await import("@/lib/token-blacklist");
  const { cleanupExpiredOTPs, createOTP } = await import("@/services/otpService");
  await tokenBlacklist.clear();
  vi.setSystemTime(new Date(NOW.getTime() + 2 * 86_400_000));
  await cleanupExpiredOTPs();
  vi.setSystemTime(NOW);
  otp.code = (await createOTP(SELF.email, SELF.id, "password_reset")).otp;
}

// ------------------------------------------------------------------ what no answer may carry

const SECRETS = (): Array<string | RegExp> => [
  /\$2[aby]\$\d\d\$/,
  ...STORED,
  ...[fake.FAKE.resendKey, fake.FAKE.smsPassword, fake.FAKE.hormuudToken, fake.FAKE.cryptoKey],
  // A code standing alone: not a run of digits inside an id or a number.
  ...[...new Set(issued)].map((code) => new RegExp(`(?<![A-Za-z0-9])${code}(?![A-Za-z0-9])`)),
];
/** Set while a request whose route is named, not tested, is sent: its answer is not judged, only what it writes. */
let answerNotJudged = false;
const noSecrets = (a: Answer) => {
  if (answerNotJudged) return;
  for (const s of SECRETS()) typeof s === "string" ? expect(a.text).not.toContain(s) : expect(a.text).not.toMatch(s);
};

// ------------------------------------------------------------------ the requests

const FOREIGN_ADMIN = "another Company's admin";
const NOBODY = "nobody signed in";
/** The request names no record: each Company's admin changes its own. */
const OWN_RECORD = { [FOREIGN_ADMIN]: null };
const WRONG_ROLE = "Access denied. Insufficient permissions.";
const NOT_FOUND = "Company not found";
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
    audit: [],
    writes: { company_settings: "~1" },
    strangers: OWN_RECORD,
    saved({ changes, answer }) {
      expect(changes.company_settings.changed[0].after).toMatchObject({ company_id: C, minimum_lease_length: 6 });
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
      { why: "a Company nobody has", params: { id: hexId(0xcff) }, status: 404, error: NOT_FOUND },
    ],
  },
  {
    route: "PATCH /company/toggle-status/:id",
    mounts: ["global"],
    params: { id: C },
    status: 200,
    audit: [],
    writes: { company: "~1" },
    saved({ changes, answer }) {
      expect(changes.company.changed[0].after).toMatchObject({ id: C, is_active: false, is_deleted: false });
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
      { why: "a Company with a Building", params: { id: C }, status: 409, error: "This company cannot be deleted: it still has 1 building(s). Remove them first." },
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
    audit: [],
    writes: { platform_email_templates: "+1 ~1" },
    saved({ changes, answer }) {
      const [made] = changes.platform_email_templates.added;
      expect(made).toMatchObject({ name: "Welcome, warm", type: "WELCOME", subject: "Welcome, {{adminName}}", is_default: false, is_active: true });
      // The default welcome is switched off: one template of a type is in use.
      expect(changes.platform_email_templates.changed.map((c) => [c.after.id, c.before.is_active, c.after.is_active])).toEqual([[DEFAULT.welcome, true, false]]);
      expect(answer.body?.data).toMatchObject({ id: made.id, isActive: true });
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
    audit: [],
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
    audit: [],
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
    audit: [],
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
    audit: [],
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
    status: 200,
    audit: [],
    writes: {},
    saved({ answer }) {
      expect(answer.body).toEqual({ success: true, message: "general settings updated successfully", data: { appName: "Darify" } });
    },
    refuses: [{ why: "no section", body: { settings: { appName: "Darify" } }, status: 400, error: "Section and settings data required" }],
  },
  {
    route: "DELETE /audit-logs/:id",
    mounts: ["global"],
    params: { id: AUDIT_ROW },
    status: 200,
    audit: [],
    writes: { audit_log: "~1" },
    saved({ changes, answer }) {
      expect(changes.audit_log.changed[0].after).toMatchObject({ id: AUDIT_ROW, is_deleted: true, action: "UPDATE", entity_type: "LEASE" });
      expect(answer.body).toMatchObject({ success: true, message: "Audit log deleted successfully" });
    },
    refuses: [],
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
    audit: [],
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
      { why: "a wrong code", get body() { return { otp: otp.code === "111111" ? "222222" : "111111", newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD }; }, status: 401, error: /^Invalid OTP/ },
      { why: "the password it has", get body() { return { otp: otp.code, newPassword: PASSWORD, confirmPassword: PASSWORD }; }, status: 400, error: "New password must be different from current password" },
    ],
  },
  {
    route: "POST /reset-password",
    mounts: ["settings"],
    body: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD },
    status: 200,
    audit: [],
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
/** Exactly one of two answers is the winner's status; the other is refused. */
const oneWins = (answers: Answer[], status: number) => {
  expect(answers.filter((a) => a.status === status), "one winner").toHaveLength(1);
  expect(answers.find((a) => a.status !== status)!.status, "the other is refused").toBeGreaterThanOrEqual(400);
};
/** Two requests at once from the seeded rows, one winning with 200: what changed. */
const raced = async (app: SaveRouteApp, table: string, requests: Array<() => Promise<Answer>>): Promise<Changes> => {
  await app.restore();
  return changesOfRun(app, async () => {
    const race = await app.atOnce(table, requests);
    expect(race.waited).toBe(2);
    oneWins(race.answers, 200);
  });
};

const also = [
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
      expect(changes.audit_log.added.map((r) => [r.company_id, r.entity_id])).toEqual([[D, D]]);
    },
  },
  {
    title: "a Tenant's and an Owner's login each change their own password and no other row",
    async run(app: SaveRouteApp) {
      for (const who of [TENANT_USER, OWNER_USER]) {
        await app.restore();
        const changes = await changesOfRun(app, () => ok(app.request(who, "POST", "/settings/reset-password", { currentPassword: PASSWORD, newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD })));
        expect(Object.keys(changes)).toEqual(["user"]);
        expect(changes.user.changed.map((c) => c.after.id)).toEqual([who.id]);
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
    title: "a code for a new password, asked by a login whose Company has no e-mail: 503 and nothing is sent; the Company's settings row is made, with nothing in it",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        const refused = await ok(app.request(D_ADMIN, "POST", "/settings/password/request-otp"), 503);
        expect(refused.body).toMatchObject({ success: false, code: "OTP_DELIVERY_UNAVAILABLE" });
      });
      expect(Object.keys(changes)).toEqual(["company_settings"]);
      expect(changes.company_settings.added).toEqual([expect.objectContaining({ company_id: D, resend_api_key_encrypted: null })]);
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
      nothingChanged(changes);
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
    title: "a Company registered by the platform: the Company, its admin login, its units of measure and the admin's invitation are added, two audit rows written and two e-mails sent to the admin",
    async run(app: SaveRouteApp) {
      // The route is named, not tested: this proves what it writes and sends, and does not judge its answer.
      let status = 0;
      const changes = await changesOfRun(app, async () => {
        answerNotJudged = true;
        try {
          ({ status } = await app.request(PLATFORM, "POST", "/global/company/setup", { ...NEW_COMPANY, isActive: true }));
        } finally {
          answerNotJudged = false;
        }
      });
      expect(status).toBe(201);
      expect(Object.fromEntries(Object.entries(changes).filter(([, t]) => t.added.length + t.removed.length + t.changed.length > 0).map(([table, t]) => [table, [t.added.length, t.changed.length, t.removed.length]]))).toEqual({
        company: [1, 0, 0], user: [1, 0, 0], unit_of_measure: [10, 0, 0], platform_user_invitations: [1, 0, 0], audit_log: [2, 0, 0],
      });
      const [company] = changes.company.added;
      const [login] = changes.user.added;
      expect({ name: company.name, code: company.code, is_active: company.is_active }).toEqual({ name: NEW_COMPANY.name, code: NEW_COMPANY.code, is_active: true });
      expect(String(company.email).toLowerCase()).toBe(NEW_COMPANY.email.toLowerCase());
      expect(login).toMatchObject({ email: NEW_COMPANY.superAdminEmail.toLowerCase(), company_id: company.id, role: "ADMIN", is_active: true });
      expect(await bcrypt.compare(NEW_COMPANY.password, String(login.password))).toBe(true);
      expect(changes.unit_of_measure.added.every((u) => u.company_id === company.id)).toBe(true);
      const [invitation] = changes.platform_user_invitations.added;
      expect(invitation).toMatchObject({ email: login.email, company_id: company.id, accepted_at: null });
      expect(changes.audit_log.added.map((r) => [r.action, r.entity_type, r.entity_id, r.company_id, r.user_id]).sort()).toEqual(
        [["CREATE", "COMPANY", company.id, PLATFORM.companyId, PLATFORM.id], ["CREATE", "USER", login.id, PLATFORM.companyId, PLATFORM.id]].sort(),
      );
      expect(app.sent.map((m) => (m as { to: string[] }).to)).toEqual([[login.email], [login.email]]);
      expect(app.stored).toEqual([]);
    },
  },
  {
    title: "a Company's registration refused: the wrong role, nobody signed in, a body the rules refuse, and an address in use; nothing changes and nothing is sent or stored",
    async run(app: SaveRouteApp) {
      const refusals: Array<[why: string, who: Actor | null, body: unknown, status: number, error: string | RegExp]> = [
        ["a Company's admin", ADMIN, NEW_COMPANY, 403, WRONG_ROLE],
        ["a manager", MANAGER, NEW_COMPANY, 403, WRONG_ROLE],
        ["a Tenant's login", TENANT_USER, NEW_COMPANY, 403, WRONG_ROLE],
        ["an Owner's login", OWNER_USER, NEW_COMPANY, 403, WRONG_ROLE],
        ["nobody signed in", null, NEW_COMPANY, 401, "Access denied. No token provided."],
        ["nothing", PLATFORM, {}, 400, "Company information required"],
        ["no password", PLATFORM, { ...NEW_COMPANY, password: undefined }, 400, "Invalid request data"],
        ["a building allowance", PLATFORM, { ...NEW_COMPANY, maxBuildings: 9 }, 400, /^A building allowance is not a company field/],
        ["a Company's address in use", PLATFORM, { ...NEW_COMPANY, email: "office.hamar@example.test" }, 400, "Company email already registered"],
        ["a login's address in use", PLATFORM, { ...NEW_COMPANY, superAdminEmail: ADMIN.email.toUpperCase() }, 400, "Email already registered"],
        ["a time zone west of UTC", PLATFORM, { ...NEW_COMPANY, timezone: "America/New_York" }, 400, "Invalid request data"],
      ];
      for (const [why, who, body, status, error] of refusals) {
        const changes = await changesOfRun(app, async () => {
          expect(said(await ok(app.request(who, "POST", "/global/company/setup", body), status)), why).toMatch(error);
        });
        nothingChanged(changes);
      }
      expect([...app.sent, ...app.stored]).toEqual([]);
    },
  },
  // ---------------------------------------------------------------- two at once, ten times each
  {
    title: `one Module switched on for one Company twice at once, ${RUNS} runs: one Entitlement and one row of its log; one request wins`,
    async run(app: SaveRouteApp) {
      for (let run = 0; run < RUNS; run++) {
        const changes = await raced(app, "platform_entitlements", [0, 1].map(() => () => app.request(PLATFORM, "PUT", `/global/entitlements/companies/${C}/assoc`, { status: "active", reason: "Sold" })));
        expect(changes.platform_entitlements.added).toEqual([expect.objectContaining({ company_id: C, capability: "assoc", status: "active" })]);
        expect(changes.platform_entitlement_changes.added).toHaveLength(1);
      }
    },
  },
  {
    title: `one empty Company deleted twice at once, ${RUNS} runs: it is gone, with one audit row; one request wins`,
    async run(app: SaveRouteApp) {
      for (let run = 0; run < RUNS; run++) {
        const changes = await raced(app, "company", [0, 1].map(() => () => app.request(PLATFORM, "DELETE", `/global/company/delete/${E}`)));
        expect(changes.company.removed.map((c) => c.id)).toEqual([E]);
        expect(changes.audit_log.added).toHaveLength(1);
      }
    },
  },
  {
    title: `one e-mail template deleted twice at once, ${RUNS} runs: that one is gone and no other; one request wins`,
    async run(app: SaveRouteApp) {
      for (let run = 0; run < RUNS; run++) {
        const changes = await raced(app, "platform_email_templates", [0, 1].map(() => () => app.request(PLATFORM, "DELETE", `/global/settings/email-templates/${TEMPLATE.off}`)));
        expect(changes.platform_email_templates.removed.map((t) => t.id)).toEqual([TEMPLATE.off]);
      }
    },
  },
  {
    title: `one address taken by two Companies' profiles at once, ${RUNS} runs: one Company has it; one request wins`,
    async run(app: SaveRouteApp) {
      for (let run = 0; run < RUNS; run++) {
        const changes = await raced(app, "company", [ADMIN, D_ADMIN].map((who) => () => app.request(who, "PUT", "/admin/settings/company-profile", { email: "same@example.test" })));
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
    title: `the first lease terms of a Company saved twice at once, ${RUNS} runs: one settings row; one request wins`,
    async run(app: SaveRouteApp) {
      for (let run = 0; run < RUNS; run++) {
        const changes = await raced(app, "company_settings", [3, 6].map((m) => () => app.request(D_ADMIN, "PUT", "/admin/settings/lease-terms", { minimumLeaseLength: m })));
        expect(changes.company_settings.added.map((c) => c.company_id)).toEqual([D]);
        expect([3, 6]).toContain(changes.company_settings.added[0].minimum_lease_length);
      }
    },
  },
];

const GROUP = new RegExp(`^\\w+ /api/v1/(${[
  "admin/settings/(company-profile|lease-terms)$",
  "global/(audit-logs/|company/(setup|update/|toggle-status/|delete/|upload/)|entitlements/|settings/(email-templates|system)(/|$))",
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
  named: {
    "POST /api/v1/global/company/setup": "proved by its refusals in also: a Company's admin, a manager, a Tenant's and an Owner's login, nobody signed in, a body the rules refuse, and an address in use",
  },
});
