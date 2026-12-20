import { createRequire } from "node:module";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A PROVIDER'S TEST MESSAGES USE ITS OWN SETTINGS. The property company's e-mail, SMS and WhatsApp accounts stand in only for
 * the Company's own service (isOwnCompanyUtility). An outside provider with no settings of its own is refused, 400, before any
 * provider is called and with no row written; it may still check an SMS pair it sends, which sends nothing. A webhook token is
 * answered from the provider's own row only.
 *
 * The real controllers on their real ports over FakePrisma with the schema; the outside providers are stubs at their ports, so
 * no message is sent. Every name, number and credential is invented.
 */
const h = vi.hoisted(() => {
  process.env.SMS_CREDENTIALS_KEY = "FAKE-credentials-key-not-a-real-one";
  process.env.API_PUBLIC_URL = "https://api.x.test";
  return {
    db: null as unknown as import("@/test-support/fake-prisma").FakePrisma,
    /** Every call an outside provider got, in order. */
    calls: [] as Array<Record<string, unknown>>,
  };
});
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined } }));
vi.mock("@/services/integration/whatsapp-web.service", async () => {
  const { createRequire: make } = await import("node:module");
  const fake = make(__filename)("../../../../../scripts/p2/fake-providers/fake-providers.cjs").whatsappService;
  return { ...fake, sendWhatsAppWebMessage: async (session: string, to: string) => void h.calls.push({ provider: "whatsapp", session, to }) };
});

import { SmsKeyCredentialCipher } from "@/areas/platform/company-settings/infrastructure/providers";
import { FakePrisma } from "@/test-support/fake-prisma";
import { encryptSmsSecret } from "@/utils/sms-credentials-crypto";
import { PrismaPortalEmail, PrismaPortalProviders, PrismaPortalSms, SessionPortalWhatsApp } from "../infrastructure/prisma-portal-settings";
import { PortalEmailController } from "./portal-email.controller";
import { PortalSmsController } from "./portal-sms.controller";
import { PortalWhatsAppController } from "./portal-whatsapp.controller";

const fakes = createRequire(__filename)("../../../../../scripts/p2/fake-providers/fake-providers.cjs") as { reset: () => void };

const email = {
  verifyKey: async () => undefined,
  sendTest: async (m: { sender: Record<string, unknown>; to: string }) => {
    h.calls.push({ provider: "resend", sender: JSON.stringify(m.sender), to: m.to });
    return { messageId: "fake-1", accepted: [m.to], rejected: [] };
  },
};
const smsProvider = {
  checkCredentials: async (username: string, password: string) => {
    h.calls.push({ provider: "hormuud-token", username, password });
    return { expiresInSec: 3600 };
  },
  normalizePhone: (raw: string) => raw.replace(/\D/g, ""),
  send: async ({ username, password, senderid, mobile }: Record<"username" | "password" | "senderid" | "mobile", string>) => void h.calls.push({ provider: "hormuud", username, password, senderid, mobile }),
};
const cipher = new SmsKeyCredentialCipher();
const providers = new PrismaPortalProviders();
const emailRoutes = new PortalEmailController(providers, new PrismaPortalEmail(), cipher, email);
const smsRoutes = new PortalSmsController(providers, new PrismaPortalSms(), cipher, smsProvider);
const whatsappRoutes = new PortalWhatsAppController(providers, new SessionPortalWhatsApp(), { report: async () => undefined });

const hex = (n: number) => n.toString(16).padStart(24, "0");
const C = hex(0xc0);
/** Outside providers and the Company's own services, each without and with rows of its own. */
const P = { outsideBare: hex(0xe1), outsideOwn: hex(0xe2), serviceBare: hex(0xe3), serviceOwn: hex(0xe4) };
type Who = keyof typeof P;
const userOf = (who: Who) => hex(0xa00 + parseInt(P[who], 16));
const COMPANY_DLR = "FAKE-company-dlr-token";
const COMPANY_VERIFY = "FAKE-company-verify-token";
const OWN_DLR = "FAKE-own-dlr-token";
const OWN_VERIFY = "FAKE-own-verify-token";
const AT = new Date("2026-12-01T00:00:00.000Z");
const TABLES = ["companySettings", "companySmsSettings", "companyWhatsAppSettings", "utilityCompanyIntegrationSettings", "utilityCompanySmsSettings", "utilityCompanyWhatsAppSettings", "outboundMessage", "smsMessage", "user"];

