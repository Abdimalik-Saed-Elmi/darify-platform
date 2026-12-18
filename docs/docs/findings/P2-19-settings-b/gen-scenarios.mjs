// Generates the #233 (P2-19) write-comparator scenario files: Company settings B (four writes on the admin mount) and the
// utility portal's settings (twelve writes on the utility mount). Run from apps/api:
//   node ../../docs/docs/findings/P2-19-settings-b/gen-scenarios.mjs
//
// Every lane's source copy is the fixture (sukaan_b23_test) plus scripts/p2/utility-portal-seed.cjs: four service providers
// of the fixture's one Company, each with its UTILITY_ADMIN - ext (outside, WASTE, all four settings rows), bare (outside,
// no row), own (the Company's own service, with e-mail, SMS and WhatsApp rows) and plain (the Company's own, no row).
//
// ONE ROW, SEVERAL WRITES. A scenario that writes a settings row first sets EVERY column the write touches by a setup edit
// (updatedAt included); run.ts reverts those columns on both arms after it. A row that a scenario removes is removed once.
//
// STORED is not a secret: a made-up key under the harness's made-up SMS_CREDENTIALS_KEY (fake-providers.cjs), one fixed IV.
// What no scenario sends is named, with what holds it instead, in bindings.ts settingsBBindings.
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(path.resolve("package.json"));
const { FAKE } = require("./scripts/p2/fake-providers/fake-providers.cjs");
const { PORTAL, stored } = require("./scripts/p2/utility-portal-seed.cjs");
const DIR = "scripts/p2/write-comparator";
const { utility: _unused, ...fixtureActors } = JSON.parse(fs.readFileSync(`${DIR}/scenarios-manager-facilities-put.json`, "utf8")).actors;
const actors = { ...fixtureActors, portalExt: { email: PORTAL.ext.email }, portalBare: { email: PORTAL.bare.email }, portalOwn: { email: PORTAL.own.email }, portalPlain: { email: PORTAL.plain.email } };
const KEYS = {
  CompanySettings: ["companyId"],
  CompanyPdfSettings: ["companyId"],
  ScheduledDemoMessage: ["companyId", "message"],
  Company: ["name"],
  Document: ["companyId", "fileName", "type"],
  AuditLog: ["entityType", "entityId", "action"],
  User: ["email"],
  UtilityCompany: ["name"],
  UtilityCompanyIntegrationSettings: ["utilityCompanyId"],
  UtilityCompanySmsSettings: ["utilityCompanyId"],
  UtilityCompanyWhatsAppSettings: ["utilityCompanyId"],
  UtilityCompanyPdfSettings: ["utilityCompanyId"],
};
const STORED = stored(FAKE.resendKey);
const STORED_REFUSED = stored(FAKE.resendKeyRefused);
const BEFORE = "2026-11-01T00:00:00.000Z";
const S = "/api/v1/admin/settings";
const U = "/api/v1/utility";

