// Generates the #194 (P2-15) write-comparator scenario files: the six no-money writes of sales' title chain and inventory
// items. Run from apps/api:  node ../../docs/docs/findings/P2-15-sales-title-chain/gen-scenarios.mjs
//
// Each file is one lane run (a fresh database per route). The state a scenario starts from is the one the previous
// scenario left, so every 2xx writes its OWN Unit's rows (Hodan Towers' units), and the refusals that need a chain
// name the one the file's first 2xx opened. The fixture's sales Entitlement is suspended: every scenario that must pass
// the Module switch activates it by a setup edit (reverted after the scenario, on both arms).
import fs from "node:fs";

const DIR = "scripts/p2/write-comparator";
const actors = JSON.parse(fs.readFileSync(`${DIR}/scenarios-admin-sales-title-chain.json`, "utf8")).actors;
const NONE = "000000000000000000000000";
const A = "/api/v1/admin";
const SALES_ON = { model: "Entitlement", where: { capability: "sales" }, set: { status: "active" } };
const UNIT = (n) => ({ model: "Unit", where: { buildingId: { model: "Building", where: { name: "Hodan Towers" } }, unitNumber: n } });
const CHAIN = (n) => ({ model: "TitleChain", where: { unitId: UNIT(n) } });
const UNIT_EVENT = ["unitId", "type", "sourceKind", "sourceRef"];
const AUDIT = ["entityType", "entityId", "action"];

/** The guard chain's refusals (admin mount), the same request each time. */
function guards(req) {
  const s = (name, covers, extra, more = {}) => ({ name, covers, ...more, requests: [{ ...req(), actor: "admin", ...extra }] });
  return [
    s("refuse-no-token", ["guard:authenticate:NO_TOKEN"], { actor: null, expect: { status: 401, code: "NO_TOKEN" } }),
    s("refuse-invalid-token", ["guard:authenticate:INVALID_TOKEN"], { token: "bad-signature", expect: { status: 401, code: "INVALID_TOKEN" } }),
    s("refuse-expired-token", ["guard:authenticate:TOKEN_EXPIRED"], { token: "expired", expect: { status: 401, code: "TOKEN_EXPIRED" } }),
    {
      name: "refuse-revoked-token",
      covers: ["guard:authenticate:TOKEN_REVOKED"],
      why: "POST /auth/logout blacklists the bearer token (in memory on both arms); the same token is then refused",
      requests: [{ actor: "admin", method: "POST", path: "/api/v1/auth/logout", expect: { status: 200, code: "LOGOUT_SUCCESS" } }, { ...req(), actor: "admin", expect: { status: 401, code: "TOKEN_REVOKED" } }],
    },
    s("refuse-user-deleted", ["guard:authenticate:USER_NOT_FOUND"], { expect: { status: 401, code: "USER_NOT_FOUND" } }, { setup: [{ model: "User", where: { email: "ahmed@gmail.com" }, set: { isDeleted: true } }] }),
    s("refuse-user-inactive", ["guard:authenticate:USER_INACTIVE"], { expect: { status: 403, code: "USER_INACTIVE" } }, { setup: [{ model: "User", where: { email: "ahmed@gmail.com" }, set: { isActive: false } }] }),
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
    ...[["global", "GLOBAL_ADMIN"], ["manager", "MANAGER"], ["owner", "PROPERTY_OWNER"], ["tenant", "TENANT"]].map(([actor, role]) =>
      s(`refuse-role-${role.toLowerCase().replace(/_/g, "-")}`, [`guard:role:${role}`], { actor, expect: { status: 403, code: "INSUFFICIENT_PERMISSIONS" } }),
    ),
    s("refuse-role-utility-admin", ["guard:role:UTILITY_ADMIN"], { actor: "utility", expect: { status: 403, code: "INSUFFICIENT_PERMISSIONS" } }, {
      why: "the fixture holds no UTILITY_ADMIN; one owner's role is set to it for this scenario on both arms and restored after",
      setup: [{ model: "User", where: { email: "mohamed.owner@hamarhomes.test" }, set: { role: "UTILITY_ADMIN" } }],
    }),
  ];
}

