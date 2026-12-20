/**
 * #233 (P2-19): COMPANY SETTINGS B'S AND THE UTILITY PORTAL'S SUCCESSFUL WRITES ON A REAL POSTGRESQL.
 *
 * The write comparator cannot judge a write whose stored value is random (a provider credential under a random IV, a made
 * webhook secret, a stored logo's address), nor a UtilityCompany or WhatsApp row (the parent Company is a renamed column,
 * the webClientId carries an id inside a string). The handover test (src/gateway/company-settings-b-handover.test.ts) runs
 * those on the in-memory fake client. Here the NestJS controllers run on their real ports through the process's REAL client
 * (SUKAAN_DB=postgres), against real tables, and the test asserts
 *   - every settings row a portal request MAKES names the provider's Company (ADR-054), the WhatsApp row of a first link
 *     included - on PostgreSQL the Express code's create of that row had no companyId and failed;
 *   - a stored credential is not the one sent, decrypts to it, and is in no response; a second save has a new IV;
 *   - PUT /utility/settings/email has SAVED the row when the provider then refuses the key;
 *   - { useCompanyDefaults: true } removes the own service's row and no other, and is refused to an outside provider;
 *   - a legacy one-provider user's missing utilityCompanyIds are written by a read;
 *   - the rate, the active provider, the document look, and the admin mount's alert, job-demo and logo writes;
 *   - no money table gained or lost a row over the whole file.
 * The providers are scripts/p2/fake-providers (no socket, no Chromium), the file store is a fake, and every credential is
 * fake and says so.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database the test may write a schema into (CI's gate job sets it;
 * scripts/suite-shards.js registers this file in POSTGRES_SUITES). It makes and drops its OWN schema, with every table of
 * migrations-postgres and no foreign keys (src/test-support/pg-race.ts).
 */
import { createRequire } from "node:module";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/utils/logger", () => ({
  default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined, success: () => undefined },
}));
/** The whole WhatsApp session service, from the same fake the gate and the comparator arms load. */
vi.mock("@/services/integration/whatsapp-web.service", async () => {
  const { createRequire: make } = await import("node:module");
  return make(__filename)("../../../../../scripts/p2/fake-providers/fake-providers.cjs").whatsappService;
});
vi.mock("@/lib/digitalocean-spaces", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/digitalocean-spaces")>()),
  uploadFile: async (file: { originalname: string }) => ({ success: true, document: { fileUrl: `https://storage.example.invalid/${file.originalname}` } }),
}));

import { dropScratchSchema, hexId, insertRow, makeScratchSchema, PG_URL, type Raw } from "@/test-support/pg-race";

type Fakes = {
  FAKE: Record<"smsPassword" | "smsPasswordRefused" | "resendKey" | "resendKeyRefused", string>;
  sent: Array<Record<string, unknown>>;
  control: { nextStart: string };
  reset: () => void;
  installFetch: () => () => void;
};
const fakes = createRequire(__filename)("../../../../../scripts/p2/fake-providers/fake-providers.cjs") as Fakes;
const { FAKE } = fakes;

const SCHEMA = `p219_settings_${process.pid}`;
const NOW = new Date("2026-12-18T09:00:00.000Z");
const C = hexId(0xc001);
/** An outside provider and the Company's own service, both of Company C, each with its UTILITY_ADMIN. */
const EXT = hexId(0xe001);
const OWN = hexId(0xe002);
/** A second own service, whose rows no request here may touch. */
const OTHER = hexId(0xe003);
const ADMIN = { id: hexId(0xa001), email: "admin@x.test", name: "Ayan", role: "ADMIN", companyId: C };
const EXT_USER = { id: hexId(0xa002), email: "ext@x.test", name: "Ext", role: "UTILITY_ADMIN" };
const OWN_USER = { id: hexId(0xa003), email: "own@x.test", name: "Own", role: "UTILITY_ADMIN" };
/** The tables these routes may change; every other table must hold as many rows at the end as at the start. */
const OWN_TABLES = [
  "audit_log",
  "company_pdf_settings",
  "company_settings",
  "document",
  "scheduled_demo_message",
  "user_utility_company",
  "utility_company_integration_settings",
  "utility_company_pdf_settings",
  "utility_company_sms_settings",
  "utility_company_whats_app_settings",
];

