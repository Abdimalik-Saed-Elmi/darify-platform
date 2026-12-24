import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "fs";
import net from "net";
import path from "path";
import jwt from "jsonwebtoken";

/**
 * ISSUE #233 (P2-19): COMPANY SETTINGS B (the alert, document, job-demo and logo settings of the admin mount) AND THE UTILITY
 * PORTAL'S SETTINGS (the active provider, its rate, e-mail, SMS, WhatsApp and document settings): sixteen writes and eleven
 * reads ANSWER EXACTLY WHAT EXPRESS ANSWERED, AND LEAVE THE SAME ROWS.
 *
 * The shape of company-settings-a-handover.test.ts (#221). The reference is a RECORDING (ADR-057), written by THIS file at
 * the pinned ref - the last commit with these registrations on Express - from the legacy app served directly, after
 * checking that the gateway's fall-through answered the same:
 *
 *   P2_RECORD_SETTINGS_B=1 npx vitest run src/gateway/company-settings-b-handover.test.ts
 *
 * WHAT THIS FILE CARRIES THAT THE WRITE COMPARATOR CANNOT (bindings.ts settingsBBindings says why for each):
 *   - the writes that encrypt a credential or make a webhook secret (`randomBytes` is a counter here), every connect of a
 *     WhatsApp phone, the stored logo (`nanoid` is fixed here) and its size limit, a changed UtilityCompany row, and every
 *     request that names a provider by its id (body, query or header);
 *   - the reads that write: a missing CompanySettings row, and the provider missing from the user's own list;
 *   - EVERY read's refusal of another role, and its answer to a disabled Company (200: the guard stops writes only);
 *   - the answers of a failing database.
 *
 * THE UTILITY MOUNT IS RATE-LIMITED (100 requests a window and address); /admin/settings/ is not. Each arm's utility
 * scenarios stay below it, and the last block runs each arm into it.
 *
 * SOME SCENARIOS ANSWER DIFFERENTLY ON PURPOSE since a portal test message uses the provider's own settings: CHANGED names each
 * one with its answer, and the recording stays as Express wrote it.
 *
 * NO PROVIDER IS CALLED (scripts/p2/fake-providers) and SECRETS ARE MASKED BY RULE, though every one of them is made up.
 */
type Fakes = {
  FAKE: Record<string, string>;
  maskSecrets: (v: unknown) => unknown;
  sent: Array<Record<string, unknown>>;
  control: { nextStart: string };
  reset: () => void;
  setSession: (key: string, status: string) => void;
  installFetch: () => () => void;
  whatsappService: Record<string, unknown>;
};
const h = vi.hoisted(() => {
  if (!process.env.JWT_SECRET_KEY) process.env.JWT_SECRET_KEY = "settings-b-handover-secret-32chars-xyz";
  process.env.API_PUBLIC_URL = "https://api.settings-b.test";
  for (const k of ["ACCESS_KEY_ID", "SECRET_ACCESS_KEY", "BUCKET", "ENDPOINT"]) process.env[`DO_SPACES_${k}`] = ""; // the store's own fallback
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const fakes = require("../../scripts/p2/fake-providers/fake-providers.cjs") as Fakes;
  const restoreFetch = fakes.installFetch();
  return {
    db: null as unknown as import("@/test-support/fake-prisma").FakePrisma,
    fakes,
    restoreFetch,
    random: 0,
    fault: null as null | { model: string; action: string; from: number; seen: number },
  };
});
// The recovery path writes the error's first stack frame into an audit row, so the fault carries a fixed stack and no path.
function refusal(): Error {
  const error = new Error("the database refused (a test fault)");
  error.stack = `${error.name}: ${error.message}\n    at the test database (fault)`;
  return error;
}
vi.mock("@/lib/prisma", () => ({
  default: new Proxy(
    {},
    {
      get: (_t, p) => {
        const delegate = (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p];
        if (!h.fault || p !== h.fault.model) return delegate;
        return new Proxy(delegate as object, {
          get: (t, action) => {
            const f = h.fault;
            if (f && action === f.action && ++f.seen >= f.from) return async () => Promise.reject(refusal());
            return (t as Record<string | symbol, unknown>)[action];
          },
        });
      },
    },
  ),
}));
// Every random byte the application's own code asks for is a counter: an IV or a webhook secret is the same on every run.
vi.mock("crypto", async (importActual) => {
  const actual = await importActual<typeof import("crypto")>();
  const randomBytes = (n: number) => Buffer.alloc(n, ++h.random);
  return { ...actual, randomBytes, default: { ...(actual as unknown as { default: object }).default, randomBytes } };
});
vi.mock("nanoid", () => ({ nanoid: () => "fixed-nanoid" }));
vi.mock("@/services/integration/whatsapp-web.service", () => h.fakes.whatsappService);
vi.mock("whatsapp-web.js", () => {
  throw new Error("whatsapp-web.js must not load in this test");
});

import { FakePrisma } from "@/test-support/fake-prisma";
import { comparable, send, startArms, type Arms, type RawAnswer, type RawRequest } from "@/test-support/gateway-arms";
import { decryptSmsSecret, encryptSmsSecret } from "@/utils/sms-credentials-crypto";
import { LANE_6_MOVED } from "@/gateway/moved-routes/lane-6";

const { FAKE, maskSecrets, sent, control, reset, setSession } = h.fakes;
const RECORDING = path.join(__dirname, "__recordings__", "company-settings-b.json");
const RECORD = process.env.P2_RECORD_SETTINGS_B === "1";

const id = (n: string) => `665f0000000000000000${n}`;
const C = id("c001");
/** Service providers: outside (WASTE, its own rows), outside with no row (WATER), the Company's own (with rows, without), switched off. */
const P = { ext: id("d001"), bare: id("d002"), own: id("d003"), plain: id("d004"), off: id("d005") };
const ORIGIN = "http://localhost:3000"; // on the legacy app's whitelist unconditionally
const person = (n: string, name: string, role: string, provider: string | null = null, list: string[] = provider ? [provider] : []) => ({ id: id(n), email: `${name.toLowerCase()}@x.test`, name, role, companyId: C, utilityCompanyId: provider, utilityCompanyIds: list });
const users = {
  admin: person("a001", "Ayan", "ADMIN"),
  manager: person("a004", "Hassan", "MANAGER"),
  ext: person("b001", "Nadiif", "UTILITY_ADMIN", P.ext, [P.ext, P.own]),
  bare: person("b002", "Biyo", "UTILITY_ADMIN", P.bare),
  own: person("b003", "Koronto", "UTILITY_ADMIN", P.own),
  plain: person("b004", "Ceel", "UTILITY_ADMIN", P.plain),
  old: person("b005", "Hore", "UTILITY_ADMIN", P.ext, []), // assigned the old way: his provider is not in his list
  none: person("b006", "Cidna", "UTILITY_ADMIN"), // no provider at all
  off: person("b007", "Xiran", "UTILITY_ADMIN", P.off), // his provider is switched off
};
type Actor = keyof typeof users;

