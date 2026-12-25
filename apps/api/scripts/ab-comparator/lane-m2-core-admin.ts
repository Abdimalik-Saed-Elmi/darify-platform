/*
 * M2, LANE `m2-core-admin` — THE REQUEST PLANS, THE NORMALISATION RULES AND THE MONEY POINTERS
 * for the 34 read routes of six groups:
 *
 *   admin/buildings (9) · admin/units (9) · global/company (7) · admin/owners (5)
 *   global/companies (3) · admin/units-of-measure (1)
 *
 * It is a separate module from normalisation.ts so that adding a group cannot edit M1c's
 * declarations by accident, and so that neither lane's rules can match in the other's run - a rule
 * that matches nothing fails a run, by normalisation.ts's own hardest rule.
 *
 * THE PLANS ARE BUILT FROM THE FIXTURE'S OWN ROWS, not from a chosen sample: every building, every
 * unit, every owner and every maintenance request gets its own request on the routes that take its
 * id. The one DECLARED REDUCTION is named in SUB_RESOURCE_UNITS below.
 */
import { MongoClient } from "mongodb";
import type { Principal } from "./lanes";
import type { NormalisationRule } from "./normalisation";

// ---------------------------------------------------------------------------------------------
// The routes, written out so that the coverage judgement has something to be judged against that
// a person can read, and so that a route served but not listed here is visible as such.
// ---------------------------------------------------------------------------------------------
const R = {
  buildings: "/api/v1/admin/buildings",
  building: "/api/v1/admin/buildings/:buildingId",
  buildingBusinesses: "/api/v1/admin/buildings/:buildingId/businesses",
  buildingLocation: "/api/v1/admin/buildings/:buildingId/location",
  buildingMaintenance: "/api/v1/admin/buildings/:buildingId/maintenance-requests",
  buildingMaintenanceById: "/api/v1/admin/buildings/:buildingId/maintenance-requests/:maintenanceId",
  buildingReport: "/api/v1/admin/buildings/:buildingId/report",
  buildingUnits: "/api/v1/admin/buildings/:buildingId/units",
  buildingUnit: "/api/v1/admin/buildings/:buildingId/units/:unitId",

  units: "/api/v1/admin/units",
  unit: "/api/v1/admin/units/:unitId",
  unitAssignment: "/api/v1/admin/units/:unitId/assignment",
  unitFeeSettings: "/api/v1/admin/units/:unitId/fee-settings",
  unitHistory: "/api/v1/admin/units/:unitId/history",
  unitLeases: "/api/v1/admin/units/:unitId/leases",
  unitOwnerships: "/api/v1/admin/units/:unitId/ownerships",
  unitReservations: "/api/v1/admin/units/:unitId/reservations",
  unitReservationLinks: "/api/v1/admin/units/:unitId/reservations/links",

  companyAnalytics: "/api/v1/global/company/analytics",
  companyAnalyticsById: "/api/v1/global/company/analytics/:id",
  companyBranches: "/api/v1/global/company/branches/:id",
  companyGet: "/api/v1/global/company/get",
  companyGetById: "/api/v1/global/company/get-by-id/:id",
  companyReport: "/api/v1/global/company/report/:id",
  companyTimezones: "/api/v1/global/company/timezones",

  owners: "/api/v1/admin/owners",
  owner: "/api/v1/admin/owners/:ownerId",
  ownerLedger: "/api/v1/admin/owners/:ownerId/ledger",
  ownerSummary: "/api/v1/admin/owners/:ownerId/summary",
  ownerUnits: "/api/v1/admin/owners/:ownerId/units",

  companiesMemberships: "/api/v1/global/companies/:id/memberships",
  companiesBilling: "/api/v1/global/companies/billing",
  companiesBillingSettings: "/api/v1/global/companies/billing/settings",

  unitsOfMeasure: "/api/v1/admin/units-of-measure",
} as const;

export const CORE_ADMIN_ROUTES: string[] = Object.values(R);

export type LogicalRequest = { route: string; name: string; template: string; reason: string; as?: Principal };

/*
 * THE SUBSET FOR THE SEVEN SUB-RESOURCE READS, AND WHY IT TURNED OUT TO BE NO REDUCTION AT ALL.
 *
 * Seven of admin/units's reads take a unit id and answer about one related collection each
 * (assignment, fee-settings, history, leases, ownerships, reservations, reservation links). A
 * subset was declared for them rather than all 48 units, computed from the fixture's own rows:
 *
 *   - the FIRST and LAST unit of every building, so every building is represented; and
 *   - every unit that HAS a related row on any of the seven - a lease, an ownership, fee settings,
 *     a management mandate, a rental profile or a reservation link - so each route's non-empty
 *     branch is exercised and not only its empty one.
 *
 * MEASURED, it selects 48 of 48: every unit in this fixture carries an Ownership row, so the
 * second clause takes all of them and the declared reduction reduces nothing. It is kept, computed
 * and printed by the comparator on every run, because the day a fixture has a unit with no related
 * row the subset is the thing that says so by name instead of silently covering 47 of 48.
 */
type PlanInputs = {
  companyMongoId: string;
  /** The fixture's platform login: /global/company and /global/companies answer 403 to any other role. */
  globalAdminMongoId: string;
  buildings: Array<{ id: string; name: string }>;
  units: Array<{ id: string; unitNumber: string; buildingId: string | null }>;
  owners: Array<{ id: string; name: string }>;
  maintenance: Array<{ id: string; buildingId: string | null }>;
  subResourceUnits: Array<{ id: string; unitNumber: string; why: string }>;
};

export async function readPlanInputs(mongoUrl: string): Promise<PlanInputs> {
  const client = new MongoClient(mongoUrl);
  await client.connect();
  try {
    const db = client.db();
    const companies = await db.collection("Company").find({}).toArray();
    if (companies.length !== 1)
      throw new Error(`the fixture holds ${companies.length} companies; every request is scoped to one, so the plan cannot be built`);
    const buildings = await db.collection("Building").find({}).sort({ name: 1 }).toArray();
    const units = await db.collection("Unit").find({}).sort({ unitNumber: 1 }).toArray();
    const owners = await db.collection("User").find({ role: "PROPERTY_OWNER" }).sort({ email: 1 }).toArray();
    const maintenance = await db.collection("MaintenanceRequest").find({}).sort({ _id: 1 }).toArray();
    const globalAdmin = await db.collection("User").findOne({ role: "GLOBAL_ADMIN", isDeleted: { $ne: true } }, { sort: { email: 1 } });
    if (!globalAdmin) throw new Error("m2-core-admin: the fixture holds no GLOBAL_ADMIN user, so the /global/company and /global/companies reads have no real principal");

    // Every unit that has a related row on one of the six sub-resource reads.
    const related = new Map<string, string[]>();
    const note = (unitId: unknown, why: string) => {
      const key = String(unitId ?? "");
      if (!key) return;
      related.set(key, [...(related.get(key) ?? []), why]);
    };
    for (const row of await db.collection("Lease").find({}).toArray()) note(row.unitId, "lease");
    for (const row of await db.collection("Ownership").find({}).toArray()) note(row.unitId, "ownership");
    for (const row of await db.collection("UnitFeeSettings").find({}).toArray()) note(row.unitId, "fee-settings");
    for (const row of await db.collection("pm_management_mandates").find({}).toArray()) note(row.unitId, "mandate");
    for (const row of await db.collection("pm_rental_profiles").find({}).toArray()) note(row.unitId, "rental-profile");
    for (const row of await db.collection("pm_reservation_links").find({}).toArray()) note(row.unitId, "reservation-link");

    const chosen = new Map<string, { id: string; unitNumber: string; why: string }>();
    for (const b of buildings) {
      const inBuilding = units.filter((u) => String(u.buildingId ?? "") === String(b._id));
      for (const [label, u] of [
        ["first unit of its building", inBuilding[0]],
        ["last unit of its building", inBuilding[inBuilding.length - 1]],
      ] as const) {
        if (u) chosen.set(String(u._id), { id: String(u._id), unitNumber: String(u.unitNumber), why: label });
      }
    }
    for (const u of units) {
      const why = related.get(String(u._id));
      if (!why) continue;
      const already = chosen.get(String(u._id));
      chosen.set(String(u._id), {
        id: String(u._id),
        unitNumber: String(u.unitNumber),
        why: [already?.why, `has ${[...new Set(why)].sort().join("+")}`].filter(Boolean).join("; "),
      });
    }

    return {
      companyMongoId: String(companies[0]._id),
      globalAdminMongoId: String(globalAdmin._id),
      buildings: buildings.map((b) => ({ id: String(b._id), name: String(b.name) })),
      units: units.map((u) => ({
        id: String(u._id),
        unitNumber: String(u.unitNumber),
        buildingId: u.buildingId ? String(u.buildingId) : null,
      })),
      owners: owners.map((o) => ({ id: String(o._id), name: String(o.name ?? o.email ?? o._id) })),
      maintenance: maintenance.map((m) => ({ id: String(m._id), buildingId: m.buildingId ? String(m.buildingId) : null })),
      subResourceUnits: [...chosen.values()].sort((a, b) => a.unitNumber.localeCompare(b.unitNumber)),
    };
  } finally {
    await client.close();
  }
}