/** A mount's guard chain's refusals, the same request each time. `actor` is the one the mount admits; every other role is refused. */
function guards(req, portal = false) {
  const actor = portal ? "portalExt" : "admin";
  const email = actors[actor].email;
  const s = (name, covers, extra, more = {}) => ({ name, covers, ...more, requests: [{ ...req(), actor, ...extra }] });
  const roles = [portal ? ["admin", "ADMIN"] : ["portalExt", "UTILITY_ADMIN"], ["global", "GLOBAL_ADMIN"], ["manager", "MANAGER"], ["owner", "PROPERTY_OWNER"], ["tenant", "TENANT"]];
  return [
    s("refuse-no-token", ["guard:authenticate:NO_TOKEN"], { actor: null, expect: { status: 401, code: "NO_TOKEN" } }),
    s("refuse-invalid-token", ["guard:authenticate:INVALID_TOKEN"], { token: "bad-signature", expect: { status: 401, code: "INVALID_TOKEN" } }),
    s("refuse-expired-token", ["guard:authenticate:TOKEN_EXPIRED"], { token: "expired", expect: { status: 401, code: "TOKEN_EXPIRED" } }),
    {
      name: "refuse-revoked-token",
      covers: ["guard:authenticate:TOKEN_REVOKED"],
      why: "POST /auth/logout blacklists the bearer token (in memory: the arms run without Redis); the same token is then refused",
      requests: [{ actor, method: "POST", path: "/api/v1/auth/logout", expect: { status: 200, code: "LOGOUT_SUCCESS" } }, { ...req(), actor, expect: { status: 401, code: "TOKEN_REVOKED" } }],
    },
    s("refuse-user-deleted", ["guard:authenticate:USER_NOT_FOUND"], { expect: { status: 401, code: "USER_NOT_FOUND" } }, { setup: [{ model: "User", where: { email }, set: { isDeleted: true } }] }),
    s("refuse-user-inactive", ["guard:authenticate:USER_INACTIVE"], { expect: { status: 403, code: "USER_INACTIVE" } }, { setup: [{ model: "User", where: { email }, set: { isActive: false } }] }),
    s("refuse-authenticate-fails", ["guard:authenticate:AUTH_ERROR"], { expect: { status: 500, code: "AUTH_ERROR" } }, {
      why: "the user lookup throws (a declared fault at User.findUnique, both arms): authenticate's catch-all answers 500 AUTH_ERROR, and nothing is written",
      fault: "User.findUnique",
    }),
    s("refuse-company-disabled", ["guard:writable-company:COMPANY_DISABLED"], { expect: { status: 403, code: "COMPANY_READ_ONLY", reason: "COMPANY_DISABLED" } }, { setup: [{ model: "Company", where: { name: "Hamar Homes" }, set: { isActive: false } }] }),
    s("refuse-company-deleted", ["guard:writable-company:COMPANY_NOT_FOUND"], { expect: { status: 403, code: "COMPANY_READ_ONLY", reason: "COMPANY_NOT_FOUND" } }, { setup: [{ model: "Company", where: { name: "Hamar Homes" }, set: { isDeleted: true } }] }),
    s("refuse-membership-expired", ["guard:writable-company:MEMBERSHIP_EXPIRED"], { expect: { status: 403, code: "COMPANY_READ_ONLY", reason: "MEMBERSHIP_EXPIRED" } }, {
      why: "the harness clock is frozen at 2026-12-01T12:00:00Z on both arms (freeze-clock.cjs); an endDate in 2020 is expired against it",
      setup: [{ model: "CompanyMembership", where: { status: "ACTIVE" }, set: { endDate: "2020-01-01T00:00:00.000Z" } }],
    }),
    ...roles.map(([actor, role]) => s(`refuse-role-${role.toLowerCase().replace(/_/g, "-")}`, [`guard:role:${role}`], { actor, expect: { status: 403, code: "INSUFFICIENT_PERMISSIONS" } })),
  ];
}

const files = [];
const write = (name, route, scenarios) => {
  const n = scenarios.reduce((k, s) => k + s.requests.length, 0);
  if (n > 90) throw new Error(`${name}: ${n} requests per arm`);
  const names = scenarios.map((s) => s.name);
  const dup = names.find((x, i) => names.indexOf(x) !== i);
  if (dup) throw new Error(`${name}: scenario ${dup} twice`);
  files.push([name, { lane: "p2-core-writes", route, actors, naturalKeys: KEYS, scenarios }]);
};
const one = (name, covers, request, more = {}) => ({ name, covers, ...more, requests: [request] });
const OK = { status: 200 };
const BAD = { status: 400 };
const call = (actor, method, p) => (body, expect, as = actor) => ({ actor: as, method, path: p, ...(body === undefined ? {} : { body }), ...(expect ? { expect } : {}) });
const admin = (method, p) => call("admin", method, `${S}${p}`);
const portal = (method, p) => call("portalExt", method, `${U}${p}`);
const wrongTypes = (r, fields, rest = {}) => fields.map((f) => one(`refuse-${f}-wrong-type`, [`validation:${f}:wrong-type`], r({ ...rest, [f]: 5 }, BAD)));
const notAnObject = (r) => one("refuse-body-not-an-object", ["validation:body:not-an-object"], r(["x"], BAD));
const short = (r, fields, rest = {}) => fields.map((f) => one(`refuse-${f}-too-short`, [`validation:${f}:too-short`], r({ ...rest, [f]: "" }, BAD)));
const missing = (r, base, fields) => fields.map((f) => one(`refuse-${f}-missing`, [`validation:${f}:missing`], r(Object.fromEntries(Object.entries(base).filter(([k]) => k !== f)), BAD)));
const inactive = (r) =>
  one("refuse-an-inactive-provider", [], r, { why: "the provider is switched off: 403 'Service provider is inactive'", setup: [{ model: "UtilityCompany", where: { name: PORTAL.ext.name }, set: { isActive: false } }] });

