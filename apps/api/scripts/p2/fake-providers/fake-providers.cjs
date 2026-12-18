/*
 * #221 (P2-18) - THE OUTSIDE PROVIDERS OF COMPANY SETTINGS, FAKED AT THEIR PORTS. HARNESS ONLY: never imported by src/
 * product code. Used by the core-writes observer, the write comparator's two arms (both by `node --require`) and
 * src/gateway/company-settings-a-handover.test.ts (by require).
 *
 *   Hormuud (SMS)   src/services/sms/hormuud.client.ts reads HORMUUD_API_BASE; its /token and /api/SendSMS.
 *   Resend (e-mail) the resend package reads RESEND_BASE_URL; its GET /domains and POST /emails.
 *   WhatsApp Web    src/services/integration/whatsapp-web.service.ts, THE WHOLE SESSION SERVICE: no Chromium, no process
 *                   kill, no session folder. Every function the service exports is here, or the load refuses.
 *
 * NO SERVER AND NO SOCKET: both HTTP bases are set to FAKE_BASE, an address nothing listens on, and the global fetch
 * answers those paths in process. Any other address goes on to the fetch that was there before. The harness's network
 * guard (serve-arm.ts, observe.ts, the handover test's socket refusal) is installed over this and stays on, so a call
 * that is not one of these is refused, never sent.
 *
 * EVERY SECRET HERE IS FAKE AND SAYS SO. A credential holding "REFUSED" is the one its provider turns down.
 */
"use strict";
const Module = require("module");

const FAKE_BASE = "http://127.0.0.1:9";
const FAKE = {
  base: FAKE_BASE,
  /** SMS_CREDENTIALS_KEY of every harness run: the key the stored secrets are encrypted under. */
  cryptoKey: "FAKE-credentials-key-not-a-real-one",
  resendKey: "re_FAKE_resend_key_not_real",
  resendKeyRefused: "re_FAKE_REFUSED_key_not_real",
  smsPassword: "FAKE-sms-password-not-real",
  smsPasswordRefused: "FAKE-REFUSED-sms-password-not-real",
  dlrSecret: "FAKE-dlr-webhook-secret-not-real",
  whatsappVerifyToken: "FAKE-whatsapp-verify-token-not-real",
  hormuudToken: "FAKE-hormuud-access-token-not-real",
  qrCode: "FAKE-QR-CODE-NOT-A-REAL-LINK",
};

/** What each provider was asked to send, in order - so a test can prove one send happened, and to whom. No credential. */
const sent = [];

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const headerOf = (init, name) => new Headers((init && init.headers) || {}).get(name) || "";

function answer(url, init) {
  const body = init && init.body ? String(init.body) : "";
  if (url.pathname === "/token") {
    const q = new URLSearchParams(body);
    if ((q.get("password") || "").includes("REFUSED")) return json(400, { error: "invalid_grant" });
    return json(200, { access_token: FAKE.hormuudToken, token_type: "bearer", expires_in: 3600 });
  }
  if (url.pathname === "/api/SendSMS" || url.pathname === "/api/Outbound/SendSMS") {
    const p = JSON.parse(body);
    if (p.message.includes("REFUSED")) return json(200, { ResponseCode: "203", ResponseMessage: "Invalid Sender ID" });
    sent.push({ provider: "hormuud", to: p.mobile, senderid: p.senderid, message: p.message });
    return json(200, { ResponseCode: "200", ResponseMessage: "SUCCESS!.", Data: { MessageID: "fake-sms-1", Description: "fake" } });
  }
  if (url.pathname === "/domains") {
    if (headerOf(init, "authorization").includes("REFUSED")) return json(401, { statusCode: 401, name: "validation_error", message: "API key is invalid" });
    return json(200, { object: "list", data: [] });
  }
  if (url.pathname === "/emails") {
    const p = JSON.parse(body);
    if (String(p.subject).includes("REFUSED")) return json(422, { statusCode: 422, name: "validation_error", message: "The fake provider refused this e-mail" });
    sent.push({ provider: "resend", from: p.from, to: p.to, subject: p.subject });
    return json(200, { id: "fake-email-1" });
  }
  return json(404, { error: `the fake providers have no ${url.pathname}` });
}

function installFetch() {
  process.env.HORMUUD_API_BASE = FAKE_BASE;
  process.env.RESEND_BASE_URL = FAKE_BASE;
  process.env.SMS_CREDENTIALS_KEY = FAKE.cryptoKey;
  const before = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    return url.origin === FAKE_BASE ? answer(url, init) : before(input, init);
  };
  return () => {
    globalThis.fetch = before;
  };
}

