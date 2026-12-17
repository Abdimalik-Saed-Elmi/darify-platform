// Generates the #207 (P3 M05) write-comparator scenario files: the fifteen ownership, fee-settings, assignment and
// handover writes - POST /units/:unitId/ownerships, PUT and DELETE /ownerships/:ownershipId, PUT /units/:unitId/assignment,
// PUT /units/:unitId/fee-settings, POST /units/:unitId/owners/bootstrap and POST /owners/:ownerId/ownerships/bulk on the
// admin and the manager mount, and POST /units/:unitId/handover on the admin mount - fifteen PRESERVED files (both arms
// must answer alike) and one -ruled.json file (owner ruling 6: a percentage Service Fee above 100 answers 400 on the
// new stack). Run from apps/api:
//   node ../../docs/docs/findings/P3-M05-ownership/gen-scenarios.mjs
//
// The fixture (sukaan_b23_test, one Company "Hamar Homes"): the demo company of src/prisma/demo-company.ts. Every Unit
// of Hodan Towers is owned (101-304 Abdirahman, 401-404 Fadumo); Bakara Plaza G01-G02 Nimco, G03-G04 the Company's own (a BACKFILL_ASSUMED Mandate each)
// (no Ownership), 101-104 Mohamed, 201-204 Abdikarim; Waberi Heights 101-104 Abdirahman, 201-202 Fadumo, 203-204 and
// 301-304 Khadija, 305-306 the Company's own. The manager Hassan holds Hodan Towers and Waberi Heights; managerB Sahra
// Bakara Plaza. The arms' clock is frozen at 2026-12-01T12:00Z.
//
// PROOF DEPTH (owner ruling 10, batch 2): the admin file carries the validation matrix and every handler refusal; the
// manager file its whole guard chain (requireManagerScope included), one success where one can be sent, the
// manager-building refusal, and what bindings.ts pins by name.
//
// What no preserved scenario sends (bindings.ts says where each is held instead):
//   - a 2xx whose body names a row by id (POST /ownerships' ownerId, the assignment's ownerId, the bulk's unitIds, the
//     handover's saleRef): a row has a different id on each arm, and run.ts resolves ids only in a path;
//   - the bootstrap's 2xx: the new login's password is a bcrypt hash with a random salt, never the same bytes twice;
//   - a percentage Service Fee above 100 (ruling 6): stored on MongoDB, refused by PostgreSQL - the -ruled.json file.
import fs from "node:fs";

const DIR = "scripts/p2/write-comparator";
const actors = JSON.parse(fs.readFileSync(`${DIR}/scenarios-manager-facilities-put.json`, "utf8")).actors;
const NOT_A_ROW = "665f0000000000000000c0de"; // a well-formed ObjectId hex that names no row on either arm
const EMAIL = { admin: "ahmed@gmail.com", manager: "hassan.manager@hamarhomes.test" };
const BUILDING = (name) => ({ model: "Building", where: { name } });
const UNIT = (building, unitNumber) => ({ model: "Unit", where: { buildingId: BUILDING(building), unitNumber } });
const USER = (email) => ({ model: "User", where: { email } });
const OWNERSHIP = (building, unitNumber, email) => ({ model: "Ownership", where: { unitId: UNIT(building, unitNumber), ownerId: USER(email) } });
// A setup edit's where maps plain values only (run.ts applyEdit; #194 met the same): a Unit or an Ownership the setup
// edits is named by its createdAt, which is unique in the fixture (each count read from sukaan_b23_test: 1).
const CREATED = {
  unit: { "101": "2026-11-18T07:52:22.746Z", "304": "2026-11-18T07:52:23.672Z", "402": "2026-11-18T07:52:23.819Z" }, // Hodan Towers
  ownership: { "204": "2026-11-18T07:52:23.404Z", "302": "2026-11-18T07:52:23.548Z" }, // Abdirahman's, of Hodan Towers
};
const DELETE_UNIT = (n) => ({ model: "Unit", where: { createdAt: CREATED.unit[n] }, set: { isDeleted: true } });
const OWNERSHIP_EDIT = (n, set) => ({ model: "Ownership", where: { createdAt: CREATED.ownership[n] }, set });
const O = (first) => `${first}.owner@hamarhomes.test`;
const KEYS = {
  Ownership: ["unitId", "ownerId", "startDate"],
  ManagementMandate: ["unitId", "startDate", "ownershipId"],
  UnitFeeSettings: ["unitId", "mandateId"],
  UnitEvent: ["unitId", "type", "sourceKind", "sourceRef"],
  Person: ["companyId", "name"],
  User: ["email"],
  Unit: ["buildingId", "unitNumber"],
  RentalProfile: ["unitId"],
  AuditLog: ["entityType", "entityId", "action"],
  // The fee-settings upsert takes the Unit's letting guard (pm): its id IS the Unit's id, so the Unit names it.
  UnitLettingGuard: ["id"],
};

