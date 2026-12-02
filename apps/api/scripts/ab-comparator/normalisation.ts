/*
 * THE DECLARED NORMALISATION ALLOWLIST — per route, per field, by JSON pointer, with a reason.
 *
 * Ticket 21's first hard part: "Every id differs by construction, and a wildcard that hides them
 * hides the migration." Every id on the PostgreSQL side is a `cuid()` and every id on the MongoDB
 * side is a 24-character hex ObjectId, so a pattern rule — "anything that looks like an ObjectId" —
 * would compare equal exactly where a route returns THE WRONG RECORD'S ID, which is the defect a
 * database swap introduces. So:
 *
 *   - normalisation is this list, and nothing else;
 *   - an id is normalised BY RESOLUTION: the PostgreSQL row's `legacy_id` is read back and must
 *     equal the MongoDB side's id. Two ids compare equal only when they denote the same record;
 *   - a rule that matched nothing in a whole run FAILS the run, because an allowlist entry that
 *     matches nothing is a stale rule and a stale rule is how an allowlist stops being a
 *     measurement.
 *
 * Pointers are JSON pointers with `[]` standing for any array index, so `/data/[]/id` is the id of
 * every element of the top-level data array. There is no wildcard for a field name, on purpose.
 *
 * WHAT IS DELIBERATELY NOT IN THIS LIST. Timestamps: `createdAt`/`updatedAt` are copied value-for-
 * value onto both sides by the fixture, so they are compared as values and any difference is real.
 * Nothing in these responses is seeded from a random source. Money: see MONEY_POINTERS below —
 * money is never normalised at all.
 */

