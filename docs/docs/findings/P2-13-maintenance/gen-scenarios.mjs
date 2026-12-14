// Generates the #163 write-comparator scenario files (fifteen: POST, PUT and DELETE on each of the five maintenance-request
// registrations). Run from apps/api:  node ../../docs/docs/findings/P2-13-maintenance/gen-scenarios.mjs
import fs from "node:fs";

const DIR = "scripts/p2/write-comparator";
const actors = JSON.parse(fs.readFileSync(`${DIR}/scenarios-manager-facilities-put.json`, "utf8")).actors;
const NONE = "000000000000000000000000";
const AUDIT_KEY = ["entityType", "entityId", "action"];
const NATURAL = { MaintenanceRequest: ["buildingId", "title"], AuditLog: AUDIT_KEY };
const B = (name) => ({ model: "Building", where: { name } });
const MR = (title) => ({ model: "MaintenanceRequest", where: { title } });
const PM_OFF = { model: "Entitlement", where: { capability: "pm" }, set: { status: "suspended" } };
const EMAIL = { admin: "ahmed@gmail.com", manager: "hassan.manager@hamarhomes.test" };
// The fixture's requests: Hodan Towers holds "Water leaking under bathroom sink" (an Expense and an InventoryUsage point
// at it) and "Kitchen tap dripping"; Waberi Heights "Air conditioner not cooling"; Bakara Plaza "Generator making loud
// noise". hassan (manager) is assigned Hodan Towers and Waberi Heights, sahra (managerB) Bakara Plaza.
const LEAK = "Water leaking under bathroom sink";
const TAP = "Kitchen tap dripping";
const AC = "Air conditioner not cooling";
const GEN = "Generator making loud noise";

/** The guard chain's refusals, the same request each time. */
function guards(mount, req) {
  const me = mount === "manager" ? "manager" : "admin";
  const s = (name, covers, extra, more = {}) => ({ name, covers, ...more, requests: [{ ...req(), actor: me, ...extra }] });
  const roles =
    mount === "manager"
      ? [["admin", "ADMIN"], ["global", "GLOBAL_ADMIN"], ["owner", "PROPERTY_OWNER"], ["tenant", "TENANT"]]
      : [["global", "GLOBAL_ADMIN"], ["manager", "MANAGER"], ["owner", "PROPERTY_OWNER"], ["tenant", "TENANT"]];
  return [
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
    s("refuse-membership-expired", ["guard:writable-company:MEMBERSHIP_EXPIRED"], { expect: { status: 403, code: "COMPANY_READ_ONLY", reason: "MEMBERSHIP_EXPIRED" } }, {
      why: "the harness clock is frozen at 2026-12-01T12:00:00Z on both arms (freeze-clock.cjs); an endDate in 2020 is expired against it",
      setup: [{ model: "CompanyMembership", where: { status: "ACTIVE" }, set: { endDate: "2020-01-01T00:00:00.000Z" } }],
    }),
    ...roles.map(([actor, role]) => s(`refuse-role-${role.toLowerCase().replace(/_/g, "-")}`, [`guard:role:${role}`], { actor, expect: { status: 403, code: "INSUFFICIENT_PERMISSIONS" } })),
    s("refuse-role-utility-admin", ["guard:role:UTILITY_ADMIN"], { actor: "utility", expect: { status: 403, code: "INSUFFICIENT_PERMISSIONS" } }, {
      why: "the fixture holds no UTILITY_ADMIN; one owner's role is set to it for this scenario on both arms and restored after",
      setup: [{ model: "User", where: { email: "mohamed.owner@hamarhomes.test" }, set: { role: "UTILITY_ADMIN" } }],
    }),
    ...(mount === "manager"
      ? [
          s("refuse-manager-no-building", [], { actor: "managerB", expect: { status: 403, code: "MANAGER_NO_BUILDING" } }, {
            why: "requireManagerScope: sahra's one StaffAssignment (Bakara Plaza) is made inactive on both arms, so the guard answers 403 MANAGER_NO_BUILDING (pins guard:manager-scope:MANAGER_NO_BUILDING, bindings.ts)",
            setup: [{ model: "StaffAssignment", where: { createdAt: "2026-11-18T07:52:25.837Z" }, set: { isActive: false } }],
          }),
          s("refuse-manager-building-not-found", [], { actor: "managerB", expect: { status: 404, code: "BUILDING_NOT_FOUND" } }, {
            why: "requireManagerScope: sahra's one assigned Building is soft-deleted on both arms, so the guard finds none and answers 404 BUILDING_NOT_FOUND (pins guard:manager-scope:BUILDING_NOT_FOUND, bindings.ts)",
            setup: [{ model: "Building", where: { name: "Bakara Plaza" }, set: { isDeleted: true } }],
          }),
        ]
      : []),
  ];
}

