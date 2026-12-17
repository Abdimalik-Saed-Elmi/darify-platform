// Generates the #204 (P3 M25) write-comparator scenario files: the fourteen writes of /global/plans and
// /global/promo-codes, each a PRESERVED file (both arms must answer alike) and, where the engines differ on purpose
// or pending a ruling, a -ruled.json file. Run from apps/api:
//   node ../../docs/docs/findings/P3-M25-platform-catalogue/gen-scenarios.mjs
//
// The fixture (sukaan_b23_test, one Company "Hamar Homes"): four plans - Starter (retired), Professional (retired),
// Enterprise (on sale; the Company is on it, membership pinned to its version 1) and Unlimited (retired) - each with
// its version 1 and fifteen feature values; fifteen feature definitions, none deleted; no promo code, no promo usage.
//
// What no preserved scenario sends (each is measured instead, see README.txt):
//   - a soft-deleted plan's name, or a deleted promo code's code, again (ruling 8, batch 2): MongoDB's unique index
//     covers deleted rows, PostgreSQL's partial one does not. In the -ruled.json files.
//   - a promo code PostgreSQL's CHECK refuses - a per cent above 100 (ruling 6, batch 2). In the -ruled.json files.
//   - a feature value naming no feature definition: MongoDB keeps it (no foreign key), PostgreSQL's foreign key
//     refuses it and the handler answers 500. In the -ruled.json files, as a NEW candidate (no batch-2 number).
//   - an id in a body (planVersionId, companyIds, a preview's real companyId): a row has a different id on each arm.
import fs from "node:fs";

const DIR = "scripts/p2/write-comparator";
const actors = JSON.parse(fs.readFileSync(`${DIR}/scenarios-manager-facilities-put.json`, "utf8")).actors;
const G = "/api/v1/global";
const CO = { model: "Company", where: { name: "Hamar Homes" } };
const PLAN = (name) => ({ model: "SubscriptionPlan", where: { name } });
const PROMO = (code) => ({ model: "PromoCode", where: { code } });
const AUDIT_KEY = ["entityType", "entityId", "action", "description"];
const NOT_A_ROW = "665f0000000000000000c0de"; // a well-formed ObjectId hex that names no row on either arm

const one = (name, covers, request, more = {}) => ({ name, covers, ...more, requests: [request] });

/** The global mount's chain: authenticate, then authorize(GLOBAL_ADMIN) (src/routes/global/index.ts). */
function guards(req) {
  const s = (name, covers, extra, more = {}) => ({ name, covers, ...more, requests: [{ ...req(), actor: "global", ...extra }] });
  return [
    s("refuse-no-token", ["guard:authenticate:NO_TOKEN"], { actor: null, expect: { status: 401, code: "NO_TOKEN" } }),
    s("refuse-invalid-token", ["guard:authenticate:INVALID_TOKEN"], { token: "bad-signature", expect: { status: 401, code: "INVALID_TOKEN" } }),
    s("refuse-expired-token", ["guard:authenticate:TOKEN_EXPIRED"], { token: "expired", expect: { status: 401, code: "TOKEN_EXPIRED" } }),
    {
      name: "refuse-revoked-token",
      covers: ["guard:authenticate:TOKEN_REVOKED"],
      why: "POST /auth/logout blacklists the bearer token (in memory: the arms run without Redis); the same token is then refused",
      requests: [{ actor: "global", method: "POST", path: "/api/v1/auth/logout", expect: { status: 200, code: "LOGOUT_SUCCESS" } }, { ...req(), actor: "global", expect: { status: 401, code: "TOKEN_REVOKED" } }],
    },
    s("refuse-user-deleted", ["guard:authenticate:USER_NOT_FOUND"], { expect: { status: 401, code: "USER_NOT_FOUND" } }, { setup: [{ model: "User", where: { email: "global@gmail.com" }, set: { isDeleted: true } }] }),
    s("refuse-user-inactive", ["guard:authenticate:USER_INACTIVE"], { expect: { status: 403, code: "USER_INACTIVE" } }, { setup: [{ model: "User", where: { email: "global@gmail.com" }, set: { isActive: false } }] }),
    s("refuse-authenticate-fails", ["guard:authenticate:AUTH_ERROR"], { expect: { status: 500, code: "AUTH_ERROR" } }, {
      why: "the user lookup throws (a declared fault at User.findUnique, both arms): authenticate's catch-all answers 500 AUTH_ERROR, and nothing is written",
      fault: "User.findUnique",
    }),
    ...[["admin", "ADMIN"], ["manager", "MANAGER"], ["owner", "PROPERTY_OWNER"], ["tenant", "TENANT"]].map(([actor, role]) =>
      s(`refuse-role-${role.toLowerCase().replace(/_/g, "-")}`, [`guard:role:${role}`], { actor, expect: { status: 403, code: "INSUFFICIENT_PERMISSIONS" } })),
    s("refuse-role-utility-admin", ["guard:role:UTILITY_ADMIN"], { actor: "utility", expect: { status: 403, code: "INSUFFICIENT_PERMISSIONS" } }, {
      why: "the fixture holds no UTILITY_ADMIN; one owner's role is set to it for this scenario on both arms and restored after",
      setup: [{ model: "User", where: { email: "mohamed.owner@hamarhomes.test" }, set: { role: "UTILITY_ADMIN" } }],
    }),
  ];
}

/**
 * The derived validation tags, one scenario each: `fields` is [field, required, kind] with kind "str" (a string with a
 * min length: too-short is a blank), "num" (z.coerce.number: wrong-type is an object, which coerces to NaN), "date",
 * "bool", "enum", "arr", "arrmin" (an array with a min: too-short is a string, refused under the field's own key).
 */