const files = [];
const write = (name, route, naturalKeys, scenarios) => {
  const n = scenarios.reduce((k, s) => k + s.requests.length, 0);
  if (n > 90) throw new Error(`${name}: ${n} requests per arm`);
  files.push([name, { lane: "p2-core-writes", route, actors, naturalKeys, scenarios }]);
};
const on = (sc) => ({ ...sc, setup: [SALES_ON, ...(sc.setup ?? [])] });
const one = (name, covers, request, more = {}) => on({ name, covers, ...more, requests: [request] });
/** A scenario whose request is refused by the sales Module switch (the fixture's Entitlement is suspended). */
const switchOff = (request) => ({ name: "refuse-sales-suspended-before-validation", covers: [], why: "the fixture's sales Entitlement is suspended: the sales Module switch refuses before the body is read", requests: [{ ...request, expect: { status: 403, code: "MODULE_DISABLED" } }] });
const roleFirst = (request) => on({ name: "refuse-role-before-validation", covers: [], why: "the role 403 comes before the invalid body's 400 (owner ruling 6 Dec)", requests: [{ ...request, actor: "tenant", expect: { status: 403, code: "INSUFFICIENT_PERMISSIONS" } }] });
const wrongTypes = (r, fields) => fields.map(([f, v]) => one(`refuse-${f}-wrong-type`, [`validation:${f}:wrong-type`], r({ [f]: v }, { status: 400 })));

// ====================================================================== POST /sales/units/:unitId/inventory-item
{
  const route = `POST ${A}/sales/units/:unitId/inventory-item`;
  const path = `${A}/sales/units/:unitId/inventory-item`;
  const attach = (n, body, expect) => ({ actor: "admin", method: "POST", path, params: { unitId: UNIT(n) }, body, expect });
  const detach = (n, body, expect) => ({ actor: "admin", method: "POST", path: `${path}/detach`, params: { unitId: UNIT(n) }, body, expect });
  const sc = [
    one("attach-from-a-day", ["handler:2xx"], attach("101", { effectiveFrom: "2026-11-01" }, { status: 201 })),
    one("attach-from-now", ["handler:2xx"], attach("102", {}, { status: 201 }), { why: "no day: the period opens now (the frozen clock, 2026-12-01T12:00:00Z on both arms)" }),
    one("an-array-body-is-read-as-an-empty-body", [], attach("103", ["x"], { status: 201 }), {
      why: "sanitizeAll turns an array body into an object keyed by index; the all-optional schema reads it as {}: 201, the period opens now (pins validation:body:not-an-object, bindings.ts)",
    }),
    one("refuse-already-in-inventory", [], attach("101", { effectiveFrom: "2026-11-15" }, { status: 409, code: "ALREADY_ATTACHED" }), { why: "Unit 101's period, opened by the first scenario, is still open (pins handler:already-attached-409)" }),
    on({
      name: "refuse-a-day-inside-a-closed-period",
      covers: [],
      why: "Unit 104 is put in and taken out (the detach is auxiliary), then put in again from a day inside the closed period: 409 ATTACH_INSIDE_PAST_PERIOD (pins handler:inside-past-period-409)",
      requests: [attach("104", { effectiveFrom: "2026-01-01" }, { status: 201 }), detach("104", { effectiveTo: "2026-06-01" }, { status: 200 }), attach("104", { effectiveFrom: "2026-03-01" }, { status: 409, code: "ATTACH_INSIDE_PAST_PERIOD" })],
    }),
    one("refuse-unit-deleted", [], attach("404", { effectiveFrom: "2026-11-01" }, { status: 404, code: "UNIT_NOT_FOUND" }), {
      why: "Unit 404 (unique fixture-wide, so a setup edit can name it by number alone) is soft-deleted by a setup edit on both arms (pins handler:unit-deleted-404)",
      setup: [{ model: "Unit", where: { unitNumber: "404" }, set: { isDeleted: true } }],
    }),
    on({
      name: "partial-failure-audit-write",
      covers: [],
      why: "the period commits in its transaction, THEN createAuditLog runs and fails (a declared fault at AuditLog.create, both arms): 500, the period stays open, no audit row (pins handler:audit-write-fails-after-row)",
      fault: "AuditLog.create",
      requests: [attach("202", { effectiveFrom: "2026-11-01" }, { status: 500 })],
    }),
    switchOff(attach("301", { effectiveFrom: {} })),
    roleFirst(attach("301", { effectiveFrom: {} })),
    ...wrongTypes((body, expect) => attach("301", body, expect), [["effectiveFrom", {}]]),
    ...guards(() => attach("301", { effectiveFrom: "2026-11-01" })),
  ];
  write("scenarios-admin-sales-inventory-item.json", route, { SalesInventoryItem: ["unitId", "effectiveFrom"], UnitEvent: UNIT_EVENT, AuditLog: AUDIT }, sc);
}