type Seed = {
  disabled?: true; // the Company is switched off
  noSettings?: true; // no CompanySettings row
  companyRows?: true; // the Company's own SMS, WhatsApp and document rows
  key?: "refused" | "no-key"; // the e-mail key of the providers' own rows
  noDlr?: true; // no webhook secret on the providers' own SMS rows
  whatsapp?: "failed"; // the providers' own WhatsApp rows (linked unless said)
  session?: [keyof typeof P, "ready" | "qr"];
  start?: "ready" | "fail" | "qr-then-throws";
  noCryptoKey?: true;
  logo?: true; // the Company has one already
};
function fresh(seed: Seed = {}) {
  h.db = new FakePrisma({ schema: true });
  h.fault = null;
  h.random = 0;
  reset();
  const at = new Date("2026-11-02T00:00:00.000Z");
  const stamps = { createdAt: at, updatedAt: at };
  h.db.seed("company", {
    id: C, name: "Hamar Homes", email: "office@x.test", phone: "+252610000100", address: "Maka Al Mukarama", city: "Mogadishu", country: "Somalia", logo: seed.logo ? "https://files.x.test/old.png" : null, primaryColor: null, secondaryColor: null,
    taxNumber: "TAX-1", registrationNumber: "REG-1", domain: "hamar.test", currency: "USD", timezone: "Africa/Mogadishu", isActive: !seed.disabled, isDeleted: false, maxBuildings: 5, ...stamps,
  });
  for (const u of Object.values(users)) h.db.seed("user", { ...u, phone: u.id === users.admin.id ? "+252610000001" : null, password: "x", isDeleted: false, isActive: true, lastLogin: null, createdAt: new Date("2026-11-01T00:00:00.000Z") });
  const provider = (pid: string, name: string, type: string, own: boolean, isActive = true) =>
    h.db.seed("utilityCompany", {
      id: pid, name, type, email: "svc@x.test", phone: "+252610000200", address: "Km4", contactPerson: null, ratePerUnit: type === "WASTE" ? null : 0.5, fixedAmount: type === "WASTE" ? 5 : null, unitLabel: type === "WASTE" ? "fee" : "KW",
      paymentInstructions: null, assignedBuildingIds: [], isOwnCompanyUtility: own, buyingRate: null, supplierId: null, isActive, isDeleted: false, parentCompanyId: C, ...stamps,
    });
  provider(P.ext, "Nadiif Waste", "WASTE", false);
  provider(P.bare, "Biyo Water", "WATER", false);
  provider(P.own, "Own Power", "ELECTRICITY", true);
  provider(P.plain, "Own Water", "WATER", true);
  provider(P.off, "Closed Power", "ELECTRICITY", false, false);
  if (!seed.noSettings) h.db.seed("companySettings", { id: id("9101"), companyId: C, maintenanceAlertsEnabled: true, fromName: "The Company", emailAddress: "company@x.test", resendApiKeyEncrypted: encryptSmsSecret(FAKE.resendKey), emailLastVerifiedAt: null, ...stamps });
  const sms = (over: Record<string, unknown>) => ({ apiPasswordEncrypted: encryptSmsSecret(FAKE.smsPassword), dlrWebhookSecret: seed.noDlr ? null : FAKE.dlrSecret, lastVerifiedAt: at, ...stamps, ...over });
  const linked = seed.whatsapp !== "failed";
  const whatsapp = (over: Record<string, unknown>) => ({
    connectionMode: "web", enabled: linked, phoneNumberId: null, businessAccountId: null, accessTokenEncrypted: null, webhookVerifyToken: FAKE.whatsappVerifyToken, webStatus: linked ? "ready" : "failed",
    linkedPhone: linked ? "252610000221" : null, linkedPushName: linked ? "Fake Phone" : null, lastConnectedAt: linked ? at : null, lastVerifiedAt: null, ...stamps, ...over,
  });
  const look = { pdfBrandColor: "#2563eb", pdfAccentColor: "#7c3aed", pdfHeaderLogoUrl: null, pdfLogoWidth: 56, pdfLogoHeight: 56, pdfSubtitle: null, pdfShowSubtitle: true, pdfCompanyName: null, pdfContactPhone: null, pdfContactPhoneAlt: null, pdfContactEmail: null, pdfContactAddress: null, pdfWebsite: null, pdfTaxId: null, pdfFooterText: null, pdfBankDetails: null, pdfShowLogo: true, pdfShowQrCode: false, pdfShowBankDetails: false, pdfShowFooterContact: true, pdfShowTaxId: false, pdfShowWebsite: true, pdfShowPaidStamp: true, ...stamps };
  if (seed.companyRows) {
    h.db.seed("companySmsSettings", sms({ id: id("9201"), companyId: C, username: "hamar", senderId: "HAMAR" }));
    h.db.seed("companyWhatsAppSettings", whatsapp({ id: id("9301"), companyId: C, webClientId: `company_${C}` }));
    h.db.seed("companyPdfSettings", { ...look, id: id("9401"), companyId: C, pdfTaxId: "TAX-PDF", pdfHeaderLogoUrl: "https:&#x2F;&#x2F;files.x.test&#x2F;head.png" });
  }
  for (const [n, pid] of [["1", P.ext], ["2", P.own]]) {
    const key = seed.key === "no-key" ? null : encryptSmsSecret(seed.key === "refused" ? FAKE.resendKeyRefused : FAKE.resendKey);
    h.db.seed("utilityCompanyIntegrationSettings", { id: id(`950${n}`), utilityCompanyId: pid, fromName: "Before", emailAddress: "before@x.test", resendApiKeyEncrypted: key, emailLastVerifiedAt: null, emailPassword: null, smtpHost: null, smtpPort: 587, smtpUsername: null, smtpUseTls: true, ...stamps });
    h.db.seed("utilityCompanySmsSettings", sms({ id: id(`960${n}`), utilityCompanyId: pid, username: "nadiif", senderId: "NADIIF" }));
    h.db.seed("utilityCompanyWhatsAppSettings", whatsapp({ id: id(`970${n}`), utilityCompanyId: pid, webClientId: `utility_${pid}` }));
  }
  h.db.seed("utilityCompanyPdfSettings", { ...look, id: id("9801"), utilityCompanyId: P.ext, pdfTaxId: "EXT-PDF" });
  h.db.seed("scheduledDemoMessage", { id: id("9901"), companyId: C, scheduledAt: at, message: "An old demo", emailTo: "old@x.test", whatsappTo: "+252610000009", status: "SENT", error: null, createdById: users.admin.id, sentAt: at, ...stamps });
  if (seed.session) setSession(`utility_${P[seed.session[0]]}`, seed.session[1]);
  if (seed.start) control.nextStart = seed.start;
  h.random = 100; // the request's own random bytes start here, whatever the seeds used
}

const SECRET = () => process.env.JWT_SECRET_KEY as string;
function token(actor: Actor): string {
  const u = users[actor];
  return jwt.sign({ id: u.id, email: u.email, role: u.role, companyId: u.companyId }, SECRET(), { expiresIn: "1h" });
}

const S = "/api/v1/admin/settings";
const U = "/api/v1/utility";
const LOGO = `${S}/company-profile/logo`;
const TO = "nobody@x.test";
const PHONE = "+252 61 000 0221";