/** A setup edit that pins a row's createdAt and updatedAt to one instant on both arms (reverted after the scenario). */
const PIN_CLOCK = (model, where) => [{ model, where, set: { createdAt: "2026-11-30T00:00:00.000Z", updatedAt: "2026-11-30T00:00:00.000Z" } }];

function validation(make, valid, fields, emptyStatus, emptyExtra = {}) {
  // sanitizeAll spreads the body (`{ ...obj }`), so an array arrives as an object of its indexes: a schema whose fields
  // are all optional reads it as an EMPTY body and answers its 2xx (emptyStatus), as Express did. bindings.ts excludes
  // the tag there, pinned by this scenario.
  const out = [
    emptyStatus
      ? one("an-array-body-is-read-as-an-empty-body", [], make(["x"], { status: emptyStatus }), emptyExtra)
      : one("refuse-body-not-an-object", ["validation:body:not-an-object"], make(["x"], { status: 400 })),
  ];
  for (const [f, required, kind] of fields) {
    const wrong = kind === "num" || kind === "date" ? {} : kind === "str" || kind === "enum" ? 5 : kind === "bool" ? 5 : 5;
    out.push(one(`refuse-${f}-wrong-type`, [`validation:${f}:wrong-type`], make({ ...valid, [f]: wrong }, { status: 400 })));
    if (required) {
      const body = { ...valid };
      delete body[f];
      out.push(one(`refuse-${f}-missing`, [`validation:${f}:missing`], make(body, { status: 400 })));
    }
    if (kind === "str" || kind === "arrmin") out.push(one(`refuse-${f}-too-short`, [`validation:${f}:too-short`], make({ ...valid, [f]: kind === "str" ? "   " : "x" }, { status: 400 })));
  }
  return out;
}

const files = [];
const write = (name, route, naturalKeys, scenarios) => {
  const n = scenarios.reduce((k, s) => k + s.requests.length, 0);
  if (n > 90) throw new Error(`${name}: ${n} requests per arm`);
  files.push([name, { lane: "p2-core-writes", route, actors, naturalKeys, scenarios }]);
};
const getPlan = (name) => ({ actor: "global", method: "GET", path: `${G}/plans/:id`, params: { id: PLAN(name) }, expect: { status: 200 } });
const getBill = () => ({ actor: "global", method: "GET", path: `${G}/selling/:companyId/billing`, params: { companyId: CO }, expect: { status: 200 } });
const PLAN_KEYS = { AuditLog: AUDIT_KEY, SubscriptionPlan: ["name"], SubscriptionPlanVersion: ["planId", "version"], SubscriptionPlanFeature: ["planId", "featureKey"] };