// run.ts: a scenario ends with a request to its own route, so a READ-BACK request cannot close it; the full table delta
// after the write (every declared model, row by row, and the money checksum) is what the read-back would have shown.
const READ_BACK_NOTE = " (no read-back: a scenario ends with its own route's request; the table delta is compared row by row)";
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
 * (z.coerce.date: an object is an Invalid Date), "enum", "bool", "arr" (an array with a minimum: too-short is []),
 * "arro" (an array with no minimum). `emptyStatus`: a schema whose fields are all optional reads an array body as an
 * EMPTY body (sanitizeAll spreads it into an object of its indexes) and answers its 2xx.
 */
function validation(make, valid, fields, emptyStatus) {
  const out = [
    emptyStatus
      ? one("an-array-body-is-read-as-an-empty-body", [], make(["x"], { status: emptyStatus }), { why: "pins validation:body:not-an-object (bindings.ts): every field is optional, so the array is read as {} and the write answers its 2xx with the defaults" })
      : one("refuse-body-not-an-object", ["validation:body:not-an-object"], make(["x"], { status: 400 })),
  ];
  for (const [f, required, kind, tooShort] of fields) {
    // run.ts reads wrong-type as "sent, not null, not a string": an array field gets a number, which zod refuses as it would "x".
    const wrong = kind === "num" || kind === "date" ? {} : 5;
    out.push(one(`refuse-${f}-wrong-type`, [`validation:${f}:wrong-type`], make({ ...valid, [f]: wrong }, { status: 400 })));
    if (required) {
      const body = { ...valid };
      delete body[f];
      out.push(one(`refuse-${f}-missing`, [`validation:${f}:missing`], make(body, { status: 400 })));
    }
    if (kind === "str") out.push(one(`refuse-${f}-too-short`, [`validation:${f}:too-short`], make({ ...valid, [f]: tooShort ?? "" }, { status: 400 })));
    // run.ts reads too-short as a STRING sent: an empty array is still sent and refused, but carries no tag (bindings.ts excludes
    // validation:<field>:too-short for an array, naming this scenario).
    if (kind === "arr") out.push(one(`refuse-${f}-empty`, [], make({ ...valid, [f]: [] }, { status: 400 }), { why: "an empty array: zod min(1) answers 400 (the too-short tag is a string shape in run.ts; bindings.ts excludes it, naming this scenario)" }));
  }
  return out;
}