export function buildCoreAdminRequests(input: PlanInputs): LogicalRequest[] {
  const out: LogicalRequest[] = [];
  const add = (route: string, name: string, template: string, reason: string) => out.push({ route, name, template, reason });

  // ---- admin/buildings (9) -------------------------------------------------------------------
  add(R.buildings, "the company's buildings, default paging", R.buildings, "The group's root list read: Company scope, Building rows, each Building's Unit ids.");
  add(R.buildings, "the company's buildings, page 1 limit 2", `${R.buildings}?page=1&limit=2`, "The same read with paging, because skip/take are translated by the database.");
  for (const b of input.buildings) {
    add(R.building, `building ${b.name}`, `/api/v1/admin/buildings/{Building:${b.id}}`, "The single-record read, for every building in the fixture.");
    add(R.buildingBusinesses, `businesses of ${b.name}`, `/api/v1/admin/buildings/{Building:${b.id}}/businesses`, "Brief 16 PA: the three businesses' periods for this building, composed in the routes file.");
    add(R.buildingLocation, `location of ${b.name}`, `/api/v1/admin/buildings/{Building:${b.id}}/location`, "The map-pin read. An Address row IS in this lane's fixture, unlike M1c's, so this is the found answer and not only the not-found one.");
    add(R.buildingMaintenance, `maintenance requests of ${b.name}`, `/api/v1/admin/buildings/{Building:${b.id}}/maintenance-requests`, "The building's maintenance list, with four MaintenanceRequest rows in the fixture across three buildings.");
    add(R.buildingReport, `report of ${b.name}`, `/api/v1/admin/buildings/{Building:${b.id}}/report`, "The heaviest read on the group: it aggregates across leases, invoices and payments. Included because a route that 500s on both sides must be SEEN to.");
    add(R.buildingUnits, `units of ${b.name}`, `/api/v1/admin/buildings/{Building:${b.id}}/units`, "The group's leaf list, ordered by floorNumber then unitNumber: the order is the answer.");
  }
  for (const m of input.maintenance) {
    if (!m.buildingId) continue;
    add(
      R.buildingMaintenanceById,
      `maintenance request ${m.id} of building ${m.buildingId}`,
      `/api/v1/admin/buildings/{Building:${m.buildingId}}/maintenance-requests/{MaintenanceRequest:${m.id}}`,
      "Every maintenance request in the fixture, one request each, under its own building.",
    );
  }
  for (const u of input.units) {
    if (!u.buildingId) continue;
    add(
      R.buildingUnit,
      `unit ${u.unitNumber} of building ${u.buildingId}`,
      `/api/v1/admin/buildings/{Building:${u.buildingId}}/units/{Unit:${u.id}}`,
      "Every unit in the fixture, one request each: the leaf single-record read with its unitTypeCatalog and derived occupancy.",
    );
  }

  // ---- admin/units (9) -----------------------------------------------------------------------
  add(R.units, "the company's units, default paging", R.units, "The company-wide unit list, which is a different handler from the building's unit list.");
  for (const u of input.units) {
    add(R.unit, `unit ${u.unitNumber}`, `/api/v1/admin/units/{Unit:${u.id}}`, "Every unit in the fixture on the company-wide single-record read.");
  }
  for (const u of input.subResourceUnits) {
    const t = `/api/v1/admin/units/{Unit:${u.id}}`;
    /*
     * HISTORY IS REQUESTED BEFORE ASSIGNMENT, DELIBERATELY, AND THE REASON IS ITSELF THE FINDING.
     *
     * `GET /units/:unitId/assignment` WRITES. Its line 539 calls `reconcileOwnershipOccupancy`,
     * which reaches `recordSourceStates` (business/core/unit-history.service.ts:86), whose line 107
     * compares each live row's id against the `source_ref` recorded on the unit's events. After the
     * port every migrated `source_ref` still holds its MongoDB ObjectId, so the reconcile decides
     * the period on file has vanished and a new one appeared, and APPENDS a CORRECTION plus a fresh
     * event - on the PostgreSQL side only. MEASURED: core_unit_events 109 -> 202 on the PostgreSQL
     * side in one pass, 109 -> 109 on the MongoDB side.
     *
     * Those appended rows carry A FRESH cuid AND A WALL-CLOCK `occurredOn` (the CORRECTION is dated
     * `now`), so read AFTER assignment, `/data/events/<index>` holds DIFFERENT BYTES ON EVERY RUN:
     * it recorded 62 members and found 62 with a different membersSha on the next pass over
     * unchanged data. An unpinned declaration is the blind form this comparator exists to refuse.
     *
     * So the order is fixed here. History compares the unit's history AS THE ROUTE ANSWERS IT from
     * the declared starting point, and THE WRITE IS MEASURED WHERE IT IS DETERMINISTIC: by row
     * count, after the pass, against a declared drift the gate asserts
     * (scripts/m2/declared-drift.json, scripts/m2/compare-row-counts.mjs). 93 appended rows counted
     * exactly is a stronger claim than 31 response bodies full of fresh cuids, and it is the only
     * one of the two that can be pinned at all. NOTHING IS HIDDEN: the write still happens on every
     * pass, and the gate fails if its size is not the size declared.
     */
    add(R.unitHistory, `history of unit ${u.unitNumber}`, `${t}/history`, `Brief 8 section I: the unit's history across the three lines, read from core_unit_events. Requested BEFORE assignment, which writes - see the comment above. Unit chosen because: ${u.why}.`);
    add(R.unitAssignment, `assignment of unit ${u.unitNumber}`, `${t}/assignment`, `The unit's owner assignment. THIS ROUTE WRITES: reconcileOwnershipOccupancy, line 539. Unit chosen because: ${u.why}.`);
    add(R.unitFeeSettings, `fee settings of unit ${u.unitNumber}`, `${t}/fee-settings`, `The unit's fee settings, whose serviceFeeValue is a SPLIT money field. Unit chosen because: ${u.why}.`);
    add(R.unitLeases, `leases of unit ${u.unitNumber}`, `${t}/leases`, `The unit's leases, with 33 Lease rows in the fixture. Unit chosen because: ${u.why}.`);
    add(R.unitOwnerships, `ownerships of unit ${u.unitNumber}`, `${t}/ownerships`, `The unit's ownerships, with 48 Ownership rows in the fixture. Unit chosen because: ${u.why}.`);
    add(R.unitReservations, `reservations of unit ${u.unitNumber}`, `${t}/reservations`, `Brief 14 D: the unit's PM reservations. Unit chosen because: ${u.why}.`);
    add(R.unitReservationLinks, `reservation links of unit ${u.unitNumber}`, `${t}/reservations/links`, `The unit's reservation links, with one pm_reservation_links row in the fixture. Unit chosen because: ${u.why}.`);
  }

  // ---- global/company (7), as the platform's own login -----------------------------------------
  const platform: Principal = { userMongoId: input.globalAdminMongoId, role: "GLOBAL_ADMIN" };
  const addAsPlatform = (route: string, name: string, template: string, reason: string) => out.push({ route, name, template, reason, as: platform });
  addAsPlatform(R.companyTimezones, "the time zone options", R.companyTimezones, "Brief 15 A's searchable list. It reads no row at all, which makes it the one read in this lane that MUST be identical and is worth proving so.");
  addAsPlatform(R.companyGet, "all companies", R.companyGet, "The platform's company list read.");
  addAsPlatform(R.companyAnalytics, "all companies' analytics", R.companyAnalytics, "The platform-wide analytics read, aggregated across companies.");
  addAsPlatform(R.companyGetById, "the company by id", `/api/v1/global/company/get-by-id/{Company:${input.companyMongoId}}`, "The single-company read, by the fixture's own company id.");
  addAsPlatform(R.companyReport, "the company's report", `/api/v1/global/company/report/{Company:${input.companyMongoId}}`, "The company report, which aggregates buildings, units and occupancy.");
  addAsPlatform(R.companyAnalyticsById, "the company's analytics", `/api/v1/global/company/analytics/{Company:${input.companyMongoId}}`, "The single-company analytics read.");
  addAsPlatform(R.companyBranches, "the company's branches", `/api/v1/global/company/branches/{Company:${input.companyMongoId}}`, "The company's branches, which are its buildings under the legacy name.");

  // ---- admin/owners (5) ----------------------------------------------------------------------
  add(R.owners, "the company's owners, default paging", R.owners, "The owners list: User rows whose role is PROPERTY_OWNER, with their ownership counts.");
  for (const o of input.owners) {
    const t = `/api/v1/admin/owners/{User:${o.id}}`;
    add(R.owner, `owner ${o.name}`, t, "Every property owner in the fixture on the single-record read.");
    add(R.ownerLedger, `ledger of owner ${o.name}`, `${t}/ledger`, "The owner's ledger. OwnerLedgerTransaction is NOT in this lane's fixture, so this proves the empty-ledger answer equal on both sides and no more.");
    add(R.ownerSummary, `summary of owner ${o.name}`, `${t}/summary`, "The owner's profile summary, which aggregates over the owner's units.");
    add(R.ownerUnits, `units of owner ${o.name}`, `${t}/units`, "The owner's units, through Ownership, which the fixture holds 48 of.");
  }

  // ---- global/companies (3), as the same -------------------------------------------------------------
  addAsPlatform(R.companiesBilling, "the platform's billing list", R.companiesBilling, "The platform billing read across companies, over CompanyMembership and SubscriptionPlan.");
  addAsPlatform(R.companiesBillingSettings, "the billing settings", R.companiesBillingSettings, "The platform's billing settings read.");
  addAsPlatform(R.companiesMemberships, "the company's memberships", `/api/v1/global/companies/{Company:${input.companyMongoId}}/memberships`, "The company's subscription memberships, with one CompanyMembership row in the fixture.");

  // ---- admin/units-of-measure (1) ------------------------------------------------------------
  add(R.unitsOfMeasure, "the company's units of measure", R.unitsOfMeasure, "The stock units of measure, ten rows in the fixture. Its service is one of the seventeen files that use the MongoDB-only `isSet` filter, so this read is the cheapest place that fact can show.");

  return out;
}