// ==================================================================================== POST /plans (PL1)
{
  const route = `POST ${G}/plans`;
  const r = (body, expect) => ({ actor: "global", method: "POST", path: `${G}/plans`, body, expect });
  const valid = { name: "M25 Valid", monthlyPrice: 10, setupPrice: 0, maxBuildings: 1, maxStaffUsers: 1 };
  const sc = [
    { name: "create-a-plan", covers: ["handler:2xx"], why: "a plan and its version 1 at the same prices, read back; then the same name again is refused",
      requests: [r({ name: "M25 Growth", monthlyPrice: 149, setupPrice: 300, pricePerExtraBuilding: 25, maxBuildings: 3, maxStaffUsers: 8, sortOrder: 5, reason: "  M25 launch  " }, { status: 201 }), getPlan("M25 Growth"),
        r({ name: "M25 Growth", monthlyPrice: 1, setupPrice: 1, maxBuildings: 1, maxStaffUsers: 1 }, { status: 400, code: "NAME_TAKEN" })] },
    { name: "create-with-features", covers: ["handler:2xx"], why: "feature values that name existing definitions are written with the plan (createMany), read back",
      requests: [r({ name: "M25 Featured", monthlyPrice: 59, setupPrice: 0, maxBuildings: 1, maxStaffUsers: 2, features: [{ featureKey: "support", valueType: "TEXT", value: "Email" }, { featureKey: "units", valueType: "UNLIMITED", value: "Unlimited" }] }, { status: 201 }), getPlan("M25 Featured"),
        r({ name: "M25 Featured", monthlyPrice: 1, setupPrice: 1, maxBuildings: 1, maxStaffUsers: 1 }, { status: 400, code: "NAME_TAKEN" })] },
    one("create-numbers-as-strings", ["handler:2xx"], r({ name: "M25 Strings", monthlyPrice: "75.5", setupPrice: "0", pricePerExtraBuilding: "12.25", maxBuildings: "2", maxStaffUsers: "-1", sortOrder: "11" }, { status: 201 }), { why: "z.coerce on every number: strings are stored as numbers on both arms" }),
    one("create-defaults", ["handler:2xx"], r({ name: "  M25 Defaults  ", monthlyPrice: 20, setupPrice: 5, maxBuildings: -1, maxStaffUsers: -1 }, { status: 201 }), {
      why: "no pricePerExtraBuilding (0), no sortOrder (the highest live order plus one), no reason (version 1's reason is 'New plan'); the name is trimmed; -1 is unlimited" }),
    one("create-sub-cent-price", ["handler:2xx"], r({ name: "M25 Sub-cent", monthlyPrice: 10.005, setupPrice: 0.001, pricePerExtraBuilding: 33.335, maxBuildings: 1, maxStaffUsers: 1 }, { status: 201 }), {
      why: "loose money input stays as it is in Phase 3 (batch 1 ruling 4): a price finer than a cent is stored as given on both arms" }),
    one("create-zero-price", ["handler:2xx"], r({ name: "M25 Free", monthlyPrice: 0, setupPrice: 0, maxBuildings: 1, maxStaffUsers: 1 }, { status: 201 })),
    one("refuse-name-taken", [], r({ ...valid, name: "Enterprise" }, { status: 400, code: "NAME_TAKEN" }), { why: "pins handler:name-taken-400 (bindings.ts)" }),
    one("refuse-name-of-a-retired-plan", [], r({ ...valid, name: "Starter" }, { status: 400, code: "NAME_TAKEN" }), { why: "a retired plan is not deleted: its name is still taken" }),
    one("refuse-negative-price", [], r({ ...valid, monthlyPrice: -1 }, { status: 400 })),
    one("refuse-allowance-below-minus-one", [], r({ ...valid, maxBuildings: -2 }, { status: 400 })),
    one("refuse-fractional-allowance", [], r({ ...valid, maxStaffUsers: 1.5 }, { status: 400 })),
    one("refuse-name-over-a-hundred", [], r({ ...valid, name: "p".repeat(101) }, { status: 400 })),
    one("refuse-feature-value-type-unknown", [], r({ ...valid, name: "M25 Bad Feature", features: [{ featureKey: "support", valueType: "COLOUR", value: "x" }] }, { status: 400 })),
    ...validation((body, expect) => r(body, expect), valid, [
      ["name", true, "str"], ["monthlyPrice", true, "num"], ["setupPrice", true, "num"], ["pricePerExtraBuilding", false, "num"],
      ["maxBuildings", true, "num"], ["maxStaffUsers", true, "num"], ["sortOrder", false, "num"], ["reason", false, "str"], ["features", false, "arr"],
    ]),
    ...guards(() => r({ ...valid, name: "M25 Refused" }, undefined)),
    one("partial-failure-audit-write", [], r({ ...valid, name: "M25 No Audit" }, { status: 500 }), {
      fault: "AuditLog.create", why: "the plan and its version 1 are written, then the audit write fails: both stay and the answer is 500 on both arms" }),
  ];
  write("scenarios-global-plans-post.json", route, PLAN_KEYS, sc);

  const ruled = [
    { name: "ruling-8-reuse-a-deleted-plans-name", covers: [], setup: [{ model: "SubscriptionPlan", where: { name: "Unlimited" }, set: { isDeleted: true, name: "M25 Gone" } }],
      why: "OWNER RULING 8 (batch 2, approved 17 Dec, RUN.md): a deleted plan or promo-code name is reusable. MongoDB: createPlan's check skips deleted plans, then the full unique index on name refuses the insert (P2002) and postPlan answers 500. PostgreSQL: subscription_plan_name_live_key is partial, the plan is created, 201",
      requests: [r({ ...valid, name: "M25 Gone" }, { status: 500 })] },
    { name: "ruling-6-fk-feature-value-names-no-definition", covers: [],
      why: "OWNER RULING 6 (by analogy: FK), taken on the recommendation 17 Dec (RUN.md): a feature value naming no definition answers 400 on the new stack, nothing written. MongoDB has no foreign key: the plan is created with a value for a key no definition has, 201. PostgreSQL's subscription_plan_feature_feature_key_fkey refuses it inside the transaction, nothing is written, and postPlan answers 500",
      requests: [r({ ...valid, name: "M25 Dangling", features: [{ featureKey: "m25_no_such_feature", valueType: "TEXT", value: "x" }] }, { status: 201 })] },
  ];
  write("scenarios-global-plans-post-ruled.json", route, PLAN_KEYS, ruled);
}

// ==================================================================================== PUT /plans/:id (PL2)
{
  const route = `PUT ${G}/plans/:id`;
  const p = (name, body, expect) => ({ actor: "global", method: "PUT", path: `${G}/plans/:id`, params: { id: PLAN(name) }, body, expect });
  const sc = [
    { name: "rename-a-plan", covers: ["handler:2xx"], why: "a retired plan renamed (no version, no price), read back; then renamed to a taken name, refused",
      requests: [p("Professional", { name: "  Professional Plus " }, { status: 200 }), getPlan("Professional Plus"), p("Professional Plus", { name: "Enterprise" }, { status: 400, code: "NAME_TAKEN" })] },
    one("reorder-with-a-string-keeping-its-own-name", ["handler:2xx"], p("Starter", { name: "Starter", sortOrder: "7" }, { status: 200 }), { why: "the order coerced from a string; the duplicate check excludes the plan itself" }),
    one("take-off-sale", ["handler:2xx"], p("Enterprise", { isActive: false }, { status: 200 }), { why: "isActive false: no new Company may pick it; the Company on it keeps it" }),
    one("put-back-on-sale", ["handler:2xx"], p("Unlimited", { isActive: true }, { status: 200 }), { why: "a retired plan switched back on: retiredAt is NOT cleared (only unretire does that)" }),
    // Rows persist across scenarios and R4 masks only the instants a scenario itself wrote, so each writing scenario
    // above writes its OWN plan, and the two that write nothing (an empty body, an array body) start from a plan whose
    // updatedAt the setup pins to one instant on both arms - their 200 echoes it.
    one("an-empty-body-writes-nothing", [], p("Starter", {}, { status: 200 }), { setup: PIN_CLOCK("SubscriptionPlan", { name: "Starter" }), why: "an update of nothing: 200 with the plan as it was, no row changes (observed on both arms)" }),
    one("refuse-rename-to-a-taken-name", [], p("Starter", { name: "Unlimited" }, { status: 400, code: "NAME_TAKEN" }), { why: "pins handler:name-taken-400 (bindings.ts)" }),
    one("refuse-deleted-plan", [], p("Unlimited", { sortOrder: 1 }, { status: 404, code: "PLAN_NOT_FOUND" }), {
      setup: [{ model: "SubscriptionPlan", where: { name: "Unlimited" }, set: { isDeleted: true } }], why: "pins handler:plan-not-found-404 (bindings.ts): a deleted plan is not found" }),
    one("refuse-name-over-a-hundred", [], p("Starter", { name: "p".repeat(101) }, { status: 400 })),
    ...validation((body, expect) => p("Starter", body, expect), { sortOrder: 3 }, [["name", false, "str"], ["sortOrder", false, "num"], ["isActive", false, "bool"]], 200, { setup: PIN_CLOCK("SubscriptionPlan", { name: "Starter" }) }),
    ...guards(() => p("Starter", { sortOrder: 2 }, undefined)),
  ];
  write("scenarios-global-plans-put.json", route, PLAN_KEYS, sc);
  write("scenarios-global-plans-put-ruled.json", route, PLAN_KEYS, [
    { name: "ruling-8-rename-to-a-deleted-plans-name", covers: [], setup: [{ model: "SubscriptionPlan", where: { name: "Unlimited" }, set: { isDeleted: true, name: "M25 Gone" } }],
      why: "OWNER RULING 8 (batch 2, approved 17 Dec, RUN.md): a deleted plan or promo-code name is reusable. MongoDB: the duplicate check skips deleted plans, then the full unique index refuses the update (P2002) and putPlan answers 500. PostgreSQL: the partial index admits it, 200",
      requests: [p("Starter", { name: "M25 Gone" }, { status: 500 })] },
  ]);
}

