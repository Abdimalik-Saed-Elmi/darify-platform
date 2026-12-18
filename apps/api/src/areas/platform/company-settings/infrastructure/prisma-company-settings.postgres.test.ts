/**
 * #221 (P2-18): COMPANY SETTINGS A'S SUCCESSFUL WRITES ON A REAL POSTGRESQL.
 *
 * The write comparator cannot judge a write whose stored value is random - a provider credential under AES-256-GCM with a
 * random IV, a made webhook secret - nor a WhatsApp row whose webClientId carries the Company's id inside a string. The
 * handover test (src/gateway/company-settings-a-handover.test.ts) runs those on the in-memory fake client. Here the NestJS
 * controllers run on their real ports through the process's REAL client (src/lib/prisma.ts with SUKAAN_DB=postgres: the
 * translation shim and the ADR-018 omit included), against real tables, and the test asserts
 *   - a stored credential is not the one sent, decrypts to it, and is in no response; a second save has a new IV;
 *   - PUT /settings/email has SAVED the row when the provider then refuses the key;
 *   - GET /settings/email makes the CompanySettings row with exactly the defaults below, the auto-invoice ones included
 *     (DEFAULT_ROW; the handover recording holds the same row as Express made it on MongoDB);
 *   - GET /settings/email-templates makes the three defaults; activate switches the other off; delete removes the row;
 *   - the WhatsApp row a link, a switch and an unlink leave, and a test message's OutboundMessage row;
 *   - no money table and no audit row gained or lost a row over the whole file.
 * The providers are scripts/p2/fake-providers (no socket, no Chromium), and every credential is fake and says so.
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

import { dropScratchSchema, hexId, insertRow, makeScratchSchema, PG_URL, type Raw } from "@/test-support/pg-race";

type Fakes = {
  FAKE: Record<"smsPassword" | "smsPasswordRefused" | "resendKey" | "resendKeyRefused" | "dlrSecret" | "qrCode", string>;
  sent: Array<Record<string, unknown>>;
  control: { nextStart: string };
  reset: () => void;
  installFetch: () => () => void;
};
const fakes = createRequire(__filename)("../../../../../scripts/p2/fake-providers/fake-providers.cjs") as Fakes;
const { FAKE } = fakes;

const SCHEMA = `p218_settings_${process.pid}`;
const NOW = new Date("2026-12-18T09:00:00.000Z");
const C = hexId(0xc001);
/** A second Company, whose rows no request of the first may touch. */
const OTHER = hexId(0xc002);
const ADMIN = { id: hexId(0xa001), email: "admin@x.test", name: "Ayan", role: "ADMIN", companyId: C };
const BASE = "https://api.x.test";
/** What GET /settings/email makes for a Company with no row: every column but the ids and the two stamps. */
const DEFAULT_ROW = {
  maintenance_alerts_enabled: true,
  general_notifications_enabled: true,
  automation_enabled: true,
  rent_reminder_days: [7, 3, 1],
  lease_expiry_reminder_days: [60, 30, 7],
  maintenance_idle_hours: 48,
  email_channel_enabled: false,
  sms_channel_enabled: false,
  realtime_push_enabled: true,
  auto_invoice_enabled: false,
  auto_invoice_day_of_month: 1,
  auto_invoice_hour: 2,
  auto_invoice_last_run_at: null,
  billing_period_standard: "LEASE_MONTHS",
  invoice_due_day: 5,
  minimum_lease_length: 1,
  email_address: null,
  email_password: null,
  smtp_host: null,
  smtp_port: 587,
  smtp_username: null,
  smtp_use_tls: true,
  from_name: null,
  resend_api_key_encrypted: null,
  email_last_verified_at: null,
};
/** The tables these routes may change; every other table must hold as many rows at the end as at the start. */
const OWN_TABLES = ["company_settings", "email_templates", "company_sms_settings", "company_whats_app_settings", "outbound_message"];