// ====================================================================== POST /sales/units/:unitId/inventory-item/detach
{
  const route = `POST ${A}/sales/units/:unitId/inventory-item/detach`;
  const path = `${A}/sales/units/:unitId/inventory-item`;
  const attach = (n, body) => ({ actor: "admin", method: "POST", path, params: { unitId: UNIT(n) }, body, expect: { status: 201 } });
  const detach = (n, body, expect) => ({ actor: "admin", method: "POST", path: `${path}/detach`, params: { unitId: UNIT(n) }, body, expect });
  const sc = [
    on({ name: "detach-on-a-day", covers: ["handler:2xx"], requests: [attach("101", { effectiveFrom: "2026-11-01" }), detach("101", { effectiveTo: "2026-11-20" }, { status: 200 })] }),
    on({ name: "detach-now", covers: ["handler:2xx"], why: "no day: the period closes now (the frozen clock)", requests: [attach("102", { effectiveFrom: "2026-11-01" }), detach("102", {}, { status: 200 })] }),
    on({
      name: "an-array-body-is-read-as-an-empty-body",
      covers: [],
      why: "an array body is read as {}: 200, the period closes now (pins validation:body:not-an-object, bindings.ts)",
      requests: [attach("103", { effectiveFrom: "2026-11-01" }), detach("103", ["x"], { status: 200 })],
    }),
    one("refuse-not-in-inventory", [], detach("104", { effectiveTo: "2026-11-20" }, { status: 409, code: "NOT_ATTACHED" }), { why: "Unit 104 was never put into sales inventory (pins handler:not-attached-409)" }),
    one("refuse-already-out-of-inventory", [], detach("101", { effectiveTo: "2026-11-25" }, { status: 409, code: "ALREADY_DETACHED" }), { why: "Unit 101's period was closed by the first scenario (pins handler:already-detached-409)" }),
    on({
      name: "refuse-a-day-before-the-period-began",
      covers: [],
      why: "pins handler:detach-before-attach-409",
      requests: [attach("201", { effectiveFrom: "2026-11-01" }), detach("201", { effectiveTo: "2026-10-01" }, { status: 409, code: "DETACH_BEFORE_ATTACH" })],
    }),
    one("refuse-unit-deleted", [], detach("404", { effectiveTo: "2026-11-20" }, { status: 404, code: "UNIT_NOT_FOUND" }), {
      why: "Unit 404 (unique fixture-wide, so a setup edit can name it by number alone) is soft-deleted by a setup edit on both arms (pins handler:unit-deleted-404)",
      setup: [{ model: "Unit", where: { unitNumber: "404" }, set: { isDeleted: true } }],
    }),
    on({
      name: "partial-failure-audit-write",
      covers: [],
      why: "the fault holds for every request of the scenario: the auxiliary attach writes its period and its own audit write fails (500), then the close commits in its transaction, THEN createAuditLog fails: 500, the period stays closed, no audit row (pins handler:audit-write-fails-after-row)",
      fault: "AuditLog.create",
      requests: [{ ...attach("202", { effectiveFrom: "2026-11-01" }), expect: { status: 500 } }, detach("202", { effectiveTo: "2026-11-20" }, { status: 500 })],
    }),
    switchOff(detach("301", { effectiveTo: {} })),
    roleFirst(detach("301", { effectiveTo: {} })),
    ...wrongTypes((body, expect) => detach("301", body, expect), [["effectiveTo", {}]]),
    ...guards(() => detach("301", { effectiveTo: "2026-11-20" })),
  ];
  write("scenarios-admin-sales-inventory-item-detach.json", route, { SalesInventoryItem: ["unitId", "effectiveFrom"], UnitEvent: UNIT_EVENT, AuditLog: AUDIT }, sc);
}