// ==================================================================================== PUT /plans/:id/pricing (PL3)
{
  const route = `PUT ${G}/plans/:id/pricing`;
  const p = (name, body, expect) => ({ actor: "global", method: "PUT", path: `${G}/plans/:id/pricing`, params: { id: PLAN(name) }, body, expect });
  const ent = { monthlyPrice: 399, setupPrice: 1500, pricePerExtraBuilding: 0, maxBuildings: 5, maxStaffUsers: -1 };
  const valid = { ...ent, monthlyPrice: 450, reason: "M25 valid" };
  const fresh = { monthlyPrice: 100, setupPrice: 0, pricePerExtraBuilding: 0, maxBuildings: 1, maxStaffUsers: 1 };
  const mk = (name) => ({ actor: "global", method: "POST", path: `${G}/plans`, body: { name, ...fresh }, expect: { status: 201 } });
  const sc = [
    { name: "reprice-the-companys-plan", covers: ["handler:2xx"],
      why: "Enterprise priced up: version 2 is appended and the plan's mirror moves, but the Company stays on version 1 - its bill is read back before and after and must not move; the same prices again are refused",
      requests: [getBill(), p("Enterprise", { ...ent, monthlyPrice: 449, pricePerExtraBuilding: 50, reason: "  M25 price rise  " }, { status: 200 }), getBill(), getPlan("Enterprise"),
        p("Enterprise", { ...ent, monthlyPrice: 449, pricePerExtraBuilding: 50, reason: "again" }, { status: 409, code: "NO_CHANGE" })] },
    // Rows persist across scenarios and R4 masks only the instants a scenario itself wrote, and the answer carries every
    // version of the plan: so each later price change is made on a plan the scenario first makes itself (POST /plans,
    // whose rows - AuditLog, SubscriptionPlan, SubscriptionPlanVersion - are this route's declared set).
    { name: "reprice-dated-and-as-strings", covers: ["handler:2xx"], why: "version 2 of a new plan, effective from a stated date; z.coerce on every number",
      requests: [mk("M25 Dated"), p("M25 Dated", { monthlyPrice: "499.99", setupPrice: "1500", pricePerExtraBuilding: "50", maxBuildings: "6", maxStaffUsers: "-1", effectiveFrom: "2027-01-01T00:00:00.000Z", reason: "M25 next year" }, { status: 200 })] },
    { name: "reprice-sub-cent", covers: ["handler:2xx"], why: "batch 1 ruling 4: stored as given on both arms",
      requests: [mk("M25 Sub-cent"), p("M25 Sub-cent", { ...ent, monthlyPrice: 33.335, reason: "M25 sub-cent" }, { status: 200 })] },
    { name: "reprice-allowance-only-then-the-same-again", covers: ["handler:2xx"], why: "a change of allowance alone is a new version too; the same prices and allowances again are refused (pins handler:no-change-409)",
      requests: [mk("M25 Allowance"), p("M25 Allowance", { ...fresh, maxBuildings: 7, reason: "M25 one more building" }, { status: 200 }),
        p("M25 Allowance", { ...fresh, maxBuildings: 7, reason: "M25 nothing" }, { status: 409, code: "NO_CHANGE" })] },
    one("refuse-retired-plan", [], p("Starter", { monthlyPrice: 120, setupPrice: 650, pricePerExtraBuilding: 0, maxBuildings: 1, maxStaffUsers: 2, reason: "M25 retired" }, { status: 400, code: "PLAN_RETIRED" }), { why: "pins handler:plan-retired-400 (bindings.ts)" }),
    one("refuse-deleted-plan", [], p("Unlimited", { ...valid }, { status: 404, code: "PLAN_NOT_FOUND" }), {
      setup: [{ model: "SubscriptionPlan", where: { name: "Unlimited" }, set: { isDeleted: true } }], why: "pins handler:plan-not-found-404 (bindings.ts)" }),
    one("refuse-negative-price", [], p("Enterprise", { ...valid, setupPrice: -0.01 }, { status: 400 })),
    one("refuse-effective-from-not-a-datetime", [], p("Enterprise", { ...valid, effectiveFrom: "next tuesday" }, { status: 400 })),
    ...validation((body, expect) => p("Enterprise", body, expect), valid, [
      ["monthlyPrice", true, "num"], ["setupPrice", true, "num"], ["pricePerExtraBuilding", true, "num"], ["maxBuildings", true, "num"],
      ["maxStaffUsers", true, "num"], ["effectiveFrom", false, "enum"], ["reason", true, "str"],
    ]),
    ...guards(() => p("Enterprise", valid, undefined)),
    // The audit write failing after the version is NOT here: a row may be written by one scenario only (R4 masks only
    // the instants a scenario wrote), the only plan on sale with a version is the Company's - written above - and a
    // declared fault fails every AuditLog write of its scenario, so it cannot make its own plan first. Recorded in
    // src/gateway/platform-catalogue-handover.test.ts and run in platform-catalogue.postgres.test.ts.
  ];
  write("scenarios-global-plans-pricing.json", route, PLAN_KEYS, sc);
}

