// Generates the #110 write-comparator scenario files. Run from apps/api: node C:/dev/w110-scratch/gen-scenarios.mjs
import fs from "node:fs";

const DIR = "scripts/p2/write-comparator";
const base = JSON.parse(fs.readFileSync(`${DIR}/scenarios-admin-unit-types-put.json`, "utf8"));
const actors = base.actors;
const A = "/api/v1/admin";
const B = (name) => ({ model: "Building", where: { name } });
const ADMIN_EMAIL = "ahmed@gmail.com";
const on = (cap, status) => ({ model: "Entitlement", where: { capability: cap }, set: { status } });
const NONE = "000000000000000000000000";

function guards(route, path, params, body, setup) {
  const req = (extra = {}) => ({ actor: "admin", method: route.split(" ")[0], path, params, body, ...extra });
  const s = (name, covers, request, more = {}) => ({ name, covers, ...more, requests: [request] });
  const withSetup = (more = {}) => (setup ? { ...more, setup: [...setup, ...(more.setup ?? [])] } : more);
  return [
    s("refuse-no-token", ["guard:authenticate:NO_TOKEN"], { ...req(), actor: null, expect: { status: 401, code: "NO_TOKEN" } }),
    s("refuse-invalid-token", ["guard:authenticate:INVALID_TOKEN"], { ...req(), token: "bad-signature", expect: { status: 401, code: "INVALID_TOKEN" } }),
    s("refuse-expired-token", ["guard:authenticate:TOKEN_EXPIRED"], { ...req(), token: "expired", expect: { status: 401, code: "TOKEN_EXPIRED" } }),
    {
      name: "refuse-revoked-token",
      covers: ["guard:authenticate:TOKEN_REVOKED"],
      why: "POST /auth/logout blacklists the bearer token (in memory on both arms); the same token is then refused",
      requests: [{ actor: "admin", method: "POST", path: "/api/v1/auth/logout", expect: { status: 200, code: "LOGOUT_SUCCESS" } }, { ...req(), expect: { status: 401, code: "TOKEN_REVOKED" } }],
    },
    s("refuse-user-deleted", ["guard:authenticate:USER_NOT_FOUND"], { ...req(), expect: { status: 401, code: "USER_NOT_FOUND" } }, { setup: [{ model: "User", where: { email: ADMIN_EMAIL }, set: { isDeleted: true } }] }),
    s("refuse-user-inactive", ["guard:authenticate:USER_INACTIVE"], { ...req(), expect: { status: 403, code: "USER_INACTIVE" } }, { setup: [{ model: "User", where: { email: ADMIN_EMAIL }, set: { isActive: false } }] }),
    s("refuse-authenticate-fails", ["guard:authenticate:AUTH_ERROR"], { ...req(), expect: { status: 500, code: "AUTH_ERROR" } }, { why: "the user lookup throws (a declared fault at User.findUnique, both arms): authenticate's catch-all answers 500 AUTH_ERROR, and nothing is written", fault: "User.findUnique" }),
    s("refuse-company-disabled", ["guard:writable-company:COMPANY_DISABLED"], { ...req(), expect: { status: 403, code: "COMPANY_READ_ONLY", reason: "COMPANY_DISABLED" } }, { setup: [{ model: "Company", where: { name: "Hamar Homes" }, set: { isActive: false } }] }),
    s("refuse-company-deleted", ["guard:writable-company:COMPANY_NOT_FOUND"], { ...req(), expect: { status: 403, code: "COMPANY_READ_ONLY", reason: "COMPANY_NOT_FOUND" } }, { setup: [{ model: "Company", where: { name: "Hamar Homes" }, set: { isDeleted: true } }] }),
    s("refuse-membership-expired", ["guard:writable-company:MEMBERSHIP_EXPIRED"], { ...req(), expect: { status: 403, code: "COMPANY_READ_ONLY", reason: "MEMBERSHIP_EXPIRED" } }, {
      why: "the harness clock is frozen at 2026-12-01T12:00:00Z on both arms (freeze-clock.cjs); an endDate in 2020 is expired against it",
      setup: [{ model: "CompanyMembership", where: { status: "ACTIVE" }, set: { endDate: "2020-01-01T00:00:00.000Z" } }],
    }),
    s("refuse-role-global-admin", ["guard:role:GLOBAL_ADMIN"], { ...req(), actor: "global", expect: { status: 403, code: "INSUFFICIENT_PERMISSIONS" } }),
    s("refuse-role-manager", ["guard:role:MANAGER"], { ...req(), actor: "manager", expect: { status: 403, code: "INSUFFICIENT_PERMISSIONS" } }),
    s("refuse-role-property-owner", ["guard:role:PROPERTY_OWNER"], { ...req(), actor: "owner", expect: { status: 403, code: "INSUFFICIENT_PERMISSIONS" } }),
    s("refuse-role-tenant", ["guard:role:TENANT"], { ...req(), actor: "tenant", expect: { status: 403, code: "INSUFFICIENT_PERMISSIONS" } }),
    s("refuse-role-utility-admin", ["guard:role:UTILITY_ADMIN"], { ...req(), actor: "utility", expect: { status: 403, code: "INSUFFICIENT_PERMISSIONS" } }, {
      why: "the fixture holds no UTILITY_ADMIN; one owner's role is set to it for this scenario on both arms and restored after",
      setup: [{ model: "User", where: { email: "mohamed.owner@hamarhomes.test" }, set: { role: "UTILITY_ADMIN" } }],
    }),
  ].map((x) => (x.name.startsWith("refuse-") && setup && !x.setup?.some((e) => e.model === "Entitlement") ? x : x));
}