// ====================================================================== POST /sales/title/units/:unitId/chain
const chainPath = `${A}/sales/title/units/:unitId/chain`;
const openChain = (n, body = {}) => ({ actor: "admin", method: "POST", path: chainPath, params: { unitId: UNIT(n) }, body, expect: { status: 201 } });
const chainFieldTypes = [["plotNumber", 5], ["parcelNumber", 5], ["plotDescription", 5], ["latitude", {}], ["longitude", {}], ["coordinateAccuracyM", {}], ["coordinateDecimals", 1.5], ["addressId", 5], ["address", 5]];
const TITLE_KEYS = { TitleChain: ["unitId"], TitleLink: ["titleChainId", "sequence"], TitleEvidence: ["titleChainId", "kind"], Person: ["companyId", "name"], Document: ["companyId", "fileName", "type"], UnitEvent: UNIT_EVENT };
{
  const route = `POST ${chainPath}`;
  const r = (n, body, expect) => ({ actor: "admin", method: "POST", path: chainPath, params: { unitId: UNIT(n) }, body, expect });
  const sc = [
    one("chain-with-plot-parcel-and-pin", ["handler:2xx"], r("101", { plotNumber: "HT-101", parcelNumber: "MQ-101", plotDescription: "Corner plot", latitude: 2.0469, longitude: 45.3182, coordinateAccuracyM: 5 }, { status: 201 })),
    one("chain-with-eight-decimal-pin", ["handler:2xx"], r("102", { plotNumber: "HT-102", latitude: "2.04691234", longitude: "45.31823456" }, { status: 201 }), {
      why: "map pins are validated to 8 decimals: typed as strings, coerced, and coordinateDecimals read from the values as typed (8) (pins handler:decimals-from-the-reading)",
    }),
    one("chain-with-decimals-given", ["handler:2xx"], r("103", { latitude: 2.05, longitude: 45.33, coordinateDecimals: 4 }, { status: 201 })),
    one("an-array-body-is-read-as-an-empty-body", [], r("104", ["x"], { status: 201 }), { why: "an array body is read as {}: an EMPTY chain, 201 (pins validation:body:not-an-object, bindings.ts)" }),
    one("refuse-coordinates-outside-somalia", [], r("201", { latitude: 51.5072, longitude: -0.1276 }, { status: 400 }), { why: "London, on a Somali Company: refused (pins handler:coordinates-outside-country-400)" }),
    one("refuse-latitude-without-longitude", [], r("201", { latitude: 2.04 }, { status: 400 }), { why: "pins handler:coordinates-half-given-400" }),
    one("refuse-latitude-off-the-earth", [], r("201", { latitude: 91, longitude: 45 }, { status: 400 })),
    one("refuse-nine-decimals", [], r("201", { latitude: 2.04, longitude: 45.3, coordinateDecimals: 9 }, { status: 400 })),
    one("refuse-address-not-in-the-company", [], r("201", { addressId: NONE }, { status: 404 }), { why: "an id no Address has on either arm (pins handler:address-not-in-company-404)" }),
    one("refuse-unit-deleted", [], r("404", { plotNumber: "gone" }, { status: 404 }), {
      why: "Unit 404 (unique fixture-wide, so a setup edit can name it by number alone) is soft-deleted by a setup edit on both arms (pins handler:unit-deleted-404)",
      setup: [{ model: "Unit", where: { unitNumber: "404" }, set: { isDeleted: true } }],
    }),
    on({
      name: "partial-failure-unit-event-rolls-back",
      covers: [],
      why: "the Unit Event write fails inside the transaction (a declared fault at UnitEvent.create, both arms): 500, the chain is rolled back with it (pins handler:transaction-rolls-back)",
      fault: "UnitEvent.create",
      requests: [r("203", { plotNumber: "rolled back" }, { status: 500 })],
    }),
    one("refuse-addressId-blank", ["validation:addressId:too-short"], r("201", { addressId: "   " }, { status: 400 })),
    switchOff(r("201", { latitude: {} })),
    roleFirst(r("201", { latitude: {} })),
    ...wrongTypes((body, expect) => r("201", body, expect), chainFieldTypes),
    ...guards(() => r("201", { plotNumber: "HT-201" })),
  ];
  write("scenarios-admin-sales-title-unit-chain.json", route, { TitleChain: TITLE_KEYS.TitleChain, UnitEvent: UNIT_EVENT }, sc);
}