// ==================================================================================== retire / unretire (PL4, PL5)
{
  const route = `POST ${G}/plans/:id/retire`;
  const p = (name, expect) => ({ actor: "global", method: "POST", path: `${G}/plans/:id/retire`, params: { id: PLAN(name) }, expect });
  write("scenarios-global-plans-retire.json", route, PLAN_KEYS, [
    { name: "retire-the-companys-plan", covers: ["handler:2xx"], why: "Enterprise retired while the Company is on it (companiesKeepingIt 1); the Company's bill is read back and must not move; retiring it again is refused",
      requests: [p("Enterprise", { status: 200 }), getBill(), p("Enterprise", { status: 409, code: "NO_CHANGE" })] },
    one("refuse-already-retired", [], p("Starter", { status: 409, code: "NO_CHANGE" }), { why: "pins handler:already-retired-409 (bindings.ts)" }),
    one("refuse-deleted-plan", [], p("Unlimited", { status: 404, code: "PLAN_NOT_FOUND" }), { setup: [{ model: "SubscriptionPlan", where: { name: "Unlimited" }, set: { isDeleted: true } }] }),
    ...guards(() => p("Professional", undefined)),
    one("partial-failure-audit-write", [], p("Professional", { status: 500 }), { setup: [{ model: "SubscriptionPlan", where: { name: "Professional" }, set: { retiredAt: null } }],
      fault: "AuditLog.create", why: "Professional (put back on sale by the setup) is retired, then the audit write fails: it stays retired... until the setup is reverted - the row delta is compared before the revert" }),
  ]);
}
{
  const route = `POST ${G}/plans/:id/unretire`;
  const p = (name, expect) => ({ actor: "global", method: "POST", path: `${G}/plans/:id/unretire`, params: { id: PLAN(name) }, expect });
  write("scenarios-global-plans-unretire.json", route, PLAN_KEYS, [
    { name: "unretire-a-plan", covers: ["handler:2xx"], why: "Starter back on sale, read back; again is refused", requests: [p("Starter", { status: 200 }), getPlan("Starter"), p("Starter", { status: 409, code: "NO_CHANGE" })] },
    one("refuse-not-retired", [], p("Enterprise", { status: 409, code: "NO_CHANGE" }), { why: "pins handler:not-retired-409 (bindings.ts)" }),
    one("refuse-deleted-plan", [], p("Unlimited", { status: 404, code: "PLAN_NOT_FOUND" }), { setup: [{ model: "SubscriptionPlan", where: { name: "Unlimited" }, set: { isDeleted: true } }] }),
    ...guards(() => p("Professional", undefined)),
  ]);
}

// ==================================================================================== PUT /plans/:id/features (PL6)
{
  const route = `PUT ${G}/plans/:id/features`;
  const p = (name, body, expect) => ({ actor: "global", method: "PUT", path: `${G}/plans/:id/features`, params: { id: PLAN(name) }, body, expect });
  const valid = { features: [{ featureKey: "support", valueType: "TEXT", value: "Phone" }] };
  write("scenarios-global-plans-features-put.json", route, PLAN_KEYS, [
    one("replace-the-matrix", ["handler:2xx"], p("Starter", { features: [{ featureKey: "properties_buildings", valueType: "NUMBER", value: " 2 " }, { featureKey: "custom_branding", valueType: "BOOLEAN", value: "true" }, { featureKey: "support", valueType: "CURRENCY", value: "15" }] }, { status: 200 }), {
      why: "Starter's fifteen values are deleted and three written (values trimmed), in one transaction" }),
    one("replace-with-one", ["handler:2xx"], p("Enterprise", { features: [{ featureKey: "units", valueType: "UNLIMITED", value: "Unlimited" }] }, { status: 200 })),
    // Each writing scenario replaces its OWN plan's values: a value written by an earlier scenario, deleted later, carries
    // instants R4 does not mask (rows persist across scenarios).
    one("replace-a-retired-plans-values", ["handler:2xx"], p("Unlimited", { features: [{ featureKey: "training", valueType: "TEXT", value: "Paid" }] }, { status: 200 }), { why: "a retired plan's matrix may still be edited" }),
    one("refuse-no-features", [], p("Starter", { features: [] }, { status: 400 }), { why: "min(1): a plan's matrix is never emptied through this route" }),
    one("refuse-value-type-unknown", [], p("Starter", { features: [{ featureKey: "support", valueType: "COLOUR", value: "x" }] }, { status: 400 })),
    one("refuse-value-blank", [], p("Starter", { features: [{ featureKey: "support", valueType: "TEXT", value: "  " }] }, { status: 400 })),
    one("refuse-deleted-plan", [], p("Unlimited", valid, { status: 404, code: "PLAN_NOT_FOUND" }), { setup: [{ model: "SubscriptionPlan", where: { name: "Unlimited" }, set: { isDeleted: true } }] }),
    ...validation((body, expect) => p("Professional", body, expect), valid, [["features", true, "arrmin"]]),
    ...guards(() => p("Professional", valid, undefined)),
  ]);
  write("scenarios-global-plans-features-put-ruled.json", route, PLAN_KEYS, [
    { name: "ruling-6-fk-feature-value-names-no-definition", covers: [],
      why: "OWNER RULING 6 (by analogy: FK), taken on the recommendation 17 Dec (RUN.md): a feature value naming no definition answers 400 on the new stack, nothing written. MongoDB: the plan's values are replaced by one naming no definition, 200. PostgreSQL: the foreign key refuses it, the transaction rolls back (the old values stay) and putPlanFeatures answers 500",
      requests: [p("Professional", { features: [{ featureKey: "m25_no_such_feature", valueType: "TEXT", value: "x" }] }, { status: 200 })] },
  ]);
}