const files = [];
// THE 2xx AUDIT ROW NAMES AN ID INSIDE ITS TEXT. Four writes end with createAuditLog, whose description embeds the
// Ownership's or the Unit's id ("Updated ownership <id>", "Deleted ownership <id>", OwnershipController.ts; "Cleared unit
// assignment for unit <id>", UnitAssignmentController.ts; "Updated fee settings for unit <id>", UnitFeeSettingsController.ts),
// an ObjectId on one arm and a cuid on the other (the load gives every row, Units included, a new id; legacy_id keeps the
// old); R3 (judge.ts, frozen) names an id only as a whole value, so the two descriptions differ by design (dry runs at
// e1eee04d and 113a4060). So, as P2-16's tenants (#203/#206), each 2xx is sent as `<name>-then-the-audit-write-fails`: a
// declared fault at AuditLog.create on both arms. createAuditLog (src/lib/audit-log-writer.ts) logs AND RETHROWS, and the
// write runs outside any transaction with the audit, so the route answers 500 after every row it writes BEFORE the audit -
// Ownership, Mandate, fee row, letting guard, Unit, its RentalProfile, Unit Events - and those rows are compared; covers is
// empty and handler:2xx is excluded in bindings.ts (the 2xx itself is held by ownership-writes.postgres.test.ts at head,
// and for PUT and DELETE /ownerships also by the golden master's appended step O1). POST /ownerships writes "Created
// ownership for unit <id>" too, but its 2xx is already excluded (its body names the Owner by id) - its PASS at 20ee38d3
// never reached that audit, which is what misled the earlier reading that a Unit keeps its id. The ruled file
// (-fee-settings-put-ruled.json) is not matched: ruled-writes.ts judges its statuses.
const AUDIT_ID_IN_TEXT = /-(ownerships-put|ownerships-delete|units-assignment-put|units-fee-settings-put)\.json$/;
const AUDIT_NOTE = " - WRITTEN AS A DECLARED FAULT AT AuditLog.create (its description embeds an id): 500 after every row written before the audit, which are compared";
const write = (name, route, scenarios) => {
  if (AUDIT_ID_IN_TEXT.test(name))
    for (const s of scenarios) {
      if (s.auditless) { delete s.auditless; continue; } // writes no audit row: a declared fault would never fire
      // Every request of the route that answers its 2xx (a scenario may repeat the write: delete, then delete again: 404).
      const ok = s.requests.filter((r) => `${r.method} ${r.path}` === route && r.expect && r.expect.status >= 200 && r.expect.status < 300);
      if (!ok.length) continue;
      if (s.requests.some((r) => r.method !== "GET" && `${r.method} ${r.path}` !== route)) throw new Error(`${name}: ${s.name} writes through another route`);
      Object.assign(s, { name: `${s.name}-then-the-audit-write-fails`, covers: [], fault: "AuditLog.create", why: `${s.why ?? s.name}${AUDIT_NOTE}` });
      for (const r of ok) r.expect = { status: 500 };
    }
  const n = scenarios.reduce((k, s) => k + s.requests.length, 0);
  if (n > 90) throw new Error(`${name}: ${n} requests per arm`);
  const seen = new Set();
  for (const s of scenarios) { if (seen.has(s.name)) throw new Error(`${name}: scenario ${s.name} twice`); seen.add(s.name); }
  files.push([name, { lane: "p2-core-writes", route, actors, naturalKeys: KEYS, scenarios }]);
};