let raw: Raw;
let restoreFetch: () => void = () => undefined;
let decrypt: (stored: string) => string;
let countsAtStart: Record<string, number>;
const c = {} as Record<"providers" | "email" | "sms" | "whatsapp" | "documents" | "alerts" | "companyDocuments" | "demo" | "logo", object>;

type Answer = { status: number; body: { success?: boolean; error?: unknown; data?: Record<string, unknown>; url?: string }; text: string };
async function call(controller: object, method: string, user: object, body: unknown = {}, extra: Record<string, unknown> = {}): Promise<Answer> {
  let status = 200;
  let answered: Answer["body"] = {};
  const res = {
    status(n: number) {
      status = n;
      return res;
    },
    json(b: Answer["body"]) {
      answered = b;
      return res;
    },
  };
  const req = { query: {}, params: {}, headers: {}, ip: "127.0.0.1", get: () => undefined, body, user, ...extra };
  await (controller as Record<string, (a: unknown, b: unknown) => Promise<void>>)[method](req, res);
  return { status, body: answered, text: JSON.stringify(answered) };
}
const rows = async <T = Record<string, unknown>>(table: string, key: string, value: string) => raw.$queryRawUnsafe<T[]>(`SELECT * FROM "${table}" WHERE "${key}" = $1`, value);
const only = async <T = Record<string, unknown>>(table: string, key: string, value: string): Promise<T> => {
  const all = await rows<T>(table, key, value);
  expect(all, `${table}.${key}`).toHaveLength(1);
  return all[0];
};
const own = <T = Record<string, unknown>>(table: string, provider: string) => only<T>(table, "utility_company_id", provider);
async function rowCounts(): Promise<Record<string, number>> {
  const tables = await raw.$queryRawUnsafe<Array<{ t: string }>>(`SELECT table_name AS t FROM information_schema.tables WHERE table_schema = $1 AND table_type = 'BASE TABLE' ORDER BY 1`, SCHEMA);
  const out: Record<string, number> = {};
  for (const { t } of tables) out[t] = Number((await raw.$queryRawUnsafe<Array<{ n: bigint }>>(`SELECT count(*) AS n FROM "${t}"`))[0].n);
  return out;
}