export type NormalisationRule =
  /*
   * `model` is ONE model name, or a LIST of them for a POLYMORPHIC id pointer (m2-accounting,
   * 25 Nov 2026). The list exists because of one real pointer and is not a convenience: the ledger
   * account history's `/data/parties/rows/[]/id` is a Tenant on Tenant Receivable and a USER on
   * Owner Receivable - the same pointer, two kinds, decided by which account is being read. A
   * single-model rule reddens on every row of the other kind, so the only honest alternatives were
   * a list or 25 declared differences on a money route. The check is unchanged in meaning: the
   * PostgreSQL id must resolve to one of the declared models AND its legacy_id must be the MongoDB
   * side's value, so a wrong record is still caught. Every rule M1c wrote names a single string and
   * behaves exactly as it did.
   */
  /*
   * M2 worker m2-pos added `prefixed`. The stock history gives each row a TEXT id built from a tag
   * and a record id - "SALE:<PosSaleLineItem id>", "OPENING:<StockBatch id>" - so the id is inside
   * a string and a plain resolve-id calls every row a different record. With `prefixed: true` both
   * sides must be "<TAG>:<id>": THE TAGS ARE COMPARED EXACTLY and the id after the first colon is
   * resolved through legacy_id like any other. A value of any other shape is a difference. Omitted,
   * the rule behaves exactly as it did, so no earlier lane moves.
   */
  | { kind: "resolve-id"; route: string; pointer: string; model: string | string[]; reason: string; prefixed?: true }
  /*
   * M2 added `reportOrder`, and the distinction it draws is the point of it. Sorting an array by
   * resolved identity answers "are these the same records?" and loses "are they in the same order?".
   * For an array the handler returns with NO `orderBy`, order was never promised and losing it costs
   * nothing - which is what M1c's own two rules say in their own reasons. For an array the handler
   * orders EXPLICITLY, the order IS part of the answer ADR-018 freezes, and sorting it away would
   * hide a real change. `reportOrder: true` keeps both: members are compared element-for-element
   * after sorting, AND one difference is emitted at `<pointer>/(order)` carrying both sides' orders
   * by RESOLVED identity, which then has to be declared like any other difference. Omitted, the rule
   * behaves exactly as it did for M1c, whose 142 are therefore unmoved.
   */
  /*
   * M2 (m2-owner-tenant-financials) added `byValue`: the sort key is a VALUE both sides carry
   * literally (an enum such as UtilityType on an array that selects no id), so it is compared as a
   * string on both sides instead of being resolved through legacy_id. Every member is still compared
   * element-for-element after the sort, the key field included, so a wrong member is still a
   * difference. Omitted, the rule behaves exactly as it did, so no earlier lane moves.
   *
   * `byValue` REQUIRES `reportOrder` (review of PR #30). A value-keyed sort exists for arrays ordered
   * by an enum, and that order is exactly the ticket-57 class; a byValue sort WITHOUT reportOrder
   * would sort it away in silence. So the combination is unrepresentable in the type below AND refused
   * at load by assertNormalisationRules (run.ts calls it before anything is fetched).
   */
  /*
   * Ticket 58 added `tiesBy`: the ORDER BY keys the handler sorts this array by (field paths of each
   * element, dotted for a nested field). The order is still reported, but a RUN of consecutive
   * elements whose `tiesBy` values are all equal is a TIED GROUP and is compared AS A SET: the handler
   * never asked for an order inside it, and PostgreSQL breaks the tie by physical row layout, which
   * differs between two from-nothing loads of byte-identical data (M2-core-manager-merged-1202). It
   * fixes the MEASUREMENT; the product is untouched. See tiedOrder below for what keeps it honest.
   * `tiesBy` requires `reportOrder` (it refines an order that is reported; without one there is no
   * order to refine) - the type says so and assertNormalisationRules refuses it at load.
   */
  | { kind: "sort-array"; route: string; pointer: string; by: string; reason: string; reportOrder?: undefined; byValue?: undefined; tiesBy?: undefined }
  | { kind: "sort-array"; route: string; pointer: string; by: string; reason: string; reportOrder: true; byValue?: true; tiesBy?: readonly string[] }
  | { kind: "ordered-array"; route: string; pointer: string; reason: string }
  /*
   * `mask-volatile` (m2-accounting, 25 Nov 2026): the value at this pointer is REPLACED ON BOTH
   * SIDES, before anything is compared, with one constant string.
   *
   * IT EXISTS FOR ONE MEASURED REASON AND IS THE NARROWEST ANSWER TO IT. `GET
   * /admin/accounting/reports/health-check` puts `checkedAt` - the moment the check ran - in its
   * own body. Three consecutive requests to the SAME side returned three different bodies (3,212
   * bytes each, three different digests, differing at `/data/checkedAt` alone), so the declaration
   * this comparator pins by content could never hold: the gate would have failed on its own clock,
   * every run, and a gate that cannot answer the same way twice is the fault this project has spent
   * a week naming. The owner named this exact shape at 09:50 - "once it was `Date.now()` plus
   * `Math.random()`, a dice roll the mask now covers" - and the golden master already carries a
   * mask for it.
   *
   * WHAT KEEPS IT HONEST, because a mask is the one rule kind that can hide a real difference:
   *   - it is applied to BOTH SIDES with the SAME constant, so it can only ever remove a
   *     difference that existed between two clocks, never one between two databases;
   *   - it is declared per route AND per pointer, never per field name, so masking `checkedAt` on
   *     the health check does not mask anything called `checkedAt` anywhere else;
   *   - a mask that matched NOTHING in a whole run fails the run, exactly like every other rule
   *     here, so a mask left behind after the volatility is gone is a stale declaration and loud;
   *   - the REASON has to say WHY the value is volatile, which is the thing a reviewer judges. A
   *     field that merely DIFFERS is not volatile: volatile means it differs between two reads of
   *     the SAME side, and that is a measurement, not an opinion.
   */
  | { kind: "mask-volatile"; route: string; pointer: string; reason: string };

/*
 * A RULE IS KEYED BY ROUTE AND FIELD, not by field alone, and the comparator's first run is why.
 * `/data/[]/id` is a BUILDING id on GET /buildings and a UNIT id on GET
 * /buildings/:buildingId/units. Keyed by pointer alone, one rule claimed both, so 96 building and
 * unit ids were resolved against the wrong model and reported as differences. A per-field allowlist
 * that cannot say WHICH route's field it means is not per-field.
 */
const R_BUILDINGS = "/api/v1/admin/buildings";
const R_BUILDING = "/api/v1/admin/buildings/:buildingId";
const R_UNITS = "/api/v1/admin/buildings/:buildingId/units";
const R_UNIT = "/api/v1/admin/buildings/:buildingId/units/:unitId";

/*
 * The two read routes with NO rule at all, named here so their absence is deliberate rather than an
 * omission: /api/v1/admin/buildings/:buildingId/location and .../report. Neither answer contains an
 * id, an array whose order the route leaves unspecified, or anything seeded from a random source.
 * Both DO differ between the two sides, and both differences are declared in
 * expected-differences.json as differences — which is the honest place for them. Normalising a
 * route's whole answer away would be the dishonest one.
 *
 * Ticket 66 follow-up (2 Dec 2026), measured on main's code. Both routes now answer on both sides.
 * The from-nothing m1c retake's report (findings/M2-port66-followup-1202/m1c/pass-a) named their
 * declared classes stale: location answers identically and keeps no rule. .../report now answers
 * with two ids (/data/branch/id, /data/building/id). Those take the two resolve-id rules below,
 * derived by derive-resolve-id-rules.mjs from that report, so .../report has left this list.
 */