for (const mount of ["admin", "manager"]) {
  const A = mount === "admin";
  const me = mount;
  const P = `/api/v1/${mount}`;
  // The manager's own buildings are Hodan Towers and Waberi Heights; Bakara Plaza is outside them.
  const listOwnerships = (b, u) => ({ actor: me, method: "GET", path: `${P}/units/:unitId/ownerships`, params: { unitId: UNIT(b, u) }, expect: { status: 200 } });
  const getAssignment = (b, u) => ({ actor: me, method: "GET", path: `${P}/units/:unitId/assignment`, params: { unitId: UNIT(b, u) }, expect: { status: 200 } });
  const getFees = (b, u) => ({ actor: me, method: "GET", path: `${P}/units/:unitId/fee-settings`, params: { unitId: UNIT(b, u) }, expect: { status: 200 } });
  const outside = ["Bakara Plaza", "101", O("mohamed")];

  // ================================================================================== POST /units/:unitId/ownerships (O1)
  {
    const r = (unit, body, expect) => ({ actor: me, method: "POST", path: `${P}/units/:unitId/ownerships`, params: { unitId: UNIT(...unit) }, body, expect });
    const valid = { ownerId: NOT_A_ROW, startDate: "2026-12-01" };
    const mine = A ? ["Hodan Towers", "101"] : ["Waberi Heights", "101"];
    const sc = [
      one("refuse-an-owner-of-no-row", [], r(mine, valid, { status: 400 }), { why: "pins handler:owner-not-found-400 (bindings.ts): no live User of the Company has the id - refused before anything is written" }),
    ];
    if (A) {
      sc.push(
        one("refuse-a-deleted-unit", [], r(mine, valid, { status: 404 }), { why: "pins handler:unit-not-found-404 (bindings.ts)", setup: [DELETE_UNIT("101")] }),
        one("refuse-occupancy-unknown", [], r(mine, { ...valid, occupancyType: "LEASED" }, { status: 400 })),
        ...validation((body, expect) => r(mine, body, expect), valid, [["ownerId", true, "str"], ["startDate", true, "date"], ["endDate", false, "date"], ["isActive", false, "bool"], ["occupancyType", false, "enum"]]),
      );
    } else {
      sc.push(one("refuse-outside-his-buildings", [], r(outside.slice(0, 2), valid, { status: 403 }), { why: "pins handler:manager-building-403 (bindings.ts): Bakara Plaza is not one of the manager's buildings (denyIfManagerBuildingDenied)" }));
    }
    sc.push(...guards(mount, () => r(mine, valid, undefined)));
    write(`scenarios-${mount}-units-ownerships-post.json`, `POST ${P}/units/:unitId/ownerships`, sc);
  }

  // ================================================================================== PUT /ownerships/:ownershipId (O2)
  {
    const p = (own, body, expect) => ({ actor: me, method: "PUT", path: `${P}/ownerships/:ownershipId`, params: { ownershipId: OWNERSHIP(...own) }, body, expect });
    const h = (u, first = "abdirahman") => ["Hodan Towers", u, O(first)];
    const w = (u, first = "abdirahman") => ["Waberi Heights", u, O(first)];
    const sc = A
      ? [
          { name: "end-an-ownership", covers: ["handler:2xx"], why: "an end date on the active Ownership: the Management Mandate ends with it in the same transaction, the Unit Event is written, then the occupancy cache" + READ_BACK_NOTE,
            requests: [p(h("101"), { endDate: "2026-12-31" }, { status: 200 })] },
          one("end-it-in-the-past", ["handler:2xx"], p(h("102"), { endDate: "2026-11-30T00:00:00.000Z" }, { status: 200 }), { why: "an end date before today: the Mandate closes now and freezes the fee terms it held" }),
          one("deactivate-an-ownership", ["handler:2xx"], p(h("103"), { isActive: false }, { status: 200 }), { why: "the Ownership made inactive: its Mandate closes" }),
          one("move-its-start", ["handler:2xx"], p(h("104"), { startDate: "2025-06-01" }, { status: 200 }), { why: "a CORRECTION Unit Event, and the Mandate's start follows" }),
          one("clear-its-end", ["handler:2xx"], p(h("201"), { endDate: null }, { status: 200 })),
          one("occupancy-is-ignored", ["handler:2xx"], p(h("202"), { occupancyType: "RENTAL" }, { status: 200 }), { why: "occupancyType is accepted and ignored (derived from the Lease): the change is empty, the Ownership is written with nothing new" }),
          // Self-contained (dry run at 113a4060): reactivating 103, the row deactivate-an-ownership modified, read a
          // "before" state stamped with each arm's own wall clock by the scenario before; both writes are now one delta.
          { name: "reactivate-a-closed-ownership", covers: ["handler:2xx"], why: "an Ownership made inactive, then active again in the same scenario: its Mandate closes, then one opens",
            requests: [p(h("302"), { isActive: false }, { status: 200 }), p(h("302"), { isActive: true }, { status: 200 })] },
          one("refuse-an-empty-edit", [], p(h("203"), {}, { status: 400 }), { why: "ownershipUpdateSchema refines 'At least one field is required'" }),
          one("refuse-a-deleted-ownership", [], p(h("204"), { endDate: "2026-12-31" }, { status: 404 }), { why: "pins handler:not-found-404 (bindings.ts)", setup: [OWNERSHIP_EDIT("204", { isDeleted: true })] }),
          one("refuse-occupancy-unknown", [], p(h("203"), { occupancyType: "LEASED" }, { status: 400 })),
          ...validation((body, expect) => p(h("203"), body, expect), { endDate: "2026-12-31" }, [["startDate", false, "date"], ["endDate", false, "date"], ["isActive", false, "bool"], ["occupancyType", false, "enum"]]),
        ]
      : [
          { name: "end-an-ownership", covers: ["handler:2xx"], why: "as the admin's: the manager ends an Ownership in his own building" + READ_BACK_NOTE,
            requests: [p(w("101"), { endDate: "2026-12-31" }, { status: 200 })] },
          one("refuse-outside-his-buildings", [], p(outside, { endDate: "2026-12-31" }, { status: 403 }), { why: "pins handler:manager-building-403 (bindings.ts)" }),
        ];
    sc.push(...guards(mount, () => p(A ? h("301") : w("102"), { endDate: "2026-12-31" }, undefined)));
    write(`scenarios-${mount}-ownerships-put.json`, `PUT ${P}/ownerships/:ownershipId`, sc);
  }

  // ================================================================================== DELETE /ownerships/:ownershipId (O3)
  {
    const d = (own, expect) => ({ actor: me, method: "DELETE", path: `${P}/ownerships/:ownershipId`, params: { ownershipId: OWNERSHIP(...own) }, expect });
    const sc = A
      ? [
          { name: "delete-an-ownership", covers: ["handler:2xx"], why: "the active Ownership soft-deleted: its Mandate closes and freezes the fee terms, the Unit Event is marked; read back; deleting it again answers 404",
            requests: [d(["Hodan Towers", "301", O("abdirahman")], { status: 200 }), listOwnerships("Hodan Towers", "301"), d(["Hodan Towers", "301", O("abdirahman")], { status: 404 })] },
          // delete-a-closed-ownership is NOT sent (dry run at 113a4060): it closed Hodan Towers 302 by a setup edit and then
          // deleted that same row. run.ts (frozen) reverts a setup edit on MongoDB by replaceOne(prior) - the WHOLE
          // document, which also wipes the scenario's own write to it - and on PostgreSQL by the set columns only; so the
          // scenario judged PASS but the arms then held 302 deleted on PostgreSQL only (the Ownership checksum red). A
          // scenario's write never touches the row its setup edited. Deleting an Ownership is held by delete-an-ownership,
          // delete-on-a-let-unit and ownership-writes.postgres.test.ts.
          one("delete-on-a-let-unit", ["handler:2xx"], d(["Hodan Towers", "401", O("fadumo")], { status: 200 }), { why: "Fadumo's Ownership of Hodan Towers 401: the Mandate closes with her 8% frozen" }),
          one("refuse-a-deleted-ownership", [], d(["Hodan Towers", "301", O("abdirahman")], { status: 404 }), { why: "pins handler:not-found-404 (bindings.ts): deleted by the scenario before" }),
        ]
      : [
          { name: "delete-an-ownership", covers: ["handler:2xx"], why: "as the admin's, in the manager's own building" + READ_BACK_NOTE,
            requests: [d(["Waberi Heights", "102", O("abdirahman")], { status: 200 })] },
          one("refuse-outside-his-buildings", [], d(outside, { status: 403 }), { why: "pins handler:manager-building-403 (bindings.ts)" }),
        ];
    sc.push(...guards(mount, () => d(A ? ["Hodan Towers", "303", O("abdirahman")] : ["Waberi Heights", "103", O("abdirahman")], undefined)));
    write(`scenarios-${mount}-ownerships-delete.json`, `DELETE ${P}/ownerships/:ownershipId`, sc);
  }

  // ================================================================================== PUT /units/:unitId/assignment (O4)
  {
    const a = (unit, body, expect) => ({ actor: me, method: "PUT", path: `${P}/units/:unitId/assignment`, params: { unitId: UNIT(...unit) }, body, expect });
    const valid = { ownerId: NOT_A_ROW, startDate: "2026-12-01" };
    const sc = A
      ? [
          { name: "clear-an-assignment", covers: ["handler:2xx"], why: "{ clear: true }: the Unit's active Ownership ends today and its Mandate closes, the fee terms frozen" + READ_BACK_NOTE,
            requests: [a(["Hodan Towers", "302"], { clear: true }, { status: 200 })] },
          one("clear-a-unit-with-no-owner", ["handler:2xx"], a(["Bakara Plaza", "G03"], { clear: true }, { status: 200 }), { why: "the Company's own Unit: nothing to end, so no audit row is written (UnitAssignmentController.ts audits only an ended Ownership): compared as a plain 2xx", auditless: true }),
          one("clear-wins-over-the-rest", ["handler:2xx"], a(["Hodan Towers", "303"], { clear: true, ownerId: NOT_A_ROW, startDate: {} }, { status: 200 }), { why: "clear: true is read before the schema: the other fields are never looked at" }),
          one("refuse-an-owner-of-no-row", [], a(["Hodan Towers", "304"], valid, { status: 400 }), { why: "pins handler:owner-not-found-400 (bindings.ts)" }),
          one("refuse-a-deleted-unit", [], a(["Hodan Towers", "304"], { clear: true }, { status: 404 }), { why: "pins handler:unit-not-found-404 (bindings.ts)", setup: [DELETE_UNIT("304")] }),
          one("refuse-occupancy-unknown", [], a(["Hodan Towers", "304"], { ...valid, occupancyType: "LEASED" }, { status: 400 })),
          ...validation((body, expect) => a(["Hodan Towers", "304"], body, expect), valid, [["ownerId", true, "str"], ["occupancyType", false, "enum"], ["startDate", false, "date"], ["endDate", false, "date"], ["clear", false, "bool"]]),
        ]
      : [
          { name: "clear-an-assignment", covers: ["handler:2xx"], why: "as the admin's, in the manager's own building" + READ_BACK_NOTE,
            requests: [a(["Waberi Heights", "103"], { clear: true }, { status: 200 })] },
          one("refuse-outside-his-buildings", [], a(outside.slice(0, 2), { clear: true }, { status: 403 }), { why: "pins handler:manager-building-403 (bindings.ts)" }),
        ];
    sc.push(...guards(mount, () => a(A ? ["Hodan Towers", "304"] : ["Waberi Heights", "104"], { clear: true }, undefined)));
    write(`scenarios-${mount}-units-assignment-put.json`, `PUT ${P}/units/:unitId/assignment`, sc);
  }

  // ================================================================================== PUT /units/:unitId/fee-settings (O5)
  {
    const f = (unit, body, expect) => ({ actor: me, method: "PUT", path: `${P}/units/:unitId/fee-settings`, params: { unitId: UNIT(...unit) }, body, expect });
    const fees = [{ name: "Cleaning", type: "FIXED", value: 12.25 }, { name: "Security", type: "PERCENTAGE", value: 2.5 }];
    const sc = A
      ? [
          // Each 2xx starts from a fee row no earlier scenario of the file wrote (dry run at 0cc3de00): a modified row's
          // "before" state carries the wall clock of the scenario that last wrote it, which differs across the arms. So the
          // replace follows the set inside ONE scenario, and the fixed fee is set on Waberi Heights 302, not on 402 (the
          // array-body scenario's Unit).
          { name: "set-fee-terms", covers: ["handler:2xx"], why: "a percentage Service Fee and two named fees on the Unit's open Mandate, in the money runner; then the same terms lowered and the named fees cleared (a write that lowers a charge is never refused)" + READ_BACK_NOTE,
            requests: [f(["Hodan Towers", "401"], { serviceFeeType: "PERCENTAGE", serviceFeeValue: 7.5, additionalFees: fees }, { status: 200 }), f(["Hodan Towers", "401"], { serviceFeeType: "PERCENTAGE", serviceFeeValue: 5, additionalFees: [] }, { status: 200 })] },
          one("set-a-fixed-fee", ["handler:2xx"], f(["Waberi Heights", "302"], { serviceFeeType: "FIXED", serviceFeeValue: 25 }, { status: 200 })),
          one("set-the-defaults", ["handler:2xx"], f(["Hodan Towers", "403"], {}, { status: 200 }), { why: "every field defaults: PERCENTAGE 0, no named fees" }),
          one("numbers-as-strings", ["handler:2xx"], f(["Hodan Towers", "404"], { serviceFeeValue: "12.5", additionalFees: [{ name: "Water", type: "FIXED", value: "3.75" }] }, { status: 200 }), { why: "z.coerce: stored as numbers on both arms" }),
          one("sub-cent-values", ["handler:2xx"], f(["Waberi Heights", "201"], { serviceFeeType: "FIXED", serviceFeeValue: 0.015, additionalFees: [{ name: "Levy", type: "PERCENTAGE", value: 0.005 }] }, { status: 200 }), { why: "loose money input stays as it is in Phase 3 (batch 1 ruling 4)" }),
          one("percentage-of-exactly-100", ["handler:2xx"], f(["Waberi Heights", "202"], { serviceFeeType: "PERCENTAGE", serviceFeeValue: 100 }, { status: 200 }), { why: "the boundary PostgreSQL's CHECK allows (0..100)" }),
          one("fees-on-a-unit-with-no-owner", ["handler:2xx"], f(["Bakara Plaza", "G03"], { serviceFeeType: "FIXED", serviceFeeValue: 10 }, { status: 200 }), { why: "the Company's own Unit (no Ownership; its open Mandate is the backfill's, BACKFILL_ASSUMED): the terms are written on it" }),
          one("refuse-a-fee-named-twice", [], f(["Hodan Towers", "402"], { additionalFees: [fees[0], { ...fees[0], value: 1 }] }, { status: 400 }), { why: "the superRefine: each named fee once" }),
          one("refuse-a-negative-service-fee", [], f(["Hodan Towers", "402"], { serviceFeeType: "FIXED", serviceFeeValue: -1 }, { status: 400 })),
          one("refuse-a-negative-named-fee", [], f(["Hodan Towers", "402"], { additionalFees: [{ ...fees[0], value: -0.01 }] }, { status: 400 })),
          one("refuse-a-fee-type-unknown", [], f(["Hodan Towers", "402"], { serviceFeeType: "FLAT" }, { status: 400 })),
          one("refuse-a-fee-name-blank", [], f(["Hodan Towers", "402"], { additionalFees: [{ ...fees[0], name: "  " }] }, { status: 400 })),
          one("refuse-a-fee-name-too-long", [], f(["Hodan Towers", "402"], { additionalFees: [{ ...fees[0], name: "x".repeat(121) }] }, { status: 400 })),
          one("refuse-fifty-one-fees", [], f(["Hodan Towers", "402"], { additionalFees: Array.from({ length: 51 }, (_, i) => ({ name: `Fee ${i}`, type: "FIXED", value: 1 })) }, { status: 400 })),
          one("refuse-a-deleted-unit", [], f(["Hodan Towers", "402"], { serviceFeeValue: 5 }, { status: 404 }), { why: "pins handler:unit-not-found-404 (bindings.ts)", setup: [DELETE_UNIT("402")] }),
          ...validation((body, expect) => f(["Hodan Towers", "402"], body, expect), {}, [["serviceFeeType", false, "enum"], ["serviceFeeValue", false, "num"], ["additionalFees", false, "arro"]], 200),
        ]
      : [
          { name: "set-fee-terms", covers: ["handler:2xx"], why: "as the admin's, in the manager's own building" + READ_BACK_NOTE,
            requests: [f(["Waberi Heights", "301"], { serviceFeeType: "PERCENTAGE", serviceFeeValue: 9, additionalFees: [fees[0]] }, { status: 200 })] },
          one("refuse-outside-his-buildings", [], f(outside.slice(0, 2), { serviceFeeValue: 5 }, { status: 403 }), { why: "pins handler:manager-building-403 (bindings.ts)" }),
        ];
    sc.push(...guards(mount, () => f(A ? ["Hodan Towers", "402"] : ["Waberi Heights", "302"], { serviceFeeValue: 5 }, undefined)));
    write(`scenarios-${mount}-units-fee-settings-put.json`, `PUT ${P}/units/:unitId/fee-settings`, sc);
    if (A) {
      // Owner ruling 6 (batch 2, 17 Dec): a percentage above 100 - stored on MongoDB, refused 400 on the new stack.
      write(`scenarios-admin-units-fee-settings-put-ruled.json`, `PUT ${P}/units/:unitId/fee-settings`, [
        { name: "percentage-above-100", covers: [], why: "owner ruling 6: a percentage Service Fee of 150 - MongoDB stores it (200); PostgreSQL's CHECK unit_fee_settings_service_fee_value_agrees_with_service_fee_typ refuses it, and the new stack answers 400 before anything is written",
          requests: [f(["Waberi Heights", "203"], { serviceFeeType: "PERCENTAGE", serviceFeeValue: 150 }, undefined)] },
        { name: "percentage-just-above-100", covers: [], why: "owner ruling 6: 100.01, the first value past the boundary",
          requests: [f(["Waberi Heights", "204"], { serviceFeeType: "PERCENTAGE", serviceFeeValue: 100.01, additionalFees: [fees[0]] }, undefined)] },
      ]);
    }
  }

  // ================================================================================== POST /units/:unitId/owners/bootstrap (O6)
  {
    const b = (unit, body, expect) => ({ actor: me, method: "POST", path: `${P}/units/:unitId/owners/bootstrap`, params: { unitId: UNIT(...unit) }, body, expect });
    const valid = { name: "M05 Refused Owner", email: `m05.refused.${mount}@hamarhomes.test`, password: "Refused-pass-1", startDate: "2026-12-01" };
    const mine = A ? ["Hodan Towers", "101"] : ["Waberi Heights", "101"];
    const sc = [
      one("refuse-an-email-already-registered", [], b(mine, { ...valid, email: O("fadumo") }, { status: 400 }), { why: "pins handler:email-registered-400 (bindings.ts): 'Email already registered', before anything is written" }),
    ];
    if (!A) {
      sc.push(one("no-building-check-issue-208", [], b(outside.slice(0, 2), { ...valid, email: O("fadumo") }, { status: 400 }), {
        why: "#208, preserved: the bootstrap names no manager-building check, so a Unit OUTSIDE the manager's buildings reaches the e-mail check and answers its 400 - not denyIfManagerBuildingDenied's 403" }));
    }
    if (A) {
      sc.push(
        one("refuse-a-deleted-unit", [], b(mine, valid, { status: 404 }), { why: "pins handler:unit-not-found-404 (bindings.ts)", setup: [DELETE_UNIT("101")] }),
        one("refuse-an-email-not-an-email", [], b(mine, { ...valid, email: "not-an-email" }, { status: 400 })),
        ...validation((body, expect) => b(mine, body, expect), valid, [["name", true, "str"], ["email", true, "stro"], ["password", true, "str", "short-7"], ["phone", false, "stro"], ["startDate", true, "date"], ["endDate", false, "date"], ["isActive", false, "bool"]]),
      );
    }
    sc.push(...guards(mount, () => b(mine, valid, undefined)));
    write(`scenarios-${mount}-units-owners-bootstrap.json`, `POST ${P}/units/:unitId/owners/bootstrap`, sc);
  }

  // ================================================================================== POST /owners/:ownerId/ownerships/bulk (O7)
  {
    const k = (email, body, expect) => ({ actor: me, method: "POST", path: `${P}/owners/:ownerId/ownerships/bulk`, params: { ownerId: USER(email) }, body, expect });
    const valid = { unitIds: [NOT_A_ROW], startDate: "2026-12-01" };
    const sc = [
      one("refuse-units-of-no-row", [], k(O("fadumo"), valid, { status: 404 }), { why: "pins handler:units-not-found-404 (bindings.ts): 'Some units were not found'" }),
    ];
    if (A) {
      sc.push(
        one("refuse-an-owner-who-is-a-tenant", [], k("hodan.tenant@hamarhomes.test", valid, { status: 404 }), { why: "pins handler:owner-not-found-404 (bindings.ts): the path names a User who is no PROPERTY_OWNER" }),
        one("refuse-five-hundred-and-one-units", [], k(O("fadumo"), { ...valid, unitIds: Array.from({ length: 501 }, (_, i) => `665f00000000000000${String(i).padStart(6, "0")}`) }, { status: 400 })),
        one("refuse-occupancy-unknown", [], k(O("fadumo"), { ...valid, occupancyType: "LEASED" }, { status: 400 })),
        ...validation((body, expect) => k(O("fadumo"), body, expect), valid, [["unitIds", true, "arr"], ["occupancyType", false, "enum"], ["startDate", false, "date"], ["confirmReassign", false, "bool"]]),
      );
    }
    sc.push(...guards(mount, () => k(O("fadumo"), valid, undefined)));
    write(`scenarios-${mount}-owners-ownerships-bulk.json`, `POST ${P}/owners/:ownerId/ownerships/bulk`, sc);
  }

  // ================================================================================== POST /units/:unitId/handover (H1, admin only)
  if (A) {
    const SALES = { model: "Entitlement", where: { capability: "sales" }, set: { status: "active" } };
    const hv = (unit, body, expect) => ({ actor: me, method: "POST", path: `${P}/units/:unitId/handover`, params: { unitId: UNIT(...unit) }, body, expect });
    const valid = { saleRef: NOT_A_ROW, to: "pm", transferDate: "2026-11-30" };
    const mine = ["Hodan Towers", "101"];
    const withSales = (s) => ({ ...s, setup: [SALES, ...(s.setup ?? [])] });
    const sc = [
      one("refuse-sales-module-not-held", [], hv(mine, valid, { status: 403 }), { why: "pins handler:module-disabled-403 (bindings.ts): the route's Module switch (requireModulesFrom(handoverModules)) refuses a Company without the Real Estate (sales) Module before the handler" }),
      withSales(one("refuse-a-sale-of-no-row", [], hv(mine, valid, { status: 409 }), { why: "pins handler:sale-not-found (bindings.ts): SALE_NOT_FOUND - the fixture holds no Deal" })),
      withSales(one("refuse-assoc-without-its-module", [], hv(mine, { ...valid, to: "assoc" }, { status: 403 }), { why: "to: assoc needs the assoc Module too, which the fixture does not hold" })),
      withSales(one("refuse-a-deleted-unit", [], hv(mine, valid, { status: 404 }), { why: "pins handler:unit-not-found-404 (bindings.ts)", setup: [DELETE_UNIT("101")] })),
      withSales(one("refuse-to-unknown", [], hv(mine, { ...valid, to: "sales" }, { status: 400 }))),
      withSales(one("refuse-a-buyer-share-above-whole", [], hv(mine, { ...valid, buyers: [{ personId: NOT_A_ROW, ownerShare: 10001 }] }, { status: 400 }))),
      ...validation((body, expect) => hv(mine, body, expect), valid, [["saleRef", true, "str"], ["to", true, "enum"], ["associationId", false, "str"], ["quotas", false, "arro"], ["transferDate", true, "date"], ["buyers", false, "arr"], ["residualShareHolder", false, "str"]]).map(withSales),
    ];
    sc.push(...guards(mount, () => hv(mine, valid, undefined)));
    write(`scenarios-${mount}-units-handover.json`, `POST ${P}/units/:unitId/handover`, sc);
  }
}

for (const [name, body] of files) fs.writeFileSync(`${DIR}/${name}`, JSON.stringify(body, null, 2) + "\n");
process.stderr.write(`wrote ${files.length} scenario files\n`);