// ---------------------------------------------------------------------------------------------
// THE NORMALISATION RULES for this lane. Written AFTER a recording run, from the pointers the
// comparator actually found, because a rule written before the difference is seen is a guess and a
// rule that matches nothing fails the run.
// ---------------------------------------------------------------------------------------------
export const RULES: NormalisationRule[] = [
  { kind: "resolve-id", route: "/api/v1/admin/buildings", pointer: "/data/[]/companyId", model: "Company", reason: "The id of a Company. 6 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Company collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings", pointer: "/data/[]/id", model: "Building", reason: "The id of a Building. 6 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Building collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings", pointer: "/data/[]/staffAssignments/[]/user/id", model: "User", reason: "The id of a User. 4 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the User collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings", pointer: "/data/[]/units/[]/id", model: "Unit", reason: "A UNIT id, and the generator refused to say so: this ObjectId is the _id of BOTH a Unit document and a UnitLettingGuard document, because pm_unit_letting_guards is a one-row-per-Unit guard whose own _id IS the Unit's. Settled by hand to Unit - the handler behind this route reads Unit, and no route in this lane returns a letting guard. 68 record(s) on the recording run." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId", pointer: "/data/companyId", model: "Company", reason: "The id of a Company. 4 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Company collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId", pointer: "/data/documents/[]/id", model: "Document", reason: "The id of a Document. 3 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Document collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId", pointer: "/data/id", model: "Building", reason: "The id of a Building. 4 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Building collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId", pointer: "/data/staffAssignments/[]/id", model: "StaffAssignment", reason: "The id of a StaffAssignment. 3 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the StaffAssignment collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId", pointer: "/data/staffAssignments/[]/user/id", model: "User", reason: "The id of a User. 3 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the User collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId", pointer: "/data/units/[]/id", model: "Unit", reason: "A UNIT id, and the generator refused to say so: this ObjectId is the _id of BOTH a Unit document and a UnitLettingGuard document, because pm_unit_letting_guards is a one-row-per-Unit guard whose own _id IS the Unit's. Settled by hand to Unit - the handler behind this route reads Unit, and no route in this lane returns a letting guard. 48 record(s) on the recording run." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId/maintenance-requests", pointer: "/data/[]/assignedTo/id", model: "User", reason: "The id of a User. 2 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the User collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId/maintenance-requests", pointer: "/data/[]/assignedToId", model: "User", reason: "The id of a User. 2 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the User collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId/maintenance-requests", pointer: "/data/[]/buildingId", model: "Building", reason: "The id of a Building. 4 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Building collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId/maintenance-requests", pointer: "/data/[]/companyId", model: "Company", reason: "The id of a Company. 4 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Company collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId/maintenance-requests", pointer: "/data/[]/id", model: "MaintenanceRequest", reason: "The id of a MaintenanceRequest. 4 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the MaintenanceRequest collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId/maintenance-requests", pointer: "/data/[]/reportedBy/id", model: "User", reason: "The id of a User. 4 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the User collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId/maintenance-requests", pointer: "/data/[]/reportedById", model: "User", reason: "The id of a User. 4 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the User collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId/maintenance-requests", pointer: "/data/[]/unit/id", model: "Unit", reason: "A UNIT id, and the generator refused to say so: this ObjectId is the _id of BOTH a Unit document and a UnitLettingGuard document, because pm_unit_letting_guards is a one-row-per-Unit guard whose own _id IS the Unit's. Settled by hand to Unit - the handler behind this route reads Unit, and no route in this lane returns a letting guard. 3 record(s) on the recording run." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId/maintenance-requests", pointer: "/data/[]/unitId", model: "Unit", reason: "A UNIT id, and the generator refused to say so: this ObjectId is the _id of BOTH a Unit document and a UnitLettingGuard document, because pm_unit_letting_guards is a one-row-per-Unit guard whose own _id IS the Unit's. Settled by hand to Unit - the handler behind this route reads Unit, and no route in this lane returns a letting guard. 3 record(s) on the recording run." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId/maintenance-requests/:maintenanceId", pointer: "/data/assignedTo/id", model: "User", reason: "The id of a User. 2 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the User collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId/maintenance-requests/:maintenanceId", pointer: "/data/assignedToId", model: "User", reason: "The id of a User. 2 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the User collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId/maintenance-requests/:maintenanceId", pointer: "/data/buildingId", model: "Building", reason: "The id of a Building. 4 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Building collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId/maintenance-requests/:maintenanceId", pointer: "/data/companyId", model: "Company", reason: "The id of a Company. 4 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Company collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId/maintenance-requests/:maintenanceId", pointer: "/data/id", model: "MaintenanceRequest", reason: "The id of a MaintenanceRequest. 4 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the MaintenanceRequest collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId/maintenance-requests/:maintenanceId", pointer: "/data/reportedBy/id", model: "User", reason: "The id of a User. 4 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the User collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId/maintenance-requests/:maintenanceId", pointer: "/data/reportedById", model: "User", reason: "The id of a User. 4 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the User collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId/maintenance-requests/:maintenanceId", pointer: "/data/unit/id", model: "Unit", reason: "A UNIT id, and the generator refused to say so: this ObjectId is the _id of BOTH a Unit document and a UnitLettingGuard document, because pm_unit_letting_guards is a one-row-per-Unit guard whose own _id IS the Unit's. Settled by hand to Unit - the handler behind this route reads Unit, and no route in this lane returns a letting guard. 3 record(s) on the recording run." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId/maintenance-requests/:maintenanceId", pointer: "/data/unitId", model: "Unit", reason: "A UNIT id, and the generator refused to say so: this ObjectId is the _id of BOTH a Unit document and a UnitLettingGuard document, because pm_unit_letting_guards is a one-row-per-Unit guard whose own _id IS the Unit's. Settled by hand to Unit - the handler behind this route reads Unit, and no route in this lane returns a letting guard. 3 record(s) on the recording run." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId/units", pointer: "/data/[]/buildingId", model: "Building", reason: "The id of a Building. 48 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Building collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId/units", pointer: "/data/[]/companyId", model: "Company", reason: "The id of a Company. 48 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Company collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId/units", pointer: "/data/[]/id", model: "Unit", reason: "A UNIT id, and the generator refused to say so: this ObjectId is the _id of BOTH a Unit document and a UnitLettingGuard document, because pm_unit_letting_guards is a one-row-per-Unit guard whose own _id IS the Unit's. Settled by hand to Unit - the handler behind this route reads Unit, and no route in this lane returns a letting guard. 48 record(s) on the recording run." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId/units", pointer: "/data/[]/unitTypeCatalog/id", model: "UnitType", reason: "The id of a UnitType. 41 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the UnitType collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId/units", pointer: "/data/[]/unitTypeId", model: "UnitType", reason: "The id of a UnitType. 41 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the UnitType collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId/units/:unitId", pointer: "/data/buildingId", model: "Building", reason: "The id of a Building. 48 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Building collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId/units/:unitId", pointer: "/data/companyId", model: "Company", reason: "The id of a Company. 48 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Company collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId/units/:unitId", pointer: "/data/id", model: "Unit", reason: "A UNIT id, and the generator refused to say so: this ObjectId is the _id of BOTH a Unit document and a UnitLettingGuard document, because pm_unit_letting_guards is a one-row-per-Unit guard whose own _id IS the Unit's. Settled by hand to Unit - the handler behind this route reads Unit, and no route in this lane returns a letting guard. 48 record(s) on the recording run." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId/units/:unitId", pointer: "/data/unitTypeCatalog/id", model: "UnitType", reason: "The id of a UnitType. 41 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the UnitType collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId/units/:unitId", pointer: "/data/unitTypeId", model: "UnitType", reason: "The id of a UnitType. 41 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the UnitType collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/owners", pointer: "/data/[]/id", model: "User", reason: "The id of a User. 7 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the User collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/owners", pointer: "/data/[]/ownerships/[]/unit/building/id", model: "Building", reason: "The id of a Building. 7 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Building collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/owners", pointer: "/data/[]/ownerships/[]/unit/buildingId", model: "Building", reason: "The id of a Building. 7 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Building collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/owners/:ownerId", pointer: "/data/id", model: "User", reason: "The id of a User. 7 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the User collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/owners/:ownerId", pointer: "/data/ownerships/[]/companyId", model: "Company", reason: "The id of a Company. 48 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Company collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/owners/:ownerId", pointer: "/data/ownerships/[]/id", model: "Ownership", reason: "The id of a Ownership. 48 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Ownership collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/owners/:ownerId", pointer: "/data/ownerships/[]/ownerId", model: "User", reason: "The id of a User. 48 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the User collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/owners/:ownerId", pointer: "/data/ownerships/[]/unit/building/id", model: "Building", reason: "The id of a Building. 48 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Building collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/owners/:ownerId", pointer: "/data/ownerships/[]/unit/buildingId", model: "Building", reason: "The id of a Building. 48 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Building collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/owners/:ownerId", pointer: "/data/ownerships/[]/unit/id", model: "Unit", reason: "A UNIT id, and the generator refused to say so: this ObjectId is the _id of BOTH a Unit document and a UnitLettingGuard document, because pm_unit_letting_guards is a one-row-per-Unit guard whose own _id IS the Unit's. Settled by hand to Unit - the handler behind this route reads Unit, and no route in this lane returns a letting guard. 48 record(s) on the recording run." },
  { kind: "resolve-id", route: "/api/v1/admin/owners/:ownerId", pointer: "/data/ownerships/[]/unitId", model: "Unit", reason: "A UNIT id, and the generator refused to say so: this ObjectId is the _id of BOTH a Unit document and a UnitLettingGuard document, because pm_unit_letting_guards is a one-row-per-Unit guard whose own _id IS the Unit's. Settled by hand to Unit - the handler behind this route reads Unit, and no route in this lane returns a letting guard. 48 record(s) on the recording run." },
  { kind: "resolve-id", route: "/api/v1/admin/owners/:ownerId/summary", pointer: "/data/buildings/[]/id", model: "Building", reason: "The id of a Building. 9 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Building collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/owners/:ownerId/summary", pointer: "/data/owner/id", model: "User", reason: "The id of a User. 7 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the User collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/owners/:ownerId/units", pointer: "/data/[]/feeSettings/id", model: "UnitFeeSettings", reason: "The id of a UnitFeeSettings. 34 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the UnitFeeSettings collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/owners/:ownerId/units", pointer: "/data/[]/leaseId", model: "Lease", reason: "The id of a Lease. 26 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Lease collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/owners/:ownerId/units", pointer: "/data/[]/ownershipId", model: "Ownership", reason: "The id of a Ownership. 36 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Ownership collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/owners/:ownerId/units", pointer: "/data/[]/tenant/id", model: "Tenant", reason: "The id of a Tenant. 26 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Tenant collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/owners/:ownerId/units", pointer: "/data/[]/unit/building/id", model: "Building", reason: "The id of a Building. 36 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Building collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/owners/:ownerId/units", pointer: "/data/[]/unit/id", model: "Unit", reason: "A UNIT id, and the generator refused to say so: this ObjectId is the _id of BOTH a Unit document and a UnitLettingGuard document, because pm_unit_letting_guards is a one-row-per-Unit guard whose own _id IS the Unit's. Settled by hand to Unit - the handler behind this route reads Unit, and no route in this lane returns a letting guard. 36 record(s) on the recording run." },
  { kind: "resolve-id", route: "/api/v1/admin/units", pointer: "/data/[]/building/id", model: "Building", reason: "The id of a Building. 48 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Building collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units", pointer: "/data/[]/buildingId", model: "Building", reason: "The id of a Building. 48 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Building collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units", pointer: "/data/[]/companyId", model: "Company", reason: "The id of a Company. 48 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Company collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units", pointer: "/data/[]/id", model: "Unit", reason: "A UNIT id, and the generator refused to say so: this ObjectId is the _id of BOTH a Unit document and a UnitLettingGuard document, because pm_unit_letting_guards is a one-row-per-Unit guard whose own _id IS the Unit's. Settled by hand to Unit - the handler behind this route reads Unit, and no route in this lane returns a letting guard. 48 record(s) on the recording run." },
  { kind: "resolve-id", route: "/api/v1/admin/units", pointer: "/data/[]/unitTypeCatalog/id", model: "UnitType", reason: "The id of a UnitType. 34 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the UnitType collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units", pointer: "/data/[]/unitTypeId", model: "UnitType", reason: "The id of a UnitType. 48 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the UnitType collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId", pointer: "/data/building/id", model: "Building", reason: "The id of a Building. 48 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Building collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId", pointer: "/data/buildingId", model: "Building", reason: "The id of a Building. 48 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Building collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId", pointer: "/data/companyId", model: "Company", reason: "The id of a Company. 48 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Company collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId", pointer: "/data/currentLease/id", model: "Lease", reason: "The id of a Lease. 33 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Lease collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId", pointer: "/data/currentLease/tenants/[]/id", model: "LeaseTenant", reason: "The id of a LeaseTenant. 33 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the LeaseTenant collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId", pointer: "/data/currentLease/tenants/[]/tenant/id", model: "Tenant", reason: "The id of a Tenant. 33 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Tenant collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId", pointer: "/data/currentLease/tenants/[]/tenant/user/id", model: "User", reason: "The id of a User. 3 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the User collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId", pointer: "/data/currentTenant/id", model: "Tenant", reason: "The id of a Tenant. 33 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Tenant collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId", pointer: "/data/currentTenant/user/id", model: "User", reason: "The id of a User. 3 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the User collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId", pointer: "/data/id", model: "Unit", reason: "A UNIT id, and the generator refused to say so: this ObjectId is the _id of BOTH a Unit document and a UnitLettingGuard document, because pm_unit_letting_guards is a one-row-per-Unit guard whose own _id IS the Unit's. Settled by hand to Unit - the handler behind this route reads Unit, and no route in this lane returns a letting guard. 48 record(s) on the recording run." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId", pointer: "/data/occupancyTenants/[]/tenant/id", model: "Tenant", reason: "The id of a Tenant. 33 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Tenant collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId", pointer: "/data/occupancyTenants/[]/tenant/user/id", model: "User", reason: "The id of a User. 3 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the User collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId", pointer: "/data/unitTypeCatalog/id", model: "UnitType", reason: "The id of a UnitType. 41 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the UnitType collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId", pointer: "/data/unitTypeId", model: "UnitType", reason: "The id of a UnitType. 41 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the UnitType collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/assignment", pointer: "/data/activeLease/id", model: "Lease", reason: "The id of a Lease. 2 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Lease collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/assignment", pointer: "/data/activeLease/tenants/[]/id", model: "LeaseTenant", reason: "The id of a LeaseTenant. 2 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the LeaseTenant collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/assignment", pointer: "/data/activeLease/tenants/[]/tenant/id", model: "Tenant", reason: "The id of a Tenant. 2 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Tenant collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/assignment", pointer: "/data/leases/[]/id", model: "Lease", reason: "The id of a Lease. 2 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Lease collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/assignment", pointer: "/data/leases/[]/tenants/[]/id", model: "LeaseTenant", reason: "The id of a LeaseTenant. 2 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the LeaseTenant collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/assignment", pointer: "/data/leases/[]/tenants/[]/tenant/id", model: "Tenant", reason: "The id of a Tenant. 2 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Tenant collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/assignment", pointer: "/data/unit/building/id", model: "Building", reason: "The id of a Building. 6 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Building collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/assignment", pointer: "/data/unit/id", model: "Unit", reason: "A UNIT id, and the generator refused to say so: this ObjectId is the _id of BOTH a Unit document and a UnitLettingGuard document, because pm_unit_letting_guards is a one-row-per-Unit guard whose own _id IS the Unit's. Settled by hand to Unit - the handler behind this route reads Unit, and no route in this lane returns a letting guard. 6 record(s) on the recording run." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/fee-settings", pointer: "/data/companyId", model: "Company", reason: "The id of a Company. 40 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Company collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/fee-settings", pointer: "/data/id", model: "UnitFeeSettings", reason: "The id of a UnitFeeSettings. 40 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the UnitFeeSettings collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/fee-settings", pointer: "/data/unitId", model: "Unit", reason: "A UNIT id, and the generator refused to say so: this ObjectId is the _id of BOTH a Unit document and a UnitLettingGuard document, because pm_unit_letting_guards is a one-row-per-Unit guard whose own _id IS the Unit's. Settled by hand to Unit - the handler behind this route reads Unit, and no route in this lane returns a letting guard. 48 record(s) on the recording run." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/history", pointer: "/data/events/[]/id", model: "UnitEvent", reason: "The id of a UnitEvent. 109 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the UnitEvent collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/history", pointer: "/data/leases/[]/leaseId", model: "Lease", reason: "The id of a Lease. 31 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Lease collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/history", pointer: "/data/leases/[]/tenantIds/[]", model: "Tenant", reason: "The id of a Tenant. 31 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Tenant collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/history", pointer: "/data/ownerships/[]/ownerId", model: "User", reason: "The id of a User. 48 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the User collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/history", pointer: "/data/ownerships/[]/ownershipId", model: "Ownership", reason: "The id of a Ownership. 48 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Ownership collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/history", pointer: "/data/ownerships/[]/personId", model: "Person", reason: "The id of a Person. 48 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Person collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/history", pointer: "/data/unitId", model: "Unit", reason: "A UNIT id, and the generator refused to say so: this ObjectId is the _id of BOTH a Unit document and a UnitLettingGuard document, because pm_unit_letting_guards is a one-row-per-Unit guard whose own _id IS the Unit's. Settled by hand to Unit - the handler behind this route reads Unit, and no route in this lane returns a letting guard. 48 record(s) on the recording run." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/leases", pointer: "/data/[]/companyId", model: "Company", reason: "The id of a Company. 33 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Company collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/leases", pointer: "/data/[]/id", model: "Lease", reason: "The id of a Lease. 33 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Lease collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/leases", pointer: "/data/[]/tenants/[]/id", model: "LeaseTenant", reason: "The id of a LeaseTenant. 33 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the LeaseTenant collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/leases", pointer: "/data/[]/tenants/[]/leaseId", model: "Lease", reason: "The id of a Lease. 33 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Lease collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/leases", pointer: "/data/[]/tenants/[]/tenant/id", model: "Tenant", reason: "The id of a Tenant. 33 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Tenant collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/leases", pointer: "/data/[]/tenants/[]/tenant/user/id", model: "User", reason: "The id of a User. 3 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the User collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/leases", pointer: "/data/[]/tenants/[]/tenantId", model: "Tenant", reason: "The id of a Tenant. 33 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Tenant collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/leases", pointer: "/data/[]/unitId", model: "Unit", reason: "A UNIT id, and the generator refused to say so: this ObjectId is the _id of BOTH a Unit document and a UnitLettingGuard document, because pm_unit_letting_guards is a one-row-per-Unit guard whose own _id IS the Unit's. Settled by hand to Unit - the handler behind this route reads Unit, and no route in this lane returns a letting guard. 33 record(s) on the recording run." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/ownerships", pointer: "/data/[]/companyId", model: "Company", reason: "The id of a Company. 48 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Company collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/ownerships", pointer: "/data/[]/id", model: "Ownership", reason: "The id of a Ownership. 48 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Ownership collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/ownerships", pointer: "/data/[]/owner/id", model: "User", reason: "The id of a User. 48 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the User collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/ownerships", pointer: "/data/[]/ownerId", model: "User", reason: "The id of a User. 48 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the User collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/ownerships", pointer: "/data/[]/unitId", model: "Unit", reason: "A UNIT id, and the generator refused to say so: this ObjectId is the _id of BOTH a Unit document and a UnitLettingGuard document, because pm_unit_letting_guards is a one-row-per-Unit guard whose own _id IS the Unit's. Settled by hand to Unit - the handler behind this route reads Unit, and no route in this lane returns a letting guard. 48 record(s) on the recording run." },
  { kind: "resolve-id", route: "/api/v1/global/companies/:id/memberships", pointer: "/data/[]/companyId", model: "Company", reason: "The id of a Company. 1 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Company collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/companies/:id/memberships", pointer: "/data/[]/id", model: "CompanyMembership", reason: "The id of a CompanyMembership. 1 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the CompanyMembership collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/companies/:id/memberships", pointer: "/data/[]/plan/id", model: "SubscriptionPlan", reason: "The id of a SubscriptionPlan. 1 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the SubscriptionPlan collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/companies/:id/memberships", pointer: "/data/[]/planId", model: "SubscriptionPlan", reason: "The id of a SubscriptionPlan. 1 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the SubscriptionPlan collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/companies/:id/memberships", pointer: "/data/[]/planVersionId", model: "SubscriptionPlanVersion", reason: "The id of a SubscriptionPlanVersion. 1 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the SubscriptionPlanVersion collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/company/branches/:id", pointer: "/data/branches/[]/companyId", model: "Company", reason: "The id of a Company. 4 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Company collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/company/branches/:id", pointer: "/data/branches/[]/id", model: "Building", reason: "The id of a Building. 4 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Building collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/company/branches/:id", pointer: "/data/branches/[]/staffAssignments/[]/user/id", model: "User", reason: "The id of a User. 3 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the User collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/company/branches/:id", pointer: "/data/branches/[]/units/[]/id", model: "Unit", reason: "A UNIT id, and the generator refused to say so: this ObjectId is the _id of BOTH a Unit document and a UnitLettingGuard document, because pm_unit_letting_guards is a one-row-per-Unit guard whose own _id IS the Unit's. Settled by hand to Unit - the handler behind this route reads Unit, and no route in this lane returns a letting guard. 48 record(s) on the recording run." },
  { kind: "resolve-id", route: "/api/v1/global/company/branches/:id", pointer: "/data/buildings/[]/companyId", model: "Company", reason: "The id of a Company. 4 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Company collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/company/branches/:id", pointer: "/data/buildings/[]/id", model: "Building", reason: "The id of a Building. 4 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Building collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/company/branches/:id", pointer: "/data/buildings/[]/staffAssignments/[]/user/id", model: "User", reason: "The id of a User. 3 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the User collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/company/branches/:id", pointer: "/data/buildings/[]/units/[]/id", model: "Unit", reason: "A UNIT id, and the generator refused to say so: this ObjectId is the _id of BOTH a Unit document and a UnitLettingGuard document, because pm_unit_letting_guards is a one-row-per-Unit guard whose own _id IS the Unit's. Settled by hand to Unit - the handler behind this route reads Unit, and no route in this lane returns a letting guard. 48 record(s) on the recording run." },
  { kind: "resolve-id", route: "/api/v1/global/company/branches/:id", pointer: "/data/company/id", model: "Company", reason: "The id of a Company. 1 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Company collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/company/get", pointer: "/data/[]/buildings/[]/companyId", model: "Company", reason: "The id of a Company. 4 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Company collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/company/get", pointer: "/data/[]/buildings/[]/id", model: "Building", reason: "The id of a Building. 4 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Building collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/company/get", pointer: "/data/[]/buildings/[]/units/[]/id", model: "Unit", reason: "A UNIT id, and the generator refused to say so: this ObjectId is the _id of BOTH a Unit document and a UnitLettingGuard document, because pm_unit_letting_guards is a one-row-per-Unit guard whose own _id IS the Unit's. Settled by hand to Unit - the handler behind this route reads Unit, and no route in this lane returns a letting guard. 48 record(s) on the recording run." },
  { kind: "resolve-id", route: "/api/v1/global/company/get", pointer: "/data/[]/currentMembershipId", model: "CompanyMembership", reason: "The id of a CompanyMembership. 1 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the CompanyMembership collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/company/get", pointer: "/data/[]/currentPlanId", model: "SubscriptionPlan", reason: "The id of a SubscriptionPlan. 1 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the SubscriptionPlan collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/company/get", pointer: "/data/[]/documents/[]/buildingId", model: "Building", reason: "The id of a Building. 3 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Building collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/company/get", pointer: "/data/[]/documents/[]/companyId", model: "Company", reason: "The id of a Company. 3 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Company collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/company/get", pointer: "/data/[]/documents/[]/id", model: "Document", reason: "The id of a Document. 3 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Document collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/company/get", pointer: "/data/[]/documents/[]/uploadedById", model: "User", reason: "The id of a User. 3 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the User collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/company/get", pointer: "/data/[]/id", model: "Company", reason: "The id of a Company. 1 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Company collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/company/get", pointer: "/data/[]/units/[]/id", model: "Unit", reason: "A UNIT id, and the generator refused to say so: this ObjectId is the _id of BOTH a Unit document and a UnitLettingGuard document, because pm_unit_letting_guards is a one-row-per-Unit guard whose own _id IS the Unit's. Settled by hand to Unit - the handler behind this route reads Unit, and no route in this lane returns a letting guard. 48 record(s) on the recording run." },
  { kind: "resolve-id", route: "/api/v1/global/company/get", pointer: "/data/[]/users/[]/companyId", model: "Company", reason: "The id of a Company. 13 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Company collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/company/get", pointer: "/data/[]/users/[]/id", model: "User", reason: "The id of a User. 13 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the User collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/company/get-by-id/:id", pointer: "/data/buildings/[]/companyId", model: "Company", reason: "The id of a Company. 4 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Company collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/company/get-by-id/:id", pointer: "/data/buildings/[]/id", model: "Building", reason: "The id of a Building. 4 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Building collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/company/get-by-id/:id", pointer: "/data/buildings/[]/units/[]/id", model: "Unit", reason: "A UNIT id, and the generator refused to say so: this ObjectId is the _id of BOTH a Unit document and a UnitLettingGuard document, because pm_unit_letting_guards is a one-row-per-Unit guard whose own _id IS the Unit's. Settled by hand to Unit - the handler behind this route reads Unit, and no route in this lane returns a letting guard. 48 record(s) on the recording run." },
  { kind: "resolve-id", route: "/api/v1/global/company/get-by-id/:id", pointer: "/data/currentMembershipId", model: "CompanyMembership", reason: "The id of a CompanyMembership. 1 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the CompanyMembership collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/company/get-by-id/:id", pointer: "/data/currentPlanId", model: "SubscriptionPlan", reason: "The id of a SubscriptionPlan. 1 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the SubscriptionPlan collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/company/get-by-id/:id", pointer: "/data/documents/[]/buildingId", model: "Building", reason: "The id of a Building. 3 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Building collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/company/get-by-id/:id", pointer: "/data/documents/[]/companyId", model: "Company", reason: "The id of a Company. 3 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Company collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/company/get-by-id/:id", pointer: "/data/documents/[]/id", model: "Document", reason: "The id of a Document. 3 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Document collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/company/get-by-id/:id", pointer: "/data/documents/[]/uploadedById", model: "User", reason: "The id of a User. 3 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the User collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/company/get-by-id/:id", pointer: "/data/id", model: "Company", reason: "The id of a Company. 1 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Company collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/company/get-by-id/:id", pointer: "/data/units/[]/id", model: "Unit", reason: "A UNIT id, and the generator refused to say so: this ObjectId is the _id of BOTH a Unit document and a UnitLettingGuard document, because pm_unit_letting_guards is a one-row-per-Unit guard whose own _id IS the Unit's. Settled by hand to Unit - the handler behind this route reads Unit, and no route in this lane returns a letting guard. 48 record(s) on the recording run." },
  { kind: "resolve-id", route: "/api/v1/global/company/get-by-id/:id", pointer: "/data/users/[]/companyId", model: "Company", reason: "The id of a Company. 13 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Company collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/company/get-by-id/:id", pointer: "/data/users/[]/id", model: "User", reason: "The id of a User. 13 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the User collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/company/report/:id", pointer: "/data/id", model: "Company", reason: "The id of a Company. 1 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Company collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/owners/:ownerId/ledger", pointer: "/data/owner/id", model: "User", reason: "The id of a User. 7 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the User collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/owners/:ownerId/ledger", pointer: "/data/ownerships/[]/feeSettings/id", model: "UnitFeeSettings", reason: "The id of a UnitFeeSettings. 42 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the UnitFeeSettings collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/owners/:ownerId/ledger", pointer: "/data/ownerships/[]/id", model: "Ownership", reason: "The id of a Ownership. 48 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Ownership collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/owners/:ownerId/ledger", pointer: "/data/ownerships/[]/unit/building/id", model: "Building", reason: "The id of a Building. 48 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Building collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/assignment", pointer: "/data/activeLease/tenants/[]/tenant/user/id", model: "User", reason: "The id of a User. 3 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the User collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/assignment", pointer: "/data/assignment/id", model: "Ownership", reason: "The id of a Ownership. 42 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Ownership collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/assignment", pointer: "/data/assignment/owner/id", model: "User", reason: "The id of a User. 42 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the User collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/assignment", pointer: "/data/assignment/ownerId", model: "User", reason: "The id of a User. 42 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the User collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/assignment", pointer: "/data/feeSettings/id", model: "UnitFeeSettings", reason: "The id of a UnitFeeSettings. 40 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the UnitFeeSettings collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/assignment", pointer: "/data/leases/[]/tenants/[]/tenant/user/id", model: "User", reason: "The id of a User. 3 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the User collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/companies/billing", pointer: "/data/[]/currentMembershipId", model: "CompanyMembership", reason: "The id of a CompanyMembership. 1 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the CompanyMembership collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/companies/billing", pointer: "/data/[]/currentPlan/id", model: "SubscriptionPlan", reason: "The id of a SubscriptionPlan. 1 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the SubscriptionPlan collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/companies/billing", pointer: "/data/[]/currentPlanId", model: "SubscriptionPlan", reason: "The id of a SubscriptionPlan. 1 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the SubscriptionPlan collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/global/companies/billing", pointer: "/data/[]/id", model: "Company", reason: "The id of a Company. 1 record(s) on this run. The model was read out of the data: the MongoDB side's value at this pointer is the _id of a document in the Company collection and of no other." },
  { kind: "resolve-id", route: "/api/v1/admin/owners/:ownerId/ledger", pointer: "/data/ownerships/[]/unit/id", model: "Unit", reason: "A UNIT id, and the generator refused to say so: this ObjectId is the _id of BOTH a Unit document and a UnitLettingGuard document, because pm_unit_letting_guards is a one-row-per-Unit guard whose own _id IS the Unit's. Settled by hand to Unit - the handler behind this route reads Unit, and no route in this lane returns a letting guard. 48 record(s) on the recording run." },
];

// Money pointers this lane's routes reach, merged over M1c's. They TAG a difference as money; they
// never normalise one, and there is no epsilon anywhere in this tool.
/*
 * THE MONEY POINTERS, DERIVED FROM THE RESPONSE BODIES AND NOT TYPED BY HAND - AND THE PLANT IS WHY.
 *
 * The first version of this map was written from the field names in MONEY-VERDICTS.md, and the
 * plant proved it incomplete the moment it ran: changing ONE `lease.rent_amount` in the database
 * reddened FOUR pointers, and only `/data/[]/rentAmount` was tagged MONEY. The other three -
 * `/data/currentLease/rentAmount`, `/data/activeLease/rentAmount` and `/data/leases/[]/rentAmount` -
 * are the SAME ruled Float reached through an `include`, so a money difference on any of them would
 * have printed as an ordinary value difference. "Money is never read as noise" was not true of this
 * lane until a planted row said so, which is exactly what a plant is for.
 *
 * A hand-written list cannot be right here, because the pointer depends on every handler's
 * `include`. So this map is GENERATED by scripts/m2/find-money-pointers.mjs, which walks the actual
 * bodies of all 34 routes on BOTH sides and reports every pointer whose leaf key carries a verdict
 * in docs/scripts/money-verdicts/verdicts.json. 29 pointers, every one present on both sides (a
 * one-sided money pointer would be a finding in itself, and there are none).
 *
 * Where a bare field name is ruled on several models - `amount` on eighteen of them - the models
 * are named and so is the fact that every one of their verdicts agrees, so the VERDICT is certain
 * even where the model is not. Nothing here normalises anything: these pointers are compared with
 * `===` like every other, with no epsilon anywhere in this tool, and the tag only makes a money
 * difference impossible to read as noise.
 */
export const MONEY: Record<string, string> = {
  "/data/[]/annualRent": "`annualRent` - MONEY (2 model(s) carry a verdict for this field name and ALL of them are MONEY, so the verdict is certain even where the model is not) [derived: present on mongo+postgres]",
  "/data/[]/currentPlan/monthlyPrice": "`monthlyPrice` - MONEY (2 model(s) carry a verdict for this field name and ALL of them are MONEY, so the verdict is certain even where the model is not) [derived: present on mongo+postgres]",
  "/data/[]/feeSettings/serviceFeeValue": "UnitFeeSettings.serviceFeeValue - SPLIT [derived: present on mongo+postgres]",
  "/data/[]/monthlyRent": "`monthlyRent` - MONEY (2 model(s) carry a verdict for this field name and ALL of them are MONEY, so the verdict is certain even where the model is not) [derived: present on mongo+postgres]",
  "/data/[]/plan/monthlyPrice": "`monthlyPrice` - MONEY (2 model(s) carry a verdict for this field name and ALL of them are MONEY, so the verdict is certain even where the model is not) [derived: present on mongo+postgres]",
  "/data/[]/rentAmount": "`rentAmount` - MONEY (2 model(s) carry a verdict for this field name and ALL of them are MONEY, so the verdict is certain even where the model is not) [derived: present on mongo+postgres]",
  "/data/[]/securityDeposit": "Lease.securityDeposit - MONEY [derived: present on mongo+postgres]",
  "/data/[]/serviceCharge/amount": "`amount` - MONEY (18 model(s) carry a verdict for this field name and ALL of them are MONEY, so the verdict is certain even where the model is not) [derived: present on mongo+postgres]",
  "/data/[]/serviceChargeOverride": "`serviceChargeOverride` - MONEY (2 model(s) carry a verdict for this field name and ALL of them are MONEY, so the verdict is certain even where the model is not) [derived: present on mongo+postgres]",
  "/data/[]/sizeSqm": "Unit.sizeSqm - QUANTITY [derived: present on mongo+postgres]",
  "/data/[]/unitTypeCatalog/serviceChargeRate": "UnitType.serviceChargeRate - MONEY [derived: present on mongo+postgres]",
  "/data/[]/unitTypeCatalog/unitSizeSm": "UnitType.unitSizeSm - QUANTITY [derived: present on mongo+postgres]",
  "/data/activeLease/rentAmount": "`rentAmount` - MONEY (2 model(s) carry a verdict for this field name and ALL of them are MONEY, so the verdict is certain even where the model is not) [derived: present on mongo+postgres]",
  "/data/activeLease/securityDeposit": "Lease.securityDeposit - MONEY [derived: present on mongo+postgres]",
  "/data/annualRent": "`annualRent` - MONEY (2 model(s) carry a verdict for this field name and ALL of them are MONEY, so the verdict is certain even where the model is not) [derived: present on mongo+postgres]",
  "/data/balance": "`balance` - MONEY (5 model(s) carry a verdict for this field name and ALL of them are MONEY, so the verdict is certain even where the model is not) [derived: present on mongo+postgres]",
  "/data/currentLease/rentAmount": "`rentAmount` - MONEY (2 model(s) carry a verdict for this field name and ALL of them are MONEY, so the verdict is certain even where the model is not) [derived: present on mongo+postgres]",
  "/data/currentLease/securityDeposit": "Lease.securityDeposit - MONEY [derived: present on mongo+postgres]",
  "/data/feeSettings/serviceFeeValue": "UnitFeeSettings.serviceFeeValue - SPLIT [derived: present on mongo+postgres]",
  "/data/leases/[]/rentAmount": "`rentAmount` - MONEY (2 model(s) carry a verdict for this field name and ALL of them are MONEY, so the verdict is certain even where the model is not) [derived: present on mongo+postgres]",
  "/data/leases/[]/securityDeposit": "Lease.securityDeposit - MONEY [derived: present on mongo+postgres]",
  "/data/monthlyRent": "`monthlyRent` - MONEY (2 model(s) carry a verdict for this field name and ALL of them are MONEY, so the verdict is certain even where the model is not) [derived: present on mongo+postgres]",
  "/data/ownerships/[]/feeSettings/serviceFeeValue": "UnitFeeSettings.serviceFeeValue - SPLIT [derived: present on mongo+postgres]",
  "/data/serviceFeeValue": "UnitFeeSettings.serviceFeeValue - SPLIT [derived: present on mongo+postgres]",
  "/data/sizeSqm": "Unit.sizeSqm - QUANTITY [derived: present on mongo+postgres]",
  "/data/unit/monthlyRent": "`monthlyRent` - MONEY (2 model(s) carry a verdict for this field name and ALL of them are MONEY, so the verdict is certain even where the model is not) [derived: present on mongo+postgres]",
  "/data/unit/sizeSqm": "Unit.sizeSqm - QUANTITY [derived: present on mongo+postgres]",
  "/data/unitTypeCatalog/serviceChargeRate": "UnitType.serviceChargeRate - MONEY [derived: present on mongo+postgres]",
  "/data/unitTypeCatalog/unitSizeSm": "UnitType.unitSizeSm - QUANTITY [derived: present on mongo+postgres]",
};

// =============================================================================================
// TICKET 66 - THE ADAPTER, APPENDED. Everything ABOVE this line is origin/m2-core-admin-retake-0735's
// lane-m2-core-admin.ts byte-for-byte (blob 6331189f). On that branch the lane was wired into run.ts
// and normalisation.ts by hand (`AB_LANE === "m2-core-admin"`), before lanes.ts existed; main reads a
// lane as a `Lane` object, so this states the same four things in that shape, and nothing else:
//
//   plan          readPlanInputs(MONGO_URL) then buildCoreAdminRequests(...), exactly what the
//                 branch's run.ts called, with the same printed declared reduction;
//   rules         RULES (the branch's normalisation.ts selected `m.RULES` alone for this lane);
//   moneyPointers { ...MONEY_POINTERS (M1c's), ...MONEY }, as the branch's normalisation.ts merged them;
//   fixtureModels the model set (model-set-core-admin.txt) LESS UnitLettingGuard - DECLARED: its own
//                 _id IS its Unit's _id (34 of them), and main's run.ts keys its Mongo-id map by the
//                 ObjectId alone (the branch keyed it by model too). Counted, it would overwrite the 34
//                 Units in that map and every {Unit:...} template would resolve to the guard's row.
//                 The guard is still LOADED on both sides and measured inside PostgreSQL by the
//                 retake's own checksum; it is only not one of the comparator's id-resolution models.
//   mongoCollections read out of the MongoDB client's own DMMF, as m2-admin-reports does.
// =============================================================================================
import fsCoreAdmin from "fs";
import pathCoreAdmin from "path";
import type { Lane } from "./lanes";
import { MONEY_POINTERS as M1C_MONEY_POINTERS } from "./normalisation";
import { CORE_ADMIN_PORT66_RULES } from "./rules-core-admin-port66";

const CORE_ADMIN_MODEL_SET = fsCoreAdmin
  .readFileSync(pathCoreAdmin.resolve(__dirname, "..", "m2", "model-set-core-admin.txt"), "utf8")
  .split(/\r?\n/)
  .map((s) => s.trim())
  .filter((s) => s && !s.startsWith("#"));
const CORE_ADMIN_FIXTURE_MODELS = CORE_ADMIN_MODEL_SET.filter((m) => m !== "UnitLettingGuard");
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { Prisma: CoreAdminMongoPrisma } = require("@prisma/client");
const CORE_ADMIN_MONGO_COLLECTIONS: Record<string, string> = {};
for (const m of CoreAdminMongoPrisma.dmmf.datamodel.models as Array<{ name: string; dbName: string | null }>) {
  if (m.dbName && m.dbName !== m.name && CORE_ADMIN_FIXTURE_MODELS.includes(m.name)) CORE_ADMIN_MONGO_COLLECTIONS[m.name] = m.dbName;
}

export const m2CoreAdmin: Lane = {
  name: "m2-core-admin",
  fixtureModels: CORE_ADMIN_FIXTURE_MODELS,
  mongoCollections: CORE_ADMIN_MONGO_COLLECTIONS,
  rules: [...RULES, ...CORE_ADMIN_PORT66_RULES], // the branch's RULES, then ticket 66's derived id rules
  moneyPointers: { ...M1C_MONEY_POINTERS, ...MONEY },
  plan: async () => {
    const mongoUrl = process.env.AB_MONGO_URL;
    if (!mongoUrl) throw new Error("m2-core-admin: AB_MONGO_URL is not set");
    const inputs = await readPlanInputs(mongoUrl);
    console.log(
      `lane m2-core-admin: the sub-resource reads of admin/units are put to ${inputs.subResourceUnits.length} of the ${inputs.units.length} ` +
        `units - a declared reduction in RECORDS, never in routes:`,
    );
    for (const u of inputs.subResourceUnits) console.log(`  unit ${u.unitNumber} - ${u.why}`);
    console.log("");
    return buildCoreAdminRequests(inputs);
  },
};