const files = [];
const write = (name, route, scenarios) => {
  const n = scenarios.reduce((k, s) => k + s.requests.length, 0);
  if (n > 90) throw new Error(`${name}: ${n} requests per arm`);
  files.push([name, { lane: "p2-core-writes", route, actors, naturalKeys: NATURAL, scenarios }]);
};
const one = (name, covers, request, more = {}) => ({ name, covers, ...more, requests: [request] });

// ======================================================================== the company router, /maintenance-requests
for (const mount of ["admin", "manager"]) {
  const me = mount === "manager" ? "manager" : "admin";
  const base = `/api/v1/${mount}/maintenance-requests`;
  const bBase = `/api/v1/${mount}/buildings/:buildingId/maintenance-requests`;
  const create = (title, extra = {}, status = 201) => ({ actor: me, method: "POST", path: bBase, params: { buildingId: B("Hodan Towers") }, body: { title, ...extra }, expect: { status } });

  // ---- POST /maintenance-requests (the Building is named in the body: no 2xx here, see bindings.ts)
  {
    const route = `POST ${base}`;
    const r = (body, expect) => ({ actor: me, method: "POST", path: base, body, expect });
    const ok = { buildingId: NONE, title: "P2 Refused" };
    const sc = [
      one("refuse-building-not-in-the-company", [], r({ buildingId: NONE, title: "P2 Nowhere" }, { status: 404 }), {
        why: "an id no Building has on either arm: 404 'Building not found', read after the zod parse (pins handler:building-not-found-404, bindings.ts)",
      }),
      mount === "admin"
        ? one("refuse-pm-suspended-before-validation", [], r({ buildingId: 5 }, { status: 403, code: "MODULE_DISABLED" }), {
            why: "the admin mount's pm write gate (requirePmForWrites) refuses a write while the Company does not hold pm, before the body is read",
            setup: [PM_OFF],
          })
        : one("pm-suspended-does-not-gate-the-manager-mount", [], r({ buildingId: NONE, title: "P2 Nowhere" }, { status: 404 }), {
            why: "Manager.Routes.ts mounts the router with no pm write gate: with pm suspended the manager's write still reaches the handler",
            setup: [PM_OFF],
          }),
      one("refuse-title-missing", ["validation:title:missing"], r({ buildingId: NONE }, { status: 400 })),
      one("refuse-title-not-a-string", ["validation:title:wrong-type"], r({ buildingId: NONE, title: 5 }, { status: 400 })),
      one("refuse-title-blank-after-trim", ["validation:title:too-short"], r({ buildingId: NONE, title: "   " }, { status: 400 })),
      one("refuse-description-not-a-string", ["validation:description:wrong-type"], r({ ...ok, description: 7 }, { status: 400 })),
      one("refuse-priority-not-a-string", ["validation:priority:wrong-type"], r({ ...ok, priority: 5 }, { status: 400 })),
      one("refuse-priority-not-one", [], r({ ...ok, priority: "SOON" }, { status: 400 })),
      one("refuse-unitId-not-a-string", ["validation:unitId:wrong-type"], r({ ...ok, unitId: 5 }, { status: 400 })),
      one("refuse-scheduledAt-not-a-date", ["validation:scheduledAt:wrong-type"], r({ ...ok, scheduledAt: {} }, { status: 400 })),
      one("refuse-buildingId-missing", ["validation:buildingId:missing"], r({ title: "P2 Refused" }, { status: 400 })),
      one("refuse-buildingId-not-a-string", ["validation:buildingId:wrong-type"], r({ buildingId: 5, title: "P2 Refused" }, { status: 400 })),
      one("refuse-buildingId-blank", ["validation:buildingId:too-short"], r({ buildingId: "  ", title: "P2 Refused" }, { status: 400 })),
      one("refuse-body-not-an-object", ["validation:body:not-an-object"], r(["x"], { status: 400 })),
      ...guards(mount, () => r(ok, undefined)),
    ];
    write(`scenarios-${mount}-maintenance-requests.json`, route, sc);
  }

  // ---- PUT /maintenance-requests/:maintenanceId
  {
    const route = `PUT ${base}/:maintenanceId`;
    const put = (title, body, expect) => ({ actor: me, method: "PUT", path: `${base}/:maintenanceId`, params: { maintenanceId: MR(title) }, body, expect });
    const sc = [
      {
        name: "update-title-status-and-priority",
        covers: ["handler:2xx"],
        why: "the request is created IN THIS SCENARIO (the building router's POST, auxiliary), so its clock columns are masked as one scenario's writes",
        requests: [create("P2 Edit A"), put("P2 Edit A", { title: "P2 Edit A, renamed", status: "IN_PROGRESS", priority: "HIGH" }, { status: 200 })],
      },
      { name: "update-schedule-and-complete", covers: ["handler:2xx"], requests: [create("P2 Edit B", { description: "needs a plumber" }), put("P2 Edit B", { scheduledAt: "2026-12-03T10:00:00.000Z", completedAt: "2026-12-04T10:00:00.000Z", status: "COMPLETED" }, { status: 200 })] },
      { name: "update-html-significant-characters", covers: ["handler:2xx"], why: "sanitizeAll rewrites HTML-significant characters before the handler stores them", requests: [create("P2 Edit C"), put("P2 Edit C", { description: 'Pipe <b>&</b> "valve"' }, { status: 200 })] },
      { name: "update-blank-description-not-written", covers: ["handler:2xx"], why: "optionalTrimmed makes a blank description undefined, and the handler writes only defined keys", requests: [create("P2 Edit D", { description: "kept" }), put("P2 Edit D", { description: "   ", priority: "LOW" }, { status: 200 })] },
      one("update-clear-unit-and-assignee", ["handler:2xx"], put(AC, { unitId: null, assignedToId: null }, { status: 200 }), {
        why: "an untouched fixture request (Waberi Heights, on a Unit and assigned): null clears both with no lookup - the body-id case that IS comparable",
      }),
      one("refuse-unit-not-in-the-building", [], put(TAP, { unitId: NONE }, { status: 400 }), { why: "an id no Unit has on either arm (pins handler:unit-not-in-building-400, bindings.ts)" }),
      one("refuse-assignee-not-in-the-company", [], put(TAP, { assignedToId: NONE }, { status: 400 }), { why: "an id no User has on either arm (pins handler:assignee-not-in-company-400, bindings.ts)" }),
      one("refuse-soft-deleted-request", [], put(GEN, { title: "P2 Refused" }, { status: 404 }), {
        why: "the request is soft-deleted by a setup edit on both arms: the lookup finds no live request (pins handler:not-found-404, bindings.ts)",
        setup: [{ model: "MaintenanceRequest", where: { title: GEN }, set: { isDeleted: true } }],
      }),
      ...(mount === "manager"
        ? [one("refuse-request-outside-scope", [], put(GEN, { title: "P2 Refused" }, { status: 403, code: "BUILDING_ACCESS_DENIED" }), { why: "a request in Bakara Plaza, outside hassan's assignments: found, then refused 403 (pins handler:request-outside-scope-403, bindings.ts)" })]
        : [one("refuse-pm-suspended-before-validation", [], put(TAP, { status: 5 }, { status: 403, code: "MODULE_DISABLED" }), { why: "the admin mount's pm write gate refuses before the body is read", setup: [PM_OFF] })]),
      one("refuse-empty-body", [], put(TAP, {}, { status: 400 }), { why: "maintenanceUpdateSchema's refine: at least one field" }),
      one("refuse-title-not-a-string", ["validation:title:wrong-type"], put(TAP, { title: 5 }, { status: 400 })),
      one("refuse-title-blank-after-trim", ["validation:title:too-short"], put(TAP, { title: "   " }, { status: 400 })),
      one("refuse-description-not-a-string", ["validation:description:wrong-type"], put(TAP, { description: 7 }, { status: 400 })),
      one("refuse-status-not-a-string", ["validation:status:wrong-type"], put(TAP, { status: 5 }, { status: 400 })),
      one("refuse-status-not-one", [], put(TAP, { status: "DONE" }, { status: 400 })),
      one("refuse-priority-not-a-string", ["validation:priority:wrong-type"], put(TAP, { priority: 5 }, { status: 400 })),
      one("refuse-unitId-not-a-string", ["validation:unitId:wrong-type"], put(TAP, { unitId: 5 }, { status: 400 })),
      one("refuse-assignedToId-not-a-string", ["validation:assignedToId:wrong-type"], put(TAP, { assignedToId: 5 }, { status: 400 })),
      one("refuse-scheduledAt-not-a-date", ["validation:scheduledAt:wrong-type"], put(TAP, { scheduledAt: {} }, { status: 400 })),
      one("refuse-completedAt-not-a-date", ["validation:completedAt:wrong-type"], put(TAP, { completedAt: {} }, { status: 400 })),
      one("refuse-body-not-an-object", ["validation:body:not-an-object"], put(TAP, ["x"], { status: 400 })),
      ...guards(mount, () => put(TAP, { title: "P2 Refused" }, undefined)),
      {
        name: "partial-failure-audit-write",
        covers: [],
        why: "updateCompanyMaintenanceRequest changes the request, THEN writes the AuditLog, with no transaction: a failing audit write leaves the change and answers 500. The fault (AuditLog.create, arm-hooks.ts) holds for every request of the scenario, so the auxiliary create fails its own audit write too: the scenario ends with the request inserted (and edited) and no AuditLog (pins handler:audit-write-fails-after-row, bindings.ts)",
        fault: "AuditLog.create",
        requests: [create("P2 Half Edited", {}, 500), put("P2 Half Edited", { status: "IN_PROGRESS" }, { status: 500 })],
      },
    ];
    write(`scenarios-${mount}-maintenance-requests-put.json`, route, sc);
  }

  // ---- DELETE /maintenance-requests/:maintenanceId
  {
    const route = `DELETE ${base}/:maintenanceId`;
    const del = (title, expect) => ({ actor: me, method: "DELETE", path: `${base}/:maintenanceId`, params: { maintenanceId: MR(title) }, expect });
    const sc = [
      { name: "delete-own-request", covers: ["handler:2xx"], requests: [create("P2 Delete A"), del("P2 Delete A", { status: 200 })] },
      one("delete-a-fixture-request-with-costs", ["handler:2xx"], del(LEAK, { status: 200 }), {
        why: "the fixture request an Expense and an InventoryUsage point at (on the full fixture; neither model is loaded on the arms): it is marked deleted and nothing else changes - the money check is core-writes' observation of the same DELETE",
      }),
      { name: "refuse-deleted-twice", covers: [], why: "the second DELETE of the same request finds no live one: 404", requests: [create("P2 Delete B"), del("P2 Delete B", { status: 200 }), del("P2 Delete B", { status: 404 })] },
      one("refuse-soft-deleted-request", [], del(GEN, { status: 404 }), { why: "pins handler:not-found-404 (bindings.ts)", setup: [{ model: "MaintenanceRequest", where: { title: GEN }, set: { isDeleted: true } }] }),
      ...(mount === "manager"
        ? [one("refuse-request-outside-scope", [], del(GEN, { status: 403, code: "BUILDING_ACCESS_DENIED" }), { why: "a request in Bakara Plaza, outside hassan's assignments (pins handler:request-outside-scope-403, bindings.ts)" })]
        : [one("refuse-pm-suspended-before-validation", [], del(TAP, { status: 403, code: "MODULE_DISABLED" }), { why: "the admin mount's pm write gate refuses the write", setup: [PM_OFF] })]),
      ...guards(mount, () => del(TAP, undefined)),
      {
        name: "partial-failure-audit-write",
        covers: [],
        why: "the request is marked deleted, THEN createAuditLog, no transaction: a failing audit write leaves it deleted and answers 500 (the auxiliary create fails its audit write too) (pins handler:audit-write-fails-after-row, bindings.ts)",
        fault: "AuditLog.create",
        requests: [create("P2 Half Deleted", {}, 500), del("P2 Half Deleted", { status: 500 })],
      },
    ];
    write(`scenarios-${mount}-maintenance-requests-delete.json`, route, sc);
  }
}