type Part = { name: string; value?: string; filename?: string; type?: string; data?: Buffer };
const BOUNDARY = "----settings-b-handover-boundary";
const multipart = (parts: Part[]): Buffer =>
  Buffer.concat([
    ...parts.flatMap((p) =>
      p.data
        ? [Buffer.from(`--${BOUNDARY}\r\nContent-Disposition: form-data; name="${p.name}"; filename="${p.filename}"\r\nContent-Type: ${p.type}\r\n\r\n`), p.data, Buffer.from("\r\n")]
        : [Buffer.from(`--${BOUNDARY}\r\nContent-Disposition: form-data; name="${p.name}"\r\n\r\n${p.value}\r\n`)],
    ),
    Buffer.from(`--${BOUNDARY}--\r\n`),
  ]);
const png = (size: number) => Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.alloc(size - 8, 7)]);
const file = (name: string, size = 300, type = "image/png", filename = "logo.png"): Part => ({ name, filename, type, data: png(size) });

type Scenario = {
  name: string;
  actor?: Actor | null;
  method: string;
  path: string;
  headers?: Record<string, string>;
  json?: unknown;
  parts?: Part[];
  seed?: Seed;
  /** The database refuses this call, from the nth time it is made. */
  fault?: { model: string; action: string; from?: number };
};
type More = Partial<Scenario>;
const as = (actor: Actor, base: string) => (name: string, method: string, p: string, json?: unknown, seed?: Seed, more: More = {}): Scenario => ({ name, actor, method, path: `${base}${p}`, json, seed, ...more });
const admin = as("admin", S);
const ext = as("ext", U), bare = as("bare", U), own = as("own", U), plain_ = as("plain", U);
const logo = (name: string, parts: Part[], seed?: Seed, more: More = {}): Scenario => ({ name, actor: "admin", method: "POST", path: LOGO, parts, seed, ...more });
const refuses = (model: string, action: string, from?: number): More => ({ fault: { model, action, from } });

/** The eleven reads, each with a role its mount refuses and the user it answers. */
const READS: Array<[string, string, Actor]> = [
  ["notifications", `${S}/notifications`, "admin"], ["pdf", `${S}/pdf`, "admin"], ["pdf context", `${S}/pdf/context`, "admin"], ["job-demo", `${S}/job-demo`, "admin"],
  ["my-companies", `${U}/my-companies`, "ext"], ["utility settings", `${U}/settings`, "ext"], ["utility email", `${U}/settings/email`, "ext"], ["utility sms", `${U}/settings/sms`, "ext"],
  ["utility whatsapp", `${U}/settings/whatsapp`, "ext"], ["utility pdf", `${U}/settings/pdf`, "ext"], ["utility pdf context", `${U}/settings/pdf/context`, "ext"],
];
const DEMO = { scheduledAt: "2027-01-01T09:00:00.000Z", message: "Hello & welcome", emailTo: TO, whatsappTo: PHONE };
const SMS = { username: "nadiif", apiPassword: FAKE.smsPassword, senderId: "NADIIF" };