// ==================================================================================== feature definitions (PL7-PL9)
{
  const DEF_KEYS = { SubscriptionFeatureDefinition: ["featureKey"], SubscriptionPlanFeature: ["planId", "featureKey"] };
  const post = (body, expect) => ({ actor: "global", method: "POST", path: `${G}/plans/features`, body, expect });
  const valid = { featureKey: "m25_valid", label: "M25 valid" };
  write("scenarios-global-plans-features-post.json", `POST ${G}/plans/features`, DEF_KEYS, [
    one("add-a-feature", ["handler:2xx"], post({ featureKey: "m25_reports", label: "  Custom reports ", sortOrder: "20" }, { status: 201 })),
    one("add-with-the-next-order", ["handler:2xx"], post({ featureKey: "m25_api", label: "API access" }, { status: 201 }), { why: "no sortOrder: the highest live order plus one" }),
    one("an-existing-key-is-relabelled", ["handler:2xx"], post({ featureKey: "training", label: "Training and onboarding" }, { status: 201 }), {
      why: "upsertFeatureDefinition: a key that exists is updated (label; order kept), and the route still answers 201" }),
    one("refuse-key-with-capitals", [], post({ featureKey: "M25_Reports", label: "x" }, { status: 400 })),
    one("refuse-key-with-a-dash", [], post({ featureKey: "m25-reports", label: "x" }, { status: 400 })),
    one("refuse-key-over-eighty", [], post({ featureKey: "k".repeat(81), label: "x" }, { status: 400 })),
    ...validation(post, valid, [["featureKey", true, "str"], ["label", true, "str"], ["sortOrder", false, "num"]]),
    ...guards(() => post(valid, undefined)),
  ]);
  const DEF = (featureKey) => ({ model: "SubscriptionFeatureDefinition", where: { featureKey } });
  const put = (body, expect) => ({ actor: "global", method: "PUT", path: `${G}/plans/features/:key`, params: { key: DEF("training") }, body, expect });
  write("scenarios-global-plans-features-key-put.json", `PUT ${G}/plans/features/:key`, DEF_KEYS, [
    ...validation(put, { label: "x" }, [["label", false, "str"], ["sortOrder", false, "num"]], 200),
    ...guards(() => put({ label: "M25 refused" }, undefined)),
  ]);
  const del = (expect) => ({ actor: "global", method: "DELETE", path: `${G}/plans/features/:key`, params: { key: DEF("support") }, expect });
  write("scenarios-global-plans-features-key-delete.json", `DELETE ${G}/plans/features/:key`, DEF_KEYS, [
    one("refuse-a-key-no-definition-has", [], del({ status: 404, code: "PLAN_NOT_FOUND" }), {
      why: "the :key is the definition's row id on each arm (path-params.ts), which no definition has as its featureKey: 404 on both, nothing removed (pins handler:not-found-404)" }),
    ...guards(() => del(undefined)),
  ]);
}

// ==================================================================================== membership version (PL10)
{
  const route = `PUT ${G}/plans/memberships/:membershipId/version`;
  const p = (body, expect) => ({ actor: "global", method: "PUT", path: `${G}/plans/memberships/:membershipId/version`, params: { membershipId: { model: "CompanyMembership", where: { companyId: CO } } }, body, expect });
  const valid = { planVersionId: NOT_A_ROW, reason: "M25 move" };
  write("scenarios-global-plans-membership-version.json", route, { AuditLog: AUDIT_KEY, CompanyMembership: ["companyId"] }, [
    one("refuse-a-version-no-row-has", [], p(valid, { status: 404, code: "VERSION_NOT_FOUND" }), { why: "a well-formed id no version has: 404 on both, nothing written (pins handler:version-not-found-404)" }),
    one("refuse-reason-blank", [], p({ ...valid, reason: "   " }, { status: 400 })),
    ...validation(p, valid, [["planVersionId", true, "str"], ["reason", true, "str"]]),
    ...guards(() => p(valid, undefined)),
  ]);
}

