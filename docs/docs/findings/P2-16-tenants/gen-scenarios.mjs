// Generates the #203 (P2-16) write-comparator scenario files: pm's twelve tenant writes, six per mount (create, bulk
// import, a portal login, edit, delete, a document upload). Run from apps/api:
//   node ../../docs/docs/findings/P2-16-tenants/gen-scenarios.mjs
//
// The fixture (sukaan_b23_test, one Company "Hamar Homes"): 32 Tenants, every one on an ACTIVE Lease (so a fixture
// Tenant's delete is refused 400), three of them with a portal login (Hodan Abdi Farah, Yusuf Omar Mohamud, Asha Ahmed
// Jama). hassan (the manager actor) is assigned Hodan Towers and Waberi Heights; a Tenant leased only in Bakara Plaza
// (Bashir Mohamed Yusuf, among others) is outside his scope (SECURITY #26). No fixture Tenant has a Person yet.
//
// Each file is one lane run (a fresh database per route). Every 2xx writes its OWN Tenant: an edit takes a fixture
// Tenant no other scenario of the file touches, and a delete removes a fixture Tenant whose Lease a setup edit expired.
//
// What no scenario sends (src/gateway/tenants-handover.test.ts records each at the pin and replays it at HEAD): a portal
// login's 2xx (a bcrypt hash with a random salt), a document's 2xx (the fallback store names the file with a nanoid), a
// body naming a login by userId, an edit naming a userId no User has (a 500 on both arms), and a create's 2xx: its
// AuditLog description is `Created operational tenant record <new id>`, and the frozen judge names an id only as a whole
// value (dry run 2). Each create the comparator sends is therefore a declared fault at AuditLog.create: every row the
// create writes before its audit is compared, and the audit row's absence.
import fs from "node:fs";

const DIR = "scripts/p2/write-comparator";
const actors = JSON.parse(fs.readFileSync(`${DIR}/scenarios-manager-facilities-put.json`, "utf8")).actors;
const NONE = "000000000000000000000000";
const PM_OFF = { model: "Entitlement", where: { capability: "pm" }, set: { status: "suspended" } };
const EMAIL = { admin: "ahmed@gmail.com", manager: "hassan.manager@hamarhomes.test" };
const TEN = (displayName) => ({ model: "Tenant", where: { displayName } });
const KEYS = {
  Tenant: ["companyId", "displayName"],
  Person: ["companyId", "name"],
  AuditLog: ["entityType", "entityId", "action"],
  User: ["email"],
  Document: ["companyId", "fileName", "type"],
};
/** 300 characters with no repeat a compressor can use: the #117 census of a name column with no unique index. */
const incompressible = (n) => {
  let s = "";
  let x = 2463534242;
  while (s.length < n) {
    x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
    s += "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"[x % 62];
  }
  return s;
};
const LONG = `P2-16 ${incompressible(300)}`;
// The fixture Tenants each scenario edits (no two scenarios of one file share one). In hassan's scope: leased in Hodan
// Towers or Waberi Heights. Outside it: leased only in Bakara Plaza.
const IN_SCOPE = ["Abdullahi Ismail Aden", "Mustafe Abdi Nur", "Fartun Ali Mohamed", "Abdiweli Hassan Farah", "Najma Yusuf Ahmed", "Abdirashid Omar Warsame", "Mahad Abdullahi Jama", "Ubah Mohamed Hirsi", "Guled Ahmed Hussein", "Zamzam Abdullahi Omar"];
const OUT_OF_SCOPE = "Bashir Mohamed Yusuf";
const HAS_LOGIN = "Hodan Abdi Farah";

/** The guard chain's refusals, the same request each time (the shape of P2-14's). */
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
  const names = scenarios.map((s) => s.name);
  const dup = names.find((x, i) => names.indexOf(x) !== i);
  if (dup) throw new Error(`${name}: scenario ${dup} twice`);
  files.push([name, { lane: "p2-core-writes", route, actors, naturalKeys: KEYS, scenarios }]);
};
const one = (name, covers, request, more = {}) => ({ name, covers, ...more, requests: [request] });
const wrongTypes = (r, fields) => fields.map(([f, v]) => one(`refuse-${f}-wrong-type`, [`validation:${f}:wrong-type`], r({ [f]: v }, { status: 400 })));
const pmOff = (mount, request, why) =>
  mount === "admin" ? [one("refuse-pm-suspended-before-validation", [], { ...request, expect: { status: 403, code: "MODULE_DISABLED" } }, { why: why ?? "the admin mount's pm write gate refuses before the body is read (pins guard:pm-write-gate:MODULE_DISABLED, bindings.ts)", setup: [PM_OFF] })] : [];