beforeEach(() => {
  fakes.reset();
  h.calls.length = 0;
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Hamar Homes", email: "office@x.test", phone: "1", isActive: true, isDeleted: false });
  for (const who of Object.keys(P) as Who[]) {
    h.db.seed("utilityCompany", { id: P[who], name: who, type: "WATER", parentCompanyId: C, isOwnCompanyUtility: who.startsWith("service"), isActive: true, isDeleted: false, unitLabel: "m3", assignedBuildingIds: [] });
    h.db.seed("user", { id: userOf(who), email: `${who}@x.test`, name: who, role: "UTILITY_ADMIN", companyId: C, utilityCompanyId: P[who], utilityCompanyIds: [P[who]], isActive: true, isDeleted: false });
  }
  const mail = (name: string) => ({ fromName: name, emailAddress: `${name}@x.test`, resendApiKeyEncrypted: encryptSmsSecret(`re_FAKE_${name}`), emailLastVerifiedAt: null });
  const sms = (name: string, dlr: string) => ({ username: name, apiPasswordEncrypted: encryptSmsSecret(`FAKE-password-${name}`), senderId: name.toUpperCase(), dlrWebhookSecret: dlr, lastVerifiedAt: AT });
  const whatsapp = (token: string) => ({ connectionMode: "web", enabled: true, webStatus: "ready", linkedPhone: "252610000001", linkedPushName: "Fake", webhookVerifyToken: token, lastConnectedAt: AT });
  h.db.seed("companySettings", { id: hex(0x10), companyId: C, ...mail("company") });
  h.db.seed("companySmsSettings", { id: hex(0x11), companyId: C, ...sms("company", COMPANY_DLR) });
  h.db.seed("companyWhatsAppSettings", { id: hex(0x12), companyId: C, ...whatsapp(COMPANY_VERIFY) });
  let n = 0x20;
  for (const who of ["outsideOwn", "serviceOwn"] as const) {
    const of = () => ({ id: hex(n++), utilityCompanyId: P[who] });
    h.db.seed("utilityCompanyIntegrationSettings", { ...of(), ...mail("own") });
    h.db.seed("utilityCompanySmsSettings", { ...of(), ...sms("own", OWN_DLR) });
    h.db.seed("utilityCompanyWhatsAppSettings", { ...of(), ...whatsapp(OWN_VERIFY) });
  }
});
afterAll(() => vi.restoreAllMocks());

type Method = (req: never, res: never) => Promise<void>;
async function call(controller: object, method: string, who: Who, body: unknown = {}) {
  let status = 200;
  let answered: { success?: boolean; error?: unknown; data?: Record<string, unknown> } = {};
  const res = {
    status: (n: number) => ((status = n), res),
    json: (b: typeof answered) => ((answered = b), res),
  };
  await (controller as Record<string, Method>)[method]({ user: { id: userOf(who) }, headers: {}, query: {}, params: {}, body } as never, res as never);
  return { status, body: answered, text: JSON.stringify(answered) };
}
const snapshot = () => JSON.stringify(TABLES.map((t) => [t, h.db.all(t)]));
const withoutRow = (model: string) => (h.db.asGlobalClient as unknown as Record<string, { deleteMany: (a: object) => Promise<unknown> }>)[model].deleteMany({});
/** Refused with the message, no provider called and no row written. */
async function refused(controller: object, method: string, who: Who, body: unknown, error: string) {
  const before = snapshot();
  const got = await call(controller, method, who, body);
  expect(got).toMatchObject({ status: 400, body: { success: false, error } });
  expect(h.calls).toEqual([]);
  expect(snapshot()).toBe(before);
}
const MAIL = { to: "nobody@x.test", subject: "Hi", message: "Hello" };
const SMS = { toPhone: "+252610000221", message: "Hello" };
const PAIR = { username: "sent", apiPassword: "FAKE-password-sent" };
const OWN_MAIL_FIRST = "Set up your own e-mail settings first";
const OWN_SMS_FIRST = "Set up your own SMS settings first";

describe("POST settings/email/test", () => {
  it("an outside provider without a row is asked for its own settings, a key and an address sent or not", async () => {
    await refused(emailRoutes, "sendTest", "outsideBare", MAIL, OWN_MAIL_FIRST);
    await refused(emailRoutes, "sendTest", "outsideBare", { ...MAIL, fromEmail: "x@x.test", apiKey: "re_FAKE_sent" }, OWN_MAIL_FIRST);
  });
  it("a refused test writes no row", async () => {
    await withoutRow("companySettings");
    await refused(emailRoutes, "sendTest", "outsideBare", MAIL, OWN_MAIL_FIRST);
  });
  it.each([["outsideOwn", "own"], ["serviceBare", "company"], ["serviceOwn", "own"]] as const)("%s sends from the settings of: %s", async (who, account) => {
    expect((await call(emailRoutes, "sendTest", who, MAIL)).status).toBe(200);
    expect(h.calls).toHaveLength(1);
    expect(h.calls[0]).toMatchObject({ provider: "resend", to: MAIL.to });
    expect(h.calls[0].sender).toContain(`re_FAKE_${account}`);
    expect(h.calls[0].sender).toContain(`${account}@x.test`);
  });
});

