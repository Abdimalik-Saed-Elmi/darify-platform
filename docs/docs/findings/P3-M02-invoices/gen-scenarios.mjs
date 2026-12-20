// Generates the #222 (P3 M02) write-comparator scenario files: the three invoice writes that move to NestJS (cancel,
// DELETE, send-reminder) on the admin and the manager mount - six PRESERVED files (both arms must answer alike).
// Run from apps/api:
//   node ../../docs/docs/findings/P3-M02-invoices/gen-scenarios.mjs
//
// The fixture (sukaan_b23_test, one Company "Hamar Homes"): Invoices INV-26-000001.. of August to October 2026. Unpaid
// (OVERDUE, no Payment): 000063 and 000076 (Hodan Towers), 000088 (Waberi Heights), 000067 and 000078 (Bakara Plaza).
// PARTIALLY_PAID: 000046 (Bakara Plaza), 000062 (Hodan Towers). The manager holds Hodan Towers and Waberi Heights, not
// Bakara Plaza. No SMS gateway, WhatsApp or e-mail is configured, and both arms refuse every outbound call
// (serve-arm.ts), so no reminder can leave. The arms' clock is frozen at 2026-12-01T12:00Z.
//
// PROOF DEPTH (owner ruling 10, batch 2): the admin file carries the validation matrix and every handler refusal; the
// manager file its whole guard chain (the pm write gate and requireManagerScope included), one success, and what
// bindings.ts pins by name. A send-reminder 2xx needs a message to leave: held by invoices.postgres.test.ts, with a fake
// at the provider port.
import fs from "node:fs";

const DIR = "scripts/p2/write-comparator";
const actors = JSON.parse(fs.readFileSync(`${DIR}/scenarios-manager-facilities-put.json`, "utf8")).actors;
const EMAIL = { admin: "ahmed@gmail.com", manager: "hassan.manager@hamarhomes.test" };
const INVOICE = (n) => ({ model: "Invoice", where: { invoiceNumber: `INV-26-0000${n}` } });
const KEYS = {
  Invoice: ["invoiceNumber"],
  InvoiceReminder: ["invoiceId", "sentById"],
  EmailTemplate: ["companyId", "type", "name"],
  FinancialPayment: ["receiptNumber"],
  JournalEntry: ["sourceType", "sourceId", "reversalOfId"],
  JournalLine: ["journalEntryId", "position"],
  LedgerAccount: ["uniqueKey"],
};

const one = (name, covers, request, more = {}) => ({ name, covers, ...more, requests: [request] });