const AUDIT_KEY = ["entityType", "entityId", "action"];
const files = [];

// ---------------------------------------------------------------- pm owner
{
  const route = `POST ${A}/pm/buildings/:buildingId/attachment/owner`;
  const path = `${A}/pm/buildings/:buildingId/attachment/owner`;
  const r = (bld, body, expect, extra = {}) => ({ actor: "admin", method: "POST", path, params: { buildingId: B(bld) }, body, expect, ...extra });
  const one = (name, covers, request, more = {}) => ({ name, covers, ...more, requests: [request] });
  const sc = [
    one("change-to-the-company-itself", ["handler:2xx"], r("Hodan Towers", { effectiveFrom: "2026-11-01", companyOwnsIt: true }, { status: 200 }), {
      why: "Hodan Towers' owner on record (Abdirahman, from 2026-07-01) is closed on 2026-11-01 and the company's own Person (the fixture's, so none is created) opens the next period; one PmBuildingOwner updated, one inserted, one AuditLog",
    }),
    one("refuse-owner-unchanged", [], r("Hodan Towers", { effectiveFrom: "2026-11-15", companyOwnsIt: true }, { status: 409 }), { why: "the company already owns it since the previous scenario" }),
    one("refuse-owner-required", [], r("Hodan Towers", { effectiveFrom: "2026-11-20" }, { status: 409, code: "OWNER_REQUIRED" })),
    one("refuse-owner-ambiguous", [], r("Hodan Towers", { effectiveFrom: "2026-11-20", ownerPersonId: NONE, companyOwnsIt: true }, { status: 409, code: "OWNER_AMBIGUOUS" }), {
      why: "a Person AND the company at once is refused before either is looked up, so the id names nothing on either arm",
    }),
    one("refuse-back-dated", [], r("Afgooye Homes", { effectiveFrom: "2026-11-01", companyOwnsIt: true }, { status: 409 }), { why: "Afgooye Homes' owner on record took it on 2026-11-22; a change from before that day is refused" }),
    one("refuse-not-in-property-management", [], r("Waberi Heights", { effectiveFrom: "2026-11-20", companyOwnsIt: true }, { status: 409 }), { why: "Waberi Heights has no pm period" }),
    one("refuse-pm-suspended-before-validation", [], r("Hodan Towers", { effectiveFrom: 5 }, { status: 403, code: "MODULE_DISABLED" }), {
      why: "the pm write gate (requirePmForWrites) refuses a write while the Company does not hold pm, before the body is read",
      setup: [on("pm", "suspended")],
    }),
    one("refuse-role-before-validation", [], { ...r("Hodan Towers", { effectiveFrom: 5 }, { status: 403, code: "INSUFFICIENT_PERMISSIONS" }), actor: "tenant" }),
    one("refuse-effectiveFrom-missing", ["validation:effectiveFrom:missing"], r("Hodan Towers", { companyOwnsIt: true }, { status: 400 })),
    one("refuse-effectiveFrom-not-a-string", ["validation:effectiveFrom:wrong-type"], r("Hodan Towers", { effectiveFrom: 20261120, companyOwnsIt: true }, { status: 400 })),
    one("refuse-ownerPersonId-not-a-string", ["validation:ownerPersonId:wrong-type"], r("Hodan Towers", { effectiveFrom: "2026-11-20", ownerPersonId: 5 }, { status: 400 })),
    one("refuse-companyOwnsIt-not-true", ["validation:companyOwnsIt:wrong-type"], r("Hodan Towers", { effectiveFrom: "2026-11-20", companyOwnsIt: 1 }, { status: 400 })),
    one("refuse-body-not-an-object", ["validation:body:not-an-object"], r("Hodan Towers", ["x"], { status: 400 }), { why: "sanitizeAll turns an array body into an object keyed by index; zod finds no effectiveFrom - the house 400" }),
    ...guards(route, path, { buildingId: B("Hodan Towers") }, { effectiveFrom: "2026-11-25", companyOwnsIt: true }),
    one("partial-failure-audit-write", [], r("Afgooye Homes", { effectiveFrom: "2026-11-30", companyOwnsIt: true }, { status: 500 }), {
      why: "the owner change commits in its transaction, THEN createAuditLog runs and its failure answers 500: the new period stays, no audit row (pins handler:audit-write-fails-after-row, bindings.ts)",
      fault: "AuditLog.create",
    }),
  ];
  files.push(["scenarios-admin-pm-building-owner.json", route, { PmBuildingOwner: ["buildingId", "effectiveFrom"], AuditLog: AUDIT_KEY, Person: ["companyId", "name"] }, sc]);
}

