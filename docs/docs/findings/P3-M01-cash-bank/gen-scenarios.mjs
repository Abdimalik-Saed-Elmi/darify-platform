// Generates the #205 (P3 M01) write-comparator scenario files: the nine Cash & Bank writes of the /financial router
// (/accounts 4, /payment-methods 3, /bank-deposits 2) on the admin and the manager mount - eighteen PRESERVED files
// (both arms must answer alike) and two -ruled.json files (owner ruling 8: a deleted payment method's name is reusable).
// Run from apps/api:
//   node ../../docs/docs/findings/P3-M01-cash-bank/gen-scenarios.mjs
//
// The fixture (sukaan_b23_test, one Company "Hamar Homes"): four Cash & Bank Accounts, all with an openingDate of
// 2026-07-28 - Salaam Bank (SALAAM, BANK), Premier Bank (PREMIER, BANK), Cash box (CASH, CASH), EVC Plus (EVC,
// MOBILE_MONEY); three payment methods (Cash, EVC Plus, Bank transfer); three Transfers (DEP-0001 2026-08-20,
// DEP-0002 2026-09-20, DEP-0003 2026-10-20); Books Start Date 2026-08-01. The lane adds two accounts with no Opening
// Balance, "M01 Legacy A" and "M01 Legacy M" (prep-fixture.cjs). The arms' clock is frozen at 2026-12-01T12:00Z.
//
// PROOF DEPTH (owner ruling 10, batch 2): the admin file carries the validation matrix and every handler refusal; the
// manager file its whole guard chain (requireManagerScope included), one success, and what bindings.ts pins by name.
//
// What no preserved scenario sends (bindings.ts says where each is held instead):
//   - a Transfer between two real accounts: its body names them by id, and a row has a different id on each arm;
//   - a live payment method's name again: P2002, 500 on both arms (run.ts R1);
//   - a deleted payment method's name again (ruling 8): 500 on MongoDB, 2xx on PostgreSQL - the -ruled.json files.
import fs from "node:fs";

const DIR = "scripts/p2/write-comparator";
const actors = JSON.parse(fs.readFileSync(`${DIR}/scenarios-manager-facilities-put.json`, "utf8")).actors;
const NOT_A_ROW = "665f0000000000000000c0de"; // a well-formed ObjectId hex that names no row on either arm
const NOT_A_ROW_2 = "665f0000000000000000c0df";
const EMAIL = { admin: "ahmed@gmail.com", manager: "hassan.manager@hamarhomes.test" };
const ACCOUNT = (name) => ({ model: "Account", where: { name } });
const METHOD = (name) => ({ model: "PaymentMethod", where: { name } });
const DEPOSIT = (referenceNumber) => ({ model: "BankDeposit", where: { referenceNumber } });
const KEYS = {
  Account: ["name"],
  AccountTransaction: ["accountId", "referenceType", "referenceId", "type"],
  PaymentMethod: ["name"],
  BankDeposit: ["referenceNumber"],
  LedgerAccount: ["uniqueKey"],
  JournalEntry: ["sourceType", "sourceId", "reversalOfId"],
  JournalLine: ["journalEntryId", "position"],
  BooksSettings: ["companyId"],
};

const one = (name, covers, request, more = {}) => ({ name, covers, ...more, requests: [request] });

/** Each mount's chain: authenticate, requireWritableCompany, the role check; the manager's adds requireManagerScope. */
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

/**
 * The derived validation tags, one scenario each: `fields` is [field, required, kind], kind "str" (min length 1:
 * too-short is ""), "stro" (a string with no minimum), "num" (z.coerce.number: wrong-type is an object, NaN), "date"
 * (z.coerce.date: an object is an Invalid Date), "enum", "bool". `emptyDeleted`: a schema whose fields are all optional
 * reads an array body as an EMPTY body (sanitizeAll spreads it into an object of its indexes), so validation passes and
 * the handler goes on. Sent to a row the setup marks deleted, it answers the handler's 404 - not the 400 the tag reads -
 * and writes nothing. (On a live row it answers 200 with a fresh updatedAt that no row delta holds: a clock R4 cannot
 * mask, measured in the shakeout.)
 */