const SCENARIOS: Scenario[] = [
  // ---- alerts
  admin("notifications get 200, allowed Origin", "GET", "/notifications", undefined, undefined, { headers: { origin: ORIGIN } }),
  admin("notifications get 200, no row: it makes one", "GET", "/notifications", undefined, { noSettings: true }),
  admin("notifications get 500, the database refuses", "GET", "/notifications", undefined, undefined, refuses("companySettings", "findUnique")),
  admin("notifications put 200, switched off", "PUT", "/notifications", { maintenanceAlertsEnabled: false }),
  admin("notifications put 200, no row: it makes one first", "PUT", "/notifications", { maintenanceAlertsEnabled: false }, { noSettings: true }),
  admin("notifications put 200, nothing sent", "PUT", "/notifications", {}),
  admin("notifications put 400, not a yes or no", "PUT", "/notifications", { maintenanceAlertsEnabled: "yes" }),
  admin("notifications put 500, the database refuses", "PUT", "/notifications", { maintenanceAlertsEnabled: false }, undefined, refuses("companySettings", "update")),
  // ---- documents
  admin("pdf get 200, no row: the Company's details, nothing stored", "GET", "/pdf"),
  admin("pdf get 200, a row", "GET", "/pdf", undefined, { companyRows: true }),
  admin("pdf get 500, the database refuses", "GET", "/pdf", undefined, undefined, refuses("companyPdfSettings", "findUnique")),
  admin("pdf context 200", "GET", "/pdf/context", undefined, { companyRows: true }),
  admin("pdf context 500, the database refuses", "GET", "/pdf/context", undefined, undefined, refuses("company", "findUnique", 2)),
  admin("pdf put 200, no row: it makes one first", "PUT", "/pdf", { pdfBrandColor: "#1D4ED8", pdfHeaderLogoUrl: "https://files.x.test/a&b.png", pdfCompanyName: " Hamar & Homes ", pdfLogoWidth: "900", pdfShowLogo: false }),
  admin("pdf put 200, a field cleared", "PUT", "/pdf", { pdfTaxId: "" }, { companyRows: true }),
  admin("pdf put 400, not text", "PUT", "/pdf", { pdfTaxId: 5 }),
  admin("pdf put 400, a colour no text reads on", "PUT", "/pdf", { pdfBrandColor: "#facc15" }),
  admin("pdf put 500, the database refuses", "PUT", "/pdf", { pdfTaxId: "x" }, { companyRows: true }, refuses("companyPdfSettings", "update")),
  // ---- job-demo
  admin("job-demo get 200", "GET", "/job-demo"),
  admin("job-demo get 400, a limit out of range", "GET", "/job-demo?limit=101"),
  admin("job-demo get 500, the database refuses", "GET", "/job-demo", undefined, undefined, refuses("scheduledDemoMessage", "findMany")),
  admin("job-demo post 201", "POST", "/job-demo", DEMO),
  admin("job-demo post 400, nothing sent", "POST", "/job-demo", {}),
  admin("job-demo post 500, the database refuses", "POST", "/job-demo", DEMO, undefined, refuses("scheduledDemoMessage", "create")),
  // ---- the logo
  logo("logo post 200, in the field logo", [file("logo")]),
  logo("logo post 200, in the field file, over an old one", [file("file")], { logo: true }),
  logo("logo post 400, no file", [{ name: "name", value: "x" }]),
  logo("logo post 400, more than 5 MB", [file("logo", 5 * 1024 * 1024 + 1)]),
  logo("logo post 400, not what it says", [file("file", 300, "application/pdf", "logo.pdf")]),
  logo("logo post, a kind the form refuses", [file("logo", 300, "image/gif", "logo.gif")]),
  logo("logo post 500, the Company's row refuses AFTER the document is written", [file("logo")], undefined, refuses("company", "update")),
  // ---- the portal: providers and their own settings
  ext("my-companies get 200, two providers", "GET", "/my-companies"),
  ext("my-companies get 500, the database refuses", "GET", "/my-companies", undefined, undefined, refuses("utilityCompany", "findMany")),
  ext("active-company put 200, the other provider", "PUT", "/active-company", { utilityCompanyId: P.own }),
  ext("active-company put 403, not his", "PUT", "/active-company", { utilityCompanyId: P.bare }),
  as("off", U)("active-company put 403, his own is switched off", "PUT", "/active-company", { utilityCompanyId: P.off }),
  ext("active-company put 400, nothing sent", "PUT", "/active-company", {}),
  ext("active-company put 500, the database refuses", "PUT", "/active-company", { utilityCompanyId: P.own }, undefined, refuses("user", "update")),
  ext("utility settings get 200, two providers", "GET", "/settings"),
  as("old", U)("utility settings get 200, his provider is added to his list", "GET", "/settings"),
  as("none", U)("utility settings get 403, no provider", "GET", "/settings"),
  as("off", U)("utility settings get 403, his provider is switched off", "GET", "/settings"),
  ext("utility settings get 500, the database refuses", "GET", "/settings", undefined, undefined, refuses("utilityCompany", "findMany")),
  ext("utility settings put 200, a waste service: the fee, not the rate", "PUT", "/settings", { fixedAmount: 7.5, ratePerUnit: 9, unitLabel: "bag", paymentInstructions: "Pay & keep" }),
  ext("utility settings put 200, another of his, by its id in the body", "PUT", "/settings", { utilityCompanyId: P.own, ratePerUnit: "0.75", fixedAmount: 3 }),
  ext("utility settings put 200, another of his, by the header", "PUT", "/settings", { ratePerUnit: 0.8 }, undefined, { headers: { "x-utility-company-id": P.own } }),
  ext("utility settings put 200, not his: his own is changed", "PUT", `/settings?utilityCompanyId=${P.bare}`, { utilityCompanyId: P.bare, unitLabel: "bag" }),
  ext("utility settings put 400, a negative rate", "PUT", "/settings", { ratePerUnit: -1 }),
  ext("utility settings put 500, the database refuses", "PUT", "/settings", { unitLabel: "bag" }, undefined, refuses("utilityCompany", "update")),
  // ---- the portal: e-mail
  bare("utility email get 200, an outside provider with no row", "GET", "/settings/email"),
  plain_("utility email get 200, the Company's, whose row it makes", "GET", "/settings/email", undefined, { noSettings: true }),
  ext("utility email get 500, the database refuses", "GET", "/settings/email", undefined, undefined, refuses("utilityCompanyIntegrationSettings", "findUnique")),
  bare("utility email put 200, a new key makes the row", "PUT", "/settings/email", { fromEmail: "biyo@x.test", fromName: "Biyo", apiKey: ` ${FAKE.resendKey} ` }),
  ext("utility email put 400, the new key is refused AFTER it is saved", "PUT", "/settings/email", { fromName: "Saved", apiKey: FAKE.resendKeyRefused }),
  bare("utility email put 400, no key, the row made", "PUT", "/settings/email", { fromName: "Saved" }),
  ext("utility email put 503, no key to encrypt with", "PUT", "/settings/email", { apiKey: FAKE.resendKey }, { noCryptoKey: true }),
  own("utility email put 200, back to the Company's: the row is REMOVED", "PUT", "/settings/email", { useCompanyDefaults: true }),
  ext("utility email put 400, an outside provider cannot go back", "PUT", "/settings/email", { useCompanyDefaults: true }),
  ext("utility email put 500, the database refuses", "PUT", "/settings/email", { fromName: "x" }, undefined, refuses("utilityCompanyIntegrationSettings", "update")),
  ext("utility email test 200, an address sent is not used", "POST", "/settings/email/test", { to: TO, message: "Hello", fromEmail: "sent@x.test" }),
  ext("utility email test 400, incomplete settings", "POST", "/settings/email/test", { to: TO, message: "Hello" }, { key: "no-key" }),
  // ---- the portal: SMS
  plain_("utility sms get 200, the Company's", "GET", "/settings/sms", undefined, { companyRows: true }),
  bare("utility sms get 200, no row", "GET", "/settings/sms", undefined, { companyRows: true }),
  ext("utility sms get 200, a row with no webhook secret", "GET", "/settings/sms", undefined, { noDlr: true }),
  ext("utility sms get 500, the database refuses", "GET", "/settings/sms", undefined, undefined, refuses("utilityCompanySmsSettings", "findUnique")),
  bare("utility sms put 200, the first time: a webhook secret is made", "PUT", "/settings/sms", { ...SMS, username: "biyo" }),
  ext("utility sms put 200, the sender only: the stored password kept", "PUT", "/settings/sms", { senderId: "NEW" }),
  ext("utility sms put 200, the webhook secret cleared", "PUT", "/settings/sms", { dlrWebhookSecret: "" }),
  own("utility sms put 200, back to the Company's: the row is REMOVED", "PUT", "/settings/sms", { useCompanyDefaults: true }, { companyRows: true }),
  ext("utility sms put 503, no key to encrypt with", "PUT", "/settings/sms", { username: 5 }, { noCryptoKey: true }),
  ext("utility sms put 500, the provider refuses the password", "PUT", "/settings/sms", { apiPassword: FAKE.smsPasswordRefused }),
  bare("utility sms test 200, the Company's credentials", "POST", "/settings/sms/test", {}, { companyRows: true }),
  bare("utility sms test 400, no credentials anywhere", "POST", "/settings/sms/test", {}),
  ext("utility sms send-test 200", "POST", "/settings/sms/send-test", { toPhone: PHONE, message: "Hello" }),
  bare("utility sms send-test 400, no credentials anywhere", "POST", "/settings/sms/send-test", { toPhone: PHONE, message: "Hello", ...SMS }),
  // ---- the portal: WhatsApp
  plain_("utility whatsapp get 200, the Company's", "GET", "/settings/whatsapp", undefined, { companyRows: true }),
  bare("utility whatsapp get 200, a QR code waiting", "GET", "/settings/whatsapp", undefined, { session: ["bare", "qr"] }),
  ext("utility whatsapp get 500, the database refuses", "GET", "/settings/whatsapp", undefined, undefined, refuses("utilityCompanyWhatsAppSettings", "findUnique")),
  ext("utility whatsapp put 200, switched off", "PUT", "/settings/whatsapp", { enabled: false }),
  own("utility whatsapp put 200, back to the Company's: the row is REMOVED", "PUT", "/settings/whatsapp", { enabled: true, useCompanyDefaults: true }, { companyRows: true }),
  bare("utility whatsapp connect 200, a QR code to scan, the row made", "POST", "/settings/whatsapp/web/connect"),
  bare("utility whatsapp connect 200, linked at once", "POST", "/settings/whatsapp/web/connect", undefined, { start: "ready" }),
  ext("utility whatsapp connect 200, already linked", "POST", "/settings/whatsapp/web/connect", undefined, { session: ["ext", "ready"] }),
  ext("utility whatsapp connect 200, a stored link restored", "POST", "/settings/whatsapp/web/connect"),
  ext("utility whatsapp connect 400, the session does not start", "POST", "/settings/whatsapp/web/connect", undefined, { whatsapp: "failed", start: "fail" }),
  bare("utility whatsapp connect 200, recovered after an error", "POST", "/settings/whatsapp/web/connect", undefined, { start: "qr-then-throws" }),
  bare("utility whatsapp connect 400, the recovery fails too", "POST", "/settings/whatsapp/web/connect", undefined, { start: "qr-then-throws" }, refuses("utilityCompanyWhatsAppSettings", "findUnique", 2)),
  ext("utility whatsapp disconnect 200", "POST", "/settings/whatsapp/web/disconnect", undefined, { session: ["ext", "ready"] }),
  plain_("utility whatsapp disconnect 400, it uses the Company's", "POST", "/settings/whatsapp/web/disconnect"),
  ext("utility whatsapp send-test 200, nothing logged", "POST", "/settings/whatsapp/send-test", { toPhone: PHONE, message: "Hello" }),
  // ---- the portal: documents
  bare("utility pdf get 200, no row", "GET", "/settings/pdf"),
  own("utility pdf get 200, the Company's look", "GET", "/settings/pdf", undefined, { companyRows: true }),
  ext("utility pdf get 500, the database refuses", "GET", "/settings/pdf", undefined, undefined, refuses("utilityCompanyPdfSettings", "findUnique")),
  bare("utility pdf put 200, the row made first", "PUT", "/settings/pdf", { pdfSubtitle: "Clean & clear", pdfAccentColor: "#0F766E" }),
  own("utility pdf put 400, it uses the Company's look", "PUT", "/settings/pdf", { pdfSubtitle: "x" }),
  ext("utility pdf put 400, not a number", "PUT", "/settings/pdf", { pdfLogoWidth: "wide" }),
  // ---- every read: another role, and a disabled Company
  ...READS.flatMap(([what, p, reader]): Scenario[] => [
    { name: `${what} get 403, another role`, actor: reader === "admin" ? "ext" : "admin", method: "GET", path: p },
    { name: `${what} get 200, a disabled Company`, actor: reader, method: "GET", path: p, seed: { disabled: true } },
  ]),
  // ---- the edges and the neighbours (ADR-060 moved GET /settings/company-profile too; its name is its recording's key)
  { name: "preflight OPTIONS on the utility settings, allowed Origin", actor: null, method: "OPTIONS", path: `${U}/settings`, headers: { origin: ORIGIN, "access-control-request-method": "PUT", "access-control-request-headers": "x-utility-company-id" } },
  { name: "utility settings get 401, no token", actor: null, method: "GET", path: `${U}/settings` },
  { name: "utility settings put 403, a disabled Company", actor: "ext", method: "PUT", path: `${U}/settings`, json: { unitLabel: "bag" }, seed: { disabled: true } },
  { name: "utility settings put 403, a manager", actor: "manager", method: "PUT", path: `${U}/settings`, json: { unitLabel: "bag" } },
  { name: "utility settings put 401, no token", actor: null, method: "PUT", path: `${U}/settings`, json: { unitLabel: "bag" } },
  admin("neighbour: GET /settings/company-profile stays on Express", "GET", "/company-profile"),
  ext("neighbour: GET /utility/property/buildings stays on Express", "GET", "/property/buildings"),
];
/** Counted by the rate limiter on each arm: every request outside /admin/settings/. */
const COUNTED = SCENARIOS.filter((s) => !s.path.includes("/admin/settings/"));
/** The arms are started again before this many counted requests, so no scenario ever meets the limiter. */
const PER_WINDOW = 90;

