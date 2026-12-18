// Generates the #221 (P2-18) write-comparator scenario files: Company settings A, fifteen writes on the admin mount
// (e-mail, e-mail templates, SMS, WhatsApp). Run from apps/api:
//   node ../../docs/docs/findings/P2-18-settings-a/gen-scenarios.mjs
//
// The fixture (sukaan_b23_test, one Company): one CompanySettings row, its three default e-mail templates (each the active
// one of its type), one CompanySmsSettings row (its sender id is read; its password is under a key no harness has), no
// CompanyWhatsAppSettings row. Each file is one lane run on a fresh database, both arms with the fake providers.
//
// ONE ROW, SEVERAL WRITES. CompanySettings is a single row, so each scenario that writes it first sets EVERY column the
// write touches by a setup edit (SETTINGS below, updatedAt included); run.ts reverts those columns on both arms after it.
//
// STORED is not a secret: a made-up key under the harness's made-up SMS_CREDENTIALS_KEY (fake-providers.cjs), one fixed IV.
// What no scenario sends is named, with what holds it instead, in bindings.ts settingsABindings.
import crypto from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const { FAKE } = createRequire(path.resolve("package.json"))("./scripts/p2/fake-providers/fake-providers.cjs");
const DIR = "scripts/p2/write-comparator";
const actors = JSON.parse(fs.readFileSync(`${DIR}/scenarios-manager-facilities-put.json`, "utf8")).actors;
const EMAIL = { admin: "ahmed@gmail.com" };
const KEYS = {
  CompanySettings: ["companyId"],
  EmailTemplate: ["companyId", "name"],
  CompanySmsSettings: ["companyId"],
  CompanyWhatsAppSettings: ["companyId"],
  OutboundMessage: ["companyId", "to", "body"],
};
/** The layout of encryptSmsSecret (iv, tag, data; base64) with a fixed IV, so both arms hold the same bytes. */
function stored(plain) {
  const iv = Buffer.alloc(16, 7);
  const c = crypto.createCipheriv("aes-256-gcm", crypto.createHash("sha256").update(FAKE.cryptoKey, "utf8").digest(), iv);
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), data]).toString("base64");
}
const STORED = stored(FAKE.resendKey);
const STORED_REFUSED = stored(FAKE.resendKeyRefused);
const S = "/api/v1/admin/settings";
/** A real id of ANOTHER model, translated per arm: the not-found branch on a well-formed id. */
const NOT_ONE = { model: "Building", where: { name: "Hodan Towers" } };
const TPL = (name) => ({ model: "EmailTemplate", where: { name } });
const DEFAULTS = { INVOICE: "Professional Invoice Reminder", RECEIPT: "Professional Payment Receipt", OTHER: "Professional General Notice" };
const SETTINGS = (over = {}) => [
  { model: "CompanySettings", where: {}, set: { fromName: "Before", emailAddress: "before@settings-a.test", resendApiKeyEncrypted: STORED, emailLastVerifiedAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z", ...over } },
];

/** The admin mount's guard chain's refusals, the same request each time (the shape of P2-16's). No pm gate: /hrm has none. */
function guards(req) {
  const s = (name, covers, extra, more = {}) => ({ name, covers, ...more, requests: [{ ...req(), actor: "admin", ...extra }] });
  const roles = [["global", "GLOBAL_ADMIN"], ["manager", "MANAGER"], ["owner", "PROPERTY_OWNER"], ["tenant", "TENANT"]];
  return [
    s("refuse-no-token", ["guard:authenticate:NO_TOKEN"], { actor: null, expect: { status: 401, code: "NO_TOKEN" } }),
    s("refuse-invalid-token", ["guard:authenticate:INVALID_TOKEN"], { token: "bad-signature", expect: { status: 401, code: "INVALID_TOKEN" } }),
    s("refuse-expired-token", ["guard:authenticate:TOKEN_EXPIRED"], { token: "expired", expect: { status: 401, code: "TOKEN_EXPIRED" } }),
    {
      name: "refuse-revoked-token",
      covers: ["guard:authenticate:TOKEN_REVOKED"],
      why: "POST /auth/logout blacklists the bearer token (in memory: the arms run without Redis); the same token is then refused",
      requests: [{ actor: "admin", method: "POST", path: "/api/v1/auth/logout", expect: { status: 200, code: "LOGOUT_SUCCESS" } }, { ...req(), actor: "admin", expect: { status: 401, code: "TOKEN_REVOKED" } }],
    },
    s("refuse-user-deleted", ["guard:authenticate:USER_NOT_FOUND"], { expect: { status: 401, code: "USER_NOT_FOUND" } }, { setup: [{ model: "User", where: { email: EMAIL.admin }, set: { isDeleted: true } }] }),
    s("refuse-user-inactive", ["guard:authenticate:USER_INACTIVE"], { expect: { status: 403, code: "USER_INACTIVE" } }, { setup: [{ model: "User", where: { email: EMAIL.admin }, set: { isActive: false } }] }),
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
    s("refuse-role-utility-admin", ["guard:role:UTILITY_ADMIN"], { actor: "utility", expect: { status: 403, code: "INSUFFICIENT_PERMISSIONS" } }, {
      why: "the fixture holds no UTILITY_ADMIN; one owner's role is set to it for this scenario on both arms and restored after",
      setup: [{ model: "User", where: { email: "mohamed.owner@hamarhomes.test" }, set: { role: "UTILITY_ADMIN" } }],
    }),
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
const wrongTypes = (r, fields) => fields.map(([f, v]) => one(`refuse-${f}-wrong-type`, [`validation:${f}:wrong-type`], r({ [f]: v }, { status: 400 })));

const call = (method, p) => (body, expect, params) => ({ actor: "admin", method, path: `${S}${p}`, ...(params ? { params } : {}), ...(body === undefined ? {} : { body }), expect });
const OK = { status: 200 };
const BAD = { status: 400 };
const notAnObject = (r) => one("refuse-body-not-an-object", ["validation:body:not-an-object"], r(["x"], BAD));
const short = (r, fields) => fields.map((f) => one(`refuse-${f}-too-short`, [`validation:${f}:too-short`], r({ [f]: "" }, BAD)));
const missing = (r, base, fields) => fields.map((f) => one(`refuse-${f}-missing`, [`validation:${f}:missing`], r(Object.fromEntries(Object.entries(base).filter(([k]) => k !== f)), BAD)));

// ======================================================================== e-mail
{
  const put = call("PUT", "/email");
  write("scenarios-admin-settings-email-put.json", `PUT ${S}/email`, [
    one("edit-and-verify-the-stored-key", ["handler:2xx"], put({ fromName: "Hamar & Homes", fromEmail: "after@settings-a.test" }, OK), { setup: SETTINGS(), why: "the stored key is verified and emailLastVerifiedAt stamped from the frozen clock; sanitizeAll rewrites & in the name" }),
    one("edit-by-the-legacy-field", ["handler:2xx"], put({ emailAddress: "legacy@settings-a.test", fromName: "" }, OK), { setup: SETTINGS(), why: "emailAddress is read when fromEmail is absent; a blank name is stored null" }),
    one("clear-the-from-address", ["handler:2xx"], put({ fromEmail: "" }, OK), { setup: SETTINGS(), why: "no address, so nothing is verified: 200, configured false" }),
    one("save-then-the-key-is-refused", [], put({ fromName: "Saved Anyway" }, BAD), { setup: SETTINGS({ resendApiKeyEncrypted: STORED_REFUSED }), why: "the row is saved BEFORE the key is verified: 400, and the new name stays (pins handler:saved-before-verified-400)" }),
    one("save-then-no-key", [], put({ fromName: "Saved Anyway" }, BAD), { setup: SETTINGS({ resendApiKeyEncrypted: null }), why: "400 'Resend API key is required', and the new name stays (pins handler:no-key-400)" }),
    one("an-array-body-is-read-as-an-empty-body", [], put(["x"], OK), { setup: SETTINGS(), why: "sanitizeAll makes the array an object with no known field: an empty edit, which still verifies and stamps" }),
    ...wrongTypes(put, [["fromEmail", 5], ["fromName", 5], ["apiKey", 5], ["emailAddress", 5]]),
    ...guards(() => put({ fromName: "Refused" })),
  ]);
  const test = call("POST", "/email/test");
  const base = { to: "nobody@settings-a.test", message: "A test" };
  write("scenarios-admin-settings-email-test.json", `POST ${S}/email/test`, [
    one("send-with-the-stored-settings", ["handler:2xx"], test(base, OK), { setup: SETTINGS() }),
    one("send-with-a-key-and-address-sent", ["handler:2xx"], test({ ...base, subject: "Another", fromEmail: "sent@settings-a.test", fromName: "Sent", apiKey: FAKE.resendKey }, OK), { setup: SETTINGS({ resendApiKeyEncrypted: null }), why: "the key sent is used and not stored" }),
    one("refuse-incomplete-settings", [], test(base, BAD), { setup: SETTINGS({ resendApiKeyEncrypted: null }) }),
    one("refuse-when-the-provider-refuses", [], test({ ...base, subject: "REFUSED" }, BAD), { setup: SETTINGS() }),
    ...missing(test, base, ["to", "message"]),
    ...short(test, ["subject", "message"]),
    notAnObject(test),
    ...wrongTypes(test, [["to", 5], ["subject", 5], ["message", 5], ["fromEmail", 5], ["fromName", 5], ["apiKey", 5]]),
    ...guards(() => test(base)),
  ]);
}

// ======================================================================== e-mail templates
const tPost = call("POST", "/email-templates");
const template = (name, more = {}) => ({ name, type: "OTHER", subject: "A notice from {{companyName}}", htmlBody: "<p>Hello {{tenantName}}</p>", ...more });
const make = (name, more) => tPost(template(name, more), { status: 201 });
{
  write("scenarios-admin-settings-email-templates-post.json", `POST ${S}/email-templates`, [
    one("create-a-template", ["handler:2xx"], make("P2-18 Notice")),
    one("create-and-activate", ["handler:2xx"], make("P2-18 Receipt", { type: "RECEIPT", activate: true }), { why: "the active RECEIPT template is switched off first" }),
    one("create-a-template-whose-text-is-decoded", ["handler:2xx"], make("P2-18 Tom & Sons", { type: "INVOICE", subject: "Rent & water", htmlBody: "&lt;p&gt;Escaped&lt;/p&gt;" }), { why: "the name keeps sanitizeAll's escape; the subject and body are decoded before they are stored" }),
    ...missing(tPost, template("P2-18 Missing"), ["name", "type", "subject", "htmlBody"]),
    ...short(tPost, ["name", "subject", "htmlBody"]),
    notAnObject(tPost),
    ...wrongTypes(tPost, [["name", 5], ["type", 5], ["subject", 5], ["htmlBody", 5], ["activate", 5]]),
    ...guards(() => tPost(template("P2-18 Refused"))),
  ]);
  const preview = call("POST", "/email-templates/preview");
  const text = { subject: "For {{tenantName}}", htmlBody: "<p>{{companyName}}</p>" };
  write("scenarios-admin-settings-email-templates-preview.json", `POST ${S}/email-templates/preview`, [
    one("preview-with-sample-values", [], preview({ ...text, type: "INVOICE" }, OK), { why: "nothing is written (pins handler:2xx)" }),
    one("preview-with-values-sent", [], preview({ ...text, vars: { tenantName: "Amina", amount: 5 } }, OK)),
    ...missing(preview, text, ["subject", "htmlBody"]),
    ...short(preview, ["subject", "htmlBody"]),
    notAnObject(preview),
    ...wrongTypes(preview, [["type", 5], ["subject", 5], ["htmlBody", 5], ["vars", 5]]),
    ...guards(() => preview(text)),
  ]);
  const put = call("PUT", "/email-templates/:id");
  write("scenarios-admin-settings-email-templates-put.json", `PUT ${S}/email-templates/:id`, [
    one("edit-a-default", ["handler:2xx"], put({ subject: "Edited", htmlBody: "<p>Edited</p>" }, OK, { id: TPL(DEFAULTS.OTHER) })),
    { name: "edit-a-template-of-its-own", covers: ["handler:2xx"], requests: [make("P2-18 To Edit"), put({ subject: "Edited & saved" }, OK, { id: TPL("P2-18 To Edit") })] },
    one("refuse-nothing-sent", [], put({}, BAD, { id: TPL(DEFAULTS.INVOICE) })),
    one("refuse-fields-of-the-wrong-type", [], put({ name: 5, subject: 5, htmlBody: 5 }, BAD, { id: TPL(DEFAULTS.INVOICE) })),
    one("refuse-not-a-template", [], put({ name: "x" }, { status: 404 }, { id: NOT_ONE })),
    ...guards(() => put({ name: "Refused" }, undefined, { id: TPL(DEFAULTS.INVOICE) })),
  ]);
  const activate = call("POST", "/email-templates/:id/activate");
  write("scenarios-admin-settings-email-templates-activate.json", `POST ${S}/email-templates/:id/activate`, [
    { name: "activate-a-template-of-its-own", covers: ["handler:2xx"], requests: [make("P2-18 To Activate"), activate(undefined, OK, { id: TPL("P2-18 To Activate") })] },
    one("activate-the-active-one-again", ["handler:2xx"], activate(undefined, OK, { id: TPL(DEFAULTS.RECEIPT) })),
    one("refuse-not-a-template", [], activate(undefined, { status: 404 }, { id: NOT_ONE })),
    ...guards(() => activate(undefined, undefined, { id: TPL(DEFAULTS.INVOICE) })),
  ]);
  const restore = call("POST", "/email-templates/:id/restore-default");
  write("scenarios-admin-settings-email-templates-restore.json", `POST ${S}/email-templates/:id/restore-default`, [
    ...Object.entries(DEFAULTS).map(([type, name]) => one(`restore-the-${type.toLowerCase()}-default`, ["handler:2xx"], restore(undefined, OK, { id: TPL(name) }))),
    { name: "refuse-a-template-of-its-own", covers: [], requests: [make("P2-18 Not A Default"), restore(undefined, BAD, { id: TPL("P2-18 Not A Default") })] },
    one("refuse-not-a-template", [], restore(undefined, { status: 404 }, { id: NOT_ONE })),
    ...guards(() => restore(undefined, undefined, { id: TPL(DEFAULTS.INVOICE) })),
  ]);
  const del = call("DELETE", "/email-templates/:id");
  write("scenarios-admin-settings-email-templates-delete.json", `DELETE ${S}/email-templates/:id`, [
    { name: "delete-a-template-of-its-own", covers: ["handler:2xx"], why: "removes the seeded draft (seed-deletable-template.mjs): the delta is one deleted row, its content compared", requests: [del(undefined, OK, { id: TPL("P2-18 To Delete") })] },
    one("refuse-a-default", [], del(undefined, BAD, { id: TPL(DEFAULTS.OTHER) })),
    { name: "refuse-the-active-one", covers: [], requests: [make("P2-18 Active", { type: "RECEIPT", activate: true }), del(undefined, BAD, { id: TPL("P2-18 Active") })] },
    one("refuse-not-a-template", [], del(undefined, { status: 404 }, { id: NOT_ONE })),
    ...guards(() => del(undefined, undefined, { id: TPL(DEFAULTS.INVOICE) })),
  ]);
}

// ======================================================================== SMS
{
  const put = call("PUT", "/sms");
  write("scenarios-admin-settings-sms-put.json", `PUT ${S}/sms`, [
    ...short(put, ["username", "senderId"]),
    ...wrongTypes(put, [["username", 5], ["apiPassword", 5], ["senderId", 5], ["dlrWebhookSecret", 5]]),
    ...guards(() => put({ username: "refused" })),
  ]);
  const creds = { username: "p2-18", apiPassword: FAKE.smsPassword };
  const test = call("POST", "/sms/test");
  write("scenarios-admin-settings-sms-test.json", `POST ${S}/sms/test`, [
    one("test-the-credentials-sent", [], test(creds, OK), { why: "nothing is written (pins handler:2xx)" }),
    one("refuse-when-the-provider-refuses", [], test({ ...creds, apiPassword: FAKE.smsPasswordRefused }, BAD)),
    ...short(test, ["username"]),
    ...wrongTypes(test, [["username", 5], ["apiPassword", 5]]),
    ...guards(() => test(creds)),
  ]);
  const send = call("POST", "/sms/send-test");
  const sms = { toPhone: "+252610000221", message: "A test", ...creds };
  write("scenarios-admin-settings-sms-send-test.json", `POST ${S}/sms/send-test`, [
    one("send-with-the-credentials-sent", [], send(sms, OK), { why: "the sender id is the stored one; nothing is written (pins handler:2xx)" }),
    one("refuse-an-invalid-phone", [], send({ ...sms, toPhone: "12345" }, BAD)),
    one("refuse-when-the-provider-refuses", [], send({ ...sms, message: "REFUSED" }, BAD)),
    ...missing(send, sms, ["toPhone", "message"]),
    ...short(send, ["toPhone", "message", "username"]),
    notAnObject(send),
    ...wrongTypes(send, [["toPhone", 5], ["message", 5], ["username", 5], ["apiPassword", 5]]),
    ...guards(() => send(sms)),
  ]);
}

// ======================================================================== WhatsApp (the fixture has no linked phone)
{
  const put = call("PUT", "/whatsapp");
  write("scenarios-admin-settings-whatsapp-put.json", `PUT ${S}/whatsapp`, [
    one("refuse-not-linked", [], put({ enabled: true }, BAD)),
    ...missing(put, { enabled: true }, ["enabled"]),
    notAnObject(put),
    ...wrongTypes(put, [["enabled", 5]]),
    ...guards(() => put({ enabled: true })),
  ]);
  write("scenarios-admin-settings-whatsapp-connect.json", `POST ${S}/whatsapp/web/connect`, guards(() => call("POST", "/whatsapp/web/connect")()));
  const disconnect = call("POST", "/whatsapp/web/disconnect");
  write("scenarios-admin-settings-whatsapp-disconnect.json", `POST ${S}/whatsapp/web/disconnect`, [one("unlink-nothing", [], disconnect(undefined, OK)), ...guards(() => disconnect())]);
  const send = call("POST", "/whatsapp/send-test");
  const msg = { toPhone: "+252610000221", message: "A test" };
  write("scenarios-admin-settings-whatsapp-send-test.json", `POST ${S}/whatsapp/send-test`, [
    one("refuse-not-linked", [], send(msg, BAD)),
    ...missing(send, msg, ["toPhone", "message"]),
    ...short(send, ["toPhone", "message"]),
    notAnObject(send),
    ...wrongTypes(send, [["toPhone", 5], ["message", 5]]),
    ...guards(() => send(msg)),
  ]);
}

for (const [name, file] of files) fs.writeFileSync(`${DIR}/${name}`, JSON.stringify(file, null, 2) + "\n");
console.log(files.map(([n, f]) => `${n} ${f.scenarios.length} scenarios`).join("\n"));