// ---------------------------------------------------------------- assoc PATCH, shared parts, committee
/*
 * The seeded Waberi Heights period has two committee members and two shared parts, each pair on ONE effectiveFrom. The
 * read that answers every assoc write (shapePeriods, building-attachment.service.ts) breaks that tie by id, and an id is
 * not the same string on the two arms (a translated PostgreSQL id against an ObjectId), so the pairs list in a different
 * order. Not this port's to change (Phase 2 preserves behaviour): each scenario moves one of each pair a day on, the same
 * edit on both arms, reverted after it. The finding is reported in the PR.
 */
const ASSOC_SETUP = [
  on("assoc", "active"),
  { model: "AssocCommitteeMember", where: { office: "TREASURER" }, set: { effectiveFrom: "2026-08-02T00:00:00.000Z" } },
  { model: "AssocSharedPart", where: { name: "Roof pump" }, set: { effectiveFrom: "2026-08-02T00:00:00.000Z" } },
];
const assocCommon = (route, path, guardBody) => {
  const r = (bld, body, expect, extra = {}) => ({ actor: "admin", method: route.split(" ")[0], path, params: { buildingId: B(bld) }, body, expect, ...extra });
  const one = (name, covers, request, more = {}) => ({ name, covers, setup: ASSOC_SETUP, ...more, requests: [request] });
  return {
    r,
    one,
    tail: [
      one("refuse-no-open-period", [], r("Hodan Towers", guardBody, { status: 409, code: "NOT_ATTACHED" }), { why: "Hodan Towers has no association period (the seed attaches Waberi Heights and Bakara Plaza)" }),
      one("refuse-assoc-suspended-before-validation", [], r("Waberi Heights", { colour: "blue" }, { status: 403, code: "MODULE_DISABLED" }), {
        why: "the association Module switch (requireModule) refuses before the body is read",
        setup: [on("assoc", "suspended")],
      }),
      one("refuse-role-before-validation", [], { ...r("Waberi Heights", { colour: "blue" }, { status: 403, code: "INSUFFICIENT_PERMISSIONS" }), actor: "tenant" }),
      ...guards(route, path, { buildingId: B("Waberi Heights") }, guardBody),
      one("audit-write-fails-is-swallowed", [], r("Bakara Plaza", guardBody, { status: 200 }), {
        why: "the association's AuditLogger.log catches its own failure: the write stands, the answer is 200, and no audit row is written (Express behaviour, reproduced)",
        fault: "AuditLog.create",
      }),
    ],
  };
};
{
  const route = `PATCH ${A}/associations/buildings/:buildingId/attachment`;
  const { r, one, tail } = assocCommon(route, `${A}/associations/buildings/:buildingId/attachment`, { quorumBasisPoints: 5500 });
  const sc = [
    {
      name: "amend-voting-rule-quorum-dates-then-clear-quorum",
      covers: ["handler:2xx"],
      why: "the seeded BY_QUOTA period amended in place three times - the voting rule and quorum, the founding and bylaws dates, the quorum cleared - each with its audit row carrying the row as it was (oldData). One scenario, so the row's own timestamps are written by it on both arms",
      setup: ASSOC_SETUP,
      requests: [
        r("Waberi Heights", { votingRule: "ONE_PER_UNIT", quorumBasisPoints: 6000 }, { status: 200 }),
        r("Waberi Heights", { foundedOn: "2026-07-15", bylawsDatedOn: "2026-07-20" }, { status: 200 }),
        r("Waberi Heights", { quorumBasisPoints: null }, { status: 200 }),
      ],
    },
    one("refuse-empty-body", [], r("Waberi Heights", {}, { status: 400 })),
    one("refuse-unknown-key", [], r("Waberi Heights", { votingRule: "BY_QUOTA", colour: "blue" }, { status: 400 })),
    one("refuse-votingRule-not-a-string", [], r("Waberi Heights", { votingRule: 5 }, { status: 400 })),
    one("refuse-quorumBasisPoints-not-a-number", [], r("Waberi Heights", { quorumBasisPoints: {} }, { status: 400 })),
    one("refuse-quorum-over-10000", [], r("Waberi Heights", { quorumBasisPoints: 10001 }, { status: 400 })),
    one("refuse-foundedOn-not-a-string", [], r("Waberi Heights", { foundedOn: 5 }, { status: 400 })),
    one("refuse-bylawsDatedOn-not-a-date", [], r("Waberi Heights", { bylawsDatedOn: "2026-02-30" }, { status: 400 })),
    one("refuse-bylawsDocumentId-not-an-id", [], r("Waberi Heights", { bylawsDocumentId: 5 }, { status: 400 })),
    one("refuse-body-not-an-object", ["validation:body:not-an-object"], r("Waberi Heights", ["x"], { status: 400 })),
    ...tail,
  ];
  files.push(["scenarios-admin-assoc-building-attachment-patch.json", route, { AssocBuildingAttachment: ["buildingId", "effectiveFrom"], AuditLog: AUDIT_KEY }, sc]);
}
{
  const route = `POST ${A}/associations/buildings/:buildingId/attachment/shared-parts`;
  const { r, one, tail } = assocCommon(route, `${A}/associations/buildings/:buildingId/attachment/shared-parts`, { add: [{ kind: "OTHER", name: "P2 Guard Shed" }] });
  const sc = [
    one("add-a-shared-part", ["handler:2xx"], r("Waberi Heights", { add: [{ kind: "WATER_PUMP", name: "P2 Pump", note: "In the basement" }] }, { status: 200 })),
    one("add-two-dated-shared-parts", [], r("Bakara Plaza", { add: [{ kind: "GENERATOR", name: "P2 Generator", effectiveFrom: "2026-09-01" }, { kind: "ROOF", name: "P2 Roof", effectiveFrom: "2026-10-01", effectiveTo: "2026-11-01" }] }, { status: 200 })),
    one("refuse-end-not-on-this-building", [], r("Waberi Heights", { end: [{ id: NONE, effectiveTo: "2026-11-01" }] }, { status: 404 }), { why: "an id no row has on either arm" }),
    one("refuse-end-named-twice", [], r("Waberi Heights", { end: [{ id: NONE, effectiveTo: "2026-11-01" }, { id: NONE, effectiveTo: "2026-11-02" }] }, { status: 400 })),
    one("refuse-nothing-to-add-or-end", [], r("Waberi Heights", { add: [] }, { status: 400 })),
    one("refuse-add-not-an-array", [], r("Waberi Heights", { add: 5 }, { status: 400 })),
    one("refuse-end-not-an-array", [], r("Waberi Heights", { end: 5 }, { status: 400 })),
    one("refuse-part-without-a-name", [], r("Waberi Heights", { add: [{ kind: "LIFT", name: "  " }] }, { status: 400 })),
    one("refuse-body-not-an-object", ["validation:body:not-an-object"], r("Waberi Heights", ["x"], { status: 400 })),
    ...tail,
  ];
  files.push(["scenarios-admin-assoc-shared-parts.json", route, { AssocSharedPart: ["attachmentId", "name"], AuditLog: AUDIT_KEY }, sc]);
}
{
  const route = `POST ${A}/associations/buildings/:buildingId/attachment/committee`;
  const { r, one, tail } = assocCommon(route, `${A}/associations/buildings/:buildingId/attachment/committee`, { add: [{ personId: NONE, office: "MEMBER" }] });
  const sc = [
    one("refuse-person-not-in-the-company", [], r("Waberi Heights", { add: [{ personId: NONE, office: "MEMBER" }] }, { status: 400, code: "COMMITTEE_PERSON_NOT_FOUND" }), { why: "an id no Person has on either arm" }),
    one("refuse-end-not-on-this-building", [], r("Waberi Heights", { end: [{ id: NONE, effectiveTo: "2026-11-01" }] }, { status: 404 })),
    one("refuse-end-named-twice", [], r("Waberi Heights", { end: [{ id: NONE, effectiveTo: "2026-11-01" }, { id: NONE, effectiveTo: "2026-11-02" }] }, { status: 400 })),
    one("refuse-nothing-to-add-or-end", [], r("Waberi Heights", { end: [] }, { status: 400 })),
    one("refuse-add-not-an-array", [], r("Waberi Heights", { add: 5 }, { status: 400 })),
    one("refuse-end-not-an-array", [], r("Waberi Heights", { end: 5 }, { status: 400 })),
    one("refuse-office-not-one", [], r("Waberi Heights", { add: [{ personId: NONE, office: "KING" }] }, { status: 400 })),
    one("refuse-body-not-an-object", ["validation:body:not-an-object"], r("Waberi Heights", ["x"], { status: 400 })),
    ...tail.filter((s) => s.name !== "audit-write-fails-is-swallowed"),
  ];
  files.push(["scenarios-admin-assoc-committee.json", route, { AssocCommitteeMember: ["attachmentId", "personId", "office"], AuditLog: AUDIT_KEY }, sc]);
}