// ======================================================================== alerts
{
  const put = admin("PUT", "/notifications");
  const row = (on) => ({ setup: [{ model: "CompanySettings", where: {}, set: { maintenanceAlertsEnabled: on, updatedAt: BEFORE } }] });
  write("scenarios-admin-settings-notifications-put.json", `PUT ${S}/notifications`, [
    one("switch-the-alerts-off", ["handler:2xx"], put({ maintenanceAlertsEnabled: false }, OK), row(true)),
    one("switch-the-alerts-on", ["handler:2xx"], put({ maintenanceAlertsEnabled: true }, OK), row(false)),
    one("nothing-sent", [], put({}, OK), { ...row(true), why: "an empty update still stamps updatedAt" }),
    one("refuse-not-a-boolean", [], put({ maintenanceAlertsEnabled: "yes" }, BAD)),
    ...guards(() => put({ maintenanceAlertsEnabled: false })),
  ]);
}

// ======================================================================== document (PDF) settings: one rule, two doors
const PDF_REFUSALS = (put) => [
  one("refuse-a-text-that-is-not-text", [], put({ pdfTaxId: 5 }, BAD)),
  one("refuse-a-flag-that-is-not-one", [], put({ pdfShowLogo: "yes" }, BAD)),
  one("refuse-a-size-that-is-not-a-number", [], put({ pdfLogoWidth: "wide" }, BAD)),
  one("refuse-a-long-subtitle", [], put({ pdfSubtitle: "s".repeat(241) }, BAD)),
  one("refuse-a-colour-that-is-not-one", [], put({ pdfBrandColor: "red" }, BAD)),
  one("refuse-a-colour-no-text-reads-on", [], put({ pdfBrandColor: "#facc15" }, BAD)),
];
const PDF_EDIT = { pdfBrandColor: "#1D4ED8", pdfAccentColor: "#0F766E", pdfHeaderLogoUrl: "https://files.settings-b.test/a&b.png", pdfCompanyName: " Hamar & Homes ", pdfSubtitle: "", pdfShowLogo: false, pdfShowQrCode: true, pdfLogoWidth: "900", pdfLogoHeight: 1 };
const PDF_ROW = { pdfBrandColor: "#2563eb", pdfAccentColor: "#7c3aed", pdfHeaderLogoUrl: null, pdfCompanyName: null, pdfSubtitle: null, pdfShowLogo: true, pdfShowQrCode: false, pdfLogoWidth: 56, pdfLogoHeight: 56, pdfTaxId: null, updatedAt: BEFORE };
{
  const put = admin("PUT", "/pdf");
  write("scenarios-admin-settings-pdf-put.json", `PUT ${S}/pdf`, [
    one("edit-the-look", ["handler:2xx"], put(PDF_EDIT, OK), { why: "colours are stored lower-cased, the text trimmed, the logo address decoded, the sizes clamped, a blank subtitle null" }),
    ...PDF_REFUSALS(put),
    ...guards(() => put({ pdfTaxId: "Refused" })),
  ]);
  const own = portal("PUT", "/settings/pdf");
  const setup = [{ model: "UtilityCompanyPdfSettings", where: {}, set: PDF_ROW }];
  write("scenarios-utility-settings-pdf-put.json", `PUT ${U}/settings/pdf`, [
    one("edit-the-look", ["handler:2xx"], own(PDF_EDIT, OK), { setup, why: "the same rule as the Company's own form" }),
    one("nothing-sent", [], own({}, OK), { setup }),
    one("refuse-the-company-s-own-service", [], own({ pdfTaxId: "x" }, BAD, "portalOwn"), { why: "it inherits the Company's look" }),
    ...PDF_REFUSALS(own),
    inactive(own({ pdfTaxId: "x" }, { status: 403 })),
    one("make-the-row-and-edit-it", ["handler:2xx"], own({ pdfTaxId: "P2-19-BARE" }, OK, "portalBare"), { why: "a provider with no row gets one first" }),
    ...guards(() => own({ pdfTaxId: "Refused" }), true),
  ]);
}