let raw: Raw;
let restoreFetch: () => void = () => undefined;
let email: import("../presentation/email-settings.controller").EmailSettingsController;
let templates: import("../presentation/email-templates.controller").EmailTemplatesController;
let sms: import("../presentation/sms-settings.controller").SmsSettingsController;
let whatsapp: import("../presentation/whatsapp-settings.controller").WhatsAppSettingsController;
let decrypt: (stored: string) => string;
let countsAtStart: Record<string, number>;

type Answer = { status: number; body: { success?: boolean; error?: unknown; data?: Record<string, unknown> }; text: string };
async function call(controller: object, method: string, req: Record<string, unknown> = {}): Promise<Answer> {
  let status = 200;
  let body: Answer["body"] = {};
  const res = {
    status(c: number) {
      status = c;
      return res;
    },
    json(b: Answer["body"]) {
      body = b;
      return res;
    },
  };
  await (controller as Record<string, (a: unknown, b: unknown) => Promise<void>>)[method]({ query: {}, params: {}, body: {}, user: ADMIN, ...req }, res);
  return { status, body, text: JSON.stringify(body) };
}
const rows = async <T = Record<string, unknown>>(table: string, companyId = C) => raw.$queryRawUnsafe<T[]>(`SELECT * FROM "${table}" WHERE company_id = $1 ORDER BY created_at, id`, companyId);
const only = async <T = Record<string, unknown>>(table: string): Promise<T> => {
  const all = await rows<T>(table);
  expect(all).toHaveLength(1);
  return all[0];
};
async function rowCounts(): Promise<Record<string, number>> {
  const tables = await raw.$queryRawUnsafe<Array<{ t: string }>>(`SELECT table_name AS t FROM information_schema.tables WHERE table_schema = $1 AND table_type = 'BASE TABLE' ORDER BY 1`, SCHEMA);
  const out: Record<string, number> = {};
  for (const { t } of tables) out[t] = Number((await raw.$queryRawUnsafe<Array<{ n: bigint }>>(`SELECT count(*) AS n FROM "${t}"`))[0].n);
  return out;
}