// ---------------------------------------------------------------- sales end
const SALES_ON = [on("sales", "active")];
const attach = (bld, from = "2026-11-01") => ({ actor: "admin", method: "POST", path: `${A}/sales/buildings/:buildingId/attachment`, params: { buildingId: B(bld) }, body: { effectiveFrom: from, sellMode: "UNIT_BY_UNIT", capacity: "PRINCIPAL", companyOwnsIt: true }, expect: { status: 201 } });
{
  const route = `POST ${A}/sales/buildings/:buildingId/attachment/end`;
  const path = `${A}/sales/buildings/:buildingId/attachment/end`;
  const r = (bld, body, expect, extra = {}) => ({ actor: "admin", method: "POST", path, params: { buildingId: B(bld) }, body, expect, ...extra });
  const sc = [
    {
      name: "attach-then-take-out-of-sales",
      covers: ["handler:2xx"],
      why: "Bakara Plaza put into sales (the auxiliary attach, money, Express on both arms) and taken out on 2026-12-01: the period and its twelve inventory items closed, a Unit Event per Unit, one AuditLog. activeInventoryItem runs in BOTH requests - the PostgreSQL 500 this PR fixes",
      setup: SALES_ON,
      requests: [attach("Bakara Plaza"), r("Bakara Plaza", { effectiveTo: "2026-12-01" }, { status: 200 })],
    },
    { name: "refuse-not-in-sales", covers: [], setup: SALES_ON, requests: [r("Hodan Towers", { effectiveTo: "2026-12-01" }, { status: 409 })] },
    {
      name: "refuse-end-before-start-then-end-on-the-first-day",
      covers: [],
      why: "Waberi Heights put into sales from 2026-11-01; an end on 2026-10-01 is refused 409 and the period stays open; an end on 2026-11-01, its first day, is accepted. One scenario, so every row it reads was written by it on both arms",
      setup: SALES_ON,
      requests: [attach("Waberi Heights"), r("Waberi Heights", { effectiveTo: "2026-10-01" }, { status: 409 }), r("Waberi Heights", { effectiveTo: "2026-11-01" }, { status: 200 })],
    },
    { name: "refuse-effectiveTo-missing", covers: ["validation:effectiveTo:missing"], setup: SALES_ON, requests: [r("Waberi Heights", {}, { status: 400 })] },
    { name: "refuse-effectiveTo-not-a-string", covers: ["validation:effectiveTo:wrong-type"], setup: SALES_ON, requests: [r("Waberi Heights", { effectiveTo: 20261201 }, { status: 400 })] },
    { name: "refuse-body-not-an-object", covers: ["validation:body:not-an-object"], setup: SALES_ON, requests: [r("Waberi Heights", ["x"], { status: 400 })] },
    { name: "refuse-sales-suspended-before-validation", covers: [], why: "the fixture's sales Entitlement is suspended: the sales Module switch refuses before the body is read", requests: [r("Waberi Heights", { effectiveTo: 5 }, { status: 403, code: "MODULE_DISABLED" })] },
    { name: "refuse-role-before-validation", covers: [], setup: SALES_ON, requests: [{ ...r("Waberi Heights", { effectiveTo: 5 }, { status: 403, code: "INSUFFICIENT_PERMISSIONS" }), actor: "tenant" }] },
    ...guards(route, path, { buildingId: B("Waberi Heights") }, { effectiveTo: "2026-11-20" }),
    {
      name: "partial-failure-audit-write",
      covers: [],
      why: "the fault holds for every request of the scenario: Hodan Towers put into sales (the auxiliary attach, whose own audit write then fails: 500 with its period written), then the end commits in its transaction, THEN createAuditLog runs and fails: 500, the period stays closed, no audit row (pins handler:audit-write-fails-after-row, bindings.ts)",
      setup: SALES_ON,
      fault: "AuditLog.create",
      requests: [{ ...attach("Hodan Towers"), expect: { status: 500 } }, r("Hodan Towers", { effectiveTo: "2026-12-01" }, { status: 500 })],
    },
  ];
  files.push(["scenarios-admin-sales-building-end.json", route, { SalesBuildingAttachment: ["buildingId", "effectiveFrom"], SalesInventoryItem: ["unitId", "effectiveFrom"], UnitEvent: ["unitId", "type", "sourceKind"], AuditLog: AUDIT_KEY }, sc]);
}