// ====================================================================== PATCH /sales/title/chains/:chainId
{
  const route = `PATCH ${A}/sales/title/chains/:chainId`;
  const p = (n, body, expect) => ({ actor: "admin", method: "PATCH", path: `${A}/sales/title/chains/:chainId`, params: { chainId: CHAIN(n) }, body, expect });
  const sc = [
    on({ name: "describe-the-plot", covers: ["handler:2xx"], requests: [openChain("101", { plotNumber: "HT-101" }), p("101", { plotDescription: "Corner plot", coordinateAccuracyM: 5, parcelNumber: "MQ-101" }, { status: 200 })] }),
    on({
      name: "move-the-pin",
      covers: ["handler:2xx"],
      why: "a new reading: its precision recorded with it, and the Unit Event carries the reading before and after",
      requests: [openChain("102", { latitude: 2.04, longitude: 45.34 }), p("102", { latitude: "2.04691234", longitude: "45.31823456" }, { status: 200 })],
    }),
    on({ name: "clear-a-field", covers: ["handler:2xx"], requests: [openChain("103", { plotNumber: "HT-103", parcelNumber: "MQ-103" }), p("103", { parcelNumber: null }, { status: 200 })] }),
    on({ name: "a-body-that-changes-nothing", covers: [], why: "the same plot number again: 200 with the chain, nothing written by the PATCH (pins handler:nothing-changed-200)", requests: [openChain("104", { plotNumber: "HT-104" }), p("104", { plotNumber: "HT-104" }, { status: 200 })] }),
    on({ name: "an-array-body-is-read-as-an-empty-body", covers: [], why: "an array body is read as {}: nothing changes, 200 (pins validation:body:not-an-object, bindings.ts)", requests: [openChain("201", {}), p("201", ["x"], { status: 200 })] }),
    one("refuse-coordinates-outside-somalia", [], p("101", { latitude: 51.5072, longitude: -0.1276 }, { status: 400 }), { why: "pins handler:coordinates-outside-country-400" }),
    one("refuse-latitude-without-longitude", [], p("101", { latitude: 2.04 }, { status: 400 }), { why: "Unit 101's chain has no pin: a latitude alone is half a reading (pins handler:coordinates-half-given-400)" }),
    one("refuse-address-not-in-the-company", [], p("101", { addressId: NONE }, { status: 404 }), { why: "pins handler:address-not-in-company-404" }),
    one("refuse-addressId-blank", ["validation:addressId:too-short"], p("101", { addressId: "   " }, { status: 400 })),
    switchOff(p("101", { latitude: {} })),
    roleFirst(p("101", { latitude: {} })),
    ...wrongTypes((body, expect) => p("101", body, expect), chainFieldTypes),
    ...guards(() => p("101", { plotNumber: "HT-101b" })),
  ];
  write("scenarios-admin-sales-title-chain-patch.json", route, { TitleChain: TITLE_KEYS.TitleChain, UnitEvent: UNIT_EVENT }, sc);
}

