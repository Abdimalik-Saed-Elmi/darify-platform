// Generates the #214 (P2-17) write-comparator scenario files: HRM people's six writes on the admin mount (create, edit and
// delete a Designation; create, edit and delete a staff member). Run from apps/api:
//   node ../../docs/docs/findings/P2-17-staff/gen-scenarios.mjs
//
// The fixture (sukaan_b23_test, one Company "Hamar Homes" on the Enterprise Plan, maxStaffUsers -1: every staff seat is
// free): ZERO Designations; five Employees, all MANAGER, all with an employee code (HH-001..HH-005) and three payroll lines
// each. Two of them have a login: Hassan Abdi Warsame (hassan.manager@hamarhomes.test - the comparator's `manager` actor)
// and Sahra Mohamed Ali (sahra.manager@hamarhomes.test - `managerB`, which no admin-mount guard scenario uses). Ali Farah
// Jama, Maryan Abdi Yusuf and Abdiqani Nur Mohamed have no login and no email.
//
// Each file is one lane run (a fresh database per route), its scenarios in order on one database. Every 2xx writes its OWN
// row: a Designation's edit or delete addresses one its own auxiliary POST created (the fixture holds none); a staff edit
// takes a fixture Employee no other scenario of the file writes, or one its auxiliary POST created.
//
// What no scenario sends (src/gateway/hr-people-handover.test.ts records each at the pin and replays it at HEAD): a staff
// login's 2xx (the User row's bcrypt hash has a random salt), the Employee write failing AFTER the login (the login it
// leaves holds that hash), a body naming a row by id (a designationId), and ANY 2xx that writes an existing login - its
// edit, its retirement by an edit or by the delete. The frozen judge compares a modified User row column by column, and
// User.utilityCompanyIds is a MongoDB-only array ([] in every fixture User) that PostgreSQL holds as a join table
// (ADR-055, ticket 18): it reads [] against null and fails a write that is identical (dry3, staff-put: README).
//
// What no scenario sends because the two ENGINES answer it differently today, on Express as on NestJS (README, FINDINGS):
//   - a staff member created with NO employee code when another of the Company has none: MongoDB's unique
//     (companyId, employeeCode) index counts a missing code as null, PostgreSQL's does not. Every create here sends a code.
//   - a login whose email another User (not a staff member) already has: the unique violation's meta.target is a string on
//     MongoDB and a field list on PostgreSQL, and employeeUniqueViolationMessage calls .join on it.
import fs from "node:fs";