// ---------------------------------------------------------------- title chain
{
  const route = `POST ${A}/sales/buildings/:buildingId/title-chain`;
  const path = `${A}/sales/buildings/:buildingId/title-chain`;
  const r = (bld, body, expect, extra = {}) => ({ actor: "admin", method: "POST", path, params: { buildingId: B(bld) }, body, expect, ...extra });
  const one = (name, covers, request, more = {}) => ({ name, covers, setup: SALES_ON, ...more, requests: [request] });
  const sc = [
    one("chain-on-every-unit-the-company-the-owner", ["handler:2xx"], r("Afgooye Homes", { plotNumber: "P2-AF-1", parcelNumber: "MQ-77", links: [{ owner: { companySelf: true }, acquiredOn: "2020-01-01", acquiredBy: "PURCHASE", note: "Bought from the developer" }] }, { status: 201 }), {
      why: "a chain on each of Afgooye Homes' six Units, its one owner the company itself (the fixture's own Person, so none is created)",
    }),
    one("every-unit-already-has-one", [], r("Afgooye Homes", { plotNumber: "P2-AF-2" }, { status: 201 }), { why: "all six skipped and named; nothing is written" }),
    one("chain-with-coordinates-and-no-owner", [], r("Hodan Towers", { plotNumber: "P2-HT", latitude: "2.0469", longitude: "45.3182", coordinateAccuracyM: 5, plotDescription: "Corner plot" }, { status: 201 })),
    one("refuse-company-and-person-as-one-owner", [], r("Waberi Heights", { links: [{ owner: { companySelf: true, personId: NONE } }] }, { status: 400 })),
    one("refuse-plotNumber-not-a-string", ["validation:plotNumber:wrong-type"], r("Waberi Heights", { plotNumber: 5 }, { status: 400 })),
    one("refuse-parcelNumber-not-a-string", ["validation:parcelNumber:wrong-type"], r("Waberi Heights", { parcelNumber: 5 }, { status: 400 })),
    one("refuse-plotDescription-not-a-string", ["validation:plotDescription:wrong-type"], r("Waberi Heights", { plotDescription: 5 }, { status: 400 })),
    one("refuse-latitude-not-a-number", ["validation:latitude:wrong-type"], r("Waberi Heights", { latitude: {} }, { status: 400 })),
    one("refuse-latitude-off-the-earth", [], r("Waberi Heights", { latitude: 123 }, { status: 400 })),
    one("refuse-longitude-not-a-number", ["validation:longitude:wrong-type"], r("Waberi Heights", { longitude: {} }, { status: 400 })),
    one("refuse-coordinateAccuracyM-not-a-number", ["validation:coordinateAccuracyM:wrong-type"], r("Waberi Heights", { coordinateAccuracyM: {} }, { status: 400 })),
    one("refuse-coordinateDecimals-not-a-number", ["validation:coordinateDecimals:wrong-type"], r("Waberi Heights", { coordinateDecimals: {} }, { status: 400 })),
    one("refuse-links-not-an-array", ["validation:links:wrong-type"], r("Waberi Heights", { links: 5 }, { status: 400 })),
    one("an-array-body-is-read-as-an-empty-chain", [], r("Bakara Plaza", ["x"], { status: 201 }), {
      why: "sanitizeAll turns an array body into an object keyed by index; every field of the building chain is optional, so the request writes an empty chain on each of Bakara Plaza's Units (Express behaviour, reproduced; pins validation:body:not-an-object, bindings.ts)",
    }),
    one("refuse-sales-suspended-before-validation", [], r("Waberi Heights", { latitude: 123 }, { status: 403, code: "MODULE_DISABLED" }), { setup: undefined, why: "the fixture's sales Entitlement is suspended" }),
    one("refuse-role-before-validation", [], { ...r("Waberi Heights", { latitude: 123 }, { status: 403, code: "INSUFFICIENT_PERMISSIONS" }), actor: "tenant" }),
    ...guards(route, path, { buildingId: B("Waberi Heights") }, { plotNumber: "P2-WH" }),
  ].map((s) => (s.setup === undefined ? (({ setup, ...rest }) => rest)(s) : s));
  files.push(["scenarios-admin-sales-title-chain.json", route, { TitleChain: ["unitId"], TitleLink: ["titleChainId", "sequence"], UnitEvent: ["unitId", "type", "sourceKind"] }, sc]);
}