describe.skipIf(!PG_URL)("#221: Company settings A, on a real PostgreSQL", { timeout: 60_000 }, () => {
  beforeAll(async () => {
    const made = await makeScratchSchema(SCHEMA);
    raw = made.raw;
    for (const [id, name] of [[C, "Hamar Homes"], [OTHER, "Other Homes"]]) await insertRow(raw, SCHEMA, "company", { id, name, email: `${id}@x.test`, phone: id, updated_at: NOW });
    await insertRow(raw, SCHEMA, "user", { id: ADMIN.id, email: ADMIN.email, name: ADMIN.name, role: "ADMIN", password: "x", company_id: C, updated_at: NOW });
    await insertRow(raw, SCHEMA, "email_templates", { id: hexId(0x7001), company_id: OTHER, name: "Theirs", type: "OTHER", subject: "s", html_body: "<p>b</p>", is_active: true, updated_at: NOW });
    vi.stubEnv("SUKAAN_DB", "postgres");
    vi.stubEnv("DATABASE_URL_POSTGRES", made.url);
    for (const name of ["HORMUUD_API_BASE", "RESEND_BASE_URL", "SMS_CREDENTIALS_KEY"]) vi.stubEnv(name, "");
    vi.stubEnv("API_PUBLIC_URL", BASE);
    restoreFetch = fakes.installFetch();
    fakes.reset();
    vi.resetModules();
    const db = await import("./prisma-company-settings");
    const outside = await import("./providers");
    const cipher = new outside.SmsKeyCredentialCipher();
    decrypt = (stored) => cipher.decrypt(stored);
    email = new (await import("../presentation/email-settings.controller")).EmailSettingsController(new db.PrismaEmailSettings(), cipher, new outside.ResendEmailProvider());
    templates = new (await import("../presentation/email-templates.controller")).EmailTemplatesController(new db.PrismaEmailTemplates());
    sms = new (await import("../presentation/sms-settings.controller")).SmsSettingsController(new db.PrismaSmsSettings(), cipher, new outside.HormuudSmsProvider());
    whatsapp = new (await import("../presentation/whatsapp-settings.controller")).WhatsAppSettingsController(new db.PrismaWhatsAppSettings(), new outside.RequestFaultAlarm());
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

  it("GET /settings/email makes the CompanySettings row with the defaults, the auto-invoice ones included, once", async () => {
    expect(await rows("company_settings")).toEqual([]);
    const first = await call(email, "get");
    expect(first.status, first.text).toBe(200);
    expect(await only("company_settings")).toMatchObject(DEFAULT_ROW);
    await call(email, "get");
    expect(await only("company_settings")).toMatchObject(DEFAULT_ROW);
  });

  it("PUT /settings/email stores the key encrypted and never answers it; a refused key is a 400 with the row saved", async () => {
    const ok = await call(email, "update", { body: { fromName: "Hamar", fromEmail: "rent@x.test", apiKey: FAKE.resendKey } });
    expect(ok.status, ok.text).toBe(200);
    expect(ok.body.data).toMatchObject({ configured: true, hasApiKey: true, fromEmail: "rent@x.test", fromName: "Hamar" });
    const stored = await only<{ resend_api_key_encrypted: string; email_last_verified_at: Date | null }>("company_settings");
    expect(stored).toMatchObject({ ...DEFAULT_ROW, email_address: "rent@x.test", from_name: "Hamar", resend_api_key_encrypted: expect.any(String), email_last_verified_at: expect.any(Date) });
    expect(stored.resend_api_key_encrypted).not.toContain(FAKE.resendKey);
    expect(decrypt(stored.resend_api_key_encrypted)).toBe(FAKE.resendKey);
    expect(ok.text).not.toContain(FAKE.resendKey);
    expect(ok.text).not.toContain(stored.resend_api_key_encrypted);

    const refused = await call(email, "update", { body: { fromName: "Saved all the same", apiKey: FAKE.resendKeyRefused } });
    expect(refused.status, refused.text).toBe(400);
    const after = await only<{ resend_api_key_encrypted: string; from_name: string; email_last_verified_at: Date }>("company_settings");
    expect(after.from_name).toBe("Saved all the same");
    expect(decrypt(after.resend_api_key_encrypted)).toBe(FAKE.resendKeyRefused);
    expect(after.email_last_verified_at).toEqual(stored.email_last_verified_at);
    expect(refused.text).not.toContain(FAKE.resendKeyRefused);
  });

  it("the templates: three defaults made once, one created and activated (the other switched off), the old one refused, the draft removed", async () => {
    const list = await call(templates, "list");
    expect(list.status, list.text).toBe(200);
    expect(await rows("email_templates")).toHaveLength(3);
    await call(templates, "list");
    const defaults = await rows<{ id: string; type: string; is_default: boolean; is_active: boolean }>("email_templates");
    expect(defaults).toHaveLength(3);
    const before = defaults.find((r) => r.is_active) ?? defaults[0];

    const made = await call(templates, "create", { body: { name: "Draft", type: before.type, subject: "Hello", htmlBody: "<p>Hello</p>" } });
    expect(made.status, made.text).toBe(201);
    const id = (made.body.data as { id: string }).id;
    expect((await call(templates, "activate", { params: { id } })).status).toBe(200);
    const active = (await rows<{ id: string; type: string; is_active: boolean }>("email_templates")).filter((r) => r.type === before.type && r.is_active);
    expect(active.map((r) => r.id)).toEqual([id]);

    // Both refusals, then the delete of a row that is neither a default nor the active one.
    expect((await call(templates, "remove", { params: { id } })).status).toBe(400);
    expect((await call(templates, "remove", { params: { id: before.id } })).status).toBe(400);
    expect((await call(templates, "activate", { params: { id: before.id } })).status).toBe(200);
    const removed = await call(templates, "remove", { params: { id } });
    expect(removed.status, removed.text).toBe(200);
    expect((await rows<{ id: string }>("email_templates")).map((r) => r.id).sort()).toEqual(defaults.map((r) => r.id).sort());
    // Another Company's template is not found, not removed.
    expect((await call(templates, "remove", { params: { id: hexId(0x7001) } })).status).toBe(404);
    expect(await rows("email_templates", OTHER)).toHaveLength(1);
  });

  it("PUT /settings/sms: a refused credential writes nothing; the first save makes a webhook secret; a second save has a new IV", async () => {
    const refused = await call(sms, "update", { body: { username: "hamar", senderId: "HAMAR", apiPassword: FAKE.smsPasswordRefused } });
    expect(refused.status, refused.text).toBe(500);
    expect(await rows("company_sms_settings")).toEqual([]);

    const first = await call(sms, "update", { body: { username: "hamar", senderId: "HAMAR", apiPassword: FAKE.smsPassword } });
    expect(first.status, first.text).toBe(200);
    const row = await only<{ api_password_encrypted: string; dlr_webhook_secret: string }>("company_sms_settings");
    expect(row).toMatchObject({ username: "hamar", sender_id: "HAMAR" });
    expect(row.dlr_webhook_secret).toMatch(/^[0-9a-f]{48}$/);
    expect(decrypt(row.api_password_encrypted)).toBe(FAKE.smsPassword);
    expect(first.text).not.toContain(FAKE.smsPassword);
    expect(first.text).not.toContain(row.api_password_encrypted);

    const second = await call(sms, "update", { body: { senderId: "HAMAR2", dlrWebhookSecret: FAKE.dlrSecret } });
    expect(second.status, second.text).toBe(200);
    const again = await only<{ api_password_encrypted: string }>("company_sms_settings");
    expect(again).toMatchObject({ username: "hamar", sender_id: "HAMAR2", dlr_webhook_secret: FAKE.dlrSecret });
    expect(again.api_password_encrypted).not.toBe(row.api_password_encrypted);
    expect(decrypt(again.api_password_encrypted)).toBe(FAKE.smsPassword);
  });

  it("WhatsApp: a link, the switch, a test message sent and one refused, and the unlink", async () => {
    const qr = await call(whatsapp, "connect");
    expect(qr.status, qr.text).toBe(200);
    expect(await only("company_whats_app_settings")).toMatchObject({ web_status: "initializing", enabled: false, web_client_id: `company_${C}` });
    expect((await call(whatsapp, "update", { body: { enabled: true } })).status).toBe(400);

    fakes.reset();
    fakes.control.nextStart = "ready";
    const ready = await call(whatsapp, "connect");
    expect(ready.status, ready.text).toBe(200);
    expect(await only("company_whats_app_settings")).toMatchObject({ web_status: "ready", enabled: true, linked_phone: "252610000221", linked_push_name: "Fake Phone" });
    expect((await call(whatsapp, "update", { body: { enabled: false } })).status).toBe(200);
    expect(await only("company_whats_app_settings")).toMatchObject({ web_status: "ready", enabled: false });

    expect((await call(whatsapp, "sendTest", { body: { toPhone: "0610000222", message: "Hello" } })).status).toBe(200);
    expect((await call(whatsapp, "sendTest", { body: { toPhone: "0610000222", message: "REFUSED" } })).status).toBe(400);
    expect(fakes.sent.filter((s) => s.provider === "whatsapp")).toHaveLength(1);
    // The log row is not awaited by the handler, so it is waited for here.
    await vi.waitFor(async () => expect(await rows("outbound_message")).toHaveLength(2), { timeout: 10_000 });
    const logged = await rows<{ status: string }>("outbound_message");
    expect(logged.find((r) => r.status === "SENT")).toMatchObject({ channel: "WHATSAPP", to: "0610000222", body: "Hello", error: null, sent_by_id: ADMIN.id });
    expect(logged.find((r) => r.status === "FAILED")).toMatchObject({ channel: "WHATSAPP", body: "REFUSED", error: "The fake WhatsApp session refused this message" });

    expect((await call(whatsapp, "disconnect")).status).toBe(200);
    expect(await only("company_whats_app_settings")).toMatchObject({ web_status: "disconnected", enabled: false, linked_phone: null });
  });

  it("no other table gained or lost a row: no money table, no audit row", async () => {
    const now = await rowCounts();
    expect(Object.keys(now).filter((t) => now[t] !== countsAtStart[t]).sort()).toEqual([...OWN_TABLES].sort());
  });
});