// ====================================================================== POST /sales/title/chains/:chainId/links
{
  const route = `POST ${A}/sales/title/chains/:chainId/links`;
  const l = (n, body, expect) => ({ actor: "admin", method: "POST", path: `${A}/sales/title/chains/:chainId/links`, params: { chainId: CHAIN(n) }, body, expect });
  const sc = [
    on({
      name: "owner-by-identity-a-new-person",
      covers: ["handler:2xx"],
      why: "pins handler:new-person-recorded: the owner's Person is recorded from the body",
      requests: [openChain("101", { plotNumber: "HT-101" }), l("101", { owner: { identity: { name: "P2-15 Faadumo Warsame", nationalId: "SO-P2-15-1", phone: "+252610000015" } }, acquiredOn: "2019-03-01", acquiredBy: "PURCHASE", note: "Bought from the developer" }, { status: 201 })],
    }),
    on({
      name: "owner-the-company-itself",
      covers: ["handler:2xx"],
      why: "{ companySelf: true }: the Company's own Person (pins handler:company-self-owner)",
      requests: [openChain("102", { plotNumber: "HT-102" }), l("102", { owner: { companySelf: true }, acquiredOn: "2020-01-01", acquiredBy: "ALLOCATION" }, { status: 201 })],
    }),
    on({
      name: "owner-with-a-month-and-an-end",
      covers: ["handler:2xx"],
      requests: [openChain("103", {}), l("103", { owner: { identity: { name: "P2-15 Cali Nuur" } }, acquiredOn: "2001-06-01", acquiredOnPrecision: "MONTH", relinquishedOn: "2010-01-01", relinquishedOnPrecision: "YEAR", acquiredBy: "INHERITANCE" }, { status: 201 })],
    }),
    one("refuse-relinquished-before-acquired", [], l("101", { owner: { identity: { name: "P2-15 Refused" } }, acquiredOn: "2020-01-01", relinquishedOn: "2019-01-01" }, { status: 400 }), { why: "pins handler:relinquished-before-acquired-400" }),
    one("refuse-company-and-person-as-one-owner", [], l("101", { owner: { companySelf: true, personId: NONE } }, { status: 400 }), { why: "pins handler:owner-ambiguous-400" }),
    one("refuse-person-not-in-the-company", [], l("101", { owner: { personId: NONE } }, { status: 404 }), { why: "an id no Person has on either arm (pins handler:person-not-in-company-404)" }),
    one("refuse-owner-missing", ["validation:owner:missing"], l("101", { acquiredOn: "2019-03-01" }, { status: 400 })),
    one("refuse-body-not-an-object", ["validation:body:not-an-object"], l("101", ["x"], { status: 400 }), { why: "an array body is read as an object keyed by index: no owner, 400" }),
    switchOff(l("101", { owner: 5 })),
    roleFirst(l("101", { owner: 5 })),
    ...wrongTypes((body, expect) => l("101", { owner: { companySelf: true }, ...body }, expect), [["acquiredOn", {}], ["acquiredOnPrecision", 5], ["relinquishedOn", {}], ["relinquishedOnPrecision", 5], ["acquiredBy", 5], ["note", 5]]),
    one("refuse-owner-wrong-type", ["validation:owner:wrong-type"], l("101", { owner: 5 }, { status: 400 })),
    ...guards(() => l("101", { owner: { identity: { name: "P2-15 Guarded" } } })),
  ];
  write("scenarios-admin-sales-title-links.json", route, { TitleChain: TITLE_KEYS.TitleChain, TitleLink: TITLE_KEYS.TitleLink, Person: TITLE_KEYS.Person, UnitEvent: UNIT_EVENT }, sc);
}