describe("POST settings/sms/test", () => {
  it("an outside provider without a row is asked for its own settings when it sends no pair, or half of one", async () => {
    for (const body of [{}, { username: "sent" }, { apiPassword: "x" }]) await refused(smsRoutes, "test", "outsideBare", body, OWN_SMS_FIRST);
  });
  it("an outside provider without a row may check the pair it sends", async () => {
    for (const companyRow of [true, false]) {
      if (!companyRow) await withoutRow("companySmsSettings");
      h.calls.length = 0;
      expect((await call(smsRoutes, "test", "outsideBare", PAIR)).status).toBe(200);
      expect(h.calls).toEqual([{ provider: "hormuud-token", username: "sent", password: PAIR.apiPassword }]);
    }
  });
  it.each([["outsideOwn", "own"], ["serviceBare", "company"], ["serviceOwn", "own"]] as const)("%s checks the credentials of: %s", async (who, account) => {
    expect((await call(smsRoutes, "test", who)).status).toBe(200);
    expect(h.calls).toEqual([{ provider: "hormuud-token", username: account, password: `FAKE-password-${account}` }]);
  });
});

describe("POST settings/sms/send-test", () => {
  it("an outside provider without a row is asked for its own settings, a pair sent or not", async () => {
    await refused(smsRoutes, "sendTest", "outsideBare", SMS, OWN_SMS_FIRST);
    await refused(smsRoutes, "sendTest", "outsideBare", { ...SMS, ...PAIR }, OWN_SMS_FIRST);
  });
  it.each([["outsideOwn", "own"], ["serviceBare", "company"], ["serviceOwn", "own"]] as const)("%s sends with the credentials and sender id of: %s", async (who, account) => {
    expect((await call(smsRoutes, "sendTest", who, SMS)).status).toBe(200);
    expect(h.calls).toEqual([{ provider: "hormuud", username: account, password: `FAKE-password-${account}`, senderid: account.toUpperCase(), mobile: "252610000221" }]);
  });
  it("a service of the Company without a row and without Company settings keeps its messages", async () => {
    await withoutRow("companySmsSettings");
    await refused(smsRoutes, "sendTest", "serviceBare", SMS, "Save SMS credentials first or configure them on the property company.");
    await refused(smsRoutes, "test", "serviceBare", {}, "Provide username and apiPassword, or configure SMS on the property company first.");
  });
});

describe("POST settings/whatsapp/send-test", () => {
  it("an outside provider without a row is asked to link its own device", async () => {
    await refused(whatsappRoutes, "sendTest", "outsideBare", SMS, "WhatsApp Web is not connected. Link your device first.");
  });
  it.each([["outsideOwn", `utility_${P.outsideOwn}`], ["serviceBare", `company_${C}`], ["serviceOwn", `utility_${P.serviceOwn}`]] as const)("%s sends from the phone of %s", async (who, session) => {
    expect((await call(whatsappRoutes, "sendTest", who, SMS)).status).toBe(200);
    expect(h.calls).toEqual([{ provider: "whatsapp", session, to: SMS.toPhone }]);
  });
});

describe("GET and PUT settings: the webhook token", () => {
  const noToken = (text: string) => {
    for (const token of [COMPANY_DLR, COMPANY_VERIFY]) expect(text).not.toContain(token);
  };
  it("GET answers a service without a row the address with no token", async () => {
    for (const who of Object.keys(P) as Who[]) {
      for (const routes of [emailRoutes, smsRoutes, whatsappRoutes]) {
        const got = await call(routes, "get", who);
        expect(got.status).toBe(200);
        noToken(got.text);
      }
    }
    expect((await call(smsRoutes, "get", "serviceBare")).body.data).toMatchObject({ configured: true, username: "company", dlrWebhookSecretSet: true, dlrWebhookUrlHint: "https://api.x.test/api/v1/webhooks/hormuud/dlr?token=<set_secret_in_portal>" });
    expect((await call(whatsappRoutes, "get", "serviceBare")).body.data).toMatchObject({ configured: true, webhookVerifyToken: null });
  });
  it("GET answers a provider's own row with its own token", async () => {
    for (const who of ["outsideOwn", "serviceOwn"] as const) {
      expect((await call(smsRoutes, "get", who)).body.data?.dlrWebhookUrlHint).toBe(`https://api.x.test/api/v1/webhooks/hormuud/dlr?token=${OWN_DLR}`);
      expect((await call(whatsappRoutes, "get", who)).body.data?.webhookVerifyToken).toBe(OWN_VERIFY);
    }
  });
  it("PUT answers the token of the row in use only when it is the provider's own", async () => {
    expect((await call(smsRoutes, "update", "serviceOwn", { senderId: "NEW" })).body.data?.dlrWebhookUrlHint).toContain(OWN_DLR);
    for (const [routes, body] of [[smsRoutes, { useCompanyDefaults: true }], [whatsappRoutes, { enabled: true, useCompanyDefaults: true }]] as const) {
      const got = await call(routes, "update", "serviceOwn", body);
      expect(got).toMatchObject({ status: 200, body: { data: { useCompanyDefaults: true, readOnly: true } } });
      noToken(got.text);
    }
  });
});