export const ROUTES_WITH_NO_NORMALISATION = [
  "/api/v1/admin/buildings/:buildingId/location",
];

export const NORMALISATION_RULES: NormalisationRule[] = [
  // ---- GET /api/v1/admin/buildings/:buildingId/report (ticket 66 follow-up; derived, not hand-written) --
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId/report", pointer: "/data/branch/id", model: "Building", reason: "4 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Building row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId/report", pointer: "/data/building/id", model: "Building", reason: "4 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Building row the MongoDB side names." },
  // ---- GET /api/v1/admin/buildings ------------------------------------------------------------
  {
    kind: "resolve-id",
    route: R_BUILDINGS,
    pointer: "/data/[]/id",
    model: "Building",
    reason:
      "The Building's own id. cuid() on PostgreSQL, ObjectId on MongoDB; resolved through legacy_id, so a route returning a DIFFERENT building's id is still a difference.",
  },
  {
    kind: "resolve-id",
    route: R_BUILDINGS,
    pointer: "/data/[]/companyId",
    model: "Company",
    reason:
      "The opaque Company id each Building carries (schema.postgres.prisma Building:35-36: no declared relation, therefore no foreign key). Resolved through Company.legacy_id. This is the column whose untranslated ObjectId made this route answer 200 with an empty list on the fixture's first run.",
  },
  {
    kind: "resolve-id",
    route: R_BUILDINGS,
    pointer: "/data/[]/units/[]/id",
    model: "Unit",
    reason:
      "The Unit ids this read returns (`units: { select: { id: true } }`). Resolved, not erased, so a building listing somebody else's units is reported.",
  },
  {
    kind: "sort-array",
    route: R_BUILDINGS,
    pointer: "/data/[]/units",
    by: "id",
    reason:
      "The include has no orderBy, so the order of a Building's units is not specified by the route. Sorted by the RESOLVED id — by which record it is — so sorting cannot hide a wrong member.",
  },
  {
    kind: "ordered-array",
    route: R_BUILDINGS,
    pointer: "/data",
    reason: "`orderBy: { createdAt: 'desc' }`: the order IS part of the answer, so it is compared in order and never sorted.",
  },
  {
    kind: "ordered-array",
    route: R_BUILDINGS,
    pointer: "/data/[]/amenities",
    reason: "A stored String[]; the route returns it in stored order and the fixture copies that order, so order is compared.",
  },
  {
    kind: "ordered-array",
    route: R_BUILDINGS,
    pointer: "/data/[]/staffAssignments",
    reason:
      "The include has no orderBy, and the list is empty on both sides under this fixture (StaffAssignment is not loaded). Compared in order, and declared as proved-while-empty rather than sorted by a key that would matter if it were not.",
  },

  // ---- GET /api/v1/admin/buildings/:buildingId ------------------------------------------------
  { kind: "resolve-id", route: R_BUILDING, pointer: "/data/id", model: "Building", reason: "The Building's own id on the single-record read." },
  { kind: "resolve-id", route: R_BUILDING, pointer: "/data/companyId", model: "Company", reason: "The opaque Company id on the single-record read." },
  { kind: "resolve-id", route: R_BUILDING, pointer: "/data/units/[]/id", model: "Unit", reason: "The Unit ids the single-record read returns." },
  { kind: "sort-array", route: R_BUILDING, pointer: "/data/units", by: "id", reason: "No orderBy in the include, as on the list read." },
  { kind: "ordered-array", route: R_BUILDING, pointer: "/data/amenities", reason: "As on the list read." },
  { kind: "ordered-array", route: R_BUILDING, pointer: "/data/staffAssignments", reason: "As on the list read; empty on both sides under this fixture." },
  {
    kind: "ordered-array",
    route: R_BUILDING,
    pointer: "/data/documents",
    reason: "`orderBy: { uploadedAt: 'desc' }`: the order is the answer. Empty on both sides under this fixture (Document is not loaded).",
  },

  // ---- GET /api/v1/admin/buildings/:buildingId/units ------------------------------------------
  {
    kind: "resolve-id",
    route: R_UNITS,
    pointer: "/data/[]/id",
    model: "Unit",
    reason: "The Unit's own id — a UNIT at this pointer, where the same pointer on GET /buildings is a Building. This is why the rules are keyed by route.",
  },
  { kind: "resolve-id", route: R_UNITS, pointer: "/data/[]/companyId", model: "Company", reason: "The opaque Company id each Unit carries." },
  { kind: "resolve-id", route: R_UNITS, pointer: "/data/[]/buildingId", model: "Building", reason: "The Unit's parent Building id (relation-backed, so a real foreign key)." },
  { kind: "resolve-id", route: R_UNITS, pointer: "/data/[]/unitTypeId", model: "UnitType", reason: "The Unit's UnitType id (relation-backed), resolved through UnitType.legacy_id." },
  { kind: "resolve-id", route: R_UNITS, pointer: "/data/[]/unitTypeCatalog/id", model: "UnitType", reason: "The id inside the included unitTypeCatalog." },
  {
    kind: "ordered-array",
    route: R_UNITS,
    pointer: "/data",
    reason:
      "`orderBy: [{ floorNumber: 'asc' }, { unitNumber: 'asc' }]`: the order IS the answer, and the collation the two engines sort `unitNumber` under is exactly the kind of thing a database swap moves. Compared in order.",
  },
  {
    kind: "ordered-array",
    route: R_UNITS,
    pointer: "/data/[]/leases",
    reason:
      "`OCCUPANCY_LEASE_SELECT` is `orderBy: { startDate: 'desc' }, take: 1`, so the order is the route's answer. Empty on both sides under this fixture, which is a declared reduction, not a normalisation.",
  },

  // ---- GET /api/v1/admin/buildings/:buildingId/units/:unitId ----------------------------------
  { kind: "resolve-id", route: R_UNIT, pointer: "/data/id", model: "Unit", reason: "The Unit's own id on the single-record read." },
  { kind: "resolve-id", route: R_UNIT, pointer: "/data/companyId", model: "Company", reason: "The opaque Company id on the single-record read." },
  { kind: "resolve-id", route: R_UNIT, pointer: "/data/buildingId", model: "Building", reason: "The parent Building id on the single-record read." },
  { kind: "resolve-id", route: R_UNIT, pointer: "/data/unitTypeId", model: "UnitType", reason: "The UnitType id on the single-record read." },
  { kind: "resolve-id", route: R_UNIT, pointer: "/data/unitTypeCatalog/id", model: "UnitType", reason: "The included unitTypeCatalog's id on the single-record read." },
  { kind: "ordered-array", route: R_UNIT, pointer: "/data/leases", reason: "As on the list read." },
];