// ====================================================================== POST /sales/title/chains/:chainId/evidence
{
  const route = `POST ${A}/sales/title/chains/:chainId/evidence`;
  const path = `${A}/sales/title/chains/:chainId/evidence`;
  const e = (n, body, expect) => ({ actor: "admin", method: "POST", path, params: { chainId: CHAIN(n) }, body, expect });
  const mp = (n, multipart, expect) => ({ actor: "admin", method: "POST", path, params: { chainId: CHAIN(n) }, multipart, expect });
  const sc = [
    on({ name: "a-tax-receipt", covers: ["handler:2xx"], requests: [openChain("101", { plotNumber: "HT-101" }), e("101", { kind: "TAX_RECEIPT", reference: "BRA-2026-15", issuer: "Banadir Regional Administration", issuedOn: "2026-01-05", note: "Paid in full" }, { status: 201 })] }),
    on({
      name: "identity-document-of-a-new-person",
      covers: ["handler:2xx"],
      why: "evidence naming a new Person by identity records that Person (pins handler:new-person-recorded)",
      requests: [openChain("102", {}), e("102", { kind: "IDENTITY_DOCUMENT", person: { identity: { name: "P2-15 Hodan Yusuf", nationalId: "SO-P2-15-2" } }, reference: "ID-15" }, { status: 201 })],
    }),
    on({
      name: "multipart-text-fields-only",
      covers: [],
      why: "the screen's multipart form with no file: the text fields read as the JSON body would be, the person given as a JSON string and parsed (TitleController.ts body()) (pins handler:multipart-text-only-2xx)",
      requests: [
        openChain("103", {}),
        mp("103", [{ name: "kind", value: "ELDERS_APPROVAL" }, { name: "reference", value: "ELD-15" }, { name: "person", value: "{\"identity\":{\"name\":\"P2-15 Elder Ali\"}}" }], { status: 201 }),
      ],
    }),
    one("refuse-multipart-file-with-no-kind", [], mp("101", [{ name: "reference", value: "no kind" }, { name: "file", file: "building-cover.png", filename: "deed.png", contentType: "image/png" }], { status: 400 }), {
      why: "a file with no kind: the schema refuses it before anything is stored (pins handler:multipart-refused-before-upload)",
    }),
    one("refuse-issued-in-the-future", [], e("101", { kind: "TAX_RECEIPT", issuedOn: "2027-06-01" }, { status: 400 }), { why: "the frozen clock is 2026-12-01: a receipt dated 2027 is refused (pins handler:issued-in-the-future-400)" }),
    one("refuse-witness-without-a-link", [], e("101", { kind: "WITNESS", person: { identity: { name: "P2-15 Witness" } } }, { status: 400 }), { why: "pins handler:witness-without-link-400" }),
    one("refuse-link-not-on-this-chain", [], e("101", { kind: "SALE_DEED", titleLinkId: NONE }, { status: 404 }), { why: "an id no link has on either arm (pins handler:link-not-on-chain-404)" }),
    one("refuse-document-not-in-the-company", [], e("101", { kind: "SALE_DEED", documentId: NONE }, { status: 404 }), { why: "an id no Document has on either arm (pins handler:document-not-in-company-404)" }),
    one("refuse-kind-missing", ["validation:kind:missing"], e("101", { reference: "no kind" }, { status: 400 })),
    one("refuse-body-not-an-object", ["validation:body:not-an-object"], e("101", ["x"], { status: 400 }), { why: "an array body is read as an object keyed by index: no kind, 400" }),
    one("refuse-titleLinkId-blank", ["validation:titleLinkId:too-short"], e("101", { kind: "SALE_DEED", titleLinkId: "   " }, { status: 400 })),
    one("refuse-documentId-blank", ["validation:documentId:too-short"], e("101", { kind: "SALE_DEED", documentId: "   " }, { status: 400 })),
    switchOff(e("101", { kind: 5 })),
    roleFirst(e("101", { kind: 5 })),
    one("refuse-kind-wrong-type", ["validation:kind:wrong-type"], e("101", { kind: 5 }, { status: 400 })),
    ...wrongTypes((body, expect) => e("101", { kind: "OTHER", ...body }, expect), [["titleLinkId", 5], ["person", 5], ["documentId", 5], ["issuedOn", {}], ["reference", 5], ["issuer", 5], ["note", 5]]),
    ...guards(() => e("101", { kind: "OTHER", note: "guarded" })),
  ];
  write("scenarios-admin-sales-title-unit-evidence.json", route, { TitleChain: TITLE_KEYS.TitleChain, TitleEvidence: TITLE_KEYS.TitleEvidence, Person: TITLE_KEYS.Person, Document: TITLE_KEYS.Document, UnitEvent: UNIT_EVENT }, sc);
}

for (const [name, body] of files) fs.writeFileSync(`${DIR}/${name}`, JSON.stringify(body, null, 2) + "\n");
console.log(files.map(([n, b]) => `${n}: ${b.scenarios.length} scenarios, ${b.scenarios.reduce((k, s) => k + s.requests.length, 0)} requests`).join("\n"));