// ======================================================================== the building router, three registrations
const MOUNTS = [
  { key: "admin", base: "/api/v1/admin/buildings/:buildingId/maintenance-requests", param: "buildingId", slug: "admin-buildings", me: "admin" },
  { key: "branches", base: "/api/v1/admin/branches/:branchId/maintenance-requests", param: "branchId", slug: "admin-branches", me: "admin" },
  { key: "manager", base: "/api/v1/manager/buildings/:buildingId/maintenance-requests", param: "buildingId", slug: "manager-buildings", me: "manager" },
];
for (const m of MOUNTS) {
  const manager = m.key === "manager";
  const mountOf = manager ? "manager" : "admin";
  const p = (bld) => ({ [m.param]: B(bld) });
  const post = (bld, body, expect) => ({ actor: m.me, method: "POST", path: m.base, params: p(bld), body, expect });
  const create = (title, extra = {}, status = 201) => post("Hodan Towers", { title, ...extra }, { status });
  const tag = m.key === "branches" ? "Br" : manager ? "M" : "Bu";

  // ---- POST
  {
    const route = `POST ${m.base}`;
    const sc = [
      one("create-title-only", ["handler:2xx"], post("Hodan Towers", { title: `P2 ${tag} Leak` }, { status: 201 }), {
        why: "the defaults: OPEN, MEDIUM, no unit, no description (null), reported by the actor; one AuditLog; the staff alerts read the settings and send nothing (both channels off)",
      }),
      one("create-every-field", ["handler:2xx"], post("Waberi Heights", { title: `P2 ${tag} Lift`, description: "  The lift stops between floors  ", priority: "URGENT", scheduledAt: "2026-12-05T09:00:00.000Z" }, { status: 201 })),
      one("create-html-significant-characters", ["handler:2xx"], post("Hodan Towers", { title: `P2 ${tag} <b>Door</b> & lock` }, { status: 201 }), { why: "sanitizeAll rewrites HTML-significant characters before the handler stores them" }),
      one("create-blank-description-is-null", ["handler:2xx"], post("Hodan Towers", { title: `P2 ${tag} Blank`, description: "   ", scheduledAt: null }, { status: 201 }), {
        why: "optionalTrimmed makes a blank description undefined and the handler stores `?? null`; a null scheduledAt is not written",
      }),
      one("refuse-unit-not-in-the-building", [], post("Hodan Towers", { title: "P2 Refused", unitId: NONE }, { status: 400 }), { why: "an id no Unit has on either arm (pins handler:unit-not-in-building-400, bindings.ts)" }),
      ...(manager
        ? [
            one("refuse-building-outside-scope", [], post("Bakara Plaza", { title: 5 }, { status: 403, code: "BUILDING_ACCESS_DENIED" }), {
              why: "Bakara Plaza is not hassan's: refused 403 before the Building or the body is read (pins handler:building-outside-scope-403, bindings.ts)",
            }),
          ]
        : [
            one("refuse-building-soft-deleted", [], post("Afgooye Homes", { title: 5 }, { status: 404 }), {
              why: "the Building is soft-deleted by a setup edit on both arms: 404 'Building not found', BEFORE the invalid body's 400 (pins handler:building-not-found-404, bindings.ts)",
              setup: [{ model: "Building", where: { name: "Afgooye Homes" }, set: { isDeleted: true } }],
            }),
            one("refuse-pm-suspended-before-validation", [], post("Hodan Towers", { title: 5 }, { status: 403, code: "MODULE_DISABLED" }), { why: "the admin mount's pm write gate refuses before the body is read", setup: [PM_OFF] }),
          ]),
      one("refuse-title-missing", ["validation:title:missing"], post("Hodan Towers", { description: "no title" }, { status: 400 })),
      one("refuse-title-not-a-string", ["validation:title:wrong-type"], post("Hodan Towers", { title: 5 }, { status: 400 })),
      one("refuse-title-blank-after-trim", ["validation:title:too-short"], post("Hodan Towers", { title: "   " }, { status: 400 })),
      one("refuse-description-not-a-string", ["validation:description:wrong-type"], post("Hodan Towers", { title: "P2 Refused", description: 7 }, { status: 400 })),
      one("refuse-priority-not-a-string", ["validation:priority:wrong-type"], post("Hodan Towers", { title: "P2 Refused", priority: 5 }, { status: 400 })),
      one("refuse-unitId-not-a-string", ["validation:unitId:wrong-type"], post("Hodan Towers", { title: "P2 Refused", unitId: 5 }, { status: 400 })),
      one("refuse-scheduledAt-not-a-date", ["validation:scheduledAt:wrong-type"], post("Hodan Towers", { title: "P2 Refused", scheduledAt: {} }, { status: 400 })),
      one("refuse-body-not-an-object", ["validation:body:not-an-object"], post("Hodan Towers", ["x"], { status: 400 })),
      ...guards(mountOf, () => post("Hodan Towers", { title: "P2 Refused" }, undefined)),
      one("partial-failure-audit-write", [], post("Hodan Towers", { title: `P2 ${tag} Half` }, { status: 500 }), {
        why: "maintenanceRequest.create, THEN createAuditLog, no transaction: a failing audit write leaves the row and answers 500 (pins handler:audit-write-fails-after-row, bindings.ts)",
        fault: "AuditLog.create",
      }),
    ];
    write(`scenarios-${m.slug}-maintenance-requests.json`, route, sc);
  }

  // ---- PUT
  {
    const route = `PUT ${m.base}/:maintenanceId`;
    const put = (bld, title, body, expect) => ({ actor: m.me, method: "PUT", path: `${m.base}/:maintenanceId`, params: { ...p(bld), maintenanceId: MR(title) }, body, expect });
    const H = (title, body, expect) => put("Hodan Towers", title, body, expect);
    const sc = [
      {
        name: "update-title-status-and-priority",
        covers: ["handler:2xx"],
        why: "the request is created IN THIS SCENARIO (auxiliary), so its clock columns are masked as one scenario's writes",
        requests: [create("P2 Edit A"), H("P2 Edit A", { title: "P2 Edit A, renamed", status: "IN_PROGRESS", priority: "HIGH" }, { status: 200 })],
      },
      { name: "update-schedule-and-complete", covers: ["handler:2xx"], requests: [create("P2 Edit B", { description: "needs a plumber" }), H("P2 Edit B", { scheduledAt: "2026-12-03T10:00:00.000Z", completedAt: "2026-12-04T10:00:00.000Z", status: "COMPLETED" }, { status: 200 })] },
      { name: "update-html-significant-characters", covers: ["handler:2xx"], requests: [create("P2 Edit C"), H("P2 Edit C", { description: 'Pipe <b>&</b> "valve"' }, { status: 200 })] },
      { name: "update-blank-description-not-written", covers: ["handler:2xx"], requests: [create("P2 Edit D", { description: "kept" }), H("P2 Edit D", { description: "   ", priority: "LOW" }, { status: 200 })] },
      one("update-clear-unit-and-assignee", ["handler:2xx"], put("Waberi Heights", AC, { unitId: null, assignedToId: null }, { status: 200 }), {
        why: "an untouched fixture request (Waberi Heights, on a Unit and assigned): null clears both with no lookup",
      }),
      one("refuse-request-in-another-building", [], H(GEN, { title: "P2 Refused" }, { status: 404 }), {
        why: "Bakara Plaza's request addressed under Hodan Towers: the lookup is by request, Building and Company (pins handler:request-in-another-building-404, bindings.ts)",
      }),
      one("refuse-unit-not-in-the-building", [], H(TAP, { unitId: NONE }, { status: 400 }), { why: "pins handler:unit-not-in-building-400 (bindings.ts)" }),
      one("refuse-assignee-not-in-the-company", [], H(TAP, { assignedToId: NONE }, { status: 400 }), { why: "pins handler:assignee-not-in-company-400 (bindings.ts)" }),
      one("refuse-soft-deleted-request", [], H(LEAK, { title: "P2 Refused" }, { status: 404 }), {
        why: "pins handler:not-found-404 (bindings.ts)",
        setup: [{ model: "MaintenanceRequest", where: { title: LEAK }, set: { isDeleted: true } }],
      }),
      ...(manager
        ? [one("refuse-building-outside-scope", [], put("Bakara Plaza", GEN, { status: 5 }, { status: 403, code: "BUILDING_ACCESS_DENIED" }), { why: "Bakara Plaza is not hassan's: refused 403 before the body is read (pins handler:building-outside-scope-403, bindings.ts)" })]
        : [one("refuse-pm-suspended-before-validation", [], H(TAP, { status: 5 }, { status: 403, code: "MODULE_DISABLED" }), { why: "the admin mount's pm write gate refuses before the body is read", setup: [PM_OFF] })]),
      one("refuse-empty-body", [], H(TAP, {}, { status: 400 }), { why: "maintenanceUpdateSchema's refine: at least one field" }),
      one("refuse-title-not-a-string", ["validation:title:wrong-type"], H(TAP, { title: 5 }, { status: 400 })),
      one("refuse-title-blank-after-trim", ["validation:title:too-short"], H(TAP, { title: "   " }, { status: 400 })),
      one("refuse-description-not-a-string", ["validation:description:wrong-type"], H(TAP, { description: 7 }, { status: 400 })),
      one("refuse-status-not-a-string", ["validation:status:wrong-type"], H(TAP, { status: 5 }, { status: 400 })),
      one("refuse-priority-not-a-string", ["validation:priority:wrong-type"], H(TAP, { priority: 5 }, { status: 400 })),
      one("refuse-unitId-not-a-string", ["validation:unitId:wrong-type"], H(TAP, { unitId: 5 }, { status: 400 })),
      one("refuse-assignedToId-not-a-string", ["validation:assignedToId:wrong-type"], H(TAP, { assignedToId: 5 }, { status: 400 })),
      one("refuse-scheduledAt-not-a-date", ["validation:scheduledAt:wrong-type"], H(TAP, { scheduledAt: {} }, { status: 400 })),
      one("refuse-completedAt-not-a-date", ["validation:completedAt:wrong-type"], H(TAP, { completedAt: {} }, { status: 400 })),
      one("refuse-body-not-an-object", ["validation:body:not-an-object"], H(TAP, ["x"], { status: 400 })),
      ...guards(mountOf, () => H(TAP, { title: "P2 Refused" }, undefined)),
      {
        name: "partial-failure-audit-write",
        covers: [],
        why: "updateMaintenanceRequest changes the request, THEN writes the AuditLog, with no transaction: a failing audit write leaves the change and answers 500 (the auxiliary create fails its audit write too) (pins handler:audit-write-fails-after-row, bindings.ts)",
        fault: "AuditLog.create",
        requests: [create("P2 Half Edited", {}, 500), H("P2 Half Edited", { status: "IN_PROGRESS" }, { status: 500 })],
      },
    ];
    write(`scenarios-${m.slug}-maintenance-requests-put.json`, route, sc);
  }

  // ---- DELETE
  {
    const route = `DELETE ${m.base}/:maintenanceId`;
    const del = (bld, title, expect) => ({ actor: m.me, method: "DELETE", path: `${m.base}/:maintenanceId`, params: { ...p(bld), maintenanceId: MR(title) }, expect });
    const H = (title, expect) => del("Hodan Towers", title, expect);
    const sc = [
      { name: "delete-own-request", covers: ["handler:2xx"], requests: [create("P2 Delete A"), H("P2 Delete A", { status: 200 })] },
      one("delete-a-fixture-request-with-costs", ["handler:2xx"], H(LEAK, { status: 200 }), {
        why: "the fixture request an Expense and an InventoryUsage point at (on the full fixture; neither model is loaded on the arms): it is marked deleted and nothing else changes - the money check is core-writes' observation of the same DELETE",
      }),
      { name: "refuse-deleted-twice", covers: [], requests: [create("P2 Delete B"), H("P2 Delete B", { status: 200 }), H("P2 Delete B", { status: 404 })] },
      one("refuse-request-in-another-building", [], H(GEN, { status: 404 }), { why: "pins handler:request-in-another-building-404 (bindings.ts)" }),
      one("refuse-soft-deleted-request", [], H(TAP, { status: 404 }), { why: "pins handler:not-found-404 (bindings.ts)", setup: [{ model: "MaintenanceRequest", where: { title: TAP }, set: { isDeleted: true } }] }),
      ...(manager
        ? [one("refuse-building-outside-scope", [], del("Bakara Plaza", GEN, { status: 403, code: "BUILDING_ACCESS_DENIED" }), { why: "pins handler:building-outside-scope-403 (bindings.ts)" })]
        : [one("refuse-pm-suspended-before-validation", [], H(TAP, { status: 403, code: "MODULE_DISABLED" }), { why: "the admin mount's pm write gate refuses the write", setup: [PM_OFF] })]),
      ...guards(mountOf, () => H(TAP, undefined)),
      {
        name: "partial-failure-audit-write",
        covers: [],
        why: "the request is marked deleted, THEN createAuditLog, no transaction: a failing audit write leaves it deleted and answers 500 (the auxiliary create fails its audit write too) (pins handler:audit-write-fails-after-row, bindings.ts)",
        fault: "AuditLog.create",
        requests: [create("P2 Half Deleted", {}, 500), H("P2 Half Deleted", { status: 500 })],
      },
    ];
    write(`scenarios-${m.slug}-maintenance-requests-delete.json`, route, sc);
  }
}

for (const [name, body] of files) {
  fs.writeFileSync(`${DIR}/${name}`, JSON.stringify(body, null, 2) + "\n");
  process.stdout.write(`${name}: ${body.scenarios.length} scenarios, ${body.scenarios.reduce((k, s) => k + s.requests.length, 0)} requests per arm\n`);
}