// ---- WhatsApp Web: the session service, in memory -----------------------------------------------------
const sessions = new Map();
const live = (key) => {
  const s = sessions.get(key);
  if (!s) return { webStatus: "disconnected" };
  return { webStatus: s.status, qrCode: s.status === "qr" ? s.qrCode : undefined, linkedPhone: s.linkedPhone, linkedPushName: s.linkedPushName, error: s.error };
};
/** What the next start of a session does: P2_FAKE_WHATSAPP_START, or "qr", "ready" (the hooks run, as a scan would), "fail", or "qr-then-throws". */
const DEFAULT_START = process.env.P2_FAKE_WHATSAPP_START || "qr";
/** Put a live session in place, as if a phone had been linked (or a QR code shown) before the request. */
const setSession = (key, status) => sessions.set(key, status === "ready" ? { status, linkedPhone: "252610000221", linkedPushName: "Fake Phone" } : { status, qrCode: FAKE.qrCode });
const control = { nextStart: DEFAULT_START };
const normalizePhone = (raw) => {
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("0")) digits = `252${digits.slice(1)}`;
  if (digits.length === 9 && digits.startsWith("61")) digits = `252${digits}`;
  return digits;
};

const whatsappService = {
  sessionKeyFromScope(scope) {
    if (scope.type === "company") return `company_${scope.companyId}`;
    if (scope.type === "utility") return `utility_${scope.utilityCompanyId}`;
    return "platform";
  },
  async forceCleanupWhatsAppSession(key) {
    const s = sessions.get(key);
    if (s && s.status !== "ready") sessions.set(key, { status: "disconnected" });
  },
  async ensureWhatsAppWebReady() {},
  getWhatsAppWebLiveState: live,
  async startWhatsAppWebSession(key, hooks) {
    const how = control.nextStart;
    control.nextStart = DEFAULT_START;
    if (how === "fail") {
      sessions.set(key, { status: "failed", error: "The fake WhatsApp session did not start" });
      throw new Error("The fake WhatsApp session did not start");
    }
    if (how === "qr-then-throws") {
      sessions.set(key, { status: "qr", qrCode: FAKE.qrCode });
      throw new Error("The fake WhatsApp session failed after its QR code");
    }
    if (how === "ready") {
      sessions.set(key, { status: "ready", linkedPhone: "252610000221", linkedPushName: "Fake Phone" });
      await hooks.onReady({ phone: "252610000221", pushName: "Fake Phone" });
    } else {
      sessions.set(key, { status: "qr", qrCode: FAKE.qrCode });
    }
    return live(key);
  },
  async restoreWhatsAppWebSessionIfNeeded() {},
  async disconnectWhatsAppWebSession(key) {
    sessions.delete(key);
  },
  normalizeWhatsAppWebPhone: normalizePhone,
  async sendWhatsAppWebMessage(_key, toPhone, message) {
    const digits = normalizePhone(toPhone);
    if (digits.length < 8) throw new Error("Invalid phone number");
    if (message.includes("REFUSED")) throw new Error("The fake WhatsApp session refused this message");
    sent.push({ provider: "whatsapp", to: `${digits}@c.us`, message });
  },
  async sendWhatsAppWebDocument() {
    throw new Error("the fake WhatsApp session sends no documents");
  },
  isWhatsAppWebReady: (key) => (sessions.get(key) || {}).status === "ready",
};

function reset() {
  sessions.clear();
  sent.length = 0;
  control.nextStart = DEFAULT_START;
}

/** `node --require`: every require of the session service gets the fake, and whatsapp-web.js itself cannot be loaded for use. */
function installModules() {
  const original = Module._load;
  Module._load = function (request, ...rest) {
    if (/(^|\/)whatsapp-web\.service(\.ts)?$/.test(request)) return whatsappService;
    if (request === "whatsapp-web.js") throw new Error("fake-providers: whatsapp-web.js must not load in this harness");
    return original.call(this, request, ...rest);
  };
}

/**
 * THE MASKING RULE of every recording and report: a field with one of these names holds a secret, so its non-empty string
 * becomes "<masked>" (null, "" and absent stay, so whether a secret was there is still recorded).
 */
const SECRET_FIELDS = ["apiKey", "apiPassword", "dlrWebhookSecret", "webhookVerifyToken", "qrCode", "resendApiKeyEncrypted", "apiPasswordEncrypted", "accessTokenEncrypted"];
function maskSecrets(v) {
  if (Array.isArray(v)) return v.map(maskSecrets);
  if (!v || typeof v !== "object" || v instanceof Date) return v;
  return Object.fromEntries(
    Object.entries(v).map(([k, x]) => {
      if (typeof x === "string" && x && SECRET_FIELDS.includes(k)) return [k, "<masked>"];
      if (k === "dlrWebhookUrlHint" && typeof x === "string") return [k, x.replace(/token=(?!<).*$/, "token=<masked>")];
      return [k, maskSecrets(x)];
    }),
  );
}

module.exports = { FAKE, SECRET_FIELDS, maskSecrets, sent, control, reset, setSession, installFetch, whatsappService };

if (process.env.P2_FAKE_PROVIDERS === "1") {
  installFetch();
  installModules();
}