const DIR = "scripts/p2/write-comparator";
const actors = JSON.parse(fs.readFileSync(`${DIR}/scenarios-manager-facilities-put.json`, "utf8")).actors;
const EMAIL = { admin: "ahmed@gmail.com" };
const KEYS = {
  Designation: ["companyId", "name"],
  Employee: ["companyId", "fullName"],
  User: ["email"],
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
const LONG = `P2-17 ${incompressible(300)}`;
const H = "/api/v1/admin/hrm";
const DESIG = (name) => ({ model: "Designation", where: { name } });
const EMP = (fullName) => ({ model: "Employee", where: { fullName } });
/** A real id of ANOTHER model, translated per arm: the not-found branch on a well-formed id (no Designation or Employee has it). */
const NOT_ONE = { model: "Building", where: { name: "Hodan Towers" } };
const NO_SEATS = { model: "SubscriptionPlan", where: { name: "Enterprise" }, set: { maxStaffUsers: 2 } };
const [, , ALI, MARYAN, ABDIQANI] = ["Hassan Abdi Warsame", "Sahra Mohamed Ali", "Ali Farah Jama", "Maryan Abdi Yusuf", "Abdiqani Nur Mohamed"];
const PASSWORD = "p2-17-staff-password";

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

// ======================================================================== designations
const dPost = (body, expect) => ({ actor: "admin", method: "POST", path: `${H}/designations`, body, expect });
const dPut = (target, body, expect) => ({ actor: "admin", method: "PUT", path: `${H}/designations/:designationId`, params: { designationId: target }, body, expect });
const dDel = (target, expect) => ({ actor: "admin", method: "DELETE", path: `${H}/designations/:designationId`, params: { designationId: target }, expect });
const DESIG_TYPES = [["name", 5], ["code", 5], ["description", 5], ["isActive", 5]];
{
  const sc = [
    one("create-a-designation", ["handler:2xx"], dPost({ name: "P2-17 Site Supervisor", code: "  SUP-17  ", description: "Night shift, Hodan Towers", isActive: true }, { status: 201 }), { why: "the code is trimmed (withOptionalCode)" }),
    one("create-a-blank-code-is-no-code", ["handler:2xx"], dPost({ name: "P2-17 Gardener", code: "   " }, { status: 201 }), { why: "a blank code is omitted, so no code is stored and no duplicate is checked" }),
    one("create-inactive", ["handler:2xx"], dPost({ name: "P2-17 Messenger", isActive: false }, { status: 201 })),
    one("create-a-name-over-two-hundred", ["handler:2xx"], dPost({ name: LONG }, { status: 201 }), { why: "#117 census: Designation.name carries no unique index on either engine, so 306 characters are stored, not refused (plan 03 section 4)" }),
    {
      name: "refuse-a-code-taken",
      covers: [],
      why: "the first request makes a Designation with code P2-17-DUP; the second names the same code: 409 'A designation with this code already exists', nothing written (pins handler:code-taken-409, bindings.ts)",
      requests: [dPost({ name: "P2-17 Holder", code: "P2-17-DUP" }, { status: 201 }), dPost({ name: "P2-17 Second Holder", code: " P2-17-DUP " }, { status: 409 })],
    },
    one("refuse-name-missing", ["validation:name:missing"], dPost({ code: "P2-17-X" }, { status: 400 })),
    one("refuse-name-too-short", ["validation:name:too-short"], dPost({ name: "" }, { status: 400 })),
    one("refuse-body-not-an-object", ["validation:body:not-an-object"], dPost(["x"], { status: 400 })),
    ...wrongTypes((body, expect) => dPost({ name: "P2-17 Typed", ...body }, expect), DESIG_TYPES),
    ...guards(() => dPost({ name: "P2-17 Refused" }, undefined)),
  ];
  write("scenarios-admin-hrm-designations-post.json", `POST ${H}/designations`, sc);
}
{
  const mk = (name, code) => dPost({ name, ...(code ? { code } : {}) }, { status: 201 });
  const sc = [
    { name: "edit-rename-and-deactivate", covers: ["handler:2xx"], requests: [mk("P2-17 Put Rename", "P2-17-PR"), dPut(DESIG("P2-17 Put Rename"), { name: "P2-17 Put Renamed", isActive: false, description: "Moved to days" }, { status: 200 })] },
    { name: "edit-its-own-code-again", covers: ["handler:2xx"], why: "the duplicate check leaves the Designation itself out (excludeId)", requests: [mk("P2-17 Put Own", "P2-17-PO"), dPut(DESIG("P2-17 Put Own"), { code: "P2-17-PO", description: "Same code" }, { status: 200 })] },
    { name: "edit-a-blank-code-keeps-the-code", covers: ["handler:2xx"], why: "withOptionalCode omits a blank code from the update, so the stored code stays", requests: [mk("P2-17 Put Blank", "P2-17-PB"), dPut(DESIG("P2-17 Put Blank"), { code: "  ", description: "Blank code sent" }, { status: 200 })] },
    {
      name: "refuse-another-designations-code",
      covers: [],
      why: "two Designations, the second renamed to the first's code: 409, nothing written (pins handler:code-taken-409, bindings.ts)",
      requests: [mk("P2-17 Put First", "P2-17-P1"), mk("P2-17 Put Second", "P2-17-P2"), dPut(DESIG("P2-17 Put Second"), { code: "P2-17-P1" }, { status: 409 })],
    },
    {
      name: "refuse-a-deleted-designation",
      covers: [],
      why: "a Designation made and deleted, then edited: 404 'Designation not found' (pins handler:not-found-404, bindings.ts)",
      requests: [mk("P2-17 Put Gone"), dDel(DESIG("P2-17 Put Gone"), { status: 200 }), dPut(DESIG("P2-17 Put Gone"), { name: "x" }, { status: 404 })],
    },
    one("refuse-not-a-designation", [], dPut(NOT_ONE, { name: "x" }, { status: 404 }), { why: "a real id of a Building, translated per arm: no Designation has it" }),
    one("refuse-name-too-short", ["validation:name:too-short"], dPut(NOT_ONE, { name: "" }, { status: 400 }), { why: "the body is parsed BEFORE the Designation is read, so the 400 comes first" }),
    one("an-array-body-is-read-as-an-empty-body", [], dPut(NOT_ONE, ["x"], { status: 404 }), { why: "designationUpdateSchema is all optional: an array body parses as an empty edit (Express behaviour, kept), so the handler goes on to the Designation and answers 404 (pins validation:body:not-an-object's exclusion, bindings.ts)" }),
    ...wrongTypes((body, expect) => dPut(NOT_ONE, body, expect), DESIG_TYPES),
    ...guards(() => dPut(NOT_ONE, { name: "P2-17 Refused" }, undefined)),
  ];
  write("scenarios-admin-hrm-designations-put.json", `PUT ${H}/designations/:designationId`, sc);
}
{
  const sc = [
    { name: "delete-a-designation", covers: ["handler:2xx"], requests: [dPost({ name: "P2-17 Del One", code: "P2-17-D1" }, { status: 201 }), dDel(DESIG("P2-17 Del One"), { status: 200 })] },
    {
      name: "refuse-a-deleted-designation",
      covers: [],
      why: "deleted twice: the second answers 404 (pins handler:not-found-404, bindings.ts)",
      requests: [dPost({ name: "P2-17 Del Twice" }, { status: 201 }), dDel(DESIG("P2-17 Del Twice"), { status: 200 }), dDel(DESIG("P2-17 Del Twice"), { status: 404 })],
    },
    one("refuse-not-a-designation", [], dDel(NOT_ONE, { status: 404 }), { why: "a real id of a Building, translated per arm: no Designation has it" }),
    ...guards(() => dDel(NOT_ONE, undefined)),
  ];
  write("scenarios-admin-hrm-designations-delete.json", `DELETE ${H}/designations/:designationId`, sc);
}

// ======================================================================== staff
const sPost = (body, expect) => ({ actor: "admin", method: "POST", path: `${H}/staff`, body, expect });
const sPut = (target, body, expect) => ({ actor: "admin", method: "PUT", path: `${H}/staff/:employeeId`, params: { employeeId: target }, body, expect });
const sDel = (target, expect) => ({ actor: "admin", method: "DELETE", path: `${H}/staff/:employeeId`, params: { employeeId: target }, expect });
const TEXT = ["fullName", "phone", "employeeCode", "address", "emergencyContactName", "emergencyContactPhone", "bankName", "bankAccountNumber", "bankAccountName", "username", "password"];
const STAFF_TYPES = [...TEXT.map((f) => [f, 5]), ["email", 5], ["role", 5], ["designationId", 5], ["gender", 5], ["joiningDate", {}], ["dateOfBirth", {}], ["loginEnabled", 5], ["isActive", 5], ["twoFactorEnabled", 5]];
{
  const sc = [
    one("create-without-a-login", ["handler:2xx"], sPost({
      fullName: "P2-17 Fartun Cashier", email: "p2-17.fartun@hamarhomes.test", phone: "+252610001701", employeeCode: " P2-17-S1 ", role: "MANAGER",
      joiningDate: "2026-11-15", dateOfBirth: "1992-04-30", gender: "FEMALE", address: "Hodan district", emergencyContactName: "Cawo Ali", emergencyContactPhone: "+252610001702",
      bankName: "Salaam Bank", bankAccountNumber: "0017001", bankAccountName: "Fartun Cashier", username: "fartun", twoFactorEnabled: false, isActive: true,
    }, { status: 201 }), { why: "every field but a login: one Employee, the code trimmed (normalizeOptionalCode)" }),
    one("create-a-blank-email-is-no-email", ["handler:2xx"], sPost({ fullName: "P2-17 Guure Guard", email: "   ", employeeCode: "P2-17-S2" }, { status: 201 }), { why: "optionalEmployeeEmailSchema reads a blank email as null; the role defaults to MANAGER" }),
    one("create-inactive-a-tenant-role", ["handler:2xx"], sPost({ fullName: "P2-17 Hibaq Helper", employeeCode: "P2-17-S3", role: "TENANT", isActive: false, gender: null, designationId: null }, { status: 201 })),
    one("create-a-name-over-two-hundred", ["handler:2xx"], sPost({ fullName: LONG, employeeCode: "P2-17-S4" }, { status: 201 }), { why: "#117 census: Employee.fullName carries no unique index on either engine, so 306 characters are stored, not refused (plan 03 section 4)" }),
    one("refuse-a-login-with-no-password", [], sPost({ fullName: "P2-17 No Password", email: "p2-17.nopass@hamarhomes.test", employeeCode: "P2-17-S5", loginEnabled: true }, { status: 400 }), { why: "pins handler:password-required-400 (bindings.ts)" }),
    one("refuse-a-login-with-no-email", [], sPost({ fullName: "P2-17 No Email", employeeCode: "P2-17-S6", loginEnabled: true, password: PASSWORD }, { status: 400 }), { why: "pins handler:login-email-required-400 (bindings.ts)" }),
    one("refuse-an-email-taken", [], sPost({ fullName: "P2-17 Second Hassan", email: " hassan.manager@hamarhomes.test ", employeeCode: "P2-17-S7" }, { status: 409 }), { why: "the email (trimmed) is Hassan Abdi Warsame's, a live staff member of the Company (pins handler:email-taken-409, bindings.ts)" }),
    one("refuse-an-employee-code-taken", [], sPost({ fullName: "P2-17 Second HH-001", employeeCode: "HH-001" }, { status: 409 }), { why: "pins handler:code-taken-409 (bindings.ts)" }),
    one("refuse-no-staff-seat", [], sPost({ fullName: "P2-17 No Seat", email: "p2-17.noseat@hamarhomes.test", employeeCode: "P2-17-S8", loginEnabled: true, password: PASSWORD, role: "MANAGER" }, { status: 403, code: "PLAN_LIMIT_EXCEEDED" }), {
      why: "the Company's Enterprise Plan is set to two staff seats for this scenario on both arms (it holds ten staff logins): a MANAGER login is refused 403 BEFORE it is written (pins handler:no-staff-seat-403, bindings.ts)",
      setup: [NO_SEATS],
    }),
    one("partial-failure-the-login-write-fails", [], sPost({ fullName: "P2-17 Login Fails", email: "p2-17.loginfails@hamarhomes.test", employeeCode: "P2-17-S9", loginEnabled: true, password: PASSWORD }, { status: 500 }), {
      why: "the login is the FIRST of the two writes: a declared fault at User.create (both arms) and the catch answers 500 with the fault's message - and no Employee is written, so the Employee is not written before its login (pins handler:login-write-fails-first, bindings.ts; the second write failing after the first is the handover test's)",
      fault: "User.create",
    }),
    one("refuse-fullName-missing", ["validation:fullName:missing"], sPost({ employeeCode: "P2-17-SX" }, { status: 400 })),
    one("refuse-fullName-too-short", ["validation:fullName:too-short"], sPost({ fullName: "", employeeCode: "P2-17-SX" }, { status: 400 })),
    one("refuse-password-too-short", ["validation:password:too-short"], sPost({ fullName: "P2-17 Short", employeeCode: "P2-17-SX", password: "seven77" }, { status: 400 })),
    one("refuse-email-not-an-email", [], sPost({ fullName: "P2-17 Bad Email", employeeCode: "P2-17-SX", email: "not-an-email" }, { status: 400 })),
    one("refuse-role-not-a-role", [], sPost({ fullName: "P2-17 Bad Role", employeeCode: "P2-17-SX", role: "GLOBAL_ADMIN" }, { status: 400 }), { why: "the schema's enum admits ADMIN, MANAGER, PROPERTY_OWNER and TENANT" }),
    one("refuse-body-not-an-object", ["validation:body:not-an-object"], sPost(["x"], { status: 400 })),
    ...wrongTypes((body, expect) => sPost({ fullName: "P2-17 Typed", employeeCode: "P2-17-ST", ...body }, expect), STAFF_TYPES),
    ...guards(() => sPost({ fullName: "P2-17 Refused", employeeCode: "P2-17-SR" }, undefined)),
  ];
  write("scenarios-admin-hrm-staff-post.json", `POST ${H}/staff`, sc);
}
{
  const sc = [
    one("edit-contact-and-bank", ["handler:2xx"], sPut(EMP(ALI), { phone: "+252610001711", address: "Waberi", bankName: "Premier Bank", bankAccountNumber: "0017011", bankAccountName: "Ali Farah Jama", joiningDate: "2025-01-05", gender: "MALE" }, { status: 200 }), { why: "a staff member with no login: the Employee alone is written" }),
    {
      name: "edit-clear-the-code-and-deactivate",
      covers: ["handler:2xx"],
      why: "an employeeCode sent blank is CLEARED (null), not kept; isActive false",
      requests: [sPost({ fullName: "P2-17 Put Made", employeeCode: "P2-17-P1" }, { status: 201 }), sPut(EMP("P2-17 Put Made"), { employeeCode: "  ", isActive: false, username: "made" }, { status: 200 })],
    },
    one("refuse-a-login-with-no-password", [], sPut(EMP(MARYAN), { loginEnabled: true }, { status: 400 }), { why: "Maryan has no login: 'Password is required when enabling login access' (pins handler:password-required-400, bindings.ts)" }),
    one("refuse-a-login-with-no-email", [], sPut(EMP(MARYAN), { loginEnabled: true, password: PASSWORD }, { status: 400 }), { why: "Maryan has no email and none is sent (pins handler:login-email-required-400, bindings.ts)" }),
    one("refuse-another-staff-members-email", [], sPut(EMP(MARYAN), { email: "hassan.manager@hamarhomes.test" }, { status: 409 }), { why: "pins handler:email-taken-409 (bindings.ts)" }),
    one("refuse-another-staff-members-code", [], sPut(EMP(MARYAN), { employeeCode: "HH-001" }, { status: 409 }), { why: "pins handler:code-taken-409 (bindings.ts)" }),
    one("refuse-no-staff-seat", [], sPut(EMP(ABDIQANI), { loginEnabled: true, password: PASSWORD, email: "p2-17.abdiqani@hamarhomes.test" }, { status: 403, code: "PLAN_LIMIT_EXCEEDED" }), {
      why: "a login given to a MANAGER with none takes a new seat; the Plan is set to two for this scenario on both arms: 403 BEFORE the login is written (pins handler:no-staff-seat-403, bindings.ts)",
      setup: [NO_SEATS],
    }),
    one("refuse-a-deleted-staff-member", [], sPut(EMP(ABDIQANI), { phone: "+252610001712" }, { status: 404 }), {
      why: "Abdiqani is soft-deleted by a setup edit on both arms (pins handler:not-found-404, bindings.ts)",
      setup: [{ model: "Employee", where: { fullName: ABDIQANI }, set: { isDeleted: true } }],
    }),
    one("refuse-not-a-staff-member", [], sPut(NOT_ONE, { phone: "x" }, { status: 404 }), { why: "a real id of a Building, translated per arm: no Employee has it" }),
    one("refuse-fullName-too-short", ["validation:fullName:too-short"], sPut(NOT_ONE, { fullName: "" }, { status: 400 }), { why: "the body is parsed BEFORE the staff member is read" }),
    one("refuse-password-too-short", [], sPut(NOT_ONE, { password: "seven77" }, { status: 400 }), { why: "the edit's password is min 8 OR the empty string" }),
    one("an-array-body-is-read-as-an-empty-body", [], sPut(NOT_ONE, ["x"], { status: 404 }), { why: "employeeUpdateSchema is all optional: an array body parses as an empty edit (Express behaviour, kept), so the handler goes on to the staff member and answers 404 (pins validation:body:not-an-object's exclusion, bindings.ts)" }),
    ...wrongTypes((body, expect) => sPut(NOT_ONE, body, expect), STAFF_TYPES),
    ...guards(() => sPut(NOT_ONE, { phone: "x" }, undefined)),
  ];
  write("scenarios-admin-hrm-staff-put.json", `PUT ${H}/staff/:employeeId`, sc);
}
{
  const sc = [
    one("delete-a-staff-member-with-payroll", ["handler:2xx"], sDel(EMP(ALI), { status: 200 }), {
      why: "Ali has three payroll lines and no login: the Employee is marked deleted (isDeleted, isActive false, loginEnabled false), NOT refused; nothing else is written (pins handler:has-payroll, bindings.ts)",
    }),
    one("refuse-a-deleted-staff-member", [], sDel(EMP(MARYAN), { status: 404 }), {
      why: "Maryan is soft-deleted by a setup edit on both arms (pins handler:not-found-404, bindings.ts)",
      setup: [{ model: "Employee", where: { fullName: MARYAN }, set: { isDeleted: true } }],
    }),
    one("refuse-not-a-staff-member", [], sDel(NOT_ONE, { status: 404 }), { why: "a real id of a Building, translated per arm: no Employee has it" }),
    ...guards(() => sDel(EMP(ABDIQANI), undefined)),
  ];
  write("scenarios-admin-hrm-staff-delete.json", `DELETE ${H}/staff/:employeeId`, sc);
}

for (const [name, body] of files) fs.writeFileSync(`${DIR}/${name}`, JSON.stringify(body, null, 2) + "\n");
console.log(files.map(([n, b]) => `${n}: ${b.scenarios.length} scenarios, ${b.scenarios.reduce((k, s) => k + s.requests.length, 0)} requests`).join("\n"));
