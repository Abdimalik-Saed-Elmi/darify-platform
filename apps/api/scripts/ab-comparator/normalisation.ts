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
  | { kind: "resolve-id"; route: string; pointer: string; model: string; reason: string }
  | { kind: "sort-array"; route: string; pointer: string; by: string; reason: string }
  | { kind: "ordered-array"; route: string; pointer: string; reason: string };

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
 */
export const ROUTES_WITH_NO_NORMALISATION = [
  "/api/v1/admin/buildings/:buildingId/location",
  "/api/v1/admin/buildings/:buildingId/report",
];

const NORMALISATION_RULES_M1C: NormalisationRule[] = [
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
 * ONE LANE'S RULES ARE NOT ANOTHER'S, and the reason is this file's own hardest rule: a rule that
 * matched nothing in a whole run FAILS the run. M2 runs one worker per group of read routes, and a
 * worker that served only its own group's routes would redden on every rule belonging to another
 * group - correctly, by this file's own standard. So the rules are selected by lane, AB_LANE, and
 * the default is M1c's list, unchanged and in the same order.
 *
 * A lane's rules live in their own module beside this one, so that adding a group cannot edit
 * M1c's declarations by accident.
 */
const LANE = (process.env.AB_LANE || "m1c").toLowerCase();

// eslint-disable-next-line @typescript-eslint/no-var-requires
const laneModule = (name: string) => require(`./${name}`) as { RULES: NormalisationRule[]; MONEY: Record<string, string> };

const LANES: Record<string, () => { rules: NormalisationRule[]; money: Record<string, string> }> = {
  m1c: () => ({ rules: NORMALISATION_RULES_M1C, money: MONEY_POINTERS_M1C }),
  "m2-core-admin": () => {
    const m = laneModule("lane-m2-core-admin");
    return { rules: m.RULES, money: { ...MONEY_POINTERS_M1C, ...m.MONEY } };
  },
};

if (!LANES[LANE]) throw new Error(`AB_LANE=${LANE} names no lane. The known lanes are ${Object.keys(LANES).join(", ")}.`);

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
const MONEY_POINTERS_M1C: Record<string, string> = {
  "/data/[]/monthlyRent": "Unit.monthlyRent — MONEY (MONEY-VERDICTS.md)",
  "/data/monthlyRent": "Unit.monthlyRent — MONEY",
  "/data/[]/annualRent": "Unit.annualRent — MONEY",
  "/data/annualRent": "Unit.annualRent — MONEY",
  "/data/[]/serviceChargeOverride": "Unit.serviceChargeOverride — MONEY",
  "/data/serviceChargeOverride": "Unit.serviceChargeOverride — MONEY",
  "/data/[]/unitTypeCatalog/serviceChargeRate": "UnitType.serviceChargeRate — MONEY (MONEY-VERDICTS.md:80: 'called a rate; it is a money amount per period, not a price per unit of measure')",
  "/data/unitTypeCatalog/serviceChargeRate": "UnitType.serviceChargeRate — MONEY (MONEY-VERDICTS.md:80)",
};

/*
 * THE SELECTED LANE'S RULES AND MONEY POINTERS, which is what the comparator reads. With AB_LANE
 * unset these are exactly M1c's two lists, the same objects in the same order.
 */
const selected = LANES[LANE]();
export const NORMALISATION_RULES: NormalisationRule[] = selected.rules;
export const MONEY_POINTERS: Record<string, string> = selected.money;

/** A pointer with every array index replaced by `[]`, which is how the rules are keyed. */
export function normalisePointer(pointer: string): string {
  return pointer.replace(/\/\d+(?=\/|$)/g, "/[]");
}