/** Each mount's chain: authenticate, requireWritableCompany, the role check; the manager's adds requireManagerScope; then /invoices' pm write gate. */
function guards(mount, req) {
  const me = mount;
  const s = (name, covers, extra, more = {}) => ({ name, covers, ...more, requests: [{ ...req(), actor: me, ...extra }] });
  const refused = mount === "admin"
    ? [["global", "GLOBAL_ADMIN"], ["manager", "MANAGER"], ["owner", "PROPERTY_OWNER"], ["tenant", "TENANT"]]
    : [["admin", "ADMIN"], ["global", "GLOBAL_ADMIN"], ["owner", "PROPERTY_OWNER"], ["tenant", "TENANT"]];
  const out = [
    s("refuse-no-token", ["guard:authenticate:NO_TOKEN"], { actor: null, expect: { status: 401, code: "NO_TOKEN" } }),
    s("refuse-invalid-token", ["guard:authenticate:INVALID_TOKEN"], { token: "bad-signature", expect: { status: 401, code: "INVALID_TOKEN" } }),
    s("refuse-expired-token", ["guard:authenticate:TOKEN_EXPIRED"], { token: "expired", expect: { status: 401, code: "TOKEN_EXPIRED" } }),
    {
      name: "refuse-revoked-token",
      covers: ["guard:authenticate:TOKEN_REVOKED"],
      why: "POST /auth/logout blacklists the bearer token (in memory: the arms run without Redis); the same token is then refused",
      requests: [{ actor: me, method: "POST", path: "/api/v1/auth/logout", expect: { status: 200, code: "LOGOUT_SUCCESS" } }, { ...req(), actor: me, expect: { status: 401, code: "TOKEN_REVOKED" } }],
    },
    s("refuse-user-deleted", ["guard:authenticate:USER_NOT_FOUND"], { expect: { status: 401, code: "USER_NOT_FOUND" } }, { setup: [{ model: "User", where: { email: EMAIL[me] }, set: { isDeleted: true } }] }),
    s("refuse-user-inactive", ["guard:authenticate:USER_INACTIVE"], { expect: { status: 403, code: "USER_INACTIVE" } }, { setup: [{ model: "User", where: { email: EMAIL[me] }, set: { isActive: false } }] }),
    s("refuse-authenticate-fails", ["guard:authenticate:AUTH_ERROR"], { expect: { status: 500, code: "AUTH_ERROR" } }, {
      why: "the user lookup throws (a declared fault at User.findUnique, both arms): authenticate's catch-all answers 500 AUTH_ERROR, and nothing is written",
      fault: "User.findUnique",
    }),
    s("refuse-company-disabled", ["guard:writable-company:COMPANY_DISABLED"], { expect: { status: 403, code: "COMPANY_READ_ONLY", reason: "COMPANY_DISABLED" } }, { setup: [{ model: "Company", where: { name: "Hamar Homes" }, set: { isActive: false } }] }),
    s("refuse-company-deleted", ["guard:writable-company:COMPANY_NOT_FOUND"], { expect: { status: 403, code: "COMPANY_READ_ONLY", reason: "COMPANY_NOT_FOUND" } }, { setup: [{ model: "Company", where: { name: "Hamar Homes" }, set: { isDeleted: true } }] }),
    s("refuse-membership-expired", ["guard:writable-company:MEMBERSHIP_EXPIRED"], { expect: { status: 403, code: "COMPANY_READ_ONLY", reason: "MEMBERSHIP_EXPIRED" } }, { setup: [{ model: "CompanyMembership", where: { status: "ACTIVE" }, set: { endDate: "2020-01-01T00:00:00.000Z" } }] }),
    ...refused.map(([actor, role]) => s(`refuse-role-${role.toLowerCase().replace(/_/g, "-")}`, [`guard:role:${role}`], { actor, expect: { status: 403, code: "INSUFFICIENT_PERMISSIONS" } })),
    s("refuse-role-utility-admin", ["guard:role:UTILITY_ADMIN"], { actor: "utility", expect: { status: 403, code: "INSUFFICIENT_PERMISSIONS" } }, {
      why: "the fixture holds no UTILITY_ADMIN; one owner's role is set to it for this scenario on both arms and restored after",
      setup: [{ model: "User", where: { email: "mohamed.owner@hamarhomes.test" }, set: { role: "UTILITY_ADMIN" } }],
    }),
  ];
  out.push(
    s("refuse-pm-suspended", [], { expect: { status: 403, code: "MODULE_DISABLED" } }, {
      why: "pins guard:pm-write-gate:MODULE_DISABLED (bindings.ts): the Company does not hold pm",
      setup: [{ model: "Entitlement", where: { capability: "pm" }, set: { status: "suspended" } }],
    }),
  );
  if (mount === "manager") {
    out.push(
      s("refuse-manager-no-building", [], { actor: "managerB", expect: { status: 403, code: "MANAGER_NO_BUILDING" } }, {
        why: "pins guard:manager-scope:MANAGER_NO_BUILDING (bindings.ts): managerB's one assignment is made inactive",
        setup: [{ model: "StaffAssignment", where: { createdAt: "2026-11-18T07:52:25.837Z" }, set: { isActive: false } }],
      }),
      s("refuse-manager-building-not-found", [], { actor: "managerB", expect: { status: 404, code: "BUILDING_NOT_FOUND" } }, {
        why: "pins guard:manager-scope:BUILDING_NOT_FOUND (bindings.ts): managerB's one building is deleted",
        setup: [{ model: "Building", where: { name: "Bakara Plaza" }, set: { isDeleted: true } }],
      }),
    );
  }
  return out;
}

const files = [];
const write = (name, route, scenarios) => {
  const n = scenarios.reduce((k, s) => k + s.requests.length, 0);
  if (n > 90) throw new Error(`${name}: ${n} requests per arm`);
  const seen = new Set();
  for (const s of scenarios) { if (seen.has(s.name)) throw new Error(`${name}: scenario ${s.name} twice`); seen.add(s.name); }
  files.push([name, { lane: "p2-core-writes", route, actors, naturalKeys: KEYS, scenarios }]);
};