// ==================================================================================== promo codes (PC1-PC4)
{
  const PROMO_KEYS = { PromoCode: ["code"] };
  const post = (body, expect) => ({ actor: "global", method: "POST", path: `${G}/promo-codes`, body, expect });
  const valid = { code: "M25-VALID", discountType: "FIXED", discountValue: 10 };
  write("scenarios-global-promo-codes-post.json", `POST ${G}/promo-codes`, PROMO_KEYS, [
    one("create-fixed", ["handler:2xx"], post({ code: "  m25-fixed ", discountType: "FIXED", discountValue: 25 }, { status: 201 }), { why: "the code is trimmed and upper-cased; scope ALL, no list, no limit, no expiry" }),
    one("create-percentage-full", ["handler:2xx"], post({ code: "M25-HALF", discountType: "PERCENTAGE", discountValue: "50", maxRedemptions: "3", expiresAt: "2027-06-30T00:00:00.000Z" }, { status: 201 })),
    one("create-percentage-hundred", ["handler:2xx"], post({ code: "M25-FREE", discountType: "PERCENTAGE", discountValue: 100 }, { status: 201 }), { why: "100 per cent is the CHECK's own bound: stored on both" }),
    one("create-company-list-empty", ["handler:2xx"], post({ code: "M25-NOBODY", discountType: "FIXED", discountValue: 5, scope: "COMPANY_LIST", companyIds: [] }, { status: 201 }), {
      why: "a list scope with no Company: MongoDB's empty array, PostgreSQL's no promo_code_company row, read back as [] on both" }),
    one("create-sub-cent", ["handler:2xx"], post({ code: "M25-SUBCENT", discountType: "FIXED", discountValue: 0.005 }, { status: 201 }), { why: "batch 1 ruling 4: as given" }),
    one("create-no-limit-no-expiry-as-null", ["handler:2xx"], post({ code: "M25-NULLS", discountType: "FIXED", discountValue: 1, maxRedemptions: null, expiresAt: null }, { status: 201 })),
    one("refuse-code-taken", [], post({ ...valid, code: "m25-fixed" }, { status: 400 }), { why: "the same code in another case: upper-cased first, then taken (pins handler:code-taken-400)" }),
    one("refuse-discount-zero", [], post({ ...valid, discountValue: 0 }, { status: 400 })),
    one("refuse-discount-negative", [], post({ ...valid, discountValue: -5 }, { status: 400 })),
    one("refuse-type-none", [], post({ ...valid, discountType: "NONE" }, { status: 400 })),
    one("refuse-max-redemptions-zero", [], post({ ...valid, maxRedemptions: 0 }, { status: 400 })),
    one("refuse-code-over-forty", [], post({ ...valid, code: "C".repeat(41) }, { status: 400 })),
    ...validation(post, valid, [
      ["code", true, "str"], ["discountType", true, "enum"], ["discountValue", true, "num"], ["scope", false, "enum"],
      ["companyIds", false, "arr"], ["maxRedemptions", false, "num"], ["expiresAt", false, "date"],
    ]),
    ...guards(() => post({ ...valid, code: "M25-REFUSED" }, undefined)),
  ]);
  write("scenarios-global-promo-codes-post-ruled.json", `POST ${G}/promo-codes`, PROMO_KEYS, [
    { name: "ruling-6-percentage-above-a-hundred", covers: [],
      why: "OWNER RULING 6 (batch 2, approved 17 Dec, RUN.md): a promo value the PostgreSQL CHECK rejects answers 400 on the new stack. MongoDB stores a 150 per cent code, 201. PostgreSQL's promo_code_discount_value_agrees_with_discount_type refuses the insert and postPromoCode's catch answers 400 with the client's message",
      requests: [post({ code: "M25-TOOMUCH", discountType: "PERCENTAGE", discountValue: 150 }, { status: 201 })] },
    { name: "ruling-8-reuse-a-deleted-code", covers: [],
      why: "OWNER RULING 8 (batch 2, approved 17 Dec, RUN.md): a deleted plan or promo-code name is reusable. The code is made and deleted, then made again. MongoDB: createPromoCode's check skips the deleted row and the full unique index refuses the insert, 400 with the client's message. PostgreSQL: promo_code_code_live_key is partial, 201",
      requests: [post({ code: "M25-AGAIN", discountType: "FIXED", discountValue: 5 }, { status: 201 }),
        { actor: "global", method: "DELETE", path: `${G}/promo-codes/:id`, params: { id: PROMO("M25-AGAIN") }, expect: { status: 200 } },
        post({ code: "M25-AGAIN", discountType: "FIXED", discountValue: 7 }, { status: 400 })] },
  ]);

  const make = (code, extra = {}) => post({ code, discountType: "FIXED", discountValue: 10, ...extra }, { status: 201 });
  const put = (code, body, expect) => ({ actor: "global", method: "PUT", path: `${G}/promo-codes/:id`, params: { id: PROMO(code) }, body, expect });
  const two = (name, covers, code, body, expect, more = {}, extra = {}) => ({ name, covers, ...more, requests: [make(code, extra), put(code, body, expect)] });
  write("scenarios-global-promo-codes-put.json", `PUT ${G}/promo-codes/:id`, PROMO_KEYS, [
    two("amend-the-discount", ["handler:2xx"], "M25-P1", { discountValue: "12.5" }, { status: 200 }),
    two("fixed-to-percentage", ["handler:2xx"], "M25-P2", { discountType: "PERCENTAGE", discountValue: 15 }, { status: 200 }),
    two("limit-and-expiry", ["handler:2xx"], "M25-P3", { maxRedemptions: 10, expiresAt: "2027-01-31T00:00:00.000Z" }, { status: 200 }),
    two("clear-limit-and-expiry", ["handler:2xx"], "M25-P4", { maxRedemptions: null, expiresAt: null }, { status: 200 }, {}, { maxRedemptions: 2, expiresAt: "2027-03-01T00:00:00.000Z" }),
    two("switch-off", ["handler:2xx"], "M25-P5", { isActive: false }, { status: 200 }),
    two("rename-is-stored-as-given", ["handler:2xx"], "M25-P6", { code: " m25-p6-renamed " }, { status: 200 }, {
      why: "updatePromoCode writes the code TRIMMED but NOT upper-cased (createPromoCode upper-cases): the row holds 'm25-p6-renamed' on both arms - a finding, preserved" }),
    two("scope-to-an-empty-list", ["handler:2xx"], "M25-P7", { scope: "COMPANY_LIST", companyIds: [] }, { status: 200 }),
    two("an-empty-body-still-writes", ["handler:2xx"], "M25-P8", {}, { status: 200 }),
    two("refuse-discount-zero", [], "M25-P9", { discountValue: 0 }, { status: 400 }),
    ...validation((body, expect) => put("M25-P1", body, expect), {}, [
      ["code", false, "str"], ["discountType", false, "enum"], ["discountValue", false, "num"], ["scope", false, "enum"],
      ["companyIds", false, "arr"], ["maxRedemptions", false, "num"], ["expiresAt", false, "date"], ["isActive", false, "bool"],
    ], 200, { setup: PIN_CLOCK("PromoCode", { code: "M25-P1" }), why: "writes nothing: the 200 echoes M25-P1 as amend-the-discount left it, its updatedAt pinned by the setup" }),
    ...guards(() => put("M25-P1", { discountValue: 3 }, undefined)),
  ]);
  write("scenarios-global-promo-codes-put-ruled.json", `PUT ${G}/promo-codes/:id`, PROMO_KEYS, [
    { name: "ruling-6-fixed-150-becomes-a-percentage", covers: [],
      why: "OWNER RULING 6 (batch 2, approved 17 Dec, RUN.md): a promo value the PostgreSQL CHECK rejects answers 400 on the new stack. A fixed 150 off becomes 150 per cent. MongoDB stores it, 200. PostgreSQL's CHECK refuses the update and putPromoCode's catch answers 400 with the client's message",
      requests: [make("M25-R1", { discountValue: 150 }), put("M25-R1", { discountType: "PERCENTAGE" }, { status: 200 })] },
  ]);

  const del = (code, expect) => ({ actor: "global", method: "DELETE", path: `${G}/promo-codes/:id`, params: { id: PROMO(code) }, expect });
  write("scenarios-global-promo-codes-delete.json", `DELETE ${G}/promo-codes/:id`, PROMO_KEYS, [
    { name: "delete-a-code", covers: ["handler:2xx"], requests: [make("M25-D1"), del("M25-D1", { status: 200 })] },
    // A code deleted TWICE is not here: the first DELETE answers an updatedAt the second overwrites, and R4 masks only
    // the instants a row ends the scenario with, so it differs by the clock alone. Recorded in
    // src/gateway/platform-catalogue-handover.test.ts ("promo DELETE twice").
    ...guards(() => del("M25-D1", undefined)),
  ]);
}
{
  const PROMO_KEYS = { PromoCode: ["code"] };
  const make = (code, extra = {}) => ({ actor: "global", method: "POST", path: `${G}/promo-codes`, body: { code, discountType: "FIXED", discountValue: 20, ...extra }, expect: { status: 201 } });
  const ap = (code, body, expect) => ({ actor: "global", method: "POST", path: `${G}/promo-codes/:id/apply`, params: { id: PROMO(code) }, body, expect });
  const valid = { companyId: NOT_A_ROW, amount: 100 };
  write("scenarios-global-promo-codes-apply.json", `POST ${G}/promo-codes/:id/apply`, PROMO_KEYS, [
    { name: "preview-fixed-discount", covers: [], why: "20 off 100: 80, and nothing written (pins handler:2xx, bindings.ts)", requests: [make("M25-A1"), ap("M25-A1", valid, { status: 200 })] },
    { name: "preview-fixed-above-the-amount", covers: [], why: "a fixed discount is capped at the amount: 15 off 15, final 0", requests: [ap("M25-A1", { ...valid, amount: "15" }, { status: 200 })] },
    { name: "preview-percentage-rounded", covers: [], why: "12.5 per cent of 99.99 rounded to the cent in JavaScript on both arms (12.5)",
      requests: [make("M25-A2", { discountType: "PERCENTAGE", discountValue: 12.5 }), ap("M25-A2", { ...valid, amount: 99.99 }, { status: 200 })] },
    { name: "preview-sub-cent-amount", covers: [], requests: [ap("M25-A2", { ...valid, amount: 0.015 }, { status: 200 })] },
    { name: "refuse-expired", covers: [], why: "expired against the arms' frozen clock (2026-12-01): 400 PROMO_EXPIRED",
      requests: [make("M25-A3", { expiresAt: "2026-11-01T00:00:00.000Z" }), ap("M25-A3", valid, { status: 400, code: "PROMO_EXPIRED" })] },
    { name: "refuse-outside-its-list", covers: [], why: "a COMPANY_LIST code with no Company on its list: 400 PROMO_SCOPE",
      requests: [make("M25-A4", { scope: "COMPANY_LIST", companyIds: [] }), ap("M25-A4", valid, { status: 400, code: "PROMO_SCOPE" })] },
    { name: "refuse-switched-off", covers: [], requests: [make("M25-A5", { }), { actor: "global", method: "PUT", path: `${G}/promo-codes/:id`, params: { id: PROMO("M25-A5") }, body: { isActive: false }, expect: { status: 200 } }, ap("M25-A5", valid, { status: 400, code: "PROMO_INVALID" })] },
    { name: "refuse-a-deleted-code", covers: [], why: "pins handler:promo-refused-400 (bindings.ts)",
      requests: [make("M25-A6"), { actor: "global", method: "DELETE", path: `${G}/promo-codes/:id`, params: { id: PROMO("M25-A6") }, expect: { status: 200 } }, ap("M25-A6", valid, { status: 400, code: "PROMO_INVALID" })] },
    one("refuse-amount-zero", [], ap("M25-A1", { ...valid, amount: 0 }, { status: 400 })),
    ...validation((body, expect) => ap("M25-A1", body, expect), valid, [["companyId", true, "str"], ["amount", true, "num"]]),
    ...guards(() => ap("M25-A1", valid, undefined)),
  ]);
}

for (const [name, body] of files) fs.writeFileSync(`${DIR}/${name}`, JSON.stringify(body, null, 2) + "\n");
process.stderr.write(`wrote ${files.length} scenario files\n`);