/*
 * MONEY IS NEVER NORMALISED AND NEVER COMPARED WITHIN AN EPSILON.
 *
 * These pointers are the money-verdict fields that reach the aggregate's read responses, each with
 * its verdict from docs/plans/MONEY-VERDICTS.md (116 MONEY, 14 RATE, 30 QUANTITY, 4 GEO, 1
 * BASIS_POINTS, 4 SPLIT; 134 carrying a currency). The comparator compares them with `===` like
 * everything else — there is no epsilon anywhere in this tool — and TAGS a difference on one of
 * them as MONEY so that it can never be read as noise. A money difference is a difference.
 *
 * Both sides hold these Floats UNSCALED and in the same units: ticket 34 has not run, so the
 * integer minor-unit columns do not exist, and Lane 2 carried the eight Unit Floats across
 * unscaled deliberately for exactly this reason. Scaling into a column still typed `Float` would
 * redden every money comparison here by construction.
 */
export const MONEY_POINTERS: Record<string, string> = {
  "/data/[]/monthlyRent": "Unit.monthlyRent — MONEY (MONEY-VERDICTS.md)",
  "/data/monthlyRent": "Unit.monthlyRent — MONEY",
  "/data/[]/annualRent": "Unit.annualRent — MONEY",
  "/data/annualRent": "Unit.annualRent — MONEY",
  "/data/[]/serviceChargeOverride": "Unit.serviceChargeOverride — MONEY",
  "/data/serviceChargeOverride": "Unit.serviceChargeOverride — MONEY",
  "/data/[]/unitTypeCatalog/serviceChargeRate": "UnitType.serviceChargeRate — MONEY (MONEY-VERDICTS.md:80: 'called a rate; it is a money amount per period, not a price per unit of measure')",
  "/data/unitTypeCatalog/serviceChargeRate": "UnitType.serviceChargeRate — MONEY (MONEY-VERDICTS.md:80)",
};

/** A pointer with every array index replaced by `[]`, which is how the rules are keyed. */
export function normalisePointer(pointer: string): string {
  return pointer.replace(/\/\d+(?=\/|$)/g, "/[]");
}