function validation(make, valid, fields, emptyDeleted) {
  const out = [
    emptyDeleted
      ? one("an-array-body-is-read-as-an-empty-body", [], make(["x"], { status: 404 }), { why: "pins validation:body:not-an-object (bindings.ts): every field is optional, so the array is read as {} and the handler goes on to its not-found 404, never the 400", setup: [emptyDeleted] })
      : one("refuse-body-not-an-object", ["validation:body:not-an-object"], make(["x"], { status: 400 })),
  ];
  for (const [f, required, kind] of fields) {
    const wrong = kind === "num" || kind === "date" ? {} : 5;
    out.push(one(`refuse-${f}-wrong-type`, [`validation:${f}:wrong-type`], make({ ...valid, [f]: wrong }, { status: 400 })));
    if (required) {
      const body = { ...valid };
      delete body[f];
      out.push(one(`refuse-${f}-missing`, [`validation:${f}:missing`], make(body, { status: 400 })));
    }
    if (kind === "str") out.push(one(`refuse-${f}-too-short`, [`validation:${f}:too-short`], make({ ...valid, [f]: "" }, { status: 400 })));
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
  const F = `/api/v1/${mount}/financial`;
  const tag = A ? "A" : "M";
  const getAccount = (name) => ({ actor: me, method: "GET", path: `${F}/accounts/:accountId`, params: { accountId: ACCOUNT(name) }, expect: { status: 200 } });
  const listAccounts = () => ({ actor: me, method: "GET", path: `${F}/accounts`, expect: { status: 200 } });
  const listMethods = () => ({ actor: me, method: "GET", path: `${F}/payment-methods`, expect: { status: 200 } });
  const listDeposits = () => ({ actor: me, method: "GET", path: `${F}/bank-deposits`, expect: { status: 200 } });
  const makeMethod = (name) => ({ actor: me, method: "POST", path: `${F}/payment-methods`, body: { name }, expect: { status: 201 } });
  const dropMethod = (name) => ({ actor: me, method: "DELETE", path: `${F}/payment-methods/:methodId`, params: { methodId: METHOD(name) }, expect: { status: 200 } });

  // ================================================================================== POST /accounts (CB1)
  {
    const r = (body, expect) => ({ actor: me, method: "POST", path: `${F}/accounts`, body, expect });
    const valid = { name: `M01 Refused ${tag}`, openingBalance: 10, openingDate: "2026-09-01" };
    const sc = [
      { name: "open-an-account", covers: ["handler:2xx"], why: "a bank account with an Opening Balance after the Books Start Date: the Account, its first movement, its Ledger Account and the Opening Balance journal entry, read back; then its code again is refused",
        requests: [r({ name: `M01 Savings ${tag}`, code: `M01-SAV-${tag}`, type: "BANK", bankName: "Salaam Bank", accountNumber: "0011-77", description: "savings", openingBalance: 5000.25, openingDate: "2026-09-01" }, { status: 201 }),
          getAccount(`M01 Savings ${tag}`), listAccounts(), r({ ...valid, name: `M01 Twin ${tag}`, code: `M01-SAV-${tag}` }, { status: 409 })] },
    ];
    if (A) {
      sc.push(
        one("open-before-the-books-start", ["handler:2xx"], r({ name: "M01 Early", type: "CASH", openingBalance: 700, openingDate: "2026-07-15" }, { status: 201 }), { why: "an opening date before the Books Start Date (2026-08-01): the Opening Balance is part of the books' Opening Balances" }),
        one("open-with-nothing", ["handler:2xx"], r({ name: "M01 Petty", type: "CASH", openingBalance: 0, openingDate: "2026-11-30" }, { status: 201 }), { why: "an Opening Balance of 0, no code" }),
        one("open-numbers-as-strings", ["handler:2xx"], r({ name: "M01 Wallet", type: "MOBILE_MONEY", openingBalance: "12.5", openingDate: "2026-10-01T00:00:00.000Z" }, { status: 201 }), { why: "z.coerce: a string amount and an ISO instant are stored as a number and a date on both arms" }),
        one("open-sub-cent", ["handler:2xx"], r({ name: "M01 Subcent", openingBalance: 0.015, openingDate: "2026-10-02" }, { status: 201 }), { why: "loose money input stays as it is in Phase 3 (batch 1 ruling 4); no type: BANK by default" }),
        one("open-inactive", ["handler:2xx"], r({ name: "M01 Dormant", type: "BANK", isActive: false, openingBalance: 1, openingDate: "2026-10-03" }, { status: 201 })),
        one("open-on-the-day-after-today", ["handler:2xx"], r({ name: "M01 Tomorrow", type: "CASH", openingBalance: 3, openingDate: "2026-12-02" }, { status: 201 }), { why: "a day of slack for a date picked in the Company's timezone: 2026-12-02 against the frozen 2026-12-01T12:00Z" }),
        one("refuse-code-of-a-live-account", [], r({ ...valid, code: "SALAAM" }, { status: 409 }), { why: "pins handler:duplicate-code-409 (bindings.ts)" }),
        one("refuse-code-of-a-live-account-padded", [], r({ ...valid, code: "  SALAAM " }, { status: 409 }), { why: "the code is trimmed before the check" }),
        one("refuse-opening-date-in-the-future", [], r({ ...valid, openingDate: "2026-12-05" }, { status: 400 }), { why: "pins handler:rule-400 (bindings.ts): the rule refuses inside the transaction, which rolls back - no Account is left" }),
        one("refuse-negative-opening-balance", [], r({ ...valid, openingBalance: -1 }, { status: 400 })),
        one("refuse-type-unknown", [], r({ ...valid, type: "SAVINGS" }, { status: 400 })),
        ...validation(r, valid, [["name", true, "str"], ["code", false, "stro"], ["type", false, "enum"], ["bankName", false, "stro"], ["accountNumber", false, "stro"], ["description", false, "stro"], ["isActive", false, "bool"], ["openingBalance", true, "num"], ["openingDate", true, "date"]]),
      );
    }
    sc.push(...guards(mount, () => r(valid, undefined)));
    write(`scenarios-${mount}-financial-accounts-post.json`, `POST ${F}/accounts`, sc);
  }

  // ================================================================================== PUT /accounts/:accountId (CB2)
  {
    const p = (name, body, expect) => ({ actor: me, method: "PUT", path: `${F}/accounts/:accountId`, params: { accountId: ACCOUNT(name) }, body, expect });
    const sc = [
      { name: "edit-an-account", covers: ["handler:2xx"], why: "bank details edited, read back; the balance is untouched", requests: [p(A ? "Cash box" : "EVC Plus", { description: `till ${tag}`, accountNumber: `T-${tag}` }, { status: 200 }), getAccount(A ? "Cash box" : "EVC Plus"), p(A ? "Cash box" : "EVC Plus", { isActive: "no" }, { status: 400 })] },
    ];
    if (A) {
      sc.push(
        one("rename-and-recode", ["handler:2xx"], p("EVC Plus", { name: "EVC Plus Main", code: "EVC2" }, { status: 200 })),
        one("deactivate", ["handler:2xx"], p("Premier Bank", { isActive: false }, { status: 200 })),
        one("keep-its-own-code", ["handler:2xx"], p("Salaam Bank", { code: "SALAAM", bankName: "Salaam Somali Bank" }, { status: 200 }), { why: "its own code is not a duplicate (the check excludes the account itself)" }),
        one("balance-is-never-edited", ["handler:2xx"], p("M01 Legacy M", { balance: 999999, openingBalance: 1, openingDate: "2020-01-01" }, { status: 200 }), { why: "accountUpdateSchema has no money field: the three are stripped, and only updatedAt moves - even on an account with no Opening Balance. A row no earlier 2xx scenario of this file wrote: a modified row's starting state is compared, and an earlier write leaves each arm its own updatedAt" }),
        one("refuse-code-of-another-account", [], p("Cash box", { code: "SALAAM" }, { status: 409 }), { why: "pins handler:duplicate-code-409 (bindings.ts)" }),
        one("refuse-a-deleted-account", [], p("Premier Bank", { description: "x" }, { status: 404 }), { why: "pins handler:not-found-404 (bindings.ts)", setup: [{ model: "Account", where: { name: "Premier Bank" }, set: { isDeleted: true } }] }),
        one("refuse-type-unknown", [], p("Cash box", { type: "SAVINGS" }, { status: 400 })),
        ...validation((body, expect) => p("Cash box", body, expect), {}, [["name", false, "str"], ["code", false, "stro"], ["type", false, "enum"], ["bankName", false, "stro"], ["accountNumber", false, "stro"], ["description", false, "stro"], ["isActive", false, "bool"]], { model: "Account", where: { name: "Cash box" }, set: { isDeleted: true } }),
      );
    }
    sc.push(...guards(mount, () => p("Cash box", { description: "refused" }, undefined)));
    write(`scenarios-${mount}-financial-accounts-put.json`, `PUT ${F}/accounts/:accountId`, sc);
  }

  // ================================================================================== POST /accounts/:accountId/opening-balance (CB3)
  {
    const o = (name, body, expect) => ({ actor: me, method: "POST", path: `${F}/accounts/:accountId/opening-balance`, params: { accountId: ACCOUNT(name) }, body, expect });
    const legacy = `M01 Legacy ${tag}`;
    const sc = [
      { name: "set-the-opening-balance", covers: ["handler:2xx"], why: "an account with no Opening Balance and one movement (250 on 2026-09-10): the Opening Balance of 100.1 on 2026-09-01 moves the balance, re-bases the movement and posts; read back; then set again, refused",
        requests: [o(legacy, { openingBalance: 100.1, openingDate: "2026-09-01" }, { status: 200 }), getAccount(legacy), o(legacy, { openingBalance: 5, openingDate: "2026-09-01" }, { status: 400 })] },
    ];
    if (A) {
      sc.push(
        one("refuse-opening-balance-already-set", [], o("Salaam Bank", { openingBalance: 1, openingDate: "2026-07-01" }, { status: 400 }), { why: "pins handler:rule-400 (bindings.ts): every fixture account has its Opening Balance" }),
        one("refuse-date-after-the-first-movement", [], o("M01 Legacy M", { openingBalance: 1, openingDate: "2026-09-20" }, { status: 400 }), { why: "the Opening Balance must come first: 2026-09-20 is after the movement of 2026-09-10" }),
        one("refuse-opening-date-in-the-future", [], o("M01 Legacy M", { openingBalance: 1, openingDate: "2026-12-05" }, { status: 400 })),
        one("refuse-a-deleted-account", [], o("M01 Legacy M", { openingBalance: 1, openingDate: "2026-09-01" }, { status: 404 }), { why: "pins handler:not-found-404 (bindings.ts)", setup: [{ model: "Account", where: { name: "M01 Legacy M" }, set: { isDeleted: true } }] }),
        one("refuse-negative-opening-balance", [], o("M01 Legacy M", { openingBalance: -5, openingDate: "2026-09-01" }, { status: 400 })),
        ...validation((body, expect) => o("M01 Legacy M", body, expect), { openingBalance: 1, openingDate: "2026-09-01" }, [["openingBalance", true, "num"], ["openingDate", true, "date"]]),
      );
    }
    sc.push(...guards(mount, () => o(legacy, { openingBalance: 1, openingDate: "2026-09-01" }, undefined)));
    write(`scenarios-${mount}-financial-accounts-opening-balance.json`, `POST ${F}/accounts/:accountId/opening-balance`, sc);
  }

  // ================================================================================== DELETE /accounts/:accountId (CB4)
  {
    const d = (name, expect) => ({ actor: me, method: "DELETE", path: `${F}/accounts/:accountId`, params: { accountId: ACCOUNT(name) }, expect });
    const sc = [
      { name: "delete-an-account", covers: ["handler:2xx"], why: "soft: isDeleted and isActive false, its movements and journal kept; gone from the list; deleted again, 404",
        requests: [d(A ? "Premier Bank" : "EVC Plus", { status: 200 }), listAccounts(), d(A ? "Premier Bank" : "EVC Plus", { status: 404 })] },
      one("refuse-a-deleted-account", [], d("Cash box", { status: 404 }), { why: "pins handler:not-found-404 (bindings.ts)", setup: [{ model: "Account", where: { name: "Cash box" }, set: { isDeleted: true } }] }),
    ];
    if (A) {
      sc.push(
        one("refuse-an-association-books-account", [], d("Salaam Bank", { status: 404 }), {
          why: "an account on an association's Book: the assoc Module is not released on either arm (ENABLED_MODULES), so the account is not visible and the answer is 404 - before the ASSOCIATION_ACCOUNT_NOT_DELETABLE check",
          setup: [{ model: "Account", where: { name: "Salaam Bank" }, set: { bookRef: "assoc:6afd5935cb73743928a01de2" } }] }),
        one("delete-an-account-with-transfers", ["handler:2xx"], d("Salaam Bank", { status: 200 }), { why: "an account Transfers point at is deleted all the same; nothing else moves" }),
      );
    }
    sc.push(...guards(mount, () => d("Cash box", undefined)));
    write(`scenarios-${mount}-financial-accounts-delete.json`, `DELETE ${F}/accounts/:accountId`, sc);
  }

  // ================================================================================== POST /payment-methods (CB5)
  {
    const r = (body, expect) => ({ actor: me, method: "POST", path: `${F}/payment-methods`, body, expect });
    const valid = { name: `M01 Refused ${tag}` };
    const sc = [
      { name: "add-a-method", covers: ["handler:2xx"], requests: [r({ name: `M01 Zaad ${tag}`, description: "Telesom Zaad" }, { status: 201 }), listMethods(), r({ name: 7 }, { status: 400 })] },
    ];
    if (A) {
      sc.push(
        one("add-an-inactive-method", ["handler:2xx"], r({ name: "M01 Cheque", isActive: false }, { status: 201 })),
        one("add-a-name-differing-in-case", ["handler:2xx"], r({ name: "cash" }, { status: 201 }), { why: "\"cash\" beside the fixture's \"Cash\": both unique indexes compare names exactly" }),
        ...validation(r, valid, [["name", true, "str"], ["description", false, "stro"], ["isActive", false, "bool"]]),
      );
    }
    sc.push(...guards(mount, () => r(valid, undefined)));
    write(`scenarios-${mount}-financial-payment-methods-post.json`, `POST ${F}/payment-methods`, sc);
    if (A) {
      write(`scenarios-${mount}-financial-payment-methods-post-ruled.json`, `POST ${F}/payment-methods`, [
        { name: "ruling-8-reuse-a-deleted-methods-name", covers: [],
          why: "OWNER RULING 8 (batch 2, approved 17 Dec, RUN.md): a deleted payment method's name is reusable. MongoDB: PaymentMethod_companyId_name_key is a full unique index, so the insert hits P2002 and createPaymentMethod's catch-all answers 500. PostgreSQL: payment_method_company_id_name_live_key is partial (is_deleted = false), the method is created, 201",
          requests: [makeMethod("M01 Gone"), dropMethod("M01 Gone"), r({ name: "M01 Gone" }, { status: 500 })] },
      ]);
    }
  }

  // ================================================================================== PUT /payment-methods/:methodId (CB6)
  {
    const p = (name, body, expect) => ({ actor: me, method: "PUT", path: `${F}/payment-methods/:methodId`, params: { methodId: METHOD(name) }, body, expect });
    const sc = [
      { name: "edit-a-method", covers: ["handler:2xx"], requests: [p("EVC Plus", { description: `Hormuud EVC ${tag}`, isActive: false }, { status: 200 }), listMethods(), p("EVC Plus", { isActive: "no" }, { status: 400 })] },
    ];
    if (A) {
      sc.push(
        one("rename-a-method", ["handler:2xx"], p("Bank transfer", { name: "Bank Transfer (Salaam)" }, { status: 200 })),
        one("keep-its-own-name", ["handler:2xx"], p("Cash", { name: "Cash" }, { status: 200 })),
        { name: "refuse-a-deleted-method", covers: [], why: "pins handler:not-found-404 (bindings.ts)", requests: [makeMethod("M01 Gone"), dropMethod("M01 Gone"), p("M01 Gone", { description: "x" }, { status: 404 })] },
        ...validation((body, expect) => p("Cash", body, expect), {}, [["name", false, "str"], ["description", false, "stro"], ["isActive", false, "bool"]], { model: "PaymentMethod", where: { name: "Cash" }, set: { isDeleted: true } }),
      );
    }
    sc.push(...guards(mount, () => p("Cash", { description: "refused" }, undefined)));
    write(`scenarios-${mount}-financial-payment-methods-put.json`, `PUT ${F}/payment-methods/:methodId`, sc);
    if (A) {
      write(`scenarios-${mount}-financial-payment-methods-put-ruled.json`, `PUT ${F}/payment-methods/:methodId`, [
        { name: "ruling-8-rename-to-a-deleted-methods-name", covers: [],
          why: "OWNER RULING 8 (batch 2, approved 17 Dec, RUN.md): a deleted payment method's name is reusable. MongoDB: the full unique index refuses the rename (P2002) and updatePaymentMethod's catch-all answers 500. PostgreSQL: the partial live index allows it, 200",
          requests: [makeMethod("M01 Keep"), makeMethod("M01 Gone"), dropMethod("M01 Gone"), p("M01 Keep", { name: "M01 Gone" }, { status: 500 })] },
      ]);
    }
  }

  // ================================================================================== DELETE /payment-methods/:methodId (CB7)
  {
    const d = (name, expect) => ({ actor: me, method: "DELETE", path: `${F}/payment-methods/:methodId`, params: { methodId: METHOD(name) }, expect });
    const sc = [
      { name: "delete-a-method", covers: ["handler:2xx"], requests: [d(A ? "EVC Plus" : "Bank transfer", { status: 200 }), listMethods(), d(A ? "EVC Plus" : "Bank transfer", { status: 404 })] },
    ];
    if (A) sc.push(one("refuse-a-deleted-method", [], d("EVC Plus", { status: 404 }), { why: "pins handler:not-found-404 (bindings.ts): deleted by the scenario before" }));
    sc.push(...guards(mount, () => d("Cash", undefined)));
    write(`scenarios-${mount}-financial-payment-methods-delete.json`, `DELETE ${F}/payment-methods/:methodId`, sc);
  }

  // ================================================================================== POST /bank-deposits (CB8)
  {
    const r = (body, expect) => ({ actor: me, method: "POST", path: `${F}/bank-deposits`, body, expect });
    const valid = { amount: 10, depositedAt: "2026-11-01", fromAccountId: NOT_A_ROW_2, toAccountId: NOT_A_ROW, referenceNumber: `M01-R-${tag}` };
    const sc = [];
    if (A) {
      sc.push(
        one("refuse-the-same-account-twice", [], r({ ...valid, fromAccountId: NOT_A_ROW }, { status: 400 }), { why: "pins handler:same-account-400 (bindings.ts): refused before any read" }),
        one("refuse-a-destination-that-is-no-account", [], r(valid, { status: 400 }), { why: "pins handler:destination-not-found-400 (bindings.ts)" }),
        one("refuse-amount-zero", [], r({ ...valid, amount: 0 }, { status: 400 })),
        one("refuse-amount-negative", [], r({ ...valid, amount: -10 }, { status: 400 })),
        ...validation(r, valid, [["amount", true, "num"], ["depositedAt", true, "date"], ["fromAccountId", true, "str"], ["toAccountId", true, "str"], ["referenceNumber", false, "stro"], ["notes", false, "stro"]]),
      );
    }
    sc.push(...guards(mount, () => r(valid, undefined)));
    write(`scenarios-${mount}-financial-bank-deposits-post.json`, `POST ${F}/bank-deposits`, sc);
  }

  // ================================================================================== DELETE /bank-deposits/:depositId (CB9)
  {
    const d = (ref, expect) => ({ actor: me, method: "DELETE", path: `${F}/bank-deposits/:depositId`, params: { depositId: DEPOSIT(ref) }, expect });
    const sc = [
      { name: "delete-a-transfer", covers: ["handler:2xx"], why: "both accounts reversed, the journal entry reversed (dated the frozen today), the Transfer retired; gone from the list",
        requests: [d(A ? "DEP-0003" : "DEP-0002", { status: 200 }), listDeposits(), listAccounts(), d(A ? "DEP-0003" : "DEP-0002", { status: 404 })] },
    ];
    if (A) {
      sc.push(
        one("refuse-a-deleted-transfer", [], d("DEP-0003", { status: 404 }), { why: "pins handler:not-found-404 (bindings.ts): deleted by the scenario before" }),
        one("refuse-a-transfer-before-the-books-start", [], d("DEP-0001", { status: 400 }), {
          why: "pins handler:rule-400 (bindings.ts): a Transfer dated before the Books Start Date cannot be reversed; the transaction rolls back",
          setup: [{ model: "BankDeposit", where: { referenceNumber: "DEP-0001" }, set: { depositedAt: "2026-07-20T00:00:00.000Z" } }] }),
      );
    }
    sc.push(...guards(mount, () => d("DEP-0001", undefined)));
    write(`scenarios-${mount}-financial-bank-deposits-delete.json`, `DELETE ${F}/bank-deposits/:depositId`, sc);
  }
}

for (const [name, body] of files) fs.writeFileSync(`${DIR}/${name}`, JSON.stringify(body, null, 2) + "\n");
process.stderr.write(`wrote ${files.length} scenario files\n`);