function request(s: Scenario): RawRequest {
  const headers: Record<string, string | number> = { ...(s.headers ?? {}) };
  if (s.actor) headers.authorization = `Bearer ${token(s.actor)}`;
  let body: string | Buffer | undefined;
  if (s.parts) {
    body = multipart(s.parts);
    headers["content-type"] = `multipart/form-data; boundary=${BOUNDARY}`;
  } else if (s.json !== undefined) {
    body = JSON.stringify(s.json);
    headers["content-type"] = "application/json";
  }
  if (body !== undefined) headers["content-length"] = Buffer.byteLength(body);
  return { method: s.method, path: s.path, headers, body };
}

const MODELS = [
  "companySettings", "companyPdfSettings", "scheduledDemoMessage", "company", "document", "auditLog", "user", "companySmsSettings", "companyWhatsAppSettings", "outboundMessage", "utilityCompany",
  "utilityCompanyIntegrationSettings", "utilityCompanySmsSettings", "utilityCompanyWhatsAppSettings", "utilityCompanyPdfSettings",
] as const;
type Row = Record<string, unknown>;
type Rows = Record<(typeof MODELS)[number], Row[]>;
const rowsOf = async () => {
  const out = {} as Rows;
  for (const m of MODELS) out[m] = (await (h.db.asGlobalClient as unknown as Record<string, { findMany: (a: unknown) => Promise<Row[]> }>)[m].findMany({ orderBy: { id: "asc" } })).map((r) => ({ ...r }));
  return out;
};
const plain = (v: unknown): unknown => JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? `${x}n` : x)));
/** What a request did to the rows, every model named: the rows it wrote, whole, and the ids it removed. */
function delta(before: Rows, after: Rows) {
  const out: Record<string, { written?: Row[]; removed?: unknown[] }> = {};
  for (const m of MODELS) {
    const was = new Map(before[m].map((r) => [r.id, JSON.stringify(plain(r))]));
    const written = after[m].filter((r) => was.get(r.id) !== JSON.stringify(plain(r)));
    const left = new Set(after[m].map((r) => r.id));
    const removed = [...was.keys()].filter((k) => !left.has(k));
    if (written.length || removed.length) out[m] = { ...(written.length ? { written } : {}), ...(removed.length ? { removed } : {}) };
  }
  return out;
}

type Run = { request: { method: string; path: string }; answer: RawAnswer; rows: Rows; delta: ReturnType<typeof delta>; sent: Row[] };
async function run(base: string, s: Scenario): Promise<Run> {
  fresh(s.seed);
  const before = await rowsOf();
  if (s.fault) h.fault = { model: s.fault.model, action: s.fault.action, from: s.fault.from ?? 1, seen: 0 };
  const key = process.env.SMS_CREDENTIALS_KEY;
  if (s.seed?.noCryptoKey) delete process.env.SMS_CREDENTIALS_KEY;
  const r = request(s);
  try {
    const answer = await send(base, r);
    await new Promise((done) => setTimeout(done, 5));
    h.fault = null;
    const rows = await rowsOf();
    return { request: { method: r.method, path: r.path }, answer, rows, delta: delta(before, rows), sent: sent.map((x) => ({ ...x })) };
  } finally {
    process.env.SMS_CREDENTIALS_KEY = key;
  }
}

let arms: Arms;
const opened: Arms[] = [];
const realConnect = net.Socket.prototype.connect;
const gatewayAnswers: Run[] = [];
const legacyAnswers: Run[] = [];

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-18T09:00:00.000Z") });
  vi.spyOn(process, "uptime").mockReturnValue(42);
  net.Socket.prototype.connect = function (this: net.Socket, ...args: unknown[]) {
    const first = Array.isArray(args[0]) ? (args[0] as unknown[])[0] : args[0];
    const opts = (typeof first === "object" && first ? first : {}) as { host?: string; path?: string };
    const host = opts.host ?? (typeof args[1] === "string" ? (args[1] as string) : undefined);
    const loopback = !!opts.path || (!!host && ["127.0.0.1", "localhost", "::1"].includes(host));
    if (!loopback) {
      process.nextTick(() => this.destroy(new Error(`network refused in the gateway test: ${host ?? "unknown"}`)));
      return this;
    }
    return (realConnect as (...a: unknown[]) => net.Socket).apply(this, args);
  } as typeof net.Socket.prototype.connect;
  (await import("@/routes/books-module-ports")).registerBooksModulePorts();
  const { createLegacyExpressApp } = await import("@/legacy-express-app");
  const { createGateway } = await import("@/gateway/create-gateway");
  const start = async () => {
    arms = await startArms(() => createLegacyExpressApp().app as never, (legacy) => createGateway(legacy, { logger: false }));
    opened.push(arms);
  };
  // Each arm answers every scenario in order; both are started again before the limiter's window would fill.
  for (let i = 0; i < SCENARIOS.length; i++) {
    const nth = COUNTED.indexOf(SCENARIOS[i]);
    if (!arms || (nth > 0 && nth % PER_WINDOW === 0)) await start();
    gatewayAnswers.push(await run(arms.after, SCENARIOS[i]));
    legacyAnswers.push(await run(arms.before, SCENARIOS[i]));
  }
}, 300_000);