// ======================================================================== job-demo (TEMPORARY, ported as it is)
{
  const post = admin("POST", "/job-demo");
  const base = { scheduledAt: "2030-01-01T09:00:00.000Z", message: "P2-19 demo", emailTo: "nobody@settings-b.test", whatsappTo: "+252610000233" };
  const fields = ["scheduledAt", "message", "emailTo", "whatsappTo"];
  write("scenarios-admin-settings-job-demo-post.json", `POST ${S}/job-demo`, [
    one("schedule-a-demo", ["handler:2xx"], post(base, { status: 201 })),
    one("schedule-a-demo-in-the-past", ["handler:2xx"], post({ ...base, message: " P2-19 past & due ", scheduledAt: "2020-01-01" }, { status: 201 }), { why: "no rule refuses a past time; the job sends it at its next run" }),
    one("refuse-a-time-that-is-not-one", [], post({ ...base, scheduledAt: "tomorrow" }, BAD)),
    ...missing(post, base, fields),
    ...short(post, ["scheduledAt", "message", "whatsappTo"], base),
    ...wrongTypes(post, fields, base),
    notAnObject(post),
    ...guards(() => post(base)),
  ]);
}

// ======================================================================== the Company's logo (refusals: its 2xx names a file at random)
{
  const logo = (multipart, expect) => ({ actor: "admin", method: "POST", path: `${S}/company-profile/logo`, multipart, ...(expect ? { expect } : {}) });
  const file = (name, contentType = "image/png", filename = "logo.png") => ({ name, file: "building-cover.png", filename, contentType });
  write("scenarios-admin-settings-company-logo-post.json", `POST ${S}/company-profile/logo`, [
    one("refuse-no-file", [], logo([{ name: "name", value: "no file here" }], { status: 400, code: "NO_FILE" })),
    one("refuse-a-file-in-another-field", [], logo([file("photo")], { status: 400, code: "NO_FILE" })),
    one("refuse-a-file-that-is-not-what-it-says", [], logo([file("file", "application/pdf", "logo.pdf")], { status: 400, code: "INVALID_FILE_CONTENT" })),
    ...guards(() => logo([file("logo")])),
  ]);
}

// ======================================================================== the utility portal: the active provider, its own settings
{
  const active = portal("PUT", "/active-company");
  write("scenarios-utility-active-company-put.json", `PUT ${U}/active-company`, [
    one("refuse-nothing-sent", [], active({}, BAD)),
    one("refuse-a-blank-id", [], active({ utilityCompanyId: "" }, BAD)),
    one("refuse-an-id-that-is-not-text", [], active({ utilityCompanyId: 5 }, BAD)),
    one("refuse-a-provider-not-assigned", [], active({ utilityCompanyId: "not-a-provider-of-this-user" }, { status: 403 })),
    ...guards(() => active({ utilityCompanyId: "x" }), true),
  ]);
  const put = portal("PUT", "/settings");
  write("scenarios-utility-settings-put.json", `PUT ${U}/settings`, [
    one("refuse-a-negative-rate", [], put({ ratePerUnit: -1 }, BAD)),
    one("refuse-a-negative-fee", [], put({ fixedAmount: -1 }, BAD)),
    one("refuse-a-blank-unit-label", [], put({ unitLabel: "" }, BAD)),
    one("refuse-long-payment-instructions", [], put({ paymentInstructions: "p".repeat(2001) }, BAD)),
    inactive(put({ unitLabel: "bag" }, { status: 403 })),
    ...guards(() => put({ unitLabel: "bag" }), true),
  ]);
}

const refuseDefaults = (r, rest = {}) => one("refuse-the-company-settings-for-an-outside-provider", [], r({ ...rest, useCompanyDefaults: true }, BAD));
const useDefaults = (r, rest = {}) => one("use-the-company-settings", ["handler:2xx"], r({ ...rest, useCompanyDefaults: true }, OK, "portalOwn"), { why: "REMOVES the provider's own row (a hard delete, Express behaviour kept): the delta is one deleted row, its content compared" });