// ---------------------------------------------------------------- title evidence
{
  const route = `POST ${A}/sales/buildings/:buildingId/title-chain/evidence`;
  const path = `${A}/sales/buildings/:buildingId/title-chain/evidence`;
  const r = (bld, body, expect, extra = {}) => ({ actor: "admin", method: "POST", path, params: { buildingId: B(bld) }, body, expect, ...extra });
  const one = (name, covers, request, more = {}) => ({ name, covers, setup: SALES_ON, ...more, requests: [request] });
  const chains = { actor: "admin", method: "POST", path: `${A}/sales/buildings/:buildingId/title-chain`, params: { buildingId: B("Afgooye Homes") }, body: { plotNumber: "P2-AF", links: [{ owner: { companySelf: true }, acquiredOn: "2020-01-01" }] }, expect: { status: 201 } };
  const sc = [
    {
      name: "refuse-document-not-in-the-company",
      covers: [],
      why: "Afgooye Homes' chains written first (the auxiliary building title chain), then evidence naming an id no Document has on either arm: 404, nothing attached",
      setup: SALES_ON,
      requests: [chains, r("Afgooye Homes", { kind: "SALE_DEED", documentId: NONE, linkSequence: 1 }, { status: 404 })],
    },
    one("refuse-kind-missing", ["validation:kind:missing"], r("Afgooye Homes", { documentId: NONE }, { status: 400 })),
    one("refuse-kind-not-a-string", ["validation:kind:wrong-type"], r("Afgooye Homes", { kind: 5, documentId: NONE }, { status: 400 })),
    one("refuse-documentId-missing", ["validation:documentId:missing"], r("Afgooye Homes", { kind: "SALE_DEED" }, { status: 400 })),
    one("refuse-documentId-blank", ["validation:documentId:too-short"], r("Afgooye Homes", { kind: "SALE_DEED", documentId: "  " }, { status: 400 })),
    one("refuse-documentId-not-a-string", ["validation:documentId:wrong-type"], r("Afgooye Homes", { kind: "SALE_DEED", documentId: 5 }, { status: 400 })),
    one("refuse-issuedOn-not-a-date", ["validation:issuedOn:wrong-type"], r("Afgooye Homes", { kind: "SALE_DEED", documentId: NONE, issuedOn: {} }, { status: 400 })),
    one("refuse-issuer-not-a-string", ["validation:issuer:wrong-type"], r("Afgooye Homes", { kind: "SALE_DEED", documentId: NONE, issuer: 5 }, { status: 400 })),
    one("refuse-reference-not-a-string", ["validation:reference:wrong-type"], r("Afgooye Homes", { kind: "SALE_DEED", documentId: NONE, reference: 5 }, { status: 400 })),
    one("refuse-note-not-a-string", ["validation:note:wrong-type"], r("Afgooye Homes", { kind: "SALE_DEED", documentId: NONE, note: 5 }, { status: 400 })),
    one("refuse-person-not-a-reference", ["validation:person:wrong-type"], r("Afgooye Homes", { kind: "SALE_DEED", documentId: NONE, person: 5 }, { status: 400 })),
    one("refuse-linkSequence-not-a-number", ["validation:linkSequence:wrong-type"], r("Afgooye Homes", { kind: "SALE_DEED", documentId: NONE, linkSequence: {} }, { status: 400 })),
    one("refuse-body-not-an-object", ["validation:body:not-an-object"], r("Afgooye Homes", ["x"], { status: 400 })),
    { name: "refuse-sales-suspended-before-validation", covers: [], why: "the fixture's sales Entitlement is suspended", requests: [r("Afgooye Homes", { kind: 5 }, { status: 403, code: "MODULE_DISABLED" })] },
    one("refuse-role-before-validation", [], { ...r("Afgooye Homes", { kind: 5 }, { status: 403, code: "INSUFFICIENT_PERMISSIONS" }), actor: "tenant" }),
    ...guards(route, path, { buildingId: B("Afgooye Homes") }, { kind: "SALE_DEED", documentId: NONE }),
  ];
  files.push(["scenarios-admin-sales-title-evidence.json", route, { TitleEvidence: ["titleChainId", "documentId"], UnitEvent: ["unitId", "type", "sourceKind"], TitleChain: ["unitId"], TitleLink: ["titleChainId", "sequence"], Person: ["companyId", "name"], Address: ["companyId", "line"] }, sc]);
}

for (const [file, route, naturalKeys, scenarios] of files) {
  const out = { lane: "p2-core-writes", route, actors, naturalKeys, scenarios };
  fs.writeFileSync(`${DIR}/${file}`, JSON.stringify(out, null, 2) + "\n");
  console.log(file, scenarios.length);
}