const TEXT_FIELDS = ["userId", "displayName", "title", "gender", "contactEmail", "contactPhone", "idType", "photoUrl", "emergencyContactName", "emergencyContactPhone", "reference2Name", "reference2Phone", "occupation", "employer", "nationalId", "passportNumber", "nationality", "notes"];
const CREATE_TYPES = [...TEXT_FIELDS.map((f) => [f, 5]), ["dateOfBirth", {}]];

for (const mount of ["admin", "manager"]) {
  const me = mount === "manager" ? "manager" : "admin";
  const M = mount === "manager" ? "M" : "A";
  const X = `/api/v1/${mount}/tenants`;
  const create = (body, expect) => ({ actor: me, method: "POST", path: X, body, expect });

  // ======================================================================== POST /tenants
  {
    const sc = [
      one("create-a-tenant-then-the-audit-write-fails", [], create({ displayName: `P2-16 ${M} Faadumo Warsame`, title: "Ms", gender: "FEMALE", contactEmail: `p2-16.${M.toLowerCase()}.faadumo@hamarhomes.test`, contactPhone: "+252610001601", idType: "NATIONAL_ID", nationalId: `SO-P2-16-${M}1`, nationality: "Somali", occupation: "Trader", employer: "Bakaara Market", dateOfBirth: "1990-05-01", emergencyContactName: "Cali Warsame", emergencyContactPhone: "+252610001602", reference2Name: "Hodan Nuur", reference2Phone: "+252610001603", notes: "Walk-in" }, { status: 500 }), { fault: "AuditLog.create", why: "WRITTEN AS A DECLARED FAULT (bindings.ts: the 2xx is the handover test's, its audit description carries the new id): every column the create writes before its audit is compared" }),
      one("create-by-phone-alone-then-the-audit-write-fails", [], create({ contactPhone: `+25261000${M === "A" ? "1611" : "1612"}` }, { status: 500 }), { fault: "AuditLog.create", why: "WRITTEN AS A DECLARED FAULT (bindings.ts: the 2xx is the handover test's, its audit description carries the new id): the lowest bar the refine allows: one of six things; a phone alone is how a tenant is taken at a desk" }),
      one("create-trimmed-and-blank-as-absent-then-the-audit-write-fails", [], create({ displayName: `  P2-16 ${M} Trimmed  `, occupation: "   ", notes: null }, { status: 500 }), { fault: "AuditLog.create", why: "WRITTEN AS A DECLARED FAULT (bindings.ts: the 2xx is the handover test's, its audit description carries the new id): optionalTrimmed: text is trimmed, a blank or null field is absent" }),
      one("create-html-significant-characters-then-the-audit-write-fails", [], create({ displayName: `P2-16 ${M} Hodan & Sons <Ltd>` }, { status: 500 }), { fault: "AuditLog.create", why: "WRITTEN AS A DECLARED FAULT (bindings.ts: the 2xx is the handover test's, its audit description carries the new id): sanitizeAll rewrites & and < before the handler stores them" }),
      one("create-a-name-over-two-hundred-then-the-audit-write-fails", [], create({ displayName: `${LONG}${M}` }, { status: 500 }), { fault: "AuditLog.create", why: "WRITTEN AS A DECLARED FAULT (bindings.ts: the 2xx is the handover test's, its audit description carries the new id): #117 census: Tenant.displayName and Person.name carry no unique index on either engine, so 306 characters are stored, not refused (plan 03 section 4)" }),
      one("refuse-nothing-to-identify", [], create({ occupation: "Teacher" }, { status: 400 }), { why: "the schema's refine: none of the six identifying fields (pins handler:nothing-to-identify-400, bindings.ts)" }),
      one("refuse-user-not-found", [], create({ displayName: `P2-16 ${M} Nobody's`, userId: NONE }, { status: 400 }), { why: "an id no User has on either arm: 'User not found', which the catch answers 400 (pins handler:user-not-found-400, bindings.ts)" }),
      one("partial-failure-audit-write", [], create({ displayName: `P2-16 ${M} Audit Fails` }, { status: 500 }), {
        why: "the Tenant and its Person are written, THEN createAuditLog fails (a declared fault at AuditLog.create, both arms): 500, both rows stay, no audit row (pins handler:audit-write-fails-after-row, bindings.ts)",
        fault: "AuditLog.create",
      }),
      mount === "admin"
        ? pmOff(mount, create({ displayName: 5 }))[0]
        : one("pm-suspended-does-not-gate-the-manager-mount", [], create({ displayName: `P2-16 ${M} PM Off` }, { status: 500 }), { fault: "AuditLog.create", why: "WRITTEN AS A DECLARED FAULT (its 2xx audit description carries the new id): the Tenant and Person are written past the gate, so Manager.Routes.ts mounts the router with no pm write gate: with pm suspended the manager's create still writes", setup: [PM_OFF] }),
      one("refuse-body-not-an-object", ["validation:body:not-an-object"], create(["x"], { status: 400 }), { why: "an array body is read as an object keyed by index: nothing identifies a tenant, 400" }),
      ...wrongTypes((body, expect) => create({ displayName: `P2-16 ${M} Typed`, ...body }, expect), CREATE_TYPES),
      ...guards(mount, () => create({ displayName: `P2-16 ${M} Refused` }, undefined)),
    ];
    write(`scenarios-${mount}-tenants-post.json`, `POST ${X}`, sc);
  }

  // ======================================================================== POST /tenants/import
  {
    const imp = (body, expect) => ({ actor: me, method: "POST", path: `${X}/import`, body, expect });
    const sc = [
      one("import-three", ["handler:2xx"], imp({ tenants: [{ displayName: `P2-16 ${M} Import One`, contactPhone: "+252610001621" }, { displayName: `P2-16 ${M} Import Two`, nationalId: `SO-P2-16-${M}22` }, { displayName: `P2-16 ${M} Import Three`, dateOfBirth: "1985-01-31" }] }, { status: 200 })),
      one("import-one-row-refused", ["handler:2xx"], imp({ tenants: [{ displayName: `P2-16 ${M} Import Kept` }, { displayName: `P2-16 ${M} Import Refused`, userId: NONE }] }, { status: 200 }), {
        why: "the second row names a userId no User has: it fails alone ('User not found', counted with its index), the first row is written (pins handler:row-refused-counted, bindings.ts)",
      }),
      one("refuse-a-row-with-nothing-to-identify", [], imp({ tenants: [{ displayName: `P2-16 ${M} Import Never` }, { occupation: "Teacher" }] }, { status: 400 }), { why: "the row schema's refine refuses the whole body, nothing written (pins handler:a-row-with-nothing-to-identify-400, bindings.ts)" }),
      one("partial-failure-audit-write", [], imp({ tenants: [{ displayName: `P2-16 ${M} Import Audit Fails` }] }, { status: 500 }), {
        why: "the rows commit, THEN createAuditLog fails (a declared fault at AuditLog.create, both arms): 500, the rows stay, no audit row (pins handler:audit-write-fails-after-commit, bindings.ts)",
        fault: "AuditLog.create",
      }),
      ...pmOff(mount, imp({ tenants: 5 })),
      one("refuse-tenants-missing", ["validation:tenants:missing"], imp({}, { status: 400 })),
      one("refuse-tenants-wrong-type", ["validation:tenants:wrong-type"], imp({ tenants: 5 }, { status: 400 }), { why: "run.ts tagMet's wrong-type shape is a value that is neither a string nor null: a number (dry run 3: a string was sent, refused 400 identically, but not a wrong-type shape)" }),
      one("refuse-tenants-a-string", [], imp({ tenants: "x" }, { status: 400 }), { why: "a string where the array goes: 400 on tenants (kept from dry run 3)" }),
      one("refuse-tenants-too-short", ["validation:tenants:too-short"], imp({ tenants: [] }, { status: 400 })),
      one("refuse-body-not-an-object", ["validation:body:not-an-object"], imp(["x"], { status: 400 })),
      ...guards(mount, () => imp({ tenants: [{ displayName: `P2-16 ${M} Import Refused` }] }, undefined)),
    ];
    write(`scenarios-${mount}-tenants-import.json`, `POST ${X}/import`, sc);
  }

  // ======================================================================== POST /tenants/:tenantId/create-user
  {
    const cu = (who, body, expect) => ({ actor: me, method: "POST", path: `${X}/:tenantId/create-user`, params: { tenantId: TEN(who) }, body, expect });
    const ok = (email) => ({ name: "P2-16 Portal", email, password: "p2-16-password" });
    const T = IN_SCOPE[0];
    const sc = [
      one("refuse-tenant-already-has-a-login", [], cu(HAS_LOGIN, ok(`p2-16.${M.toLowerCase()}.taken@hamarhomes.test`), { status: 400 }), { why: "pins handler:already-has-a-login-400 (bindings.ts)" }),
      one("refuse-email-already-registered", [], cu(T, ok("AHMED@gmail.com"), { status: 400 }), { why: "the email is lower-cased, then found on the administrator's login (pins handler:email-registered-400, bindings.ts)" }),
      one("refuse-tenant-not-found", [], cu(IN_SCOPE[1], ok(`p2-16.${M.toLowerCase()}.gone@hamarhomes.test`), { status: 404 }), {
        why: "the Tenant is soft-deleted by a setup edit on both arms (pins handler:not-found-404, bindings.ts)",
        setup: [{ model: "Tenant", where: { displayName: IN_SCOPE[1] }, set: { isDeleted: true } }],
      }),
      ...(mount === "manager"
        ? [one("refuse-tenant-outside-scope", [], cu(OUT_OF_SCOPE, ok("p2-16.m.outside@hamarhomes.test"), { status: 403, code: "BUILDING_ACCESS_DENIED" }), { why: "a Tenant leased only in Bakara Plaza, outside hassan's assignments: found, then refused 403 (SECURITY #26; pins handler:tenant-outside-scope-403, bindings.ts)" })]
        : []),
      one("refuse-email-not-an-email", [], cu(T, ok("not-an-email"), { status: 400 })),
      ...pmOff(mount, cu(T, { name: 5 })),
      one("refuse-name-missing", ["validation:name:missing"], cu(T, { email: "p2-16.x@hamarhomes.test", password: "p2-16-password" }, { status: 400 })),
      one("refuse-name-too-short", ["validation:name:too-short"], cu(T, { ...ok("p2-16.x@hamarhomes.test"), name: "   " }, { status: 400 }), { why: "trimmed, then shorter than 1" }),
      one("refuse-email-missing", ["validation:email:missing"], cu(T, { name: "P2-16", password: "p2-16-password" }, { status: 400 })),
      one("refuse-password-missing", ["validation:password:missing"], cu(T, { name: "P2-16", email: "p2-16.x@hamarhomes.test" }, { status: 400 })),
      one("refuse-password-too-short", ["validation:password:too-short"], cu(T, { ...ok("p2-16.x@hamarhomes.test"), password: "seven77" }, { status: 400 })),
      ...wrongTypes((body, expect) => cu(T, { ...ok("p2-16.x@hamarhomes.test"), ...body }, expect), [["name", 5], ["email", 5], ["password", 5], ["phone", 5]]),
      one("refuse-body-not-an-object", ["validation:body:not-an-object"], cu(T, ["x"], { status: 400 })),
      ...guards(mount, () => cu(T, ok("p2-16.guarded@hamarhomes.test"), undefined)),
    ];
    write(`scenarios-${mount}-tenants-create-user.json`, `POST ${X}/:tenantId/create-user`, sc);
  }

  // ======================================================================== PUT /tenants/:tenantId
  {
    const put = (who, body, expect) => ({ actor: me, method: "PUT", path: `${X}/:tenantId`, params: { tenantId: TEN(who) }, body, expect });
    const [t0, t1, t2, t3, t4, t5, t6] = IN_SCOPE;
    const sc = [
      one("edit-contact-and-work", ["handler:2xx"], put(t0, { contactPhone: "+252610001631", contactEmail: `p2-16.${M.toLowerCase()}.edited@hamarhomes.test`, occupation: "Nurse", employer: "Banadir Hospital", dateOfBirth: "1988-08-08" }, { status: 200 }), { why: "the Tenant had no Person: syncTenantPerson creates it with the edited identity" }),
      one("edit-rename-and-deactivate", ["handler:2xx"], put(t1, { displayName: `${t1} (P2-16 ${M})`, isActive: false, notes: "Moved away" }, { status: 200 })),
      one("edit-the-same-login-again", ["handler:2xx"], put(HAS_LOGIN, { userId: "", notes: "P2-16 note" }, { status: 200 }), { why: "a blank userId is absent after optionalTrimmed: the linked login is kept, the note written, and the login stays with the new Person (relinkTenantLogin)" }),
      one("refuse-relink-a-linked-tenant", [], put("Yusuf Omar Mohamud", { userId: NONE }, { status: 400 }), { why: "the Tenant already has a login and the body names another id: 400 before any User is read (pins handler:already-linked-400, bindings.ts)" }),
      one("refuse-empty-body", [], put(t2, {}, { status: 400 }), { why: "the schema's refine (pins handler:empty-body-400, bindings.ts)" }),
      one("refuse-tenant-not-found", [], put(t3, { notes: "gone" }, { status: 404 }), {
        why: "the Tenant is soft-deleted by a setup edit on both arms (pins handler:not-found-404, bindings.ts)",
        setup: [{ model: "Tenant", where: { displayName: t3 }, set: { isDeleted: true } }],
      }),
      ...(mount === "manager"
        ? [one("refuse-tenant-outside-scope", [], put(OUT_OF_SCOPE, { notes: "outside" }, { status: 403, code: "BUILDING_ACCESS_DENIED" }), { why: "a Tenant leased only in Bakara Plaza: found, then refused 403, nothing written (SECURITY #26; pins handler:tenant-outside-scope-403, bindings.ts)" })]
        : []),
      one("partial-failure-audit-write", [], put(t4, { notes: "audit fails" }, { status: 500 }), {
        why: "the Tenant and its new Person are written, THEN createAuditLog fails (a declared fault at AuditLog.create, both arms): 500, both stay, no audit row (pins handler:audit-write-fails-after-row, bindings.ts)",
        fault: "AuditLog.create",
      }),
      ...pmOff(mount, put(t5, { displayName: 5 })),
      one("refuse-body-not-an-object", ["validation:body:not-an-object"], put(t5, ["x"], { status: 400 }), { why: "an array body is read as an object keyed by index: no field, the refine's 400" }),
      ...wrongTypes((body, expect) => put(t5, body, expect), [...CREATE_TYPES, ["isActive", 5]]),
      ...guards(mount, () => put(t6, { notes: "guarded" }, undefined)),
    ];
    write(`scenarios-${mount}-tenants-put.json`, `PUT ${X}/:tenantId`, sc);
  }

  // ======================================================================== DELETE /tenants/:tenantId
  {
    const mk = (name) => ({ actor: me, method: "POST", path: X, body: { displayName: name, contactPhone: "+252610001641" }, expect: { status: 201 } });
    const del = (who, expect) => ({ actor: me, method: "DELETE", path: `${X}/:tenantId`, params: { tenantId: TEN(who) }, expect });
    const sc = [
      one("delete-a-tenant-whose-lease-has-expired", ["handler:2xx"], del("Najma Yusuf Ahmed", { status: 200 }), {
        why: "every fixture Tenant is on an ACTIVE Lease: a setup edit (reverted after) marks Najma's Lease HH-2026-012 (Hodan Towers, in hassan's scope) EXPIRED on both arms. The Tenant is marked deleted and its audit row written; it has no Person, so syncTenantPerson writes none",
        setup: [{ model: "Lease", where: { contractNumber: "HH-2026-012" }, set: { status: "EXPIRED" } }],
      }),
      one("refuse-tenant-with-an-active-lease", [], del(IN_SCOPE[0], { status: 400 }), { why: "pins handler:active-lease-400 (bindings.ts)" }),
      one("refuse-tenant-not-found", [], del(IN_SCOPE[1], { status: 404 }), {
        why: "the Tenant is soft-deleted by a setup edit on both arms (pins handler:not-found-404, bindings.ts)",
        setup: [{ model: "Tenant", where: { displayName: IN_SCOPE[1] }, set: { isDeleted: true } }],
      }),
      ...(mount === "manager"
        ? [one("refuse-tenant-outside-scope", [], del(OUT_OF_SCOPE, { status: 403, code: "BUILDING_ACCESS_DENIED" }), { why: "a Tenant leased only in Bakara Plaza: refused 403 before its lease is read (SECURITY #26; pins handler:tenant-outside-scope-403, bindings.ts)" })]
        : []),
      {
        name: "partial-failure-audit-write",
        covers: [],
        why: "the fault holds for every request of the scenario: the auxiliary create writes its Tenant and Person and its audit write fails (500), then the delete marks it deleted, THEN createAuditLog fails: 500, no audit row (pins handler:audit-write-fails-after-row, bindings.ts)",
        fault: "AuditLog.create",
        requests: [{ ...mk(`P2-16 ${M} Delete Audit Fails`), expect: { status: 500 } }, del(`P2-16 ${M} Delete Audit Fails`, { status: 500 })],
      },
      ...pmOff(mount, del(IN_SCOPE[2]), "the admin mount's pm write gate refuses the write (pins guard:pm-write-gate:MODULE_DISABLED, bindings.ts)"),
      ...guards(mount, () => del(IN_SCOPE[2], undefined)),
    ];
    write(`scenarios-${mount}-tenants-delete.json`, `DELETE ${X}/:tenantId`, sc);
  }

  // ======================================================================== POST /tenants/:tenantId/documents (multipart)
  {
    const doc = (who, multipart, expect) => ({ actor: me, method: "POST", path: `${X}/:tenantId/documents`, params: { tenantId: TEN(who) }, multipart, expect });
    const TEXT = [{ name: "documentType", value: "NATIONAL_ID" }, { name: "name", value: "P2-16 ID card" }];
    const T = IN_SCOPE[0];
    const sc = [
      one("refuse-no-file", [], doc(T, TEXT, { status: 400 }), { why: "the screen's form with its text fields and no file (pins handler:no-file-400, bindings.ts)" }),
      one("refuse-a-file-in-another-field", [], doc(T, [...TEXT, { name: "photo", file: "building-cover.png", filename: "id.png", contentType: "image/png" }], { status: 400 }), { why: "upload.any() keeps it, but only a field named file or document_* is read: 400 'No document file uploaded'" }),
      one("refuse-file-content-not-its-type", [], doc(T, [...TEXT, { name: "file", file: "building-cover.png", filename: "id.pdf", contentType: "application/pdf" }], { status: 400 }), { why: "PNG bytes sent as a PDF: validateUploadedFileContent refuses before the handler (pins handler:file-content-400, bindings.ts)" }),
      one("refuse-tenant-not-found", [], doc(IN_SCOPE[1], TEXT, { status: 404 }), {
        why: "the Tenant is soft-deleted by a setup edit on both arms (pins handler:not-found-404, bindings.ts)",
        setup: [{ model: "Tenant", where: { displayName: IN_SCOPE[1] }, set: { isDeleted: true } }],
      }),
      ...(mount === "manager"
        ? [one("refuse-tenant-outside-scope", [], doc(OUT_OF_SCOPE, TEXT, { status: 403, code: "BUILDING_ACCESS_DENIED" }), { why: "SECURITY #26 (the owner's ruling of 6 Dec): a Tenant leased only in Bakara Plaza is refused 403 before the file is looked at (pins handler:tenant-outside-scope-403, bindings.ts)" })]
        : []),
      ...pmOff(mount, doc(T, TEXT)),
      ...guards(mount, () => doc(T, TEXT, undefined)),
    ];
    write(`scenarios-${mount}-tenants-documents.json`, `POST ${X}/:tenantId/documents`, sc);
  }
}

for (const [name, body] of files) fs.writeFileSync(`${DIR}/${name}`, JSON.stringify(body, null, 2) + "\n");
console.log(files.map(([n, b]) => `${n}: ${b.scenarios.length} scenarios, ${b.scenarios.reduce((k, s) => k + s.requests.length, 0)} requests`).join("\n"));