// ======================================================================== the utility portal: e-mail
{
  const row = (over = {}) => ({ setup: [{ model: "UtilityCompanyIntegrationSettings", where: { smtpHost: "ext.settings-b.test" }, set: { fromName: "Before", emailAddress: "before@settings-b.test", resendApiKeyEncrypted: STORED, emailLastVerifiedAt: BEFORE, updatedAt: BEFORE, ...over } }] });
  const put = portal("PUT", "/settings/email");
  write("scenarios-utility-settings-email-put.json", `PUT ${U}/settings/email`, [
    one("edit-and-verify-the-stored-key", ["handler:2xx"], put({ fromName: "Nadiif & Sons", fromEmail: "after@settings-b.test" }, OK), row()),
    one("edit-by-the-legacy-field", ["handler:2xx"], put({ emailAddress: "legacy@settings-b.test", fromName: "" }, OK), row()),
    one("clear-the-from-address", ["handler:2xx"], put({ fromEmail: "" }, OK), { ...row(), why: "no address, so nothing is verified: 200, configured false" }),
    one("save-then-the-key-is-refused", [], put({ fromName: "Saved Anyway" }, BAD), { ...row({ resendApiKeyEncrypted: STORED_REFUSED }), why: "the row is saved BEFORE the key is verified: 400, and the new name stays" }),
    one("an-array-body-is-read-as-an-empty-body", [], put(["x"], OK), row()),
    one("make-the-row-then-no-key", [], put({ fromName: "Made Anyway" }, BAD, "portalBare"), { why: "the row is MADE, then 400 'Resend API key is required ...'" }),
    useDefaults(put),
    refuseDefaults(put),
    ...wrongTypes(put, ["fromEmail", "fromName", "apiKey", "emailAddress", "useCompanyDefaults"]),
    inactive(put({ fromName: "x" }, { status: 403 })),
    ...guards(() => put({ fromName: "Refused" }), true),
  ]);
  const test = portal("POST", "/settings/email/test");
  const base = { to: "nobody@settings-b.test", message: "A test" };
  const company = (over = {}) => ({ setup: [{ model: "CompanySettings", where: {}, set: { fromName: "The Company", emailAddress: "company@settings-b.test", resendApiKeyEncrypted: STORED, emailLastVerifiedAt: BEFORE, updatedAt: BEFORE, ...over } }] });
  write("scenarios-utility-settings-email-test.json", `POST ${U}/settings/email/test`, [
    one("send-with-the-stored-settings", ["handler:2xx"], test(base, OK), row()),
    one("send-with-a-key-sent", ["handler:2xx"], test({ ...base, subject: "Another", fromEmail: "sent@settings-b.test", fromName: "Sent", apiKey: FAKE.resendKey }, OK), { ...row({ resendApiKeyEncrypted: null }), why: "the key sent is used and not stored; the STORED from address is used, not the one sent (Express behaviour, kept)" }),
    one("send-with-the-company-settings", [], test(base, OK, "portalBare"), { ...company(), why: "a provider with no row of its own sends with the Company's, and no row is stamped" }),
    one("refuse-incomplete-settings", [], test(base, BAD), row({ resendApiKeyEncrypted: null })),
    one("refuse-when-the-provider-refuses", [], test({ ...base, subject: "REFUSED" }, BAD), row()),
    ...missing(test, base, ["to", "message"]),
    ...short(test, ["subject", "message"], base),
    ...wrongTypes(test, ["to", "subject", "message", "fromEmail", "fromName", "apiKey"], base),
    notAnObject(test),
    ...guards(() => test(base), true),
  ]);
}

// ======================================================================== the utility portal: SMS
{
  const put = portal("PUT", "/settings/sms");
  write("scenarios-utility-settings-sms-put.json", `PUT ${U}/settings/sms`, [
    useDefaults(put),
    refuseDefaults(put),
    one("an-array-body-is-read-as-an-empty-body", [], put(["x"], BAD, "portalBare"), { why: "400 'username is required', not a parse refusal" }),
    one("refuse-a-first-save-with-no-sender", [], put({ username: "p2-19" }, BAD, "portalBare")),
    one("refuse-a-first-save-with-no-password", [], put({ username: "p2-19", senderId: "P2-19" }, BAD, "portalBare")),
    ...short(put, ["username", "senderId"]),
    ...wrongTypes(put, ["username", "apiPassword", "senderId", "dlrWebhookSecret", "useCompanyDefaults"]),
    ...guards(() => put({ username: "refused" }), true),
  ]);
  const creds = { username: "p2-19", apiPassword: FAKE.smsPassword };
  const test = portal("POST", "/settings/sms/test");
  write("scenarios-utility-settings-sms-test.json", `POST ${U}/settings/sms/test`, [
    one("test-the-stored-credentials", [], test({}, OK), { why: "nothing is written" }),
    one("test-the-credentials-sent", [], test(creds, OK)),
    one("an-array-body-tests-the-stored-credentials", [], test(["x"], OK)),
    one("refuse-when-the-provider-refuses", [], test({ ...creds, apiPassword: FAKE.smsPasswordRefused }, BAD)),
    ...short(test, ["username"]),
    ...wrongTypes(test, ["username", "apiPassword"]),
    ...guards(() => test(creds), true),
  ]);
  const send = portal("POST", "/settings/sms/send-test");
  const sms = { toPhone: "+252610000233", message: "A test" };
  write("scenarios-utility-settings-sms-send-test.json", `POST ${U}/settings/sms/send-test`, [
    one("send-with-the-stored-credentials", [], send(sms, OK), { why: "nothing is written" }),
    one("send-with-the-credentials-sent", [], send({ ...sms, ...creds }, OK)),
    one("refuse-an-invalid-phone", [], send({ ...sms, toPhone: "12345" }, BAD)),
    one("refuse-when-the-provider-refuses", [], send({ ...sms, message: "REFUSED" }, BAD)),
    ...missing(send, sms, ["toPhone", "message"]),
    ...short(send, ["toPhone", "message", "username"], sms),
    notAnObject(send),
    ...wrongTypes(send, ["toPhone", "message", "username", "apiPassword"], sms),
    ...guards(() => send(sms), true),
  ]);
}