describe.skipIf(!PG_URL)("#233: company settings B and the utility portal's settings, on a real PostgreSQL", { timeout: 60_000 }, () => {
  beforeAll(async () => {
    const made = await makeScratchSchema(SCHEMA);
    raw = made.raw;
    await insertRow(raw, SCHEMA, "company", { id: C, name: "Hamar Homes", email: "c@x.test", phone: "1", updated_at: NOW });
    for (const [id, name, type, isOwn] of [[EXT, "Nadiif Waste", "WASTE", false], [OWN, "Hamar Power", "ELECTRICITY", true], [OTHER, "Hamar Water", "WATER", true]] as const) {
      await insertRow(raw, SCHEMA, "utility_company", { id, name, type, is_own_company_utility: isOwn, company_id: C, updated_at: NOW });
    }
    await insertRow(raw, SCHEMA, "user", { id: ADMIN.id, email: ADMIN.email, name: ADMIN.name, role: "ADMIN", password: "x", company_id: C, updated_at: NOW });
    for (const [u, provider] of [[EXT_USER, EXT], [OWN_USER, OWN]] as const) {
      await insertRow(raw, SCHEMA, "user", { id: u.id, email: u.email, name: u.name, role: "UTILITY_ADMIN", password: "x", company_id: C, utility_company_id: provider, updated_at: NOW });
    }
    await insertRow(raw, SCHEMA, "utility_company_sms_settings", { id: hexId(0xd001), company_id: C, utility_company_id: OTHER, username: "other", api_password_encrypted: "x", sender_id: "OTHER", updated_at: NOW });
    vi.stubEnv("SUKAAN_DB", "postgres");
    vi.stubEnv("DATABASE_URL_POSTGRES", made.url);
    for (const name of ["HORMUUD_API_BASE", "RESEND_BASE_URL", "SMS_CREDENTIALS_KEY"]) vi.stubEnv(name, "");
    vi.stubEnv("API_PUBLIC_URL", "https://api.x.test");
    restoreFetch = fakes.installFetch();
    fakes.reset();
    vi.resetModules();

    const portal = await import("./prisma-portal-settings");
    const company = await import("@/areas/platform/company-settings/infrastructure/prisma-company-settings-b");
    const outside = await import("@/areas/platform/company-settings/infrastructure/providers");
    const cipher = new outside.SmsKeyCredentialCipher();
    decrypt = (stored) => cipher.decrypt(stored);
    const providers = new portal.PrismaPortalProviders();
    c.providers = new (await import("../presentation/portal-providers.controller")).PortalProvidersController(providers);
    c.email = new (await import("../presentation/portal-email.controller")).PortalEmailController(providers, new portal.PrismaPortalEmail(), cipher, new outside.ResendEmailProvider());
    c.sms = new (await import("../presentation/portal-sms.controller")).PortalSmsController(providers, new portal.PrismaPortalSms(), cipher, new outside.HormuudSmsProvider());
    c.whatsapp = new (await import("../presentation/portal-whatsapp.controller")).PortalWhatsAppController(providers, new portal.SessionPortalWhatsApp(), new outside.RequestFaultAlarm());
    c.documents = new (await import("../presentation/portal-documents.controller")).PortalDocumentsController(providers, new portal.PrismaPortalDocuments());
    c.alerts = new (await import("@/areas/platform/company-settings/presentation/alert-settings.controller")).AlertSettingsController(new company.PrismaAlertSettings());
    c.companyDocuments = new (await import("@/areas/platform/company-settings/presentation/document-settings.controller")).DocumentSettingsController(new company.PrismaDocumentSettings());
    c.demo = new (await import("@/areas/platform/company-settings/presentation/job-demo.controller")).JobDemoController(new company.PrismaDemoMessages());
    c.logo = new (await import("@/areas/platform/company-settings/presentation/company-logo.controller")).CompanyLogoController(new company.SpacesCompanyLogo());
    countsAtStart = await rowCounts();
  }, 180_000);

  afterAll(async () => {
    restoreFetch();
    if (raw) {
      const prisma = (await import("@/lib/prisma")).default as unknown as { $disconnect: () => Promise<void> };
      await prisma.$disconnect();
    }
    await dropScratchSchema(raw, SCHEMA);
    vi.unstubAllEnvs();
  });

  it("a read writes a legacy one-provider user's missing assignment, once", async () => {
    expect(await rows("user_utility_company", "user_id", EXT_USER.id)).toEqual([]);
    for (let i = 0; i < 2; i++) expect((await call(c.providers, "settings", EXT_USER)).status).toBe(200);
    expect(await rows("user_utility_company", "user_id", EXT_USER.id)).toEqual([{ user_id: EXT_USER.id, utility_company_id: EXT }]);
  });

  it("PUT /utility/active-company: an unassigned provider is refused; an assigned one is stored", async () => {
    expect((await call(c.providers, "setActive", EXT_USER, { utilityCompanyId: OTHER })).status).toBe(403);
    await insertRow(raw, SCHEMA, "user_utility_company", { user_id: EXT_USER.id, utility_company_id: OWN });
    const moved = await call(c.providers, "setActive", EXT_USER, { utilityCompanyId: OWN });
    expect(moved.status, moved.text).toBe(200);
    expect(await only("user", "id", EXT_USER.id)).toMatchObject({ utility_company_id: OWN });
    expect((await call(c.providers, "setActive", EXT_USER, { utilityCompanyId: EXT })).status).toBe(200);
    expect(await only("user", "id", EXT_USER.id)).toMatchObject({ utility_company_id: EXT });
  });

  it("PUT /utility/settings: a waste provider's fee is stored and its rate ignored; a metered provider's the other way", async () => {
    const waste = await call(c.providers, "update", EXT_USER, { ratePerUnit: 9, fixedAmount: 7.5, unitLabel: "fee" });
    expect(waste.status, waste.text).toBe(200);
    expect(await only("utility_company", "id", EXT)).toMatchObject({ rate_per_unit: null, fixed_amount: 7.5, unit_label: "fee", company_id: C });
    expect((await call(c.providers, "update", OWN_USER, { ratePerUnit: 0.6, fixedAmount: 7.5 })).status).toBe(200);
    expect(await only("utility_company", "id", OWN)).toMatchObject({ rate_per_unit: 0.6, fixed_amount: null, company_id: C });
  });

  it("PUT /utility/settings/email: the row names its Company; the key is encrypted and never answered; a refused key is a 400 with the row saved", async () => {
    const ok = await call(c.email, "update", EXT_USER, { fromName: "Nadiif", fromEmail: "bills@x.test", apiKey: FAKE.resendKey });
    expect(ok.status, ok.text).toBe(200);
    const stored = await own<{ resend_api_key_encrypted: string; email_last_verified_at: Date }>("utility_company_integration_settings", EXT);
    expect(stored).toMatchObject({ company_id: C, email_address: "bills@x.test", from_name: "Nadiif", smtp_port: 587, smtp_use_tls: true, email_last_verified_at: expect.any(Date) });
    expect(decrypt(stored.resend_api_key_encrypted)).toBe(FAKE.resendKey);
    for (const secret of [FAKE.resendKey, stored.resend_api_key_encrypted]) expect(ok.text).not.toContain(secret);

    const refused = await call(c.email, "update", EXT_USER, { fromName: "Saved all the same", apiKey: FAKE.resendKeyRefused });
    expect(refused.status, refused.text).toBe(400);
    const after = await own<{ resend_api_key_encrypted: string; from_name: string; email_last_verified_at: Date }>("utility_company_integration_settings", EXT);
    expect(after.from_name).toBe("Saved all the same");
    expect(decrypt(after.resend_api_key_encrypted)).toBe(FAKE.resendKeyRefused);
    expect(after.email_last_verified_at).toEqual(stored.email_last_verified_at);
    expect(refused.text).not.toContain(FAKE.resendKeyRefused);
  });

  it("PUT /utility/settings/sms: a refused credential writes nothing; the first save makes a webhook secret and names the Company; a second has a new IV", async () => {
    const refused = await call(c.sms, "update", EXT_USER, { username: "nadiif", senderId: "NADIIF", apiPassword: FAKE.smsPasswordRefused });
    expect(refused.status, refused.text).toBe(500);
    expect(await rows("utility_company_sms_settings", "utility_company_id", EXT)).toEqual([]);

    const first = await call(c.sms, "update", EXT_USER, { username: "nadiif", senderId: "NADIIF", apiPassword: FAKE.smsPassword });
    expect(first.status, first.text).toBe(200);
    const row = await own<{ api_password_encrypted: string; dlr_webhook_secret: string }>("utility_company_sms_settings", EXT);
    expect(row).toMatchObject({ company_id: C, username: "nadiif", sender_id: "NADIIF" });
    expect(row.dlr_webhook_secret).toMatch(/^[0-9a-f]{48}$/);
    expect(decrypt(row.api_password_encrypted)).toBe(FAKE.smsPassword);
    for (const secret of [FAKE.smsPassword, row.api_password_encrypted]) expect(first.text).not.toContain(secret);

    expect((await call(c.sms, "update", EXT_USER, { senderId: "NADIIF2" })).status).toBe(200);
    const again = await own<{ api_password_encrypted: string }>("utility_company_sms_settings", EXT);
    expect(again).toMatchObject({ username: "nadiif", sender_id: "NADIIF2", dlr_webhook_secret: row.dlr_webhook_secret });
    expect(again.api_password_encrypted).not.toBe(row.api_password_encrypted);
    expect(decrypt(again.api_password_encrypted)).toBe(FAKE.smsPassword);
  });

  it("WhatsApp: a FIRST link makes the row, naming its Company; the phone linked while starting; a test; the switch; the unlink", async () => {
    expect((await call(c.whatsapp, "disconnect", OWN_USER)).status, "an own service without a row of its own").toBe(400);
    const qr = await call(c.whatsapp, "connect", EXT_USER);
    expect(qr.status, qr.text).toBe(200);
    expect(await own("utility_company_whats_app_settings", EXT)).toMatchObject({ company_id: C, web_status: "initializing", enabled: false, web_client_id: `utility_${EXT}` });
    expect((await call(c.whatsapp, "update", EXT_USER, { enabled: true })).status).toBe(400);

    fakes.reset();
    fakes.control.nextStart = "ready";
    const ready = await call(c.whatsapp, "connect", EXT_USER);
    expect(ready.status, ready.text).toBe(200);
    expect(await own("utility_company_whats_app_settings", EXT)).toMatchObject({ company_id: C, web_status: "ready", enabled: true, linked_push_name: "Fake Phone" });
    expect((await call(c.whatsapp, "sendTest", EXT_USER, { toPhone: "0610000222", message: "Hello" })).status).toBe(200);
    expect(fakes.sent.filter((s) => s.provider === "whatsapp")).toHaveLength(1);
    expect((await call(c.whatsapp, "update", EXT_USER, { enabled: false })).status).toBe(200);
    expect(await own("utility_company_whats_app_settings", EXT)).toMatchObject({ web_status: "ready", enabled: false });
    expect((await call(c.whatsapp, "disconnect", EXT_USER)).status).toBe(200);
    expect(await own("utility_company_whats_app_settings", EXT)).toMatchObject({ web_status: "disconnected", enabled: false, linked_phone: null });
  });

  it("PUT /utility/settings/pdf: the row names its Company; an own service is refused and has no row", async () => {
    const ok = await call(c.documents, "update", EXT_USER, { pdfBrandColor: "#0E7490", pdfLogoWidth: 500, pdfFooterText: " Thanks " });
    expect(ok.status, ok.text).toBe(200);
    expect(await own("utility_company_pdf_settings", EXT)).toMatchObject({ company_id: C, pdf_brand_color: "#0e7490", pdf_accent_color: "#7c3aed", pdf_logo_width: 180, pdf_footer_text: "Thanks" });
    expect((await call(c.documents, "update", OWN_USER, { pdfFooterText: "x" })).status).toBe(400);
    expect(await rows("utility_company_pdf_settings", "utility_company_id", OWN)).toEqual([]);
  });

  it("useCompanyDefaults removes the own service's row and no other's; an outside provider is refused and keeps its row", async () => {
    expect((await call(c.sms, "update", OWN_USER, { username: "own", senderId: "OWN", apiPassword: FAKE.smsPassword })).status).toBe(200);
    expect(await own("utility_company_sms_settings", OWN)).toMatchObject({ company_id: C });
    const reverted = await call(c.sms, "update", OWN_USER, { useCompanyDefaults: true });
    expect(reverted.status, reverted.text).toBe(200);
    expect(reverted.body.data).toMatchObject({ useCompanyDefaults: true, isPersisted: false, readOnly: true });
    expect(await rows("utility_company_sms_settings", "utility_company_id", OWN)).toEqual([]);
    expect(await own("utility_company_sms_settings", OTHER)).toMatchObject({ username: "other" });

    expect((await call(c.sms, "update", EXT_USER, { useCompanyDefaults: true })).status).toBe(400);
    expect(await own("utility_company_sms_settings", EXT)).toMatchObject({ username: "nadiif" });
  });

  it("the admin mount: the alert switch, the document look and a demo message", async () => {
    expect((await call(c.alerts, "update", ADMIN, { maintenanceAlertsEnabled: false })).status).toBe(200);
    expect(await only("company_settings", "company_id", C)).toMatchObject({ maintenance_alerts_enabled: false });
    expect((await call(c.companyDocuments, "update", ADMIN, { pdfTaxId: "T-1", pdfShowTaxId: true })).status).toBe(200);
    expect(await only("company_pdf_settings", "company_id", C)).toMatchObject({ pdf_tax_id: "T-1", pdf_show_tax_id: true });

    const at = new Date(Date.now() + 3_600_000).toISOString();
    const made = await call(c.demo, "schedule", ADMIN, { scheduledAt: at, message: "Hello", emailTo: "a@x.test", whatsappTo: "0610000222" });
    expect(made.status, made.text).toBe(201);
    expect(await only("scheduled_demo_message", "company_id", C)).toMatchObject({ status: "PENDING", message: "Hello", email_to: "a@x.test", created_by_id: ADMIN.id });
  });

  it("the logo: one Document, the Company's column and one audit row", async () => {
    const file = { fieldname: "logo", originalname: "logo.png", mimetype: "image/png", size: 100, buffer: Buffer.alloc(100) };
    const up = await call(c.logo, "upload", ADMIN, {}, { files: [file] });
    expect(up.status, up.text).toBe(200);
    const url = "https://storage.example.invalid/logo.png";
    expect(up.body.url?.startsWith(url)).toBe(true);
    expect(await only("company", "id", C)).toMatchObject({ logo: url });
    expect(await only("document", "company_id", C)).toMatchObject({ type: "LOGO", status: "APPROVED", url, uploaded_by_id: ADMIN.id, file_size: 100 });
    expect(await only("audit_log", "company_id", C)).toMatchObject({ action: "UPDATE", entity_type: "COMPANY", entity_id: C, old_data: { logo: null }, new_data: { logo: url } });
  });

  it("no other table gained or lost a row: no money table", async () => {
    const now = await rowCounts();
    expect(Object.keys(now).filter((t) => now[t] !== countsAtStart[t]).sort()).toEqual([...OWN_TABLES].sort());
  });
});
