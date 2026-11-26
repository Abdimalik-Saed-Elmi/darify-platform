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
   * M2 worker `m2-reports-manager` added `models`, and the field that forced it is
   * `GET /reports/overdue` -> `/data/rows/[]/scheduleId`. That one response field carries the id of
   * an INVOICE on a row built from an overdue invoice and the id of a RENT SCHEDULE on a row built
   * from an overdue schedule (services/report/overdue.service.ts:144 and :172), and `leaseId` beside
   * it is `inv.leaseId ?? inv.id` - a Lease, or an Invoice when the invoice has no lease. A rule that
   * can name one model cannot describe a field that holds two kinds of row, and naming either one
   * reports the other kind as "resolves to a RentSchedule, declared to be an Invoice". `models` is
   * "ONE OF THESE", and nothing else changes: the id is still resolved through `legacy_id` and must
   * still denote THE SAME RECORD as the MongoDB side's id. A rule without `models` behaves exactly as
   * it always has, so every other lane is unmoved. (This is the column-carrying-two-kinds fault in a
   * response body, and it is reported as a finding as well as accommodated.)
   */
  | { kind: "resolve-id"; route: string; pointer: string; model: string; models?: readonly string[]; reason: string }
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
  | { kind: "sort-array"; route: string; pointer: string; by: string; reason: string; reportOrder?: true }
  /*
   * M2 worker `m2-financial-manager` added `naturalKey`, and the array that forced it is
   * `GET /financial/invoices` -> `/data/[]/utilityCharges`. `by` is resolved through `legacy_id`,
   * which is the whole point of sorting by identity - but that array's own `select` RETURNS NO
   * `id`: its elements are `{type, periodStart, periodEnd, previousReading, currentReading,
   * unitsUsed, amount}`. So `by: "id"` read `undefined` on both sides, every element compared equal
   * as a sort key, the sort was a no-op, and 1,096 differences were reported across five money and
   * quantity pointers for ONE fact: the two engines return an unordered `include` in a different
   * order. Matched on (type, periodEnd), the 81 charges of one such request agree EXACTLY on every
   * field - which is what establishes that the differences were order and nothing else.
   *
   * `naturalKey` names fields to sort by AS THEIR OWN VALUES, on both sides, with no resolution. It
   * is honest only because those fields are STILL COMPARED element for element afterwards: a wrong
   * member is still a difference, and two elements sharing the key sort ambiguously and show up as
   * one. It is NOT a licence to sort by a key that could hide a wrong row - where the elements carry
   * an id, `by` is the right rule and this one must not be used.
   */
  | { kind: "sort-array"; route: string; pointer: string; naturalKey: readonly string[]; reason: string; reportOrder?: true }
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

export const NORMALISATION_RULES: NormalisationRule[] = [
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