for (const mount of ["admin", "manager"]) {
  const A = mount === "admin";
  const me = mount;
  const I = `/api/v1/${mount}/financial/invoices`;
  const deleted = (n) => [{ ...INVOICE(n), set: { isDeleted: true } }];
  const get = (n) => ({ actor: me, method: "GET", path: `${I}/:invoiceId`, params: { invoiceId: INVOICE(n) }, expect: { status: 200 } });
  const list = (query = "") => ({ actor: me, method: "GET", path: `${I}${query}`, expect: { status: 200 } });
  const kpis = () => ({ actor: me, method: "GET", path: `${I}/kpis`, expect: { status: 200 } });
  const to = (method, suffix) => (n, body, expect, query = "") => ({ actor: me, method, path: `${I}/:invoiceId${suffix}${query}`, params: { invoiceId: INVOICE(n) }, ...(body === undefined ? {} : { body }), expect });
  const OUTSIDE = 78; // Bakara Plaza: not one of the manager's Buildings

  // ================================================================================== POST /:invoiceId/cancel (IV2)
  {
    const c = to("POST", "/cancel");
    const mine = A ? 63 : 88;
    const sc = [
      { name: "cancel-an-invoice", covers: ["handler:2xx"], why: "CANCELLED with balance 0 and its journal entry reversed, read back one by one, in both lists and in the KPIs; a scenario ends with the route itself, so it is then refused for want of a reason",
        requests: [c(mine, { reason: "  M02 wrong tenant " }, { status: 200 }), get(mine), list("?tab=cancelled"), list("?limit=100"), kpis(), c(mine, {}, { status: 400, code: "REASON_REQUIRED" })] },
      // On its own: it writes updatedAt again, so the first cancel's answers would name an instant no row holds any more (R4).
      { name: "cancel-a-cancelled-invoice", covers: [], why: "cancelled again answers 200 and reverses nothing more; the first cancel's own updatedAt is set to one instant on both arms", setup: [{ ...INVOICE(mine), set: { updatedAt: "2026-11-30T00:00:00.000Z" } }], requests: [c(mine, { reason: "again" }, { status: 200 })] },
    ];
    if (A) {
      sc.push(
        { name: "cancel-with-the-reason-in-the-query", covers: [], why: "no body: the reason is read from the query; a scenario ends with the route itself, so the cancelled Invoice is then refused for want of a reason",
          requests: [c(67, undefined, { status: 200 }, "?reason=M02%20query"), get(67), c(67, {}, { status: 400, code: "REASON_REQUIRED" })] },
        one("refuse-without-a-reason", [], c(76, {}, { status: 400, code: "REASON_REQUIRED" }), { why: "pins handler:reason-required-400 (bindings.ts)" }),
        one("refuse-a-blank-reason", [], c(76, { reason: "   " }, { status: 400, code: "REASON_REQUIRED" })),
        one("refuse-a-reason-that-is-no-text", [], c(76, { reason: 5 }, { status: 400, code: "REASON_REQUIRED" })),
        one("refuse-an-invoice-with-payments", [], c(46, { reason: "x" }, { status: 400 }), { why: "pins handler:has-payments-400 (bindings.ts): PARTIALLY_PAID; the transaction rolls back" }),
        one("refuse-a-paid-invoice", [], c(64, { reason: "x" }, { status: 400 })),
        one("refuse-a-deleted-invoice", [], c(78, { reason: "x" }, { status: 404 }), { why: "pins handler:not-found-404 (bindings.ts)", setup: deleted(78) }),
      );
    } else {
      sc.push(one("refuse-an-invoice-outside-scope", [], c(OUTSIDE, { reason: "x" }, { status: 403 }), { why: "pins handler:building-denied-403 (bindings.ts): an Invoice of Bakara Plaza" }));
    }
    sc.push(...guards(mount, () => c(76, { reason: "x" }, undefined)));
    write(`scenarios-${mount}-financial-invoices-cancel.json`, `POST ${I}/:invoiceId/cancel`, sc);
  }

  // ================================================================================== DELETE /:invoiceId (IV3)
  {
    const d = to("DELETE", "");
    const sc = [
      { name: "refuse-to-delete-an-invoice", covers: [], why: "pins handler:never-deletes-409 (bindings.ts): the Invoice stays, and stays listed",
        requests: [d(63, undefined, { status: 409, code: "INVOICE_DELETE_NOT_ALLOWED" }), get(63), d(63, undefined, { status: 409, code: "INVOICE_DELETE_NOT_ALLOWED" })] },
    ];
    if (A) {
      sc.push(
        one("refuse-to-delete-a-paid-invoice", [], d(64, undefined, { status: 409, code: "INVOICE_DELETE_NOT_ALLOWED" })),
        one("refuse-a-deleted-invoice", [], d(78, undefined, { status: 404 }), { why: "pins handler:not-found-404 (bindings.ts)", setup: deleted(78) }),
      );
    } else {
      sc.push(one("refuse-an-invoice-outside-scope", [], d(OUTSIDE, undefined, { status: 403 }), { why: "pins handler:building-denied-403 (bindings.ts): an Invoice of Bakara Plaza" }));
    }
    sc.push(...guards(mount, () => d(76, undefined, undefined)));
    write(`scenarios-${mount}-financial-invoices-delete.json`, `DELETE ${I}/:invoiceId`, sc);
  }

  // ================================================================================== POST /:invoiceId/send-reminder (IV1)
  {
    const s = to("POST", "/send-reminder");
    const valid = { channels: ["sms"], attachPdf: false };
    const sc = [
      one("remind-with-no-channel-configured", [], s(A ? 63 : 88, { channels: ["sms", "whatsapp", "email"], attachPdf: false }, { status: 422 }), { why: "pins handler:every-channel-failed-422 (bindings.ts): each channel's own error, and the InvoiceReminder is written all the same" }),
    ];
    if (A) {
      sc.push(
        one("remind-with-its-own-words", [], s(67, { ...valid, toPhone: "+252615000001", messages: { sms: "Hi {tenantName}, {invoiceNumber} is {amount}" } }, { status: 422 }), { why: "the templates are rendered and kept on the InvoiceReminder" }),
        one("refuse-a-paid-invoice", [], s(64, valid, { status: 400 }), { why: "pins handler:paid-or-cancelled-400 (bindings.ts)" }),
        one("refuse-a-cancelled-invoice", [], s(78, valid, { status: 400 }), { setup: [{ ...INVOICE(78), set: { status: "CANCELLED" } }] }),
        one("refuse-a-deleted-invoice", [], s(78, valid, { status: 404 }), { why: "pins handler:not-found-404 (bindings.ts)", setup: deleted(78) }),
        one("refuse-channels-empty", [], s(76, { channels: [] }, { status: 400 }), { why: "pins validation:channels:too-short (bindings.ts)" }),
        one("refuse-an-unknown-channel", [], s(76, { channels: ["pigeon"] }, { status: 400 })),
        one("refuse-a-bad-e-mail", [], s(76, { ...valid, toEmail: "not-an-address" }, { status: 400 })),
        one("refuse-body-not-an-object", ["validation:body:not-an-object"], s(76, ["x"], { status: 400 })),
        one("refuse-channels-missing", ["validation:channels:missing"], s(76, { attachPdf: false }, { status: 400 })),
        one("refuse-toPhone-too-short", ["validation:toPhone:too-short"], s(76, { ...valid, toPhone: "1" }, { status: 400 })),
        ...["channels", "toPhone", "toEmail", "attachPdf", "pdf", "messages"].map((f) => one(`refuse-${f}-wrong-type`, [`validation:${f}:wrong-type`], s(76, { ...valid, [f]: 5 }, { status: 400 }))),
      );
    }
    sc.push(...guards(mount, () => s(76, valid, undefined)));
    write(`scenarios-${mount}-financial-invoices-send-reminder.json`, `POST ${I}/:invoiceId/send-reminder`, sc);
  }
}

for (const [name, body] of files) fs.writeFileSync(`${DIR}/${name}`, JSON.stringify(body, null, 2) + "\n");
process.stderr.write(`wrote ${files.length} scenario files\n`);