/**
 * REFUSE A RULE SET THAT COULD HIDE AN ORDER (review of PR #30). A `sort-array` rule with `byValue`
 * must also carry `reportOrder: true`: the type already forbids it, and this refuses it at load for a
 * rule that reached the list through a cast or plain JavaScript. Throws, naming every offending rule.
 */
export function assertNormalisationRules(rules: readonly NormalisationRule[]): void {
  const bad = rules.filter((r) => {
    const x = r as { kind: string; byValue?: unknown; reportOrder?: unknown };
    return x.kind === "sort-array" && x.byValue === true && x.reportOrder !== true;
  });
  if (bad.length)
    throw new Error(
      `a sort-array rule with byValue must also set reportOrder: true, or it sorts an explicit (enum) order away in silence - ` +
        bad.map((r) => `${r.route} ${(r as { pointer: string }).pointer}`).join("; "),
    );
  // Ticket 58: tiesBy refines a REPORTED order, so it needs reportOrder, and it must name a key.
  const badTies = rules.filter((r) => {
    const x = r as { kind: string; tiesBy?: unknown; reportOrder?: unknown };
    if (x.kind !== "sort-array" || x.tiesBy === undefined) return false;
    return x.reportOrder !== true || !Array.isArray(x.tiesBy) || x.tiesBy.length === 0 || !x.tiesBy.every((k) => typeof k === "string" && k.length > 0);
  });
  if (badTies.length)
    throw new Error(
      `a sort-array rule with tiesBy must set reportOrder: true and name at least one ORDER BY key - ` +
        badTies.map((r) => `${r.route} ${(r as { pointer: string }).pointer}`).join("; "),
    );
}

/**
 * TICKET 58: AN ARRAY'S ORDER WITH ITS TIED GROUPS COMPARED AS SETS.
 *
 * `identities` is each element's RESOLVED identity (the caller resolves PostgreSQL ids through
 * legacy_id, exactly as the sort does), `elements` the elements themselves, `tiesBy` the handler's
 * ORDER BY keys. A run of CONSECUTIVE elements whose tiesBy values are all equal is one tied group;
 * its identities are sorted and written `{a|b|c}`, a single element is written bare. Two sides whose
 * canonical sequences are equal agree on every order the handler asked for.
 *
 * WHAT KEEPS IT HONEST:
 *   - only CONSECUTIVE equal keys group, on each side by its OWN values, so an ORDER BY that sorts
 *     the keys themselves differently (NULLs, collation, an enum) still differs - those are tickets
 *     63, 64 and 57, and set semantics must never absorb them;
 *   - group boundaries are in the output, so the same identities grouped differently still differ;
 *   - the tiesBy values are ALSO compared member-for-member by the caller, as every field is, so a
 *     wrong key value is a difference of its own;
 *   - an element missing a tiesBy field is returned in `missing` and the caller reports it, because
 *     an absent key would silently merge groups;
 *   - `tiedGroups` counts groups of two or more, and the caller marks the declaration USED only when
 *     it absorbed at least one, so a tiesBy on a key that never ties is a stale rule and fails the run.
 */
export function tiedOrder(
  elements: readonly unknown[],
  identities: readonly string[],
  tiesBy: readonly string[],
): { order: string[]; tiedGroups: number; missing: number[] } {
  const valueAt = (el: unknown, path: string): { ok: boolean; v: unknown } => {
    let cur: unknown = el;
    for (const part of path.split(".")) {
      if (!cur || typeof cur !== "object" || !(part in (cur as Record<string, unknown>))) return { ok: false, v: undefined };
      cur = (cur as Record<string, unknown>)[part];
    }
    return { ok: true, v: cur };
  };
  const missing: number[] = [];
  const keys = elements.map((el, i) => {
    const vs = tiesBy.map((p) => valueAt(el, p));
    if (vs.some((x) => !x.ok)) missing.push(i);
    return JSON.stringify(vs.map((x) => (x.ok ? x.v : "(absent)")));
  });
  const order: string[] = [];
  let tiedGroups = 0;
  for (let i = 0; i < elements.length; ) {
    let j = i + 1;
    while (j < elements.length && keys[j] === keys[i]) j++;
    if (j - i === 1) order.push(identities[i]);
    else {
      tiedGroups++;
      order.push(`{${identities.slice(i, j).slice().sort((a, b) => a.localeCompare(b)).join("|")}}`);
    }
    i = j;
  }
  return { order, tiedGroups, missing };
}