afterAll(async () => {
  for (const a of opened) await a.close();
  h.restoreFetch();
  net.Socket.prototype.connect = realConnect;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const at = (name: string) => {
  const i = SCENARIOS.findIndex((s) => s.name === name);
  if (i < 0) throw new Error(`no scenario ${name}`);
  return i;
};
const status = (name: string) => gatewayAnswers[at(name)].answer.status;
const body = (name: string) => JSON.parse(gatewayAnswers[at(name)].answer.body.toString("utf8") || "null");
const wrote = (name: string) => gatewayAnswers[at(name)].delta;
const sentBy = (name: string) => gatewayAnswers[at(name)].sent;

/** A run as it is recorded and compared: the body as text, every secret in it and in the rows masked by rule. */
const answerOf = (a: RawAnswer) => {
  const { body: _raw, ...rest } = comparable(a);
  const text = a.body.toString("utf8");
  let shown = text;
  try {
    const masked = JSON.stringify(maskSecrets(JSON.parse(text)));
    if (masked !== JSON.stringify(JSON.parse(text))) shown = masked;
  } catch {
    /* not JSON: recorded as it is */
  }
  return { ...rest, body: shown };
};
const recordOf = (r: Run) => ({ request: r.request, answer: answerOf(r.answer), rows: maskSecrets(plain(r.delta)), sent: r.sent });
type Recorded = { name: string } & ReturnType<typeof recordOf>;

/**
 * THE SCENARIOS THAT DIFFER FROM THE RECORDING ON PURPOSE: a portal test message uses the provider's own settings, the property
 * company's only for its own service, and a webhook token is answered from the provider's own row only. `answer` replaces the recorded status and
 * body whole; `data` replaces the named fields of the recorded body's data. The rows and the messages sent are still the
 * recording's. An entry that names no scenario, or whose answer is the recorded one again, fails.
 */
const OWN_SMS_FIRST = { status: 400, body: { success: false, error: "Set up your own SMS settings first" } };
const NO_TOKEN_IN_ADDRESS = { dlrWebhookUrlHint: "https://api.settings-b.test/api/v1/webhooks/hormuud/dlr?token=<set_secret_in_portal>" };
const CHANGED: Record<string, { answer: { status: number; body: unknown } } | { data: Row }> = {
  "utility sms test 200, the Company's credentials": { answer: OWN_SMS_FIRST },
  "utility sms test 400, no credentials anywhere": { answer: OWN_SMS_FIRST },
  "utility sms send-test 400, no credentials anywhere": { answer: OWN_SMS_FIRST },
  "utility sms get 200, the Company's": { data: NO_TOKEN_IN_ADDRESS },
  "utility sms put 200, back to the Company's: the row is REMOVED": { data: NO_TOKEN_IN_ADDRESS },
  "utility whatsapp get 200, the Company's": { data: { webhookVerifyToken: null } },
  "utility whatsapp put 200, back to the Company's: the row is REMOVED": { data: { webhookVerifyToken: null } },
};
/** The headers computed from the body bytes: a changed answer's body is not the recorded one, so these are not compared. */
const headersBut = (headers: RawAnswer["headers"]) => headers.filter(([name]) => !/^(content-length|etag)$/i.test(name));

/** Every route that left Express, with one scenario that answered 200 there: after the move the legacy app answers its 404. */
const MOVED: Record<string, string> = {
  [`get ${S}/notifications`]: "notifications get 200, allowed Origin",
  [`put ${S}/notifications`]: "notifications put 200, switched off",
  [`get ${S}/pdf`]: "pdf get 200, a row",
  [`put ${S}/pdf`]: "pdf put 200, a field cleared",
  [`get ${S}/pdf/context`]: "pdf context 200",
  [`get ${S}/job-demo`]: "job-demo get 200",
  [`post ${S}/job-demo`]: "job-demo post 201",
  [`post ${LOGO}`]: "logo post 200, in the field logo",
  [`get ${U}/my-companies`]: "my-companies get 200, two providers",
  [`put ${U}/active-company`]: "active-company put 200, the other provider",
  [`get ${U}/settings`]: "utility settings get 200, two providers",
  [`put ${U}/settings`]: "utility settings put 200, a waste service: the fee, not the rate",
  [`get ${U}/settings/email`]: "utility email get 200, an outside provider with no row",
  [`put ${U}/settings/email`]: "utility email put 200, a new key makes the row",
  [`post ${U}/settings/email/test`]: "utility email test 200, an address sent is not used",
  [`get ${U}/settings/sms`]: "utility sms get 200, no row",
  [`put ${U}/settings/sms`]: "utility sms put 200, the sender only: the stored password kept",
  [`post ${U}/settings/sms/test`]: "utility sms test 200, the Company's credentials",
  [`post ${U}/settings/sms/send-test`]: "utility sms send-test 200",
  [`get ${U}/settings/whatsapp`]: "utility whatsapp get 200, the Company's",
  [`put ${U}/settings/whatsapp`]: "utility whatsapp put 200, switched off",
  [`post ${U}/settings/whatsapp/web/connect`]: "utility whatsapp connect 200, a QR code to scan, the row made",
  [`post ${U}/settings/whatsapp/web/disconnect`]: "utility whatsapp disconnect 200",
  [`post ${U}/settings/whatsapp/send-test`]: "utility whatsapp send-test 200, nothing logged",
  [`get ${U}/settings/pdf`]: "utility pdf get 200, no row",
  [`put ${U}/settings/pdf`]: "utility pdf put 200, the row made first",
  [`get ${U}/settings/pdf/context`]: "utility pdf context get 200, a disabled Company",
};

describe("#233: every settings route of slice 8 through the gateway answers its Express recording", () => {
  it.runIf(RECORD)("RECORDING at the pinned ref: the legacy app answers, and the gateway's fall-through answered the same bytes", () => {
    for (let i = 0; i < SCENARIOS.length; i++) {
      expect(comparable(gatewayAnswers[i].answer), SCENARIOS[i].name).toEqual(comparable(legacyAnswers[i].answer));
      expect(gatewayAnswers[i].rows, SCENARIOS[i].name).toEqual(legacyAnswers[i].rows);
      expect(gatewayAnswers[i].sent, SCENARIOS[i].name).toEqual(legacyAnswers[i].sent);
    }
    fs.mkdirSync(path.dirname(RECORDING), { recursive: true });
    fs.writeFileSync(
      RECORDING,
      JSON.stringify(
        {
          $comment:
            "Written by company-settings-b-handover.test.ts with P2_RECORD_SETTINGS_B=1 at the pinned ref (the last commit with these settings on Express). Answers of the legacy app served directly, with the rows each request wrote or removed and what it sent to the fake providers; secrets are made up AND masked by rule. The NestJS routes are replayed against it.",
          scenarios: SCENARIOS.map((s, i) => ({ name: s.name, ...recordOf(legacyAnswers[i]) })),
        },
        null,
        2,
      ) + "\n",
    );
  });

  it("no made-up secret is in the recording: the masking rule reached every one", () => {
    const text = fs.readFileSync(RECORDING, "utf8");
    for (const secret of Object.entries(FAKE).filter(([k]) => k !== "base").map(([, v]) => v).concat(Buffer.alloc(24, 101).toString("hex"), Buffer.alloc(24, 102).toString("hex"))) {
      expect(text.includes(secret), secret).toBe(false);
    }
  });

  it.skipIf(RECORD)("every scenario not in CHANGED: the gateway's answer, the rows it wrote and what it sent equal the recording", () => {
    const recording = JSON.parse(fs.readFileSync(RECORDING, "utf8")) as { scenarios: Recorded[] };
    expect(recording.scenarios.map((r) => r.name)).toEqual(SCENARIOS.map((s) => s.name));
    for (let i = 0; i < SCENARIOS.length; i++) if (!CHANGED[SCENARIOS[i].name]) expect({ name: SCENARIOS[i].name, ...recordOf(gatewayAnswers[i]) }).toEqual(recording.scenarios[i]);
  });

  it.skipIf(RECORD)("every scenario in CHANGED: differs from the recording in exactly the way it names", () => {
    const recording = JSON.parse(fs.readFileSync(RECORDING, "utf8")) as { scenarios: Recorded[] };
    for (const [name, change] of Object.entries(CHANGED)) {
      const was = recording.scenarios[at(name)];
      const got = recordOf(gatewayAnswers[at(name)]);
      const wasBody = JSON.parse(was.answer.body) as { data: Row };
      const expected = "answer" in change ? change.answer : { status: was.answer.status, body: { ...wasBody, data: { ...wasBody.data, ...change.data } } };
      expect({ status: got.answer.status, body: JSON.parse(got.answer.body) }, name).toEqual(expected);
      expect(expected, `${name}: no longer differs from the recording`).not.toEqual({ status: was.answer.status, body: wasBody });
      expect(headersBut(got.answer.headers), name).toEqual(headersBut(was.answer.headers));
      expect({ rows: got.rows, sent: got.sent }, name).toEqual({ rows: was.rows, sent: was.sent });
    }
  });

  it("every scenario answers the status it is named for, and a refusal writes nothing unless its name says so", () => {
    for (const s of SCENARIOS) {
      const named = s.name.match(/ (\d{3}),/)?.[1] ?? s.name.match(/ (\d{3})$/)?.[1];
      const changed = CHANGED[s.name];
      if (named) expect(status(s.name), s.name).toBe(changed && "answer" in changed ? changed.answer.status : Number(named));
      const reads = s.method === "GET" && !/makes|added/.test(s.name);
      if (reads || (status(s.name) >= 400 && !/AFTER|the row made/.test(s.name) && !/connect 400/.test(s.name))) expect(wrote(s.name), s.name).toEqual({});
    }
  });

  it("the admin mount's settings do what their scenarios are named for", () => {
    for (const name of ["notifications get 200, no row: it makes one", "notifications put 200, no row: it makes one first"]) {
      expect(wrote(name).companySettings.written, name).toMatchObject([{ companyId: C, autoInvoiceEnabled: false, invoiceDueDay: 5, rentReminderDays: [7, 3, 1], leaseExpiryReminderDays: [60, 30, 7], maintenanceIdleHours: 48, maintenanceAlertsEnabled: name.includes("get") }]);
    }
    expect(body("pdf get 200, no row: the Company's details, nothing stored").data).toMatchObject({ isPersisted: false });
    expect(body("pdf get 200, a row").data).toMatchObject({ isPersisted: true, settings: { pdfTaxId: "TAX-PDF", pdfHeaderLogoUrl: "https://files.x.test/head.png" } });
    expect(wrote("pdf put 200, no row: it makes one first").companyPdfSettings.written).toMatchObject([{ companyId: C, pdfBrandColor: "#1d4ed8", pdfHeaderLogoUrl: "https://files.x.test/a&b.png", pdfShowLogo: false }]);
    expect(body("pdf put 400, not text").error).toBe("pdfTaxId must be a string");
    expect(body("job-demo get 200").data).toMatchObject({ temporary: true, defaults: { whatsappTo: "+252610000001" }, jobs: [{ message: "An old demo" }] });
    expect(wrote("job-demo post 201").scheduledDemoMessage.written).toMatchObject([{ companyId: C, status: "PENDING", createdById: users.admin.id, emailTo: TO }]);
    expect(sentBy("job-demo post 201")).toEqual([]);
    const stored = wrote("logo post 200, in the field file, over an old one");
    expect(stored.document.written).toMatchObject([{ type: "LOGO", status: "APPROVED", fileName: "logo.png", uploadedById: users.admin.id, companyId: C }]);
    expect(stored.company.written).toMatchObject([{ logo: "fallback://fixed-nanoid-logo.png" }]);
    expect(stored.auditLog.written).toMatchObject([{ action: "UPDATE", entityType: "COMPANY", entityId: C }]);
    expect(body("logo post 400, no file").code).toBe("NO_FILE");
    expect(body("logo post 400, more than 5 MB").code).toBe("FILE_TOO_LARGE");
    expect(body("logo post 400, not what it says").code).toBe("INVALID_FILE_CONTENT");
    expect(Object.keys(wrote("logo post 500, the Company's row refuses AFTER the document is written"))).toEqual(["document"]);
  });

  it("the portal's provider and rate do what their scenarios are named for", () => {
    expect(body("my-companies get 200, two providers").data.map((c: Row) => [c.id, c.isActiveContext])).toEqual([[P.own, false], [P.ext, true]]);
    expect(wrote("active-company put 200, the other provider").user.written).toMatchObject([{ id: users.ext.id, utilityCompanyId: P.own }]);
    expect(wrote("utility settings get 200, his provider is added to his list").user.written).toMatchObject([{ id: users.old.id, utilityCompanyIds: [P.ext] }]);
    const changed = (name: string) => wrote(name).utilityCompany.written;
    expect(changed("utility settings put 200, a waste service: the fee, not the rate")).toMatchObject([{ id: P.ext, fixedAmount: 7.5, ratePerUnit: null, unitLabel: "bag" }]);
    expect(changed("utility settings put 200, another of his, by its id in the body")).toMatchObject([{ id: P.own, ratePerUnit: 0.75, fixedAmount: null }]);
    expect(changed("utility settings put 200, another of his, by the header")).toMatchObject([{ id: P.own, ratePerUnit: 0.8 }]);
    expect(changed("utility settings put 200, not his: his own is changed")).toMatchObject([{ id: P.ext, unitLabel: "bag" }]);
  });

  it("the portal's e-mail and SMS settings do what their scenarios are named for", () => {
    const mail = (name: string) => wrote(name).utilityCompanyIntegrationSettings;
    const sms = (name: string) => wrote(name).utilityCompanySmsSettings;
    const made = mail("utility email put 200, a new key makes the row").written![0];
    expect(made).toMatchObject({ utilityCompanyId: P.bare, emailAddress: "biyo@x.test" });
    expect(decryptSmsSecret(made.resendApiKeyEncrypted as string)).toBe(FAKE.resendKey);
    expect(mail("utility email put 400, the new key is refused AFTER it is saved").written).toMatchObject([{ fromName: "Saved", emailLastVerifiedAt: null }]);
    expect(mail("utility email put 400, no key, the row made").written).toMatchObject([{ utilityCompanyId: P.bare, fromName: "Saved" }]);
    // Going back to the Company's settings REMOVES the row, credentials and all; only the Company's own service may.
    expect(mail("utility email put 200, back to the Company's: the row is REMOVED")).toEqual({ removed: [id("9502")] });
    expect(sms("utility sms put 200, back to the Company's: the row is REMOVED")).toEqual({ removed: [id("9602")] });
    expect(wrote("utility whatsapp put 200, back to the Company's: the row is REMOVED").utilityCompanyWhatsAppSettings).toEqual({ removed: [id("9702")] });
    expect(sentBy("utility email test 200, an address sent is not used")).toMatchObject([{ from: "Before <before@x.test>", to: [TO] }]);
    expect(mail("utility email test 200, an address sent is not used").written).toHaveLength(1);
    const first = sms("utility sms put 200, the first time: a webhook secret is made").written![0];
    expect(decryptSmsSecret(first.apiPasswordEncrypted as string)).toBe(FAKE.smsPassword);
    expect(first.dlrWebhookSecret).toMatch(/^[0-9a-f]{48}$/);
    expect(sms("utility sms put 200, the sender only: the stored password kept").written).toMatchObject([{ senderId: "NEW", dlrWebhookSecret: FAKE.dlrSecret }]);
    expect(sms("utility sms put 200, the webhook secret cleared").written).toMatchObject([{ dlrWebhookSecret: null }]);
    expect(sentBy("utility sms send-test 200")).toEqual([{ provider: "hormuud", to: "610000221", senderid: "NADIIF", message: "Hello" }]);
  });

  it("the portal's WhatsApp and document settings do what their scenarios are named for", () => {
    const row = (name: string) => wrote(name).utilityCompanyWhatsAppSettings.written;
    expect(body("utility whatsapp connect 200, a QR code to scan, the row made").message).toBe("Scan the QR code with WhatsApp on your phone");
    expect(row("utility whatsapp connect 200, a QR code to scan, the row made")).toMatchObject([{ utilityCompanyId: P.bare, webStatus: "initializing", enabled: false, webClientId: `utility_${P.bare}` }]);
    expect(row("utility whatsapp connect 200, linked at once")).toMatchObject([{ webStatus: "ready", enabled: true, linkedPhone: "252610000221" }]);
    expect(body("utility whatsapp connect 200, already linked").message).toBe("WhatsApp Web is already connected");
    expect(body("utility whatsapp connect 200, a stored link restored").message).toBe("Restoring WhatsApp Web session…");
    expect(body("utility whatsapp connect 200, recovered after an error").data.webStatus).toBe("qr");
    expect(row("utility whatsapp disconnect 200")).toMatchObject([{ webStatus: "disconnected", enabled: false, linkedPhone: null, lastConnectedAt: null }]);
    expect(sentBy("utility whatsapp send-test 200, nothing logged")).toEqual([{ provider: "whatsapp", to: "252610000221@c.us", message: "Hello" }]);
    expect(wrote("utility whatsapp send-test 200, nothing logged")).toEqual({});
    expect(wrote("utility pdf put 200, the row made first").utilityCompanyPdfSettings.written).toMatchObject([{ utilityCompanyId: P.bare, pdfAccentColor: "#0f766e" }]);
    expect(body("utility pdf get 200, the Company's look").data).toMatchObject({ usesParentDefaults: true });
  });
});

describe("#233: the routes left Express - nothing is live twice", () => {
  it.skipIf(RECORD)("the legacy app alone answers its 404 to every moved route; the gateway's router holds the Nest routes", () => {
    for (const [route, name] of Object.entries(MOVED)) {
      const changed = CHANGED[name];
      if (changed && "answer" in changed) expect(status(name), name).toBe(changed.answer.status);
      else expect(status(name), name).toBeLessThan(300);
      // The portal's guards stay on the legacy mount, so a moved route there is refused or not found, never served.
      expect(legacyAnswers[at(name)].answer.status, route).toBe(404);
      expect(JSON.parse(legacyAnswers[at(name)].answer.body.toString("utf8")).error, route).toBe("Route not found");
    }
    const stack = (arms.gateway.getHttpAdapter().getInstance() as { router: { stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }> } }).router.stack;
    const routes = stack.filter((l) => l.route).map((l) => `${Object.keys(l.route!.methods).join(",")} ${l.route!.path}`);
    // Each route's guard chain and its handler, once each: a third layer would be a double binding.
    for (const route of Object.keys(MOVED)) expect(routes.filter((r) => r === route), route).toHaveLength(2);
    // ADR-060: the rest of the portal left Express after them: its dashboard, and its 17 routes of bills, Buildings and Units.
    const bills = LANE_6_MOVED.filter((r) => r.includes(` ${U}/`)).map((r) => r.replace(/^[A-Z]+/, (method) => method.toLowerCase()));
    expect(bills).toHaveLength(17);
    expect([...new Set(routes.filter((r) => r.includes(` ${U}`)))].sort()).toEqual([...Object.keys(MOVED).filter((r) => r.includes(` ${U}`)), `get ${U}/dashboard`, ...bills].sort());
  });
});

describe("#233: the rate limiter counts the portal's settings and not the admin mount's, on either side", () => {
  it("after 100 portal reads in a window the next is a 429, while an admin settings read still answers 200", async () => {
    const { createLegacyExpressApp } = await import("@/legacy-express-app");
    const { createGateway } = await import("@/gateway/create-gateway");
    const own_ = await startArms(() => createLegacyExpressApp().app as never, (legacy) => createGateway(legacy, { logger: false }));
    opened.push(own_);
    const ask = (base: string, actor: Actor, p: string) => {
      fresh();
      return send(base, request({ name: "rate", actor, method: "GET", path: p }));
    };
    const limit = async (base: string) => {
      for (let n = 1; n <= 100; n++) expect((await ask(base, "ext", `${U}/my-companies`)).status, `read ${n}`).not.toBe(429);
      const over = await ask(base, "ext", `${U}/my-companies`);
      expect(over.status).toBe(429);
      return answerOf(over);
    };
    const after = await limit(own_.after);
    expect((await ask(own_.after, "admin", `${S}/notifications`)).status).toBe(200);
    expect(after).toEqual(await limit(own_.before));
    const recording = JSON.parse(fs.readFileSync(RECORDING, "utf8")) as { overTheLimit?: ReturnType<typeof answerOf> };
    if (RECORD) {
      recording.overTheLimit = after;
      fs.writeFileSync(RECORDING, JSON.stringify(recording, null, 2) + "\n");
    }
    expect(after).toEqual(recording.overTheLimit);
  }, 120_000);
});