// ======================================================================== the utility portal: WhatsApp
{
  const row = (over = {}) => ({ setup: [{ model: "UtilityCompanyWhatsAppSettings", where: { webClientId: "p2-19-ext" }, set: { enabled: true, webStatus: "ready", linkedPhone: "252610000231", linkedPushName: "Fake Phone", lastConnectedAt: BEFORE, updatedAt: BEFORE, ...over } }] });
  const put = portal("PUT", "/settings/whatsapp");
  write("scenarios-utility-settings-whatsapp-put.json", `PUT ${U}/settings/whatsapp`, [
    one("switch-messaging-off", ["handler:2xx"], put({ enabled: false }, OK), row()),
    one("switch-messaging-on", ["handler:2xx"], put({ enabled: true, useCompanyDefaults: false }, OK), row({ enabled: false })),
    useDefaults(put, { enabled: false }),
    refuseDefaults(put, { enabled: false }),
    one("refuse-not-linked", [], put({ enabled: true }, BAD, "portalBare")),
    ...missing(put, { enabled: true }, ["enabled"]),
    notAnObject(put),
    ...wrongTypes(put, ["enabled", "useCompanyDefaults"], { enabled: true }),
    inactive(put({ enabled: true }, { status: 403 })),
    ...guards(() => put({ enabled: true }), true),
  ]);
  const connect = portal("POST", "/settings/whatsapp/web/connect");
  write("scenarios-utility-settings-whatsapp-connect.json", `POST ${U}/settings/whatsapp/web/connect`, [inactive(connect(undefined, { status: 403 })), ...guards(() => connect(), true)]);
  const disconnect = portal("POST", "/settings/whatsapp/web/disconnect");
  write("scenarios-utility-settings-whatsapp-disconnect.json", `POST ${U}/settings/whatsapp/web/disconnect`, [
    one("unlink-the-phone", ["handler:2xx"], disconnect(undefined, OK), row()),
    one("unlink-nothing", [], disconnect(undefined, OK, "portalBare")),
    one("refuse-while-it-uses-the-company-settings", [], disconnect(undefined, BAD, "portalPlain")),
    ...guards(() => disconnect(), true),
  ]);
  const send = portal("POST", "/settings/whatsapp/send-test");
  const msg = { toPhone: "+252610000233", message: "A test" };
  write("scenarios-utility-settings-whatsapp-send-test.json", `POST ${U}/settings/whatsapp/send-test`, [
    one("send-a-message", [], send(msg, OK), { why: "nothing is written, not even an OutboundMessage" }),
    one("refuse-when-the-session-refuses", [], send({ ...msg, message: "REFUSED" }, BAD)),
    one("refuse-not-linked", [], send(msg, BAD, "portalBare")),
    ...missing(send, msg, ["toPhone", "message"]),
    ...short(send, ["toPhone", "message"], msg),
    notAnObject(send),
    ...wrongTypes(send, ["toPhone", "message"], msg),
    ...guards(() => send(msg), true),
  ]);
}

for (const [name, file] of files) fs.writeFileSync(`${DIR}/${name}`, JSON.stringify(file, null, 2) + "\n");
console.log(files.map(([n, f]) => `${n} ${f.scenarios.length} scenarios`).join("\n"));
